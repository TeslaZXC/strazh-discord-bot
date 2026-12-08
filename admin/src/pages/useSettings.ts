import { useEffect, useState } from 'react';
import { api, ApiError } from '../api.ts';
import { useApp } from '../ui.tsx';

/** Настройки сервера: черновик, признак изменений, сохранение с ошибками проверки */
export function useSettings() {
  const { guild, toast } = useApp();
  const [saved, setSaved] = useState<any>(null);
  const [draft, setDraft] = useState<any>(null);
  const [meta, setMeta] = useState<{ channels: { id: string; name: string }[]; roles: { id: string; name: string; color: string }[] }>({ channels: [], roles: [] });
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api(`/guilds/${guild!.id}/settings`).then((s) => { setSaved(s); setDraft(structuredClone(s)); });
    api(`/guilds/${guild!.id}/meta`).then(setMeta);
  }, [guild]);

  /** Изменить поле по пути: update('automod.caps.percent', 80) */
  const update = (path: string, value: unknown) => setDraft((d: any) => {
    const next = structuredClone(d);
    const keys = path.split('.');
    let o = next;
    for (const k of keys.slice(0, -1)) o = o[k];
    o[keys[keys.length - 1]] = value;
    return next;
  });

  async function save() {
    setBusy(true);
    setErrors([]);
    try {
      const s = await api(`/guilds/${guild!.id}/settings`, { method: 'PUT', body: draft });
      setSaved(s); setDraft(structuredClone(s));
      toast('Настройки сохранены, бот применяет их сразу');
    } catch (e) {
      if (e instanceof ApiError && e.errors.length) setErrors(e.errors); else toast((e as Error).message, 'error');
    } finally { setBusy(false); }
  }

  const dirty = saved && JSON.stringify(saved) !== JSON.stringify(draft);
  const reset = () => setDraft(structuredClone(saved));
  return { draft, update, save, reset, dirty, busy, errors, meta, guild };
}
