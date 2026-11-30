/**
 * 老大在场状态：权威两态 + 元数据 + 审计 + 持久化。
 * 存储用插件自己的 JSON 文件（WorldHost.store 是只读事件存储，不能当 KV 用）。
 */
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { dirname, join } from 'node:path';

export const STATE_PRESENT = 'present';
export const STATE_AWAY = 'away';
export const VALID_STATES = [STATE_PRESENT, STATE_AWAY];
export const VALID_SOURCES = ['panel', 'explicit_user', 'system', 'correction', 'init'];

const FILE_NAME = 'laoda-state.json';
const AUDIT_FILE = 'laoda-state.audit.jsonl';

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

export function stateFile(dataDir) {
  return join(dataDir, 'laoda-state', FILE_NAME);
}

export function auditFile(dataDir) {
  return join(dataDir, 'laoda-state', AUDIT_FILE);
}

function defaultRecord() {
  return {
    state: STATE_PRESENT,
    updatedAt: new Date().toISOString(),
    source: 'init',
    reason: 'default',
    version: 1,
    isDefault: true,
    expiresAt: null,
    manualLockUntil: null,
  };
}

function cleanRecord(raw) {
  if (!isObj(raw) || !VALID_STATES.includes(raw.state)) return null;
  return {
    state: raw.state,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
    source: VALID_SOURCES.includes(raw.source) ? raw.source : 'init',
    reason: typeof raw.reason === 'string' ? raw.reason.slice(0, 200) : '',
    version: Number.isFinite(raw.version) && raw.version > 0 ? Math.floor(raw.version) : 1,
    isDefault: raw.isDefault === true,
    expiresAt: typeof raw.expiresAt === 'string' ? raw.expiresAt : null,
    manualLockUntil: typeof raw.manualLockUntil === 'string' ? raw.manualLockUntil : null,
  };
}

/** 原子写：写临时文件再 rename，避免半截 JSON。 */
async function atomicWrite(path, content) {
  await mkdir(dirname(path), { recursive: true });
  const tmp = `${path}.tmp-${process.pid}-${Date.now()}`;
  await writeFile(tmp, content, 'utf8');
  await rename(tmp, path);
}

export class LaodaStateStore {
  constructor(dataDir) {
    this.path = stateFile(dataDir);
    this.auditPath = auditFile(dataDir);
    this.record = null;
    this.loadError = null;
  }

  async load() {
    this.loadError = null;
    try {
      const text = await readFile(this.path, 'utf8');
      const parsed = cleanRecord(JSON.parse(text));
      if (!parsed) throw new Error('状态文件内容不合法');
      this.record = parsed;
    } catch (err) {
      if (err && err.code === 'ENOENT') {
        this.record = defaultRecord();
        await this.#persist(this.record);
      } else {
        this.loadError = err instanceof Error ? err.message : String(err);
        this.record = null;
      }
    }
    return this.snapshot();
  }

  async #persist(record) {
    await atomicWrite(this.path, `${JSON.stringify(record, null, 2)}\n`);
  }

  async #audit(entry) {
    try {
      await mkdir(dirname(this.auditPath), { recursive: true });
      const { appendFile } = await import('node:fs/promises');
      await appendFile(this.auditPath, `${JSON.stringify(entry)}\n`, 'utf8');
    } catch {
      /* 审计失败不影响主状态写入 */
    }
  }

  snapshot() {
    if (!this.record) {
      return { ok: false, reason: `状态不可用：${this.loadError || '未加载'}`, state: null };
    }
    return { ok: true, ...this.record };
  }

  /** 单一权威写入口。返回 { ok, ...record } 或 { ok:false, reason }。 */
  async set({ state, source = 'explicit_user', reason = '', expectedVersion = null, expiresAt = null, manualLockUntil = null }) {
    if (!this.record) return { ok: false, reason: `状态不可用：${this.loadError || '未加载'}` };
    if (!VALID_STATES.includes(state)) {
      return { ok: false, reason: `非法状态 ${JSON.stringify(state)}；只允许 ${VALID_STATES.join(' / ')}` };
    }
    if (!VALID_SOURCES.includes(source)) {
      return { ok: false, reason: `非法来源 ${JSON.stringify(source)}` };
    }
    if (typeof reason !== 'string' || !reason.trim()) {
      return { ok: false, reason: '必须给出 reason' };
    }
    if (expectedVersion !== null && expectedVersion !== undefined && expectedVersion !== this.record.version) {
      return { ok: false, reason: `版本冲突：expected ${expectedVersion}, current ${this.record.version}`, version: this.record.version };
    }

    const now = Date.now();
    const old = { ...this.record };
    const next = {
      state,
      updatedAt: new Date(now).toISOString(),
      source,
      reason: reason.trim().slice(0, 200),
      version: old.version + 1,
      isDefault: false,
      expiresAt: expiresAt === null ? null : (typeof expiresAt === 'string' ? expiresAt : null),
      manualLockUntil: manualLockUntil === null ? old.manualLockUntil : (typeof manualLockUntil === 'string' ? manualLockUntil : null),
    };

    try {
      await this.#persist(next);
    } catch (err) {
      return { ok: false, reason: `状态写入失败：${err instanceof Error ? err.message : String(err)}` };
    }
    this.record = next;
    await this.#audit({
      at: next.updatedAt,
      oldState: old.state,
      newState: next.state,
      source: next.source,
      reason: next.reason,
      oldVersion: old.version,
      newVersion: next.version,
      isDefault: false,
    });
    return { ok: true, ...next };
  }

  /** 幂等设置：相同状态直接返回，不制造新版本和事件。 */
  async setIdempotent({ state, source, reason, expectedVersion = null }) {
    if (!this.record) return { ok: false, reason: `状态不可用：${this.loadError || '未加载'}` };
    if (!VALID_STATES.includes(state)) return { ok: false, reason: `非法状态 ${JSON.stringify(state)}` };
    if (this.record.state === state) return { ok: true, unchanged: true, ...this.record };
    return this.set({ state, source, reason, expectedVersion });
  }
}
