/**
 * 错误分类。一次调用只回一条，class 写清楚，不糊成一句「失败了」。
 *
 * 每条都带 class / message / 中文 short，工具回执里直接给 short，
 * 调用方（模型）能照着 short 判断下一步，不用猜。
 */

export const CLASS = Object.freeze({
  NOT_CONFIGURED: 'not-configured',
  TEXT_EMPTY: 'text-empty',
  TEXT_TOO_LONG: 'text-too-long',
  BAD_TARGET: 'bad-target',
  GROUP_NOT_ALLOWED: 'group-not-allowed',
  DAILY_LIMIT: 'daily-limit',
  SYNTH_NO_KEY: 'synth-no-key',
  SYNTH_AUTH: 'synth-auth',
  SYNTH_RATE_LIMIT: 'synth-rate-limit',
  SYNTH_TIMEOUT: 'synth-timeout',
  SYNTH_NETWORK: 'synth-network',
  SYNTH_BAD_AUDIO: 'synth-bad-audio',
  SYNTH_FAILED: 'synth-failed',
  STORE_WRITE: 'store-write',
  SEND_CONNECT: 'send-connect',
  SEND_HTTP: 'send-http',
  SEND_RETCODE: 'send-retcode',
  SEND_TIMEOUT: 'send-timeout',
  /** WebSocket 那条路（协议端只暴露 WS 时走它）。 */
  SEND_WS_CONNECT: 'send-ws-connect',
  SEND_WS_AUTH: 'send-ws-auth',
  SEND_WS_TIMEOUT: 'send-ws-timeout',
  SEND_WS_RETCODE: 'send-ws-retcode',
  SEND_NO_ROUTE: 'send-no-route',
});

/** 一句话中文说明。失败时把这里面那句原样回给调用方。 */
const SHORT = {
  [CLASS.NOT_CONFIGURED]: '没配好：缺引擎或语音 ID，或者 key 没写进 .env。',
  [CLASS.TEXT_EMPTY]: '没给文本，什么都没做。',
  [CLASS.TEXT_TOO_LONG]: '文本太长，超过了配置的字数上限。',
  [CLASS.BAD_TARGET]: '目标格式不对：要 private:<QQ>、group:<群号> 或 local。',
  [CLASS.GROUP_NOT_ALLOWED]: '这个群不在白名单里，没发。',
  [CLASS.DAILY_LIMIT]: '今天的调用次数已经到顶了。',
  [CLASS.SYNTH_NO_KEY]: '引擎说没有 key（检查 .env 里的变量名对不对）。',
  [CLASS.SYNTH_AUTH]: '引擎鉴权没过：key 不对或者没开通这个音色。',
  [CLASS.SYNTH_RATE_LIMIT]: '引擎限流了，等一会儿再试。',
  [CLASS.SYNTH_TIMEOUT]: '合成超时，没拿到音频。',
  [CLASS.SYNTH_NETWORK]: '连不上引擎（网络或代理问题）。',
  [CLASS.SYNTH_BAD_AUDIO]: '引擎回的东西不是可播放的 WAV。',
  [CLASS.SYNTH_FAILED]: '合成失败。',
  [CLASS.STORE_WRITE]: '音频存不下来（目录写不了或磁盘满）。',
  [CLASS.SEND_CONNECT]: '连不上本地 OneBot。',
  [CLASS.SEND_HTTP]: 'OneBot 回了非 2xx。',
  [CLASS.SEND_RETCODE]: 'OneBot 拒了这次发送。',
  [CLASS.SEND_TIMEOUT]: '发送超时，不知道有没有发出去。',
  [CLASS.SEND_WS_CONNECT]: '连不上协议端的 WebSocket。',
  [CLASS.SEND_WS_AUTH]: '协议端的 WebSocket 不认这个 token。',
  [CLASS.SEND_WS_TIMEOUT]: 'WebSocket 发出去后没等到回执。',
  [CLASS.SEND_WS_RETCODE]: '协议端在 WebSocket 上拒了这次发送。',
  [CLASS.SEND_NO_ROUTE]: '没有可用的发送通道：WS 和 HTTP 都没配通，去面板手填。',
};

/** 造一条分类错误。detail 只放不会含密钥的内容。 */
export function fail(cls, detail = '') {
  const e = new Error(SHORT[cls] ?? '失败了。');
  e.cls = cls;
  e.detail = String(detail ?? '');
  return e;
}

/** 把任意异常归到某个 class（引擎/发送层自己分不清时的兜底）。 */
export function classify(err, fallback) {
  return err?.cls ?? fallback;
}
