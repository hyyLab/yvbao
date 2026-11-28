/**
 * 项目完整性状态机 World。
 * 边界：只管项目状态机与自己的库；发消息/开窗口归 agent，通知渠道归 notify_route，派活库只读关联。
 */
import { ProjectDb, nowIso, newId } from './db.js';
import {
  NODES, FLOW_BY_NODE, JUDGES, parseCollect,
  makePromptEnvelope, stagePushText, dispatch, runTest,
  cliQuery, findLatestTask,
} from './engine.js';

export const ID = 'project-flow';
export const LABEL = '项目完整性状态机';

export const TOOL_DECLS = [
  {
    name: 'project_create',
    tags: ['write'],
    description: 'Create a project and wake the main controller to decompose it. repo and branch are mandatory.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', minLength: 1 },
        goal: { type: 'string', minLength: 1 },
        repo: { type: 'string', minLength: 1, description: 'Repository name, mandatory (e.g. hyyLab/astock).' },
        branch: { type: 'string', minLength: 1, description: 'Branch name, mandatory.' },
      },
      required: ['name', 'goal', 'repo', 'branch'],
      additionalProperties: false,
    },
  },
  {
    name: 'project_decompose',
    tags: ['write'],
    description: 'Write the decomposed steps of a project. Steps run in order: PLAN,CODE,REVIEW,DEBATE,FINAL_REVIEW,FIELD_CHECK,LOCAL_TEST.',
    parameters: {
      type: 'object',
      properties: {
        project_id: { type: 'string', minLength: 1 },
        steps: {
          type: 'array',
          description: 'Ordered steps. Each {node, task, require, agent?}.',
          items: {
            type: 'object',
            properties: {
              node: { type: 'string', enum: ['PLAN', 'CODE', 'REVIEW', 'DEBATE', 'FINAL_REVIEW', 'FIELD_CHECK', 'LOCAL_TEST'] },
              task: { type: 'string' },
              require: { type: 'string' },
              agent: { type: 'string' },
            },
            required: ['node', 'task'],
            additionalProperties: false,
          },
          minItems: 1,
        },
      },
      required: ['project_id', 'steps'],
      additionalProperties: false,
    },
  },
  {
    name: 'project_status',
    tags: ['read'],
    description: 'Read project and step status, current node, round, decision evidence. Call this first on heartbeat before acting.',
    parameters: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'Project id. Omit to list all running projects.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'project_confirm',
    tags: ['write'],
    description: 'Confirm the current WAITING_CONFIRM step in collaborative mode (老大 present) and advance to the next node.',
    parameters: {
      type: 'object',
      properties: { project_id: { type: 'string', minLength: 1 } },
      required: ['project_id'],
      additionalProperties: false,
    },
  },
  {
    name: 'project_cancel',
    tags: ['write'],
    description: 'Cancel a project.',
    parameters: {
      type: 'object',
      properties: { project_id: { type: 'string', minLength: 1 } },
      required: ['project_id'],
      additionalProperties: false,
    },
  },
  {
    name: 'project_tick',
    tags: ['write'],
    description: 'Advance all running projects by one heartbeat tick. Called by the controller after an ocr.heartbeat wake-up. Reads laoda_state internally: away=auto advance, present=wait for confirm.',
    parameters: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
];

const TOOL_SUMMARIES = {
  project_create: { zh: '建项目并唤醒主控拆解；repo/branch 必填。', en: 'Create a project; repo/branch required.' },
  project_decompose: { zh: '主控写入拆解后的步骤链。', en: 'Write decomposed steps.' },
  project_status: { zh: '查项目/步骤/判定证据；心跳醒来先读它。', en: 'Read project state; call first on heartbeat.' },
  project_confirm: { zh: '协作模式确认当前步骤并推进。', en: 'Confirm current step in collaborative mode.' },
  project_cancel: { zh: '取消项目。', en: 'Cancel a project.' },
  project_tick: { zh: '心跳唤醒后推进一步（自动读 laoda_state 决定模式）。', en: 'Heartbeat-driven single tick.' },
};

