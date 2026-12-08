import { num } from '../api.ts';
import { Spinner, Switch } from '../ui.tsx';
import SaveBar from './SaveBar.tsx';
import { useSettings } from './useSettings.ts';

const VARS: [string, string][] = [['{user}', 'упоминание'], ['{name}', 'имя'], ['{server}', 'сервер'], ['{count}', 'номер участника']];

export default function Welcome() {
  const s = useSettings();
  if (!s.draft) return <Spinner />;
  const w = s.draft.welcome;
  const channel = s.meta.channels.find((c) => c.id === w.channelId);
  const role = s.meta.roles.find((r) => r.id === w.autoroleId);
  const preview = w.message
    .replaceAll('{user}', '\u0000@frontend_fox\u0000').replaceAll('{name}', 'frontend_fox')
    .replaceAll('{server}', s.guild!.name).replaceAll('{count}', num(s.guild!.members + 1))
    .split('\u0000');

  return (
    <div className="page">
      <header className="page-head">
        <div><h1>Приветствие</h1><p className="muted">Сообщение новому участнику и роль, которая выдаётся при входе</p></div>
        <Switch checked={w.enabled} onChange={(v) => s.update('welcome.enabled', v)} label={w.enabled ? 'Включено' : 'Выключено'} />
      </header>
      <div className="grid-2">
        <section className="card form">
          <label className="num-field"><span>Канал</span>
            <select className="input" value={w.channelId ?? ''} onChange={(e) => s.update('welcome.channelId', e.target.value || null)}>
              <option value="">Не выбран</option>
              {s.meta.channels.map((c) => <option key={c.id} value={c.id}>#{c.name}</option>)}
            </select></label>
          <label className="num-field"><span>Текст</span>
            <textarea className="input" rows={5} maxLength={1000} value={w.message} onChange={(e) => s.update('welcome.message', e.target.value)} /></label>
          <div className="pick">{VARS.map(([v, l]) => <button key={v} className="chip ghost" onClick={() => s.update('welcome.message', `${w.message} ${v}`)}><span className="mono">{v}</span> {l}</button>)}</div>
          <label className="num-field"><span>Автороль</span>
            <select className="input" value={w.autoroleId ?? ''} onChange={(e) => s.update('welcome.autoroleId', e.target.value || null)}>
              <option value="">Не выдавать</option>
              {s.meta.roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select></label>
          <p className="muted small">Роль бота должна быть выше выдаваемой роли — так устроены права в Discord</p>
        </section>
        <section className="card">
          <div className="card-head"><h2>Так увидят участники</h2><span className="muted small mono">#{channel?.name ?? 'канал не выбран'}</span></div>
          <div className="chat">
            <div className="sys">→ <b>frontend_fox</b> присоединился к серверу{role && <> · роль <span className="role" style={{ color: role.color }}>@{role.name}</span></>}</div>
            <div className="msg-preview">
              <span className="msg-avatar bot">
                <svg viewBox="0 0 32 32" aria-hidden="true"><path d="M16 6l8 3v6c0 5-3.4 9-8 11-4.6-2-8-6-8-11V9z" fill="none" stroke="#3ddc97" strokeWidth="2.4" /></svg>
              </span>
              <div className="msg-body">
                <div className="msg-head"><b>Страж</b><span className="bot-tag">БОТ</span><span className="muted small">сегодня в 21:15</span></div>
                <p>{preview.map((p: string, i: number) => (p.startsWith('@') && i % 2 ? <span key={i} className="mention">{p}</span> : p))}</p>
              </div>
            </div>
          </div>
          {!w.enabled && <p className="muted small">Приветствие выключено — бот только выдаст роль</p>}
        </section>
      </div>
      <SaveBar dirty={!!s.dirty} busy={s.busy} errors={s.errors} onSave={s.save} onReset={s.reset} />
    </div>
  );
}
