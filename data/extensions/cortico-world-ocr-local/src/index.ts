import type { WorldDefinition } from 'cortico/world.ts';
import { describeTools } from 'cortico/world.ts';
import { OcrWorld, TOOL_SPECS, TOOL_SUMMARIES, WORLD_ID, defaultConfig, type OcrConfig } from './world.ts';

const definition: WorldDefinition<OcrConfig> = {
  id: WORLD_ID,
  label: '屏幕 OCR',
  defaults: () => defaultConfig(),
  create: (ctx) => new OcrWorld({ cfg: ctx.cfg, timezone: ctx.timezone, dataDir: ctx.dataDir }),
  describe: {
    tools: describeTools(TOOL_SPECS, TOOL_SUMMARIES),
    events: [
      {
        type: 'ocr.heartbeat',
        description: { zh: '定时心跳：插件存活，未截屏（背景事件，不打断对话）。', en: 'Periodic heartbeat; no screen capture.' },
        trigger: 'flush',
      },
      {
        type: 'ocr.observed',
        description: { zh: '定时读取的当前屏幕文字（背景感知，不打断对话）。', en: 'Periodic OCR of the current screen (background awareness).' },
        trigger: 'flush',
      },
    ],
  },
};

export default definition;
