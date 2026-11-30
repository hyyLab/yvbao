/**
 * OCR 心跳调度器。
 *
 * 设计要点：
 * - observeTick() 内部直接 runListeners()（代码自动触发，不依赖模型自觉调工具）。
 * - listener 统一 ListenerResult 契约，独立超时/异常/防重入/最小间隔。
 * - 快照按 listener id 分 key 落盘，重启首跳不误报 changed。
 * - 无变化不 pushEvent 唤醒模型；CHANGED / REVIEW / FAILED 才进主控处理链。
 * - 失败不伪装成 UNCHANGED；连续失败退避去重。
 */
import { spawn } from 'node:child_process';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';

const SNAPSHOT_FILE = 'ocr-heartbeat.json';
const STATUS_RE = /^([A-Za-z0-9_-]+)\s+([A-Za-z0-9_-]+)\s+(REVIEW|RUNNING|FAILED|CANCELLED|BLOCKED|COMPLETED|PENDING)\s+LEN=(\d+)\s+(\S+)/;
const ATTENTION_STATUSES = new Set(['REVIEW', 'FAILED', 'BLOCKED']);

function nowIso() { return new Date().toISOString(); }
function isObj(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }

function parseStatus(text) {
  const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length === 1 && lines[0] === 'NO_TASKS') return { tasks: [] };
  const tasks = [];
  for (const line of lines) {
    const m = STATUS_RE.exec(line);
    if (!m) continue;
    tasks.push({ agent: m[1], taskId: m[2], status: m[3], len: Number(m[4]), updatedAt: m[5] });
  }
  return { tasks };
}

/**
 * 读项目状态机的当前上下文，附到心跳正文（防主控失忆）。
 * 只读 projects.sqlite3，不跨插件 import、不影响 dispatch_watch。
 */
export async function projectContext(dataDir, log) {
  try {
    const { DatabaseSync } = await import('node:sqlite');
    const path = join(dataDir, 'project-flow', 'projects.sqlite3');
    const db = new DatabaseSync(path, { readOnly: true });
    const rows = db.prepare("SELECT project_id, name, status, current_step_id FROM projects WHERE status='RUNNING' LIMIT 1").all();
    if (!rows.length) { db.close(); return ''; }
    const p = rows[0];
    const st = db.prepare('SELECT node, round, decision, payload FROM steps WHERE step_id=?').get(p.current_step_id);
    db.close();
    let conclusion = '';
    try { conclusion = JSON.stringify(JSON.parse(st?.decision || '{}').evidence || '').slice(0, 300); } catch { conclusion = ''; }
    let next = '';
    try { next = JSON.parse(st?.payload || '{}').task || ''; } catch { /* ignore */ }
    return [
      `[项目心跳] ${p.project_id} / ${p.name}`,
      `节点：${st?.node || '-'}，第 ${st?.round || 0} 轮`,
      `上一轮结论：${conclusion || '（无）'}`,
      `下一步：${next || '先调 project_status 读当前状态'}`,
      '⚠️ 先调 project_status 读当前状态；读不到先补读，不要凭空推进。',
    ].join('\n');
  } catch {
    return ''; // 没有项目库或读失败：心跳照常，不附带项目上下文
  }
}

export class HeartbeatScheduler {
  constructor({ dataDir, config, log }) {
    this.dataDir = dataDir;
    this.config = config;
    this.log = log;
    this.snapshotPath = join(dataDir, SNAPSHOT_FILE);
    this.snapshot = {};
    this.running = new Set();
    this.listeners = [{ id: 'dispatch_watch', fn: (args) => this.#dispatchWatch(args) }];
    this.runCount = 0;
  }

  async load() {
    try {
      const raw = JSON.parse(await readFile(this.snapshotPath, 'utf8'));
      this.snapshot = isObj(raw) ? raw : {};
    } catch {
      this.snapshot = {};
    }
  }

  async #saveSnapshot() {
    try {
      await mkdir(this.dataDir, { recursive: true });
      await writeFile(this.snapshotPath, `${JSON.stringify(this.snapshot, null, 2)}\n`, 'utf8');
    } catch (err) {
      this.log?.warn?.('[heartbeat] 快照写入失败', { err: String(err) });
    }
  }

  #cfg(key, fallback) {
    const v = this.config?.[key];
    return v === undefined || v === null ? fallback : v;
  }

