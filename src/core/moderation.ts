/* Правила наказаний: длительности, лестница предупреждений, иерархия ролей. */
import type { EscalationStep } from './settings.ts';

const UNITS: Record<string, number> = { m: 1, мин: 1, h: 60, ч: 60, d: 1440, д: 1440, w: 10080, н: 10080 };

/** «10m», «2h», «1d», «1ч 30мин» → минуты. null, если не разобрать или больше 28 дней. */
export function parseDuration(input: string): number | null {
  const rx = /(\d+)\s*(мин|m|h|ч|d|д|w|н)/giu;
  let total = 0;
  let matched = '';
  for (const m of input.trim().toLowerCase().matchAll(rx)) {
    total += Number(m[1]) * UNITS[m[2]];
    matched += m[0];
  }
  if (!total || matched.replace(/\s/g, '') !== input.replace(/\s/g, '').toLowerCase()) return null;
  return total <= 28 * 1440 ? total : null;
}

export function formatDuration(min: number): string {
  if (min % 1440 === 0) return `${min / 1440} д`;
  if (min % 60 === 0) return `${min / 60} ч`;
  return min > 60 ? `${Math.floor(min / 60)} ч ${min % 60} мин` : `${min} мин`;
}

/** Наказание, которое срабатывает ровно на этом числе действующих предупреждений. */
export function escalationFor(warns: number, steps: EscalationStep[]): EscalationStep | null {
  return steps.find((s) => s.warns === warns) ?? null;
}

export interface HierarchyInput {
  moderatorId: string;
  targetId: string;
  ownerId: string;
  moderatorTop: number; // позиция высшей роли
  targetTop: number;
  botTop: number;
  botId?: string;
}

/** Можно ли модератору (и боту) наказать участника. Возвращает причину отказа или null. */
export function hierarchyError(h: HierarchyInput): string | null {
  if (h.targetId === h.moderatorId) return 'Нельзя наказать самого себя';
  if (h.botId && h.targetId === h.botId) return 'Бот не наказывает сам себя';
  if (h.targetId === h.ownerId) return 'Владельца сервера наказать нельзя';
  if (h.moderatorId !== h.ownerId && h.targetTop >= h.moderatorTop) return 'Роль участника не ниже вашей';
  if (h.targetTop >= h.botTop) return 'Роль участника выше роли бота — поднимите роль бота в настройках сервера';
  return null;
}

/** Подстановка переменных в приветствие: {user}, {name}, {server}, {count} */
export function renderWelcome(template: string, v: { userMention: string; name: string; server: string; count: number }): string {
  return template.replaceAll('{user}', v.userMention).replaceAll('{name}', v.name)
    .replaceAll('{server}', v.server).replaceAll('{count}', String(v.count));
}
