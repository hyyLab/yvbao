/**
 * 「大肥鱼的小喇叭」在控制台上的那份声明。
 *
 * 面板不读 describe.json——它读的是 World.webUi(language).config 返回的这组 ConfigGroup
 * （core/types.ts:869 → bot.ts:938-942 汇总 → /api/config 出 schema 与当前值）。
 * 键一律写完整点分路径 worlds.voice-local.*，值从活配置里现读，所以默认值不写在这里——
 * 真默认值在 world.js 的 defaultConfig()。
 *
 * 密钥不在这份声明里：面板上任何一个 string 字段都会给 /api/config 落进
 * config.json，那正是不能放的地方。它只在 .env（BREEZE_API_KEY / MINIMAX_API_KEY）。
 *
 * 音色下拉走 x-options：候选从 WorldDefinition.configOptions(kind, language) 来
 * （kind 见 VOICES_OPTIONS_KIND），当前值不在表里时 WebUI 会补进去，不会写不回。
 * 说明是动态的：webUi(language) 每次面板加载都会调一次，所以描述里的状态永远是当前值。
 */

import { WORLD_ID } from './ids.js';

/** 键前缀。owner 必须是 world:<world id>，否则界面拿不到「重启 World 生效」这个标签。 */
const K = `worlds.${WORLD_ID}`;
const OWNER = `world:${WORLD_ID}`;

/** 音色下拉的 kind。configOptions 认的就是这个字符串。 */
export const VOICES_OPTIONS_KIND = `${WORLD_ID}/voices`;

/**
 * 内置音色表。要加新音色：去 Breeze 后台拿 voc_ 开头的 id，往这里添一行就行。
 * 第一行是默认音色（world.js 的 defaultConfig 也用它）。
 */
export const VOICES = [
  { value: 'voc_u3nxkd5578wc', label: '机灵版（现在用的）' },
  { value: 'voc_b86bfwct4cjn', label: '香农小姐' },
  { value: 'voc_8yud7hz7c9q2', label: '迷糊版（原版默认）' },
];

/** 双语文本：language 只在渲染那一刻决定，键与 owner 不随语言变。 */
function pick(language) {
  const en = language === 'en';
  return (zh, eng) => (en ? eng : zh);
}

/** 密钥状态那一行。只写「已配置 / 未配置」，永远不写值本身。 */
function credentialsLine(t, state) {
  if (!state) return '';
  const keyOn = state.creds?.key === true;
  return t(
    `现在用${state.engineName || '当前引擎'}的密钥${keyOn ? '已配置' : '未配置'}。`
      + '要换就去部署根目录改 .env，这里没有输入框——密钥不能写进 config.json。',
    `Now: the ${state.engineName || 'current'} key is ${keyOn ? 'configured' : 'missing'}. `
      + 'To change it edit .env in the deployment root; there is no input here because keys must not land in config.json.',
  );
}

