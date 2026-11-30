# 2026-11-30 下午进行中事项

## 1. yvbao 设计评审(第二轮,进行中)

### 仓库状态
- **yvbao**(私有,带分支):https://github.com/hyyLab/yvbao,分支 **feat/design-review**,本地 clone 在 `F:\tmp-astock-verify\yvbao`,当前 HEAD = 0c1fe24。
- **forgoogle**(公开镜像,给 Gemini 看):https://github.com/hyyLab/forgoogle,main 分支,与 yvbao feat/design-review 同步(0c1fe24)。
- docs/ 下 7 份意见文件(无扩展名):`important`(最重要设计理念,判断准绳)、`gpt1`、`gpt2`、`sage`(仲裁)、`yuanbao`、`gork`(Grok,原 grok.md 改名)、`glm`。
- 注意:`docs/important` 由 `docs/重要imporant设计思路指导` 改名而来;老大说 important 相关提交**只推 forgoogle**,但后来 GLM 那次两边都推了,当前两边一致。
- forgoogle 仓库是老大手动创建的(本地 GitHub token 权限不够,建仓库 403)。

### 已收到的意见(全部存在 `F:\pet\Coopanion\data\home\companion\workspace\tmp\`)
- `gpt1-prompt-layer.txt` — GPT-A 提示词层重构(四层结构,9 条改动)
- `gpt2-tool-granularity.txt` — GPT-B 工具粒度审计(project_tick 拆六、describe.json 单一源)
- `yuanbao-cross-check.txt` — 元宝交叉验证(根因是指针断裂、project-flow 应降级、8 条漏项)
- `glm-review.txt` — GLM 独立审阅(第五份,反对协议层)
- `gpt-round2-review.txt` — GPT 第二轮(以 important 为准绳;project-flow 应废弃而非拆六;away≠自动授权;mc_env_verify 自动回滚越权;留三个决定给老大拍板)
- `gemini-round2-review.txt` — Gemini 第二轮(思维链为主;核心观点:Cortico 是自主人格架构,别把它硬塞成「六本 SOP 的编程项目经理」;反对 GLM 第五层协议指针;真相源是 world.js 的 TOOL_DECLS 数组,describe.json 应自动生成;反对 project_tick 六拆;赞成废弃 project-flow;Persona/Memory 边界:禁止 persona/ 写实例专属细节)

### 第二轮共识(各家的重叠判断)
- project-flow 降级为默认关闭的 Fallback,主控决策 + mcflow 账本 + dispatch 派活(已定案实施)
- ~~mc_env_verify 自动回滚越权~~ → **第三轮更正**：已先声明后告知、属合规范例，保留自动回滚
- away ≠ 自动授权,在场状态只影响通知渠道
- mc_list 并入 mc_read;Telegram 四发送工具保留;voice_say 不拆

### 桌面文件
- `C:\Users\Haoyuan\Desktop\forgoogle-review-prompt.txt` — 全量拼合 TXT(important+gpt1+gpt2+sage+yuanbao+gork+glm,12 万字),已传给 Gemini。

### 待办
- Gemini 第二轮意见老大已拿到(剪贴板),已汇报要点。
- ~~等老大拍板:project-flow 退役?mcflow 唯一账本?事件正文只准客观事实?~~ → **已拍板并实施**：project-flow 降级默认关 Fallback、mcflow 唯一账本、事件只给客观事实、dispatch World 新建。见 `notes/main-controller-manual.md`。

