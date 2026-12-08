/* Автомодерация: проверка сообщения по правилам сервера. Чистые функции — без Discord, легко тестировать. */
import type { GuildSettings, RuleName } from './settings.ts';

export interface MessageInput {
  guildId: string;
  userId: string;
  channelId: string;
  content: string;
  mentions: number; // упомянутые пользователи и роли, включая @everyone
  at: number; // мс
}

export interface Violation {
  rule: RuleName;
  detail: string;
}

const INVITE = /(?:discord(?:app)?\.com\/invite|discord\.gg|dsc\.gg)\/[\w-]+/i;
const URL_RX = /\bhttps?:\/\/([^\s/$.?#][^\s/]*)/gi;

/** Нормализация для поиска слов: регистр, ё, «leet»-замены и разрядка «с.л.о.в.о» */
export function normalize(text: string): string {
  const leet: Record<string, string> = { '0': 'о', '3': 'з', '4': 'ч', '@': 'а', '$': 's' };
  return text.toLowerCase().replace(/ё/g, 'е').replace(/[034@$]/g, (c) => leet[c] ?? c)
    .replace(/(?<=\p{L})[.\-_*](?=\p{L})/gu, '');
}

export function findBadWord(text: string, words: string[]): string | null {
  const t = normalize(text);
  for (const w of words) {
    const word = normalize(w);
    if (word && new RegExp(`(?<![\\p{L}\\p{N}])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'u').test(t)) return w;
  }
  return null;
}

export function capsRatio(text: string): number {
  const letters = [...text].filter((c) => c.toLowerCase() !== c.toUpperCase());
  if (!letters.length) return 0;
  return letters.filter((c) => c === c.toUpperCase()).length / letters.length;
}

/** Хранилище недавних сообщений для правил «флуд» и «повтор». Старые записи вычищаются. */
export class History {
  private log = new Map<string, { at: number; text: string }[]>();
  private keepMs: number;
  constructor(keepMs = 3_600_000) { this.keepMs = keepMs; }

  push(m: MessageInput): { at: number; text: string }[] {
    const key = `${m.guildId}:${m.userId}`;
    const list = (this.log.get(key) ?? []).filter((x) => m.at - x.at <= this.keepMs);
    list.push({ at: m.at, text: m.content.trim().toLowerCase() });
    this.log.set(key, list);
    if (this.log.size > 10_000) this.sweep(m.at);
    return list;
  }

  private sweep(now: number) {
    for (const [k, list] of this.log) if (!list.length || now - list[list.length - 1].at > this.keepMs) this.log.delete(k);
  }
}

/** Первое нарушенное правило или null. history — сообщения автора, включая текущее. */
export function checkMessage(m: MessageInput, s: GuildSettings, history: { at: number; text: string }[] = []): Violation | null {
  const a = s.automod;
  if (!a.enabled || a.ignoredChannels.includes(m.channelId)) return null;
  const text = m.content;

  if (a.badWords.enabled && a.badWords.words.length) {
    const w = findBadWord(text, a.badWords.words);
    if (w) return { rule: 'badWords', detail: `слово «${w}»` };
  }
  if (a.invites.enabled && INVITE.test(text)) return { rule: 'invites', detail: 'ссылка-приглашение' };
  if (a.links.enabled) {
    for (const match of text.matchAll(URL_RX)) {
      const host = match[1].toLowerCase().replace(/^www\./, '').replace(/:\d+$/, '');
      if (!a.links.allow.some((d) => host === d || host.endsWith(`.${d}`))) return { rule: 'links', detail: host };
    }
  }
  if (a.mentions.enabled && m.mentions > a.mentions.max) return { rule: 'mentions', detail: `${m.mentions} упоминаний` };
  if (a.caps.enabled && text.replace(/\s/g, '').length >= a.caps.minLength) {
    const ratio = capsRatio(text);
    if (ratio * 100 >= a.caps.percent) return { rule: 'caps', detail: `${Math.round(ratio * 100)}% заглавных` };
  }
  if (a.flood.enabled) {
    const n = history.filter((x) => m.at - x.at <= a.flood.seconds * 1000).length;
    if (n >= a.flood.messages) return { rule: 'flood', detail: `${n} сообщений за ${a.flood.seconds} с` };
  }
  if (a.repeats.enabled && text.trim()) {
    const same = history.filter((x) => m.at - x.at <= a.repeats.seconds * 1000 && x.text === text.trim().toLowerCase()).length;
    if (same >= a.repeats.count) return { rule: 'repeats', detail: `${same} одинаковых сообщения` };
  }
  return null;
}
