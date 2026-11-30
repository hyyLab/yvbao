/**
 * 部署数据目录里的 Telegram 凭据与游标。
 *
 * 目录是 <dataDir>/telegram-bot：
 *   auth.json   Bot Token 与 bot 身份
 *   sync.json   getUpdates 的 offset
 *
 * Bot Token 是凭据，不写进 config.json，也不进日志。
 */
import { chmod, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';

const msg = (err) => (err instanceof Error ? err.message : String(err));

export class TelegramStore {
  #dir;
  #log;

  constructor(dir, log = null) {
    this.#dir = dir;
    this.#log = log;
  }

  get dir() {
    return this.#dir;
  }

  #path(name) {
    return join(this.#dir, name);
  }

  async #readJson(name) {
    try {
      return JSON.parse(await readFile(this.#path(name), 'utf8'));
    } catch (err) {
      if (err?.code !== 'ENOENT') {
        this.#log?.warn?.('telegram-bot: 状态文件读不出来，按空状态继续', {
          file: this.#path(name), error: msg(err),
        });
      }
      return null;
    }
  }

  async #writeJson(name, value) {
    await mkdir(this.#dir, { recursive: true });
    const file = this.#path(name);
    const temporary = `${file}.${randomBytes(6).toString('hex')}.tmp`;
    await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
    await rename(temporary, file);
    try {
      await chmod(file, 0o600);
    } catch {
      /* Windows 不保证 chmod，凭据文件仍在自己的部署目录里。 */
    }
  }

  async loadAuth() {
    const data = await this.#readJson('auth.json');
    const token = String(data?.token ?? '').trim();
    if (!token) return null;
    return {
      token,
      botId: data?.botId ?? '',
      username: String(data?.username ?? '').trim(),
      firstName: String(data?.firstName ?? '').trim(),
      savedAt: String(data?.savedAt ?? ''),
    };
  }

  async saveAuth(auth) {
    await this.#writeJson('auth.json', {
      token: String(auth?.token ?? ''),
      botId: auth?.botId ?? '',
      username: String(auth?.username ?? '').trim(),
      firstName: String(auth?.firstName ?? '').trim(),
      savedAt: auth?.savedAt || new Date().toISOString(),
    });
  }

  async loadOffset() {
    const data = await this.#readJson('sync.json');
    const value = Number(data?.offset);
    return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
  }

  async saveOffset(offset) {
    await this.#writeJson('sync.json', { offset: Math.max(0, Math.floor(Number(offset) || 0)) });
  }

  async clearSession() {
    await Promise.all([
      rm(this.#path('auth.json'), { force: true }),
      rm(this.#path('sync.json'), { force: true }),
    ]);
  }
}
