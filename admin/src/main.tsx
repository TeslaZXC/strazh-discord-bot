import { StrictMode, lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, NavLink, Navigate, Route, Routes, useNavigate } from 'react-router';
import { api, setUnauthorizedHandler } from './api.ts';
import { AppCtx, Spinner, useToasts, type Guild, type Status } from './ui.tsx';
import Login from './pages/Login.tsx';
import './styles.css';

const Overview = lazy(() => import('./pages/Overview.tsx'));
const Cases = lazy(() => import('./pages/Cases.tsx'));
const Automod = lazy(() => import('./pages/Automod.tsx'));
const Punish = lazy(() => import('./pages/Punish.tsx'));
const Welcome = lazy(() => import('./pages/Welcome.tsx'));
const Logs = lazy(() => import('./pages/Logs.tsx'));

const NAV: [string, string, string][] = [
  ['/', 'Обзор', 'M4 19V9m6 10V5m6 14v-7'],
  ['/cases', 'Нарушения', 'M12 8v5m0 3.5v.5M10.3 3.9L2.6 17.3A2 2 0 0 0 4.3 20h15.4a2 2 0 0 0 1.7-2.7L13.7 3.9a2 2 0 0 0-3.4 0z'],
  ['/automod', 'Автомодерация', 'M12 3l8 3v6c0 5-3.4 8.5-8 10-4.6-1.5-8-5-8-10V6z'],
  ['/punish', 'Наказания', 'M4 7h16M4 12h10M4 17h6'],
  ['/welcome', 'Приветствие', 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z'],
  ['/logs', 'Журнал', 'M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z'],
];

function Shell({ onLogout }: { onLogout: () => void }) {
  const [guilds, setGuilds] = useState<Guild[] | null>(null);
  const [gid, setGid] = useState(() => { try { return localStorage.getItem('strazh_guild') ?? ''; } catch { return ''; } });
  const [status, setStatus] = useState<Status | null>(null);
  const { toast, view } = useToasts();

  useEffect(() => {
    api<Guild[]>('/guilds').then(setGuilds);
    const load = () => api<Status>('/status').then(setStatus).catch(() => {});
    load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, []);
  const guild = guilds?.find((g) => g.id === gid) ?? guilds?.[0] ?? null;
  const pick = (id: string) => { setGid(id); try { localStorage.setItem('strazh_guild', id); } catch { /* приватный режим */ } };

  if (!guilds) return <Spinner />;
  const bot = status?.bot;
  return (
    <AppCtx.Provider value={{ guild, status, toast }}>
      <div className="shell">
        <aside className="side">
          <div className="brand">
            <svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="8" fill="#22242a" /><path d="M16 6l8 3v6c0 5-3.4 9-8 11-4.6-2-8-6-8-11V9z" fill="none" stroke="#3ddc97" strokeWidth="2" /><path d="M12.5 15.5l2.5 2.5 4.5-5" fill="none" stroke="#3ddc97" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
            Страж
          </div>
          {guilds.length > 0 && (
            <label className="guild-pick">
              <span className="avatar">{guild?.icon ? <img src={guild.icon} alt="" /> : guild?.name.slice(0, 1)}</span>
              <select value={guild?.id} onChange={(e) => pick(e.target.value)} aria-label="Сервер">
                {guilds.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
              </select>
            </label>
          )}
          <nav>
            {NAV.map(([to, label, d]) => (
              <NavLink key={to} to={to} end={to === '/'} className="nav-item">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
                {label}
              </NavLink>
            ))}
          </nav>
          <div className="side-foot">
            <div className={`bot-state ${bot?.online ? 'on' : ''}`}>
              <i />{bot?.online ? <>Бот в сети <span className="mono">{bot.ping} мс</span></> : 'Демо-режим: токен не задан'}
            </div>
            <button className="link small" onClick={onLogout}>Выйти</button>
          </div>
        </aside>
        <main className="main">
          {!guild ? <div className="page"><h1>Серверов пока нет</h1><p className="muted">Пригласите бота на сервер — он появится здесь</p></div> : (
            <Suspense fallback={<Spinner />}>
              <Routes>
                <Route path="/" element={<Overview key={guild.id} />} />
                <Route path="/cases" element={<Cases key={guild.id} />} />
                <Route path="/automod" element={<Automod key={guild.id} />} />
                <Route path="/punish" element={<Punish key={guild.id} />} />
                <Route path="/welcome" element={<Welcome key={guild.id} />} />
                <Route path="/logs" element={<Logs key={guild.id} />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </Suspense>
          )}
        </main>
      </div>
      {view}
    </AppCtx.Provider>
  );
}

function App() {
  const [user, setUser] = useState<string | null | undefined>(undefined);
  const navigate = useNavigate();
  useEffect(() => { api<{ username: string | null }>('/auth/me').then((r) => setUser(r.username)).catch(() => setUser(null)); }, []);
  useEffect(() => setUnauthorizedHandler(() => setUser(null)), []);
  const logout = useCallback(async () => { await api('/auth/logout', { method: 'POST', body: {} }); setUser(null); navigate('/'); }, [navigate]);
  if (user === undefined) return <Spinner />;
  if (!user) return <Login onLogin={setUser} />;
  return <Shell onLogout={logout} />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode><BrowserRouter><App /></BrowserRouter></StrictMode>,
);