function j(v) { return JSON.stringify(v, null, 2); }
function fail(reason) { return { text: j({ ok: false, reason }), failed: true }; }

export class ProjectFlowWorld {
  constructor({ cfg, dataDir, timezone }) {
    this.cfg = cfg;
    this.dataDir = dataDir;
    this.timezone = timezone;
    this.host = null;
    this.db = null;
  }

  id = ID;
  label = LABEL;

  envPromptVars() { return {}; }

  async start(host) {
    this.host = host;
    const dbPath = this.cfg.dbPath
      ? (this.cfg.dbPath.startsWith('F:') || this.cfg.dbPath.startsWith('C:') ? this.cfg.dbPath : `${this.dataDir}/${this.cfg.dbPath}`)
      : `${this.dataDir}/project-flow/projects.sqlite3`;
    this.db = new ProjectDb(dbPath);
    this.host?.log?.info?.('[project-flow] 状态机已启动');
  }

  async stop() { this.db?.close(); this.db = null; this.host = null; }

  tools() {
    const h = {
      project_create: (a) => this.#create(a),
      project_decompose: (a) => this.#decompose(a),
      project_status: (a) => this.#status(a),
      project_confirm: (a) => this.#confirm(a),
      project_cancel: (a) => this.#cancel(a),
      project_tick: () => this.#tick(),
    };
    return TOOL_DECLS.map((d) => ({ ...d, handler: h[d.name] }));
  }

