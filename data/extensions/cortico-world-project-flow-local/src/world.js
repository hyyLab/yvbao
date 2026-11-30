/**
 * 项目完整性状态机 World。
 * 边界：只管项目状态机与自己的库；发消息/开窗口归 agent，通知渠道归 notify_route，派活库只读关联。
 */
import { ProjectDb, nowIso, newId, pushStaleCutoff } from './db.js';
import { TASK, PROJECT, STEP, normalizeTaskStatus, deriveProjectStatus } from './states.js';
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
    description: 'Fallback only. Explicitly called by the controller - NOT on heartbeat, NOT by any timer or event listener. When project_flow_fallback.enabled is false returns fallback_disabled and does nothing. Only when explicitly enabled confirms the current WAITING_CONFIRM step and advances; receipt marks executionMode fallback. (老大 present) and advance to the next node.',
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
    description: 'Fallback only. Explicitly called by the controller — NOT on heartbeat, NOT by any timer or event listener. When project_flow_fallback.enabled is false returns fallback_disabled and does nothing. Only when explicitly enabled runs the legacy auto judgment/advance; receipt marks executionMode:"fallback".',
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
  project_confirm: { zh: 'Fallback：仅主控显式调用（非心跳/定时器触发）；默认关闭返回 fallback_disabled。', en: 'Fallback: explicit controller call only; disabled by default..' },
  project_cancel: { zh: '取消项目。', en: 'Cancel a project.' },
  project_tick: { zh: 'Fallback：仅主控显式调用（非心跳/定时器触发）；默认关闭返回 fallback_disabled。', en: 'Fallback: explicit controller call only; disabled by default.' },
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
    // per-project tick 单飞锁：进程内单实例，内存锁足够。
    this.tickLocks = new Set();
    // 阶段推送领取锁：防止首推与补发并发重复投递。
    this.pushLocks = new Set();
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
    if (p.status !== PROJECT.RUNNING) return fail(`项目状态 ${p.status}，不能拆解`);
    if (!Array.isArray(a.steps) || !a.steps.length) return fail('steps 不能为空');
    // 幂等：项目已有步骤就拒绝重复拆解，避免 seq 从 1 重来、步骤重复。
    const existing = this.db.stepsOf(p.project_id);
    if (existing.length) return fail(`项目已有 ${existing.length} 个步骤，不能重复拆解；如需修改请逐步骤调整`);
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

  /**
   * 双读懒回填：优先读 pending_confirm_step_id；为空（老项目）时查最近 PASS 步骤，
   * 当场写回该列（之后读到的就是确定值）。绝不退回 current_step_id（下一步）。
   */
  #resolveConfirmStep(p) {
    if (p.pending_confirm_step_id && this.db.getStep(p.pending_confirm_step_id)) {
      return p.pending_confirm_step_id;
    }
    const passed = this.db.lastPassedStep(p.project_id);
    if (passed) {
      this.db.updateProject(p.project_id, { pending_confirm_step_id: passed.step_id });
      return passed.step_id;
    }
    return null;
  }

  /** 统一确认逻辑：stepId 由入口显式传入，人工/AUTO/超时都收敛到这里。 */
  #confirmStep(p, stepId, actor) {
    if (!stepId) return { ok: false, reason: '无法确定待确认步骤' };
    this.db.updateProject(p.project_id, { status: deriveProjectStatus({
      steps: this.db.stepsOf(p.project_id), allPassed: false, waitingConfirm: false,
    }) });
    this.db.addEvent({ projectId: p.project_id, stepId, actor,
      detail: { type: 'confirm', meaning: '节点确认通过', from: 'WAITING_CONFIRM', actor } });
    this.db.updateProject(p.project_id, { pending_confirm_step_id: null });
    return { ok: true, confirmed: stepId, project_status: PROJECT.RUNNING };
  }

  #confirm(a) {
    // 与 #tick 同一硬开关：Fallback 关闭时不允许改项目状态。
    if (this.cfg?.fallbackEnabled !== true) {
      return { text: j({
        ok: false, reason: 'fallback_disabled', executionMode: 'disabled',
        hint: 'project_confirm 属于旧 Fallback；默认关闭。如需旧行为，开启 worlds.project-flow.fallbackEnabled。',
      }), failed: true };
    }
    const p = this.db.getProject(a.project_id);
    if (!p) return fail('项目不存在');
    if (p.status !== PROJECT.WAITING_CONFIRM) return fail(`项目不在 WAITING_CONFIRM（当前 ${p.status}）`);
    const result = this.#confirmStep(p, this.#resolveConfirmStep(p), 'manual');
    if (!result.ok) return fail(result.reason);
    return { text: j({ ...result, executionMode: 'fallback' }) };
  }

  #cancel(a) {
    const p = this.db.getProject(a.project_id);
    if (!p) return fail('项目不存在');
    this.db.updateProject(a.project_id, { status: PROJECT.DONE });
    this.db.addEvent({ projectId: a.project_id, actor: 'manual', detail: { type: 'cancel', note: '用户取消，项目终结' } });
    return { text: j({ ok: true, cancelled: a.project_id }) };
  }

  /** 阶段推送：落库是记账（不能丢），推送失败写事件日志，下次 tick 补发。 */
  #stagePush(project, step, fromNode, toNode, decision, failed) {
    const round = step?.round ?? 0;
    const key = `${step?.step_id || ''}-${toNode}-r${round}-stage_push`;
    if (!toNode) return;
    if (this.db.eventExists({ projectId: project.project_id, stepId: step?.step_id || '', toNode, type: 'stage_push', round })) return;
    const text = stagePushText({ project, fromNode, toNode, step, decision, failed });
    const eventId = this.db.addEvent({ projectId: project.project_id, stepId: step?.step_id, fromNode, toNode,
      actor: 'system', detail: { type: 'stage_push', key, round, text, pushState: 'pending', attempts: 0 },
      pushState: 'pending' });
    void this.#deliverStagePush(eventId);
  }

  /** 实际投递一次；领取后 delivering→sent/failed，领取失败直接跳过（防重复投递）。 */
  async #deliverStagePush(eventId) {
    // 内存锁：首推与补发同进程并发时，只有一个能领取。
    if (this.pushLocks.has(eventId)) return { ok: true, skipped: true, reason: 'already delivering' };
    this.pushLocks.add(eventId);
    try {
      const ev = this.db.getEvent(eventId);
      if (!ev) return { ok: false, reason: 'event missing' };
      let detail;
      try { detail = JSON.parse(ev.detail); } catch { return { ok: false, reason: 'bad detail' }; }
      if (ev.push_state === 'sent' || detail.pushState === 'sent') return { ok: true, skipped: true };
      // 统一时钟源：SELECT 与领取共用 pushStaleCutoff，60s 阈值不漂移。
      const cutoff = pushStaleCutoff();
      if ((ev.push_state === 'delivering' || detail.pushState === 'delivering')
          && ev.claimed_at && ev.claimed_at >= cutoff) {
        return { ok: true, skipped: true, reason: 'delivering by another tick' };
      }
      // 原子领取：claimPush 同步写列和 detail，claimed_at 用统一时钟。
      const claimedAt = nowIso();
      this.db.claimPush(eventId, claimedAt);
      const claimed = this.db.getEvent(eventId);
      if (claimed.push_state !== 'delivering' || claimed.claimed_at !== claimedAt) {
        return { ok: true, skipped: true, reason: 'claim lost' };
      }
      detail.pushState = 'delivering';
      detail.deliveringAt = claimedAt;
      detail.attempts = Number(detail.attempts || 0) + 1;
      try {
        if (!this.host?.pushEvent) throw new Error('host.pushEvent 不可用');
        await this.host.pushEvent({
          type: 'project-flow.stage',
          ts: nowIso(),
          source: this.id,
          origin: 'internal',
          senderKey: this.id,
          text: `[项目阶段推送]\n${detail.text || ''}\n请调 notify_route({sensitivity:'normal'}) 决定渠道后投递给老大。`,
        });
        detail.pushState = 'sent';
        detail.sentAt = nowIso();
        this.db.finishPush(eventId, 'sent', { detail });
        return { ok: true, attempts: detail.attempts };
      } catch (err) {
        detail.pushState = 'failed';
        detail.pushError = String(err?.message || err).slice(0, 300);
        detail.failedAt = nowIso();
        // 指数退避：1s, 2s, 4s ... 上限 5min；failed 不无限占满补发窗口。
        const backoffMs = Math.min(300000, 1000 * (2 ** Math.min(detail.attempts - 1, 9)));
        const nextRetryAt = new Date(Date.now() + backoffMs).toISOString();
        detail.nextRetryAt = nextRetryAt;
        this.db.finishPush(eventId, 'failed', { nextRetryAt, detail });
        this.db.addEvent({ projectId: ev.project_id, stepId: ev.step_id, fromNode: ev.from_node, toNode: ev.to_node,
          actor: 'system', detail: { type: 'stage_push_failed', stageEventId: eventId,
            node: ev.to_node, error: detail.pushError, attempts: detail.attempts, nextRetryAt } });
        return { ok: false, reason: detail.pushError, attempts: detail.attempts, nextRetryAt };
      }
    } finally {
      this.pushLocks.delete(eventId);
    }
  }

  /** 下次 tick 补发未成功的阶段推送。 */
  async #retryPendingPushes() {
    const pending = this.db.getPendingPushes(100);
    const out = [];
    for (const ev of pending) out.push({ eventId: ev.event_id, ...await this.#deliverStagePush(ev.event_id) });
    return out;
  }

  /**
   * 两层门控（老大 2026-11-30 定案）：
   * 1) 配置 fallbackEnabled 默认 false；关闭时 project_tick 直接返回 fallback_disabled。
   * 2) 开启后也只有主控显式调用本工具才推进——定时器/事件监听一律禁止隐式触发（本插件不注册任何自动 tick）。
   * 只读旧库（project_status）不受此门控限制；与 mc-flow 启用互不连带。
   */
  async #tick() {
    if (this.cfg?.fallbackEnabled !== true) {
      return { text: j({
        ok: false, reason: 'fallback_disabled', executionMode: 'disabled',
        hint: '自动判定/推进默认关闭；如需旧行为，开启 worlds.project-flow.fallbackEnabled 后显式调用 project_tick。',
      }), failed: true };
    }
    // 先补发上次失败/未确认的阶段推送（不影响正常推进）。
    const retried = await this.#retryPendingPushes();
    const mode = await this.#presenceMode();
    const projects = this.db.runningProjects();
    const actions = [];
    for (const p of projects) {
      const pid = p.project_id;
      if (this.tickLocks.has(pid)) {
        actions.push({ project: pid, skip: 'tick already running' });
        continue;
      }
      this.tickLocks.add(pid);
      try {
        const action = await this.#advanceProject(p, mode);
        // 附判定证据（客观字段），供主控核验，不替它下 pass/fail。
        const steps = this.db.stepsOf(pid);
        const evidence = steps.filter((s) => s.decision).map((s) => {
          let d = {};
          try { d = JSON.parse(s.decision); } catch { /* ignore */ }
          return { step_id: s.step_id, node: s.node, evidence: d.evidence || [], failureReason: d.failureReason || null };
        });
        actions.push({ ...action, evidence });
      }
      catch (err) { actions.push({ project: pid, error: String(err) }); }
      finally { this.tickLocks.delete(pid); }
    }
    return { text: j({ ok: true, executionMode: 'fallback', mode, retried, actions }) };
  }

  /** 按 project.repo 查 repoMap，未命中退回全局 repoPath。 */
  #resolveRepoPath(repo) {
    const map = this.cfg.repoMap;
    if (map && typeof map === 'object' && repo && map[repo]) return map[repo];
    return this.cfg.repoPath || null;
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

    // WAITING_CONFIRM 是项目层状态，不是步骤层；步骤层 PASS 已表示节点完成。
    if (p.status === PROJECT.WAITING_CONFIRM) {
      if (mode === 'AUTO') {
        // AUTO 不自己推导，显式传当前刚完成的 step；统一走 confirmStep。
        const stepId = p.pending_confirm_step_id || st.step_id;
        this.#confirmStep(p, stepId, 'auto');
        return { project: p.project_id, action: 'auto-confirm', node: st.node, confirmed: stepId };
      }
      return { project: p.project_id, skip: 'waiting_confirm', node: st.node };
    }

    const flow = FLOW_BY_NODE[st.node];
    if (!flow) return { project: p.project_id, skip: 'unknown node', node: st.node };
    const agent = st.agent_id || flow.agent;

    // LOCAL_TEST：spawn CodeBuddy 跑一次，重入复用结果。
    if (st.node === 'LOCAL_TEST') {
      if (st.status === STEP.PASS) return { project: p.project_id, skip: 'test already done' };
      const payload = JSON.parse(st.payload || '{}');
      const cmd = payload.testCommand || this.cfg.testCommand;
      const res = await runTest(cmd, this.cfg.testTimeoutMs || 120000);
      const judge = JUDGES.judgeTest({ ...res, config: this.cfg.judges?.test || {} });
      this.db.updateStep(st.step_id, { status: judge.pass ? STEP.PASS : STEP.PENDING, decision: JSON.stringify(judge),
        error: judge.failureReason || null });
      const to = judge.pass ? 'DONE' : 'CODE';
      this.#stagePush(p, st, st.node, to, judge, !judge.pass);
      if (!judge.pass) { await this.#loopBack(p, st, 'CODE'); return { project: p.project_id, action: 'test-failed', node: st.node }; }
      this.db.updateProject(p.project_id, { status: PROJECT.DONE });
      return { project: p.project_id, action: 'done', node: st.node };
    }

    // DONE 是终点，不推进。
    if (st.node === 'DONE') return { project: p.project_id, skip: 'done' };

    // 网页 agent：未派单则派单；已派单则查 status 收结果。
    if (st.status === STEP.PENDING || !st.dispatch_task_id) {
      if (!agent || agent === 'LOCAL') return { project: p.project_id, skip: 'no agent', node: st.node };
      const payload = JSON.parse(st.payload || '{}');
      const prevDecision = this.#lastDecision(p.project_id, st.step_id);
      const prompt = makePromptEnvelope({
        project: p, step: st, conclusion: prevDecision,
        task: payload.task, originalTask: payload.originalTask, failReason: payload.failReason,
        require: payload.require,
      });
      const d = await dispatch({
        py: this.cfg.dispatchTaskPy, script: this.cfg.dispatchTaskScript,
        agent, promptText: prompt, dataDir: this.dataDir, timeoutMs: this.cfg.dispatchTimeoutMs || 15000,
      });
      if (d.code !== 0) {
        this.db.updateStep(st.step_id, { status: 'FAILED', error: `dispatch failed: ${d.stderr.slice(0, 200)}` });
        this.db.addEvent({ projectId: p.project_id, stepId: st.step_id, actor: 'system',
          detail: { type: 'dispatch_failed', reason: d.stderr.slice(0, 200) } });
        return { project: p.project_id, action: 'dispatch_failed', node: st.node, error: d.stderr.slice(0, 200) };
      }
      // 派单与状态写同一处，写回真实 task_id，杜绝下一跳重复派单（三方审阅 P0-1）。
      if (!d.taskId) {
        this.db.updateStep(st.step_id, { status: 'FAILED', error: '派单成功但未返回 TASK=，无法追踪' });
        return { project: p.project_id, action: 'dispatch-no-taskid', node: st.node };
      }
      this.db.updateStep(st.step_id, { status: STEP.RUNNING, dispatch_task_id: d.taskId });
      return { project: p.project_id, action: 'dispatched', node: st.node, agent, taskId: d.taskId };
    }

    // 已派单：按本步骤自己的 task_id 精确查询，不按 agent 猜最新（防跨项目串单）。
    const taskId = st.dispatch_task_id;
    const stt = await cliQuery({ py: this.cfg.dispatchTaskPy, script: this.cfg.dispatchTaskScript, args: ['--status'] });
    const task = findLatestTask(stt.stdout, agent, taskId);
    if (!task) return { project: p.project_id, skip: 'own task not in --status', node: st.node, taskId };

    let taskState = normalizeTaskStatus(task.status);
    if (taskState === TASK.RUNNING) return { project: p.project_id, skip: 'task running', node: st.node, taskId };
    if (taskState === TASK.FAILED) {
      // FAILED = 等回复超时，不重派；harvest 补收成功后必须重查状态，
      // 否则仍拿旧 FAILED 判定走异常分支，任务永远进不了 collect。
      const hv = await cliQuery({ py: this.cfg.dispatchTaskPy, script: this.cfg.dispatchTaskScript, args: ['--harvest', '--json'] });
      if (!/HARVESTED/.test(hv.stdout) || !hv.stdout.includes(taskId)) {
        return { project: p.project_id, skip: 'failed, harvest pending', node: st.node, taskId };
      }
      const recheck = await cliQuery({ py: this.cfg.dispatchTaskPy, script: this.cfg.dispatchTaskScript, args: ['--status'] });
      const refreshed = findLatestTask(recheck.stdout, agent, taskId);
      if (refreshed) taskState = normalizeTaskStatus(refreshed.status);
      this.db.addEvent({ projectId: p.project_id, stepId: st.step_id, actor: 'system',
        detail: { type: 'harvest_recheck', raw: refreshed?.rawStatus || task.rawStatus, normalized: taskState } });
    }
    if (taskState !== TASK.REVIEW) {
      this.db.updateStep(st.step_id, { status: 'FAILED', error: `task state ${task.rawStatus || task.status}` });
      this.db.addEvent({ projectId: p.project_id, stepId: st.step_id, actor: 'system',
        detail: { type: 'task_abnormal', raw: task.rawStatus || task.status, normalized: taskState } });
      return { project: p.project_id, action: 'task_abnormal', node: st.node, state: task.status };
    }

    // collect 全文 → judge → 转换（按 task_id 精确取）。
    const col = await cliQuery({ py: this.cfg.dispatchTaskPy, script: this.cfg.dispatchTaskScript, args: ['--collect', taskId] });
    const parsed = parseCollect(col.stdout);
    const judgeFn = JUDGES[flow.judge];
    const judgeCtx = {
      projectId: p.project_id, stepId: st.step_id, round: st.round,
      reply: parsed.reply, taskId, repo: p.repo, branch: p.branch,
      repoPath: this.#resolveRepoPath(p.repo),
      testPassed: false, // 由 LOCAL_TEST 的真实 exit code 更新；博弈阶段默认未跑测试
      config: this.cfg.judges?.[flow.judge.replace('judge', '').toLowerCase()] || {},
    };
    const judge = judgeFn ? judgeFn(judgeCtx) : { pass: true, evidence: ['no judge'] };

    if (judge.pass) {
      // PASS 只表示节点完成；确认通过是项目层 WAITING_CONFIRM，不复用 PASS。
      this.db.updateStep(st.step_id, { status: STEP.PASS, decision: JSON.stringify(judge), error: null });
      const next = this.#nextNode(st.node, judge);
      this.#stagePush(p, st, st.node, next, judge, false);
      if (next === 'DONE') {
        this.db.updateProject(p.project_id, { status: PROJECT.DONE });
        return { project: p.project_id, action: 'done', node: st.node };
      }
      await this.#setCurrent(p, st.step_id, next, st.round);
      if (mode === 'COLLAB') {
        // 待确认的是刚完成的步骤，不是 #setCurrent 更新后的下一步。
        this.db.updateProject(p.project_id, { status: PROJECT.WAITING_CONFIRM, pending_confirm_step_id: st.step_id });
      }
      return { project: p.project_id, action: 'advanced', from: st.node, to: next, mode };
    }

    // 判定失败：写决策 + 阶段推送 + 回退。step 用 FAILED，失败原因写事件。
    this.db.updateStep(st.step_id, { status: 'FAILED', decision: JSON.stringify(judge), error: judge.failureReason || null });
    this.db.addEvent({ projectId: p.project_id, stepId: st.step_id, actor: 'judge',
      detail: { type: 'judge_failed', reason: judge.failureReason, evidence: judge.evidence } });
    this.#stagePush(p, st, st.node, st.node, judge, true);
    const back = this.#backNode(st.node, judge);
    await this.#loopBack(p, st, back, judge.opinion || judge.failureReason);
    return { project: p.project_id, action: 'judge-failed', node: st.node, back, reason: judge.failureReason };
  }

  #nextNode(node, judge) {
    // 显式路由表：REVIEW 恒定进 DEBATE（复核意见必须让 GPT 回应一轮）。
    const map = {
      PLAN: 'CODE', CODE: 'REVIEW', REVIEW: 'DEBATE',
      DEBATE: 'FINAL_REVIEW', FINAL_REVIEW: 'FIELD_CHECK', FIELD_CHECK: 'LOCAL_TEST',
      LOCAL_TEST: 'DONE',
    };
    return map[node] || 'DONE';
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
    // 以目标步骤自己的 payload 为基础：跨节点回退（REVIEW/FINAL_REVIEW/FIELD_CHECK→DEBATE）
    // 不能拿失败步骤的 task/require 覆盖目标步骤原有任务。
    const targetPayload = JSON.parse(next.payload || '{}');
    const newPayload = {
      ...targetPayload,
      originalTask: targetPayload.originalTask || targetPayload.task,
      failReason: reason || '',
    };
    this.db.updateStep(next.step_id, { status: STEP.PENDING, round: st.round + 1,
      payload: JSON.stringify(newPayload) });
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
          [`worlds.${ID}.fallbackEnabled`]: {
            type: 'boolean', title: 'Fallback 自动推进（默认关）',
            description: '两层门控：默认 false，只读旧库不受限。开启后也只有主控显式调用 project_tick 才执行旧的自动判定/推进；定时器与事件监听一律禁止隐式触发。与 mc-flow 启用互不连带。',
            'x-hot': true,
          },
          [`worlds.${ID}.dbPath`]: { type: 'string', title: '数据库相对路径', 'x-hot': false },
          [`worlds.${ID}.repoPath`]: { type: 'string', title: '默认本地仓库路径', description: 'repoMap 未命中时用它做 git diff 与 file:line 客观校验。', 'x-hot': true },
          [`worlds.${ID}.repoMap`]: { type: 'object', title: '仓库映射', description: '按 project.repo 映射到本地路径，如 {"hyyLab/astock":"F:\\astock-src"}。', 'x-hot': true },
          [`worlds.${ID}.dispatchTaskPy`]: { type: 'string', title: '派活 Python 路径', 'x-hot': true },
          [`worlds.${ID}.dispatchTaskScript`]: { type: 'string', title: 'dispatch_task.py 路径', 'x-hot': true },
          [`worlds.${ID}.judges`]: { type: 'object', title: '判定规则', 'x-hot': true },
        },
      },
    };
  }
}
