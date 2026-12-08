/* Настройки сервера: значения по умолчанию и проверка того, что приходит из админки. */

export type RuleName = 'badWords' | 'invites' | 'links' | 'mentions' | 'caps' | 'flood' | 'repeats';
export type PunishAction = 'timeout' | 'kick' | 'ban';

export interface EscalationStep {
  warns: number;
  action: PunishAction;
  minutes?: number;
}

export interface GuildSettings {
  automod: {
    enabled: boolean;
    action: 'delete' | 'delete_warn';
    badWords: { enabled: boolean; words: string[] };
    invites: { enabled: boolean };
    links: { enabled: boolean; allow: string[] };
    mentions: { enabled: boolean; max: number };
    caps: { enabled: boolean; percent: number; minLength: number };
    flood: { enabled: boolean; messages: number; seconds: number };
    repeats: { enabled: boolean; count: number; seconds: number };
    ignoredRoles: string[];
    ignoredChannels: string[];
  };
  escalation: EscalationStep[];
  warnExpireDays: number;
  welcome: { enabled: boolean; channelId: string | null; message: string; autoroleId: string | null };
  logChannelId: string | null;
}

export const RULE_LABELS: Record<RuleName, string> = {
  badWords: 'Запрещённые слова',
  invites: 'Приглашения на другие серверы',
  links: 'Ссылки',
  mentions: 'Массовые упоминания',
  caps: 'Капс',
  flood: 'Флуд',
  repeats: 'Повтор сообщений',
};

export function defaultSettings(): GuildSettings {
  return {
    automod: {
      enabled: true,
      action: 'delete_warn',
      badWords: { enabled: true, words: [] },
      invites: { enabled: true },
      links: { enabled: false, allow: ['github.com', 'stackoverflow.com', 'developer.mozilla.org'] },
      mentions: { enabled: true, max: 5 },
      caps: { enabled: true, percent: 70, minLength: 12 },
      flood: { enabled: true, messages: 6, seconds: 8 },
      repeats: { enabled: true, count: 3, seconds: 60 },
      ignoredRoles: [],
      ignoredChannels: [],
    },
    escalation: [
      { warns: 3, action: 'timeout', minutes: 60 },
      { warns: 5, action: 'timeout', minutes: 1440 },
      { warns: 7, action: 'ban' },
    ],
    warnExpireDays: 30,
    welcome: { enabled: true, channelId: null, message: 'Привет, {user}! Добро пожаловать на {server}. Ты {count}-й участник', autoroleId: null },
    logChannelId: null,
  };
}

const MAX_TIMEOUT_MIN = 28 * 24 * 60; // ограничение Discord на тайм-аут

export class SettingsError extends Error {
  errors: string[];
  constructor(errors: string[]) {
    super(errors.join('; '));
    this.errors = errors;
  }
}

const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);
const int = (v: unknown, d: number, min: number, max: number, name: string, errors: string[]) => {
  if (v === undefined) return d;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) {
    errors.push(`${name}: целое число от ${min} до ${max}`);
    return d;
  }
  return v;
};
const id = (v: unknown) => (typeof v === 'string' && /^[\w-]{1,32}$/.test(v) ? v : null);
const words = (v: unknown, max = 300) => (Array.isArray(v) ? [...new Set(v.filter((w) => typeof w === 'string')
  .map((w) => w.trim().toLowerCase()).filter((w) => w && w.length <= 50))].slice(0, max) : []);
const domains = (v: unknown) => words(v, 100).map((d) => d.replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, ''))
  .filter((d) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d));

