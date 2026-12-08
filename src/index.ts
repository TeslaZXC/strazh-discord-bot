/* Точка входа: база, демо-сервер, бот (если задан токен) и API с админкой в одном процессе. */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Store } from './db.ts';
import { createApi, type BotBridge } from './api.ts';
import { seedDemo } from './demo.ts';
import { startBot } from './bot.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const envFile = join(ROOT, '.env');
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
const env = process.env;

const store = new Store(env.DB_PATH ?? join(ROOT, 'data', 'strazh.db'));
if (env.DEMO !== '0' && seedDemo(store)) console.log('Создан демо-сервер с историей модерации');

const offline: BotBridge = { status: () => ({ online: false, tag: null, ping: null, guilds: 0 }) };
const bot = env.DISCORD_TOKEN ? startBot(store, env.DISCORD_TOKEN) : offline;
if (!env.DISCORD_TOKEN) console.log('DISCORD_TOKEN не задан — работает только админка с демо-сервером');

const app = createApi({
  store, bot,
  admin: { username: env.ADMIN_USERNAME ?? 'admin', password: env.ADMIN_PASSWORD ?? 'admin123' },
  secret: env.SECRET_KEY ?? 'dev-secret-change-me',
  secureCookie: env.HTTPS_ONLY === '1',
  adminDist: join(ROOT, 'dist', 'admin'),
});
const port = Number(env.PORT ?? 3004);
app.listen(port, env.HOST ?? '127.0.0.1', () => console.log(`Админка: http://${env.HOST ?? '127.0.0.1'}:${port}`));
