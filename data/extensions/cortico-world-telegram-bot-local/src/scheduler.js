/**
 * 定时/延时消息调度器（进程内，重启后清空）。
 *
 * schedule 支持：
 *   - "+30s" / "+5m" / "+2h"  相对延时
 *   - ISO 8601 绝对时间（如 2026-11-28T10:00:00+08:00）
 *   - Unix 秒/毫秒时间戳（10 位按秒，13 位按毫秒）
 */
const msgOf = (err) => (err instanceof Error ? err.message : String(err));

export function parseSchedule(value, nowMs = Date.now()) {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  const rel = raw.match(/^\+(\d+(?:\.\d+)?)\s*(s|sec|m|min|h|hour)$/i);
  if (rel) {
    const n = Number(rel[1]);
    const unit = rel[2].toLowerCase();
    const mult = unit.startsWith('s') ? 1000 : unit.startsWith('m') ? 60000 : 3600000;
    return nowMs + Math.round(n * mult);
  }
  if (/^\d+$/.test(raw)) {
    const n = Number(raw);
    return n < 1e11 ? n * 1000 : n;
  }
  const ms = Date.parse(raw);
  return Number.isNaN(ms) ? null : ms;
}

export class Scheduler {
  #log;
  #timers = new Map();
  #seq = 0;

  constructor(log = null) {
    this.#log = log;
  }

  /** 到点执行 fn；返回 job id。时间已过立即执行。 */
  schedule(atMs, fn) {
    const id = `job-${Date.now()}-${++this.#seq}`;
    const delay = Math.max(0, Number(atMs) - Date.now());
    const timer = setTimeout(async () => {
      const entry = this.#timers.get(id);
      try {
        const out = await fn();
        // 客观执行结果：保存 fn 的回执（含真实 chat_id / message_id），不推断已读。
        if (entry) entry.outcome = { status: 'done', at: new Date().toISOString(), result: out ?? null };
      } catch (err) {
        const message = msgOf(err);
        if (entry) entry.outcome = { status: 'failed', at: new Date().toISOString(), error: message };
        this.#log?.warn?.('telegram-bot: 定时任务失败', { error: message });
      } finally {
        // 结果保留 1 小时，供 telegram_schedule_list / outcome 查询；
        // 用 unref 避免阻止进程退出，到点后从表中移除。
        const cleanup = setTimeout(() => this.#timers.delete(id), 60 * 60 * 1000);
        cleanup.unref?.();
        if (entry) entry.cleanup = cleanup;
      }
    }, delay);
    this.#timers.set(id, { timer, atMs, outcome: null });
    return id;
  }

  cancel(id) {
    const entry = this.#timers.get(String(id ?? ''));
    if (!entry) return false;
    clearTimeout(entry.timer);
    if (entry.cleanup) clearTimeout(entry.cleanup);
    this.#timers.delete(String(id));
    return true;
  }

  list() {
    return [...this.#timers.entries()].map(([id, e]) => ({
      id, at: new Date(e.atMs).toISOString(), outcome: e.outcome ?? null,
    }));
  }

  /** 读取某个 job 的客观执行结果（含真实 message_id），供回执使用。 */
  outcome(id) {
    return this.#timers.get(String(id ?? ''))?.outcome ?? null;
  }

  clear() {
    for (const entry of this.#timers.values()) {
      clearTimeout(entry.timer);
      if (entry.cleanup) clearTimeout(entry.cleanup);
    }
    this.#timers.clear();
  }

  get size() {
    return this.#timers.size;
  }
}
