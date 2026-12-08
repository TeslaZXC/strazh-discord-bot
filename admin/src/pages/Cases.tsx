import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { api, caseNo, minutes, RULE_LABEL, TYPE_COLOR, TYPE_LABEL, when, type Case } from '../api.ts';
import { Pager, Spinner, useApp } from '../ui.tsx';

export default function Cases() {
  const { guild, toast, status } = useApp();
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState<{ items: Case[]; total: number; pages: number } | null>(null);
  const [user, setUser] = useState(params.get('user') ?? '');
  const type = params.get('type') ?? '';
  const active = params.get('active') ?? '';
  const page = Number(params.get('page') ?? 1);

  const set = (k: string, v: string) => { const p = new URLSearchParams(params); if (v) p.set(k, v); else p.delete(k); if (k !== 'page') p.delete('page'); setParams(p, { replace: true }); };
  const load = () => api(`/guilds/${guild!.id}/cases`, { query: { type, active, page, user: params.get('user') ?? '' } }).then(setData);
  useEffect(() => { load(); }, [params]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const t = setTimeout(() => { if (user !== (params.get('user') ?? '')) set('user', user); }, 300); return () => clearTimeout(t); }, [user]); // eslint-disable-line

  async function revoke(c: Case) {
    const lift = ['timeout', 'ban'].includes(c.type) && status?.bot.online;
    if (!confirm(`Отменить кейс ${caseNo(c.number)}?${lift ? ' Наказание будет снято и в Discord.' : ''}`)) return;
    try { await api(`/guilds/${guild!.id}/cases/${c.number}/revoke`, { method: 'POST', body: {} }); toast(`Кейс ${caseNo(c.number)} отменён`); load(); }
    catch (e: any) { toast(e.message, 'error'); }
  }

  return (
    <div className="page">
      <header className="page-head"><div><h1>Нарушения</h1><p className="muted">{data ? `${data.total} кейсов` : 'Загрузка…'}</p></div></header>
      <div className="toolbar card">
        <input className="input grow" type="search" placeholder="Участник" value={user} onChange={(e) => setUser(e.target.value)} aria-label="Участник" />
        <div className="seg" role="group" aria-label="Тип">
          {['', 'automod', 'warn', 'timeout', 'kick', 'ban'].map((t) => (
            <button key={t} className={type === t ? 'on' : ''} onClick={() => set('type', t)}>{t ? TYPE_LABEL[t] : 'Все'}</button>
          ))}
        </div>
        <label className="check"><input type="checkbox" checked={active === '1'} onChange={(e) => set('active', e.target.checked ? '1' : '')} /> Только действующие</label>
      </div>
      {!data ? <Spinner /> : (
        <section className="card table-card">
          <table className="table">
            <thead><tr><th>Кейс</th><th>Тип</th><th>Участник</th><th>Причина</th><th>Модератор</th><th>Когда</th><th /></tr></thead>
            <tbody>
              {data.items.map((c) => (
                <tr key={c.id} className={c.active ? '' : 'revoked'}>
                  <td className="mono">{caseNo(c.number)}</td>
                  <td><span className="type" style={{ ['--c' as any]: TYPE_COLOR[c.type] }}>{TYPE_LABEL[c.type]}</span></td>
                  <td><b>@{c.user_tag}</b></td>
                  <td>
                    {c.rule && <span className="tag">{RULE_LABEL[c.rule] ?? c.rule}</span>} {c.reason}
                    {c.duration_min ? <span className="muted"> · {minutes(c.duration_min)}</span> : null}
                    {!c.active && <div className="small muted">Отменён: {c.revoked_by}</div>}
                  </td>
                  <td className="muted">{c.moderator_tag}</td>
                  <td className="mono muted nowrap">{when(c.created_at)}</td>
                  <td className="num">{c.active && ['warn', 'timeout', 'ban'].includes(c.type) ? <button className="link small" onClick={() => revoke(c)}>Отменить</button> : null}</td>
                </tr>
              ))}
              {!data.items.length && <tr><td colSpan={7} className="empty">Кейсов с такими условиями нет</td></tr>}
            </tbody>
          </table>
        </section>
      )}
      {data && <Pager page={page} pages={data.pages} onPage={(p) => set('page', String(p))} />}
    </div>
  );
}
