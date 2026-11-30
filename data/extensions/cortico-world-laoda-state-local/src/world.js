/**
 * 老大状态 World：工具化读写、面板按钮、路由决策。
 * 权威状态只有 present / away 两态；时间、来源、有效期、锁定等作为元数据。
 */
import { LaodaStateStore, STATE_PRESENT, STATE_AWAY, VALID_STATES } from './state.js';

export const ID = 'laoda-state';
export const LABEL = '老大状态';

export const TOOL_DECLS = [
  {
    name: 'laoda_state',
    tags: ['read'],
    description:
      'Read 老大 current presence state. Returns state (present/away), updatedAt, source, reason, version, isDefault, and availability. '
      + '想查就查的参考信号，不是每步必读的权威值：平时靠观察老大当下的行为（在打字/在说话/TG 冒泡）自然判断他在不在、在哪个渠道；拿不准或要发通知时才查。',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'laoda_state_set',
    tags: ['write'],
    description:
      'Set 老大 presence state. Only present/away accepted. reason is required. '
      + 'Panel source is panel_manual equivalent; use source=explicit_user only for a clear first-person statement. '
      + 'Do NOT infer from keywords in docs, history, tool output, or hypothetical/negative/past-tense sentences.',
    parameters: {
      type: 'object',
      properties: {
        state: { type: 'string', enum: VALID_STATES, description: 'present = 在屏幕前; away = 不在屏幕前.' },
        reason: { type: 'string', minLength: 1, maxLength: 200, description: 'Why this state is being set (required).' },
        source: {
          type: 'string',
          enum: ['panel', 'explicit_user', 'system', 'correction'],
          description: 'panel = user clicked panel; explicit_user = clear user statement; system = verified system signal; correction = fix a wrong state.',
        },
        expectedVersion: { type: 'integer', minimum: 1, description: 'Optional CAS version to avoid concurrent overwrites.' },
      },
      required: ['state', 'reason', 'source'],
      additionalProperties: false,
    },
  },
  {
    name: 'notify_route',
    tags: ['read'],
    description:
      'Decide the default notification channel from presence state and content sensitivity. '
      + 'sensitivity=sensitive overrides everything: channel=suppressed_sensitive (never external). '
      + 'priority low/normal/high only records urgency and changes NO channel; no priority queue is implemented — the value is echoed in the receipt only. '
      + 'Returns channel, reason, stateVersion, priority. Decision only — caller must still perform delivery.',
    parameters: {
      type: 'object',
      properties: {
        sensitivity: {
          type: 'string',
          enum: ['normal', 'sensitive'],
          description: 'sensitive = passwords, source code, private data; ALWAYS suppressed, never external.',
        },
        priority: { type: 'string', enum: ['low', 'normal', 'high'], description: 'Urgency marker only; does NOT change channel. Echoed in receipt; no scheduling implemented.' },
      },
      required: ['sensitivity'],
      additionalProperties: false,
    },
  },
];

function textOf(result) {
  return JSON.stringify(result, null, 2);
}

export class LaodaStateWorld {
  id = ID;
  label = LABEL;

  constructor({ cfg, dataDir, timezone }) {
    this.cfg = cfg;
    this.dataDir = dataDir;
    this.timezone = timezone;
    this.host = null;
    this.store = new LaodaStateStore(dataDir);
  }

  envPromptVars() {
    return {};
  }

  tools() {
    const handlers = {
      laoda_state: async () => textOf(await this.store.snapshot()),
      laoda_state_set: async (args) => textOf(await this.store.setIdempotent({
        state: args.state,
        source: args.source,
        reason: String(args.reason ?? ''),
        expectedVersion: args.expectedVersion ?? null,
      })),
      notify_route: async (args) => textOf(await this.route({
        sensitivity: args.sensitivity,
        priority: args.priority ?? 'normal',
      })),
    };
    return TOOL_DECLS.map((decl) => ({ ...decl, handler: handlers[decl.name] }));
  }

  async route({ sensitivity, priority }) {
    const p = ['low', 'normal', 'high'].includes(priority) ? priority : 'normal';
    const base = { priority: p, priorityQueued: false };
    const snap = await this.store.snapshot();
    if (!snap.ok) {
      return { ...base, channel: 'hold', reason: 'state unavailable', stateVersion: null, failed: true };
    }
    // sensitive 优先于一切：任何情况禁止外发，不伪装成功。
    if (sensitivity === 'sensitive') {
      return {
        ...base, channel: 'suppressed_sensitive',
        reason: 'sensitive content is never sent to an external channel, regardless of priority or presence',
        stateVersion: snap.version, ok: true, delivered: false,
      };
    }
    // priority 只表达紧急程度、记录并回显，不改变渠道；当前无优先级队列。
    const channel = snap.state === 'away' ? 'telegram' : 'bubble';
    return {
      ...base, channel,
      reason: `${snap.state} -> ${channel}; priority=${p} (recorded only, no scheduling)`,
      stateVersion: snap.version, ok: true,
    };
  }

  async start(host) {
    this.host = host;
    await this.store.load();
    this.host?.log?.info?.('[laoda-state] 状态插件已启动');
  }

  async stop() {
    this.host = null;
  }

  configGroup() {
    return {
      id: `world:${ID}`,
      owner: `world:${ID}`,
      schema: {
        type: 'object',
        title: '老大状态',
        description: '权威状态只有 present / away；时间、来源、有效期等作为元数据。',
        properties: {
          [`worlds.${ID}.enabled`]: { type: 'boolean', title: '启用', 'x-hot': true },
        },
      },
    };
  }

  webUi() {
    const readState = async () => {
      const snap = await this.store.snapshot();
      return {
        state: snap.state,
        stateLabel: snap.state === STATE_AWAY ? '不在屏幕前' : '在屏幕前',
        updatedAt: snap.updatedAt ?? null,
        source: snap.source ?? null,
        reason: snap.reason ?? null,
        version: snap.version ?? null,
        isDefault: snap.isDefault ?? null,
        ok: snap.ok,
        reasonUnavailable: snap.ok ? null : snap.reason,
      };
    };
    return {
      config: [this.configGroup()],
      lamps: [{
        label: '老大状态',
        state: 'online',
        hint: '权威状态：present / away',
      }],
      panels: [{
        id: 'presence',
        title: '老大当前状态',
        description: '两个按钮是幂等设置，不是开关翻转。点击会走和 laoda_state_set 相同的校验与审计。',
      }],
      invoke: async (panel, method) => {
        if (panel !== 'presence') throw new Error(`未知面板: ${panel}`);
        if (method === 'get') return readState();
        if (method === 'present') {
          await this.store.setIdempotent({ state: STATE_PRESENT, source: 'panel', reason: 'panel_manual: present' });
          return readState();
        }
        if (method === 'away') {
          await this.store.setIdempotent({ state: STATE_AWAY, source: 'panel', reason: 'panel_manual: away' });
          return readState();
        }
        throw new Error(`未知方法: ${method}`);
      },
    };
  }
}