## 2. Coopanion 0.2.21→0.2.25 cherry-pick(暂停,等设计讨论完)
- 清单在 `tmp/coopanion-0.2.25-cherry-pick-list.md`。
- 老大拍板:先搬 A(8149d96 交接 bug)+ B(5210501 交接压不下只再试一次)。
- 已试 cherry-pick 8149d96 到 F:\Coopanion 新分支 feat/handoff-fixes,**失败已 abort**,原因:该 commit 顺带把 vendor/cortico 子模块升到 67546e1,而本地装的 0.2.21 带的是 0.2.16(9569f55),A 依赖的新钩子方法在 67546e1 里。
- 本地安装版 build/cortico 的 Cormini 已有 handoffFellShort/compactListingAt/handoffUnreachable(B 的核心状态机),缺的只是钩子方法 + Coo 的 core/persona.ts 对应改动。
- GPT 已给意见:顺序 D(只移植 seed.ts 删自动改写)→ C 前置(f7f2cc7→64e1987)→ C → 重叠 cap → A → B → E(逐项)。

## 3. 其他已完成(今天)
- agent-mailbox 生产修复已 push:401d90b(代码)+6364958(README),分支 feat/panel-v0.6。
- 本地 7 个插件全部进了 yvbao 仓库(feat/design-review)。
- Coopanion upstream 0216a01(附件每次全发)与本地「每请求最多两张图」帽子不冲突但要重新叠加。

## 环境备忘
- dispatch_task.py 用法见 notes/panel-dispatch-quickstart.md;--available 先看谁在线。
- F:\Coopanion 当前在 main 分支(feat/handoff-fixes 已 abort)。
- 派活收集输出有编码坑:管道会变乱码,必须 `[System.IO.File]::WriteAllText(..., UTF8)` 落盘再读。
- 老大在等第二轮意见全部到齐后拍板,不要自己先动手改插件/提示词。
## 3. Coopanion 交接修复 cherry-pick(2026-11-30 完成,差点翻车)
- 目标:把上游 A(8149d96 第一次交接后不再交接)+ B(5210501 交接压不下只再试一次)搬进本地 0.2.21。
- 仓库侧 F:\Coopanion 分支 feat/handoff-fixes-a:54f894da(A)+ 981a65d5(B,vendor 前置 ceb34f5/073da11),已完成。
- 运行环境 F:\pet\Coopanion\resources\app:vendor 4 文件直接拷贝;loop.ts 因本地有内容审核重试等改动,openingTokens 改动手工织入(4 个 noteOpening 调用点);core/persona.ts 手工改成 openingNotice/worldLifecycleNotice/deliveryNotice 可覆写方法版。
- **教训**:打完补丁没跑语法检查就重启,两处语法错误(JSDoc `*/` 提前、onDelivery 少闭合括号)导致核心进程反复崩溃,18:32 由小弟(另一个 agent)修复并验证。以后改完必须先 esbuild/tsc 语法检查再重启。
- 备份:所有被改文件都有 .bak-20261130。

## 4. yvbao 设计评审第三轮(2026-11-30 18:35 进行中)
- GPT 复核了文件清单,指出:mc_render_panel 远程分支已有(清单重复项)、notify_route 的 priority 参数未使用、JUDGES 改返回结构要核对所有消费方、describe-export 漂移 WARNING→FAILURE 影响所有扩展需单独审查。
- GPT 要求上传运行时文件核实「实际跑的是哪套代码」。已上传 commit 03a9554(推到 yvbao feat/design-review,ls-remote 验证过):脱敏 config.json(无真实 token)、mcflow 主目录+node_modules 两份实体副本、extensions package.json+pnpm-lock、workspace/todo.md。
- 核对过 ENV_PROMPT、voice world.js、mcflow 源码与仓库版本完全一致(hash 相同),无漂移。
- **下一步**:把 GPT 第三轮意见(剪贴板里那份 12375 字的清单复核)存档,等 GPT 基于新上传文件出第三轮意见;老大拍板 project-flow 退役/mcflow 唯一账本等三件事。
- 剪贴板里的 GPT 清单复核全文存在 `tmp/gpt-round3-checklist-review.txt`(如未存,让老大再复制一次)。

