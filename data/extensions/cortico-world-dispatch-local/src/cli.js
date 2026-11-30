/**
 * 纯函数工具层：spawn dispatch_task.py / 本地测试 / 只读证据检查。
 * 与本 World 自包含，不 import 其它 World；只返回客观字段，不返回 pass/fail。
 */
import { spawn, execFile, execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';

/** spawn dispatch_task.py 派单，返回 taskId/exitCode/stderr。args 由调用方构造（--bg/--send-only/--wait）。 */
export function dispatch({ py, script, args, timeoutMs = 15000 }) {
  return new Promise((resolve) => {
    let settled = false, stdout = '', stderr = '', killed = false;
    let child;
    try {
      child = spawn(py, [script, ...args], {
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
    // 未暂存 + 已暂存 + 未跟踪，三段都要算。
    const unstaged = execFileSync('git', ['-C', repoPath, 'diff', '--numstat'], { encoding: 'utf8', timeout: 10000, windowsHide: true });
    const staged = execFileSync('git', ['-C', repoPath, 'diff', '--cached', '--numstat'], { encoding: 'utf8', timeout: 10000, windowsHide: true });
    const untracked = execFileSync('git', ['-C', repoPath, 'ls-files', '--others', '--exclude-standard'], { encoding: 'utf8', timeout: 10000, windowsHide: true });
    let total = 0, files = 0;
    const countNumstat = (text) => {
      for (const l of String(text || '').split(/\r?\n/).filter(Boolean)) {
        const [add, del] = l.split('\t');
        if (/^\d+$/.test(add || '')) { total += Number(add) + (Number(del) || 0); files++; }
      }
    };
    countNumstat(unstaged);
    countNumstat(staged);
    const untrackedFiles = String(untracked || '').split(/\r?\n/).filter(Boolean);
    for (const f of untrackedFiles) { files++; try { total += readFileSync(join(repoPath, f), 'utf8').split(/\r?\n/).length; } catch {} }
    return { ok: total >= minChangedLines, changedLines: total, files, reason: total >= minChangedLines ? '' : `改动 ${total} 行` };
  } catch (err) { return { ok: false, changedLines: 0, reason: String(err?.message || err).slice(0, 200) }; }
}

/** 只读：校验 reply 里的 file:line 是否真实存在。 */
export function checkFileRefs(repoPath, reply) {
  const refs = [...String(reply || '').matchAll(/([\w./-]+\.(?:ts|tsx|js|jsx|py|md)):(\d+)/g)];
  if (!refs.length) return { ok: false, refs: [], reason: '回复里没有 file:line 引用' };
  const root = resolve(repoPath);
  const inside = (p) => p === root || p.startsWith(root + sep);
  const validated = refs.map((m) => {
    const rel = m[1], line = Number(m[2]);
    const full = resolve(root, rel);
    let ok = false, reason = '';
    if (!inside(full)) {
      reason = 'path escapes repository root';
    } else {
      try {
        if (existsSync(full)) ok = line >= 1 && line <= readFileSync(full, 'utf8').split(/\r?\n/).length;
        else reason = 'file not found';
      } catch (e) { reason = String(e?.message || e).slice(0, 80); }
    }
    return { ref: `${rel}:${line}`, ok, ...(reason ? { reason } : {}) };
  });
  const ok = validated.length > 0 && validated.every((v) => v.ok);
  return { ok, refs: validated, reason: ok ? '' : 'file:line 引用不存在或越界' };
}

/** 本机测试命令，回执 exitCode/输出尾部/耗时；不返回 pass。 */
export function runTest(command, timeoutMs = 120000, cwd = null) {
  return new Promise((resolve) => {
    const started = Date.now();
    const opts = { timeout: timeoutMs, windowsHide: true, maxBuffer: 4 * 1024 * 1024 };
    if (cwd && typeof cwd === 'string' && cwd.trim()) opts.cwd = cwd;
    execFile('cmd.exe', ['/c', command], opts, (err, stdout, stderr) => {
      resolve({
        exitCode: err?.code ?? (err ? -1 : 0),
        stdout: String(stdout || ''), stderr: String(stderr || ''),
        durationMs: Date.now() - started, killed: err?.killed === true,
      });
    });
  });
}
