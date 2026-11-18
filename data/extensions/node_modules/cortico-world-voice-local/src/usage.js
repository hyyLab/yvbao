/**
 * 用量账本。
 *
 * 两样东西：
 *   usage.json —— 当天调用次数，跨重启读回来，用来卡 dailyLimit。
 *   usage.log  —— 每次调用追加一行 JSON，给主人自己算花了多少。
 *
 * 单进程、单写者，不做文件锁；追加用 appendFile，不重写整个文件。
 */

import { appendFile, mkdir, open, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/** 本地日期，YYYY-MM-DD。按机器时区，不按 UTC——不然跨零点会算错一天。 */
export function localDate(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** 本地时间带时区偏移的 ISO 串，例如 2026-11-07T20:41:07+08:00。 */
export function localIso(now = new Date()) {
  const off = -now.getTimezoneOffset();
  const sign = off >= 0 ? '+' : '-';
  const oh = String(Math.floor(Math.abs(off) / 60)).padStart(2, '0');
  const om = String(Math.abs(off) % 60).padStart(2, '0');
  const pad = (n, w = 2) => String(n).padStart(w, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
    + `T${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`
    + `.${pad(now.getMilliseconds(), 3)}${sign}${oh}:${om}`;
}

export class Usage {
  constructor(dir) {
    this.dir = dir;
    this.file = join(dir, 'usage.json');
    this.logFile = join(dir, 'usage.log');
    this.state = { date: localDate(), count: 0 };
    this.loaded = false;
  }

  async load() {
    if (this.loaded) return;
    this.loaded = true;
    try {
      const text = await readFile(this.file, 'utf8');
      const j = JSON.parse(text);
      const today = localDate();
      if (j && j.date === today && Number.isFinite(Number(j.count))) {
        this.state = { date: today, count: Number(j.count) };
      } else {
        this.state = { date: today, count: 0 };
      }
    } catch {
      this.state = { date: localDate(), count: 0 };
    }
  }

  /** 今天已经用了多少次。 */
  async count() {
    await this.load();
    if (this.state.date !== localDate()) this.state = { date: localDate(), count: 0 };
    return this.state.count;
  }

  /** 记一次调用（无论成败）。 */
  async bump() {
    await this.load();
    const today = localDate();
    if (this.state.date !== today) this.state = { date: today, count: 0 };
    this.state.count += 1;
    try {
      await mkdir(this.dir, { recursive: true });
      await writeFile(this.file, `${JSON.stringify(this.state)}\n`, 'utf8');
    } catch { /* 记不住也不该拦着真正的事 */ }
    return this.state.count;
  }

  /** 追加一行调用日志。任何字段都不含密钥。 */
  async log(entry) {
    try {
      await mkdir(this.dir, { recursive: true });
      const line = JSON.stringify({ ts: localIso(), ...entry });
      await appendFile(this.logFile, `${line}\n`, 'utf8');
    } catch { /* 日志写不进不该让调用失败 */ }
  }
}

/**
 * 最近的失败记录，只读日志尾巴，不读整份。
 *
 * 为什么只读尾巴：usage.log 是只追加的，跑久了能有几 MB，为了看最近 20 条错误
 * 去把整个文件读进内存不划算。从末尾倒着读 256 KB 已经够（一行错误几十到几百字节）。
 *
 * @param {string} dir  data/voice-qq 目录
 * @param {number} n    要几条，默认 20
 * @param {number} cap  最多从文件尾读多少字节，默认 256 KB
 * @returns {Promise<{entries: object[], more: boolean}>} entries 新的在前；more 表示窗口外还有
 */
export async function recentErrors(dir, n = 20, cap = 256 * 1024) {
  const file = join(dir, 'usage.log');
  let fh;
  try {
    fh = await open(file, 'r');
  } catch {
    return { entries: [], more: false };
  }
  try {
    const { size } = await fh.stat();
    const start = Math.max(0, size - cap);
    const buf = Buffer.alloc(size - start);
    await fh.read(buf, 0, buf.length, start);
    let text = buf.toString('utf8');
    // 从中间截进来的第一行是半截，丢掉。
    if (start > 0) {
      const nl = text.indexOf('\n');
      text = nl >= 0 ? text.slice(nl + 1) : '';
    }
    const out = [];
    const lines = text.split('\n');
    for (let i = lines.length - 1; i >= 0 && out.length < n; i -= 1) {
      const line = lines[i].trim();
      if (line === '') continue;
      try {
        const j = JSON.parse(line);
        if (j && j.ok === false) out.push(j);
      } catch { /* 半行或坏行跳过，不因为一行坏掉整段 */ }
    }
    // 窗口外还有没有更多失败行：看被丢掉的前半段里有没有 "ok":false。
    const head = start > 0 ? buf.toString('utf8').slice(0, Math.min(buf.length, 65536)).includes('"ok":false') : false;
    return { entries: out, more: out.length >= n || head };
  } finally {
    await fh.close().catch(() => {});
  }
}
