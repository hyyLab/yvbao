/**
 * 项目状态机引擎：节点转换 + 客观证据判定 + prompt 信封 + 阶段推送。
 */
import { spawn } from 'node:child_process';
import { writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { nowIso, newId } from './db.js';

export const NODES = {
  PROJECT_CREATED: 'PROJECT_CREATED',
  DECOMPOSING: 'DECOMPOSING',
  PLAN: 'PLAN',
  CODE: 'CODE',
  REVIEW: 'REVIEW',
  DEBATE: 'DEBATE',
  FINAL_REVIEW: 'FINAL_REVIEW',
  FIELD_CHECK: 'FIELD_CHECK',
  LOCAL_TEST: 'LOCAL_TEST',
  DELIVERED: 'DELIVERED',
  ESCALATED: 'ESCALATED',
  CHANNEL_DOWN: 'CHANNEL_DOWN',
};

/** 节点 → 下一个节点 / 执行者 / 判定函数。 */
export const FLOW = [
  { node: 'PLAN',          role: 'yuanbao', agent: 'yuanbao',        judge: 'judgePlan' },
  { node: 'CODE',          role: 'gpt',     agent: 'chatgpt-edge',   judge: 'judgeCode' },
  { node: 'REVIEW',        role: 'yuanbao', agent: 'yuanbao',        judge: 'judgeReview' },
  { node: 'DEBATE',        role: 'gpt',     agent: 'chatgpt-edge',   judge: 'judgeDebate' },
  { node: 'FINAL_REVIEW',  role: 'yuanbao', agent: 'yuanbao',        judge: 'judgeFinal' },
  { node: 'FIELD_CHECK',   role: 'gpt-field', agent: 'chatgpt-chrome', judge: 'judgeField' },
  { node: 'LOCAL_TEST',    role: 'codebuddy', agent: 'LOCAL',        judge: 'judgeTest' },
  { node: 'DELIVERED',     role: 'system',  agent: null,             judge: null },
];
export const FLOW_BY_NODE = Object.fromEntries(FLOW.map((f) => [f.node, f]));

export function parseCollect(raw) {
  const text = String(raw || '');
  const lines = text.split(/\r?\n/);
  const first = lines[0] || '';
  const m = /AGENT=(\S+)\s+STATE=(\S+)\s+LEN=(\d+)/.exec(first);
  const sep = lines.findIndex((l) => l.trim() === '---');
  const reply = sep >= 0 ? lines.slice(sep + 1).join('\n').trim() : lines.slice(1).join('\n').trim();
  return { agent: m ? m[1] : '', state: m ? m[2] : '', len: m ? Number(m[3]) : 0, reply };
}

function count(hay, kw) { return String(hay || '').includes(kw); }
function allKw(reply, kws = []) { return kws.every((k) => count(reply, k)); }
function anyKw(reply, kws = []) { return kws.some((k) => count(reply, k)); }

/** 各判定函数：返回 { pass, evidence, failureReason }。 */
export const JUDGES = {
  judgePlan(ctx) {
    const kw = ctx.config?.keywords || ['确认没问题', '可以放行'];
    const forbid = ctx.config?.forbid || ['需要再改', '有问题'];
    const pass = allKw(ctx.reply, kw) && !anyKw(ctx.reply, forbid);
    return { pass, evidence: [`keywords=${allKw(ctx.reply, kw)}`, `forbid=${anyKw(ctx.reply, forbid)}`],
      failureReason: pass ? undefined : '方案未确认或含否定意见' };
  },
  judgeCode(ctx) {
    const hasFiles = (ctx.config?.requireFiles || []).every((f) => count(ctx.reply, f));
    const hasRefs = !ctx.config?.requireFileRefs || /\S+\.(ts|tsx|js|jsx|py|md):\d+/.test(ctx.reply);
    const pass = hasFiles && hasRefs;
    return { pass, evidence: [`requireFiles=${hasFiles}`, `fileRefs=${hasRefs}`],
      failureReason: pass ? undefined : '代码产出缺文件或行号引用' };
  },
  judgeReview(ctx) {
    const ok = anyKw(ctx.reply, ['确认没问题', '没问题', '可以放行']);
    return { pass: ok, evidence: [`confirm=${ok}`],
      failureReason: ok ? undefined : '元宝复核有意见，进 DEBATE',
      opinion: ok ? '' : ctx.reply.slice(0, 4000) };
  },
  judgeDebate(ctx) {
    const hasDiff = ctx.diffNonEmpty === true;
    const hasRefs = /\S+\.(ts|tsx|js|jsx|py|md):\d+/.test(ctx.reply);
    const passTest = ctx.testPassed === true;
    const n = [hasDiff, hasRefs, passTest].filter(Boolean).length;
    const pass = n >= 2;
    return { pass, evidence: [`diff=${hasDiff}`, `fileRefs=${hasRefs}`, `test=${passTest}`, `count=${n}`],
      failureReason: pass ? undefined : `客观证据不足（${n}/2）：diff/文件行号/测试` };
  },
  judgeFinal(ctx) {
    const kw = ctx.config?.keywords || ['确认没问题', '放行'];
    const forbid = ctx.config?.forbid || ['需要再改', '有问题'];
    const hasFiles = (ctx.config?.requireFiles || []).every((f) => count(ctx.reply, f));
    const pass = allKw(ctx.reply, kw) && !anyKw(ctx.reply, forbid) && hasFiles;
    return { pass, evidence: [`keywords=${allKw(ctx.reply, kw)}`, `forbid=${anyKw(ctx.reply, forbid)}`, `files=${hasFiles}`],
      failureReason: pass ? undefined : '终审未放行' };
  },
  judgeField(ctx) {
    const done = anyKw(ctx.reply, ['检查完成', '实地检查完成']);
    const hasRefs = /\S+\.(ts|tsx|js|jsx|py|md):\d+/.test(ctx.reply);
    const problem = anyKw(ctx.reply, ['发现问题', '存在问题']);
    const pass = done && hasRefs && !problem;
    return { pass, evidence: [`done=${done}`, `fileRefs=${hasRefs}`, `problem=${problem}`],
      failureReason: pass ? undefined : '实地检查未通过或未列文件行号' };
  },
  judgeTest(ctx) {
    const pass = ctx.exitCode === 0 && (ctx.stdout || '').includes(ctx.config?.passMarker || 'PASS');
    return { pass, evidence: [`exit=${ctx.exitCode}`, `marker=${(ctx.stdout || '').includes(ctx.config?.passMarker || 'PASS')}`],
      failureReason: pass ? undefined : '测试未通过' };
  },
};

export function makePromptEnvelope({ project, step, conclusion, task, require }) {
  const flow = FLOW_BY_NODE[step.node] || {};
  return [
    `【项目】${project.project_id} / ${project.name}`,
    `【仓库】${project.repo}`,
    `【分支】${project.branch}`,
    `【轮次】${step.round}`,
    `【本节点】${step.node}`,
    `【之前结论】${conclusion || '（无）'}`,
    `【本轮任务】${task}`,
    `【产出要求】${require || '给出可审计结论'}`,
    `【目标窗口】${flow.agent || 'LOCAL'}，请在新开的该 agent 窗口中完成，不要复用旧会话`,
  ].join('\n');
}

/** 阶段推送消息体：走到哪 + 上一轮结论 + 下一步。 */
export function stagePushText({ project, fromNode, toNode, step, decision, failed }) {
  const summary = decision?.evidence ? decision.evidence.join(' / ') : (decision?.failureReason || '（无）');
  return [
    `【项目进度】${project.name}（${project.project_id}）`,
    `节点：${fromNode} ${failed ? '❌ 未过' : '✅ 完成'} → 下一步：${toNode}`,
    `轮次：${step?.round ?? 0}`,
    `上一轮结论：${summary}`,
    `接下来：${FLOW_BY_NODE[toNode]?.agent || '系统'} ${failed ? '带失败原因重做' : '执行'}，仓库 ${project.repo}，分支 ${project.branch}`,
    `时间：${nowIso()}`,
  ].join('\n');
}

/** spawn Python 派单；--prompt-file 传完整信封。 */
export function dispatch({ py, script, agent, promptText, dataDir, timeoutMs = 15000 }) {
  return new Promise((resolve) => {
    const file = join(dataDir, `project-flow-prompt-${newId('p')}.txt`);
    let settled = false;
    let killed = false;
    let stdout = '', stderr = '';
    (async () => {
      try {
        await mkdir(dataDir, { recursive: true });
        await writeFile(file, promptText, 'utf8');
      } catch (err) { finish(-1, String(err)); return; }
      const child = spawn(py, [script, agent, `--prompt-file=${file}`, '--bg'], { windowsHide: true });
      const timer = setTimeout(() => { killed = true; try { child.kill(); } catch {} finish(-1, ''); }, timeoutMs);
      function finish(code, extra = '') {
        if (settled) return;
        settled = true; clearTimeout(timer);
        resolve({ code, stdout, stderr: stderr + extra, killed, promptFile: file });
      }
      child.stdout?.on('data', (c) => { stdout += c.toString('utf8'); });
      child.stderr?.on('data', (c) => { stderr += c.toString('utf8'); });
      child.on('error', (e) => finish(-1, String(e)));
      child.on('exit', (c) => finish(c ?? -1));
    })();
  });
}

/** spawn dispatch_task.py 的只读查询（--status / --collect / --harvest）。 */
export function cliQuery({ py, script, args, timeoutMs = 20000 }) {
  return new Promise((resolve) => {
    let settled = false;
    let stdout = '', stderr = '';
    const child = spawn(py, [script, ...args], { windowsHide: true });
    const timer = setTimeout(() => { try { child.kill(); } catch {} finish(-1); }, timeoutMs);
    function finish(code) {
      if (settled) return;
      settled = true; clearTimeout(timer);
      resolve({ code: code ?? -1, stdout, stderr });
    }
    child.stdout?.on('data', (c) => { stdout += c.toString('utf8'); });
    child.stderr?.on('data', (c) => { stderr += c.toString('utf8'); });
    child.on('error', () => finish(-1));
    child.on('exit', (c) => finish(c));
  });
}

/** 解析 --status 纯文本，取指定 agent 的最新任务。 */
export function findLatestTask(statusText, agent) {
  const lines = String(statusText || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  for (const line of lines) {
    const m = /^(\S+)\s+(\S+)\s+(REVIEW|RUNNING|FAILED|CANCELLED|BLOCKED|COMPLETED|PENDING)\s+LEN=(\d+)/.exec(line);
    if (m && m[1] === agent) return { agent: m[1], taskId: m[2], status: m[3], len: Number(m[4]) };
  }
  return null;
}

/** spawn 本地测试命令。 */
export function runTest(command, timeoutMs = 120000) {
  return new Promise((resolve) => {
    if (!command) { resolve({ exitCode: -1, stdout: '', stderr: 'testCommand 未配置' }); return; }
    let settled = false;
    const child = spawn('powershell', ['-NoProfile', '-Command', command], { windowsHide: true });
    let stdout = '', stderr = '';
    const timer = setTimeout(() => { try { child.kill(); } catch {} finish(-1); }, timeoutMs);
    function finish(code) {
      if (settled) return;
      settled = true; clearTimeout(timer);
      resolve({ exitCode: code ?? -1, stdout, stderr });
    }
    child.stdout?.on('data', (c) => { stdout += c.toString('utf8'); });
    child.stderr?.on('data', (c) => { stderr += c.toString('utf8'); });
    child.on('error', () => finish(-1));
    child.on('exit', (c) => finish(c));
  });
}