## 5. A+B 补丁第二处崩溃修复(2026-11-30 18:40 完成)
- 18:37 主循环崩溃:TypeError: Cannot read properties of undefined (reading 'type'),栈在 tokens.ts estimateMessagesTokens ← core.ts estimateTokens ← loop.ts estimateTools。
- 根因:织 openingTokens 补丁时,estimateTools 误用了 this.d.context.estimateTokens(会读 item.type),而工具表条目没有 type 字段。仓库版是 estimateTokens(JSON.stringify(toolDefs))。
- 修复:loop.ts estimateTools 改回 JSON.stringify 版 + 补 import estimateTokens;esbuild 语法检查通过;POST /api/run/restart 重启验证,18:40:39 干净启动无报错。
- 备份:loop.ts.bak-20261130-2。

## 6. 待办:137.180 PG 密码轮换(2026-11-30 挂起)
- astock-pg 容器密码 astock_dev 已随 commit 151d0e6 进入公开仓库(yvbao/forgoogle)历史,内网 IP/主机名/SSH 私钥路径也在,老大说内网热点无所谓,但 PG 密码要换。
- 137.180 当前关机。开机后:ALTER USER 换密码 → 更新本地连接配置(docker/环境变量) → 顺手更新 remote-node-137-180.md。
- 终极方案清单(C:\Users\Haoyuan\CodeBuddy\20261126231036\终极方案-改动文件清单.md)已评估:总体合理;OCR 直读 projects.sqlite3、project-flow 直读 laoda-state.json 均属实;但 F:\pet\coopanion-source-upload 路径不存在,清单该条事实有误。等老大拍板后再动手。

## 7. yvbao 设计评审第三轮意见汇总(2026-11-30 19:07,全部存档)
- 三份 GPT 意见已存 tmp/:
  - `gpt-round3-review.txt`(5603 字,资料核验:mcflow describe.json 漂移属实——主目录 12 工具缺 mc_render_panel、node_modules 只有 7;pnpm-lock 缺 mcflow importer;config 里 project-flow.enabled=true;voice played=false 也说「念出来了」)
  - `gpt-round3-checklist-v2.txt`(6723 字,清单复核:顺序通过可开工;config.json 是重点——7 个 World 全 enabled、OCR 每 60s 跨库读、judges 关键词活着、本机绝对路径在公开仓库;describe-export.ts 不改,框架改动降为 0,改用 scripts/audit.mjs;新增约 13 建/30 改)
  - `gpt-round3-ai-review.txt`(16655 字,chatgpt-edge 正式审查:有条件通过,4 阻塞项)
  - `gpt-round3-ai-review-2.txt`(8246 字,chatgpt-chrome 审查:方向认可,同样 4 阻塞项)
- **两份 GPT 一致的 4 个阻塞项**(开工前必须补进清单):
  1. OCR 每跳必推心跳要覆盖所有分支(captureText=true 时推 ocr.observed 而非心跳;allow=false 直接 return 不推)
  2. project-flow Fallback 关自动不能只改配置:#tick 一进来就跑 retryPendingPushes;project_tick 手动调用仍可推进;要运行时硬开关
  3. projects.sqlite3→mcflow.sqlite3 结构差异大(状态/字段都不同),要独立迁移脚本+字段映射+对账+写入权切换
  4. Telegram 定时任务要存执行结果(改 scheduler.js+store.js;sent 必须带真实 chat_id/message_id)
- 其他要点:laoda-state 的 TOOL_DECLS 没 export,definition.js 复用前要先导出;mcflow 实体副本的安装/同步机制要查清;notify_route.priority 语义等老大定;PG 密码轮换等 137.180 开机(见第 6 节)。
- 元宝任务 wk-yuanbao-1796025990052 仍 RUNNING(worker 超时,网页可能在生成);两个 GPT 回复已 REVIEW 在库:chatgpt-edge「Prompt Layer 重构方案」11139 字、chatgpt-chrome「工具设计审查报告」10234 字。
- **下一步**:等老大拍板后,把 4 个阻塞项补进终极方案清单形成最终实施版,再派工。
