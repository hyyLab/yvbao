/**
 * Telegram Bot API 客户端。
 *
 * 实现：验证 token、长轮询收消息、发文字/图片/文件/语音/贴纸、下载语音、
 * 回答内联键盘回调。
 * 所有请求都带 bot token，token 只在 URL 路径里出现，绝不写进日志或事件。
 * 网络走 Node 原生 fetch，跟随 Coopanion 启动时的 --use-env-proxy（本地代理）。
 */
import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';

export const DEFAULT_BASE_URL = 'https://api.telegram.org';
export const MAX_TEXT_CHARS = 4096;
export const MAX_CAPTION_CHARS = 1024;
/** Bot API 上传上限 50MB，留一点余量。 */
export const MAX_UPLOAD_BYTES = 48 * 1024 * 1024;

const API_TIMEOUT_MS = 20000;
const LONG_POLL_TIMEOUT_MS = 30000;

export class TelegramError extends Error {
  constructor(message, { status, errorCode, description } = {}) {
    super(message);
    this.name = 'TelegramError';
    if (status !== undefined) this.status = status;
    if (errorCode !== undefined) this.errorCode = errorCode;
    if (description !== undefined) this.description = description;
  }
}

export function isAbort(err) {
  return err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError');
}

function signalFor(timeoutMs, external) {
  const timeout = Number(timeoutMs) > 0 ? AbortSignal.timeout(Number(timeoutMs)) : null;
  if (timeout && external) return AbortSignal.any([timeout, external]);
  return timeout ?? external ?? undefined;
}

async function request({
  baseUrl,
  token,
  method,
  params,
  json,
  form,
  fetchImpl = globalThis.fetch,
  timeoutMs = API_TIMEOUT_MS,
  signal,
}) {
  const root = String(baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, '');
  const url = new URL(`${root}/bot${token}/${method}`);
  for (const [key, value] of Object.entries(params ?? {})) {
    if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
  }
  const init = {
    method: form || json ? 'POST' : 'GET',
    signal: signalFor(timeoutMs, signal),
  };
  if (form) {
    init.body = form;
  } else if (json !== undefined) {
    init.headers = { 'Content-Type': 'application/json' };
    init.body = JSON.stringify(json);
  }

  let response;
  try {
    response = await fetchImpl(url, init);
  } catch (err) {
    if (isAbort(err)) throw err;
    const cause = err?.cause;
    const detail = cause ? ` (${cause.code || cause.message || String(cause)})` : '';
    throw new TelegramError(
      `${method} request failed: ${err instanceof Error ? err.message : String(err)}${detail}`,
    );
  }

  let data;
  try {
    data = await response.json();
  } catch {
    throw new TelegramError(`${method} returned non-JSON (HTTP ${response.status})`, {
      status: response.status,
    });
  }
  if (!response.ok || data?.ok === false) {
    const description = String(data?.description ?? '').slice(0, 400);
    throw new TelegramError(
      `${method} failed: HTTP ${response.status} ${data?.error_code ?? ''} ${description}`.trim(),
      { status: response.status, errorCode: data?.error_code, description },
    );
  }
  return data?.result;
}

export async function getMe({ baseUrl, token, fetchImpl, timeoutMs, signal } = {}) {
  const result = await request({
    baseUrl, token, method: 'getMe', fetchImpl, timeoutMs, signal,
  });
  return {
    id: result?.id,
    isBot: result?.is_bot === true,
    username: String(result?.username ?? '').trim(),
    firstName: String(result?.first_name ?? '').trim(),
  };
}

export async function getUpdates({
  baseUrl,
  token,
  offset = 0,
  timeoutSec = 30,
  fetchImpl,
  timeoutMs = LONG_POLL_TIMEOUT_MS + 5000,
  signal,
} = {}) {
  try {
    return await request({
      baseUrl,
      token,
      method: 'getUpdates',
      // message: 普通消息；callback_query: 内联键盘回调
      params: { offset, timeout: timeoutSec, allowed_updates: '["message","callback_query"]' },
      fetchImpl,
      timeoutMs,
      signal,
    });
  } catch (err) {
    // 长轮询超时是正常路径。
    if (isAbort(err)) return [];
    throw err;
  }
}

