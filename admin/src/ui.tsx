/* Общие элементы интерфейса и контекст приложения */
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';

export interface Guild { id: string; name: string; icon: string | null; members: number; demo: number }
export interface Status { bot: { online: boolean; tag: string | null; ping: number | null; guilds: number } }

export const AppCtx = createContext<{ guild: Guild | null; status: Status | null; toast: (t: string, kind?: 'ok' | 'error') => void }>({
  guild: null, status: null, toast: () => {},
});
export const useApp = () => useContext(AppCtx);

export function useToasts() {
  const [items, setItems] = useState<{ id: number; text: string; kind: string }[]>([]);
  const seq = useRef(0);
  const toast = useCallback((text: string, kind: 'ok' | 'error' = 'ok') => {
    const id = ++seq.current;
    setItems((x) => [...x, { id, text, kind }]);
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), 3500);
  }, []);
  const view = <div className="toasts" aria-live="polite">{items.map((t) => <div key={t.id} className={`toast ${t.kind}`}>{t.text}</div>)}</div>;
  return { toast, view };
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: ReactNode }) {
  return (
    <label className="switch">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span aria-hidden="true" />{label}
    </label>
  );
}

export function NumberField({ value, onChange, min, max, suffix, label }: { value: number; onChange: (v: number) => void; min: number; max: number; suffix?: string; label: string }) {
  return (
    <label className="num-field">
      <span>{label}</span>
      <span className="num-wrap">
        <input type="number" value={value} min={min} max={max} onChange={(e) => onChange(Number(e.target.value))} />
        {suffix && <small>{suffix}</small>}
      </span>
    </label>
  );
}

/** Ввод списка слов: Enter или запятая добавляют, крестик удаляет */
export function TagsInput({ value, onChange, placeholder }: { value: string[]; onChange: (v: string[]) => void; placeholder: string }) {
  const [draft, setDraft] = useState('');
  const add = () => {
    const words = draft.split(',').map((w) => w.trim().toLowerCase()).filter(Boolean);
    if (words.length) onChange([...new Set([...value, ...words])]);
    setDraft('');
  };
  return (
    <div className="tags-input">
      {value.map((w) => (
        <span key={w} className="chip">{w}<button type="button" aria-label={`Убрать ${w}`} onClick={() => onChange(value.filter((x) => x !== w))}>×</button></span>
      ))}
      <input value={draft} placeholder={value.length ? '' : placeholder} onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(); } if (e.key === 'Backspace' && !draft && value.length) onChange(value.slice(0, -1)); }}
        onBlur={add} />
    </div>
  );
}

export const Spinner = () => <div className="spinner" role="status" aria-label="Загрузка" />;

export function Pager({ page, pages, onPage }: { page: number; pages: number; onPage: (p: number) => void }) {
  if (pages <= 1) return null;
  return (
    <nav className="pager">
      <button className="btn btn-sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>Назад</button>
      <span className="mono muted">{page} / {pages}</span>
      <button className="btn btn-sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>Дальше</button>
    </nav>
  );
}
