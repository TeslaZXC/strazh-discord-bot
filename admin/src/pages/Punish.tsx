import { minutes } from '../api.ts';
import { NumberField, Spinner } from '../ui.tsx';
import SaveBar from './SaveBar.tsx';
import { useSettings } from './useSettings.ts';

const ACTIONS: Record<string, string> = { timeout: 'Тайм-аут', kick: 'Кик', ban: 'Бан' };

export default function Punish() {
  const s = useSettings();
  if (!s.draft) return <Spinner />;
  const steps: any[] = s.draft.escalation;
  const set = (i: number, patch: any) => s.update('escalation', steps.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const add = () => s.update('escalation', [...steps, { warns: (steps.at(-1)?.warns ?? 0) + 2, action: 'timeout', minutes: 60 }]);

  return (
    <div className="page">
      <header className="page-head"><div><h1>Наказания</h1><p className="muted">Лестница: когда у участника набирается нужное число действующих предупреждений, бот наказывает сам</p></div></header>
      <section className="card">
        <div className="ladder">
          {steps.map((st, i) => (
            <div key={i} className="step">
              <span className="step-n mono">{st.warns}</span>
              <div className="step-body">
                <NumberField label="Предупреждений" value={st.warns} min={1} max={50} onChange={(v) => set(i, { warns: v })} />
                <label className="num-field"><span>Наказание</span>
                  <select className="input" value={st.action} onChange={(e) => set(i, { action: e.target.value, minutes: e.target.value === 'timeout' ? st.minutes ?? 60 : undefined })}>
                    {Object.entries(ACTIONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select></label>
                {st.action === 'timeout' && <NumberField label="Тайм-аут" suffix={`мин · ${minutes(st.minutes || 1)}`} value={st.minutes} min={1} max={40320} onChange={(v) => set(i, { minutes: v })} />}
              </div>
              <button className="link small danger" onClick={() => s.update('escalation', steps.filter((_, j) => j !== i))}>Убрать</button>
            </div>
          ))}
        </div>
        <button className="btn" onClick={add} disabled={steps.length >= 10}>Добавить ступень</button>
      </section>
      <section className="card">
        <h2>Срок жизни предупреждения</h2>
        <p className="muted small">Старые предупреждения перестают учитываться в лестнице, но остаются в истории</p>
        <div className="row"><NumberField label="Действует" suffix="дней" value={s.draft.warnExpireDays} min={1} max={365} onChange={(v) => s.update('warnExpireDays', v)} /></div>
      </section>
      <section className="card">
        <h2>Канал журнала</h2>
        <p className="muted small">Сюда бот пишет каждое наказание с номером кейса</p>
        <select className="input" value={s.draft.logChannelId ?? ''} onChange={(e) => s.update('logChannelId', e.target.value || null)} aria-label="Канал журнала">
          <option value="">Не писать</option>
          {s.meta.channels.map((c) => <option key={c.id} value={c.id}>#{c.name}</option>)}
        </select>
      </section>
      <SaveBar dirty={!!s.dirty} busy={s.busy} errors={s.errors} onSave={s.save} onReset={s.reset} />
    </div>
  );
}
