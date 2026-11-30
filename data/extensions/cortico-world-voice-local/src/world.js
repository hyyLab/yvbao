/**
 * 「大肥鱼的小喇叭」这个 World 的实现。
 *
 * 它只做一件事：点名要一句话念出来的时候，合成、存盘、从本地音箱播出来。
 *
 * 【不做什么】这是刻意留白的：
 *   · 不监听气泡，不自动朗读——气泡每出一条就念，既烧钱又吵；
 *   · 没有 QQ、没有 OneBot、没有端口探测、没有群白名单——那些是「鲸鱼的小嗓子」的事；
 *   · 没有定时器，没有轮询；
 *   · 失败不自动重试，一次就是一次，错在哪一句说清楚。
 *
 * 共享模块（engines / files / secrets / usage / errors / scrub）是从
 * cortico-world-voice-qq 原样拷来的，这一份只换了「发到 QQ」那一段成「本地播放」。
 */

import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { fail, CLASS } from './errors.js';
import { synthesizeBreeze, synthesizeMinimax, wavInfo } from './engines.js';
import { newName, writeAtomic, sweep } from './files.js';
import { playWav, stopPlaying } from './play.js';
import { readDotEnv, redact, resolveSecret } from './secrets.js';
import { Usage, recentErrors } from './usage.js';
import { formatError } from './scrub.js';
import { voiceLocalConfigGroups, VOICES, VOICES_OPTIONS_KIND } from './config-group.js';
import { WORLD_ID } from './ids.js';

export { WORLD_ID };

const DEFAULT_OUT_DIR = 'voice-local';

function clamp(n, lo, hi, dflt) {
  const v = Number(n);
  if (!Number.isFinite(v)) return dflt;
  return Math.min(hi, Math.max(lo, v));
}

/** 真默认值都在这里；config.json 里缺的键都拿这份补。 */
export function defaultConfig() {
  return {
    enabled: false,
    engine: 'breeze',
    voiceId: 'voc_u3nxkd5578wc',
    customVoiceId: '',
    play: true,
    volume: 1,
    defaultSpeed: 0.9,
    allowSelfTrigger: true,
    maxTextChars: 400,
    dailyLimit: 50,
    keepFiles: 50,
    synthTimeoutMs: 60000,
    outDir: '',
    breezeKeyEnv: 'BREEZE_API_KEY',
    breezeBaseUrl: '',
    minimaxKeyEnv: 'MINIMAX_API_KEY',
    minimaxVoiceId: 'female-shaonv',
    minimaxModel: 'speech-02-turbo',
    minimaxEndpoint: 'cn',
  };
}

export const SELF_TAIL = '想真的用嘴说一句话的时候用它；日常打字别用。';

const TOOL_DESCRIPTION =
  '把一句话合成语音并当场念出来（本地播放）：合成 WAV、存进 data/voice-local/，'
  + '同时从这台机器的音箱播出来，回音频时长、字节数和文件路径。一次调用只出一句话，'
  + '不会自己朗读气泡。' + SELF_TAIL;

export const TOOL_SPECS = [
  {
    name: 'voice_say',
    description: TOOL_DESCRIPTION,
    tags: ['voice', 'local'],
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['text'],
      properties: {
        text: {
          type: 'string',
          minLength: 1,
          description: '要念的那一句话，纯文本。',
        },
        speed: {
          type: 'number',
          description: '语速倍率 0.5~2，1 是原速。不填用配置里的默认值。',
        },
        voice: {
          type: 'string',
          description: 'voc_ 开头的音色 id；不填用配置里的音色。',
        },
      },
    },
  },
];

export class VoiceLocalWorld {
  constructor({ cfg, dataDir, botDir, timezone, log, persist, storeSecret }) {
    this.id = WORLD_ID;
    this.cfg = cfg ?? {};
    this.dataDir = dataDir ?? '';
    this.botDir = botDir ?? '';
    this.timezone = timezone;
    this.host = null;
    this.log = log ?? console;
    this.storeSecret = typeof storeSecret === 'function' ? storeSecret : null;
    this.persistCfg = typeof persist === 'function' ? persist : null;
    this.env = Object.create(null);
    this.usage = new Usage(this.outDir());
  }

  // ──────────────── Coo 侧接口 ────────────────

  envPromptVars() {
    return null;
  }

  tools() {
    const selfOn = this.cfg?.allowSelfTrigger !== false;
    return TOOL_SPECS.map((spec) => ({
      ...spec,
      description: selfOn ? spec.description : spec.description.replace(SELF_TAIL, ''),
      handler: (args) => this.run(spec.name, args),
    }));
  }

  /** 控制台「大肥鱼的小喇叭」那一项。 */
  webUi(language) {
    return {
      config: voiceLocalConfigGroups(language, {
        engineName: this.cfg?.engine === 'minimax' ? 'MiniMax' : 'BreezeBlue',
        creds: this.credsState(),
      }),
      panels: [],
    };
  }

  configOptions(kind) {
    if (kind !== VOICES_OPTIONS_KIND) return [];
    return VOICES.map((v) => ({ value: v.value, label: v.label }));
  }

  async start(host) {
    this.host = host ?? null;
    this.env = this.envFromCandidates();
    this.usage = new Usage(this.outDir());
    return;
  }

  async stop() {
    stopPlaying();
    this.host = null;
  }

  // ──────────────── 配置读取 ────────────────

  str(keyName) {
    const v = this.cfg?.[keyName];
    return typeof v === 'string' ? v.trim() : '';
  }

  num(keyName, dflt) {
    const v = Number(this.cfg?.[keyName]);
    return Number.isFinite(v) ? v : dflt;
  }

  bool(keyName, dflt) {
    const v = this.cfg?.[keyName];
    return typeof v === 'boolean' ? v : dflt;
  }

