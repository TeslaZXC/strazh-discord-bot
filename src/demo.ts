/* Демо-сервер для админки без токена Discord: каналы, роли и месяц истории модерации. */
import type { Store } from './db.ts';
import { defaultSettings } from './core/settings.ts';

export const DEMO_ID = 'demo';

function rng(seed: number) {
  return () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
}

const USERS = ['nightcoder', 'pixel_pusher', 'void_main', 'kotlin_kat', 'gopher42', 'rustacean', 'css_wizard', 'null_ptr',
  'async_await', 'spam_bot_3000', 'caps_lock_guy', 'linkdropper', 'yaml_hater', 'segfault', 'devops_dima', 'frontend_fox'];
const MODS = [['m1', 'anya_mod'], ['m2', 'sergey_admin']];
const RULES: [string, string, number][] = [
  ['invites', 'ссылка-приглашение', 9], ['badWords', 'слово «казино»', 7], ['caps', '86% заглавных', 6],
  ['flood', '7 сообщений за 8 с', 5], ['links', 'bit.ly', 4], ['mentions', '9 упоминаний', 2], ['repeats', '3 одинаковых сообщения', 3],
];
const REASONS = ['Оскорбления в #general', 'Реклама в личные сообщения', 'Флуд после предупреждения', 'Спойлеры без тега', 'Офтоп в #help'];

const iso = (d: Date) => d.toISOString().slice(0, 19).replace('T', ' ');

export function seedDemo(store: Store) {
  if (store.guild(DEMO_ID)) return false;
  store.upsertGuild({ id: DEMO_ID, name: 'Dev Community', members: 1284, ownerId: 'owner', demo: true });
  const s = defaultSettings();
  s.automod.badWords.words = ['казино', 'ставки на спорт', 'дешёвые подписчики', 'free nitro'];
  s.automod.links.enabled = true;
  s.automod.ignoredChannels = ['c-showcase'];
  s.automod.ignoredRoles = ['r-helper'];
  s.welcome = { enabled: true, channelId: 'c-welcome', message: 'Привет, {user}! Добро пожаловать на {server}. Загляни в #rules и расскажи о себе в #general — ты {count}-й участник', autoroleId: 'r-newbie' };
  s.logChannelId = 'c-modlog';
  store.saveSettings(DEMO_ID, s);
  store.setMeta(DEMO_ID,
    [['c-welcome', 'welcome'], ['c-rules', 'rules'], ['c-general', 'general'], ['c-help', 'help'], ['c-showcase', 'showcase'],
      ['c-offtopic', 'offtopic'], ['c-modlog', 'mod-log']].map(([id, name], i) => ({ id, name, position: i })),
    [['r-admin', 'Админ', '#e5484d', 50], ['r-mod', 'Модератор', '#3ddc97', 40], ['r-helper', 'Помощник', '#7cc4ff', 30],
      ['r-member', 'Участник', '#a1a1aa', 20], ['r-newbie', 'Новичок', '#d4d4d8', 10]].map(([id, name, color, position]) => ({ id: id as string, name: name as string, color: color as string, position: position as number })));

  const r = rng(42);
  const pick = <T>(a: T[]) => a[Math.floor(r() * a.length)];
  const now = Date.now();
  const rulesBag = RULES.flatMap(([rule, detail, w]) => Array(w).fill([rule, detail]));
  store.tx(() => {
    for (let d = 29; d >= 0; d--) {
      const day = new Date(now - d * 86400000);
      const dayStr = day.toISOString().slice(0, 10);
      const weekend = [0, 6].includes(day.getUTCDay());
      store.bump(DEMO_ID, 'messages', Math.round((weekend ? 1400 : 900) + r() * 600), dayStr);
      const joins = 4 + Math.floor(r() * 14);
      const leaves = 1 + Math.floor(r() * 6);
      store.bump(DEMO_ID, 'joins', joins, dayStr);
      store.bump(DEMO_ID, 'leaves', leaves, dayStr);
      const at = () => iso(new Date(day.getTime() - Math.floor(r() * 20 * 3600000)));
      for (let i = 0; i < Math.min(joins, 3); i++) store.event(DEMO_ID, 'join', `u${i}`, `newbie_${dayStr.slice(8)}${i}`, 'роль «Новичок» выдана', at());
      store.event(DEMO_ID, 'leave', 'ux', pick(USERS), '', at());
      // автомодерация: 2–8 удалений в день, у злостных нарушителей больше
      const n = 2 + Math.floor(r() * 7);
      for (let i = 0; i < n; i++) {
        const [rule, detail] = pick(rulesBag);
        const user = rule === 'caps' ? 'caps_lock_guy' : rule === 'invites' && r() < .6 ? 'spam_bot_3000' : rule === 'links' && r() < .5 ? 'linkdropper' : pick(USERS);
        const t = at();
        store.addCase({ guildId: DEMO_ID, type: 'automod', userId: user, userTag: user, moderatorTag: 'Страж', rule, reason: detail, at: t });
        if (r() < .45) store.addCase({ guildId: DEMO_ID, type: 'warn', userId: user, userTag: user, moderatorTag: 'Страж', rule, reason: `Автомодерация: ${detail}`, at: t });
      }
      if (r() < .5) {
        const [mid, mtag] = pick(MODS);
        const user = pick(USERS);
        store.addCase({ guildId: DEMO_ID, type: 'warn', userId: user, userTag: user, moderatorId: mid, moderatorTag: mtag, reason: pick(REASONS), at: at() });
      }
      if (r() < .3) {
        const [mid, mtag] = pick(MODS);
        const user = pick(USERS);
        store.addCase({ guildId: DEMO_ID, type: 'timeout', userId: user, userTag: user, moderatorId: mid, moderatorTag: mtag, reason: pick(REASONS), durationMin: pick([10, 60, 360, 1440]), at: at() });
      }
      if (d === 21 || d === 9) store.addCase({ guildId: DEMO_ID, type: 'kick', userId: 'spam_bot_3000', userTag: 'spam_bot_3000', moderatorId: 'm2', moderatorTag: 'sergey_admin', reason: 'Спам-аккаунт', at: at() });
      if (d === 3) store.addCase({ guildId: DEMO_ID, type: 'ban', userId: 'spam_bot_3000', userTag: 'spam_bot_3000', moderatorTag: 'Страж', reason: 'Автоматически: 7 предупреждений', at: at() });
    }
  });
  return true;
}
