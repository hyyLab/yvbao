# 主控流程账本（mc-flow）设计书

> 2026-11-29 02:35 立项。分支 main-control-flow（仓库 hyyLab/yvbao，本地 F:\pet\coopanion-source-upload）。
> 核心思想（老大定调）：**主控永远在决策，状态机只记账**。心跳是主控的决策点，不是自动推进器。

## 与旧 project-flow 的区别（为什么重做）

| 旧 project-flow | 新 mc-flow |
|---|---|
| 判定函数自动判过不过 | 主控看证据自己判 |
| away 自动确认推进 | 没有自动确认，主控每跳决策 |
| present/away 决定模式 | present/away 只决定通知渠道（气泡/Telegram） |
| prompt 自动信封 | 主控自己写 prompt |
| 阶段推送自动发 | 主控决定发什么 |

## 插件形态

- 名字：`cortico-world-mcflow-local`（主控流程账本）
- 位置：`data/extensions/cortico-world-mcflow-local/`，结构仿 project-flow（package.json + describe.json + src/）
- 数据库：`mcflow.sqlite3`，两张表 + 事件日志

## 数据模型（账本，只记账不决策）

```sql
projects(project_id TEXT PK, name, goal, repo, branch, stage TEXT, status TEXT, created_at, updated_at)
-- status: ACTIVE / DONE / CANCELLED（只有三态，没有 WAITING_CONFIRM——等不等待是主控的决定，不是状态）
-- stage: 主控自己写的阶段备注（自由文本，如 "CODE-第2轮-等GPT交活"）

steps(step_id TEXT PK, project_id, seq INT, title, agent, task_id, status, note, created_at, updated_at)
-- status: PENDING / RUNNING / DONE / FAILED（步骤层四态，由主控写）

events(event_id INTEGER PK, project_id, step_id, actor, detail TEXT, created_at)
-- actor: controller（主控）/ system；detail JSON 自由格式
```

## 工具（给主控用的账本 API）

1. `mc_create(name, goal, repo, branch)` — 立项
2. `mc_steps(project_id, steps[])` — 写步骤链（seq 顺序）
3. `mc_read(project_id?)` — 读账本：项目+当前步骤+最近事件（主控每跳醒来第一个调）
4. `mc_update(project_id, {stage?, status?})` — 主控更新阶段备注/项目状态
5. `mc_step(step_id, {status?, task_id?, note?})` — 更新步骤状态
6. `mc_event(project_id, detail)` — 记一笔事件（决策、原因、结论）
7. `mc_list()` — 列所有项目

**没有**：project_tick（自动推进）、project_confirm（自动确认）、判定函数、prompt 信封。

## 心跳协议（主控侧约定，不写进插件）

每跳醒来：
1. `mc_read` 读账本（有跑着的项目时）
2. 主控判断：等结果？验收？派下一步？
3. 行动：派活（走 dispatch_task 通道）/ 收结果 / 更新账本
4. 汇报：按 laoda_state 决定气泡或 Telegram

## 从旧代码拆用的件

- `db.js` 的 SQLite 打开/迁移模式（node:sqlite DatabaseSync）
- 事件日志表结构
- `engine.js` 的 `cliQuery`/`dispatch`（派活通道调用）——主控在心跳里直接用 dispatch_task.py，不经过插件

## 验收标准

1. 插件能被 Coopanion 加载（world 启动日志无报错）
2. 七个工具全部可用（建项目→写步骤→更新→读回一致）
3. 老库迁移不炸（无 mcflow 库时新建，有半截库时补列）
4. CodeBuddy CLI 本地跑通：建一个测试项目走完「派活→收结果→记账」一轮

## 红线（2026-11-29 02:42 老大定）
- **未经老大允许，禁止把 main-control-flow 并入主分支**。所有工作只在 main-control-flow 分支上。

## 2026-11-29 02:45 老大补充
- 可以用任意 Python 代码辅助续状态，比如往 Coopanion 控制台给自己发延时消息帮自己记住之前的状态。状态机制的技术细节自己研究代码，不拿细节烦老大。
