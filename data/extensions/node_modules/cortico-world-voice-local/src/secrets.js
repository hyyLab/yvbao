/**
 * 密钥与打码。
 *
 * key 只从两个地方来：进程环境变量、世界目录下的 .env。
 * 任何要回给模型或写进日志的字符串，都先过一遍 redact()：
 * 只要里面有当前在用的 key，一律换成 ***。
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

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
    if (line === '' || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const name = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (value.length >= 2) {
      const q = value[0];
      if ((q === '"' || q === "'") && value[value.length - 1] === q) value = value.slice(1, -1);
    }
    if (name !== '') out[name] = value;
  }
  return out;
}

/** 先看环境变量，再看 .env；都空返回空串。 */
export function resolveSecret(env, name) {
  const fromEnv = typeof process.env?.[name] === 'string' ? process.env[name].trim() : '';
  if (fromEnv !== '') return fromEnv;
  const fromFile = typeof env?.[name] === 'string' ? env[name].trim() : '';
  return fromFile;
}

/** 打码：把 secrets 里每个非空值在文本里抹掉。 */
export function redact(text, secrets = []) {
  let out = String(text ?? '');
  for (const s of secrets) {
    if (typeof s !== 'string' || s.length < 6) continue;
    out = out.split(s).join('***');
  }
  // 兜底：任何长得像我们这两家 key 的串也抹掉（怕拼接后的变形漏网）
  out = out.replace(/\bbrz_[A-Za-z0-9_-]{16,}/g, '***');
  out = out.replace(/\beyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, '***');
  return out;
}
