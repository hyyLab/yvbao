/**
 * Telegram getUpdates 长轮询驱动。
 *
 * 一条循环持续拉 getUpdates；发送走独立的 API 方法。
 * 回调只把消息交给 World；401/404（token 失效）在这里识别为 expired。
 */
import { getUpdates, TelegramError } from './api.js';

const msgOf = (err) => (err instanceof Error ? err.message : String(err));

export class TelegramDriver {
  #auth;
  #store;
  #log;
  #fetchImpl;
  #onMessage;
  #onStatus;
  #stopped = true;
  #loop = null;
  #abort = null;
  #wake = null;
  #pollTimeoutSec;
  #reconnectBaseMs;
  #reconnectMaxMs;

  running = false;
  connected = false;

  constructor({
    auth,
    store,
    log = null,
    fetchImpl = globalThis.fetch,
    onMessage,
    onStatus,
    pollTimeoutSec = 30,
    reconnectBaseMs = 1000,
    reconnectMaxMs = 30000,
  }) {
    this.#auth = auth;
    this.#store = store;
    this.#log = log;
    this.#fetchImpl = fetchImpl;
    this.#onMessage = onMessage;
    this.#onStatus = onStatus;
    this.#pollTimeoutSec = pollTimeoutSec;
    this.#reconnectBaseMs = reconnectBaseMs;
    this.#reconnectMaxMs = reconnectMaxMs;
  }

  get identity() {
    return {
      botId: this.#auth?.botId ?? '',
      username: this.#auth?.username ?? '',
      firstName: this.#auth?.firstName ?? '',
    };
  }

  start() {
    if (this.running) return;
    this.#stopped = false;
    this.running = true;
    this.#loop = this.#run().finally(() => {
      this.running = false;
      this.connected = false;
    });
  }

  async stop() {
    this.#stopped = true;
    this.#wake?.();
    this.#wake = null;
    this.#abort?.abort();
    const loop = this.#loop;
    this.#loop = null;
    if (loop) await loop.catch(() => {});
    this.running = false;
    this.connected = false;
  }

  async #run() {
    let offset = 0;
    try {
      offset = await this.#store.loadOffset();
    } catch (err) {
      this.#log?.warn?.('telegram-bot: 读不到同步游标，从 0 开始', { error: msgOf(err) });
    }

    let backoff = this.#reconnectBaseMs;
    while (!this.#stopped) {
      const controller = new AbortController();
      this.#abort = controller;
      try {
        const updates = await getUpdates({
          baseUrl: this.#auth.baseUrl,
          token: this.#auth.token,
          offset,
          timeoutSec: this.#pollTimeoutSec,
          fetchImpl: this.#fetchImpl,
          signal: controller.signal,
        });
        if (this.#stopped) return;

        backoff = this.#reconnectBaseMs;
        this.connected = true;
        this.#emit({ connected: true });

        for (const update of Array.isArray(updates) ? updates : []) {
          if (this.#stopped) break;
          const id = Number(update?.update_id);
          if (Number.isFinite(id) && id >= offset) offset = id + 1;
          try {
            const pending = this.#onMessage?.(update);
            if (pending && typeof pending.catch === 'function') {
              pending.catch((err) => this.#log?.warn?.('telegram-bot: 入站消息处理失败', { error: msgOf(err) }));
            }
          } catch (err) {
            this.#log?.warn?.('telegram-bot: 入站消息处理失败', { error: msgOf(err) });
          }
        }
        if (Array.isArray(updates) && updates.length) {
          try {
            await this.#store.saveOffset(offset);
          } catch (err) {
            this.#log?.warn?.('telegram-bot: 同步游标没存下来', { error: msgOf(err) });
          }
        }
      } catch (err) {
        if (this.#stopped) return;
        if (err instanceof TelegramError && (err.status === 401 || err.status === 404)) {
          this.connected = false;
          this.#emit({ connected: false, expired: true, error: `HTTP ${err.status}` });
          return;
        }
        this.connected = false;
        this.#emit({ connected: false, error: msgOf(err) });
        this.#log?.warn?.('telegram-bot: 轮询失败，准备重连', { error: msgOf(err), backoffMs: backoff });
        await this.#sleep(backoff);
        backoff = Math.min(backoff * 2, this.#reconnectMaxMs);
      }
    }
  }

  #sleep(ms) {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.#wake = null;
        resolve();
      }, ms);
      this.#wake = () => {
        clearTimeout(timer);
        this.#wake = null;
        resolve();
      };
    });
  }

  #emit(status) {
    try {
      this.#onStatus?.(status);
    } catch (err) {
      this.#log?.warn?.('telegram-bot: 连接状态回调失败', { error: msgOf(err) });
    }
  }
}