export function voiceLocalConfigGroups(language = 'zh', state = null) {
  const t = pick(language);
  const creds = credentialsLine(t, state);

  return [
    {
      id: OWNER,
      owner: OWNER,
      schema: {
        type: 'object',
        title: t('大肥鱼的小喇叭', "Whale's Little Speaker"),
        description: t(
          '把一句话合成语音，从这台机器的音箱念出来。不监听气泡、不自动朗读：'
            + '只有被点名时才出声。密钥不在这页，放部署根目录 .env。',
          'Synthesize one line and speak it out loud on this machine. No bubble reading, no auto-speak. '
            + 'Keys are not on this page; they live in the deployment .env.',
        ),
        properties: {
          [`${K}.enabled`]: {
            type: 'boolean',
            title: t('启用', 'Enabled'),
            description: t(
              '关着的时候连密钥都不去问，一个请求也不发。改完要重启这个 World。',
              'While off it does not even look at the key. Restart this World after changing it.',
            ),
            'x-hot': false,
          },

          [`${K}.engine`]: {
            type: 'string',
            title: t('语音引擎', 'Engine'),
            description: joinDesc(
              t(
                'breeze = BreezeBlue 云端；minimax = MiniMax。两家的密钥变量名不同，换引擎要重启。',
                'breeze = BreezeBlue cloud; minimax = MiniMax. Each reads a different key variable, so restart after switching.',
              ),
              creds,
            ),
            enum: ['breeze', 'minimax'],
            'x-hot': false,
          },

          [`${K}.voiceId`]: {
            type: 'string',
            title: t('音色', 'Voice'),
            description: t(
              '下拉里是内置音色；想要别的，把 voc_ 开头的 id 填进下面的「自定义音色」，它优先。',
              'The dropdown lists the built-in voices; for anything else paste a voc_ id into Custom voice below, which wins.',
            ),
            'x-options': VOICES_OPTIONS_KIND,
            'x-hot': false,
          },

          [`${K}.customVoiceId`]: {
            type: 'string',
            title: t('自定义音色', 'Custom voice'),
            description: t(
              '填 voc_ 开头的 id 就用这个，盖过上面的下拉；留空用下拉选的。',
              'A voc_ id here overrides the dropdown; leave empty to use the dropdown.',
            ),
            'x-hot': false,
          },

          [`${K}.play`]: {
            type: 'boolean',
            title: t('合成后播放', 'Play after synthesizing'),
            description: t(
              '开：合成完马上从音箱念出来。关：只存文件不发声（拿路径自己放）。',
              'On: speak it out loud right after synthesizing. Off: save the file only.',
            ),
            'x-hot': false,
          },

          [`${K}.volume`]: {
            type: 'number',
            title: t('音量', 'Volume'),
            description: t('0~1，1 是系统当前音量', '0 to 1; 1 keeps the system volume.'),
            minimum: 0,
            maximum: 1,
            'x-hot': true,
          },

          [`${K}.defaultSpeed`]: {
            type: 'number',
            title: t('默认语速', 'Default speed'),
            description: t(
              '0.5~2，1 是原速。工具调用里给了 speed 就用给的。',
              '0.5 to 2; 1 is native. A speed in the tool call wins.',
            ),
            minimum: 0.5,
            maximum: 2,
            'x-hot': true,
          },

          [`${K}.allowSelfTrigger`]: {
            type: 'boolean',
            title: t('允许 AI 主动发语音', 'Allow the AI to speak on its own'),
            description: t(
              '开：它想用嘴说的时候可以自己决定。关：只有你明确要求才发。改的是给模型看的工具说明，要重启这个 World 才换。',
              'On: it may decide to speak on its own. Off: only when you ask. This changes the tool description the model sees, so restart this World.',
            ),
            'x-hot': false,
          },

          [`${K}.maxTextChars`]: {
            type: 'integer',
            title: t('单句字数上限', 'Max characters per line'),
            description: t('超了就报 text-too-long，不截断。', 'Longer than this reports text-too-long; no trimming.'),
            minimum: 20,
            maximum: 2000,
            'x-hot': true,
          },

          [`${K}.dailyLimit`]: {
            type: 'integer',
            title: t('每日次数上限', 'Daily call limit'),
            description: t('按本地日期算，跨重启读回来。合成照样花钱，local 也算。', 'Local date, survives restarts. Synthesis costs credits even when not played.'),
            minimum: 1,
            maximum: 1000,
            'x-hot': true,
          },

          [`${K}.keepFiles`]: {
            type: 'integer',
            title: t('保留文件数', 'Files to keep'),
            description: t('输出目录里最多留几个 wav，多了从最旧的删。', 'Keep at most this many wav files in the output directory; oldest goes first.'),
            minimum: 5,
            maximum: 500,
            'x-hot': true,
          },

          [`${K}.synthTimeoutMs`]: {
            type: 'integer',
            title: t('合成超时(ms)', 'Synthesis timeout (ms)'),
            description: t('超了就报 synth-timeout，不重试。', 'Reports synth-timeout; no retry.'),
            minimum: 5000,
            maximum: 300000,
            'x-suffix': 'ms',
            'x-hot': true,
          },

          [`${K}.outDir`]: {
            type: 'string',
            title: t('输出目录', 'Output directory'),
            description: t(
              'wav 落哪。留空用 data/voice-local/。要填就填绝对路径。',
              'Where the wav files land. Empty means data/voice-local/. Absolute path if you fill it in.',
            ),
            'x-hot': false,
          },

          [`${K}.breezeKeyEnv`]: {
            type: 'string',
            title: t('Breeze 密钥变量名', 'Breeze key variable'),
            description: t('.env 里的变量名，默认 BREEZE_API_KEY。', 'The variable name in .env; BREEZE_API_KEY by default.'),
            'x-hot': false,
          },

          [`${K}.breezeBaseUrl`]: {
            type: 'string',
            title: t('Breeze 接口地址', 'Breeze base URL'),
            description: t('留空用官方地址。一般不用动。', 'Empty uses the official endpoint. Leave it alone, usually.'),
            'x-hot': false,
          },

          [`${K}.minimaxKeyEnv`]: {
            type: 'string',
            title: t('MiniMax 密钥变量名', 'MiniMax key variable'),
            description: t('.env 里的变量名，默认 MINIMAX_API_KEY。', 'The variable name in .env; MINIMAX_API_KEY by default.'),
            'x-hot': false,
          },

          [`${K}.minimaxVoiceId`]: {
            type: 'string',
            title: t('MiniMax 音色', 'MiniMax voice'),
            description: t('engine 是 minimax 时才用，比如 female-shaonv。', 'Only used when the engine is minimax, e.g. female-shaonv.'),
            'x-hot': false,
          },

          [`${K}.minimaxModel`]: {
            type: 'string',
            title: t('MiniMax 模型', 'MiniMax model'),
            description: t('speech-02-turbo / speech-02-hd 这类。', 'speech-02-turbo / speech-02-hd and the like.'),
            'x-hot': false,
          },

          [`${K}.minimaxEndpoint`]: {
            type: 'string',
            title: t('MiniMax 线路', 'MiniMax endpoint'),
            description: t('cn 或 io。', 'cn or io.'),
            enum: ['cn', 'io'],
            'x-hot': false,
          },
        },
      },
    },
  ];
}

function joinDesc(...parts) {
  return parts.filter(Boolean).join(' ');
}

export { OWNER as VOICE_LOCAL_CONFIG_OWNER, K as VOICE_LOCAL_CONFIG_PREFIX };
