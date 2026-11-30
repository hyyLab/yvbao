/**
 * 文件落地与清扫。
 *
 * 命名 <epochMs>-<4位随机>.wav，同一毫秒也不撞。先写 .tmp 再 rename，
 * 半截文件不会被当成成品扫进来。
 */

import { mkdir, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/** 生成一个不重名的文件名。 */
export function newName(prefix = 'voice') {
  const ms = Date.now();
  const rnd = Math.floor(Math.random() * 0x10000).toString(16).padStart(4, '0');
  return `${prefix}-${ms}-${rnd}.wav`;
}

/** 原子写：.tmp → rename。返回最终路径。 */
export async function writeAtomic(dir, name, bytes) {
  await mkdir(dir, { recursive: true });
  const finalPath = join(dir, name);
  const tmpPath = `${finalPath}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  await writeFile(tmpPath, bytes);
  try {
    await rename(tmpPath, finalPath);
  } catch (err) {
    try { await rm(tmpPath, { force: true }); } catch { /* 清不掉就算了 */ }
    throw err;
  }
  return finalPath;
}

/**
 * 清扫：先按数量留 kind 个，再按总量封顶 maxBytes。
 * 只碰本世界自己的文件（voice-*.wav），别人的东西一概不动。
 */
export async function sweep(dir, { keepFiles = 50, maxBytes = 200 * 1024 * 1024 } = {}) {
  let names;
  try {
    names = await readdir(dir);
  } catch {
    return { removed: 0, kept: 0 };
  }
  const mine = [];
  for (const name of names) {
    if (!name.startsWith('voice-') || !name.endsWith('.wav')) continue;
    const p = join(dir, name);
    try {
      const s = await stat(p);
      // 刚写下的先不动，免得删掉正在用的
      if (Date.now() - s.mtimeMs < 10_000) continue;
      mine.push({ p, name, mtime: s.mtimeMs, size: s.size });
    } catch { /* 被别处删了 */ }
  }
  mine.sort((a, b) => b.mtime - a.mtime);   // 新的在前
  let removed = 0;
  let total = 0;
  for (let i = 0; i < mine.length; i += 1) {
    total += mine[i].size;
    const overCount = i >= Math.max(1, keepFiles);
    const overBytes = total > maxBytes;
    if (!overCount && !overBytes) continue;
    try {
      await rm(mine[i].p, { force: true });
      removed += 1;
      total -= mine[i].size;
    } catch { /* 删不掉就留着 */ }
  }
  return { removed, kept: mine.length - removed };
}
