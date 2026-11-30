/**
 * Main-controller flow ledger World.
 *
 * This plugin persists controller decisions; it never schedules, advances,
 * judges, confirms, dispatches, or pushes workflow stages on the controller's behalf.
 */
import { randomUUID } from 'node:crypto';
import { resolve, join } from 'node:path';
import { writeFileSync, mkdirSync } from 'node:fs';
import { McFlowDb } from './db.js';
import {
  createEnvironmentBackup,
  loadLastVerified,
  restoreEnvironment,
  validateEnvironment,
} from './env-integrity.ts';

export const ID = 'mc-flow';
export const LABEL = '主控流程账本';

export const TOOL_DECLS = [
  {
    name: 'mc_create',
    tags: ['write'],
    description: 'Create a project record in the controller flow ledger.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', minLength: 1 },
        goal: { type: 'string', minLength: 1 },
        repo: { type: 'string', minLength: 1 },
        branch: { type: 'string', minLength: 1 },
        parent_project_id: { type: 'string', minLength: 1 },
      },
      required: ['name', 'goal', 'repo', 'branch'],
      additionalProperties: false,
    },
  },
  {
    name: 'mc_steps',
    tags: ['write'],
    description: 'Write the controller-defined ordered step list once; existing steps cause the operation to be rejected.',
    parameters: {
      type: 'object',
      properties: {
        project_id: { type: 'string', minLength: 1 },
        steps: {
          type: 'array',
          minItems: 1,
          items: {
            type: 'object',
            properties: {
              title: { type: 'string', minLength: 1 },
              agent: { type: 'string', minLength: 1 },
            },
            required: ['title'],
            additionalProperties: false,
          },
        },
      },
      required: ['project_id', 'steps'],
      additionalProperties: false,
    },
  },
  {
    name: 'mc_read',
    tags: ['read'],
    description: 'Read all projects, or one project with ordered steps and its latest 50 events. Call first on every controller heartbeat.',
    parameters: {
      type: 'object',
      properties: { project_id: { type: 'string', minLength: 1 } },
      additionalProperties: false,
    },
  },
  {
    name: 'mc_update',
    tags: ['write'],
    description: 'Update a project stage note and/or its status. Status must be ACTIVE, DONE, or CANCELLED.',
    parameters: {
      type: 'object',
      properties: {
        project_id: { type: 'string', minLength: 1 },
        stage: { type: 'string' },
        status: { type: 'string', enum: ['ACTIVE', 'DONE', 'CANCELLED'] },
      },
      required: ['project_id'],
      additionalProperties: false,
    },
  },
  {
    name: 'mc_step',
    tags: ['write'],
    description: 'Update a step status, task identifier, and/or note. Supply lease_token to require an unexpired matching lease; status must be PENDING, RUNNING, DONE, or FAILED.',
    parameters: {
      type: 'object',
      properties: {
        step_id: { type: 'string', minLength: 1 },
        status: { type: 'string', enum: ['PENDING', 'RUNNING', 'DONE', 'FAILED'] },
        task_id: { type: 'string' },
        note: { type: 'string' },
        lease_token: { type: 'string', minLength: 1 },
      },
      required: ['step_id'],
      additionalProperties: false,
    },
  },
  {
    name: 'mc_event',
    tags: ['write'],
    description: 'Append a controller-authored JSON detail record to the project event history.',
    parameters: {
      type: 'object',
      properties: {
        project_id: { type: 'string', minLength: 1 },
        detail: { type: 'object' },
      },
      required: ['project_id', 'detail'],
      additionalProperties: false,
    },
  },
  {
    name: 'mc_list',
    tags: ['read'],
    description: 'List all projects in the controller flow ledger.',
    parameters: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    "name": "mc_env_begin",
    "tags": [
      "write"
    ],
    "description": "Back up the selected existing deployment files before a controlled environment change. targets, when supplied, are file paths reported by environment validation.",
    "parameters": {
      "type": "object",
      "properties": {
        "change_id": {
          "type": "string",
          "minLength": 1
        },
        "targets": {
          "type": "array",
          "items": {
            "type": "string",
            "minLength": 1
          }
        }
      },
      "additionalProperties": false
    }
  },
  {
    "name": "mc_env_verify",
    "tags": [
      "write"
    ],
    "description": "Validate the deployment after a change; record a verified baseline on success, or restore the backup and record abandonment on failure.",
    "parameters": {
      "type": "object",
      "properties": {
        "change_id": {
          "type": "string",
          "minLength": 1
        }
      },
      "required": [
        "change_id"
      ],
      "additionalProperties": false
    }
  },
  {
    "name": "mc_env_check",
    "tags": [
      "read"
    ],
    "description": "Compare the current deployment with the latest successfully verified environment baseline.",
    "parameters": {
      "type": "object",
      "properties": {},
      "additionalProperties": false
    }
  },
  {
    "name": "mc_claim",
    "tags": [
      "write"
    ],
    "description": "Atomically claim a pending or expired running step with a time-limited owner lease.",
    "parameters": {
      "type": "object",
      "properties": {
        "step_id": {
          "type": "string",
          "minLength": 1
        },
        "owner": {
          "type": "string",
          "minLength": 1
        },
        "lease_seconds": {
          "type": "integer",
          "minimum": 1
        }
      },
      "required": [
        "step_id",
        "owner"
      ],
      "additionalProperties": false
    }
  },
  {
    "name": "mc_lease",
    "tags": [
      "write"
    ],
    "description": "Renew or release a step lease using its current lease token.",
    "parameters": {
      "type": "object",
      "properties": {
        "step_id": {
          "type": "string",
          "minLength": 1
        },
        "token": {
          "type": "string",
          "minLength": 1
        },
        "action": {
          "type": "string",
          "enum": [
            "renew",
            "release"
          ]
        },
        "lease_seconds": {
          "type": "integer",
          "minimum": 1
        }
      },
      "required": [
        "step_id",
        "token",
        "action"
      ],
      "additionalProperties": false
    }
  },
  {
    name: 'mc_render_panel',
    tags: ['write'],
    description: 'Render the ledger panel HTML to a file and return its path plus project/event counts. Writes a file (not read-only). Call only when a refreshed panel is needed — not on every heartbeat.',
    parameters: {
      type: 'object',
      properties: {
        out_path: { type: 'string', minLength: 1 },
      },
      required: [],
      additionalProperties: false,
    },
  }
];

