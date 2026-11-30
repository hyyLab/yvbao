# 2026-11-28~29 交接扫描结论（当前有效状态）

> 2026-11-29 14:44 应老大要求，扫了 handoffs/ 里 11-28 全天（20 份）+ 11-29（5 份）交接，提炼出仍有效的状态。过时信息标 ❌。

## 一、老大明确纠正过的（以今天为准）

- ❌「Gemini/Grok/GLM 已退役」——11-28 03:35 交接里写的，**老大 11-29 明确说没退役**，全部保留可用。quickstart 已加更正注。

## 二、astock 项目（已收官）

- 贝叶斯战法线：main 已合并（62f543a，feat/postgres-shadow-tables），三方复核 PASS。
- 拉长统计时间线：feat/extend-history-window 已交付（GPT 写码 + 元宝三轮复核 CONDITIONAL PASS + dry-run 验证），后续是否合并 main 待老大定。
- SQLite→PostgreSQL 迁移完成（7 表 138 万行一致），dev.db 留作回滚。
- CodeBuddy UI 接数据源改动在 F:\astock-src 工作区，未 commit（待元宝复核）。

## 三、Coopanion / mc-flow（11-29 主线）

- mc-flow 插件加固完成：超时语义（locked/busy/timeout/timed out/ETIMEDOUT/ESOCKETTIMEDOUT）、lease CAS、环境备份恢复，全部在 main-control-flow 分支。
- **main 已合并**（2026-11-29 14:20，b7561ca → 40f3ed0，14 个 commit）。
- 面板挂载：根因是框架加载 node_modules 实体副本而非主目录；CodeBuddy robocopy 同步后修好。webUi() 声明已合并进最新 world.js（commit 40f3ed0）。eventsOf(null) bug 已修（CodeBuddy，6 条事件全返回）。
- 面板显示仍偶发空白，老大说无所谓，直接问我要数据。
- project-flow 插件：db.js 有改动（11-29 10:20 交接提到 M 状态），已合并 main。

## 四、远程节点（11-29 新增）

- <LAN-NODE-IP>（<LAN-NODE-HOSTNAME>，账号 TR）SSH 已打通：密钥登录、命令执行、scp 全通过。
- 详见 notes/remote-node-137-180.md。用途：纳入算力池，小弟可跑那台，具体角色待定。

## 五、规矩（仍有效）

- 派活必须先等老大明确拍板，不擅自开路（11-28 02:45 定）。
- 开浏览器窗口/标签页前先问老大，不重复开。
- 汇报口径：讲「翻译后的结论」，不讲技术细节。
- 超时 ≠ 失败：先截图看输入框右下角正方形 UI，还在跑就不重派（11-29 老大教训）。
- 派活流程：出壳→评审→拍板→确认→定架构→分工实现→评审→本地终审（notes/dispatch-workflow.md）。

## 六、待办/未决

- mc-flow 账本怎么用：待研究（老大 14:38 说先看看）。
- quickstart「指针跟他同步」那句：老大还要了解再定。
- 28 号日记老大说「明天写」，别提前写。
- 闹钟保留：a27（8:05 BreezeBlue 签到）、a7（10:00 签到）、a2（23:59 睡前日记检查）。

## 2026-11-29 15:00 前后（提示词补课 + 派活读代码）

- 老大在给「新脑子」补课：逐个指文件让我读，把老规矩塞进上下文。已加入必读：notes/laoda-on-dispatch.md（调度道理 8 条，quickstart 头部 + todo 开工动作都加了指针）。
- **纠正过的理解错误**：quickstart「GPT×2+Grok 读 GitHub 仓库（公开+私有）」里的「私有」= GitHub 私有 repo，**不是本地路径**。GPT/Grok 读不了本地磁盘。我派 GPT-edge 读 F:\ 本地路径是错的。
- **当前派活**：
  - GPT-edge wk-chatgpt-edge-1795935412591：读 Coopanion 核心架构（本地路径派的，**可能无效，等老大给 GitHub repo 地址后重派**）
  - DeepSeek wk-deepseek-1795935417035：读 6 个 world 插件——已回「not a git repo 读不了本地」，需要把 describe.json/ENV_PROMPT.md 内容贴进 prompt 重派
- 老大方向：小弟去读代码写全貌，我们俩专注搞 SSH（137.180）。SSH 下一步方向未定（配 agent 节点 / 反向通道 / 稳定性测试）。
- problem/ 四条状态已对账：1 dispatch-reply 观察中、2 handoff-budget 已解决（老大确认）、3 heartbeat-wakeup 已解决（我核实 world.ts:375 每跳必推 ocr.heartbeat）、4 yuanbao-stuck 挂起。
- 工作区清理已完成：tmp 全清（446 个）、tools/*.bak 删、handoffs 11-27~28 打包 archive/handoffs-2026-11-27to28.zip（剩 6 份）、notes 过时主题归档 archive/notes-stale/（blender 等，bioagentgpt2 已挪回——讲课要继续）、todo.md 重写（旧版归档 archive/todo-2026-11-28.md）。
- 日记新规矩：每天睡前检查时把最近几天 daily 读一遍（不光查写没写）。28 号日记已写（petdiary/public/2026-11-28-daily.md）。
- 老大说「二（handoff budget）已经解决了」——已标。
