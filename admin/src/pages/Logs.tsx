import { useEffect, useState } from 'react';
import { api, when } from '../api.ts';
import { Pager, Spinner, useApp } from '../ui.tsx';

const TYPES: Record<string, string> = { join: 'Вход', leave: 'Выход', settings: 'Настройки', revoke: 'Отмена кейса', clear: 'Очистка' };

export default function Logs() {
  const { guild } = useApp();
  const [type, setType] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<any>(null);
  useEffect(() => { api(`/guilds/${guild!.id}/events`, { query: { type, page } }).then(setData); }, [guild, type, page]);
  return (
    <div className="page">
      <header className="page-head"><div><h1>Журнал</h1><p className="muted">Входы и выходы участников, изменения настроек, действия в админке</p></div></header>
      <div className="toolbar card">
        <div className="seg" role="group" aria-label="Тип события">
          {['', ...Object.keys(TYPES)].map((t) => <button key={t} className={type === t ? 'on' : ''} onClick={() => { setType(t); setPage(1); }}>{t ? TYPES[t] : 'Все'}</button>)}
        </div>
      </div>
      {!data ? <Spinner /> : (
        <section className="card table-card">
          <table className="table">
            <thead><tr><th>Когда</th><th>Событие</th><th>Кто</th><th>Подробности</th></tr></thead>
            <tbody>
              {data.items.map((e: any) => (
                <tr key={e.id}>
                  <td className="mono muted nowrap">{when(e.created_at)}</td>
                  <td><span className={`ev ev-${e.type}`}>{TYPES[e.type] ?? e.type}</span></td>
                  <td>{e.user_tag ? `@${e.user_tag}` : '—'}</td>
                  <td className="muted">{e.detail}</td>
                </tr>
              ))}
              {!data.items.length && <tr><td colSpan={4} className="empty">Событий пока нет</td></tr>}
            </tbody>
          </table>
        </section>
      )}
      {data && <Pager page={page} pages={data.pages} onPage={setPage} />}
    </div>
  );
}