const PROJECT_STATUSES = new Set(['ACTIVE', 'DONE', 'CANCELLED']);
const STEP_STATUSES = new Set(['PENDING', 'RUNNING', 'DONE', 'FAILED']);

function json(value) {
  return JSON.stringify(value, null, 2);
}

function ok(value) {
  return { text: json({ ok: true, ...value }) };
}

function fail(reason) {
  return { text: json({ ok: false, reason }), failed: true };
}

// Timeout semantics (2026-11-29): retryable failures (SQLite locked/busy/timeout)
// return timeout:true so the controller treats them as "wait for next round"
// instead of a hard failure. Everything else stays a real failure.
function toFailure(error) {
  const message = String(error?.message || error);
  if (/locked|busy|timeout|timed\s*out|ETIMEDOUT|ESOCKETTIMEDOUT/i.test(message)) {
    return { text: json({ ok: false, timeout: true, reason: message }), failed: true };
  }
  return fail(message);
}

function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}

export class McFlowWorld {
  constructor({ cfg = {}, dataDir }) {
    this.cfg = cfg;
    this.dataDir = dataDir;
    this.host = null;
    this.db = null;
  }

  id = ID;
  label = LABEL;

  envPromptVars() { return {}; }

  webUi() {
    return {
      panels: [{ id: 'ledger', title: 'mc-flow 账本', description: '项目流水与最近事件（只读）。' }],
      invoke: async (panel, method) => {
        if (panel !== 'ledger') throw new Error(`未知面板: ${panel}`);
        if (method === 'render' || method === 'mc_render_panel') {
          if (!this.db) throw new Error('McFlowWorld has not been started');
          return { ok: true, projects: this.db.listProjects().length, events: this.db.countEvents() };
        }
        throw new Error(`未知方法: ${method}`);
      },
    };
  }

