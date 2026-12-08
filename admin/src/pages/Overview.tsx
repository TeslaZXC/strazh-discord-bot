import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { api, caseNo, num, RULE_LABEL, TYPE_COLOR, TYPE_LABEL, when, type Case } from '../api.ts';
import { Spinner, useApp } from '../ui.tsx';

const TYPES = ['automod', 'warn', 'timeout', 'kick', 'ban'];

export default function Overview() {
  const { guild } = useApp();
  const [o, setO] = useState<any>(null);
  useEffect(() => { api(`/guilds/${guild!.id}/overview`).then(setO); }, [guild]);

  const days = useMemo(() => {
    if (!o) return [];
    return Array.from({ length: 14 }, (_, i) => {
      const d = new Date(Date.now() - (13 - i) * 86400000).toISOString().slice(0, 10);
      const parts = TYPES.map((t) => ({ t, n: o.byDay.find((r: any) => r.day === d && r.type === t)?.n ?? 0 }));
      const act = o.activity.find((a: any) => a.day === d);
      return { d, parts, total: parts.reduce((a, p) => a + p.n, 0), messages: act?.messages ?? 0 };
    });
  }, [o]);
  if (!o) return <Spinner />;
  const peak = Math.max(5, ...days.map((d) => d.total));
  const ruleMax = Math.max(1, ...o.rules.map((r: any) => r.n));
  const t = o.totals;

  return (
    <div className="page">
      <header className="page-head">
        <div><h1>{o.guild.name}</h1><p className="muted">Модерация за последние две недели</p></div>
      </header>
      <section className="stats">
        <div className="stat"><span>Участников</span><b>{num(t.members)}</b><small>+{num(t.joins7)} за неделю</small></div>
        <div className="stat"><span>Нарушений за 7 дней</span><b>{num(t.cases7)}</b><small>на {num(t.messages7)} сообщений</small></div>
        <div className="stat"><span>Удалено автомодерацией</span><b className="accent">{num(t.automod7)}</b><small>за 7 дней, без участия модераторов</small></div>
        <div className="stat"><span>Действующих варнов</span><b>{num(t.activeWarns)}</b><small>по сроку жизни из настроек</small></div>
      </section>

      <div className="grid-2">
        <section className="card">
          <div className="card-head"><h2>Нарушения по дням</h2>
            <div className="legend">{TYPES.map((x) => <span key={x}><i style={{ background: TYPE_COLOR[x] }} />{TYPE_LABEL[x]}</span>)}</div>
          </div>
          <div className="bars">
            {days.map((d) => (
              <div key={d.d} className="bar-col" title={`${d.d}: ${d.total} нарушений, ${d.messages} сообщений`}>
                <span className="bar-n mono">{d.total || ''}</span>
                <div className="bar" style={{ height: `${(d.total / peak) * 100}%` }}>
                  {d.parts.filter((p) => p.n).map((p) => <i key={p.t} style={{ flex: p.n, background: TYPE_COLOR[p.t] }} />)}
                </div>
                <span className="bar-d mono">{d.d.slice(8)}</span>
              </div>
            ))}
          </div>
        </section>
        <section className="card">
          <div className="card-head"><h2>Сработавшие правила</h2><span className="muted small">30 дней</span></div>
          <ul className="rank">
            {o.rules.map((r: any) => (
              <li key={r.rule}><span>{RULE_LABEL[r.rule] ?? r.rule}</span><span className="mono">{r.n}</span><i style={{ width: `${(r.n / ruleMax) * 100}%` }} /></li>
            ))}
          </ul>
          <div className="card-head sub"><h2>Чаще всех нарушают</h2></div>
          <ul className="rank">
            {o.topUsers.map((u: any) => (
              <li key={u.user_id}><Link to={`/cases?user=${encodeURIComponent(u.user_tag)}`}>@{u.user_tag}</Link><span className="mono muted">{u.n} · авто {u.auto}</span></li>
            ))}
          </ul>
        </section>
      </div>

      <section className="card">
        <div className="card-head"><h2>Последние кейсы</h2><Link to="/cases" className="small">Все нарушения</Link></div>
        <ul className="feed">
          {o.recent.map((c: Case) => (
            <li key={c.id} className={c.active ? '' : 'revoked'}>
              <span className="case-no mono">{caseNo(c.number)}</span>
              <span className="type" style={{ ['--c' as any]: TYPE_COLOR[c.type] }}>{TYPE_LABEL[c.type]}</span>
              <span className="feed-main"><b>@{c.user_tag}</b> <span className="muted">{c.reason}</span></span>
              <span className="muted small">{c.moderator_tag}</span>
              <span className="mono muted small">{when(c.created_at)}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
