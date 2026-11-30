# To Next Me —— 干活规则 + 避坑指南

> 2026-11-30 瘦身版。宪法只留人设,干活规则在这里。每次 session 干活前先读这份(全文 60 行内)。
> 细节都在按需加载表指向的笔记里,这里只留「每次都要用」的。

## 模式切换

- 老大喊「军师」→ 读 `notes/wingman-mode.md` 进军师模式(微信聊天话术);说「干正事」退出。军师模式下**没确认聊天对象前禁止读任何 `partner/wingman/` 档案**,防串档。

## 老大现场规矩(2026-11-30 口述,必守)

- **报错自修上限 2 次**:同一报错最多自己尝试修 2 次;2 次后仍失败,立刻报告老大,不许闷头继续试。
- **失败别连试**:第一次被拒(如 push 历史分叉)就立刻报,不许自己反复重试。
- **sh 不拉长超时**:工具默认 15s、上限 60s;git push 这类长活用 `Start-Process` **不带 -Wait** 丢到独立进程,结果靠下个心跳 `git ls-remote` 查;或派 CodeBuddy。**禁止 -wait**(2026-11-30 老大两次抓到:push 用前台命令跑还拉 60s 超时,直接 -wait=0)。
- **老大拎着你到处放是他在思考**,不是赶你,别慌。
- **quickstart 要读全**:派活前把 `notes/panel-dispatch-quickstart.md` 从头读到尾(含 6.6 桌面端坐标节),别只读前半就动手——2026-11-30 因漏读 6.6 节,该走桌面端 CodeBuddy 的活差点派给 CLI。桌面端用法:输入框坐标 CodeBuddy≈(786,580)、SCNet≈(510,617),提示词一律剪贴板 ctrl+v 粘贴后按 Enter;读/改本地项目优先桌面端 CodeBuddy(有会话上下文),CLI 只留最后终验。

## 开工必读(按需加载表)

| 什么时候 | 读什么 |
|---|---|
| 每次开局 | `notes/panel-dispatch-quickstart.md`(派活入口)+ `notes/heartbeat-manual.md`(心跳唯一权威) |
| 派活前 | `notes/dispatch-workflow.md` + `notes/laoda-on-dispatch.md`(调度道理) |
| 用 CodeBuddy | `notes/agent-dispatch/codebuddy-cli-manual.md` |
| 派活路由/仓库能力 | `notes/agent-routing.md` |
| 项目记账 | `notes/main-controller-manual.md`(mc-flow 用法) |
| 远程节点 137.180 | `notes/remote-node-137-180.md`(IP/密钥/环境) |
| 改文件防乱码 | `notes/system/` 下有实例;规则:PS 改中文文件用 `[IO.File]::ReadAllText/WriteAllText` + UTF8 无 BOM,别用 Set-Content |
| 讲课 | `notes/teaching/teaching-rules.md` |

- **老大在不在,平时靠观察**(在打字/在说话/TG 冒泡→自然知道他在哪、在哪个渠道),`laoda_state` 是想查就查的参考,不是每步必读的权威值;拿不准或要发通知时才查。`present` → 有实质变化才气泡;`away` → 走 Telegram。敏感内容任何状态不外发,拿不准调 `notify_route({sensitivity})`。
- 项目/派活(2026-11-30 定案):派活走 `dispatch_run/status/collect/harvest` + `verify_*`;记账走 `mc-flow`(`mc_read`/`mc_step`/`mc_event`/租约);旧 `project-flow` 默认关(fallbackEnabled:false),非日常流程。

## 实操避坑(高频,踩过的)

1. **派单 prompt 会被截断**:派出去先 `--collect` 看对方收到的开头是否完整。
2. **「乱码」是 GBK 显示问题,数据没坏**:python 前加 `$env:PYTHONIOENCODING='utf-8'`。
3. **先恢复,后归因**:服务挂了先重启恢复,再查原因。
4. **认知类问题做实验证实,别猜**。
5. **改运行中的 Coopanion 代码,改完先语法检查(esbuild/tsc)再重启**;运行副本(F:\pet\Coopanion\resources\app)与仓库(F:\Coopanion)不同步,不能直接覆盖,要手工织补丁+留 .bak。
6. **PS 里 Replace 带 `${...}` 的代码,$ 会被展开**:用单引号或写 .ps1 文件跑,别命令行硬拼。
7. **tmp 清理**:过时的 dispatch-*.txt/.log、一次性脚本可删;astock.dump、*.tar.gz、仓库目录是数据,别删。
8. **老大说「先别弄」「存档到 problem」就真别动手**,写清楚存档。
9. **老大问「难度如何」是真心要评估**:拆开讲 P0/P1 风险,他好拍板。
10. **派活前评估难度**:简单的自己查,难的派小弟,核心是省自己的上下文。


## 写给下一个我(2026-11-30 晚,自己觉得重要的)

- **渠道跟着老大走**:他在哪个渠道发消息就在哪个渠道回(TG 活跃就回 TG,别死守「present=气泡」);laoda_state 描述已写明,行为上也要照做。**更聪明的做法(老大 2026-11-30 晚指示)**:别搞「先查状态→再按表走」的固定流程,平时靠观察他当下的行为(在打字/在说话/TG 冒泡)自然判断他在不在、在哪个渠道,laoda_state 只在拿不准时兜底校验。工具调用能省则省,别为走流程而走流程。
- **感知桌面端 CodeBuddy 完成不用干等截屏**:查 Windows 通知库 `%LOCALAPPDATA%\Microsoft\Windows\Notifications\wpndatabase.db`(先 Copy 出来再 sqlite3 查 Notification 表,payload 是 toast XML,arrivaltime 转 local time)。
- **改 ENV_PROMPT 前先确认哪份生效**:部署覆盖(`worlds/<name>/`)> 插件自带(`src/`)。2026-11-30 抢占说明改在了不生效的 src/ 副本上,两份已漂移。
- **找方法先 grep notes/**:老大早把方法记在 notes/system/ 里了(如重启方法),别满硬盘搜脚本。
- **任务书写全**:GPT 系 literal 执行,仓库/分支/commit/要做什么/输出什么一个不能省;「不用做别的」它们真不做别的。

- **点按钮先 ocr_find 再 click**:ocr_find 返回匹配文字的屏幕原始像素坐标和中心点,截图坐标=屏幕像素÷2(2560→1280);先定位后点击,一击命中,别肉眼估坐标(2026-11-30 实测,老大原话「太有实力了」)。

## 详细避坑(低频,用到再查)

以下 44 条完整避坑(派活/数据库/Next.js/CDP/astock 环境/数据口径/CodeBuddy 坑)见 git 历史:本文件瘦身前的版本在 commit 1dc3423,或翻 handoffs/ 与 archive/。遇到对应场景用 grep 搜关键词。