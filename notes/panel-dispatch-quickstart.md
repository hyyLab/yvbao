# 派活速查 v0.8（0 上下文可用）

> [voice] 语音转写常有同音错字（如「刀坎」=Docker）。听到 [voice] 事件时按谐音理解，拿不准的跟老大确认，别当字面意思执行。
>
> 派活流程/思路/交接：单独一份 `notes/dispatch-workflow.md`（2026-11-28 04:19 老大定稿），派活前先读它。
>
> 调度道理（老大 11-29 凌晨定调，每次必读）：`notes/laoda-on-dispatch.md`——能力为主流程为辅、临时工/正式工分类、给主控状态+信号留判断空间、判定只信硬证据。
>
> 向老大汇报的口径（2026-11-28 定）：不讲技术细节，讲「翻译后的数据/结论」——即这件事对老大意味着什么，用高中数学水平打比方。技术分歧主控直接裁决并说明理由，不反复请示。
>
> 汇报渠道（2026-11-28 定）：先调 `laoda_state` 读权威状态。`present` → 有实质变化才用气泡；`away` → 不弹气泡，走 Telegram。敏感内容不外发 Telegram。详见宪法「做事」与 PARTNER.md。
>
> 项目/派活（2026-11-30 定案）：派活走 `dispatch_run/status/collect/harvest` + `verify_*`（只给事实，主控自己排顺序）；项目记账走 `mc-flow`（`mc_read`/`mc_step`/`mc_event`/租约），换 session 靠账本恢复。旧 `project-flow` 默认关闭，非日常流程。状态调 `laoda_state`，渠道调 `notify_route`（sensitive 不外发）。详见 `main-controller-manual.md`。
>
> 状态分层（别混）：本手册下面的 `CANCELLED/BLOCKED/COMPLETED/PENDING_STABLE` 是派活库 CLI 的真实输出（手动派活时照它操作）。项目状态机只看四态 PENDING/RUNNING/REVIEW/FAILED，其余由插件归一成事件日志；项目层只有 RUNNING/WAITING_CONFIRM/DONE。

> 新 session 只读本文件即可派活。不读面板/CDP 源码（读了会 400）。

## 0. 结论

面板是给老大看的；派活走命令行后台进程，回复自动落库。6 个 agent 按需派 1~6 个，主控不干等。

## 1. 命令（复制即用）

```powershell
$py = "E:\Tools\Anaconda\envs\xiuxian\python.exe"
$tool = "F:\pet\Coopanion\data\home\companion\workspace\tools\dispatch_task.py"

& $py $tool --available              # 派活前先看：只往 OK 的 agent 派

# 按需派（每个 agent 一条，连续发，秒级）
& $py $tool chatgpt-edge   "<prompt>" --bg --wait=240
& $py $tool gemini         "<prompt>" --bg --wait=240
& $py $tool chatgpt-chrome "<prompt>" --bg --wait=240
& $py $tool deepseek       "<prompt>" --bg --wait=240
& $py $tool grok           "<prompt>" --bg --wait=240
& $py $tool yuanbao        "<prompt>" --bg --wait=240
& $py $tool glm            "<prompt>" --send-only     # GLM 专用：只发不收，心跳 harvest 补收；别用 --bg

& $py $tool --status                 # 毫秒级查状态
& $py $tool --collect <task_id>      # 只打印 DB 里已有的回复（不抓取！）
& $py $tool --harvest                # 去网页抓卡住/超时任务的回复并落库（收到后变 REVIEW）
```

| agent_id | 名字 | 端口 | 域名 |
|---|---|---|---|
| `chatgpt-edge` | ChatGPT | 9222 | chatgpt.com |
| `chatgpt-chrome` | ChatGPT2 | 9223 | chatgpt.com |
| `deepseek` | DeepSeek | 9222 | deepseek.com |
| `yuanbao` | 元宝 | 9222 | yuanbao.tencent.com |

> 2026-11-28 02:55 起退役:gemini、grok、glm(老大已关窗口,不再使用)。当前阵容:chatgpt-edge、chatgpt-chrome、deepseek、yuanbao + 本地 CodeBuddy + 远程节点 137.180(见第 7 节)。
>
> 2026-11-29 更正:以上退役说法作废——gemini、grok、glm 没有退役，全部保留可用。

话术轮换，别对多个 agent 用同一句 prompt。

## 2. 流程

