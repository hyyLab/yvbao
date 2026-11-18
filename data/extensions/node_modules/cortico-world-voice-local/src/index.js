/**
 * 包入口。加载器按 package.json 里 `cortico.kind === 'world'` 认这个包并导入默认导出。
 */

import { VoiceLocalWorld, defaultConfig, TOOL_SPECS, WORLD_ID } from './world.js';
import { VOICES_OPTIONS_KIND, VOICES } from './config-group.js';

const SUMMARIES = {
  voice_say: {
    zh: '把一句话合成语音并当场念出来：合成、存盘、从音箱播放，回时长和文件路径。',
    en: 'Speak one line out loud: synthesize, save, play on this machine; returns duration and path.',
  },
};

/** 自扫描：给 WebUI 的 World 页和扩展页看，不进提示词。 */
const DESCRIBE = {
  tools: TOOL_SPECS.map(({ name, description, parameters, tags }) => ({
    name,
    description,
    parameters,
    tags,
    summary: SUMMARIES[name],
  })),
  events: [],
};

const VOICE_LOCAL = {
  id: WORLD_ID,
  label: '大肥鱼的小喇叭',
  defaults: () => defaultConfig(),
  create: (ctx) => new VoiceLocalWorld({
    cfg: ctx.cfg,
    dataDir: ctx.dataDir,
    botDir: ctx.botDir,
    timezone: ctx.timezone,
    log: ctx.log,
    persist: (patch) => ctx.persist(patch),
    storeSecret: (name, value) => ctx.storeSecret(name, value),
  }),
  configOptions: (kind) => (kind === VOICES_OPTIONS_KIND
    ? VOICES.map((v) => ({ value: v.value, label: v.label }))
    : []),
  describe: DESCRIBE,
};

export default VOICE_LOCAL;
export { VOICE_LOCAL, WORLD_ID, TOOL_SPECS, DESCRIBE };
