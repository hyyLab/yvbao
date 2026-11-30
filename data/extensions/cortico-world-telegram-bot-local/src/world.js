/**
 * Telegram 机器人 World。
 *
 * 一个 Telegram Bot 通道：填 Bot Token 绑定、长轮询收消息。
 * 发：文字/图片/文件/语音(Breeze TTS)，支持 inline_keyboard 与定时发送。
 * 收：文字/图片(下载到本地)/文件/内联键盘回调。
 * 入站事件走 telegram-bot.message，连接状态只在面板与 status 里显示。
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DEFAULT_BASE_URL,
  MAX_TEXT_CHARS,
  answerCallbackQuery,
  downloadFile,
  getFile,
  getMe,
  sendDocument,
  sendMessage,
  sendPhoto,
  sendVoice,
  tryReadLocalFile,
} from './api.js';
import {
  BREEZE_VOICE,
  redact,
  resolveKey,
  synthesizeBreeze,
} from './media.js';
import { Scheduler, parseSchedule } from './scheduler.js';
import { TelegramDriver } from './driver.js';
import { TelegramStore } from './store.js';
import { EVENT_MESSAGE, ID, configGroup, text } from './config.js';
import { messageBody, messageTime, renderCallback, renderMessage, sanitizeRaw, senderName, shortId } from './render.js';

const ENV_PROMPT = fileURLToPath(new URL('./ENV_PROMPT.md', import.meta.url));
const msgOf = (err) => (err instanceof Error ? err.message : String(err));
const nowIso = () => new Date().toISOString();
/** 收到的图片保存目录：<dataDir>/telegram-bot/photos（与凭据同目录，持久保存不删除）。 */
const photosDir = (dataDir) => join(dataDir, ID, 'photos');
/** 从 Telegram file_path 推断后缀（如 photos/file_12.jpg → .jpg）；推断不出返回空串。 */
function extensionOf(filePath) {
  const ext = extname(String(filePath ?? '')).toLowerCase();
  return /^\.[a-z0-9]{1,8}$/.test(ext) ? ext : '';
}
/** 本地时间戳标签 yyyyMMdd-HHmmss，用作图片文件名前缀。 */
function timestampTag(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}`;
}
/** 后缀 → MIME，用于 blob 附件（Core 据此生成 [blob log:... image/jpeg ...] 行）。 */
function mimeOfExt(ext) {
  const map = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp' };
  return map[String(ext || '').toLowerCase()] ?? 'image/jpeg';
}
const KEYBOARD_DESC = 'Array of button rows, each button {text, callback_data} or {text, url}. Callback presses arrive as telegram-bot.message events with kind callback.';

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function kindMatcher(pattern) {
  const value = String(pattern ?? '').trim();
  if (!value) return () => true;
  const re = new RegExp(`^${value.split('*').map(escapeRegExp).join('.*')}$`, 'i');
  return (kind) => re.test(String(kind ?? ''));
}

function parseIso(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? false : new Date(ms).toISOString();
}

function toChatId(value) {
  const v = String(value ?? '').trim();
  if (!v) return '';
  if (/^-?\d+$/.test(v)) return v;
  if (/^@?[A-Za-z0-9_]{4,}$/.test(v)) return v.startsWith('@') ? v : `@${v}`;
  return v;
}

function keyboardParam() {
  return {
    type: 'array',
    description: KEYBOARD_DESC,
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          text: { type: 'string', description: 'Button label.' },
          callback_data: { type: 'string', description: 'Callback payload sent back on press (max 64 bytes).' },
          url: { type: 'string', description: 'Opening URL instead of a callback.' },
        },
        required: ['text'],
      },
    },
  };
}

function scheduleParam() {
  return {
    type: 'string',
    description: 'Optional send time: +30s / +5m / +2h, ISO 8601, or Unix timestamp. Omit to send now.',
  };
}

export const TELEGRAM_TOOL_DECLS = [
  {
    name: 'telegram_send',
    tags: ['write'],
    description:
      'Send a Telegram text message. By default it goes to the chat of the most recent inbound message, '
      + 'or to the configured default chat_id, or to an explicit chat_id. Sends immediately unless schedule is given.',
    parameters: {
      type: 'object',
      properties: {
        text: {
          type: 'string', minLength: 1, maxLength: MAX_TEXT_CHARS,
          description: `Message text, up to ${MAX_TEXT_CHARS} characters.`,
        },
        chat_id: { type: 'string', description: 'Optional target chat id. Defaults to the last inbound chat.' },
        parse_mode: { type: 'string', enum: ['MarkdownV2', 'HTML'], description: 'Optional formatting mode.' },
        inline_keyboard: keyboardParam(),
        schedule: scheduleParam(),
      },
      required: ['text'],
      additionalProperties: false,
    },
  },
  {
    name: 'telegram_photo',
    tags: ['write'],
    description:
      'Send a Telegram photo. photo may be a local absolute file path, an http(s) URL, or a Telegram file_id.',
    parameters: {
      type: 'object',
      properties: {
        photo: { type: 'string', minLength: 1, description: 'Local absolute path, http(s) URL, or file_id.' },
        caption: { type: 'string', maxLength: 1024, description: 'Optional caption.' },
        chat_id: { type: 'string', description: 'Optional target chat id.' },
        inline_keyboard: keyboardParam(),
        schedule: scheduleParam(),
      },
      required: ['photo'],
      additionalProperties: false,
    },
  },
  {
    name: 'telegram_file',
    tags: ['write'],
    description: 'Send a Telegram document from a local absolute file path (under 48 MB).',
    parameters: {
      type: 'object',
      properties: {
        file: { type: 'string', minLength: 1, description: 'Local absolute path of the file.' },
        caption: { type: 'string', maxLength: 1024, description: 'Optional caption.' },
        chat_id: { type: 'string', description: 'Optional target chat id.' },
        inline_keyboard: keyboardParam(),
        schedule: scheduleParam(),
      },
      required: ['file'],
      additionalProperties: false,
    },
  },
  {
    name: 'telegram_voice',
    tags: ['write'],
    description:
      'Say something with a voice message: text is synthesized with Breeze TTS (voice voc_u3nxkd5578wc) '
      + 'and sent as a Telegram voice note. Alternatively pass a local audio file / file_id to send as-is.',
    parameters: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'Text to synthesize and speak. Either text or voice is required.' },
        voice: { type: 'string', description: 'Local audio file path or file_id to send directly instead of TTS.' },
        speed: { type: 'number', minimum: 0.5, maximum: 2, description: 'TTS speed, default 1.' },
        caption: { type: 'string', maxLength: 1024, description: 'Optional caption.' },
        chat_id: { type: 'string', description: 'Optional target chat id.' },
        inline_keyboard: keyboardParam(),
        schedule: scheduleParam(),
      },
      additionalProperties: false,
    },
  },
  {
    name: 'telegram_answer_callback',
    tags: ['write'],
    description: 'Answer an inline-keyboard callback (stop the loading spinner / show a short toast).',
    parameters: {
      type: 'object',
      properties: {
        callback_query_id: { type: 'string', minLength: 1, description: 'From the callback event meta.callbackQueryId.' },
        text: { type: 'string', description: 'Short toast text (max 200).' },
        show_alert: { type: 'boolean', description: 'Show as an alert dialog instead of a toast.' },
      },
      required: ['callback_query_id'],
      additionalProperties: false,
    },
  },
  {
    name: 'telegram_status',
    tags: ['read'],
    description: 'Show the Telegram Bot connection, bound bot account, last inbound message, scheduled jobs and last error.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'telegram_events',
    tags: ['read'],
    description: 'Read archived Telegram events by kind and time. kind supports * (message/*, callback/*).',
    parameters: {
      type: 'object',
      properties: {
        kind: { type: 'string', description: 'Event kind or glob: message/private, callback/*.' },
        since: { type: 'string', description: 'ISO 8601 lower bound, inclusive.' },
        until: { type: 'string', description: 'ISO 8601 upper bound, inclusive.' },
        limit: { type: 'integer', description: 'Maximum events to return (1-100, default 30).' },
        raw: { type: 'boolean', description: 'Include meta.raw. Default true.' },
      },
    },
  },
  {
    name: 'telegram_schedule_list',
    tags: ['read'],
    description: 'List pending scheduled messages.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'telegram_schedule_cancel',
    tags: ['write'],
    description: 'Cancel a scheduled message by job id.',
    parameters: {
      type: 'object',
      properties: { id: { type: 'string', minLength: 1, description: 'Job id from telegram_schedule_list.' } },
      required: ['id'],
      additionalProperties: false,
    },
  },
];

export class TelegramWorld {
  #cfg;
  #dataDir;
  #timezone;
  #fetchOverride;
  #fetchImpl;
  #baseUrl;
  #store;
  #host = null;
  #driver = null;
  #auth = null;
  #started = false;
  #startedAt = '';
  #expired = false;
  #lastError = '';
  #lastChatId = '';
  #lastMessageAt = '';
  #binding = null;
  #scheduler;
  #envDirs = [];
  #breezeKey = '';

  constructor(opts = {}) {
    this.id = ID;
    this.#cfg = opts.cfg ?? {};
    this.#dataDir = opts.dataDir ?? process.cwd();
    this.#timezone = opts.timezone ?? '';
    this.#fetchOverride = opts.fetchImpl ?? null;
    this.#fetchImpl = this.#fetchOverride ?? globalThis.fetch;
    this.#baseUrl = String(opts.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, '');
    this.#store = new TelegramStore(join(this.#dataDir, ID));
    this.#scheduler = new Scheduler(null);
  }

  envPromptVars() {
    return {};
  }

  tools() {
    return TELEGRAM_TOOL_DECLS.map((decl) => ({
      ...decl,
      handler: (args) => this.#runTool(decl.name, args ?? {}),
    }));
  }

  async #runTool(name, args) {
    try {
      switch (name) {
        case 'telegram_send': return await this.#toolSend(args);
        case 'telegram_photo': return await this.#toolPhoto(args);
        case 'telegram_file': return await this.#toolFile(args);
        case 'telegram_voice': return await this.#toolVoice(args);
        case 'telegram_answer_callback': return await this.#toolAnswerCallback(args);
        case 'telegram_status': return this.#toolStatus();
        case 'telegram_events': return this.#toolEvents(args);
        case 'telegram_schedule_list': return this.#toolScheduleList();
        case 'telegram_schedule_cancel': return this.#toolScheduleCancel(args);
        default: return { text: `[telegram-bot] unknown tool: ${name}`, failed: true };
      }
    } catch (err) {
      const detail = redact(msgOf(err), [this.#breezeKey]);
      this.#host?.log?.error?.('telegram-bot: 工具调用失败', { tool: name, error: detail });
      return { text: `[telegram-bot] ${detail}`, failed: true };
    }
  }

  #resolveChatId(explicit) {
    const chat = toChatId(explicit) || toChatId(this.#cfg?.chatId) || this.#lastChatId;
    if (!chat) {
      throw new Error('No target chat yet; wait for an inbound message, set worlds.telegram-bot.chatId, or pass chat_id.');
    }
    return chat;
  }

  #requireDriver() {
    const driver = this.#driver;
    if (!driver || !this.#auth?.token) {
      throw new Error('Telegram is not connected. Enable the World and bind a Bot Token first.');
    }
    return driver;
  }

  async #sendVia(driver, method, payload) {
    return method({
      baseUrl: this.#auth.baseUrl || this.#baseUrl,
      token: this.#auth.token,
      ...payload,
      fetchImpl: this.#fetchImpl,
    });
  }

  /** 有 schedule 就排到点发，否则立即发。所有发送工具都走这里。 */
  #deliver(args, label, sendFn) {
    const schedule = String(args?.schedule ?? '').trim();
    if (!schedule) return sendFn();
    const at = parseSchedule(schedule);
    if (at === null) throw new Error(`Invalid schedule: ${schedule}`);
    const id = this.#scheduler.schedule(at, sendFn);
    const receipt = {
      ok: true, scheduled: true, kind: label, job_id: id,
      chat_id: String(this.#resolveChatId(args?.chat_id)),
      scheduled_at: new Date(at).toISOString(),
      message_id: null,
      note: '未到执行时间；message_id 在任务执行后由 telegram_schedule_list 的 outcome 给出。',
    };
    return { text: JSON.stringify(receipt) };
  }

  /**
   * 客观发送回执：只陈述 Telegram API 返回的可验证字段，
   * 不推断「对方已读/已看到」。
   */
  #sendReceipt(result, chatId, extra = {}) {
    const r = result && typeof result === 'object' ? result : {};
    return {
      ok: true,
      chat_id: String(r?.chat?.id ?? chatId),
      message_id: r?.message_id ?? null,
      ...extra,
    };
  }

  async #toolSend(args) {
    const body = String(args?.text ?? '').trim();
    if (!body) throw new Error('text is required.');
    if (body.length > MAX_TEXT_CHARS) throw new Error(`text is longer than ${MAX_TEXT_CHARS} characters.`);
    this.#requireDriver();
    const chatId = this.#resolveChatId(args?.chat_id);
    const parseMode = args?.parse_mode === 'MarkdownV2' || args?.parse_mode === 'HTML' ? args.parse_mode : undefined;
    const inlineKeyboard = args?.inline_keyboard;
    return this.#deliver(args, 'text', async () => {
      const sent = await this.#sendVia(this.#driver, sendMessage, { chatId, text: body, ...(parseMode ? { parseMode } : {}), ...(inlineKeyboard ? { inlineKeyboard } : {}) });
      this.#host?.log?.info?.('telegram-bot: 已发送文字', { chat: shortId(chatId), chars: body.length });
      return { text: JSON.stringify(this.#sendReceipt(sent, chatId, { kind: 'text', chars: body.length })) };
    });
  }

  async #toolPhoto(args) {
    const photo = String(args?.photo ?? '').trim();
    if (!photo) throw new Error('photo is required.');
    // 本地路径读不到就明确报错，不要静默当 URL 发给 Telegram（会 400 Wrong port number）。
    // http(s)/file_id 交给 sendPhoto 的 URL 分支处理。
    if (/^[a-zA-Z]:[\\/]/.test(photo.replace(/^["'`]+|["'`]+$/g, '').trim())) {
      const probe = await tryReadLocalFile(photo);
      if (!probe) throw new Error(`photo not found: ${photo}`);
    }
    this.#requireDriver();
    const chatId = this.#resolveChatId(args?.chat_id);
    const caption = typeof args?.caption === 'string' ? args.caption : undefined;
    const inlineKeyboard = args?.inline_keyboard;
    return this.#deliver(args, 'photo', async () => {
      const sent = await this.#sendVia(this.#driver, sendPhoto, { chatId, photo, ...(caption ? { caption } : {}), ...(inlineKeyboard ? { inlineKeyboard } : {}) });
      this.#host?.log?.info?.('telegram-bot: 已发送图片', { chat: shortId(chatId) });
      return { text: JSON.stringify(this.#sendReceipt(sent, chatId, { kind: 'photo' })) };
    });
  }

  async #toolFile(args) {
    const file = String(args?.file ?? '').trim();
    if (!file) throw new Error('file is required.');
    const probe = await tryReadLocalFile(file);
    if (!probe) throw new Error(`file not found: ${file}`);
    this.#requireDriver();
    const chatId = this.#resolveChatId(args?.chat_id);
    const caption = typeof args?.caption === 'string' ? args.caption : undefined;
    const inlineKeyboard = args?.inline_keyboard;
    return this.#deliver(args, 'file', async () => {
      const sent = await this.#sendVia(this.#driver, sendDocument, { chatId, file, ...(caption ? { caption } : {}), ...(inlineKeyboard ? { inlineKeyboard } : {}) });
      this.#host?.log?.info?.('telegram-bot: 已发送文件', { chat: shortId(chatId), name: probe.name });
      return { text: JSON.stringify(this.#sendReceipt(sent, chatId, { kind: 'document', name: probe.name })) };
    });
  }

  async #toolVoice(args) {
    this.#requireDriver();
    const chatId = this.#resolveChatId(args?.chat_id);
    const caption = typeof args?.caption === 'string' ? args.caption : undefined;
    const inlineKeyboard = args?.inline_keyboard;
    const text = String(args?.text ?? '').trim();
    const voice = String(args?.voice ?? '').trim();
    if (!text && !voice) throw new Error('Either text or voice is required.');

    // TTS Synthesis 立即做（避免定时任务里密钥/网络出错没人知道）；发送本身可定时。
    let finalVoice = voice;
    let durationMs = 0;
    if (!finalVoice) {
      if (!this.#breezeKey) throw new Error('BREEZE_API_KEY 未找到；在部署根目录 .env 里配置。');
      const synth = await synthesizeBreeze({
        text,
        key: this.#breezeKey,
        voiceId: BREEZE_VOICE,
        speed: args?.speed,
        fetchImpl: this.#fetchImpl,
      });
      finalVoice = synth.bytes;
      durationMs = synth.durationMs;
    } else {
      const probe = await tryReadLocalFile(finalVoice);
      if (!probe) {
        const f = await getFile({ baseUrl: this.#baseUrl, token: this.#auth.token, fileId: finalVoice, fetchImpl: this.#fetchImpl });
        if (!f.filePath) throw new Error(`voice file_id not found: ${finalVoice}`);
        finalVoice = await downloadFile({ baseUrl: this.#baseUrl, token: this.#auth.token, filePath: f.filePath, fetchImpl: this.#fetchImpl });
      } else {
        finalVoice = probe.bytes;
      }
    }

    return this.#deliver(args, 'voice', async () => {
      const sent = await this.#sendVia(this.#driver, sendVoice, {
        chatId,
        voice: finalVoice,
        ...(caption ? { caption } : {}),
        ...(inlineKeyboard ? { inlineKeyboard } : {}),
      });
      this.#host?.log?.info?.('telegram-bot: 已发送语音', { chat: shortId(chatId), durationMs });
      return { text: JSON.stringify(this.#sendReceipt(sent, chatId, { kind: 'voice', durationMs })) };
    });
  }

  async #toolAnswerCallback(args) {
    this.#requireDriver();
    const id = String(args?.callback_query_id ?? '').trim();
    if (!id) throw new Error('callback_query_id is required.');
    await this.#sendVia(this.#driver, answerCallbackQuery, {
      callbackQueryId: id,
      ...(args?.text ? { text: args.text } : {}),
      ...(args?.show_alert === true ? { showAlert: true } : {}),
    });
    return { text: 'Callback answered.' };
  }

  #toolStatus() {
    const state = this.#publicState();
    return JSON.stringify({
      bound: state.bound,
      connected: state.connected,
      status: state.status,
      botId: state.botId,
      username: state.username,
      firstName: state.firstName,
      baseUrl: state.baseUrl,
      lastChatId: state.lastChatId ? shortId(state.lastChatId) : '',
      lastMessageAt: state.lastMessageAt,
      scheduledJobs: this.#scheduler.size,
      ttsReady: Boolean(this.#breezeKey),
      photosDir: photosDir(this.#dataDir),
      lastError: state.lastError,
      startedAt: state.startedAt,
    }, null, 2);
  }

  #toolEvents(args) {
    const host = this.#host;
    if (!host?.store) throw new Error('World is not running.');
    const kind = typeof args?.kind === 'string' ? args.kind.trim() : '';
    const since = parseIso(args?.since);
    const until = parseIso(args?.until);
    if (since === false) throw new Error(`since "${args.since}" is not an ISO 8601 time.`);
    if (until === false) throw new Error(`until "${args.until}" is not an ISO 8601 time.`);
    const limit = Math.max(1, Math.min(100, Number(args?.limit) || 30));
    const match = kindMatcher(kind);
    const query = { source: ID, limit: 2000 };
    if (since) query.fromTs = since;
    if (until) query.toTs = until;
    const events = host.store.range(query)
      .filter((event) => event.type === EVENT_MESSAGE)
      .filter((event) => match(event.meta?.kind))
      .slice(-limit)
      .map((event) => ({
        ts: event.ts,
        type: event.type,
        kind: event.meta?.kind ?? '',
        text: event.text,
        ...(args?.raw === false ? {} : { raw: event.meta?.raw }),
      }));
    return JSON.stringify({ count: events.length, events }, null, 2);
  }

  #toolScheduleList() {
    return JSON.stringify({ jobs: this.#scheduler.list() }, null, 2);
  }

  #toolScheduleCancel(args) {
    const id = String(args?.id ?? '').trim();
    if (!id) throw new Error('id is required.');
    return { text: this.#scheduler.cancel(id) ? `Cancelled ${id}.` : `Job ${id} not found.` };
  }

  #publicState() {
    const auth = this.#auth;
    const binding = this.#binding;
    const bound = Boolean(auth?.token);
    const connected = this.#driver?.connected === true;
    const status = binding?.active
      ? 'binding'
      : bound
        ? (connected ? 'connected' : 'connecting')
        : (binding?.error || this.#lastError ? 'error' : 'unbound');
    return {
      bound,
      connected,
      running: this.#driver?.running === true,
      started: this.#started,
      status,
      baseUrl: auth?.baseUrl || this.#baseUrl,
      botId: auth?.botId ?? '',
      username: auth?.username ?? '',
      firstName: auth?.firstName ?? '',
      lastChatId: this.#lastChatId,
      lastMessageAt: this.#lastMessageAt,
      lastError: this.#lastError,
      startedAt: this.#startedAt,
      bindingError: binding?.error ?? '',
      bindingStatus: binding?.status ?? '',
    };
  }

  #invokePanel(panel, method, args) {
    if (panel !== 'binding') throw new Error(`unknown panel: ${panel}`);
    if (method === 'state') return this.#publicState();
    if (method === 'bind') return this.#bind(args?.[0]);
    if (method === 'unbind') return this.#unbind();
    if (method === 'reconnect') return this.#reconnect();
    throw new Error(`unknown method: ${panel}.${method}`);
  }

  async #bind(tokenValue) {
    let token = String(tokenValue ?? '').trim();
    if (token.startsWith('bot')) token = token.slice(3);
    if (!token) throw new Error('请输入 Bot Token。');
    if (!/^\d+:[A-Za-z0-9_-]+$/.test(token)) {
      throw new Error('Token 格式不对：应形如 123456:ABC-DEF，不要带 bot 前缀、空格或引号。');
    }
    let me;
    try {
      me = await getMe({ baseUrl: this.#baseUrl, token, fetchImpl: this.#fetchImpl, timeoutMs: 20000 });
    } catch (err) {
      const detail = msgOf(err);
      const hint = /HTTP 404/.test(detail)
        ? '（404 通常是 Token 填错：确认是 @BotFather 给的纯 Token，形如 123456:ABC-DEF，不带 bot 前缀）'
        : '';
      throw new Error(`验证失败：${detail}${hint}`);
    }
    if (!me?.isBot) throw new Error('这个 Token 不是 Bot Token。');
    const auth = {
      token, botId: me.id, username: me.username, firstName: me.firstName,
      savedAt: nowIso(), baseUrl: this.#baseUrl,
    };
    await this.#store.saveAuth(auth);
    await this.#store.saveOffset(0);
    this.#auth = auth;
    this.#lastError = '';
    this.#expired = false;
    this.#binding = null;
    this.#startDriver();
    this.#host?.log?.info?.('telegram-bot: Bot 绑定成功', { botId: auth.botId, username: auth.username });
    return this.#publicState();
  }

  async #unbind() {
    await this.#store.clearSession();
    const driver = this.#driver;
    this.#driver = null;
    if (driver) await driver.stop();
    this.#auth = null;
    this.#lastChatId = '';
    this.#lastMessageAt = '';
    this.#lastError = '';
    this.#expired = false;
    return this.#publicState();
  }

  async #reconnect() {
    if (!this.#auth?.token) throw new Error('未绑定 Bot；先填写 Token。');
    const driver = this.#driver;
    this.#driver = null;
    this.#lastError = '';
    if (driver) await driver.stop();
    this.#startDriver();
    return this.#publicState();
  }

  webUi(language = 'zh') {
    const t = text(language);
    const state = this.#publicState();
    const who = state.username ? `@${state.username}` : (state.firstName || '');
    return {
      label: t.label,
      lamps: [{
        label: t.lamp,
        state: state.connected ? 'online' : (state.bound ? 'loading' : 'offline'),
        hint: state.connected
          ? t.hintReady(who)
          : (state.bound ? t.connecting : (state.error || t.hintUnbound)),
      }],
      badges: [
        { label: t.badgeAccount, value: state.bound ? (who || '—') : '—', tone: state.bound ? 'on' : 'off' },
        { label: t.badgeLast, value: state.lastMessageAt ? state.lastMessageAt.slice(11, 19) : '—', tone: state.lastMessageAt ? 'on' : 'off' },
        { label: t.badgeState, value: t[state.status] ?? state.status, tone: state.connected ? 'on' : 'off' },
      ],
      panels: [{ id: 'binding', title: t.panelTitle, description: t.panelDesc, getMethods: ['state'] }],
      invoke: (panel, method, args) => this.#invokePanel(panel, method, args ?? []),
      config: [configGroup(language)],
      promptDocs: [{ key: `worlds.${ID}.env`, title: t.promptTitle, path: ENV_PROMPT, role: 'envPrompt' }],
    };
  }

  async start(host) {
    if (this.#started) return;
    this.#host = host;
    this.#startedAt = nowIso();
    if (!this.#fetchOverride) this.#fetchImpl = globalThis.fetch;

    this.#envDirs = [
      this.#dataDir,
      join(this.#dataDir, '..'),
      process.cwd(),
    ];
    this.#breezeKey = resolveKey(this.#envDirs, 'BREEZE_API_KEY');

    this.#auth = await this.#store.loadAuth();
    this.#started = true;
    if (this.#auth?.token) {
      this.#startDriver();
    } else {
      host?.log?.info?.('telegram-bot: 尚未绑定 Bot，等待填写 Token');
    }
  }

  #startDriver() {
    const previous = this.#driver;
    this.#driver = null;
    if (previous) {
      previous.stop().catch((err) => {
        this.#host?.log?.warn?.('telegram-bot: 旧连接关闭失败', { error: msgOf(err) });
      });
    }
    this.#expired = false;
    const driver = new TelegramDriver({
      auth: this.#auth,
      store: this.#store,
      log: this.#host?.log,
      fetchImpl: this.#fetchImpl,
      onMessage: (update) => this.#handleInbound(driver, update),
      onStatus: (status) => this.#handleDriverStatus(driver, status),
    });
    this.#driver = driver;
    driver.start();
  }

  #handleDriverStatus(driver, status) {
    if (driver !== this.#driver) return;
    if (status.connected) { this.#lastError = ''; return; }
    if (status.expired) { this.#handleExpired(driver); return; }
    this.#lastError = status.error || 'disconnected';
  }

  #handleExpired(driver) {
    if (driver !== this.#driver || this.#expired) return;
    this.#expired = true;
    this.#lastError = 'Bot Token 已失效（401/404），请重新填写 Token。';
    this.#driver = null;
    this.#auth = null;
    driver.stop().catch(() => {});
    this.#store.clearSession().catch((err) => {
      this.#host?.log?.warn?.('telegram-bot: 清理过期会话失败', { error: msgOf(err) });
    });
  }

  /**
   * 收到的 Telegram 图片下载到本地固定目录，文件名带时间戳，永久保存不删除。
   * Telegram 的 file_path 可能不带可读后缀/时间，所以文件名自己生成：
   *   photo-<yyyyMMdd-HHmmss>-<随机4位><后缀>
   * 后缀从 file_path 推断，推断不出默认 .jpg。
   * 返回 { path, bytes, mime, name }；失败返回 null，不打断入站。
   * bytes 会作为 blob 附到事件上，让图片直接进模型视觉上下文。
   */
  async #saveIncomingPhoto(m) {
    const photos = Array.isArray(m?.photo) ? m.photo : [];
    if (!photos.length) return null;
    // Telegram photo 是数组（不同尺寸），最后一个是最大原图
    const photo = photos[photos.length - 1];
    const fileId = String(photo?.file_id ?? '').trim();
    if (!fileId) return null;
    try {
      const info = await getFile({ baseUrl: this.#baseUrl, token: this.#auth.token, fileId, fetchImpl: this.#fetchImpl });
      if (!info.filePath) return null;
      const bytes = await downloadFile({ baseUrl: this.#baseUrl, token: this.#auth.token, filePath: info.filePath, fetchImpl: this.#fetchImpl });
      const ext = extensionOf(info.filePath) || '.jpg';
      const name = `photo-${timestampTag()}-${Math.random().toString(36).slice(2, 6)}${ext}`;
      const dir = photosDir(this.#dataDir);
      await mkdir(dir, { recursive: true });
      const file = join(dir, name);
      await writeFile(file, bytes);
      this.#host?.log?.info?.('telegram-bot: 图片已保存', { file, bytes: bytes.length });
      return { path: file, bytes, mime: mimeOfExt(ext), name };
    } catch (err) {
      this.#host?.log?.warn?.('telegram-bot: 图片下载/保存失败', { error: redact(msgOf(err), [this.#auth?.token]) });
      return null;
    }
  }

  async #handleInbound(driver, update) {
    if (driver !== this.#driver) return;
    const host = this.#host;
    if (!host?.pushEvent) return;

    // 内联键盘回调
    const cb = update?.callback_query;
    if (cb && typeof cb === 'object') {
      const chatId = String(cb?.message?.chat?.id ?? '').trim();
      const from = senderName(cb);
      const ts = new Date().toISOString();
      await host.pushEvent({
        type: EVENT_MESSAGE,
        ts,
        source: ID,
        text: renderCallback(cb),
        senderKey: `${chatId || 'cb'}:${from}`,
        meta: {
          kind: 'callback/press',
          raw: sanitizeRaw(update),
          conv: { kind: 'private', id: chatId },
          chatId,
          callbackQueryId: String(cb?.id ?? ''),
          callbackData: String(cb?.data ?? ''),
        },
      }, { deliver: true, trigger: 'interrupt' });
      return;
    }

    const m = update?.message;
    if (!m || typeof m !== 'object') return;
    const chatId = String(m?.chat?.id ?? '').trim();
    if (!chatId) return;
    if (this.#auth?.botId && String(m?.from?.id ?? '') === String(this.#auth.botId)) return;

    const savedPhoto = m?.photo ? await this.#saveIncomingPhoto(m) : null;
    const photoPath = savedPhoto?.path ?? '';
    this.#lastChatId = chatId;
    this.#lastMessageAt = new Date(messageTime(update)).toISOString();
    // blobs 交给 Core：自动 intern 成 log: 句柄、生成 [blob log:...] 回执行、并把图片作为多模态 part 送进模型。
    // 不手写 [blob log:...] 字符串——句柄由 Core 按字节哈希分配。
    const blobs = savedPhoto
      ? [{ bytes: savedPhoto.bytes, mime: savedPhoto.mime, name: savedPhoto.name, fallbackText: `Telegram 图片 ${savedPhoto.name}` }]
      : undefined;
    await host.pushEvent({
      type: EVENT_MESSAGE,
      ts: this.#lastMessageAt,
      source: ID,
      text: renderMessage(update, this.#timezone, photoPath),
      senderKey: `${chatId}:${senderName(update)}`,
      ...(blobs ? { blobs } : {}),
      meta: {
        kind: 'message/private',
        raw: sanitizeRaw(update),
        conv: { kind: chatId.startsWith('-') ? 'group' : 'private', id: chatId },
        chatId,
        body: messageBody(update, photoPath),
        ...(photoPath ? { photoPath } : {}),
      },
    }, { deliver: true, trigger: 'interrupt' });
  }

  async stop() {
    this.#started = false;
    this.#scheduler.clear();
    const driver = this.#driver;
    this.#driver = null;
    if (driver) await driver.stop();
    this.#host = null;
  }
}

export default TelegramWorld;
