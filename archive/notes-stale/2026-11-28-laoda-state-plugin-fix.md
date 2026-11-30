# 2026-11-28 晚:laoda-state 插件未加载排查与修复

## 现象
- 19:00 前后 Coopanion 重启后,`laoda-state` 插件没被 core 加载:
  - core.log 里没有 `[laoda-state] 状态插件已启动`,也没有 `World 已启动: laoda-state`
  - `data/home/companion/laoda-state/laoda-state.json` 未生成
- 但文件层面全部正常:src 5 个 js 语法 OK、describe.json OK、node_modules junction OK、config.json `worlds.laoda-state.enabled=true`、world-owners.json 有登记、node 直接 import 定义成功。

## 根因
core 的 `WorldAssembly`(resources/app/build/cortico/src/world.ts ~229 行)要求 **World 实例的 `id` 属性必须等于定义的 `id`**,不一致就进 missing、静默不挂载。
- `LaodaStateWorld` 类(world.js)没写 `id` 属性 → `instance.id === undefined` → 不挂载。
- 对照:ocr 插件 world.ts 有 `readonly id = WORLD_ID`,所以能加载。

## 修复(19:17,已落地)
`F:\pet\Coopanion\data\extensions\cortico-world-laoda-state-local\src\world.js` 的 `export class LaodaStateWorld {` 后加了两行:
```js
  id = ID;
  label = LABEL;
```
验证:`node -e` import 后 `instance.id === 'laoda-state'` 与定义一致,`node --check` 通过,文件无 BOM(2F 2A 2A)。

## 待办
- ~~重启 Coopanion 后验证~~ → **已全部通过(19:18–19:20)**:
  1. core.log 19:18:55 与 19:20:04 两次出现 `World 已启动: laoda-state` 和 `[laoda-state] 状态插件已启动`
  2. 状态文件生成于 `data/home/companion/data/laoda-state/laoda-state.json`(注意实际路径带 data/),默认 present,version 1
  3. 面板状态灯从红变绿(老大 19:20 确认「变了变了」)
  4. laoda_state / laoda_state_set / notify_route 工具均可调用
- 心跳调度(ocr heartbeat.js)本身工作正常:19:00 的 ocr-heartbeat.json 快照已生成,18:52 的「有结果待收 → --collect wk-grok-...」事件就是它推的。

## 顺带记录
- 18:52 收到 Grok 迟到评审(wk-grok-1795858887915),结论「砍掉独立状态插件」——该方案已落地且运行,评审过时,不采纳;两条参考价值已记进 notes/laoda-status.md。
- 聊天军师业务(微信新认识女生)19:17 暂停,老大说先干正事;话术要点:她发「样样通样样松」自贬→我们夸→她问「你会什么」→我们还没回。下次接着聊。
