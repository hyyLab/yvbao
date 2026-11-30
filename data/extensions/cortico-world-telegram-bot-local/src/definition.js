/**
 * WorldDefinition：默认配置、预检、实例工厂和自描述。
 */
import { DEFAULTS, EVENT_MESSAGE, ID, LABEL } from './config.js';
import { TELEGRAM_TOOL_DECLS, TelegramWorld } from './world.js';

const TOOL_SUMMARIES = {
  telegram_send: {
    zh: '发 Telegram 文字给最近会话或指定 chat_id。',
    en: 'Send Telegram text to the last chat or an explicit chat_id.',
  },
  telegram_photo: {
    zh: '发 Telegram 图片（本地路径、URL 或 file_id）。',
    en: 'Send a Telegram photo (local path, URL or file_id).',
  },
  telegram_file: {
    zh: '发 Telegram 文件（本地路径上传）。',
    en: 'Send a Telegram document from a local path.',
  },
  telegram_voice: {
    zh: '文字→Breeze 合成语音发语音消息，或直接发本地音频/file_id。',
    en: 'Text-to-speech via Breeze as a voice note, or send an existing audio file/file_id.',
  },
  telegram_answer_callback: {
    zh: '回答内联键盘回调，消掉转圈。',
    en: 'Answer an inline-keyboard callback to stop the spinner.',
  },
  telegram_status: {
    zh: '查看 Telegram Bot 连接、账号、定时任务和错误。',
    en: 'Show the Telegram Bot connection, account, scheduled jobs and errors.',
  },
  telegram_events: {
    zh: '按类型和时间查已归档的 Telegram 事件（含按钮回调）。',
    en: 'Read archived Telegram events (including keyboard callbacks).',
  },
  telegram_schedule_list: {
    zh: '列出待发送的定时任务。',
    en: 'List pending scheduled messages.',
  },
  telegram_schedule_cancel: {
    zh: '按 id 取消定时任务。',
    en: 'Cancel a scheduled message by id.',
  },
};

function describeTools(decls) {
  return decls.map(({ name, description, parameters, tags }) => ({
    name,
    description,
    parameters,
    tags,
    summary: TOOL_SUMMARIES[name],
  }));
}

export const telegramDefinition = {
  id: ID,
  label: LABEL,
  defaults: () => structuredClone(DEFAULTS),
  preflight: () => {
    if (typeof fetch !== 'function') throw new Error('Telegram 机器人需要 Node 22+ 的 fetch。');
    if (typeof structuredClone !== 'function') {
      throw new Error('Telegram 机器人需要 Node 22+ 的 structuredClone。');
    }
  },
  create: (ctx) => new TelegramWorld({
    cfg: ctx.cfg,
    dataDir: ctx.dataDir,
    timezone: ctx.timezone,
  }),
  describe: {
    tools: describeTools(TELEGRAM_TOOL_DECLS),
    events: [
      {
        type: EVENT_MESSAGE,
        description: {
          zh: '一条 Telegram 消息；正文是可读的一行，meta.raw 是原始更新。',
          en: 'A Telegram message; text is a readable line and meta.raw is the original update.',
        },
        trigger: 'interrupt',
      },
    ],
  },
};

export default telegramDefinition;