  #enabled(id) {
    const listenersCfg = this.#cfg('heartbeatListeners', {});
    const entry = isObj(listenersCfg) ? listenersCfg[id] : undefined;
    if (entry === undefined) return true;
    if (typeof entry === 'boolean') return entry;
    return entry?.enabled !== false;
  }

  #minInterval(id, fallback) {
    const listenersCfg = this.#cfg('heartbeatListeners', {});
    const entry = isObj(listenersCfg) ? listenersCfg[id] : null;
    return Number(entry?.minIntervalMs ?? fallback);
  }

  #timeout(id, fallback) {
    const listenersCfg = this.#cfg('heartbeatListeners', {});
    const entry = isObj(listenersCfg) ? listenersCfg[id] : null;
    return Number(entry?.timeoutMs ?? fallback);
  }

  /** 跑一个 listener，返回标准 ListenerResult。 */
  async #runOne(listener, force) {
    const { id } = listener;
    const started = Date.now();
    const base = () => ({ id, status: 'ok', durationMs: Date.now() - started });
    if (!this.#enabled(id)) return { ...base(), status: 'skip', detail: 'disabled' };
    if (this.running.has(id)) return { ...base(), status: 'skip', detail: 'already running' };

    const prev = this.snapshot[id] || {};
    const minInterval = Math.max(0, this.#minInterval(id, 120000));
    if (!force && prev.lastRunAt && Date.now() - Date.parse(prev.lastRunAt) < minInterval) {
      return { ...base(), status: 'skip', detail: 'within minInterval' };
    }

    const failures = Number(prev.consecutiveFailures || 0);
    if (!force && failures > 0) {
      const backoff = Math.min(600000, 60000 * (2 ** Math.min(failures - 1, 4)));
      if (prev.lastErrorAt && Date.now() - Date.parse(prev.lastErrorAt) < backoff) {
        return { ...base(), status: 'skip', detail: 'error backoff' };
      }
    }

    this.running.add(id);
    const timeoutMs = Math.max(1000, this.#timeout(id, 15000));
    try {
      const result = await Promise.race([
        listener.fn({ timeoutMs }),
        new Promise((_, reject) => setTimeout(() => reject(new Error(`listener timeout ${timeoutMs}ms`)), timeoutMs)),
      ]);
      this.snapshot[id] = {
        ...prev,
        lastRunAt: nowIso(),
        lastSuccessAt: nowIso(),
        consecutiveFailures: 0,
        lastError: null,
        ...(result.snapshot || {}),
      };
      await this.#saveSnapshot();
      return { ...base(), ...result, durationMs: Date.now() - started };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.snapshot[id] = {
        ...prev,
        lastRunAt: nowIso(),
        lastErrorAt: nowIso(),
        consecutiveFailures: failures + 1,
        lastError: message.slice(0, 300),
      };
      await this.#saveSnapshot();
      this.log?.warn?.('[heartbeat] listener 失败', { id, err: message });
      return { ...base(), status: 'error', error: message, durationMs: Date.now() - started };
    } finally {
      this.running.delete(id);
    }
  }

  /** 触发一轮调度。返回 HeartbeatRun。 */
  async run(force = false) {
    const runId = `hb-${Date.now()}-${++this.runCount}`;
    const startedAt = nowIso();
    const results = [];
    // 首期只有一个真实 listener；有界并发预留，顺序执行即可。
    for (const listener of this.listeners) {
      results.push(await this.#runOne(listener, force));
    }
    const status = results.some((r) => r.status === 'error') ? 'error'
      : results.some((r) => r.status === 'changed' || r.status === 'review') ? 'changed'
        : 'ok';
    return { runId, startedAt, finishedAt: nowIso(), status, listeners: results };
  }

  /** 判断是否有需要唤醒主控的变化。 */
  static needsAttention(run) {
    return run.listeners.some((r) => r.status === 'changed' || r.status === 'error');
  }

  /** 把 HeartbeatRun 压成给主控的事件正文。 */
  static eventText(run) {
    const parts = [`[心跳调度 ${run.runId}] ${run.status}`];
    for (const r of run.listeners) {
      if (r.status === 'ok' || r.status === 'skip') continue;
      if (r.status === 'error') { parts.push(`${r.id}: ERROR ${r.error}`); continue; }
      const d = r.detail || {};
      const tasks = Array.isArray(d.tasks) ? d.tasks : [];
      if (r.action === 'collect') {
        parts.push(`${r.id}: 有结果待收 → --collect ${r.taskId || ''}`);
      } else if (r.action === 'harvest') {
        parts.push(`${r.id}: 失败/卡住 → --harvest`);
      } else {
        const shown = tasks.slice(0, 8).map((t) => `${t.taskId}=${t.status}`).join(', ');
        const more = tasks.length > 8 ? ` …另 ${tasks.length - 8} 条` : '';
        parts.push(`${r.id}: 状态变化 ${shown}${more}`);
      }
    }
    return parts.join('\n');
  }

  /** dispatch_watch：内部 spawn Python --status，纯文本解析，对比快照。 */
  async #dispatchWatch({ timeoutMs }) {
    const py = String(this.#cfg('dispatchTaskPy', '') || '').trim();
    const script = String(this.#cfg('dispatchTaskScript', '') || '').trim();
    if (!py || !script) {
      return { status: 'error', error: 'dispatchTaskPy / dispatchTaskScript 未配置', snapshot: {} };
    }

    const { stdout, stderr, code, killed } = await this.#spawnStatus(py, script, timeoutMs);
    if (killed) {
      return { status: 'error', error: `--status 超时 ${timeoutMs}ms`, snapshot: {} };
    }
    if (code !== 0) {
      return { status: 'error', error: `--status 退出码 ${code}: ${stderr.slice(0, 200)}`, snapshot: {} };
    }
    const parsed = parseStatus(stdout);
    if (!parsed.tasks.length && !/NO_TASKS/.test(stdout)) {
      return { status: 'error', error: `--status 输出无法解析: ${stdout.slice(0, 200)}`, snapshot: {} };
    }

    const prevTasks = this.snapshot.dispatch_watch?.tasks || {};
    const nextTasks = {};
    for (const t of parsed.tasks) nextTasks[t.taskId] = t.status;

    const changed = parsed.tasks.some((t) => prevTasks[t.taskId] !== t.status)
      || Object.keys(prevTasks).some((id) => !(id in nextTasks));

    const attention = parsed.tasks.filter((t) => ATTENTION_STATUSES.has(t.status));
    let action = 'none';
    let taskId = '';
    if (attention.length) {
      const review = attention.find((t) => t.status === 'REVIEW');
      const failed = attention.find((t) => t.status === 'FAILED' || t.status === 'BLOCKED');
      if (review) { action = 'collect'; taskId = review.taskId; }
      else if (failed) { action = 'harvest'; taskId = failed.taskId; }
    }

    return {
      status: changed ? 'changed' : 'ok',
      action: changed ? action : 'none',
      taskId: changed ? taskId : '',
      detail: { tasks: parsed.tasks, changed },
      snapshot: { tasks: nextTasks },
    };
  }

  #spawnStatus(py, script, timeoutMs) {
    return new Promise((resolve) => {
      let settled = false;
      let killed = false;
      let stdout = '';
      let stderr = '';
      const child = spawn(py, [script, '--status'], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      const finish = (code) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve({ stdout, stderr, code, killed });
      };
      const timer = setTimeout(() => {
        if (settled) return;
        killed = true;
        try { child.kill(); } catch { /* ignore */ }
        finish(-1);
      }, timeoutMs);
      child.stdout?.on('data', (chunk) => {
        if (stdout.length < 20000) stdout += chunk.toString('utf8');
      });
      child.stderr?.on('data', (chunk) => {
        if (stderr.length < 4000) stderr += chunk.toString('utf8');
      });
      child.on('error', (err) => { stderr += String(err); finish(-1); });
      child.on('exit', (code) => finish(code ?? -1));
    });
  }
}
