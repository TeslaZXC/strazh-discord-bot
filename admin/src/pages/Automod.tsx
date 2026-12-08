import { useEffect, useState } from 'react';
import { api, RULE_LABEL } from '../api.ts';
import { NumberField, Spinner, Switch, TagsInput } from '../ui.tsx';
import SaveBar from './SaveBar.tsx';
import { useSettings } from './useSettings.ts';

const SAMPLES = ['Заходите на мой сервер discord.gg/free', 'ПОЧЕМУ ОПЯТЬ НИЧЕГО НЕ РАБОТАЕТ', 'Лучшее к.а.з.и.н.о, ссылка в профиле', 'Документация: https://developer.mozilla.org/ru/', 'Кто-нибудь знает, как настроить ESLint?'];

/** Песочница: проверка текста текущими (сохранёнными) правилами сервера */
function Sandbox({ guildId, dirty }: { guildId: string; dirty: boolean }) {
  const [text, setText] = useState(SAMPLES[0]);
  const [mentions, setMentions] = useState(0);
  const [res, setRes] = useState<any>(null);
  useEffect(() => {
    const t = setTimeout(() => api(`/guilds/${guildId}/automod/test`, { method: 'POST', body: { content: text, mentions } }).then(setRes).catch(() => {}), 250);
    return () => clearTimeout(t);
  }, [text, mentions, guildId, dirty]);
  return (
    <section className="card sandbox">
      <div className="card-head"><h2>Песочница</h2><span className="muted small">{dirty ? 'Проверка по сохранённым правилам' : 'Правила как в Discord'}</span></div>
      <div className="msg-preview">
        <span className="msg-avatar">N</span>
        <div className="msg-body">
          <div className="msg-head"><b>nightcoder</b><span className="muted small">сегодня в 21:14</span></div>
          <p className={res?.violation ? 'struck' : ''}>{text || <span className="muted">Пустое сообщение</span>}</p>
        </div>
      </div>
      <div className={`verdict ${res?.violation ? 'bad' : 'good'}`} aria-live="polite">
        {res?.violation ? <><b>Удалено: {RULE_LABEL[res.violation.rule]}</b><span>{res.violation.detail}{res.action === 'delete_warn' ? ' · автору выдан варн' : ''}</span></>
          : <><b>Сообщение пройдёт</b><span>Ни одно включённое правило не сработало</span></>}
      </div>
      <textarea className="input" rows={3} value={text} onChange={(e) => setText(e.target.value)} aria-label="Текст сообщения" />
      <div className="row">
        <NumberField label="Упоминаний в сообщении" value={mentions} min={0} max={50} onChange={setMentions} />
      </div>
      <div className="samples">{SAMPLES.map((s) => <button key={s} className="chip ghost" onClick={() => setText(s)}>{s.slice(0, 28)}{s.length > 28 ? '…' : ''}</button>)}</div>
    </section>
  );
}

