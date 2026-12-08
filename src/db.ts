/* SQLite через встроенный node:sqlite. Все запросы синхронные и короткие — для бота модерации этого достаточно. */
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { defaultSettings, validateSettings, type GuildSettings } from './core/settings.ts';

const SCHEMA_VERSION = 1;
export type CaseType = 'warn' | 'timeout' | 'untimeout' | 'kick' | 'ban' | 'unban' | 'automod';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS guilds (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, icon TEXT, members INTEGER NOT NULL DEFAULT 0,
  owner_id TEXT, settings TEXT NOT NULL, demo INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS cases (
  id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE, number INTEGER NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('warn','timeout','untimeout','kick','ban','unban','automod')),
  user_id TEXT NOT NULL, user_tag TEXT NOT NULL, moderator_id TEXT, moderator_tag TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '', rule TEXT, duration_min INTEGER, active INTEGER NOT NULL DEFAULT 1,
  revoked_by TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE (guild_id, number)
);
CREATE INDEX IF NOT EXISTS idx_cases_user ON cases(guild_id, user_id, type, created_at);
CREATE INDEX IF NOT EXISTS idx_cases_time ON cases(guild_id, created_at DESC);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  type TEXT NOT NULL, user_id TEXT, user_tag TEXT, detail TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_events_time ON events(guild_id, created_at DESC);
CREATE TABLE IF NOT EXISTS stats (
  guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE, day TEXT NOT NULL,
  messages INTEGER NOT NULL DEFAULT 0, joins INTEGER NOT NULL DEFAULT 0, leaves INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (guild_id, day)
);
CREATE TABLE IF NOT EXISTS channels (guild_id TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (guild_id, id));
CREATE TABLE IF NOT EXISTS roles (guild_id TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL, color TEXT, position INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (guild_id, id));
`;

export class Store {
  db: DatabaseSync;

  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
    const v = (this.db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
    if (v !== 0 && v !== SCHEMA_VERSION) {
      for (const t of ['roles', 'channels', 'stats', 'events', 'cases', 'guilds']) this.db.exec(`DROP TABLE IF EXISTS ${t}`);
    }
    this.db.exec(SCHEMA);
    this.db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
  }

  all<T = any>(sql: string, ...p: any[]): T[] { return this.db.prepare(sql).all(...p) as T[]; }
  one<T = any>(sql: string, ...p: any[]): T | undefined { return this.db.prepare(sql).get(...p) as T | undefined; }
  run(sql: string, ...p: any[]) { return this.db.prepare(sql).run(...p); }
  private depth = 0;
  /** Транзакция; вложенные вызовы становятся точками сохранения (SAVEPOINT) */
  tx<T>(fn: () => T): T {
    const sp = `sp${this.depth}`;
    this.db.exec(this.depth ? `SAVEPOINT ${sp}` : 'BEGIN');
    this.depth++;
    try {
      const r = fn();
      this.depth--;
      this.db.exec(this.depth ? `RELEASE ${sp}` : 'COMMIT');
      return r;
    } catch (e) {
      this.depth--;
      this.db.exec(this.depth ? `ROLLBACK TO ${sp}; RELEASE ${sp}` : 'ROLLBACK');
      throw e;
    }
  }

  // ---------------------------------------------------------------- серверы и настройки
  upsertGuild(g: { id: string; name: string; icon?: string | null; members?: number; ownerId?: string; demo?: boolean }) {
    this.run(`INSERT INTO guilds (id, name, icon, members, owner_id, settings, demo) VALUES (?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT (id) DO UPDATE SET name = excluded.name, icon = excluded.icon, members = excluded.members,
              owner_id = excluded.owner_id, updated_at = datetime('now')`,
    g.id, g.name, g.icon ?? null, g.members ?? 0, g.ownerId ?? null, JSON.stringify(defaultSettings()), g.demo ? 1 : 0);
  }

  guilds() { return this.all('SELECT id, name, icon, members, demo FROM guilds ORDER BY demo, name'); }
  guild(id: string) { return this.one('SELECT id, name, icon, members, owner_id, demo FROM guilds WHERE id = ?', id); }

  settings(guildId: string): GuildSettings {
    const row = this.one<{ settings: string }>('SELECT settings FROM guilds WHERE id = ?', guildId);
    if (!row) return defaultSettings();
    try { return validateSettings(JSON.parse(row.settings)); } catch { return defaultSettings(); }
  }

  saveSettings(guildId: string, s: GuildSettings) {
    this.run('UPDATE guilds SET settings = ?, updated_at = datetime(\'now\') WHERE id = ?', JSON.stringify(s), guildId);
  }

  setMeta(guildId: string, channels: { id: string; name: string; position: number }[], roles: { id: string; name: string; color: string | null; position: number }[]) {
    this.tx(() => {
      this.run('DELETE FROM channels WHERE guild_id = ?', guildId);
      this.run('DELETE FROM roles WHERE guild_id = ?', guildId);
      for (const c of channels) this.run('INSERT INTO channels (guild_id, id, name, position) VALUES (?, ?, ?, ?)', guildId, c.id, c.name, c.position);
      for (const r of roles) this.run('INSERT INTO roles (guild_id, id, name, color, position) VALUES (?, ?, ?, ?, ?)', guildId, r.id, r.name, r.color, r.position);
    });
  }

  meta(guildId: string) {
    return {
      channels: this.all('SELECT id, name FROM channels WHERE guild_id = ? ORDER BY position, name', guildId),
      roles: this.all('SELECT id, name, color FROM roles WHERE guild_id = ? ORDER BY position DESC', guildId),
    };
  }

  // ---------------------------------------------------------------- кейсы
  addCase(c: { guildId: string; type: CaseType; userId: string; userTag: string; moderatorId?: string | null; moderatorTag: string;
    reason?: string; rule?: string | null; durationMin?: number | null; at?: string }) {
    return this.tx(() => {
      const number = (this.one<{ n: number }>('SELECT COALESCE(MAX(number), 0) + 1 AS n FROM cases WHERE guild_id = ?', c.guildId)!).n;
      this.run(`INSERT INTO cases (guild_id, number, type, user_id, user_tag, moderator_id, moderator_tag, reason, rule, duration_min, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now')))`,
      c.guildId, number, c.type, c.userId, c.userTag, c.moderatorId ?? null, c.moderatorTag, c.reason ?? '', c.rule ?? null,
      c.durationMin ?? null, c.at ?? null);
      return this.case(c.guildId, number)!;
    });
  }

  case(guildId: string, number: number) { return this.one('SELECT * FROM cases WHERE guild_id = ? AND number = ?', guildId, number); }

  /** Действующие предупреждения участника (ручные и от автомодерации) за срок жизни варна */
  activeWarns(guildId: string, userId: string, days: number): number {
    return (this.one<{ n: number }>(`SELECT COUNT(*) AS n FROM cases WHERE guild_id = ? AND user_id = ? AND type = 'warn'
      AND active = 1 AND created_at >= datetime('now', ?)`, guildId, userId, `-${days} days`)!).n;
  }

  revokeCase(guildId: string, number: number, by: string) {
    const r = this.run('UPDATE cases SET active = 0, revoked_by = ? WHERE guild_id = ? AND number = ? AND active = 1', by, guildId, number);
    return Number(r.changes) > 0;
  }

  cases(guildId: string, f: { type?: string; user?: string; active?: string; page?: number; per?: number }) {
    const cond = ['guild_id = ?'];
    const p: any[] = [guildId];
    if (f.type) { cond.push('type = ?'); p.push(f.type); }
    if (f.user) { cond.push('(user_tag LIKE ? OR user_id = ?)'); p.push(`%${f.user}%`, f.user); }
    if (f.active === '1') cond.push('active = 1');
    const where = cond.join(' AND ');
    const per = Math.min(100, Math.max(1, f.per ?? 25));
    const page = Math.max(1, f.page ?? 1);
    const total = (this.one<{ n: number }>(`SELECT COUNT(*) AS n FROM cases WHERE ${where}`, ...p)!).n;
    const items = this.all(`SELECT * FROM cases WHERE ${where} ORDER BY number DESC LIMIT ? OFFSET ?`, ...p, per, (page - 1) * per);
    return { items, total, page, pages: Math.max(1, Math.ceil(total / per)) };
  }

  // ---------------------------------------------------------------- события и статистика
  event(guildId: string, type: string, userId: string | null, userTag: string | null, detail = '', at?: string) {
    this.run(`INSERT INTO events (guild_id, type, user_id, user_tag, detail, created_at) VALUES (?, ?, ?, ?, ?, COALESCE(?, datetime('now')))`,
      guildId, type, userId, userTag, detail, at ?? null);
  }

  events(guildId: string, type: string | undefined, page = 1, per = 40) {
    const p: any[] = [guildId];
    let where = 'guild_id = ?';
    if (type) { where += ' AND type = ?'; p.push(type); }
    const total = (this.one<{ n: number }>(`SELECT COUNT(*) AS n FROM events WHERE ${where}`, ...p)!).n;
    const items = this.all(`SELECT * FROM events WHERE ${where} ORDER BY id DESC LIMIT ? OFFSET ?`, ...p, per, (Math.max(1, page) - 1) * per);
    return { items, total, page, pages: Math.max(1, Math.ceil(total / per)) };
  }

  bump(guildId: string, field: 'messages' | 'joins' | 'leaves', n = 1, day?: string) {
    this.run(`INSERT INTO stats (guild_id, day, ${field}) VALUES (?, COALESCE(?, date('now')), ?)
              ON CONFLICT (guild_id, day) DO UPDATE SET ${field} = ${field} + excluded.${field}`, guildId, day ?? null, n);
  }

  overview(guildId: string) {
    const g = this.guild(guildId);
    const n = (sql: string, ...p: any[]) => (this.one<{ n: number }>(sql, guildId, ...p)!).n ?? 0;
    return {
      guild: g,
      totals: {
        members: g?.members ?? 0,
        cases7: n(`SELECT COUNT(*) AS n FROM cases WHERE guild_id = ? AND type IN ('warn','timeout','kick','ban','automod') AND created_at >= datetime('now', '-7 days')`),
        activeWarns: n(`SELECT COUNT(*) AS n FROM cases WHERE guild_id = ? AND type = 'warn' AND active = 1 AND created_at >= datetime('now', ?)`,
          `-${this.settings(guildId).warnExpireDays} days`),
        automod7: n(`SELECT COUNT(*) AS n FROM cases WHERE guild_id = ? AND type = 'automod' AND created_at >= datetime('now', '-7 days')`),
        messages7: n(`SELECT COALESCE(SUM(messages), 0) AS n FROM stats WHERE guild_id = ? AND day >= date('now', '-6 days')`),
        joins7: n(`SELECT COALESCE(SUM(joins), 0) AS n FROM stats WHERE guild_id = ? AND day >= date('now', '-6 days')`),
      },
      byDay: this.all(`SELECT date(created_at) AS day, type, COUNT(*) AS n FROM cases WHERE guild_id = ?
                       AND type IN ('automod','warn','timeout','kick','ban') AND created_at >= date('now', '-13 days') GROUP BY 1, 2`, guildId),
      activity: this.all(`SELECT day, messages, joins, leaves FROM stats WHERE guild_id = ? AND day >= date('now', '-13 days') ORDER BY day`, guildId),
      rules: this.all(`SELECT rule, COUNT(*) AS n FROM cases WHERE guild_id = ? AND type = 'automod' AND created_at >= datetime('now', '-30 days')
                       GROUP BY rule ORDER BY n DESC`, guildId),
      topUsers: this.all(`SELECT user_id, user_tag, COUNT(*) AS n, SUM(type = 'automod') AS auto FROM cases WHERE guild_id = ?
                          AND type IN ('warn','automod','timeout','kick','ban') AND created_at >= datetime('now', '-30 days')
                          GROUP BY user_id ORDER BY n DESC LIMIT 5`, guildId),
      recent: this.all('SELECT * FROM cases WHERE guild_id = ? ORDER BY number DESC LIMIT 8', guildId),
    };
  }
}
