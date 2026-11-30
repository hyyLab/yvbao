/**
 * 项目状态机引擎：节点转换 + 客观证据判定 + prompt 信封 + 阶段推送。
 */
import { spawn, execFileSync } from 'node:child_process';
import { writeFile, mkdir } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { nowIso, newId } from './db.js';
import { normalizeTaskStatus } from './states.js';

/** 步骤节点：只保留真实步骤与终点 DONE；异常只记事件日志，不当节点。 */
export const NODES = {
  PLAN: 'PLAN',
  CODE: 'CODE',
  REVIEW: 'REVIEW',
  DEBATE: 'DEBATE',
  FINAL_REVIEW: 'FINAL_REVIEW',
  FIELD_CHECK: 'FIELD_CHECK',
  LOCAL_TEST: 'LOCAL_TEST',
  DONE: 'DONE',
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
  { node: 'DONE',          role: 'system',  agent: null,             judge: null },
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
    if (!ctx.reply || ctx.reply.trim().length < 10) return { pass: false, evidence: ['empty_or_too_short'], failureReason: '方案回复为空或过短，fail-closed' };
    // 优先结构化 verdict；否则关键词 + 实质长度 + 无否定，三者同时满足。
    let structured = null;
    try { structured = JSON.parse(ctx.reply); } catch { /* 文本回复 */ }
    const kw = ctx.config?.keywords || ['确认没问题', '可以放行'];
    const forbid = ctx.config?.forbid || ['需要再改', '有问题'];
    const verdict = structured?.verdict === 'pass';
    const kwOk = structured ? verdict : (allKw(ctx.reply, kw) && !anyKw(ctx.reply, forbid) && ctx.reply.trim().length >= 20);
    const pass = kwOk;
    return { pass, evidence: [`structured=${structured ? verdict : 'text'}`, `keywords=${kwOk}`, `chars=${ctx.reply.trim().length}`],
      failureReason: pass ? undefined : '方案未明确确认（需结构化 verdict 或 确认关键词+20字以上且无否定）' };
  },
  judgeCode(ctx) {
    const diff = checkGitDiff(ctx.repoPath, ctx.config?.minChangedLines || 1);
    const hasFiles = (ctx.config?.requireFiles || []).every((f) => count(ctx.reply, f));
    const refs = checkFileRefs(ctx.repoPath, ctx.reply);
    const pass = diff.ok && hasFiles && refs.ok;
    return { pass, evidence: [`gitDiff=${diff.ok}(${diff.changedLines ?? 0}行)`, `requireFiles=${hasFiles}`, `fileRefs=${refs.ok}`],
      failureReason: pass ? undefined : `客观证据不足：${diff.reason || ''} ${refs.reason || ''}` };
  },
  judgeReview(ctx) {
    // 复核节点恒定 PASS（元宝回复本身就是意见/确认），路由恒定进 DEBATE，
    // 由 GPT 回应意见后再终审——避免「没意见就直接放行」跳过博弈。
    const confirmed = anyKw(ctx.reply, ['确认没问题', '没问题', '可以放行']);
    return { pass: true, evidence: [`review_received=true`, `confirm=${confirmed}`],
      opinion: ctx.reply.slice(0, 4000), confirmed };
  },
  judgeDebate(ctx) {
    // 不信 agent 文本「已改好」：三项客观证据至少两项。
    const diff = checkGitDiff(ctx.repoPath, ctx.config?.minChangedLines || 1);
    const refs = checkFileRefs(ctx.repoPath, ctx.reply);
    const passTest = ctx.testPassed === true; // 由 world 注入的真实 exit code 结果
    const n = [diff.ok, refs.ok, passTest].filter(Boolean).length;
    const pass = n >= 2;
    return { pass, evidence: [`gitDiff=${diff.ok}`, `fileRefs=${refs.ok}`, `test=${passTest}`, `count=${n}`],
      failureReason: pass ? undefined : `客观证据不足（${n}/2）：gitDiff / 文件行号 / 测试` };
  },
  judgeFinal(ctx) {
    if (!ctx.reply || ctx.reply.trim().length < 10) return { pass: false, evidence: ['empty_or_too_short'], failureReason: '终审回复为空或过短，fail-closed' };
    let structured = null;
    try { structured = JSON.parse(ctx.reply); } catch { /* 文本回复 */ }
    const kw = ctx.config?.keywords || ['确认没问题', '放行'];
    const forbid = ctx.config?.forbid || ['需要再改', '有问题'];
    const verdict = structured?.verdict === 'pass';
    const kwOk = structured ? verdict : (allKw(ctx.reply, kw) && !anyKw(ctx.reply, forbid));
    const hasFiles = (ctx.config?.requireFiles || []).every((f) => count(ctx.reply, f));
    const pass = kwOk && hasFiles;
    return { pass, evidence: [`structured=${structured ? verdict : 'text'}`, `keywords=${kwOk}`, `files=${hasFiles}`],
      failureReason: pass ? undefined : '终审未放行（需结构化 verdict 或确认关键词，且无否定、产出物齐全）' };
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

export function makePromptEnvelope({ project, step, conclusion, task, originalTask, failReason, require }) {
  const flow = FLOW_BY_NODE[step.node] || {};
  const actualTask = originalTask || task;
  return [
    `【项目】${project.project_id} / ${project.name}`,
    `【仓库】${project.repo}`,
    `【分支】${project.branch}`,
    `【轮次】${step.round}`,
    `【本节点】${step.node}`,
    `【之前结论】${conclusion || '（无）'}`,
    `【本轮任务】${actualTask}`,
    ...(failReason ? [`【失败原因】${failReason}`] : []),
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

/** 客观证据：检查仓库 git diff 是否有改动、改动行数。 */
export function checkGitDiff(repoPath, minChangedLines = 1) {
  if (!repoPath) return { ok: false, reason: '未配置仓库路径' };
  try {
    const out = execFileSync('git', ['-C', repoPath, 'diff', '--numstat'], { encoding: 'utf8', timeout: 15000 });
    const lines = out.split(/\r?\n/).filter(Boolean).reduce((sum, line) => {
      const [a, b] = line.split('\t');
      return sum + (Number(a) > 0 ? Number(a) : 0) + (Number(b) > 0 ? Number(b) : 0);
    }, 0);
    return { ok: lines >= minChangedLines, changedLines: lines, reason: lines >= minChangedLines ? '' : `改动 ${lines} 行 < ${minChangedLines}` };
  } catch (err) {
    return { ok: false, reason: `git diff 失败: ${String(err.message || err).slice(0, 120)}` };
  }
}

/** 客观证据：校验回复里的 path:line 是否真实存在（文件存在、行号在范围内）。 */
export function checkFileRefs(repoPath, reply) {
  const refs = [...String(reply || '').matchAll(/([\w./-]+\.(?:ts|tsx|js|jsx|py|md)):(\d+)/g)];
  if (!refs.length) return { ok: false, refs: [], reason: '回复里没有 file:line 引用' };
  if (!repoPath) return { ok: false, refs: refs.map((m) => m[0]), reason: '未配置仓库路径，无法校验' };
  const validated = refs.map((m) => {
    const file = resolve(repoPath, m[1]);
    let lineCount = 0;
    try { lineCount = readFileSync(file, 'utf8').split(/\r?\n/).length; } catch { /* 不存在 */ }
    const line = Number(m[2]);
    return { ref: m[0], ok: lineCount > 0 && line >= 1 && line <= lineCount };
  });
  const ok = validated.length > 0 && validated.every((v) => v.ok);
  return { ok, refs: validated.map((v) => v.ref), reason: ok ? '' : 'file:line 引用不存在或越界' };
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
      let child;
      try {
        child = spawn(py, [script, agent, `--prompt-file=${file}`, '--bg'], {
          windowsHide: true,
          env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
        });
      } catch (err) {
        settled = true;
        resolve({ code: -1, stdout: '', stderr: `spawn failed: ${String(err.message || err)}`, killed: false, promptFile: file, taskId: null });
        return;
      }
      const timer = setTimeout(() => { killed = true; try { child.kill(); } catch {} finish(-1, ''); }, timeoutMs);
      function finish(code, extra = '') {
        if (settled) return;
        settled = true; clearTimeout(timer);
        const m = /TASK=(\S+)/.exec(stdout);
      resolve({ code, stdout, stderr: stderr + extra, killed, promptFile: file, taskId: m ? m[1] : null });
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
    let child;
    try {
      child = spawn(py, [script, ...args], {
        windowsHide: true,
        env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
      });
    }
    catch (err) { resolve({ code: -1, stdout: '', stderr: `spawn failed: ${String(err.message || err)}` }); return; }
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
export function findLatestTask(statusText, agent, taskId = null) {
  const lines = String(statusText || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  for (const line of lines) {
    const m = /^(\S+)\s+(\S+)\s+(REVIEW|RUNNING|FAILED|CANCELLED|BLOCKED|COMPLETED|PENDING)\s+LEN=(\d+)/.exec(line);
    if (!m) continue;
    // 有 taskId 时精确匹配本步骤任务，杜绝按 agent 抓到别的任务。
    if (taskId ? m[2] === taskId : m[1] === agent) {
      // CLI 真实输出可能含 CANCELLED/BLOCKED/COMPLETED；解析后立刻归一化到四态，
      // 原值留 rawStatus 供事件日志，不让旧状态漏进状态机。
      return { agent: m[1], taskId: m[2], status: normalizeTaskStatus(m[3]),
        rawStatus: m[3], len: Number(m[4]) };
    }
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