export default function Automod() {
  const s = useSettings();
  if (!s.draft) return <Spinner />;
  const a = s.draft.automod;
  const u = (p: string) => (v: unknown) => s.update(`automod.${p}`, v);
  const toggleIn = (path: string, list: string[], id: string) => u(path)(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  return (
    <div className="page">
      <header className="page-head">
        <div><h1>Автомодерация</h1><p className="muted">Бот удаляет сообщение по первому сработавшему правилу. Модераторы и роли-исключения не проверяются</p></div>
        <Switch checked={a.enabled} onChange={u('enabled')} label={a.enabled ? 'Включена' : 'Выключена'} />
      </header>
      <div className="automod-grid">
        <div className="rules">
          <section className="card rule">
            <div className="rule-head"><Switch checked={a.badWords.enabled} onChange={u('badWords.enabled')} /><div><h2>Запрещённые слова</h2><p className="muted small">Ловит начало слова, «ё», замены цифрами и разрядку «с.л.о.в.о»</p></div></div>
            <TagsInput value={a.badWords.words} onChange={u('badWords.words')} placeholder="Слово и Enter" />
          </section>
          <section className="card rule">
            <div className="rule-head"><Switch checked={a.invites.enabled} onChange={u('invites.enabled')} /><div><h2>Приглашения на другие серверы</h2><p className="muted small">discord.gg, discord.com/invite и короткие ссылки</p></div></div>
          </section>
          <section className="card rule">
            <div className="rule-head"><Switch checked={a.links.enabled} onChange={u('links.enabled')} /><div><h2>Ссылки</h2><p className="muted small">Разрешены только домены из списка и их поддомены</p></div></div>
            <TagsInput value={a.links.allow} onChange={u('links.allow')} placeholder="github.com" />
          </section>
          <section className="card rule">
            <div className="rule-head"><Switch checked={a.mentions.enabled} onChange={u('mentions.enabled')} /><div><h2>Массовые упоминания</h2></div></div>
            <div className="row"><NumberField label="Больше чем" suffix="упоминаний" value={a.mentions.max} min={1} max={50} onChange={u('mentions.max')} /></div>
          </section>
          <section className="card rule">
            <div className="rule-head"><Switch checked={a.caps.enabled} onChange={u('caps.enabled')} /><div><h2>Капс</h2></div></div>
            <div className="row">
              <NumberField label="Заглавных от" suffix="%" value={a.caps.percent} min={50} max={100} onChange={u('caps.percent')} />
              <NumberField label="В сообщениях от" suffix="символов" value={a.caps.minLength} min={4} max={200} onChange={u('caps.minLength')} />
            </div>
          </section>
          <section className="card rule">
            <div className="rule-head"><Switch checked={a.flood.enabled} onChange={u('flood.enabled')} /><div><h2>Флуд</h2></div></div>
            <div className="row">
              <NumberField label="Сообщений" value={a.flood.messages} min={3} max={30} onChange={u('flood.messages')} />
              <NumberField label="За" suffix="секунд" value={a.flood.seconds} min={2} max={120} onChange={u('flood.seconds')} />
            </div>
          </section>
          <section className="card rule">
            <div className="rule-head"><Switch checked={a.repeats.enabled} onChange={u('repeats.enabled')} /><div><h2>Повтор сообщений</h2></div></div>
            <div className="row">
              <NumberField label="Одинаковых" value={a.repeats.count} min={2} max={20} onChange={u('repeats.count')} />
              <NumberField label="За" suffix="секунд" value={a.repeats.seconds} min={10} max={3600} onChange={u('repeats.seconds')} />
            </div>
          </section>
          <section className="card rule">
            <h2>Что делать с нарушителем</h2>
            <div className="seg" role="radiogroup">
              <button className={a.action === 'delete' ? 'on' : ''} onClick={() => u('action')('delete')}>Только удалить</button>
              <button className={a.action === 'delete_warn' ? 'on' : ''} onClick={() => u('action')('delete_warn')}>Удалить и выдать варн</button>
            </div>
            <h2 className="mt">Не проверять каналы</h2>
            <div className="pick">{s.meta.channels.map((c) => <button key={c.id} className={`chip ${a.ignoredChannels.includes(c.id) ? 'on' : 'ghost'}`} onClick={() => toggleIn('ignoredChannels', a.ignoredChannels, c.id)}>#{c.name}</button>)}</div>
            <h2 className="mt">Не проверять роли</h2>
            <div className="pick">{s.meta.roles.map((r) => <button key={r.id} className={`chip ${a.ignoredRoles.includes(r.id) ? 'on' : 'ghost'}`} onClick={() => toggleIn('ignoredRoles', a.ignoredRoles, r.id)}><i style={{ background: r.color }} />{r.name}</button>)}</div>
          </section>
        </div>
        <Sandbox guildId={s.guild!.id} dirty={!!s.dirty} />
      </div>
      <SaveBar dirty={!!s.dirty} busy={s.busy} errors={s.errors} onSave={s.save} onReset={s.reset} />
    </div>
  );
}
