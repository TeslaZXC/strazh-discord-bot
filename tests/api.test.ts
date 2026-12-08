import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import inject from 'light-my-request';
import { Store } from '../src/db.ts';
import { createApi, makeToken, readToken } from '../src/api.ts';
import { DEMO_ID, seedDemo } from '../src/demo.ts';

let app: any;
let store: Store;
const lifted: string[] = [];
let online = false;

before(() => {
  store = new Store(':memory:');
  seedDemo(store);
  app = createApi({
    store, admin: { username: 'admin', password: 'admin123' }, secret: 'test-secret',
    bot: { status: () => ({ online, tag: online ? 'Страж#0001' : null, ping: online ? 42 : null, guilds: 1 }), lift: async (_g, u, t) => { lifted.push(`${t}:${u}`); } },
  });
});

async function call(method: string, url: string, payload?: any, cookie?: string, headers: Record<string, string> = {}) {
  const res = await inject(app, { method: method as any, url, payload, headers: { ...(cookie ? { cookie } : {}), ...headers } });
  return { status: res.statusCode, body: res.headers['content-type']?.toString().includes('json') ? res.json() : res.body, headers: res.headers };
}
async function login() {
  const r = await call('POST', '/api/auth/login', { username: 'admin', password: 'admin123' });
  assert.equal(r.status, 200);
  return String(r.headers['set-cookie']).split(';')[0];
}

test('токен сессии: подпись и срок', () => {
  const t = makeToken('s', 'admin', 0);
  assert.equal(readToken('s', t, 1000), 'admin');
  assert.equal(readToken('other', t, 1000), null); // чужой ключ
  assert.equal(readToken('s', t.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A')), 1000), null); // подделка
  assert.equal(readToken('s', t, 13 * 3600 * 1000), null); // истёк
});

test('без входа данные закрыты', async () => {
  assert.equal((await call('GET', `/api/guilds/${DEMO_ID}/overview`)).status, 401);
  assert.equal((await call('POST', '/api/auth/login', { username: 'admin', password: 'нет' })).status, 401);
});

test('демо-сервер: обзор, кейсы, события', async () => {
  const c = await login();
  const guilds = (await call('GET', '/api/guilds', undefined, c)).body;
  assert.deepEqual(guilds.map((g: any) => g.id), [DEMO_ID]);
  const o = (await call('GET', `/api/guilds/${DEMO_ID}/overview`, undefined, c)).body;
  assert.ok(o.totals.cases7 > 0 && o.totals.automod7 > 0 && o.totals.members === 1284);
  assert.ok(o.byDay.length > 0 && o.rules.length > 0 && o.topUsers.length === 5);
  const cases = (await call('GET', `/api/guilds/${DEMO_ID}/cases?type=ban`, undefined, c)).body;
  assert.equal(cases.total, 1);
  assert.equal(cases.items[0].user_tag, 'spam_bot_3000');
  const meta = (await call('GET', `/api/guilds/${DEMO_ID}/meta`, undefined, c)).body;
  assert.ok(meta.channels.some((x: any) => x.name === 'mod-log') && meta.roles[0].name === 'Админ');
  assert.equal((await call('GET', '/api/guilds/nope/overview', undefined, c)).status, 404);
});

test('отмена кейса снимает наказание в Discord, если бот в сети', async () => {
  const c = await login();
  const t = store.addCase({ guildId: DEMO_ID, type: 'timeout', userId: 'u77', userTag: 'tester', moderatorTag: 'anya_mod', reason: 'тест', durationMin: 60 });
  online = true;
  const r = await call('POST', `/api/guilds/${DEMO_ID}/cases/${t.number}/revoke`, {}, c);
  online = false;
  assert.equal(r.status, 200);
  assert.equal(r.body.active, 0);
  assert.deepEqual(lifted, ['timeout:u77']);
  assert.equal((await call('POST', `/api/guilds/${DEMO_ID}/cases/${t.number}/revoke`, {}, c)).status, 409);
});

test('варны считаются за срок жизни', () => {
  store.addCase({ guildId: DEMO_ID, type: 'warn', userId: 'w1', userTag: 'w1', moderatorTag: 'm', reason: 'свежий' });
  store.addCase({ guildId: DEMO_ID, type: 'warn', userId: 'w1', userTag: 'w1', moderatorTag: 'm', reason: 'старый', at: '2020-01-01 00:00:00' });
  assert.equal(store.activeWarns(DEMO_ID, 'w1', 30), 1);
});

test('настройки: сохранение с проверкой и песочница автомодерации', async () => {
  const c = await login();
  const before = (await call('GET', `/api/guilds/${DEMO_ID}/settings`, undefined, c)).body;
  assert.ok(before.automod.badWords.words.includes('казино'));
  const bad = await call('PUT', `/api/guilds/${DEMO_ID}/settings`, { automod: { flood: { messages: 1000 } } }, c);
  assert.equal(bad.status, 422);
  assert.match(bad.body.errors[0], /Сообщений для флуда/);
  const ok = await call('PUT', `/api/guilds/${DEMO_ID}/settings`, { automod: { badWords: { words: ['спам-слово'] }, caps: { enabled: false } } }, c);
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.body.automod.badWords.words, ['спам-слово']);
  assert.equal(ok.body.welcome.channelId, 'c-welcome'); // остальное не затёрто
  const t1 = (await call('POST', `/api/guilds/${DEMO_ID}/automod/test`, { content: 'тут спам-слово' }, c)).body;
  assert.equal(t1.violation.rule, 'badWords');
  const t2 = (await call('POST', `/api/guilds/${DEMO_ID}/automod/test`, { content: 'ВСЁ ЗАГЛАВНЫМИ БУКВАМИ' }, c)).body;
  assert.equal(t2.violation, null); // капс выключили
  const events = (await call('GET', `/api/guilds/${DEMO_ID}/events?type=settings`, undefined, c)).body;
  assert.equal(events.total, 1);
});

test('изменения только JSON-запросом (CSRF)', async () => {
  const c = await login();
  const r = await call('PUT', `/api/guilds/${DEMO_ID}/settings`, 'automod=1', c, { 'content-type': 'application/x-www-form-urlencoded' });
  assert.equal(r.status, 415);
});

test('ограничение попыток входа', async () => {
  // за nginx на том же сервере адрес клиента берётся из X-Forwarded-For (доверяем только loopback)
  const ip = { 'x-forwarded-for': '9.9.9.9' };
  for (let i = 0; i < 10; i++) await call('POST', '/api/auth/login', { username: 'x', password: 'y' }, undefined, ip);
  assert.equal((await call('POST', '/api/auth/login', { username: 'admin', password: 'admin123' }, undefined, ip)).status, 429);
  // другой адрес не заблокирован
  assert.equal((await call('POST', '/api/auth/login', { username: 'admin', password: 'admin123' }, undefined, { 'x-forwarded-for': '8.8.8.8' })).status, 200);
});
