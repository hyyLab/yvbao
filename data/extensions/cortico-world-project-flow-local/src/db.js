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
  created_at TEXT NOT NULL,
  push_state TEXT,
  next_retry_at TEXT,
  claimed_at TEXT
);
`;

export const nowIso = () => new Date().toISOString();
/** 统一时钟源：SELECT 与领取共用同一 cutoff，避免 60s 阈值漂移。 */
export const pushStaleCutoff = (staleMs = 60000) => new Date(Date.now() - staleMs).toISOString();
export const newId = (prefix) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

export class ProjectDb {
  constructor(dbPath) {
    mkdirSync(dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath);
    this.db.exec(DDL);
    // 老库迁移：补列（幂等）。
    try { this.db.exec('ALTER TABLE projects ADD COLUMN pending_confirm_step_id TEXT'); } catch { /* 列已存在 */ }
    for (const col of ['push_state', 'next_retry_at', 'claimed_at']) {
      try { this.db.exec(`ALTER TABLE events ADD COLUMN ${col} TEXT`); } catch { /* 列已存在 */ }
    }
    try {
      this.db.exec(`CREATE INDEX IF NOT EXISTS idx_events_push ON events(push_state, next_retry_at, event_id)`);
      // 老事件从 detail JSON 回填状态列（json_extract 失败返回 NULL，不影响）。
      this.db.exec(`UPDATE events SET push_state = json_extract(detail,'$.pushState') WHERE push_state IS NULL AND json_extract(detail,'$.type')='stage_push'`);
      this.db.exec(`UPDATE events SET claimed_at = json_extract(detail,'$.deliveringAt') WHERE claimed_at IS NULL AND push_state='delivering'`);
    } catch { /* json 不支持时跳过回填，新事件走新列 */ }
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
  /** 最近一个已完成（PASS）的步骤，供 confirm 懒回填。 */
  lastPassedStep(projectId) {
    return this.#get("SELECT * FROM steps WHERE project_id=? AND status='PASS' ORDER BY updated_at DESC, seq DESC LIMIT 1", projectId);
  }
  updateStep(id, fields) {
    const keys = Object.keys(fields);
    if (!keys.length) return this.getStep(id);
    const set = keys.map((k) => `${k}=?`).join(',');
    this.#run(`UPDATE steps SET ${set}, updated_at=? WHERE step_id=?`, ...keys.map((k) => fields[k]), nowIso(), id);
    return this.getStep(id);
  }

  addEvent({ projectId, stepId = null, fromNode = null, toNode = null, actor, detail = {}, pushState = null, nextRetryAt = null }) {
    const t = nowIso();
    const r = this.#run(`INSERT INTO events(project_id,step_id,from_node,to_node,actor,detail,created_at,push_state,next_retry_at)
                         VALUES(?,?,?,?,?,?,?,?,?)`, projectId, stepId, fromNode, toNode, actor, JSON.stringify(detail), t, pushState, nextRetryAt);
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
  /** 领取阶段推送：原子写 delivering + claimed_at（统一时钟源由调用方传）。 */
  claimPush(id, claimedAt) {
    this.#run(`UPDATE events SET detail=json_set(detail,'$.pushState','delivering','$.deliveringAt',?),
               push_state='delivering', claimed_at=? WHERE event_id=? AND push_state<>'sent'`, claimedAt, claimedAt, id);
  }
  /** 完成阶段推送：sent / failed（failed 带 next_retry_at 退避）。 */
  finishPush(id, state, { nextRetryAt = null, detail = null } = {}) {
    if (detail) {
      this.#run(`UPDATE events SET detail=?, push_state=?, next_retry_at=?, claimed_at=NULL WHERE event_id=?`,
        JSON.stringify(detail), state, nextRetryAt, id);
    } else {
      this.#run(`UPDATE events SET push_state=?, next_retry_at=?, claimed_at=NULL WHERE event_id=?`, state, nextRetryAt, id);
    }
  }
  /** 过滤下推 SQL：pending / failed(退避到期) / delivering(超时)，过滤后再 LIMIT。 */
  getPendingPushes(limit = 100, staleMs = 60000) {
    const now = nowIso();
    const cutoff = pushStaleCutoff(staleMs); // 与领取处同一时钟源
    return this.#all(`SELECT * FROM events
      WHERE actor='system' AND (
        (push_state IN ('pending','failed') AND (next_retry_at IS NULL OR next_retry_at <= ?))
        OR (push_state='delivering' AND (claimed_at IS NULL OR claimed_at < ?))
        OR (push_state IS NULL AND json_extract(detail,'$.type')='stage_push'
            AND COALESCE(json_extract(detail,'$.pushState'),'pending') IN ('pending','failed'))
      )
      ORDER BY event_id ASC LIMIT ?`, now, cutoff, limit);
  }
  runningProjects() { return this.#all("SELECT * FROM projects WHERE status='RUNNING'"); }
}
