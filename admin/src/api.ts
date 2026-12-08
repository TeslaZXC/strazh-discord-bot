/* Запросы к API админки и форматирование */
export class ApiError extends Error {
  status: number;
  errors: string[];
  constructor(message: string, status: number, errors: string[] = []) {
    super(message);
    this.status = status;
    this.errors = errors;
  }
}

let onUnauthorized: () => void = () => {};
export const setUnauthorizedHandler = (fn: () => void) => { onUnauthorized = fn; };

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; query?: Record<string, unknown> } = {}): Promise<T> {
  const qs = opts.query ? `?${new URLSearchParams(Object.entries(opts.query).filter(([, v]) => v !== '' && v != null).map(([k, v]) => [k, String(v)]))}` : '';
  const res = await fetch(`/api${path}${qs}`, {
    method: opts.method ?? 'GET',
    credentials: 'same-origin',
    headers: opts.body !== undefined ? { 'Content-Type': 'application/json' } : {},
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const data = res.headers.get('content-type')?.includes('json') ? await res.json() : null;
  if (res.status === 401 && path !== '/auth/login') onUnauthorized();
  if (!res.ok) throw new ApiError(data?.error ?? `Ошибка ${res.status}`, res.status, data?.errors ?? []);
  return data as T;
}

export interface Case {
  id: number; number: number; type: string; user_id: string; user_tag: string; moderator_tag: string;
  reason: string; rule: string | null; duration_min: number | null; active: number; revoked_by: string | null; created_at: string;
}

export const TYPE_LABEL: Record<string, string> = {
  automod: 'Автомод', warn: 'Варн', timeout: 'Тайм-аут', untimeout: 'Снят тайм-аут', kick: 'Кик', ban: 'Бан', unban: 'Разбан',
};
export const TYPE_COLOR: Record<string, string> = {
  automod: '#8b8d94', warn: '#f5a524', timeout: '#f97316', kick: '#e5484d', ban: '#c2282d', untimeout: '#3ddc97', unban: '#3ddc97',
};
export const RULE_LABEL: Record<string, string> = {
  badWords: 'Запрещённые слова', invites: 'Приглашения', links: 'Ссылки', mentions: 'Упоминания', caps: 'Капс', flood: 'Флуд', repeats: 'Повторы',
};

const nf = new Intl.NumberFormat('ru-RU');
export const num = (n: number | null | undefined) => nf.format(n ?? 0);
export const caseNo = (n: number) => `#${String(n).padStart(4, '0')}`;
const parse = (s: string) => new Date(`${s.replace(' ', 'T')}Z`);
export function when(s: string) {
  const d = parse(s);
  const today = new Date().toDateString() === d.toDateString();
  return today ? d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}
export const minutes = (m: number) => (m % 1440 === 0 ? `${m / 1440} д` : m % 60 === 0 ? `${m / 60} ч` : `${m} мин`);
