/**
 * SQLite persistence for the main-controller flow ledger.
 * The database is isolated at dataDir/mcflow.sqlite3.
 */
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const DDL = `
CREATE TABLE IF NOT EXISTS projects (
  project_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  goal TEXT NOT NULL,
  repo TEXT NOT NULL,
  branch TEXT NOT NULL,
  stage TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS steps (
  step_id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  title TEXT NOT NULL,
  agent TEXT,
  task_id TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING',
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS events (
  event_id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id TEXT NOT NULL,
  step_id TEXT,
  actor TEXT NOT NULL,
  detail TEXT NOT NULL,
  created_at TEXT NOT NULL
);
`;

export const nowIso = () => new Date().toISOString();
export const newId = (prefix) => `${prefix}-${randomUUID()}`;

const LEGACY_COLUMNS = {
  projects: {
    project_id: "TEXT NOT NULL DEFAULT ''",
    name: "TEXT NOT NULL DEFAULT ''",
    goal: "TEXT NOT NULL DEFAULT ''",
    repo: "TEXT NOT NULL DEFAULT ''",
    branch: "TEXT NOT NULL DEFAULT ''",
    stage: "TEXT NOT NULL DEFAULT ''",
    status: "TEXT NOT NULL DEFAULT 'ACTIVE'",
    created_at: "TEXT NOT NULL DEFAULT ''",
    updated_at: "TEXT NOT NULL DEFAULT ''"
  },
  steps: {
    step_id: "TEXT NOT NULL DEFAULT ''",
    project_id: "TEXT NOT NULL DEFAULT ''",
    seq: "INTEGER NOT NULL DEFAULT 0",
    title: "TEXT NOT NULL DEFAULT ''",
    agent: "TEXT",
    task_id: "TEXT",
    status: "TEXT NOT NULL DEFAULT 'PENDING'",
    note: "TEXT NOT NULL DEFAULT ''",
    created_at: "TEXT NOT NULL DEFAULT ''",
    updated_at: "TEXT NOT NULL DEFAULT ''"
  },
  events: {
    event_id: "INTEGER",
    project_id: "TEXT NOT NULL DEFAULT ''",
    step_id: "TEXT",
    actor: "TEXT NOT NULL DEFAULT 'system'",
    detail: "TEXT NOT NULL DEFAULT '{}'",
    created_at: "TEXT NOT NULL DEFAULT ''"
  }
};

function ensureColumns(db, table, columns) {
  const existing = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((row) => row.name));
  for (const [name, definition] of Object.entries(columns)) {
    if (!existing.has(name)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
    }
  }
}

export class McFlowDb {
  constructor(dbPath) {
    mkdirSync(dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA foreign_keys = ON');
    this.db.exec(DDL);
    // Migrate before creating indexes so partially old tables can be upgraded safely.
    for (const [table, columns] of Object.entries(LEGACY_COLUMNS)) {
      ensureColumns(this.db, table, columns);
    }
    // An ALTER-added event_id is not AUTOINCREMENT; backfill it from SQLite rowid.
    this.db.exec('UPDATE events SET event_id = rowid WHERE event_id IS NULL');
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_mc_steps_project_seq ON steps(project_id, seq)');
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_mc_events_project_event ON events(project_id, event_id DESC)');
  }

  close() {
    try { this.db.close(); } catch { /* already closed */ }
  }

  #run(sql, ...args) { return this.db.prepare(sql).run(...args); }
  #get(sql, ...args) { return this.db.prepare(sql).get(...args) ?? null; }
  #all(sql, ...args) { return this.db.prepare(sql).all(...args); }

  createProject({ name, goal, repo, branch }) {
    const id = newId('mcproj');
    const now = nowIso();
    this.#run(
      `INSERT INTO projects(project_id,name,goal,repo,branch,stage,status,created_at,updated_at)
       VALUES(?,?,?,?,?,'','ACTIVE',?,?)`,
      id, name, goal, repo, branch, now, now,
    );
    return this.getProject(id);
  }

  getProject(projectId) {
    return this.#get('SELECT * FROM projects WHERE project_id=?', projectId);
  }

  listProjects() {
    return this.#all('SELECT * FROM projects ORDER BY updated_at DESC, project_id ASC');
  }

