import { test } from 'node:test';
import assert from 'node:assert/strict';
import { History, capsRatio, checkMessage, findBadWord, type MessageInput } from '../src/core/automod.ts';
import { escalationFor, formatDuration, hierarchyError, parseDuration, renderWelcome } from '../src/core/moderation.ts';
import { SettingsError, defaultSettings, validateSettings } from '../src/core/settings.ts';

const msg = (content: string, extra: Partial<MessageInput> = {}): MessageInput =>
  ({ guildId: 'g', userId: 'u', channelId: 'c', content, mentions: 0, at: 1_000_000, ...extra });
const settings = () => {
  const s = defaultSettings();
  s.automod.badWords.words = ['казино', 'free nitro'];
  s.automod.links.enabled = true;
  return s;
};

test('запрещённые слова: начало слова, ё, leet и разрядка', () => {
  assert.equal(findBadWord('Заходи в КАЗИНО', ['казино']), 'казино');
  assert.equal(findBadWord('лучшие казиношки', ['казино']), 'казино');
  assert.equal(findBadWord('к.а.з.и.н.о онлайн', ['казино']), 'казино');
  assert.equal(findBadWord('ставки в каз1но', ['казино']), null); // «1» не подменяем — иначе ложные срабатывания
  assert.equal(findBadWord('сказка на ночь', ['казино']), null);
  assert.equal(findBadWord('get FREE NITRO now', ['free nitro']), 'free nitro');
});

test('правила автомодерации по порядку', () => {
  const s = settings();
  assert.equal(checkMessage(msg('вступайте discord.gg/abc123'), s)?.rule, 'invites');
  assert.equal(checkMessage(msg('смотри https://bit.ly/x'), s)?.rule, 'links');
  assert.equal(checkMessage(msg('доки https://developer.mozilla.org/ru/docs'), s), null); // домен в белом списке
  assert.equal(checkMessage(msg('код на https://gist.github.com/1'), s), null); // поддомен белого домена
  assert.equal(checkMessage(msg('ПОЧЕМУ НИЧЕГО НЕ РАБОТАЕТ'), s)?.rule, 'caps');
  assert.equal(checkMessage(msg('ОК'), s), null); // короткое — не капс
  assert.equal(checkMessage(msg('всем привет', { mentions: 6 }), s)?.rule, 'mentions');
  assert.equal(checkMessage(msg('нормальное сообщение'), s), null);
  assert.equal(checkMessage(msg('казино discord.gg/x'), s)?.detail, 'слово «казино»'); // первое правило побеждает
});

test('флуд и повторы по истории автора', () => {
  const s = settings();
  const h = new History();
  let v = null;
  for (let i = 0; i < 6; i++) v = checkMessage(msg(`сообщение ${i}`, { at: 1000 + i * 500 }), s, h.push(msg(`сообщение ${i}`, { at: 1000 + i * 500 })));
  assert.equal(v?.rule, 'flood');
  const h2 = new History();
  for (let i = 0; i < 3; i++) v = checkMessage(msg('купи', { at: i * 5000 }), s, h2.push(msg('купи', { at: i * 5000 })));
  assert.equal(v?.rule, 'repeats');
  // те же сообщения, но растянутые во времени — не флуд
  const h3 = new History();
  for (let i = 0; i < 6; i++) v = checkMessage(msg(`текст ${i}`, { at: i * 20_000 }), s, h3.push(msg(`текст ${i}`, { at: i * 20_000 })));
  assert.equal(v, null);
});

test('выключенная автомодерация и игнорируемые каналы', () => {
  const s = settings();
  s.automod.ignoredChannels = ['c'];
  assert.equal(checkMessage(msg('discord.gg/x'), s), null);
  s.automod.ignoredChannels = [];
  s.automod.enabled = false;
  assert.equal(checkMessage(msg('discord.gg/x'), s), null);
});

test('доля заглавных', () => {
  assert.equal(capsRatio('ABC'), 1);
  assert.equal(capsRatio('Abc'), 1 / 3);
  assert.equal(capsRatio('123 !!!'), 0);
});

test('длительность тайм-аута', () => {
  assert.equal(parseDuration('10m'), 10);
  assert.equal(parseDuration('2h'), 120);
  assert.equal(parseDuration('1д'), 1440);
  assert.equal(parseDuration('1ч 30мин'), 90);
  assert.equal(parseDuration('29d'), null); // больше лимита Discord
  assert.equal(parseDuration('завтра'), null);
  assert.equal(parseDuration('10m и ещё'), null);
  assert.equal(formatDuration(1440), '1 д');
  assert.equal(formatDuration(90), '1 ч 30 мин');
});

test('лестница наказаний срабатывает на пороге', () => {
  const steps = defaultSettings().escalation;
  assert.equal(escalationFor(2, steps), null);
  assert.deepEqual(escalationFor(3, steps), { warns: 3, action: 'timeout', minutes: 60 });
  assert.equal(escalationFor(4, steps), null);
  assert.equal(escalationFor(7, steps)?.action, 'ban');
});

test('иерархия ролей', () => {
  const h = { moderatorId: 'm', targetId: 't', ownerId: 'o', moderatorTop: 10, targetTop: 5, botTop: 20, botId: 'b' };
  assert.equal(hierarchyError(h), null);
  assert.match(hierarchyError({ ...h, targetId: 'm' })!, /самого себя/);
  assert.match(hierarchyError({ ...h, targetId: 'o' })!, /Владельца/);
  assert.match(hierarchyError({ ...h, targetTop: 10 })!, /не ниже вашей/);
  assert.equal(hierarchyError({ ...h, moderatorId: 'o', targetTop: 15 }), null); // владелец может всё, что может бот
  assert.match(hierarchyError({ ...h, botTop: 5 })!, /выше роли бота/);
});

test('приветствие с переменными', () => {
  assert.equal(renderWelcome('Привет, {user}! Ты {count}-й на {server}', { userMention: '<@1>', name: 'A', server: 'Dev', count: 42 }),
    'Привет, <@1>! Ты 42-й на Dev');
});

test('настройки: проверка и нормализация', () => {
  const s = validateSettings({
    automod: { badWords: { words: [' Казино ', 'казино', ''] }, links: { allow: ['https://www.GitHub.com/x', 'не домен'] }, caps: { percent: 80 } },
    escalation: [{ warns: 5, action: 'kick' }, { warns: 2, action: 'timeout', minutes: 30 }],
  });
  assert.deepEqual(s.automod.badWords.words, ['казино']);
  assert.deepEqual(s.automod.links.allow, ['github.com']);
  assert.deepEqual(s.escalation.map((x) => x.warns), [2, 5]); // отсортировано
  assert.throws(() => validateSettings({ automod: { caps: { percent: 10 } } }), SettingsError);
  assert.throws(() => validateSettings({ escalation: [{ warns: 3, action: 'ban' }, { warns: 3, action: 'kick' }] }), /одинаковое/);
  assert.throws(() => validateSettings({ escalation: [{ warns: 1, action: 'timeout', minutes: 99999 }] }), /минут/);
});
