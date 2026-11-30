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

const V1_COLUMNS = {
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

const V2_COLUMNS = {
  projects: {
    // Required for safe ancestry traversal; null denotes a root project.
    parent_project_id: 'TEXT'
  },
  steps: {
    lease_owner: 'TEXT',
    lease_token: 'TEXT',
    lease_expires_at: 'TEXT',
    attempts: 'INTEGER NOT NULL DEFAULT 0',
    fence_seq: 'INTEGER'
  },
  events: {
    change_id: 'TEXT'
  }
};

export const nowIso = () => new Date().toISOString();
export const newId = (prefix) => `${prefix}-${randomUUID()}`;

function ensureColumns(db, table, columns) {
  const existing = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((row) => row.name));
  for (const [name, definition] of Object.entries(columns)) {
    if (!existing.has(name)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
    }
  }
}

function inImmediateTransaction(db, callback) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = callback();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    try { db.exec('ROLLBACK'); } catch { /* preserve the original migration error */ }
    throw error;
  }
}

function migrate(db) {
  let version = Number(db.prepare('PRAGMA user_version').get().user_version || 0);
  if (version > 2) throw new Error(`Database schema version ${version} is newer than supported version 2`);

  if (version < 1) {
    inImmediateTransaction(db, () => {
      db.exec(DDL);
      for (const [table, columns] of Object.entries(V1_COLUMNS)) ensureColumns(db, table, columns);
      db.exec('UPDATE events SET event_id = rowid WHERE event_id IS NULL');
      db.exec('PRAGMA user_version = 1');
    });
    version = 1;
  }

  if (version < 2) {
    inImmediateTransaction(db, () => {
      for (const [table, columns] of Object.entries(V2_COLUMNS)) ensureColumns(db, table, columns);
      db.exec('UPDATE steps SET attempts = 0 WHERE attempts IS NULL');
      db.exec('CREATE INDEX IF NOT EXISTS idx_mc_steps_lease_expiry ON steps(status, lease_expires_at)');
      db.exec('CREATE INDEX IF NOT EXISTS idx_mc_events_change_id ON events(change_id)');
      db.exec('PRAGMA user_version = 2');
    });
  }
}

function validLeaseSeconds(value) {
  const seconds = Number(value);
  if (!Number.isFinite(seconds) || seconds <= 0) throw new TypeError('leaseSeconds must be a positive number');
  return Math.max(1, Math.floor(seconds));
}

export function findParentCycle(rows, projectId) {
  const byId = new Map(rows.map((row) => [row.project_id, row]));
  const chain = [];
  const visited = new Set();
  let current = projectId;
  while (current) {
    if (visited.has(current)) {
      return { ok: false, cycle: [...chain, current], chain };
    }
    visited.add(current);
    const row = byId.get(current);
    if (!row) return { ok: false, missing: current, chain };
    chain.push(current);
    current = row.parent_project_id || null;
  }
  return { ok: true, chain };
}

export class McFlowDb {
  constructor(dbPath) {
    mkdirSync(dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath, { timeout: 5000 });
    this.db.exec('PRAGMA foreign_keys = ON');
    migrate(this.db);
    // Keep indexes after all columns are present for databases upgraded from older builds.
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_mc_steps_project_seq ON steps(project_id, seq)');
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_mc_events_project_event ON events(project_id, event_id DESC)');
  }

  close() {
    try { this.db.close(); } catch { /* already closed */ }
  }

  #run(sql, ...args) { return this.db.prepare(sql).run(...args); }
  #get(sql, ...args) { return this.db.prepare(sql).get(...args) ?? null; }
  #all(sql, ...args) { return this.db.prepare(sql).all(...args); }