  updateProject(projectId, fields) {
    const allowed = new Set(['stage', 'status']);
    const entries = Object.entries(fields).filter(([key]) => allowed.has(key));
    if (!entries.length) return this.getProject(projectId);
    const setSql = entries.map(([key]) => `${key}=?`).join(', ');
    this.#run(
      `UPDATE projects SET ${setSql}, updated_at=? WHERE project_id=?`,
      ...entries.map(([, value]) => value), nowIso(), projectId,
    );
    return this.getProject(projectId);
  }

  stepsOf(projectId) {
    return this.#all('SELECT * FROM steps WHERE project_id=? ORDER BY seq ASC, step_id ASC', projectId);
  }

  createSteps(projectId, steps) {
    const insert = this.db.prepare(`
      INSERT INTO steps(step_id,project_id,seq,title,agent,task_id,status,note,created_at,updated_at)
      VALUES(?,?,?,?,?,NULL,'PENDING','',?,?)
    `);
    const created = [];
    const now = nowIso();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const existing = this.#get('SELECT COUNT(*) AS count FROM steps WHERE project_id=?', projectId);
      if (Number(existing?.count || 0) > 0) {
        throw new Error('Project already has steps; refusing to replace the existing step chain.');
      }
      for (let i = 0; i < steps.length; i += 1) {
        const item = steps[i];
        const stepId = newId('mcstep');
        insert.run(stepId, projectId, i + 1, item.title, item.agent ?? null, now, now);
        created.push(stepId);
      }
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
    return created.map((id) => this.#get('SELECT * FROM steps WHERE step_id=?', id));
  }

  // Steps and their steps_written event commit atomically: a retry after a
  // partial failure must not be rejected by the duplicate-step guard.
  createStepsWithEvent(projectId, steps, eventDetail) {
    const insert = this.db.prepare(`
      INSERT INTO steps(step_id,project_id,seq,title,agent,task_id,status,note,created_at,updated_at)
      VALUES(?,?,?,?,?,NULL,'PENDING','',?,?)
    `);
    const eventInsert = this.db.prepare(
      'INSERT INTO events(project_id,step_id,actor,detail,created_at) VALUES(?,?,?,?,?)',
    );
    const created = [];
    const now = nowIso();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const existing = this.#get('SELECT COUNT(*) AS count FROM steps WHERE project_id=?', projectId);
      if (Number(existing?.count || 0) > 0) {
        throw new Error('Project already has steps; refusing to replace the existing step chain.');
      }
      for (let i = 0; i < steps.length; i += 1) {
        const item = steps[i];
        const stepId = newId('mcstep');
        insert.run(stepId, projectId, i + 1, item.title, item.agent ?? null, now, now);
        created.push(stepId);
      }
      const eventResult = eventInsert.run(projectId, null, 'controller', JSON.stringify(eventDetail), now);
      const eventId = Number(eventResult.lastInsertRowid);
      // Preserve event ordering on legacy tables where event_id was added by ALTER TABLE.
      this.#run('UPDATE events SET event_id=? WHERE rowid=? AND event_id IS NULL', eventId, eventId);
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
    return created.map((id) => this.#get('SELECT * FROM steps WHERE step_id=?', id));
  }

  getStep(stepId) {
    return this.#get('SELECT * FROM steps WHERE step_id=?', stepId);
  }

  updateStep(stepId, fields) {
    const allowed = new Set(['status', 'task_id', 'note']);
    const entries = Object.entries(fields).filter(([key]) => allowed.has(key));
    if (!entries.length) return this.getStep(stepId);
    const setSql = entries.map(([key]) => `${key}=?`).join(', ');
    this.#run(
      `UPDATE steps SET ${setSql}, updated_at=? WHERE step_id=?`,
      ...entries.map(([, value]) => value), nowIso(), stepId,
    );
    return this.getStep(stepId);
  }

  addEvent({ projectId, stepId = null, actor, detail }) {
    const result = this.#run(
      'INSERT INTO events(project_id,step_id,actor,detail,created_at) VALUES(?,?,?,?,?)',
      projectId, stepId, actor, JSON.stringify(detail), nowIso(),
    );
    const eventId = Number(result.lastInsertRowid);
    // On migrated tables event_id may be a plain column rather than an autoincrement PK.
    this.#run('UPDATE events SET event_id=? WHERE rowid=? AND event_id IS NULL', eventId, eventId);
    return eventId;
  }

  eventsOf(projectId, limit = 50) {
    return this.#all(
      'SELECT * FROM events WHERE project_id=? ORDER BY event_id DESC LIMIT ?',
      projectId, limit,
    );
  }
}
