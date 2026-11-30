/**
 * 派活与验证 World。
 * 边界：只把 dispatch_task.py 和本地证据检查工具化；回执只给客观字段，
 * 不返回 pass/fail，不替主控判定、不替主控选下一步工具。
 */
import { join } from 'node:path';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import {
  dispatch, cliQuery, runTest, checkGitDiff, checkFileRefs,
} from './cli.js';

export const ID = 'dispatch';
export const LABEL = '派活与验证';

/**
 * 唯一声明源。definition.js 必须 import 本数组，describe.json 由它生成。
 * 工具用法写在 description 里（含触发情境与回执字段），环境提示词不写工具手册。
 */
export const TOOL_DECLS = [
  {
    name: 'dispatch_run', tags: ['write'],
    description: '派一个任务给指定 agent（同情境用 agent 参数区分目标，不是每个 agent 一个工具）。用法：把完整 prompt 直接传入 prompt；调用前确认该 agent 无在跑任务（同 agent 串行，不同 agent 可并行）。回执含 taskId、agent、exitCode、stderr；不表示对方已读或已完成。',
    parameters: {
      type: 'object',
      properties: {
        agent: { type: 'string', minLength: 1, description: 'agent id，如 chatgpt-edge / yuanbao / deepseek / chatgpt-chrome / gemini / glm。' },
        prompt: { type: 'string', minLength: 1 },
        mode: { type: 'string', enum: ['bg', 'send-only'], description: '默认 bg。GLM 用 send-only。' },
        waitSec: { type: 'integer', minimum: 1, description: 'bg 模式的等待秒数，默认 240。' },
      },
      required: ['agent', 'prompt'], additionalProperties: false,
    },
  },
  {
    name: 'dispatch_status', tags: ['read'],
    description: '查派活库任务状态（客观事实）。适用情境：心跳后判断任务是否在跑、是否可收。回执 tasks[] 含 agent/taskId/status/len/rawStatus；状态已归一到四态，原值在 rawStatus。不给“该收/该补收”的建议。',
    parameters: {
      type: 'object', properties: {
        task_id: { type: 'string', description: '可选：只看指定 taskId。' },
        agent: { type: 'string', description: '可选：只看指定 agent。' },
      }, additionalProperties: false,
    },
  },
  {
    name: 'dispatch_collect', tags: ['read'],
    description: '收一个 REVIEW 任务的回复全文。只打印库里已有的内容，不去网页抓。适用情境：dispatch_status 显示 REVIEW。回执含 taskId、reply、chars；FAILED 时调用只会拿到超时错误信息。',
    parameters: {
      type: 'object', properties: { task_id: { type: 'string', minLength: 1 } },
      required: ['task_id'], additionalProperties: false,
    },
  },
  {
    name: 'dispatch_harvest', tags: ['write'],
    description: '从网页抓卡住/超时任务的回复并落库。适用情境：dispatch_status 显示 FAILED/BLOCKED，或长任务 RUNNING 且页面疑似已答完。回执是脚本原始 stdout/stderr（含 HARVESTED / PENDING_STABLE / NO_STALE_REPLY），不替主控判定。注意：脚本扫全部 stale 任务，task_id 仅用于回执标注。',
    parameters: {
      type: 'object', properties: { task_id: { type: 'string', description: '可选，仅用于回执标注，不影响脚本扫描范围。' } },
      additionalProperties: false,
    },
  },
  {
    name: 'verify_git_diff', tags: ['read'],
    description: '只读检查仓库是否有改动及改动行数。适用情境：核验 agent 声称“已改代码”。回执 changedLines/ok/reason；不返回 pass/fail，是否达标由主控判断。',
    parameters: {
      type: 'object', properties: {
        repo: { type: 'string', description: '仓库名（按 repoMap 解析本地路径），或直接给 local_path。' },
        local_path: { type: 'string', description: '本地仓库绝对路径（优先于 repo）。' },
      }, additionalProperties: false,
    },
  },
  {
    name: 'verify_file_refs', tags: ['read'],
    description: '只读校验回复里的 file:line 引用是否真实存在（文件存在、行号在范围内）。适用情境：核验回复里的产出物证据。回执 refs[{ref,ok}]；不返回 pass/fail。',
    parameters: {
      type: 'object', properties: {
        local_path: { type: 'string', minLength: 1, description: '本地仓库绝对路径。' },
        reply: { type: 'string', minLength: 1, description: '待校验的回复全文。' },
      }, required: ['local_path', 'reply'], additionalProperties: false,
    },
  },
  {
    name: 'verify_test_run', tags: ['write'],
    description: '在本机执行一次测试命令（有副作用），回执 exitCode / stdoutTail / stderrTail / durationMs。适用情境：本地终验。不返回 pass/fail——退出码和输出由主控自己判断。',
    parameters: {
      type: 'object', properties: {
        command: { type: 'string', minLength: 1 },
        cwd: { type: 'string', description: '可选：工作目录（命令在该目录下执行）。' },
        timeoutSec: { type: 'integer', minimum: 1, description: '默认 120。' },
      }, required: ['command'], additionalProperties: false,
    },
  },
];

