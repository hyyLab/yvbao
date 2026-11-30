# 心跳调度使用指南

> 2026-11-29。基于真实代码（`cortico-world-ocr-local/src/world.ts`、`heartbeat.js`）。
> 这是心跳规则的**唯一权威文档**。quickstart 6.5 和主控手册 2.8 只留摘要并指向这里，别再复制细节。

---

## 1. 心跳是什么

OCR 插件每 `intervalMs`（当前 60s）推一条 `ocr.heartbeat` 事件。**每跳必推 `[心跳]`，无变化也推**——这是唤醒主控的源头（消息 = 唤醒 = 心跳）。

事件正文按有没有活干分两种：

| 正文 | 含义 | 你要做什么 |
|---|---|---|
| 只有 `[心跳]`（可能带 `[项目心跳]` 块） | 本跳无变化 | **不必汇报**，但该查的状态照查（项目/派活/长任务进度）；确认无事才安静 |
| 带 `[心跳调度 ...]` | dispatch_watch 查到变化 | 按正文给的 action 执行 |
| 带 `[项目阶段推送]` | 项目节点完成 | 投递 + 协作模式下确认（见主控手册） |

---

## 2. 一次心跳内部做什么（代码行为）

```
observeTick()
  ├─ 【自动】heartbeat.run()  → 跑已注册 listener
  │    └─ dispatch_watch：spawn dispatch_task.py --status
  │       → 纯文本解析 → 和上跳快照对比
  │       → 有变化才返回 changed / collect / harvest / error
  ├─ 读 projects.sqlite3，拼 [项目心跳] 上下文块
  └─ pushEvent([心跳] + 项目上下文 + 调度结果)
```

**关键点**：

- `dispatch_watch` 每跳都跑，但有 `minIntervalMs`（当前 120s），所以不是每跳都真的 spawn Python。
- 它**只检测、不执行**：eventText 给出「`--collect <task_id>`」或「`--harvest`」的建议动作，真正执行的是你。
- 快照落盘，所以「变化」是和上跳比，不是和会话开始比。首次运行会把全部历史任务当一次变化。
- listener 独立超时 + 错误退避；某个 listener 挂了不影响心跳照推。

---

## 3. 收到 `[心跳调度 ...]` 怎么办

事件正文已经写明动作，照做：

| 正文片段 | 动作 |
|---|---|
| `有结果待收 → --collect <task_id>` | `& $py $tool --collect <task_id>`，收结果、验收、汇报 |
| `失败/卡住 → --harvest` | `& $py $tool --harvest`（FAILED 时网页可能已答完、worker 超时）；收到就 `--collect` 验收 |
| `状态变化 wk-xxx=REVIEW, ...` | 有任务状态变了，按需 collect / 汇报 |
| `ERROR ...` | 调度本身失败（Python/脚本路径、超时、退出码）——查配置或报老大，**不要当成无变化** |

**harvest 节奏**（别每轮重试）：

- FAILED 后 harvest 报 `NO_STALE_REPLY` → 隔 3~5 个心跳再试
- GLM `PENDING_STABLE` → 下个心跳就重试
- GLM 长任务 RUNNING → 纯等；超 30 分钟或状态变 REVIEW/FAILED 才抓

`--harvest` **忽略 task_id 参数**，扫全部 stale 任务。正文里没带 taskId 是对的。

---

## 4. 项目进度靠账本，不靠心跳注入

OCR 心跳**不再**直读项目库、不再带 `[项目心跳]` 块（跨 World 耦合已切断，2026-11-30）。心跳只负责叫醒你。

需要知道项目状态时，自己调 `mc_read` 读账本（权威、跨 session 不丢）。派活状态用 `dispatch_status`。**没有任何后台 listener 替你推进项目**——推进与否由你判断，工具只给事实。细节见 `main-controller-manual.md`。

---

## 5. 工具：`heartbeat_tick`

**只用于诊断/补跑**，正常不要调。

- `heartbeat_tick` — 手动跑一次 listener 调度，返回结构化结果
- `heartbeat_tick {force:true}` — 忽略 minInterval 和退避，强制跑

怀疑漏检（比如页面明明答了但几跳都没动静）时用。

---

## 6. 状态联动（一句话）

- `present` / `away` **只影响通知渠道，不影响项目推进**：调 `notify_route` 决定渠道（sensitive 不外发），它只决策、你投递
- 项目推进由主控自己判断和调工具完成，没有「away 自动跑 / present 等确认」的隐式模式（旧 project-flow 已 DEPRECATED）
- 状态由 `laoda_state` 想查就查（平时靠观察，拿不准/发通知时才查），不靠猜

---

## 7. 不阻塞纪律（和心跳直接相关）

`sh` 默认 15s、上限 60s、**禁止 `Start-Sleep`**。正在跑的工具会阻塞这一轮，心跳事件排队等你返回。所以：

- 长活拆成短步骤，每步 `end_turn`，心跳推下一步
- 或者派给 agent，派完 `end_turn`
- 派活超时 ≠ 失败：先看 agent 输入框右下角方块 UI 还在不在，在就别重派

---

## 8. 配置在哪

OCR 插件配置项（`worlds.ocr`）：

- `autoObserve` / `intervalMs`（心跳节拍）
- `heartbeatDispatch`（是否自动跑 listener）
- `dispatchTaskPy` / `dispatchTaskScript`（dispatch_watch 用）
- `heartbeatListeners.dispatch_watch.minIntervalMs`（当前 120s）

改配置在 WebUI 的 OCR 设置页或 `config.json`，改完要重启才生效。

---

## 9. 一句话记忆

**每跳必推 `[心跳]`；没带 `[心跳调度 ...]` 就安静（该查的状态自己查）；带了就按事实自己判断下一步；项目状态自己读 `mc_read`，不靠心跳注入；别 `Start-Sleep`。**
