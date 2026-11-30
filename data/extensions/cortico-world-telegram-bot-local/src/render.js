/**
 * Telegram 入站消息可读化与脱敏。
 * meta.raw 去掉 token 字段，避免 Bot Token 或敏感字段进事件与模型上下文。
 */

export function shortId(value) {
  const id = String(value ?? '');
  if (!id) return '';
  return id.length > 12 ? `${id.slice(0, 10)}…` : id;
}

function clock(seconds, timezone) {
  const value = Number(seconds);
  const date = Number.isFinite(value) && value > 0 ? new Date(value * 1000) : new Date();
  try {
    return new Intl.DateTimeFormat('zh-CN', {
      ...(timezone ? { timeZone: timezone } : {}),
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).format(date);
  } catch {
    return date.toISOString().slice(11, 19);
  }
}

export function messageTime(msg) {
  const seconds = Number(msg?.date);
  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : Date.now();
}

export function messageBody(msg, photoPath = '') {
  const m = msg?.message ?? msg;
  const parts = [];
  const text = String(m?.text ?? '').trim();
  const caption = String(m?.caption ?? '').trim();
  if (text) parts.push(text);
  if (m?.photo) {
    const saved = String(photoPath ?? '').trim();
    parts.push(saved ? `[图片${caption ? `：${caption}` : ''}，已保存：${saved}]` : `[图片${caption ? `：${caption}` : ''}]`);
  }
  if (m?.document) parts.push(`[文件 ${String(m.document?.file_name ?? '')}${caption ? `：${caption}` : ''}]`);
  if (m?.voice) parts.push('[语音]');
  if (m?.video) parts.push(`[视频${caption ? `：${caption}` : ''}]`);
  if (m?.sticker) parts.push('[贴纸]');
  if (m?.location) parts.push('[位置]');
  if (m?.animation) parts.push('[动画/GIF]');
  if (!parts.length && caption) parts.push(caption);
  return parts.length ? parts.join(' ') : '[空消息]';
}

export function senderName(msg) {
  const m = msg?.message ?? msg;
  const from = m?.from ?? {};
  return String(from?.username || from?.first_name || from?.last_name || from?.id || '未知');
}

export function renderMessage(update, timezone = '', photoPath = '') {
  const m = update?.message ?? update;
  const from = senderName(update);
  return `[Telegram ${clock(m?.date, timezone)}] ${from}: ${messageBody(update, photoPath)}`;
}

/** 内联键盘回调的可读文本。 */
export function renderCallback(cb) {
  const from = String(cb?.from?.username || cb?.from?.first_name || cb?.from?.id || '未知');
  const data = String(cb?.data ?? '').trim();
  const msgText = String(cb?.message?.text ?? cb?.message?.caption ?? '').trim();
  return `[Telegram 按钮] ${from}: ${data || '（无数据）'}${msgText ? `（消息：${msgText.slice(0, 120)}）` : ''}`;
}

/** 复制一份更新用于 meta.raw，不改动原始数据。 */
export function sanitizeRaw(update) {
  if (!update || typeof update !== 'object') return update;
  const copy = structuredClone(update);
  const m = copy?.message ?? copy;
  if (m?.from) delete m.from.language_code;
  return copy;
}
