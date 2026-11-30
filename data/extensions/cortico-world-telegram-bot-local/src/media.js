/**
 * 语音合成：Breeze TTS（文字 → WAV 字节）。
 *
 * 密钥读取沿用本地语音插件的规则：优先 process.env，再回退指定目录的 .env。
 * 任何回给模型/日志的字符串都先 redact()，不让密钥漏出去。
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const BREEZE_BASE = 'https://api.breeze.blue/v1';
export const BREEZE_VOICE = 'voc_u3nxkd5578wc';

/** 最小 .env 解析：KEY=VALUE，忽略注释与空行，去掉成对引号。 */
export function readDotEnv(dir) {
  const out = Object.create(null);
  if (!dir) return out;
  let text;
  try {
    text = readFileSync(join(dir, '.env'), 'utf8');
  } catch {
    return out;
  }
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    let value = line.slice(eq + 1).trim();
    if (value.length >= 2) {
      const q = value[0];
      if ((q === '"' || q === "'") && value.at(-1) === q) value = value.slice(1, -1);
    }
    out[line.slice(0, eq).trim()] = value;
  }
  return out;
}

/** 先看环境变量，再看 .env；按候选目录顺序，先找到非空值的胜出。 */
export function resolveKey(envDirs, name) {
  const fromEnv = typeof process.env?.[name] === 'string' ? process.env[name].trim() : '';
  if (fromEnv) return fromEnv;
  for (const dir of envDirs) {
    const v = readDotEnv(dir)[name];
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return '';
}

/** 打码：把给定密钥从文本里抹掉。 */
export function redact(text, secrets = []) {
  let out = String(text ?? '');
  for (const s of secrets) {
    if (typeof s !== 'string' || s.length < 6) continue;
    out = out.split(s).join('***');
  }
  out = out.replace(/\bbrz_[A-Za-z0-9_-]{16,}/g, '***');
  out = out.replace(/\beyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, '***');
  return out;
}

function clamp(n, lo, hi, dflt) {
  const v = Number(n);
  if (!Number.isFinite(v)) return dflt;
  return Math.min(hi, Math.max(lo, v));
}

/** RIFF/WAVE 校验，取采样率与时长。 */
export function wavInfo(bytes) {
  if (!bytes || bytes.length < 44) return null;
  if (bytes.toString('ascii', 0, 4) !== 'RIFF') return null;
  if (bytes.toString('ascii', 8, 12) !== 'WAVE') return null;
  let pos = 12, sampleRate = 0, channels = 0, bits = 0, dataSize = 0;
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
  const perSec = sampleRate * channels * (bits > 0 ? bits / 8 : 2);
  return { sampleRate, channels, bits, dataSize, ms: perSec > 0 ? Math.round((dataSize / perSec) * 1000) : 0 };
}

/** Breeze TTS：文字 → WAV 字节。不写盘、不播放。 */
export async function synthesizeBreeze({ text, key, voiceId = BREEZE_VOICE, speed, baseUrl, fetchImpl, timeoutMs = 30000 }) {
  if (!key) throw new Error('BREEZE_API_KEY 为空；在部署根目录 .env 里配置。');
  const base = String(baseUrl || BREEZE_BASE).replace(/\/+$/, '');
  const url = `${base}/text-to-speech/${encodeURIComponent(voiceId)}?output_format=wav&delivery=sync`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res;
  try {
    res = await (fetchImpl ?? globalThis.fetch)(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        Accept: 'audio/wav',
      },
      body: JSON.stringify({
        text: String(text ?? ''),
        voice_settings: { speed: clamp(speed, 0.5, 2, 1), volume: 1 },
      }),
      signal: controller.signal,
    });
  } catch (err) {
    throw new Error(`Breeze TTS 网络失败：${redact(String(err?.message ?? err), [key])}`);
  } finally {
    clearTimeout(timer);
  }
  if (res.status === 202) throw new Error('Breeze TTS 回 202：后台生成超时，这一句没等到。');
  if (!res.ok) {
    const raw = await res.text().catch(() => '');
    let detail = raw.slice(0, 200);
    try {
      const j = JSON.parse(raw);
      detail = j?.detail ?? j?.error ?? j?.message ?? detail;
    } catch { /* 非 JSON 原样 */ }
    throw new Error(`Breeze TTS HTTP ${res.status}：${redact(String(detail), [key])}`);
  }
  const bytes = Buffer.from(await res.arrayBuffer());
  const info = wavInfo(bytes);
  if (!info || !info.dataSize) throw new Error(`Breeze TTS 返回 ${bytes.length} 字节，不是有效 WAV。`);
  return { bytes, mime: 'audio/wav', durationMs: info.ms };
}
