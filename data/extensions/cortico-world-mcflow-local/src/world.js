/**
 * Main-controller flow ledger World.
 *
 * This plugin persists controller decisions; it never schedules, advances,
 * judges, confirms, dispatches, or pushes workflow stages on the controller's behalf.
 */
import { join } from 'node:path';
import { McFlowDb } from './db.js';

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
    description: 'Update a step status, task identifier, and/or note. Status must be PENDING, RUNNING, DONE, or FAILED.',
    parameters: {
      type: 'object',
      properties: {
        step_id: { type: 'string', minLength: 1 },
        status: { type: 'string', enum: ['PENDING', 'RUNNING', 'DONE', 'FAILED'] },
        task_id: { type: 'string' },
        note: { type: 'string' },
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
        step_id: { type: 'string' },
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
    const project = this.db.createProject(args);
    this.db.addEvent({
      projectId: project.project_id,
      actor: 'system',
      detail: { type: 'project_created' },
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
      const steps = this.db.createSteps(args.project_id, args.steps);
      this.db.addEvent({
        projectId: args.project_id,
        actor: 'controller',
        detail: { type: 'steps_written', count: steps.length },
      });
      return ok({ project_id: args.project_id, steps });
    } catch (error) {
      return fail(String(error?.message || error));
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
    const updated = this.db.updateStep(args.step_id, fields);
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

  #event(args) {
    this.#requireDb();
    if (typeof args?.project_id !== 'string' || !args.project_id.trim()) {
      return fail('project_id must be a non-empty string');
    }
    if (!this.db.getProject(args.project_id)) return fail('project not found');
    if (!args.detail || typeof args.detail !== 'object' || Array.isArray(args.detail)) {
      return fail('detail must be a JSON object');
    }
    if (args.step_id !== undefined) {
      if (typeof args.step_id !== 'string' || !this.db.getStep(args.step_id)) {
        return fail('step_id must reference an existing step');
      }
      if (this.db.getStep(args.step_id).project_id !== args.project_id) {
        return fail('step_id does not belong to project_id');
      }
    }
    const eventId = this.db.addEvent({
      projectId: args.project_id,
      stepId: args.step_id ?? null,
      actor: 'controller',
      detail: args.detail,
    });
    return ok({ event_id: eventId });
  }

  #list() {
    this.#requireDb();
    return ok({ projects: this.db.listProjects() });
  }
}
