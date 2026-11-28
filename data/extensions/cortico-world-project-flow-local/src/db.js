/**
 * 项目状态机数据库：projects / steps / events 三表。
 * 新建 projects.sqlite3，不碰工作区外的 tasks.sqlite3。
 */
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const DDL = `
CREATE TABLE IF NOT EXISTS projects (
  project_id      TEXT PRIMARY KEY,
  name            TEXT NOT NULL,
  goal            TEXT NOT NULL,
  repo            TEXT NOT NULL,
  branch          TEXT NOT NULL,
  status          TEXT NOT NULL,
  current_step_id TEXT,
  pending_confirm_step_id TEXT,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS steps (
  step_id          TEXT PRIMARY KEY,
  project_id       TEXT NOT NULL,
  seq              INTEGER NOT NULL,
  node             TEXT NOT NULL,
  role             TEXT NOT NULL,
  agent_id         TEXT,
  dispatch_task_id TEXT,
  status           TEXT NOT NULL,
  round            INTEGER NOT NULL DEFAULT 0,
  payload          TEXT NOT NULL DEFAULT '{}',
  decision         TEXT,
  error            TEXT,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_steps_project_seq ON steps(project_id, seq);
CREATE TABLE IF NOT EXISTS events (
  event_id   INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id TEXT NOT NULL,
  step_id    TEXT,
  from_node  TEXT,
  to_node    TEXT,
  actor      TEXT NOT NULL,
  detail     TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
`;

export const nowIso = () => new Date().toISOString();
export const newId = (prefix) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

export class ProjectDb {
  constructor(dbPath) {
    mkdirSync(dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath);
    this.db.exec(DDL);
    // 老库迁移：补 pending_confirm_step_id 列（幂等）。
    try { this.db.exec('ALTER TABLE projects ADD COLUMN pending_confirm_step_id TEXT'); } catch { /* 列已存在 */ }
  }

  close() { try { this.db.close(); } catch { /* ignore */ } }

  #run(sql, ...args) { return this.db.prepare(sql).run(...args); }
  #get(sql, ...args) { return this.db.prepare(sql).get(...args) ?? null; }
  #all(sql, ...args) { return this.db.prepare(sql).all(...args); }

  createProject({ name, goal, repo, branch }) {
    const id = newId('prj');
    const t = nowIso();
    // 项目层只有 RUNNING / WAITING_CONFIRM / DONE；CREATED/DECOMPOSING 降为事件。
    this.#run(`INSERT INTO projects(project_id,name,goal,repo,branch,status,created_at,updated_at)
               VALUES(?,?,?,?,?,'RUNNING',?,?)`, id, name, goal, repo, branch, t, t);
    return this.getProject(id);
  }

  getProject(id) { return this.#get('SELECT * FROM projects WHERE project_id=?', id); }
  listProjects(status = null) {
    return status
      ? this.#all('SELECT * FROM projects WHERE status=? ORDER BY updated_at DESC', status)
      : this.#all('SELECT * FROM projects ORDER BY updated_at DESC');
  }
  updateProject(id, fields) {
    const keys = Object.keys(fields);
    if (!keys.length) return this.getProject(id);
    const set = keys.map((k) => `${k}=?`).join(',');
    this.#run(`UPDATE projects SET ${set}, updated_at=? WHERE project_id=?`, ...keys.map((k) => fields[k]), nowIso(), id);
    return this.getProject(id);
  }

  addStep({ projectId, seq, node, role, agentId = null, payload = {} }) {
    const id = newId('stp');
    const t = nowIso();
    this.#run(`INSERT INTO steps(step_id,project_id,seq,node,role,agent_id,status,payload,created_at,updated_at)
               VALUES(?,?,?,?,?,?,'PENDING',?,?,?)`, id, projectId, seq, node, role, agentId, JSON.stringify(payload), t, t);
    return this.getStep(id);
  }
  getStep(id) { return this.#get('SELECT * FROM steps WHERE step_id=?', id); }
  stepByProjectNode(projectId, node) {
    return this.#get('SELECT * FROM steps WHERE project_id=? AND node=? ORDER BY seq DESC LIMIT 1', projectId, node);
  }
  stepsOf(projectId) { return this.#all('SELECT * FROM steps WHERE project_id=? ORDER BY seq', projectId); }
  updateStep(id, fields) {
    const keys = Object.keys(fields);
    if (!keys.length) return this.getStep(id);
    const set = keys.map((k) => `${k}=?`).join(',');
    this.#run(`UPDATE steps SET ${set}, updated_at=? WHERE step_id=?`, ...keys.map((k) => fields[k]), nowIso(), id);
    return this.getStep(id);
  }

  addEvent({ projectId, stepId = null, fromNode = null, toNode = null, actor, detail = {} }) {
    const t = nowIso();
    const r = this.#run(`INSERT INTO events(project_id,step_id,from_node,to_node,actor,detail,created_at)
                         VALUES(?,?,?,?,?,?,?)`, projectId, stepId, fromNode, toNode, actor, JSON.stringify(detail), t);
    return Number(r.lastInsertRowid);
  }
  eventsOf(projectId, limit = 200) {
    return this.#all('SELECT * FROM events WHERE project_id=? ORDER BY event_id DESC LIMIT ?', projectId, limit);
  }
  eventExists({ projectId, stepId, toNode, type, round = null }) {
    const rows = this.#all(`SELECT detail FROM events WHERE project_id=? AND step_id=? AND to_node=? AND actor='system'`,
      projectId, stepId, toNode);
    return rows.some((r) => {
      try {
        const d = JSON.parse(r.detail);
        return d.type === type && (round === null || d.round === round);
      } catch { return false; }
    });
  }
  getEvent(id) { return this.#get('SELECT * FROM events WHERE event_id=?', id); }
  updateEventDetail(id, detail) {
    this.#run('UPDATE events SET detail=? WHERE event_id=?', JSON.stringify(detail), id);
  }
  /** 未推送成功的阶段事件（pending / failed / 超时 delivering），供下次 tick 补发。 */
  getPendingPushes(limit = 50, staleMs = 60000) {
    const rows = this.#all(`SELECT * FROM events WHERE actor='system' ORDER BY event_id ASC LIMIT ?`, limit);
    const cutoff = Date.now() - staleMs;
    return rows.filter((r) => {
      try {
        const d = JSON.parse(r.detail);
        if (d.type !== 'stage_push' || d.pushState === 'sent') return false;
        if (d.pushState === 'delivering') return !d.deliveringAt || Date.parse(d.deliveringAt) < cutoff;
        return true; // pending / failed
      } catch { return false; }
    });
  }
  runningProjects() { return this.#all("SELECT * FROM projects WHERE status='RUNNING'"); }
}