  #create(a) {
    if (!a.repo || !a.branch) return fail('repo 与 branch 必填');
    const p = this.db.createProject({ name: a.name, goal: a.goal, repo: a.repo, branch: a.branch });
    this.db.addEvent({ projectId: p.project_id, actor: 'system', detail: { type: 'project_created' } });
    return { text: j({ ok: true, project: p, next: '主空调 project_decompose 拆解项目' }) };
  }

  #decompose(a) {
    const p = this.db.getProject(a.project_id);
    if (!p) return fail('项目不存在');
    if (p.status !== 'CREATED') return fail(`项目状态 ${p.status}，不能拆解`);
    if (!Array.isArray(a.steps) || !a.steps.length) return fail('steps 不能为空');
    let seq = 0;
    for (const s of a.steps) {
      const flow = FLOW_BY_NODE[s.node];
      if (!flow) return fail(`未知节点 ${s.node}`);
      this.db.addStep({
        projectId: p.project_id, seq: ++seq, node: s.node, role: flow.role,
        agentId: s.agent || flow.agent, payload: { task: s.task, require: s.require || '' },
      });
    }
    const first = this.db.stepByProjectNode(p.project_id, a.steps[0].node);
    this.db.updateProject(p.project_id, { status: 'RUNNING', current_step_id: first.step_id });
    return { text: j({ ok: true, project_id: p.project_id, steps: this.db.stepsOf(p.project_id).length, first_step: first }) };
  }

  #status(a) {
    if (a.project_id) {
      const p = this.db.getProject(a.project_id);
      if (!p) return fail('项目不存在');
      return { text: j({ ok: true, project: p, steps: this.db.stepsOf(p.project_id), events: this.db.eventsOf(p.project_id, 30) }) };
    }
    return { text: j({ ok: true, projects: this.db.listProjects() }) };
  }

  #confirm(a) {
    const p = this.db.getProject(a.project_id);
    if (!p) return fail('项目不存在');
    const st = p.current_step_id ? this.db.getStep(p.current_step_id) : null;
    if (!st || st.status !== 'WAITING_CONFIRM') return fail('当前步骤不在 WAITING_CONFIRM');
    this.db.updateStep(st.step_id, { status: 'PASS' });
    this.db.addEvent({ projectId: p.project_id, stepId: st.step_id, fromNode: st.node, toNode: 'NEXT', actor: 'manual', detail: { type: 'confirm' } });
    return { text: j({ ok: true, confirmed: st.node }) };
  }

  #cancel(a) {
    const p = this.db.getProject(a.project_id);
    if (!p) return fail('项目不存在');
    this.db.updateProject(a.project_id, { status: 'FAILED' });
    this.db.addEvent({ projectId: a.project_id, actor: 'manual', detail: { type: 'cancel' } });
    return { text: j({ ok: true, cancelled: a.project_id }) };
  }

  /** 阶段推送：推事件给主控投递（代码绑定节点完成，每完成必推一次）。 */
  #stagePush(project, step, fromNode, toNode, decision, failed) {
    const key = `${step?.step_id || ''}-${toNode}-stage_push`;
    if (!toNode) return;
    if (this.db.eventExists({ projectId: project.project_id, stepId: step?.step_id || '', toNode, type: 'stage_push' })) return;
    const text = stagePushText({ project, fromNode, toNode, step, decision, failed });
    this.db.addEvent({ projectId: project.project_id, stepId: step?.step_id, fromNode, toNode,
      actor: 'system', detail: { type: 'stage_push', key } });
    this.host?.pushEvent?.({
      type: 'project-flow.stage',
      ts: nowIso(),
      source: this.id,
      origin: 'internal',
      senderKey: this.id,
      text: `[项目阶段推送]\n${text}\n请调 notify_route({sensitivity:'normal'}) 决定渠道后投递给老大。`,
    }).catch(() => {});
  }

  /** 心跳推进一次，返回本轮动作摘要。 */
  async #tick() {
    const mode = await this.#presenceMode();
    const projects = this.db.runningProjects();
    const actions = [];
    for (const p of projects) {
      try { actions.push(await this.#advanceProject(p, mode)); }
      catch (err) { actions.push({ project: p.project_id, error: String(err) }); }
    }
    return { text: j({ ok: true, mode, actions }) };
  }

  async #presenceMode() {
    // 复用 laoda_state 的数据文件（同一权威源），不另做开关、不跨插件 import。
    try {
      const fs = await import('node:fs/promises');
      const paths = [
        `${this.dataDir}/data/laoda-state/laoda-state.json`,
        `${this.dataDir}/laoda-state/laoda-state.json`,
      ];
      for (const path of paths) {
        try {
          const raw = JSON.parse(await fs.readFile(path, 'utf8'));
          if (raw.state) return raw.state === 'away' ? 'AUTO' : 'COLLAB';
        } catch { /* try next */ }
      }
    } catch { /* fallback */ }
    return 'COLLAB'; // 读不到状态时保守：走协作模式，不瞎推进
  }

  async #advanceProject(p, mode) {
    const st = p.current_step_id ? this.db.getStep(p.current_step_id) : null;
    if (!st) return { project: p.project_id, skip: 'no current step' };

    if (st.status === 'WAITING_CONFIRM') {
      if (mode === 'AUTO') {
        this.db.updateStep(st.step_id, { status: 'PASS' });
        return { project: p.project_id, action: 'auto-confirm', node: st.node };
      }
      return { project: p.project_id, skip: 'waiting_confirm', node: st.node };
    }

    const flow = FLOW_BY_NODE[st.node];
    if (!flow) return { project: p.project_id, skip: 'unknown node', node: st.node };
    const agent = st.agent_id || flow.agent;

    // LOCAL_TEST：spawn CodeBuddy 跑一次，重入复用结果。
    if (st.node === 'LOCAL_TEST') {
      if (st.status === 'PASS') return { project: p.project_id, skip: 'test already done' };
      const payload = JSON.parse(st.payload || '{}');
      const cmd = payload.testCommand || this.cfg.testCommand;
      const res = await runTest(cmd, this.cfg.testTimeoutMs || 120000);
      const judge = JUDGES.judgeTest({ ...res, config: this.cfg.judges?.test || {} });
      this.db.updateStep(st.step_id, { status: judge.pass ? 'PASS' : 'FAIL', decision: JSON.stringify(judge),
        error: judge.failureReason || null });
      const to = judge.pass ? 'DELIVERED' : 'CODE';
      this.#stagePush(p, st, st.node, to, judge, !judge.pass);
      if (!judge.pass) { await this.#loopBack(p, st, 'CODE'); return { project: p.project_id, action: 'test-failed', node: st.node }; }
      this.db.updateProject(p.project_id, { status: 'DELIVERED' });
      return { project: p.project_id, action: 'delivered', node: st.node };
    }

    // DELIVERED 是终点，不推进。
    if (st.node === 'DELIVERED') return { project: p.project_id, skip: 'delivered' };

    // 网页 agent：未派单则派单；已派单则查 status 收结果。
    if (st.status === 'PENDING' || !st.dispatch_task_id) {
      if (!agent || agent === 'LOCAL') return { project: p.project_id, skip: 'no agent', node: st.node };
      const payload = JSON.parse(st.payload || '{}');
      const prevDecision = this.#lastDecision(p.project_id, st.step_id);
      const prompt = makePromptEnvelope({
        project: p, step: st, conclusion: prevDecision, task: payload.task, require: payload.require,
      });
      const d = await dispatch({
        py: this.cfg.dispatchTaskPy, script: this.cfg.dispatchTaskScript,
        agent, promptText: prompt, dataDir: this.dataDir, timeoutMs: this.cfg.dispatchTimeoutMs || 15000,
      });
      if (d.code !== 0) {
        this.db.updateStep(st.step_id, { status: 'CHANNEL_DOWN', error: `dispatch failed: ${d.stderr.slice(0, 200)}` });
        return { project: p.project_id, action: 'channel_down', node: st.node, error: d.stderr.slice(0, 200) };
      }
      this.db.updateStep(st.step_id, { status: 'RUNNING' });
      return { project: p.project_id, action: 'dispatched', node: st.node, agent };
    }

    // 已派单：查 --status，按 agent 找最新 task。
    const stt = await cliQuery({ py: this.cfg.dispatchTaskPy, script: this.cfg.dispatchTaskScript, args: ['--status'] });
    const task = findLatestTask(stt.stdout, agent);
    if (!task) return { project: p.project_id, skip: 'task not in --status', node: st.node };
    this.db.updateStep(st.step_id, { dispatch_task_id: task.taskId });

    if (task.status === 'RUNNING') return { project: p.project_id, skip: 'task running', node: st.node, taskId: task.taskId };
    if (['FAILED', 'BLOCKED'].includes(task.status)) {
      const hv = await cliQuery({ py: this.cfg.dispatchTaskPy, script: this.cfg.dispatchTaskScript, args: ['--harvest', '--json'] });
      if (!/HARVESTED/.test(hv.stdout)) return { project: p.project_id, skip: 'failed, harvest pending', node: st.node };
    }
    if (task.status !== 'REVIEW') {
      this.db.updateStep(st.step_id, { status: 'CHANNEL_DOWN', error: `task state ${task.status}` });
      return { project: p.project_id, action: 'channel_down', node: st.node, state: task.status };
    }

    // collect 全文 → judge → 转换。
    const col = await cliQuery({ py: this.cfg.dispatchTaskPy, script: this.cfg.dispatchTaskScript, args: ['--collect', task.taskId] });
    const parsed = parseCollect(col.stdout);
    const judgeFn = JUDGES[flow.judge];
    const judgeCtx = {
      projectId: p.project_id, stepId: st.step_id, round: st.round,
      reply: parsed.reply, taskId: task.taskId, repo: p.repo, branch: p.branch,
      config: this.cfg.judges?.[flow.judge.replace('judge', '').toLowerCase()] || {},
    };
    const judge = judgeFn ? judgeFn(judgeCtx) : { pass: true, evidence: ['no judge'] };

    if (judge.pass) {
      this.db.updateStep(st.step_id, { status: 'PASS', decision: JSON.stringify(judge), error: null });
      const next = this.#nextNode(st.node, judge);
      this.#stagePush(p, st, st.node, next, judge, false);
      if (next === 'DELIVERED') {
        this.db.updateProject(p.project_id, { status: 'DELIVERED' });
        return { project: p.project_id, action: 'delivered', node: st.node };
      }
      await this.#setCurrent(p, st.step_id, next, st.round);
      if (mode === 'COLLAB') {
        const ns = this.db.getStep(p.current_step_id);
        this.db.updateStep(ns.step_id, { status: 'WAITING_CONFIRM' });
      }
      return { project: p.project_id, action: 'advanced', from: st.node, to: next, mode };
    }

    // 判定失败：写决策 + 阶段推送 + 回退。
    this.db.updateStep(st.step_id, { status: 'FAIL', decision: JSON.stringify(judge), error: judge.failureReason || null });
    this.#stagePush(p, st, st.node, st.node, judge, true);
    const back = this.#backNode(st.node, judge);
    await this.#loopBack(p, st, back, judge.opinion || judge.failureReason);
    return { project: p.project_id, action: 'judge-failed', node: st.node, back, reason: judge.failureReason };
  }

  #nextNode(node, judge) {
    const map = {
      PLAN: 'CODE', CODE: 'REVIEW', REVIEW: judge.opinion ? 'DEBATE' : 'FINAL_REVIEW',
      DEBATE: 'FINAL_REVIEW', FINAL_REVIEW: 'FIELD_CHECK', FIELD_CHECK: 'LOCAL_TEST',
    };
    return map[node] || 'DELIVERED';
  }

  #backNode(node, judge) {
    if (node === 'REVIEW') return 'DEBATE';
    if (node === 'FINAL_REVIEW') return 'DEBATE';
    if (node === 'FIELD_CHECK') return 'DEBATE';
    return node; // PLAN/CODE/DEBATE 失败 → 本节点重派
  }

  async #setCurrent(p, fromStepId, node, round) {
    let next = this.db.stepByProjectNode(p.project_id, node);
    if (!next) {
      const flow = FLOW_BY_NODE[node];
      next = this.db.addStep({ projectId: p.project_id,
        seq: (this.db.stepsOf(p.project_id).length || 0) + 1, node,
        role: flow?.role || 'system', agentId: flow?.agent || null, payload: {} });
    }
    this.db.updateProject(p.project_id, { current_step_id: next.step_id });
    this.db.addEvent({ projectId: p.project_id, stepId: fromStepId, fromNode: this.db.getStep(fromStepId)?.node,
      toNode: node, actor: 'heartbeat', detail: { type: 'advance', round } });
    return next;
  }

  async #loopBack(p, st, node, reason = '') {
    const next = await this.#setCurrent(p, st.step_id, node, st.round + 1);
    this.db.updateStep(next.step_id, { status: 'PENDING', round: st.round + 1,
      payload: JSON.stringify({ ...JSON.parse(st.payload || '{}'), task: reason || JSON.parse(st.payload || '{}').task }) });
  }

  #lastDecision(projectId, stepId) {
    const steps = this.db.stepsOf(projectId);
    const idx = steps.findIndex((s) => s.step_id === stepId);
    for (let i = idx - 1; i >= 0; i--) {
      if (steps[i].decision) {
        try { return JSON.stringify(JSON.parse(steps[i].decision).evidence || {}); } catch { return steps[i].decision; }
      }
    }
    return '';
  }

  configGroup() {
    return {
      id: `world:${ID}`,
      owner: `world:${ID}`,
      schema: {
        type: 'object', title: '项目完整性状态机',
        description: '项目流程状态机；不碰 tasks.sqlite3，靠 dispatch_task_id 关联。',
        properties: {
          [`worlds.${ID}.enabled`]: { type: 'boolean', title: '启用', 'x-hot': true },
          [`worlds.${ID}.dbPath`]: { type: 'string', title: '数据库相对路径', 'x-hot': false },
          [`worlds.${ID}.dispatchTaskPy`]: { type: 'string', title: '派活 Python 路径', 'x-hot': true },
          [`worlds.${ID}.dispatchTaskScript`]: { type: 'string', title: 'dispatch_task.py 路径', 'x-hot': true },
          [`worlds.${ID}.judges`]: { type: 'object', title: '判定规则', 'x-hot': true },
        },
      },
    };
  }
}