0. 先看谁在：派活前跑 `--available`，只往显示 `OK` 的 agent 派。面板「Agent 管理」页移除的 agent 会被工具拦（`AGENT_NOT_IN_PANEL`）——不要硬派，按路由表挑当前可用的下一个（如 GPT 不在→DeepSeek/Gemini/元宝）。事先按可用列表调整安排，别等被拒了才换。
1. 发：第 1 节命令，记下 `TASK=wk-<agent>-<时间戳>`。
2. 查：`--status`。`RUNNING`→等心跳再查；`REVIEW`→第 3 步收；`FAILED/CANCELLED/BLOCKED`→先跑 `--harvest`（网页可能已答完，只是 worker 超时），harvest 报 `HARVESTED` 后该单变 REVIEW→第 3 步；harvest 报 `PENDING_STABLE`（GLM 超长任务内容还在变）→不要 collect、不要排障，等下个心跳再跑一次 harvest；harvest 报 `NO_STALE_REPLY` 再看第 5 节排障；`AGENT_NOT_IN_PANEL`→换可用 agent。
3. 收：只有 REVIEW 才 `--collect <task_id>`（它只打印 DB 已有内容，不会去网页抓）。FAILED 时直接 collect 只会拿到 49 字符的超时错误——那是错误信息不是回复。
4. 验：核对回复答的是不是本轮那道题。两格以上内容相同 / 答历史话题 = 串格，第 5 节。
5. 收尾：结论报给老大。`REVIEW` 表示等我验收，通过才标 `COMPLETED`。

## 3. 前置

- Edge 调试口 9222、Chrome 调试口 9223 开着；目标标签页开着、域名唯一匹配。
- 窗口最小化/遮挡/在副屏都不影响（CDP 不依赖窗口可见，已实测）。
- agent 必须在面板「Agent 管理」页已添加——移除的派活工具会拦（`AGENT_NOT_IN_PANEL`）。
- 中文乱码先加：
  ```powershell
  [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
  $env:PYTHONIOENCODING='utf-8'
  ```
- ⚠️ 写 UTF-8 文件别用 `Set-Content`（PS5.1 会加 BOM，改 `.ts` 源码会崩）。用：
  ```powershell
  [IO.File]::WriteAllText($path, $text, (New-Object Text.UTF8Encoding($false)))
  ```
  临时脚本落盘可以用 `Set-Content`（无所谓 BOM）；`replace_in_file` 改完查前 3 字节。

## 4. 纪律

- 必须 `--bg`：不加会卡 `RUNNING`。
- 不干等、不 sleep：发完就返回；禁止 `Start-Sleep` 等结果——长工具调用会挂住本轮，心跳事件到了也唤醒不了。等结果靠心跳唤醒后 `--status` 随手查。`sh` 默认 15 秒，别主动加长；长活派给 agent，不自己等。
- 不读源码：派活不需要。工作区代码文件不读（尤其 tools/），读了会 400 + 断片（2026-11-28 03:54 老大明确）；手册和笔记可以翻。
- 同一 agent 不并发两单：等上一单 REVIEW 再发下一单，否则抢标签页。
- 不用默认 python：只 `E:\Tools\Anaconda\envs\xiuxian\python.exe`。
- 先确认环境干净：别的 session 同时往同一组标签页派活会互相覆盖。

## 4.5 长任务

底层：`sh` 是持续事件——执行期间本轮 turn 阻塞，心跳排队等它返回。默认 15s、上限 60s、禁止 `Start-Sleep`。60s 超时 = 进程被杀、不续跑，心跳唤醒后重新决策。

自己干（如整理 workspace）：拆短步骤 → 每步秒级 → `end_turn` → 心跳推下一步。end_turn = "这步完了"，不是"全干完了"。

派别人干：网页 agent `--bg` / GLM `--send-only` / 本机 CodeBuddy——派完 end_turn，心跳到了查 `--status` 收。

原则：主控不长时间等待；长活要么拆短，要么派出去。

## 5. 排障

| 症状 | 动作 |
|---|---|
| `AGENT_NOT_IN_PANEL` | 换 agent，或面板加回来 |
| 多格回复相同 / 答历史话题 | 滚动贴底已修；复发说明页面改版，看附录 |
| 一直 `RUNNING` 但页面答完了 | 确认用了 `--bg`；ChatGPT 新 DOM 选择器可能失效，看附录 |
| `CDP 派发失败` | 标签页没开 / 调试口没开 / 域名匹配不到 |
| `UnicodeEncodeError: gbk` | 按第 3 节设 UTF-8 |
| 复制到 prompt 原文 | 已修（排除用户块复制按钮），复发看附录 |

## 6. 机制

