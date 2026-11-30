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

## 8. 老大三条现场规矩(2026-11-30 20:43-20:45,Telegram 口述)→ 已移入 ToNextMe.md「老大现场规矩」一节


## 9. 终极方案推送与验收进行中(2026-11-30 20:00-21:00)
- CodeBuddy 已完成终极方案施工:4 阻塞项+两定案+A/B/D/E/F/H 全落地,重启验证通过(全部 World 正常,含新 dispatch World)。迁移脚本已 --apply(1/7/22→3/17/84),DEPRECATED.md 已建。
- workspace 仓库本地分支 feat/ultimate-plan-v1:commit 1472212(插件改动 158 文件:ocr 2、project-flow world.js、telegram 2、laoda 3、mcflow、新建 dispatch World 6 文件、config.json 已脱敏本机路径 F:\pet\→<COOPANION_HOME>)+ 后续 ToNextMe 瘦身 commit。
- 远端已有:backup/design-review-round3(旧版 03a9554 备份)、review-ultimate-plan(纯手册 8 文件 554d64b)。**feat/ultimate-plan-v1 还没推上去**——后台独立进程在传(3 个 git 进程),下个心跳 `git ls-remote origin feat/ultimate-plan-v1` 查,有结果报老大,然后派两个 GPT(chatgpt-edge + chatgpt-chrome)核验。
- ToNextMe 已瘦身 132→49 行(现场规矩+加载表+10 条高频坑),44 条详细避坑移到 notes/pitfalls-detailed.md。
- 待办:①推送完成后派 GPT 核验 ②PG 密码 astock_dev 轮换(等 137.180 开机)③audit SKIP 3 个 World 的门禁缺口。
- 老大现场规矩已进 ToNextMe:报错自修上限 2 次、失败别连试、sh 不拉长超时(Start-Process 不带 -Wait)。

## 10. CodeBuddy 修复单进行中 + 今日收尾(2026-11-30 21:00-21:26)
- **推送已解决**:GPT 核验 FAIL 的根因之一是 config.json 被提交成 0 字节(脱敏脚本写空了工作区副本),已修复并推 25fa956 到 codebuddy-ultimate-plan 分支(20 文件干净分支,无历史,大文件不带)。旧分支 backup/design-review-round3 在远端。
- **两份 GPT 核验报告都 FAIL**(内容已读,一份 collect 收的、一份老大贴剪切板),一致问题:①dispatch World 三工具没 await Promise+send-only/waitSec 死代码;②project_confirm 绕过 fallbackEnabled 门控+工具描述仍写「心跳唤醒」;③Telegram 定时任务完成即删记录查不到 outcome;④OCR listener 内部残留 action/taskId;⑤verify 工具缺路径越界保护/权限标签错。好的方面:OCR 心跳先推后 OCR、laoda-state 单源、mcflow 13 项声明、即时发送回执。
- **修复单已从桌面端 CodeBuddy 发出**(21:21,剪贴板粘贴+Enter,窗口标题「Agents」,进程 CodeBuddy CN,alt+enter 可唤出)。5 项修复+语法检查+重启验证+推 commit 到 codebuddy-ultimate-plan。**下个心跳查它干完没**:看桌面端正方形消失/回复出现,或 git log 看 codebuddy-ultimate-plan 有没有新 commit。
- **harvest 已修**:F:\tools\panel\agent-mailbox\panel\dispatch_task.py 的 4 处 `import panel.cdp_read` 改成 `_load_panel_module()` 按文件路径加载(绕开 site-packages 里 HoloViz 的同名 panel 库遮蔽)。workspace/tools/dispatch_task.py 是旧副本未同步。
- **待办**:①CodeBuddy 修复单验收;②quickstart 瘦身重写(154→~60 行,工具优先命令行后备,低频内容移 detailed);③PG 密码轮换(等 137.180);④audit SKIP 3 World 门禁缺口;⑤workspace/tools/dispatch_task.py 同步修法。
- **新学**:桌面端派活=点输入框+剪贴板 ctrl+v+Enter(别用命令行,会读不全);quickstart 必须读全(6.6 桌面端坐标节);工具说明在 describe.json。

## 11. 抢占完成 + 今日收尾(2026-11-30 22:00-22:10)
- **五项修复+两个小尾巴全部完成并推送**:codebuddy-ultimate-plan 分支最新 commit b0f0f73。链路:219c346(五项修复+密钥抹除)→ f1f9c87(project_confirm 描述+#refs ok 透传)→ 715574d(laoda_state 渠道规则描述)→ b0f0f73(telegram 抢占)。
- **telegram 抢占已实现**(CodeBuddy 桌面端做的,我验收通过):两处入站 pushEvent 的 trigger 从 debounce 改成 interrupt,参考桌宠语音打断机制(Core 层 loop.interruptCurrentRound:已外化输出保留、未外化取消、新事件不丢)。改了 world.js/definition.js/describe.json/ENV_PROMPT.md 4 个文件。**待重启 Coopanion 生效,重启后让老大连发几条 TG 消息测试**。
- **laoda_state 描述已改**:加了「老大在哪个渠道发消息就在哪个渠道回复,availability 辅助判断,不要只按 present/away 死板决定渠道」——起因是老大在 TG 聊天时我按 present 只发气泡不发 TG。
- **推送插曲**:GitHub 密钥扫描拦了 handoff 里的 ghp_ token,抹掉重做提交;顺手把 petdiary/private/(百度网盘 cookie+私密日记)从 git 拿掉(文件还在本地)。
- **待办**:①重启验证 telegram 抢占;②插件瘦身:删 project-flow(已 DEPRECATED+门控关着),mc-flow 接管,laoda_state 保留(它是 away 自动跑/present 问你的模式开关);③quickstart 瘦身重写(154→~60 行,工具优先命令行后备);④workspace/tools/dispatch_task.py 同步 _load_panel_module 修法;⑤PG 密码轮换(等 137.180);⑥audit SKIP 3 World 门禁缺口。
- **今日教训(已写进 ToNextMe)**:quickstart 读全、桌面端派活(点输入框+ctrl+v+Enter)、禁止 -wait、任务书写全(GPT literal 执行)、有问题找老大别硬扛、工具回执读全(availability)、密钥不进笔记。

## 12. 重启验证抢占(2026-11-30 22:10-22:12)
- **重启方法已找到并执行**:notes/system/2026-11-29-coopanion-tray-restart.md 里老大记的两条路——①托盘右键「重新启动」(CoreHost.restart());②POST http://127.0.0.1:17788/api/run/restart(写 .restart-request + cortico:restart IPC)。我用②重启成功,telegram 抢占(trigger: interrupt)应已生效。
- **教训**:找重启方法时先满硬盘搜脚本绕了一圈,应该先 grep 笔记——老大早把方法记在 notes/system/ 里了。开局找方法:先 grep notes/ 再动手。
- **下一步**:让老大连发几条 TG 消息验证抢占(新消息应立即打断旧轮);验证通过后今晚收工。
