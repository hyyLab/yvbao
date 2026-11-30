/**
 * 配置段与文案。
 *
 * 段名是 `config.json` 的 `worlds.telegram-bot`。
 * bot token 与同步游标不在配置里：放在部署数据目录的 telegram-bot/ 下。
 * 网络走 Node 原生 fetch，跟随 Coopanion 的 --use-env-proxy（本地代理），无需额外配置项。
 */
export const ID = 'telegram-bot';
export const LABEL = 'Telegram 机器人';

export const EVENT_MESSAGE = 'telegram-bot.message';

export const DEFAULTS = Object.freeze({
  enabled: false,
  /** 默认发送目标 chat_id；留空 = 发给最近一条入站消息的会话。 */
  chatId: '',
});

const ZH = {
  label: LABEL,
  lamp: 'Telegram',
  connected: '已连接',
  unbound: '未绑定',
  connecting: '连接中',
  error: '连接异常',
  hintReady: (who) => (who ? `Telegram：${who}` : 'Telegram：已连接'),
  hintUnbound: '在「Telegram 绑定」面板填 Bot Token',
  panelTitle: 'Telegram 绑定',
  panelDesc: '填 @BotFather 给你的 Bot Token，验证后即可收发消息。',
  promptTitle: '提示词',
  badgeAccount: '账号',
  badgeLast: '最近消息',
  badgeState: '状态',
  config: {
    title: 'Telegram 机器人',
    description: '通过 Telegram Bot API 收发文字、图片和文件。Token 在「Telegram 绑定」面板填写，不写进配置。',
    enabled: '启用 Telegram 机器人',
    enabledDesc: '打开后挂载本 World，并用已保存的 Bot Token 连接。',
    chatId: '默认会话 chat_id',
    chatIdDesc: '主动发送时的目标会话 id；留空则发给最近一条入站消息的会话。数字或 @频道名。',
  },
};

const EN = {
  label: 'Telegram Bot',
  lamp: 'Telegram',
  connected: 'connected',
  unbound: 'not bound',
  connecting: 'connecting',
  error: 'error',
  hintReady: (who) => (who ? `Telegram: ${who}` : 'Telegram: connected'),
  hintUnbound: 'Enter the Bot Token in the Telegram binding panel',
  panelTitle: 'Telegram binding',
  panelDesc: 'Paste the Bot Token from @BotFather, verify, then send and receive messages.',
  promptTitle: 'Prompt',
  badgeAccount: 'Account',
  badgeLast: 'Last message',
  badgeState: 'State',
  config: {
    title: 'Telegram Bot',
    description: 'Send and receive text, photos and files over the Telegram Bot API. The token is set in the binding panel, not in config.',
    enabled: 'Enable Telegram Bot',
    enabledDesc: 'Mount this World and connect with the saved Bot Token.',
    chatId: 'Default chat_id',
    chatIdDesc: 'Target chat for proactive sends; leave empty to use the last inbound chat. A number or @channel.',
  },
};

export function text(language = 'zh') {
  return language === 'en' ? EN : ZH;
}

export function configGroup(language = 'zh') {
  const t = text(language).config;
  const K = `worlds.${ID}`;
  return {
    id: `world:${ID}`,
    owner: `world:${ID}`,
    schema: {
      type: 'object',
      title: t.title,
      description: t.description,
      properties: {
        [`${K}.enabled`]: {
          type: 'boolean',
          title: t.enabled,
          description: t.enabledDesc,
          'x-hot': true,
        },
        [`${K}.chatId`]: {
          type: 'string',
          title: t.chatId,
          description: t.chatIdDesc,
          'x-hot': true,
        },
      },
    },
  };
}