export async function sendMessage({
  baseUrl, token, chatId, text, parseMode, inlineKeyboard, fetchImpl, timeoutMs,
} = {}) {
  const json = {
    chat_id: chatId,
    text: String(text ?? ''),
    ...(parseMode ? { parse_mode: parseMode } : {}),
  };
  const kb = normalizeKeyboard(inlineKeyboard);
  if (kb) json.reply_markup = { inline_keyboard: kb };
  return request({
    baseUrl, token, method: 'sendMessage', json, fetchImpl, timeoutMs,
  });
}

export async function sendPhoto({
  baseUrl, token, chatId, photo, caption, inlineKeyboard, fetchImpl, timeoutMs,
} = {}) {
  const value = String(photo ?? '').trim().replace(/^["'`]+|["'`]+$/g, '').trim();
  if (!value) throw new TelegramError('photo is required.');
  let body;
  const file = await tryReadLocalFile(value);
  if (file) {
    const form = new FormData();
    form.append('chat_id', String(chatId));
    form.append('photo', new Blob([file.bytes], { type: file.type || 'application/octet-stream' }), file.name);
    if (caption) form.append('caption', String(caption).slice(0, MAX_CAPTION_CHARS));
    const kb = normalizeKeyboard(inlineKeyboard);
    if (kb) form.append('reply_markup', JSON.stringify({ inline_keyboard: kb }));
    body = { form };
  } else {
    const json = {
      chat_id: chatId,
      photo: value,
      ...(caption ? { caption: String(caption).slice(0, MAX_CAPTION_CHARS) } : {}),
    };
    const kb = normalizeKeyboard(inlineKeyboard);
    if (kb) json.reply_markup = { inline_keyboard: kb };
    body = { json };
  }
  return request({
    baseUrl, token, method: 'sendPhoto', ...body, fetchImpl, timeoutMs,
  });
}

export async function sendDocument({
  baseUrl, token, chatId, file: filePath, caption, inlineKeyboard, fetchImpl, timeoutMs,
} = {}) {
  const value = String(filePath ?? '').trim();
  if (!value) throw new TelegramError('file is required.');
  const file = await tryReadLocalFile(value);
  if (!file) {
    throw new TelegramError(`file not found or too large: ${value}`);
  }
  const form = new FormData();
  form.append('chat_id', String(chatId));
  form.append('document', new Blob([file.bytes], { type: file.type || 'application/octet-stream' }), file.name);
  if (caption) form.append('caption', String(caption).slice(0, MAX_CAPTION_CHARS));
  const kb = normalizeKeyboard(inlineKeyboard);
  if (kb) form.append('reply_markup', JSON.stringify({ inline_keyboard: kb }));
  return request({
    baseUrl, token, method: 'sendDocument', form, fetchImpl, timeoutMs,
  });
}

/** 发语音消息（voice note）。voice 为本地 wav/ogg/mp3 路径或 file_id。 */
export async function sendVoice({
  baseUrl, token, chatId, voice, caption, inlineKeyboard, fetchImpl, timeoutMs,
} = {}) {
  // voice 可以是 Buffer/Uint8Array（TTS 直接产出）或本地路径 / file_id 字符串
  const isBytes = voice instanceof Uint8Array || Buffer.isBuffer(voice);
  const value = isBytes ? '' : String(voice ?? '').trim();
  if (!isBytes && !value) throw new TelegramError('voice is required.');
  let form = null;
  let json = null;
  if (isBytes) {
    form = new FormData();
    form.append('chat_id', String(chatId));
    form.append('voice', new Blob([voice], { type: 'audio/wav' }), 'voice.wav');
  } else {
    const file = await tryReadLocalFile(value);
    if (file) {
      form = new FormData();
      form.append('chat_id', String(chatId));
      form.append('voice', new Blob([file.bytes], { type: file.type || 'audio/wav' }), file.name);
    } else {
      json = { chat_id: chatId, voice: value };
    }
  }
  if (form) {
    if (caption) form.append('caption', String(caption).slice(0, MAX_CAPTION_CHARS));
    const kb = normalizeKeyboard(inlineKeyboard);
    if (kb) form.append('reply_markup', JSON.stringify({ inline_keyboard: kb }));
  } else {
    if (caption) json.caption = String(caption).slice(0, MAX_CAPTION_CHARS);
    const kb = normalizeKeyboard(inlineKeyboard);
    if (kb) json.reply_markup = { inline_keyboard: kb };
  }
  return request({
    baseUrl, token, method: 'sendVoice', ...(form ? { form } : { json }), fetchImpl, timeoutMs,
  });
}

/** 取文件下载路径，再用 downloadFile 拿字节。 */
export async function getFile({ baseUrl, token, fileId, fetchImpl, timeoutMs } = {}) {
  const result = await request({
    baseUrl, token, method: 'getFile', params: { file_id: String(fileId ?? '') },
    fetchImpl, timeoutMs,
  });
  return {
    fileId: String(result?.file_id ?? ''),
    filePath: String(result?.file_path ?? ''),
    fileSize: Number(result?.file_size ?? 0),
  };
}

/** 从 Telegram 文件服务器下载文件字节（用文件 API 地址，不带 bot token 路径）。 */
export async function downloadFile({ baseUrl, token, filePath, fetchImpl, timeoutMs } = {}) {
  const root = String(baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, '');
  const url = `${root}/file/bot${token}/${String(filePath ?? '').replace(/^\/+/, '')}`;
  const response = await (fetchImpl ?? globalThis.fetch)(url, {
    signal: signalFor(timeoutMs ?? API_TIMEOUT_MS, undefined),
  });
  if (!response.ok) {
    throw new TelegramError(`downloadFile failed: HTTP ${response.status}`);
  }
  return Buffer.from(await response.arrayBuffer());
}

/** 回答内联键盘回调，消掉客户端的转圈。 */
export async function answerCallbackQuery({
  baseUrl, token, callbackQueryId, text, showAlert, fetchImpl, timeoutMs,
} = {}) {
  return request({
    baseUrl, token, method: 'answerCallbackQuery',
    json: {
      callback_query_id: String(callbackQueryId ?? ''),
      ...(text ? { text: String(text).slice(0, 200) } : {}),
      ...(showAlert ? { show_alert: true } : {}),
    },
    fetchImpl, timeoutMs,
  });
}

/** 把模型给的 [[{text,callback_data},...]] 规范成 Telegram 的 inline_keyboard。 */
function normalizeKeyboard(raw) {
  if (!Array.isArray(raw) || !raw.length) return null;
  const rows = [];
  for (const row of raw) {
    if (!Array.isArray(row)) continue;
    const buttons = [];
    for (const btn of row) {
      if (!btn || typeof btn !== 'object') continue;
      const label = String(btn.text ?? '').trim();
      const data = String(btn.callback_data ?? '').trim();
      const url = String(btn.url ?? '').trim();
      if (!label) continue;
      if (data) buttons.push({ text: label.slice(0, 64), callback_data: data.slice(0, 64) });
      else if (url) buttons.push({ text: label.slice(0, 64), url });
    }
    if (buttons.length) rows.push(buttons);
  }
  return rows.length ? rows.slice(0, 100) : null;
}

export async function tryReadLocalFile(value) {
  // 调用方有时把路径连同引号一起传进来（如从消息里复制的 "F:\x.jpg"），
  // 去掉首尾包裹的引号再判断，否则正则不匹配会静默走 URL 分支，
  // Telegram 收到 '"F:\..."' 当 URL 解析 → 400 Wrong port number。
  const p = String(value ?? '').trim().replace(/^["'`]+|["'`]+$/g, '').trim();
  if (!/^[a-zA-Z]:[\\/]/.test(p) && !p.startsWith('\\\\') && !p.startsWith('/')) return null;
  const bytes = await readFile(p).catch(() => null);
  if (!bytes) return null;
  if (bytes.byteLength > MAX_UPLOAD_BYTES) {
    throw new TelegramError(`file too large: ${bytes.byteLength} bytes (limit ${MAX_UPLOAD_BYTES})`);
  }
  return { name: basename(p), bytes, type: mimeOf(p) };
}

function mimeOf(name) {
  const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
  const map = {
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
    pdf: 'application/pdf', txt: 'text/plain', json: 'application/json', zip: 'application/zip',
    mp4: 'video/mp4', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg',
    doc: 'application/msword',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xls: 'application/vnd.ms-excel',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  };
  return map[ext] ?? '';
}