- 完成判定：ChatGPT 2.5 秒静默（复制按钮出现即完成）；其他 2.5/12 秒。长内容 20~30 秒正常。
- panel_active 门控：派活工具读 `panel\config.json` 的 `panel_active`，映射 chatgpt→chatgpt-edge、web-agent→gemini、scnet→chatgpt-chrome，其余同名。
- 路由：code→GPT 优先（最强，但所有 agent 都能写，按任务挑）；问答→DeepSeek；综合/兜底→Gemini；本机→CodeBuddy CLI（仅最后验收，见下）；逻辑测试→GLM5.4（网页端测试，一天 10 次额度，省着用）；审方案→SCNet；交叉验证/备用→Grok、元宝。大任务拆子任务，一子任务一 agent，同一 agent 不并发。
- 仓库能力：GPT×2 + Grok → 只能读 GitHub 仓库（公开+私有），读不了本地路径，能直接改文件/建分支/commit/push；元宝 → 只能读公开仓库；Gemini → 读不了仓库（代码要贴进 prompt）。其他 agent 只输出文本，落地靠主控。
- 多人改同一仓库：派活前按文件切死所有权——每个 agent 只碰自己的文件；共享文件（入口/config/adapter）只归一人或主控。两人同时 push 会被 non-fast-forward 拒，被拒者 rebase 重推。declare done 前用 `git diff`/`ls-remote` 核实。
- CodeBuddy = 最后验收：只有所有网页 agent 交付、主控汇总验证、任务阶段性完成后，才派 CodeBuddy 做本机验证/实机回归。阶段没完成前不调用它，避免过早本地验证。
- GLM（z.ai）只发不收：`& $py $tool glm "<prompt>" --send-only` —— 发完落 RUNNING（不等待），超长任务由心跳 `harvest` 补收；不要对 GLM 用普通 `--bg`（会等 240 秒超时）。GLM 始终取页面最后一条助手回复，单会话串行，别并发派两单。
- GLM 禁止生成本地 MD 文档：MD 文档只能上传云端，不能生成本地文件——GLM 一旦在本地落 MD 文件，回复抓取会把它的文章整个辑出来，后续消息就发不进去。派活 prompt 里必须写明「直接在回复里给结论」；或者干脆只让它跑测试、不写文档。
- Obsidian 归档是下一版（`--batch/--plan/--vault`），不在生产流程，别混用。

## 6.5 OCR 心跳 = 自动调度

心跳替代派活查岗闹钟。**完整规则见 `notes/heartbeat-manual.md`（唯一权威）**，这里只记开工必备的三句：

- 每跳必推 `[心跳]`，无变化也推（消息 = 唤醒 = 心跳）。**只有带 `[心跳调度 ...]` 才是有活干**，不带就安静待着。
- 项目状态自己调 `mc_read` 读账本；心跳不带项目上下文（跨库注入已切断）。
- 怀疑漏检才用 `heartbeat_tick`（诊断工具）；正常不调。别 `Start-Sleep`。

## 6.6 桌面端 agent 输入框坐标（2026-11-28 老大确认）

- 先找窗口再找坐标：桌面端 agent 可能开在任一台显示器上（现在两台，以后可能只有一台）。pet_cua_windows 只显示最近截图那台显示器的坐标，别只看一块屏就说没开。先逐台截图，或用 pet_cua_focus 把目标窗口拉到前台再定位。
- SCNet 桌面端输入框：屏幕原始像素 (510, 617)，直接点，不缩放不截图。
- CodeBuddy 桌面端输入框：约 (786, 580)（2026-11-28 实测，窗口位置会变，以截图为准）。
- 桌面端发提示词：一律剪贴板粘贴 ctrl+v，不逐字打。粘贴后按 Enter 发送，别找发送按钮坐标（位置可能不准）。
- 分工（2026-11-29 更新）：读/改本地项目优先桌面端 CodeBuddy（有会话上下文，缓存命中快）；CLI 只留最后一步本地终验。桌面端坐标不固定，窗口挪了就失效。

## 附录：ChatGPT 新 DOM 修复（页面改版时照这个查）

11-27 新窗口后旧逻辑失效（滚动 100%、正文在 DOM，但快照 n=0）。四处修复，都在 `panel/cdp_read.py`：
1. 助手节点排除过激 → 只排除节点自身 `el.matches(userSel)`，不排除内嵌用户引用的后代
2. Plus 广告也带 `actionRow` → 候选必须含 `ChatGPT 说` 标记（中文界面限定）
3. 同一回复被两分支重复捕获 → 按文本去重
4. 复制到 prompt 原文 → `!e.closest(userSel)` 排除用户块复制按钮

`panel/main.py` 的 ChatGPT 分支：用本轮 prompt 前 24 字符匹配快照文本定位目标（不依赖 key/条数），静默 2.5 秒。

诊断：临时脚本打印快照 n、匹配节点文本、`probe_reply_state`；直接调 `read_reply_for_turn(idx)` 看返回值。n=0→选择器；matched 但卡→静默；复制是 prompt→用户按钮排除。

其他站点要点：Gemini 复制按钮在 `message-actions`→退到 `closest('model-response')`；Grok 靠 `grok-*` class 按钮 + "Grok" 文本；元宝复制按钮是 `DIV[class*="ToolbarCopy_copyIconWrap"]`，正文 `.agent-chat__bubble__content`；DeepSeek 靠 `data-virtual-list-item-key`。剪贴板有跨进程锁 + UTF-8 临时文件读取。

