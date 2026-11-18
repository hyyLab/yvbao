/**
 * 把一条错误日志变成能给人看的文本：把不该出现在别人屏幕上的东西换成占位符。
 *
 * 五类敏感值，按这个顺序替换（顺序有讲究，见下）：
 *   1. 已知密钥的实际值 —— 最准，先把它们整串挖掉；
 *   2. Authorization 头里的东西 —— `Bearer xxx` 一律抹；
 *   3. 兜底正则 —— brz_ 前缀、JWT、以及孤立的超长 base62 串；
 *   4. 本机绝对路径 —— `C:\...`、`\\host\share\...`、`/home/...`、`/Users/...`；
 *   5. QQ 号 —— **只在 target / sender / detail 三个字段里**、**只对 5～12 位纯数字**下手，
 *      负数（messageId 常是负的）与前导符号一律不碰。
 *
 * 为什么路径排在号码前面：`C:\Users\<用户名>\...` 里那段用户名长得也像号码，
 * 先换路径整段就没了，不用再猜哪几个数字是用户名。
 *
 * 为什么号码只打在三个字段里：usage.log 里还有 messageId、retcode、bytes、durationMs，
 * 那些也是数字，一刀切会把排查需要的证据抹掉。宁可漏一个号，不要伤到 messageId。
 */

import { userInfo } from 'node:os';

export const PH = {
  number: '<号码>',
  token: '<token>',
  path: '<路径>',
  user: '<用户名>',
};

/** 5～12 位纯数字，且前后不挨着数字/字母/小数点——避免切坏 12345678901.5 这种。 */
const NUM_RE = /(?<![\w.-])(\d{5,12})(?![\w.-])/g;

/** 本机绝对路径。Windows 盘符、UNC、POSIX 两种家目录。 */
const PATH_RES = [
  // 前面不能挨着字母：`ws://127.0.0.1:3001` 里的 `s://` 不是盘符，
  // 吃过一次亏——URL 被切成 `w<路径>`，排查时看不出连的是哪个口。
  /(?<![A-Za-z])[A-Za-z]:[\\/][^\s"'<>|]*/g,
  /\\\\[A-Za-z0-9_.-]+\\[^\s"'<>|]*/g,
  /\/(?:home|Users)\/[^\s"'<>|]*/g,
];

/** 兜底：长得就像密钥的串。 */
const TOKEN_RES = [
  /\bbrz_[A-Za-z0-9_-]{16,}/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{8,}/g,
  /\b[A-Za-z0-9_-]{36,64}\b/g,
];

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function safeUsername() {
  try {
    return userInfo().username ?? '';
  } catch {
    return '';
  }
}

/**
 * @param {string} text 要打码的一段话
 * @param {{secrets?: string[], username?: string, fields?: 'number'|'none'}} opts
 *   secrets  已知的密钥原文（引擎 key、OneBot token）——会被整串替换
 *   username 本机用户名——出现就抹
 *   fields   'number' 表示这段文本来自 target/sender/detail，可以对号码下手；'none' 则不动数字
 */
export function scrub(text, opts = {}) {
  let out = String(text ?? '');
  if (out === '') return out;

  const secrets = (opts.secrets ?? []).filter((s) => typeof s === 'string' && s.length >= 6);

  // 1. 已知密钥的实际值。长串先换，免得短串先命中把长串切碎。
  for (const s of [...secrets].sort((a, b) => b.length - a.length)) {
    out = out.split(s).join(PH.token);
  }

  // 2. Authorization 头。
  out = out.replace(/\b(Bearer|Token|Basic)\s+[A-Za-z0-9._~+/=-]{6,}/gi, `$1 ${PH.token}`);

  // 3. 兜底正则。
  for (const re of TOKEN_RES) out = out.replace(re, PH.token);

  // 4. 路径。
  for (const re of PATH_RES) out = out.replace(re, PH.path);

  // 5. 用户名（路径已被整段吃掉，这条补「只写了用户名」的情况）。
  const user = opts.username ?? safeUsername();
  if (user && user.length >= 2) out = out.replace(new RegExp(`\\b${escapeRe(user)}\\b`, 'g'), PH.user);

  // 6. QQ 号——只在这三个字段里、只对 5～12 位纯数字。
  if (opts.fields === 'number') out = out.replace(NUM_RE, PH.number);

  return out;
}

/**
 * 把一条 usage.log 记录压成「时间 · 错误类 · 一句话」。
 * detail 截到 160 字符；message 不进（括号里的 detail 已经够定位）。
 */
export function formatError(entry, opts = {}) {
  const ts = String(entry?.ts ?? '').replace('T', ' ').slice(0, 19);
  const cls = String(entry?.error ?? 'unknown');
  const raw = String(entry?.detail ?? '');
  const detail = scrub(raw, { ...opts, fields: 'number' });
  const clipped = detail.length > 160 ? `${detail.slice(0, 160)}…` : detail;
  return `${ts} · ${cls}${clipped ? ` · ${clipped}` : ''}`;
}