const TOOL_SUMMARIES = {
  dispatch_run: { zh: '派一个任务给指定 agent（agent 参数区分目标）。', en: 'Dispatch one task to an agent.' },
  dispatch_status: { zh: '查任务状态（客观四态 + 原值）。', en: 'Read task statuses (normalized + raw).' },
  dispatch_collect: { zh: '收 REVIEW 任务已落库的回复。', en: 'Collect a REVIEW task reply.' },
  dispatch_harvest: { zh: '从网页补收卡住/超时任务的回复。', en: 'Harvest late web replies.' },
  verify_git_diff: { zh: '只读检查仓库改动行数。', en: 'Read git diff stats.' },
  verify_file_refs: { zh: '只读校验 file:line 引用真实性。', en: 'Verify file:line references.' },
  verify_test_run: { zh: '本机跑一次测试，回执 exitCode 与输出。', en: 'Run a local test command.' },
};

function j(v) { return JSON.stringify(v, null, 2); }
function fail(reason) { return { text: j({ ok: false, reason }), failed: true }; }
function receipt(v) { return { text: j(v) }; }

export class DispatchWorld {
  constructor({ cfg, dataDir }) {
    this.cfg = cfg || {};
    this.dataDir = dataDir;
    this.host = null;
    this.repoMap = this.cfg.repoMap || {};
    this.repoPath = this.cfg.repoPath || '';
  }
  id = ID;
  label = LABEL;
  envPromptVars() { return {}; }

  async start(host) { this.host = host; this.host?.log?.info?.('[dispatch] 派活与验证 World 已启动'); }
  async stop() { this.host = null; }

