/**
 * 本地播放：把合成好的 WAV 从音箱念出来。
 *
 * 为什么走 PowerShell 的 SoundPlayer：WPF 的 MediaPlayer 在
 * powershell -Command 这种没有消息泵的环境里 Play() 不会真的出声
 * （2026-11-18 实测：Open 成功、时长正常，但 Position 一直停在 0）；
 * SoundPlayer.PlaySync() 会阻塞着把整条播完，同天实测能听到。
 *
 * 一次只播一条：新的一来就把上一条掐掉（说话被打断是常态，不叠音）。
 */

import { spawn } from 'node:child_process';

/** 当前在播的那个 powershell 进程；null = 没在播。 */
let current = null;

/** 掐掉正在播的（如果有）。 */
export function stopPlaying() {
  if (!current) return;
  try { current.kill(); } catch { /* 退了就算了 */ }
  current = null;
}

/**
 * 播一个 WAV，等到播完才返回（这样调用方可以在语音之后再接动作）。
 * @param {string} path     WAV 绝对路径
 * @param {object} opts     durationMs 音频时长，用来兜底超时；
 *                          volume 暂不生效（SoundPlayer 不支持，跟系统音量走）
 */
export function playWav(path, { volume = 1, durationMs = 0 } = {}) {
  stopPlaying();
  const safePath = path.replace(/'/g, "''");
  const waitMs = Math.max(2000, Math.round(durationMs || 0)) + 5000;
  const ps = [
    `$sp = New-Object System.Media.SoundPlayer '${safePath}'`,
    '$sp.PlaySync()',
  ].join('; ');

  return new Promise((done) => {
    let child;
    try {
      child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', ps], {
        stdio: 'ignore',
        windowsHide: true,
      });
    } catch {
      done(false);
      return;
    }
    current = child;
    const timer = setTimeout(() => { try { child.kill(); } catch { /* 已退 */ } }, waitMs);
    child.on('error', () => { clearTimeout(timer); if (current === child) current = null; done(false); });
    child.on('exit', () => { clearTimeout(timer); if (current === child) current = null; done(true); });
  });
}