  createProject({ name, goal, repo, branch, parent_project_id = null }) {
    const id = newId('mcproj');
    const now = nowIso();
    this.#run(
      `INSERT INTO projects(project_id,name,goal,repo,branch,stage,status,created_at,updated_at,parent_project_id)
       VALUES(?,?,?,?,?,'','ACTIVE',?,?,?)`,
      id, name, goal, repo, branch, now, now, parent_project_id,
    );
    return this.getProject(id);
  }

  getProject(projectId) {
    return this.#get('SELECT * FROM projects WHERE project_id=?', projectId);
  }

  countEvents() {
    const row = this.db.prepare('SELECT COUNT(*) AS n FROM events').get();
    return Number(row?.n || 0);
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
    inImmediateTransaction(this.db, () => {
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
    });
    return created.map((id) => this.#get('SELECT * FROM steps WHERE step_id=?', id));
  }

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
    inImmediateTransaction(this.db, () => {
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
      this.#run('UPDATE events SET event_id=? WHERE rowid=? AND event_id IS NULL', eventId, eventId);
    });
    return created.map((id) => this.#get('SELECT * FROM steps WHERE step_id=?', id));
  }

  getStep(stepId) {
    return this.#get('SELECT * FROM steps WHERE step_id=?', stepId);
  }

  updateStepCas(stepId, token, patch) {
    if (typeof stepId !== 'string' || !stepId.trim()) throw new TypeError('stepId must be a non-empty string');
    if (typeof token !== 'string' || !token) throw new TypeError('token must be a non-empty string');
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new TypeError('patch must be an object');
    const allowed = new Set(['status', 'task_id', 'note']);
    const entries = Object.entries(patch);
    if (!entries.length) throw new TypeError('patch must contain at least one field');
    for (const [key, value] of entries) {
      if (!allowed.has(key)) throw new TypeError(`unsupported step patch field: ${key}`);
      if (key === 'status' && !['PENDING', 'RUNNING', 'DONE', 'FAILED'].includes(value)) throw new TypeError('invalid step status');
      if (key !== 'status' && typeof value !== 'string') throw new TypeError(`${key} must be a string`);
    }
    const setSql = entries.map(([key]) => `${key}=?`).join(', ');
    const result = this.#run(`UPDATE steps SET ${setSql}, updated_at=? WHERE step_id=? AND lease_token=? AND lease_expires_at > datetime('now')`,
      ...entries.map(([, value]) => value), nowIso(), stepId, token);
    const affectedRows = Number(result.changes);
    return { ok: affectedRows > 0, affectedRows };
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

  addEvent({ projectId, stepId = null, actor, detail, changeId = null }) {
    const result = this.#run(
      'INSERT INTO events(project_id,step_id,actor,detail,created_at,change_id) VALUES(?,?,?,?,?,?)',
      projectId, stepId, actor, JSON.stringify(detail), nowIso(), changeId,
    );
    const eventId = Number(result.lastInsertRowid);
    this.#run('UPDATE events SET event_id=? WHERE rowid=? AND event_id IS NULL', eventId, eventId);
    return eventId;
  }

  eventsOf(projectId, limit = 50) {
    return this.#all(
      'SELECT * FROM events WHERE project_id=? ORDER BY event_id DESC LIMIT ?',
      projectId, limit,
    );
  }

  claimStep(stepId, owner, leaseSeconds) {
    if (typeof owner !== 'string' || !owner.trim()) throw new TypeError('owner must be a non-empty string');
    const seconds = validLeaseSeconds(leaseSeconds);
    const current = this.#get(
      `SELECT lease_token, lease_expires_at, fence_seq
       FROM steps
       WHERE step_id=? AND status='RUNNING' AND lease_owner=?
         AND lease_token IS NOT NULL AND lease_expires_at >= datetime('now')`,
      stepId, owner,
    );
    if (current) {
      return { acquired: true, token: current.lease_token, expires_at: current.lease_expires_at, fence_seq: current.fence_seq, reentry: true };
    }

    const token = randomUUID();
    const row = this.#get(
      `UPDATE steps
       SET status='RUNNING',
           lease_owner=?,
           lease_token=?,
           lease_expires_at=datetime('now', ?),
           attempts=COALESCE(attempts, 0) + 1,
           fence_seq=COALESCE(fence_seq, 0) + 1,
           updated_at=?
       WHERE step_id=?
         AND (status='PENDING'
           OR (status='RUNNING' AND (lease_expires_at IS NULL OR lease_expires_at < datetime('now'))))
       RETURNING lease_token, lease_expires_at, fence_seq`,
      owner, token, `+${seconds} seconds`, nowIso(), stepId,
    );
    if (!row) return { acquired: false, token: null, expires_at: null };
    return { acquired: true, token: row.lease_token, expires_at: row.lease_expires_at, fence_seq: row.fence_seq, reentry: false };
  }

  renewLease(stepId, token, action = 'renew', leaseSeconds = 60) {
    if (typeof token !== 'string' || !token) throw new TypeError('token must be a non-empty string');
    const seconds = validLeaseSeconds(leaseSeconds);
    if (action !== 'renew') throw new TypeError("action must be 'renew'");
    const current = this.#get(
      `SELECT fence_seq FROM steps
       WHERE step_id=? AND lease_token=? AND status='RUNNING'
         AND lease_expires_at >= datetime('now') AND fence_seq IS NOT NULL`,
      stepId, token,
    );
    if (!current) return { renewed: false, expires_at: null, fence_seq: null };
    const row = this.#get(
      `UPDATE steps
       SET lease_expires_at=datetime('now', ?), updated_at=?
       WHERE step_id=? AND lease_token=? AND fence_seq=?
         AND status='RUNNING' AND lease_expires_at >= datetime('now')
       RETURNING lease_expires_at, fence_seq`,
      `+${seconds} seconds`, nowIso(), stepId, token, current.fence_seq,
    );
    return row
      ? { renewed: true, expires_at: row.lease_expires_at, fence_seq: row.fence_seq }
      : { renewed: false, expires_at: null, fence_seq: null };
  }

  releaseLease(stepId, token) {
    if (typeof token !== 'string' || !token) throw new TypeError('token must be a non-empty string');
    const result = this.#run(
      `UPDATE steps
       SET status='PENDING', lease_owner=NULL, lease_token=NULL, lease_expires_at=NULL, updated_at=?
       WHERE step_id=? AND lease_token=? AND status='RUNNING'
         AND lease_expires_at > datetime('now') AND fence_seq IS NOT NULL`,
      nowIso(), stepId, token,
    );
    if (Number(result.changes) === 0) {
      return { ok: false, reason: 'lease_not_running_or_expired' };
    }
    return { ok: true, released: true };
  }

  recordEnvChange(changeId, phase, targets, detail = {}) {
    if (typeof changeId !== 'string' || !changeId.trim()) throw new TypeError('changeId must be a non-empty string');
    if (!['begin', 'verify', 'abandoned'].includes(phase)) throw new TypeError('phase must be begin, verify, or abandoned');
    if (!Array.isArray(targets)) throw new TypeError('targets must be an array');
    const eventDetail = { type: 'env_change', phase, targets, detail };
    return this.addEvent({
      projectId: '__environment__',
      actor: 'system',
      detail: eventDetail,
      changeId,
    });
  }

  walkParentChain(projectId) {
    const rows = this.#all('SELECT project_id, parent_project_id FROM projects');
    return findParentCycle(rows, projectId);
  }

  lastVerifiedEnvChange() {
    const row = this.#get(
      `SELECT * FROM events
       WHERE project_id='__environment__' AND json_extract(detail, '$.type')='env_change'
         AND json_extract(detail, '$.phase')='verify'
       ORDER BY event_id DESC LIMIT 1`,
    );
    if (!row) return null;
    let detail;
    try { detail = JSON.parse(row.detail); } catch { detail = {}; }
    return { ...row, detail };
  }
}
