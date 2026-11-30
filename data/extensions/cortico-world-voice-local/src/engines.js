/**
 * 两个云端引擎。都只做一件事：给文本，拿 WAV 字节回来。
 *
 * 统一返回 { bytes, mime, sampleRate, ms }，失败抛 errors.fail(class, detail)。
 * 不在这里播、不在这里写盘、不在这里发 QQ。
 *
 * BreezeBlue：POST {base}/text-to-speech/{voiceId}?output_format=wav&delivery=sync
 *   直接回 audio/wav 字节；202 表示后台还在生成，按超时处理。
 * MiniMax：POST {base}/t2a_v2，data.audio 是十六进制字符串。
 */

import { fail, CLASS } from './errors.js';
import { redact } from './secrets.js';

const BREEZE_BASE = 'https://api.breeze.blue/v1';
const MINIMAX_CN = 'https://api.minimax.cn/v1/t2a_v2';
const MINIMAX_IO = 'https://api.minimax.io/v1/t2a_v2';
const MINIMAX_MODELS = ['speech-02-hd', 'speech-02-turbo', 'speech-01-turbo'];

/** RIFF/WAVE 头，以及从 fmt/data 块里读采样率与时长。 */
export function wavInfo(bytes) {
  if (!bytes || bytes.length < 44) return null;
  if (bytes.toString('ascii', 0, 4) !== 'RIFF') return null;
  if (bytes.toString('ascii', 8, 12) !== 'WAVE') return null;
  let pos = 12;
  let sampleRate = 0;
  let channels = 0;
  let bits = 0;
  let dataSize = 0;
  while (pos + 8 <= bytes.length) {
    const id = bytes.toString('ascii', pos, pos + 4);
    const size = bytes.readUInt32LE(pos + 4);
    const body = pos + 8;
    if (id === 'fmt ' && body + 16 <= bytes.length) {
      channels = bytes.readUInt16LE(body + 2);
      sampleRate = bytes.readUInt32LE(body + 4);
      bits = bytes.readUInt16LE(body + 14);
    } else if (id === 'data') {
      dataSize = size;
      break;
    }
    pos = body + size + (size % 2);
  }
  if (!sampleRate || !channels) return null;
  const bytesPerSec = sampleRate * channels * (bits > 0 ? bits / 8 : 2);
  const ms = bytesPerSec > 0 ? Math.round((dataSize / bytesPerSec) * 1000) : 0;
  return { sampleRate, channels, bits, dataSize, ms };
}

function clamp(n, lo, hi, dflt) {
  const v = Number(n);
  if (!Number.isFinite(v)) return dflt;
  return Math.min(hi, Math.max(lo, v));
}

