/**
 * 纯函数工具层：spawn dispatch_task.py / 本地测试 / 只读证据检查。
 * 与本 World 自包含，不 import 其它 World；只返回客观字段，不返回 pass/fail。
 */
import { spawn, execFile, execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

const newId = (p) => `${p}-${randomUUID()}`;

/** spawn dispatch_task.py 派单，返回 taskId/exitCode/stderr。 */
export function dispatch({ py, script, agent, promptText, dataDir, timeoutMs = 15000 }) {
  return new Promise((resolve) => {
    const file = join(dataDir, `dispatch-prompt-${newId('p')}.txt`);
    try { writeFileSync(file, promptText, 'utf8'); }
    catch (err) { resolve({ code: -1, stdout: '', stderr: `prompt 写入失败: ${String(err.message || err)}`, taskId: null }); return; }
    let settled = false, stdout = '', stderr = '', killed = false;
    let child;
    try {
      child = spawn(py, [script, agent, `--prompt-file=${file}`, '--bg'], {
        windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
      });
    } catch (err) { resolve({ code: -1, stdout: '', stderr: `spawn failed: ${String(err.message || err)}`, taskId: null }); return; }
    const timer = setTimeout(() => { killed = true; try { child.kill(); } catch {} finish(-1); }, timeoutMs);
    function finish(code) {
      if (settled) return;
      settled = true; clearTimeout(timer);
      const m = /TASK=(\S+)/.exec(stdout);
      resolve({ code, stdout, stderr, killed, taskId: m ? m[1] : null });
    }
    child.stdout?.on('data', (c) => { stdout += c.toString('utf8'); });
    child.stderr?.on('data', (c) => { stderr += c.toString('utf8'); });
    child.on('error', (e) => { stderr += String(e?.message || e); finish(-1); });
    child.on('exit', (c) => finish(c ?? -1));
  });
}

/** spawn 只读查询（--status / --collect / --harvest）。 */
export function cliQuery({ py, script, args, timeoutMs = 20000 }) {
  return new Promise((resolve) => {
    let settled = false, stdout = '', stderr = '';
    let child;
    try {
      child = spawn(py, [script, ...args], {
        windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
      });
    } catch (err) { resolve({ code: -1, stdout: '', stderr: `spawn failed: ${String(err.message || err)}` }); return; }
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

/** 只读：git diff --numstat 统计改动行数。 */
export function checkGitDiff(repoPath, minChangedLines = 1) {
  if (!repoPath) return { ok: false, reason: '未配置仓库路径' };
  try {
    const stdout = execFileSync('git', ['-C', repoPath, 'diff', '--numstat'], {
      encoding: 'utf8', timeout: 10000, windowsHide: true,
    });
    let total = 0;
    for (const l of String(stdout || '').split(/\r?\n/).filter(Boolean)) {
      const [add, del] = l.split('\t');
      if (/^\d+$/.test(add || '')) total += Number(add) + (Number(del) || 0);
    }
    return { ok: total >= minChangedLines, changedLines: total, reason: total >= minChangedLines ? '' : `改动 ${total} 行` };
  } catch (err) { return { ok: false, changedLines: 0, reason: String(err?.message || err).slice(0, 200) }; }
}

/** 只读：校验 reply 里的 file:line 是否真实存在。 */
export function checkFileRefs(repoPath, reply) {
  const refs = [...String(reply || '').matchAll(/([\w./-]+\.(?:ts|tsx|js|jsx|py|md)):(\d+)/g)];
  if (!refs.length) return { ok: false, refs: [], reason: '回复里没有 file:line 引用' };
  const validated = refs.map((m) => {
    const rel = m[1], line = Number(m[2]);
    const full = join(repoPath, rel);
    let ok = false;
    try {
      if (existsSync(full)) ok = line >= 1 && line <= readFileSync(full, 'utf8').split(/\r?\n/).length;
    } catch { ok = false; }
    return { ref: `${rel}:${line}`, ok };
  });
  const ok = validated.length > 0 && validated.every((v) => v.ok);
  return { ok, refs: validated, reason: ok ? '' : 'file:line 引用不存在或越界' };
}

/** 本机测试命令，回执 exitCode/输出尾部/耗时；不返回 pass。 */
export function runTest(command, timeoutMs = 120000) {
  return new Promise((resolve) => {
    const started = Date.now();
    execFile('cmd.exe', ['/c', command], {
      timeout: timeoutMs, windowsHide: true, maxBuffer: 4 * 1024 * 1024,
    }, (err, stdout, stderr) => {
      resolve({
        exitCode: err?.code ?? (err ? -1 : 0),
        stdout: String(stdout || ''), stderr: String(stderr || ''),
        durationMs: Date.now() - started, killed: err?.killed === true,
      });
    });
  });
}
