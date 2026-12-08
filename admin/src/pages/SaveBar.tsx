/* Плашка «Есть несохранённые изменения» внизу экрана */
export default function SaveBar({ dirty, busy, errors, onSave, onReset }: { dirty: boolean; busy: boolean; errors: string[]; onSave: () => void; onReset: () => void }) {
  if (!dirty && !errors.length) return null;
  return (
    <div className="savebar" role="region" aria-label="Сохранение">
      <div>
        {errors.length ? <ul className="err small">{errors.map((e) => <li key={e}>{e}</li>)}</ul> : <span>Есть несохранённые изменения</span>}
      </div>
      <button className="link" onClick={onReset} disabled={busy}>Отменить</button>
      <button className="btn btn-primary" onClick={onSave} disabled={busy}>{busy ? 'Сохраняем…' : 'Сохранить'}</button>
    </div>
  );
}