/** Собирает корректные настройки из присланных данных; при ошибках бросает SettingsError со списком. */
export function validateSettings(input: any, base: GuildSettings = defaultSettings()): GuildSettings {
  const e: string[] = [];
  const a = input?.automod ?? {};
  const b = base.automod;
  const s: GuildSettings = {
    automod: {
      enabled: bool(a.enabled, b.enabled),
      action: a.action === 'delete' || a.action === 'delete_warn' ? a.action : b.action,
      badWords: { enabled: bool(a.badWords?.enabled, b.badWords.enabled), words: a.badWords?.words ? words(a.badWords.words) : b.badWords.words },
      invites: { enabled: bool(a.invites?.enabled, b.invites.enabled) },
      links: { enabled: bool(a.links?.enabled, b.links.enabled), allow: a.links?.allow ? domains(a.links.allow) : b.links.allow },
      mentions: { enabled: bool(a.mentions?.enabled, b.mentions.enabled), max: int(a.mentions?.max, b.mentions.max, 1, 50, 'Упоминаний', e) },
      caps: {
        enabled: bool(a.caps?.enabled, b.caps.enabled),
        percent: int(a.caps?.percent, b.caps.percent, 50, 100, 'Доля заглавных', e),
        minLength: int(a.caps?.minLength, b.caps.minLength, 4, 200, 'Длина для капса', e),
      },
      flood: {
        enabled: bool(a.flood?.enabled, b.flood.enabled),
        messages: int(a.flood?.messages, b.flood.messages, 3, 30, 'Сообщений для флуда', e),
        seconds: int(a.flood?.seconds, b.flood.seconds, 2, 120, 'Окно флуда', e),
      },
      repeats: {
        enabled: bool(a.repeats?.enabled, b.repeats.enabled),
        count: int(a.repeats?.count, b.repeats.count, 2, 20, 'Повторов', e),
        seconds: int(a.repeats?.seconds, b.repeats.seconds, 10, 3600, 'Окно повторов', e),
      },
      ignoredRoles: Array.isArray(a.ignoredRoles) ? a.ignoredRoles.map(id).filter(Boolean) as string[] : b.ignoredRoles,
      ignoredChannels: Array.isArray(a.ignoredChannels) ? a.ignoredChannels.map(id).filter(Boolean) as string[] : b.ignoredChannels,
    },
    escalation: base.escalation,
    warnExpireDays: int(input?.warnExpireDays, base.warnExpireDays, 1, 365, 'Срок жизни предупреждения', e),
    welcome: {
      enabled: bool(input?.welcome?.enabled, base.welcome.enabled),
      channelId: input?.welcome && 'channelId' in input.welcome ? id(input.welcome.channelId) : base.welcome.channelId,
      message: typeof input?.welcome?.message === 'string' ? input.welcome.message.slice(0, 1000) : base.welcome.message,
      autoroleId: input?.welcome && 'autoroleId' in input.welcome ? id(input.welcome.autoroleId) : base.welcome.autoroleId,
    },
    logChannelId: input && 'logChannelId' in input ? id(input.logChannelId) : base.logChannelId,
  };
  if (Array.isArray(input?.escalation)) {
    const steps: EscalationStep[] = [];
    for (const [i, st] of input.escalation.slice(0, 10).entries()) {
      const warns = int(st?.warns, 0, 1, 50, `Шаг ${i + 1}: варнов`, e);
      if (!['timeout', 'kick', 'ban'].includes(st?.action)) { e.push(`Шаг ${i + 1}: неизвестное наказание`); continue; }
      const step: EscalationStep = { warns, action: st.action };
      if (st.action === 'timeout') step.minutes = int(st.minutes, 60, 1, MAX_TIMEOUT_MIN, `Шаг ${i + 1}: минут тайм-аута`, e);
      steps.push(step);
    }
    if (new Set(steps.map((x) => x.warns)).size !== steps.length) e.push('У двух шагов одинаковое число предупреждений');
    s.escalation = steps.sort((x, y) => x.warns - y.warns);
  }
  if (s.welcome.enabled && !s.welcome.message.trim()) e.push('Текст приветствия пустой');
  if (e.length) throw new SettingsError(e);
  return s;
}