  async start(host) {
    this.host = host;
    if (!this.dataDir) throw new Error('McFlowWorld requires dataDir');
    this.db = new McFlowDb(join(this.dataDir, 'mcflow.sqlite3'));
    this.host?.log?.info?.('[mc-flow] ledger started');
  }

  async stop() {
    this.db?.close();
    this.db = null;
    this.host = null;
  }

  tools() {
    const handlers = {
      mc_create: (args) => this.#create(args),
      mc_steps: (args) => this.#steps(args),
      mc_read: (args) => this.#read(args),
      mc_update: (args) => this.#update(args),
      mc_step: (args) => this.#step(args),
      mc_event: (args) => this.#event(args),
      mc_list: () => this.#list(),
      mc_env_begin: (args) => this.#envBegin(args),
      mc_env_verify: (args) => this.#envVerify(args),
      mc_env_check: () => this.#envCheck(),
      mc_claim: (args) => this.#claim(args),
      mc_lease: (args) => this.#lease(args),
      mc_render_panel: (args) => this.#renderPanel(args),
    };
    return TOOL_DECLS.map((declaration) => ({
      ...declaration,
      handler: handlers[declaration.name],
    }));
  }

  #requireDb() {
    if (!this.db) throw new Error('McFlowWorld has not been started');
  }

  #create(args) {
    this.#requireDb();
    for (const key of ['name', 'goal', 'repo', 'branch']) {
      if (typeof args?.[key] !== 'string' || !args[key].trim()) {
        return fail(`${key} must be a non-empty string`);
      }
    }
    let parentProjectId = null;
    if (args.parent_project_id !== undefined) {
      if (typeof args.parent_project_id !== 'string' || !args.parent_project_id.trim()) {
        return fail('parent_project_id must be a non-empty string when supplied');
      }
      const parent = this.db.getProject(args.parent_project_id);
      if (!parent) return fail('parent project not found');
      const ancestry = this.db.walkParentChain(parent.project_id);
      if (!ancestry.ok) return fail(ancestry.cycle ? 'parent chain contains a cycle' : 'parent chain contains a missing project');
      const childDepth = ancestry.chain.length;
      if (childDepth >= 4) return fail('maximum project nesting depth is 4');
      parentProjectId = parent.project_id;
    }
    const project = this.db.createProject({ ...args, parent_project_id: parentProjectId });
    this.db.addEvent({
      projectId: project.project_id,
      actor: 'system',
      detail: { type: 'project_created', parent_project_id: parentProjectId },
    });
    return ok({ project_id: project.project_id, project });
  }

  #steps(args) {
    this.#requireDb();
    if (typeof args?.project_id !== 'string' || !args.project_id.trim()) {
      return fail('project_id must be a non-empty string');
    }
    if (!this.db.getProject(args.project_id)) return fail('project not found');
    if (!Array.isArray(args.steps) || args.steps.length === 0) {
      return fail('steps must be a non-empty array');
    }
    for (const [index, step] of args.steps.entries()) {
      if (!step || typeof step.title !== 'string' || !step.title.trim()) {
        return fail(`steps[${index}].title must be a non-empty string`);
      }
      if (step.agent !== undefined && (typeof step.agent !== 'string' || !step.agent.trim())) {
        return fail(`steps[${index}].agent must be a non-empty string when supplied`);
      }
    }
    try {
      const steps = this.db.createStepsWithEvent(args.project_id, args.steps, { type: 'steps_written', count: args.steps.length });
      return ok({ project_id: args.project_id, steps });
    } catch (error) {
      return toFailure(error);
    }
  }

  #read(args = {}) {
    this.#requireDb();
    if (args.project_id !== undefined) {
      if (typeof args.project_id !== 'string' || !args.project_id.trim()) {
        return fail('project_id must be a non-empty string when supplied');
      }
      const project = this.db.getProject(args.project_id);
      if (!project) return fail('project not found');
      return ok({
        project,
        steps: this.db.stepsOf(args.project_id),
        events: this.db.eventsOf(args.project_id, 50),
      });
    }
    return ok({ projects: this.db.listProjects() });
  }

  #update(args) {
    this.#requireDb();
    if (typeof args?.project_id !== 'string' || !args.project_id.trim()) {
      return fail('project_id must be a non-empty string');
    }
    const project = this.db.getProject(args.project_id);
    if (!project) return fail('project not found');
    const fields = {};
    if (hasOwn(args, 'stage')) {
      if (typeof args.stage !== 'string') return fail('stage must be a string');
      fields.stage = args.stage;
    }
    if (hasOwn(args, 'status')) {
      if (!PROJECT_STATUSES.has(args.status)) {
        return fail('status must be ACTIVE, DONE, or CANCELLED');
      }
      fields.status = args.status;
    }
    if (!Object.keys(fields).length) return fail('provide stage and/or status');
    const updated = this.db.updateProject(args.project_id, fields);
    this.db.addEvent({
      projectId: args.project_id,
      actor: 'controller',
      detail: { type: 'stage_updated', fields },
    });
    return ok({ project: updated });
  }

  #step(args) {
    this.#requireDb();
    if (typeof args?.step_id !== 'string' || !args.step_id.trim()) {
      return fail('step_id must be a non-empty string');
    }
    const step = this.db.getStep(args.step_id);
    if (!step) return fail('step not found');
    const fields = {};
    if (hasOwn(args, 'status')) {
      if (!STEP_STATUSES.has(args.status)) {
        return fail('status must be PENDING, RUNNING, DONE, or FAILED');
      }
      fields.status = args.status;
    }
    if (hasOwn(args, 'task_id')) {
      if (typeof args.task_id !== 'string') return fail('task_id must be a string');
      fields.task_id = args.task_id;
    }
    if (hasOwn(args, 'note')) {
      if (typeof args.note !== 'string') return fail('note must be a string');
      fields.note = args.note;
    }
    if (!Object.keys(fields).length) return fail('provide status, task_id, and/or note');
    if (args.lease_token !== undefined && Object.keys(fields).length === 0) return fail('lease_token requires a step patch');
    let updated;
    if (args.lease_token !== undefined) {
      if (typeof args.lease_token !== 'string' || !args.lease_token.trim()) return fail('lease_token must be a non-empty string');
      const cas = this.db.updateStepCas(args.step_id, args.lease_token, fields);
      if (!cas.ok || cas.affectedRows !== 1) return fail('lease token is invalid, expired, or no longer owns this step');
      updated = this.db.getStep(args.step_id);
    } else {
      const entries = Object.entries(fields);
      const setSql = entries.map(([key]) => `${key}=?`).join(', ');
      const result = this.db.db.prepare(
        `UPDATE steps SET ${setSql}, updated_at=?
         WHERE step_id=?
           AND NOT (
             status='RUNNING'
             AND lease_token IS NOT NULL
             AND lease_expires_at > datetime('now')
           )`,
      ).run(...entries.map(([, value]) => value), new Date().toISOString(), args.step_id);
      if (Number(result.changes) !== 1) {
        return fail('step is protected by an active lease; provide its matching lease_token');
      }
      updated = this.db.getStep(args.step_id);
    }
    if (hasOwn(fields, 'note')) {
      this.db.addEvent({
        projectId: step.project_id,
        stepId: step.step_id,
        actor: 'controller',
        detail: { type: 'note_added', note: fields.note },
      });
    }
    this.db.addEvent({
      projectId: step.project_id,
      stepId: step.step_id,
      actor: 'controller',
      detail: { type: 'step_updated', fields },
    });
    return ok({ step: updated });
  }


  #environmentConfig() {
    const deploymentDir = this.cfg?.deploymentDir;
    const extensionsDir = this.cfg?.extensionsDir;
    if (typeof deploymentDir !== 'string' || !deploymentDir.trim()) {
      throw new Error('mc-flow cfg.deploymentDir must be configured');
    }
    if (typeof extensionsDir !== 'string' || !extensionsDir.trim()) {
      throw new Error('mc-flow cfg.extensionsDir must be configured');
    }
    return {
      deploymentDir: resolve(deploymentDir),
      extensionsDir: resolve(extensionsDir),
      expectedPackages: Array.isArray(this.cfg.expectedPackages) ? this.cfg.expectedPackages : [],
    };
  }

  #envBegin(args = {}) {
    this.#requireDb();
    const changeId = args.change_id ?? randomUUID();
    if (typeof changeId !== 'string' || !/^[A-Za-z0-9_-]+$/.test(changeId)) {
      return fail('change_id must contain only letters, numbers, underscores, or hyphens');
    }
    if (args.targets !== undefined && (!Array.isArray(args.targets) || args.targets.some((item) => typeof item !== 'string' || !item.trim()))) {
      return fail('targets must be an array of non-empty file paths');
    }
    try {
      const config = this.#environmentConfig();
      const validation = validateEnvironment(config);
      const files = validation.files.filter((file) => file.exists);
      let selected = files;
      if (args.targets?.length) {
        const wanted = new Set(args.targets.map((target) => target.replace(/\\/g, '/')));
        selected = files.filter((file) => wanted.has(file.path) || wanted.has(resolve(config.deploymentDir, file.path)));
        const found = new Set(selected.flatMap((file) => [file.path, resolve(config.deploymentDir, file.path)]));
        const missing = args.targets.filter((target) => !found.has(target.replace(/\\/g, '/')) && !found.has(resolve(config.deploymentDir, target)));
        if (missing.length) return fail(`targets not present in validation scan: ${missing.join(', ')}`);
      }
      if (!selected.length) return fail('no existing files selected for backup');
      const backup = createEnvironmentBackup(changeId, selected.map((file) => ({
        path: resolve(config.deploymentDir, file.path),
        exists: true,
      })));
      if (!backup.ok) return fail(`environment backup failed: ${backup.errors.join('; ')}`);
      const targets = selected.map((file) => file.path);
      this.db.recordEnvChange(changeId, 'begin', targets, {
        backupDir: backup.backupDir,
        validation: { ok: validation.ok, errors: validation.errors },
        expectedPackages: config.expectedPackages,
      });
      return ok({ change_id: changeId, backup_dir: backup.backupDir, targets, validation });
    } catch (error) {
      return toFailure(error);
    }
  }

  #envVerify(args = {}) {
    this.#requireDb();
    if (typeof args.change_id !== 'string' || !/^[A-Za-z0-9_-]+$/.test(args.change_id)) {
      return fail('change_id must contain only letters, numbers, underscores, or hyphens');
    }
    try {
      const beginEvent = this.db.db.prepare(
        `SELECT event_id FROM events
         WHERE project_id='__environment__'
           AND change_id=?
           AND json_extract(detail, '$.type')='env_change'
           AND json_extract(detail, '$.phase')='begin'
         ORDER BY event_id DESC
         LIMIT 1`,
      ).get(args.change_id);
      if (!beginEvent) return fail('no matching environment change begin record');
      const config = this.#environmentConfig();
      const validation = validateEnvironment(config);
      const targets = validation.files.map((file) => file.path);
      if (validation.ok) {
        this.db.recordEnvChange(args.change_id, 'verify', targets, {
          validation,
          expectedPackages: config.expectedPackages,
        });
        return ok({ change_id: args.change_id, verified: true, validation });
      }
      const restored = restoreEnvironment(args.change_id);
      this.db.recordEnvChange(args.change_id, 'abandoned', targets, {
        validation,
        restore: restored,
      });
      return {
        text: json({ ok: false, change_id: args.change_id, verified: false, validation, restore: restored }),
        failed: true,
      };
    } catch (error) {
      return toFailure(error);
    }
  }

  #envCheck() {
    this.#requireDb();
    try {
      // recordEnvChange nests the supplied payload under event.detail.detail.
      // Adapt the DB event to the shape loadLastVerified expects.
      const db = {
        lastVerifiedEnvChange: () => {
          const event = this.db.lastVerifiedEnvChange();
          if (!event) return null;
          const payload = event.detail?.detail ?? {};
          return {
            ...event,
            detail: {
              validation: payload.validation && {
                ...payload.validation,
                expectedPackages: payload.expectedPackages ?? [],
              },
            },
          };
        },
      };
      const result = loadLastVerified({ db, ...this.#environmentConfig() });
      return {
        text: json({ ok: result.ok, ...result }),
        failed: !result.ok,
      };
    } catch (error) {
      return toFailure(error);
    }
  }

  #claim(args = {}) {
    this.#requireDb();
    if (typeof args.step_id !== 'string' || !args.step_id.trim()) return fail('step_id must be a non-empty string');
    if (typeof args.owner !== 'string' || !args.owner.trim()) return fail('owner must be a non-empty string');
    const leaseSeconds = args.lease_seconds ?? 60;
    if (!Number.isInteger(leaseSeconds) || leaseSeconds < 1) return fail('lease_seconds must be a positive integer');
    if (!this.db.getStep(args.step_id)) return fail('step not found');
    try {
      const claim = this.db.claimStep(args.step_id, args.owner, leaseSeconds);
      return claim.acquired ? ok({ step_id: args.step_id, ...claim }) : fail('step is already claimed by another owner');
    } catch (error) {
      return toFailure(error);
    }
  }

  #lease(args = {}) {
    this.#requireDb();
    if (typeof args.step_id !== 'string' || !args.step_id.trim()) return fail('step_id must be a non-empty string');
    if (typeof args.token !== 'string' || !args.token.trim()) return fail('token must be a non-empty string');
    if (!['renew', 'release'].includes(args.action)) return fail("action must be 'renew' or 'release'");
    if (!this.db.getStep(args.step_id)) return fail('step not found');
    try {
      if (args.action === 'renew') {
        const leaseSeconds = args.lease_seconds ?? 60;
        if (!Number.isInteger(leaseSeconds) || leaseSeconds < 1) return fail('lease_seconds must be a positive integer');
        const renewed = this.db.renewLease(args.step_id, args.token, 'renew', leaseSeconds);
        return renewed.renewed ? ok({ step_id: args.step_id, ...renewed }) : fail('lease token is invalid or expired');
      }
      const released = this.db.releaseLease(args.step_id, args.token);
      return released.released ? ok({ step_id: args.step_id, ...released }) : fail('lease token does not own this step');
    } catch (error) {
      return toFailure(error);
    }
  }

  #event(args) {
    this.#requireDb();
    if (typeof args?.project_id !== 'string' || !args.project_id.trim()) {
      return fail('project_id must be a non-empty string');
    }
    if (!this.db.getProject(args.project_id)) return fail('project not found');
    if (!args.detail || typeof args.detail !== 'object' || Array.isArray(args.detail)) {
      return fail('detail must be a JSON object');
    }
    const eventId = this.db.addEvent({
      projectId: args.project_id,
      actor: 'controller',
      detail: args.detail,
    });
    return ok({ event_id: eventId });
  }

  #list() {
    this.#requireDb();
    return ok({ projects: this.db.listProjects() });
  }

  #renderPanel(args = {}) {
    this.#requireDb();
    const out = typeof args.out_path === 'string' && args.out_path.trim()
      ? resolve(args.out_path)
      : resolve(this.dataDir, 'mcflow-panel.html');
    const projects = this.db.listProjects().slice(-20).reverse();
    const pid2name = {};
    for (const p of projects) pid2name[p.project_id] = p.name || p.project_id;
    const cards = [];
    for (const p of projects) {
      const steps = this.db.stepsOf(p.project_id);
      const rows = steps.map((s) => `<tr><td>${esc(String(s.seq ?? ''))}</td><td>${esc(String(s.title || ''))}</td><td>${badge(s.status)}</td><td>${esc(String(s.agent || ''))}</td><td class="muted">${esc(String(s.task_id || ''))}</td></tr>`).join('');
      cards.push(`<div class="card"><b>${esc(String(p.name || ''))}</b> ${badge(p.status)} <span class="muted">${esc(String(p.repo || ''))} &middot; ${esc(String(p.branch || ''))}</span><div class="muted">${esc(String(p.goal || ''))}</div>` + (rows ? `<table><tr><th>#</th><th>title</th><th>status</th><th>agent</th><th>task</th></tr>${rows}</table>` : '') + `</div>`);
    }
    const events = this.db.eventsOf(null, 30);
    const evRows = events.map((e) => `<tr><td class="muted">${esc(String(e.created_at || '').slice(11, 19))}</td><td>${esc(pid2name[e.project_id] || e.project_id || '')}</td><td>${esc(summarize(e.detail))}</td></tr>`).join('');
    const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>mc-flow ledger panel</title><style>body{font-family:"Microsoft YaHei",sans-serif;background:#1e1e2e;color:#cdd6f4;margin:0;padding:20px}h1{font-size:20px}h2{font-size:16px;margin:24px 0 8px;color:#89b4fa}table{border-collapse:collapse;width:100%;font-size:13px}td,th{border:1px solid #45475a;padding:4px 8px;text-align:left}th{background:#313244}.muted{color:#7f849c;font-size:12px}.card{background:#313244;border-radius:8px;padding:12px 16px;margin-bottom:12px}</style></head><body><h1>mc-flow ledger panel</h1><div class="muted">generated ${new Date().toISOString().slice(0, 19).replace('T', ' ')} UTC</div><h2>projects (${projects.length})</h2>${cards.join('')}<h2>recent events (${events.length})</h2><table><tr><th>time</th><th>project</th><th>what</th></tr>${evRows}</table></body></html>`;
    mkdirSync(resolve(out, '..'), { recursive: true });
    writeFileSync(out, html, 'utf-8');
    return ok({ path: out, projects: projects.length, events: events.length });
  }
}

function esc(s) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function badge(st) {
  const color = { PENDING: '#888', RUNNING: '#e6a23c', DONE: '#67c23a', REVIEW: '#409eff', FAILED: '#f56c6c', CANCELLED: '#909399', ACTIVE: '#67c23a' }[st] || '#888';
  return `<span style="background:${color};color:#fff;border-radius:4px;padding:1px 8px;font-size:12px">${esc(String(st || ''))}</span>`;
}

function summarize(detail) {
  try {
    const d = JSON.parse(detail || '{}');
    const map = { project_created: 'project created', steps_written: 'steps written', step_updated: 'step updated', note_added: 'note added', stage_updated: 'stage updated' };
    let label = map[d.type] || d.type || '';
    if (d.type === 'steps_written') label += ` x${d.count ?? '?'}`;
    const fields = d.fields || {};
    const bits = Object.entries(fields).slice(0, 3).map(([k, v]) => `${k}=${v}`);
    if (bits.length) label += ': ' + bits.join(', ');
    else if (d.note) label += ': ' + String(d.note).slice(0, 60);
    return label;
  } catch {
    return String(detail || '').slice(0, 120);
  }
}
