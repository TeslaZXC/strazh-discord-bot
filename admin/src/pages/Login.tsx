import { useState, type FormEvent } from 'react';
import { api } from '../api.ts';

export default function Login({ onLogin }: { onLogin: (u: string) => void }) {
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try { onLogin((await api('/auth/login', { method: 'POST', body: { username, password } })).username); }
    catch (err: any) { setError(err.message); }
    finally { setBusy(false); }
  }
  return (
    <div className="login">
      <form className="card login-card" onSubmit={submit}>
        <div className="brand big">
          <svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="8" fill="#22242a" /><path d="M16 6l8 3v6c0 5-3.4 9-8 11-4.6-2-8-6-8-11V9z" fill="none" stroke="#3ddc97" strokeWidth="2" /><path d="M12.5 15.5l2.5 2.5 4.5-5" fill="none" stroke="#3ddc97" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
          Страж
        </div>
        <p className="muted">Модерация Discord-сервера: автомодерация, наказания, журнал</p>
        <label>Логин<input className="input" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required /></label>
        <label>Пароль<input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required autoFocus /></label>
        {error && <p className="err small" role="alert">{error}</p>}
        <button className="btn btn-primary" disabled={busy}>{busy ? 'Входим…' : 'Войти'}</button>
      </form>
    </div>
  );
}