async function postJson(url, headers, body, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      method: 'POST',
      headers,
      body: typeof body === 'string' ? body : JSON.stringify(body),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

/** 把 fetch 层的异常翻成我们的分类。 */
function netFail(err, key) {
  const msg = String(err?.message ?? err);
  if (err?.name === 'AbortError' || /abort|timeout/i.test(msg)) return fail(CLASS.SYNTH_TIMEOUT, redact(msg, [key]));
  if (/ENOTFOUND|EAI_AGAIN|getaddrinfo/i.test(msg)) return fail(CLASS.SYNTH_NETWORK, 'DNS 解析失败');
  if (/ECONNREFUSED|ECONNRESET|socket hang up/i.test(msg)) return fail(CLASS.SYNTH_NETWORK, '连接被拒或中断');
  if (/certificate|TLS|SSL/i.test(msg)) return fail(CLASS.SYNTH_NETWORK, 'TLS 握手失败');
  return fail(CLASS.SYNTH_NETWORK, redact(msg, [key]));
}

/** BreezeBlue。需要 voiceId（voc_ 开头那个），不是 key。 */
export async function synthesizeBreeze({ text, key, voiceId, speed, timeoutMs, baseUrl }) {
  if (!key) throw fail(CLASS.SYNTH_NO_KEY, 'BREEZE_API_KEY 为空');
  if (!voiceId) throw fail(CLASS.NOT_CONFIGURED, 'breezeVoiceId 没填');
  const base = (baseUrl || BREEZE_BASE).replace(/\/+$/, '');
  const url = `${base}/text-to-speech/${encodeURIComponent(voiceId)}?output_format=wav&delivery=sync`;
  // 不传 model_id：接口对未知值一律 400（实测 'auto' 与 'default' 都被拒），
  // 不传则用音色自带的默认模型，这是实测能出 wav 的唯一形态。
  const body = {
    text,
    voice_settings: {
      speed: clamp(speed, 0.5, 2, 1),
      volume: 1,
    },
  };
  const started = Date.now();
  let res;
  try {
    res = await postJson(url, {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      Accept: 'audio/wav',
    }, body, timeoutMs);
  } catch (err) {
    throw netFail(err, key);
  }

  if (res.status === 202) {
    try { await res.body?.cancel(); } catch { /* 无所谓 */ }
    throw fail(CLASS.SYNTH_TIMEOUT, '引擎回 202：后台还在生成，这一句没等到');
  }
  if (!res.ok) {
    const raw = await res.text().catch(() => '');
    let detail = raw.slice(0, 200);
    try {
      const j = JSON.parse(raw);
      detail = j?.detail ?? j?.error ?? j?.message ?? detail;
    } catch { /* 不是 JSON 就用原样 */ }
    detail = redact(typeof detail === 'string' ? detail : JSON.stringify(detail), [key]);
    if (res.status === 401 || res.status === 403) throw fail(CLASS.SYNTH_AUTH, `HTTP ${res.status}：${detail}`);
    if (res.status === 402) throw fail(CLASS.SYNTH_AUTH, `HTTP 402 余额或额度问题：${detail}`);
    if (res.status === 429) throw fail(CLASS.SYNTH_RATE_LIMIT, `HTTP 429：${detail}`);
    throw fail(CLASS.SYNTH_FAILED, `HTTP ${res.status}：${detail}`);
  }

  const bytes = Buffer.from(await res.arrayBuffer());
  const info = wavInfo(bytes);
  if (!info || !info.dataSize) throw fail(CLASS.SYNTH_BAD_AUDIO, `回了 ${bytes.length} 字节，RIFF 头不对或 data 为空`);
  return { bytes, mime: 'audio/wav', sampleRate: info.sampleRate, durationMs: info.ms, ms: Date.now() - started };
}

/** MiniMax。data.audio 是十六进制编码的音频。 */
export async function synthesizeMinimax({ text, key, voiceId, speed, timeoutMs, baseUrl, model, endpoint }) {
  if (!key) throw fail(CLASS.SYNTH_NO_KEY, 'MINIMAX_API_KEY 为空');
  const url = baseUrl || (endpoint === 'io' ? MINIMAX_IO : MINIMAX_CN);
  const useModel = MINIMAX_MODELS.includes(model) ? model : MINIMAX_MODELS[1];
  const body = {
    model: useModel,
    text,
    stream: false,
    output_format: 'hex',
    language_boost: 'auto',
    voice_setting: {
      voice_id: voiceId || 'female-shaonv',
      speed: clamp(speed, 0.5, 2, 1),
      vol: 1,
      pitch: 0,
    },
    audio_setting: {
      sample_rate: 32000,
      format: 'wav',
      channel: 1,
    },
  };
  const started = Date.now();
  let res;
  try {
    res = await postJson(url, {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
    }, body, timeoutMs);
  } catch (err) {
    throw netFail(err, key);
  }

  const raw = await res.text().catch(() => '');
  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    throw fail(CLASS.SYNTH_FAILED, `HTTP ${res.status} 返回不是 JSON：${redact(raw.slice(0, 160), [key])}`);
  }
  const statusCode = payload?.base_resp?.status_code;
  if (statusCode !== 0 && statusCode !== undefined) {
    const statusMsg = redact(payload?.base_resp?.status_msg ?? '', [key]);
    const n = Number(statusCode);
    if (n === 1004) throw fail(CLASS.SYNTH_AUTH, `1004：${statusMsg}`);
    if (n === 1002 || n === 1039) throw fail(CLASS.SYNTH_RATE_LIMIT, `${n}：${statusMsg}`);
    throw fail(CLASS.SYNTH_FAILED, `${n}：${statusMsg}`);
  }
  if (!res.ok) throw fail(CLASS.SYNTH_FAILED, `HTTP ${res.status}`);
  const hex = payload?.data?.audio;
  if (typeof hex !== 'string' || hex === '') throw fail(CLASS.SYNTH_BAD_AUDIO, 'data.audio 为空');

  let bytes;
  try {
    bytes = Buffer.from(hex, 'hex');
  } catch {
    throw fail(CLASS.SYNTH_BAD_AUDIO, 'hex 解码失败');
  }
  if (!bytes.length) throw fail(CLASS.SYNTH_BAD_AUDIO, '解码后长度为 0');
  const info = wavInfo(bytes);
  return {
    bytes,
    mime: 'audio/wav',
    sampleRate: info?.sampleRate ?? 32000,
    durationMs: info?.ms ?? 0,
    ms: Date.now() - started,
  };
}

/** 按配置挑引擎。 */
export function synthesize(opts) {
  return opts.engine === 'minimax' ? synthesizeMinimax(opts) : synthesizeBreeze(opts);
}
