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
- project-flow 废弃/降级,主控决策 + mcflow 账本 + dispatch 派活(元宝/Grok/GLM/GPT-R2/Gemini 一致)
- mc_env_verify 自动回滚越权,应拆出 mc_env_restore
- away ≠ 自动授权,在场状态只影响通知渠道
- mc_list 并入 mc_read;Telegram 四发送工具保留;voice_say 不拆

### 桌面文件
- `C:\Users\Haoyuan\Desktop\forgoogle-review-prompt.txt` — 全量拼合 TXT(important+gpt1+gpt2+sage+yuanbao+gork+glm,12 万字),已传给 Gemini。

### 待办
- Gemini 第二轮意见老大已拿到(剪贴板),已汇报要点。
- 等老大拍板:project-flow 退役?mcflow 唯一账本?事件正文只准客观事实?
- 老大拍板后可能要汇总最终方案清单(之前让我蒸馏三份意见时被叫停,现在材料更全了)。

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
