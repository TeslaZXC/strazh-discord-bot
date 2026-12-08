/* API админки на Express 5. Сессия — подписанная HMAC cookie, изменяющие запросы принимаются только как JSON. */
import express, { type NextFunction, type Request, type Response } from 'express';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Store } from './db.ts';
import { checkMessage } from './core/automod.ts';
import { SettingsError, validateSettings } from './core/settings.ts';

export interface BotBridge {
  status(): { online: boolean; tag: string | null; ping: number | null; guilds: number };
  /** Снять наказание в самом Discord (тайм-аут/бан), если бот в сети */
  lift?(guildId: string, userId: string, type: string): Promise<void>;
}

export interface ApiOptions {
  store: Store;
  bot: BotBridge;
  admin: { username: string; password: string };
  secret: string;
  secureCookie?: boolean;
  adminDist?: string;
}

const COOKIE = 'strazh_session';
const MAX_AGE = 12 * 3600;

function sign(secret: string, payload: string) {
  return createHmac('sha256', secret).update(payload).digest('base64url');
}
export function makeToken(secret: string, user: string, now = Date.now()) {
  const payload = Buffer.from(JSON.stringify({ u: user, exp: Math.floor(now / 1000) + MAX_AGE })).toString('base64url');
  return `${payload}.${sign(secret, payload)}`;
}
export function readToken(secret: string, token: string | undefined, now = Date.now()): string | null {
  if (!token) return null;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  const good = Buffer.from(sign(secret, payload));
  const got = Buffer.from(sig);
  if (good.length !== got.length || !timingSafeEqual(good, got)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return data.exp * 1000 > now ? String(data.u) : null;
  } catch { return null; }
}
const cookies = (req: Request) => Object.fromEntries((req.headers.cookie ?? '').split(';').map((c) => c.trim().split('=')).filter((p) => p.length === 2));
const safeEq = (a: string, b: string) => {
  const x = Buffer.from(a); const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

export function createApi(o: ApiOptions) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 'loopback');
  app.use(express.json({ limit: '100kb' }));
  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin',
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data: https://cdn.discordapp.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; connect-src 'self'; frame-ancestors 'none'",
    });
    next();
  });

  // ---------------------------------------------------------------- вход
  const attempts = new Map<string, number[]>();
  app.post('/api/auth/login', (req, res) => {
    const ip = req.ip ?? '?';
    const now = Date.now();
    const list = (attempts.get(ip) ?? []).filter((t) => now - t < 300_000);
    if (list.length >= 10) return res.status(429).json({ error: 'Слишком много попыток, подождите несколько минут' });
    const { username = '', password = '' } = req.body ?? {};
    if (typeof username !== 'string' || typeof password !== 'string' || !(safeEq(username, o.admin.username) && safeEq(password, o.admin.password))) {
      attempts.set(ip, [...list, now]);
      return res.status(401).json({ error: 'Неверный логин или пароль' });
    }
    attempts.delete(ip);
    res.cookie(COOKIE, makeToken(o.secret, username), { httpOnly: true, sameSite: 'strict', secure: !!o.secureCookie, maxAge: MAX_AGE * 1000, path: '/' });
    res.json({ username });
  });
  app.post('/api/auth/logout', (_req, res) => { res.clearCookie(COOKIE, { path: '/' }); res.json({ ok: true }); });
  app.get('/api/auth/me', (req, res) => { res.json({ username: readToken(o.secret, cookies(req)[COOKIE]) }); });

  const auth = (req: Request, res: Response, next: NextFunction) => {
    const user = readToken(o.secret, cookies(req)[COOKIE]);
    if (!user) return res.status(401).json({ error: 'Нужно войти' });
    // защита от CSRF: изменяющие запросы — только JSON (форма с другого сайта так отправить не может)
    if (req.method !== 'GET' && !req.is('application/json')) return res.status(415).json({ error: 'Ожидается JSON' });
    (req as any).user = user;
    next();
  };
  const guild = (req: Request, res: Response, next: NextFunction) => {
    const g = o.store.guild(String(req.params.gid));
    if (!g) return res.status(404).json({ error: 'Сервер не найден' });
    (req as any).guild = g;
    next();
  };

  // ---------------------------------------------------------------- данные
  app.get('/api/status', auth, (_req, res) => res.json({ bot: o.bot.status(), guilds: o.store.guilds().length }));
  app.get('/api/guilds', auth, (_req, res) => res.json(o.store.guilds()));
  app.get('/api/guilds/:gid/overview', auth, guild, (req, res) => res.json(o.store.overview(String(req.params.gid))));
  app.get('/api/guilds/:gid/meta', auth, guild, (req, res) => res.json(o.store.meta(String(req.params.gid))));
  app.get('/api/guilds/:gid/cases', auth, guild, (req, res) => {
    const q = req.query as Record<string, string>;
    const type = ['warn', 'timeout', 'untimeout', 'kick', 'ban', 'unban', 'automod'].includes(q.type) ? q.type : undefined;
    res.json(o.store.cases(String(req.params.gid), { type, user: q.user?.slice(0, 64), active: q.active, page: Number(q.page) || 1 }));
  });
  app.post('/api/guilds/:gid/cases/:num/revoke', auth, guild, async (req, res) => {
    const gid = String(req.params.gid);
    const c = o.store.case(gid, Number(req.params.num));
    if (!c) return res.status(404).json({ error: 'Кейс не найден' });
    if (!c.active) return res.status(409).json({ error: 'Кейс уже отменён' });
    if (o.bot.status().online && o.bot.lift && ['timeout', 'ban'].includes(c.type)) {
      try { await o.bot.lift(gid, c.user_id, c.type); } catch (e: any) { return res.status(502).json({ error: `Discord: ${e.message}` }); }
    }
    o.store.revokeCase(gid, c.number, (req as any).user);
    o.store.event(gid, 'revoke', c.user_id, c.user_tag, `Кейс #${c.number} (${c.type}) отменён в админке`);
    res.json(o.store.case(gid, c.number));
  });
  app.get('/api/guilds/:gid/events', auth, guild, (req, res) => {
    const q = req.query as Record<string, string>;
    res.json(o.store.events(String(req.params.gid), q.type || undefined, Number(q.page) || 1));
  });

  app.get('/api/guilds/:gid/settings', auth, guild, (req, res) => res.json(o.store.settings(String(req.params.gid))));
  app.put('/api/guilds/:gid/settings', auth, guild, (req, res) => {
    const gid = String(req.params.gid);
    try {
      const s = validateSettings(req.body, o.store.settings(gid));
      o.store.saveSettings(gid, s);
      o.store.event(gid, 'settings', null, (req as any).user, 'Настройки изменены в админке');
      res.json(s);
    } catch (e) {
      if (e instanceof SettingsError) return res.status(422).json({ error: e.message, errors: e.errors });
      throw e;
    }
  });
  // песочница: проверить текст правилами сервера, ничего не сохраняя
  app.post('/api/guilds/:gid/automod/test', auth, guild, (req, res) => {
    const { content = '', mentions = 0 } = req.body ?? {};
    if (typeof content !== 'string' || content.length > 4000) return res.status(422).json({ error: 'Текст до 4000 символов' });
    const s = o.store.settings(String(req.params.gid));
    const v = checkMessage({ guildId: 'test', userId: 'test', channelId: 'test', content, mentions: Number(mentions) || 0, at: Date.now() }, s);
    res.json({ violation: v, action: v ? s.automod.action : null });
  });

  app.use('/api', (_req, res) => res.status(404).json({ error: 'Не найдено' }));

  // ---------------------------------------------------------------- собранная админка
  if (o.adminDist && existsSync(join(o.adminDist, 'index.html'))) {
    app.use('/assets', express.static(join(o.adminDist, 'assets'), { immutable: true, maxAge: '1y' }));
    app.use(express.static(o.adminDist, { index: false }));
    app.get('/{*path}', (_req, res) => res.sendFile(join(o.adminDist!, 'index.html'), { headers: { 'Cache-Control': 'no-cache' } }));
  }

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Некорректный JSON' });
    console.error(err);
    res.status(500).json({ error: 'Внутренняя ошибка' });
  });
  return app;
}
