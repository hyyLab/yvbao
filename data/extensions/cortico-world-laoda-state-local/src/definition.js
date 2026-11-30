/**
 * 老大状态 WorldDefinition。
 */
import { ID, LABEL, LaodaStateWorld } from './world.js';

const TOOL_SUMMARIES = {
  laoda_state: {
    zh: '读老大当前在场状态（present/away）与元数据。',
    en: 'Read 老大 current presence state (present/away) and metadata.',
  },
  laoda_state_set: {
    zh: '设置老大在场状态；只允许 present/away，必须带 reason 与来源。',
    en: 'Set presence state; only present/away allowed, reason and source required.',
  },
  notify_route: {
    zh: '按在场状态与内容敏感度决定默认通知渠道（仅决策，不投递）。',
    en: 'Decide default notification channel from presence and sensitivity (decision only).',
  },
};

function describeTools(decls) {
  return decls.map(({ name, description, parameters, tags }) => ({
    name, description, parameters, tags, summary: TOOL_SUMMARIES[name],
  }));
}

export const laodaStateDefinition = {
  id: ID,
  label: LABEL,
  defaults: () => ({ enabled: false }),
  create: (ctx) => new LaodaStateWorld({ cfg: ctx.cfg, dataDir: ctx.dataDir, timezone: ctx.timezone }),
  describe: {
    tools: describeTools([
      {
        name: 'laoda_state',
        description: 'Read 老大 presence state.',
        parameters: { type: 'object', properties: {}, additionalProperties: false },
        tags: ['read'],
      },
      {
        name: 'laoda_state_set',
        description: 'Set 老大 presence state.',
        parameters: {
          type: 'object',
          properties: {
            state: { type: 'string', enum: ['present', 'away'] },
            reason: { type: 'string' },
            source: { type: 'string', enum: ['panel', 'explicit_user', 'system', 'correction'] },
            expectedVersion: { type: 'integer' },
          },
          required: ['state', 'reason', 'source'],
          additionalProperties: false,
        },
        tags: ['write'],
      },
      {
        name: 'notify_route',
        description: 'Decide default notification channel.',
        parameters: {
          type: 'object',
          properties: {
            sensitivity: { type: 'string', enum: ['normal', 'sensitive'] },
            priority: { type: 'string', enum: ['normal', 'high'] },
          },
          required: ['sensitivity'],
          additionalProperties: false,
        },
        tags: ['read'],
      },
    ]),
    events: [],
  },
};

export default laodaStateDefinition;