  outDir() {
    const custom = this.str('outDir');
    if (custom !== '') return resolve(custom);
    const base = this.dataDir && this.dataDir.trim() !== '' ? this.dataDir : process.cwd();
    return resolve(base, DEFAULT_OUT_DIR);
  }

  /** .env 在部署根、包根、data 目录、CWD 里找，先找到的赢。 */
  envFromCandidates() {
    const merged = Object.create(null);
    const pkgRoot = dirname(dirname(fileURLToPath(import.meta.url)));
    const candidates = [];
    if (this.botDir) candidates.push(this.botDir);
    candidates.push(pkgRoot);
    if (this.dataDir) candidates.push(this.dataDir);
    candidates.push(process.cwd());
    for (const dir of candidates) {
      const got = readDotEnv(dir);
      for (const [k, v] of Object.entries(got)) if (!(k in merged)) merged[k] = v;
    }
    return merged;
  }

  keyName() {
    return this.str(this.cfg?.engine === 'minimax' ? 'minimaxKeyEnv' : 'breezeKeyEnv')
      || (this.cfg?.engine === 'minimax' ? 'MINIMAX_API_KEY' : 'BREEZE_API_KEY');
  }

  key() {
    return resolveSecret(this.env, this.keyName());
  }

  voiceId() {
    const custom = this.str('customVoiceId');
    if (custom !== '') return custom;
    return this.str('voiceId') || VOICES[0].value;
  }

  credsState() {
    let len = 0;
    try { len = this.key().length; } catch { len = 0; }
    return { key: len > 0 };
  }

  // ──────────────── 工具 ────────────────

  async run(name, args = {}) {
    const started = Date.now();
    const text = String(args?.text ?? '').trim();
    try {
      if (name !== 'voice_say') throw fail(CLASS.NOT_CONFIGURED, `没有这个工具：${name}`);
      if (text === '') throw fail(CLASS.TEXT_EMPTY, '');

      const maxChars = this.num('maxTextChars', 400);
      if (text.length > maxChars) {
        throw fail(CLASS.TEXT_TOO_LONG, `${text.length} 字 > ${maxChars}`);
      }

      const limit = this.num('dailyLimit', 50);
      const used = await this.usage.count();
      if (used >= limit) throw fail(CLASS.DAILY_LIMIT, `${used}/${limit}`);

      const engine = this.cfg?.engine === 'minimax' ? 'minimax' : 'breeze';
      const key = this.key();
      if (key === '') throw fail(CLASS.SYNTH_NO_KEY, `${this.keyName()} 是空的`);
      const voice = String(args?.voice ?? '').trim() || this.voiceId();
      if (engine === 'breeze' && voice === '') throw fail(CLASS.NOT_CONFIGURED, '音色没选');
      const speed = clamp(args?.speed ?? this.num('defaultSpeed', 1), 0.5, 2, 1);
      const timeoutMs = this.num('synthTimeoutMs', 60000);

      const synth = engine === 'minimax'
        ? await synthesizeMinimax({
          text,
          key,
          voiceId: voice,
          speed,
          timeoutMs,
          baseUrl: this.str('minimaxBaseUrl'),
          model: this.str('minimaxModel') || 'speech-02-turbo',
          endpoint: this.str('minimaxEndpoint') || 'cn',
        })
        : await synthesizeBreeze({
          text,
          key,
          voiceId: voice,
          speed,
          timeoutMs,
          baseUrl: this.str('breezeBaseUrl'),
        });

      await this.usage.bump();

      const dir = this.outDir();
      let path;
      try {
        path = await writeAtomic(dir, newName(), synth.bytes);
      } catch (err) {
        throw fail(CLASS.STORE_WRITE, String(err?.message ?? err).slice(0, 120));
      }

      const durationMs = synth.durationMs || wavInfo(synth.bytes)?.ms || 0;
      let played = false;
      if (this.bool('play', true)) {
        played = await playWav(path, { volume: this.num('volume', 1), durationMs });
      }

      void sweep(dir, { keepFiles: this.num('keepFiles', 50) }).catch(() => {});

      await this.usage.log({
        chars: text.length,
        bytes: synth.bytes.length,
        durationMs,
        synthMs: synth.ms,
        ok: true,
        played,
        voice,
        engine,
        target: 'local',
        totalMs: Date.now() - started,
      });

      const secs = Math.round(durationMs / 100) / 10;
      return {
        text: `念出来了（${secs} 秒，${synth.bytes.length} 字节），文件存在 ${path}。`,
        durationMs,
        bytes: synth.bytes.length,
        path,
        played,
        voice,
        speed,
        chars: text.length,
        ok: true,
      };
    } catch (err) {
      const cls = err?.cls ?? CLASS.SYNTH_FAILED;
      const detail = redact(String(err?.detail ?? ''), [(() => { try { return this.key(); } catch { return ''; } })()]);
      await this.usage.log({
        chars: text.length,
        ok: false,
        error: cls,
        detail,
        target: 'local',
        totalMs: Date.now() - started,
      }).catch(() => {});
      return {
        text: `${err?.message ?? '失败了。'}${detail ? `（${detail}）` : ''}`,
        failed: true,
        error: cls,
      };
    }
  }

  /** 排查块要的文本：最近 20 条错误，已打码。 */
  async recentErrorText() {
    const { entries, more } = await recentErrors(this.outDir(), 20);
    const secrets = [(() => { try { return this.key(); } catch { return ''; } })()].filter(Boolean);
    if (entries.length === 0) return { text: '', empty: true, count: 0, more: false };
    const body = entries.map((e) => formatError(e, { secrets })).join('\n');
    return { text: body, empty: false, count: entries.length, more };
  }
}

export { join, readFile };