  #cli(args, timeoutMs = 20000) {
    const py = String(this.cfg.dispatchTaskPy || '').trim();
    const script = String(this.cfg.dispatchTaskScript || '').trim();
    if (!py || !script) return { code: -1, stdout: '', stderr: 'dispatchTaskPy / dispatchTaskScript 未配置' };
    return cliQuery({ py, script, args, timeoutMs });
  }

  #resolvePath(a) {
    if (a?.local_path) return a.local_path;
    if (a?.repo && this.repoMap[a.repo]) return this.repoMap[a.repo];
    return this.repoPath || null;
  }

  tools() {
    const h = {
      dispatch_run: async (a) => this.#run(a),
      dispatch_status: async (a) => this.#status(a),
      dispatch_collect: async (a) => this.#collect(a),
      dispatch_harvest: async (a) => this.#harvest(a),
      verify_git_diff: (a) => this.#gitDiff(a),
      verify_file_refs: (a) => this.#refs(a),
      verify_test_run: async (a) => this.#test(a),
    };
    return TOOL_DECLS.map((d) => ({ ...d, handler: h[d.name] }));
  }

  async #run(a) {
    if (!a?.agent || !a?.prompt) return fail('agent 与 prompt 必填');
    const py = String(this.cfg.dispatchTaskPy || '').trim();
    const script = String(this.cfg.dispatchTaskScript || '').trim();
    if (!py || !script) return fail('dispatchTaskPy / dispatchTaskScript 未配置');
    const dir = await mkdtemp(join(tmpdir(), 'dispatch-'));
    const file = join(dir, 'prompt.txt');
    await writeFile(file, a.prompt, 'utf8');
    const args = [a.agent, `--prompt-file=${file}`];
    if (a.mode === 'send-only') args.push('--send-only');
    else { args.push('--bg'); args.push(`--wait=${a.waitSec || 240}`); }
    const r = await dispatch({ py, script, args, timeoutMs: 15000 })
      .catch((e) => ({ code: -1, stdout: '', stderr: String(e?.message || e), taskId: null }));
    return receipt({ ok: r.code === 0, agent: a.agent, taskId: r.taskId || null,
      exitCode: r.code, stderr: String(r.stderr || '').slice(0, 400), killed: !!r.killed, mode: a.mode || 'bg' });
  }

  async #status(a = {}) {
    const r = await this.#cli(['--status']);
    if (r.code !== 0) return receipt({ ok: false, exitCode: r.code, stderr: String(r.stderr || '').slice(0, 400) });
    const lines = String(r.stdout || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const tasks = [];
    for (const line of lines) {
      if (line === 'NO_TASKS') continue;
      const m = /^(\S+)\s+(\S+)\s+(REVIEW|RUNNING|FAILED|CANCELLED|BLOCKED|COMPLETED|PENDING)\s+LEN=(\d+)\s+(\S+)/.exec(line);
      if (!m) continue;
      if (a.agent && m[1] !== a.agent) continue;
      if (a.task_id && m[2] !== a.task_id) continue;
      tasks.push({ agent: m[1], taskId: m[2], status: m[3], len: Number(m[4]), updatedAt: m[5] });
    }
    return receipt({ ok: true, tasks });
  }

  async #collect(a) {
    if (!a?.task_id) return fail('task_id 必填');
    const r = await this.#cli(['--collect', a.task_id]);
    return receipt({ ok: r.code === 0, taskId: a.task_id, exitCode: r.code,
      reply: String(r.stdout || ''), chars: String(r.stdout || '').length,
      stderr: String(r.stderr || '').slice(0, 400) });
  }

  async #harvest(a = {}) {
    const r = await this.#cli(['--harvest', '--json']);
    return receipt({ ok: r.code === 0, taskId: a.task_id || null, exitCode: r.code,
      stdout: String(r.stdout || '').slice(0, 4000), stderr: String(r.stderr || '').slice(0, 400) });
  }

  #gitDiff(a = {}) {
    const path = this.#resolvePath(a);
    const r = checkGitDiff(path, 1);
    return receipt({ ok: true, path: path || null, changedLines: r.changedLines ?? 0, reason: r.reason || null });
  }

  #refs(a = {}) {
    if (!a?.local_path || !a?.reply) return fail('local_path 与 reply 必填');
    const r = checkFileRefs(a.local_path, a.reply);
    return receipt({ ok: r.ok !== false, refs: r.refs || [], reason: r.reason || null });
  }

  async #test(a = {}) {
    if (!a?.command) return fail('command 必填');
    const r = await runTest(a.command, (a.timeoutSec || 120) * 1000, a.cwd || null);
    return receipt({ ok: true, exitCode: r.exitCode,
      stdoutTail: String(r.stdout || '').slice(-2000), stderrTail: String(r.stderr || '').slice(-2000),
      durationMs: r.durationMs ?? null });
  }

  configGroup() {
    return {
      id: `world:${ID}`, owner: `world:${ID}`,
      schema: {
        type: 'object', title: '派活与验证',
        description: 'dispatch_task.py 的工具化入口与只读证据工具；只回客观事实。',
        properties: {
          [`worlds.${ID}.enabled`]: { type: 'boolean', title: '启用', 'x-hot': true },
          [`worlds.${ID}.dispatchTaskPy`]: { type: 'string', title: 'Python 路径', 'x-hot': true },
          [`worlds.${ID}.dispatchTaskScript`]: { type: 'string', title: 'dispatch_task.py 路径', 'x-hot': true },
          [`worlds.${ID}.repoPath`]: { type: 'string', title: '默认仓库路径', 'x-hot': true },
          [`worlds.${ID}.repoMap`]: { type: 'object', title: '仓库映射', 'x-hot': true },
        },
      },
    };
  }
}
