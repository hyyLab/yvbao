/**
 * 只放一个常量，单独成文件是为了断开循环引用：
 * world.js 要 config-group.js 的配置组，config-group.js 要 world id，
 * 两边互相 import 会让其中一边在初始化前读到 undefined。
 */

export const WORLD_ID = 'voice-local';
