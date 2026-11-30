# 主控使用指南：mc-flow 账本 + dispatch 派活验证

> 2026-11-30 改版。基于真实代码写成（`data/extensions/cortico-world-*/src/`）。
> 给主控看的「什么时候用哪个工具、干什么、注意什么」。需要时读，不必开局全读。
>
> **最高优先级定调**（`notes/laoda-on-dispatch.md`）：能力为主、流程为辅；主控永远在决策，账本只记账；小弟回复不可信，验收只信硬证据。本指南与那份定调冲突时，以那份为准。

---

## 0. 两个插件的分工（先分清，别混用）

| 插件 | 是什么 | 管什么 | 不管什么 |
|---|---|---|---|
| **mc-flow**（主控流程账本） | 你自己的**流水账 + 租约 + 环境备份** | 记项目、记步骤、记事件、抢步骤租约、环境改动前后备份/校验 | 不派活、不判定、不推进、不投递消息 |
| **dispatch**（派活与验证） | 原子化的**派活 + 客观证据工具** | 派单/查状态/收结果/补收 + git diff/file:line/测试命令 | 不返回 pass/fail、不给下一步建议、不替你判定 |
| **project-flow**（旧状态机） | 已降级为**默认关闭的 Fallback** | 只读旧库；显式开启后由主控调 `project_tick` 才跑旧判定/推进 | 日常不用；定时器/事件监听一律不隐式触发 |

**一句话**：`mc-flow` 记账，`dispatch` 给能力和事实，**怎么做、是否达标、下一步做什么全由你判断**。换 session 靠账本和笔记恢复，不靠上下文。

---

## 1. mc-flow 主控账本（13 个工具）

### 1.1 常用四件套

| 工具 | 干什么 | 关键参数 |
|---|---|---|
| `mc_create` | 建项目记录 | `name, goal, repo, branch`（必填）；`parent_project_id`（可选，父子项目，最多嵌套 4 层） |
| `mc_steps` | 一次性写入步骤链 | `project_id` + `steps[{title, agent?}]`。**已有步骤会拒绝**（不能重复写） |
| `mc_read` | 查项目/步骤/事件 | 给 `project_id` 查单个（含最近 50 条事件），不给则列全部项目 |
| `mc_update` | 改项目 stage / status | `project_id` + `stage?` / `status?`（`ACTIVE/DONE/CANCELLED`） |

### 1.2 步骤与事件

- `mc_step`：改步骤 `status`（`PENDING/RUNNING/DONE/FAILED`）、`task_id`、`note`。
  - **有租约的步骤不能随便改**：若步骤处于 `RUNNING` 且租约未过期，必须带 `lease_token` 才能改（CAS 校验），否则报错「step is protected by an active lease」。
- `mc_event`：给项目追加一条 JSON 事件（你手工记的决策/想法）。
- `mc_list`：列全部项目。

### 1.3 租约（多 agent / 多轮协作时防抢）

- `mc_claim`：`step_id` + `owner` + `lease_seconds?`（默认 60 秒）——原子抢占一个 PENDING 或已过期 RUNNING 的步骤，返回 `lease_token`。
- `mc_lease`：`step_id` + `token` + `action`（`renew`/`release`）+ `lease_seconds?`——续租或释放。

**用法**：干活前先 `mc_claim`，拿到 token；干完用 `mc_step` 带 `lease_token` 更新状态；中间慢就 `mc_lease renew`。

### 1.4 环境完整性三件套（改部署文件前必用）

| 工具 | 干什么 |
|---|---|
| `mc_env_begin` | 改部署前备份。`change_id`（字母数字下划线横线）+ `targets?`（文件路径，不给就备份全部验证扫描到的文件） |
| `mc_env_verify` | 改完校验：`change_id`。通过→记录基线；**失败→自动回滚备份**并记为 abandoned |
| `mc_env_check` | 对照最近一次成功基线，看当前部署有没有漂移 |

**流程**：`mc_env_begin` → 改文件 → `mc_env_verify` → （日常）`mc_env_check`。校验失败会自动恢复，不用你手动回滚。

### 1.5 面板

- `mc_render_panel`：`out_path?`，渲染账本 HTML 到文件（中文显示名、人类可读的步骤标题、事件摘要），返回路径。
- 设置窗口里也有「mc-flow 账本」面板（只读，显示项目数/事件数），`ctx.invoke('ledger','render')` 走的是同一份数据。

### 1.6 超时语义

`mc_steps` / `mc_claim` / `mc_lease` / `mc_env_*` 遇到 SQLite locked/busy/timeout 时，返回 `{ok:false, timeout:true}`——**这是「等下一轮」，不是硬失败**，不要当成任务失败上报。

---

## 2. dispatch 派活与验证（7 个原子工具）

工具用法写在各自 description 里；这里只给全景和搭配原则。**工具只给事实，不返回 pass/fail、不给下一步建议**。

| 工具 | 情境 | 回执客观字段 |
|---|---|---|
| `dispatch_run` | 派一个任务 | taskId / agent / exitCode / stderr（同情境用 `agent` 参数区分目标） |
| `dispatch_status` | 查状态 | tasks[{agent, taskId, status, len, updatedAt}]，四态归一 |
| `dispatch_collect` | 收 REVIEW 结果 | taskId / reply / chars |
| `dispatch_harvest` | 补收卡住/超时 | 脚本 stdout/stderr 原文（HARVESTED / PENDING_STABLE / NO_STALE_REPLY） |
| `verify_git_diff` | 核验「已改代码」 | changedLines / reason |
| `verify_file_refs` | 核验 file:line | refs[{ref, ok}] |
| `verify_test_run` | 本地终验 | exitCode / stdoutTail / stderrTail / durationMs |

**搭配原则**：
- 同 agent 串行、不同 agent 并行；派前先 `dispatch_status` 确认目标没在跑。
- 判定权在你：`verify_*` 只给证据，`pass/fail` 由你结合证据和上下文决定；不因 agent 说「已改好」就信。
- `sensitive` 内容调 `notify_route` 会返回 `suppressed_sensitive`（不外发）；`priority` 只记录不改渠道。

### 2.2 旧 project-flow（默认关的 Fallback）

- `worlds.project-flow.fallbackEnabled` 默认 `false`；关时调 `project_tick` 返回 `fallback_disabled`。
- 开启后也只有**主控显式调用 `project_tick`** 才跑旧判定/推进；定时器、事件监听一律不隐式触发。
- 执行回执标 `executionMode:'fallback'` 并附判定证据。只读旧库不受限。
- 与 `mc-flow` 启用互不连带。**日常流程不要用 Fallback**——用 dispatch + mc-flow。

---

## 3. 常见搭配流程

### 场景 A：老大给一个任务，主控自己跑完

```
mc_create(name, goal, repo, branch) → mc_steps(project_id, steps)   # 记账
→ dispatch_run(agent, prompt)                                       # 派单
→ 心跳醒来：dispatch_status → (REVIEW) dispatch_collect → verify_*  # 查+收+验
→ 你自己判定是否达标；不达标就带失败原因重派；达标就 mc_step 标 DONE
→ notify_route(sensitivity) → pet_say / telegram_send               # 汇报
→ mc_update(status=DONE) + mc_event(记结论)                         # 收尾记账
```

**没有自动流水线**——每一步由你在心跳醒来时判断和调用，账本保证换 session 不丢状态。

### 场景 B：你要自己记一笔账（非自动流程）

```
mc_create(...) → mc_steps(...) → mc_step(mc_claim 拿 token → 带 token 更新) → mc_event(...) → mc_update(status=DONE)
```

### 场景 C：改部署文件（配置/代码）

```
mc_env_begin(change_id="xxx") → 改文件 → mc_env_verify(change_id="xxx")
→ 失败会自动回滚；之后用 mc_env_check 日常巡检
```

---

## 4. 坑（按真实代码）

1. **`mc_steps` 拒绝重复写**：已有步骤就报错，不要重试；要改就逐步骤 `mc_step`。
2. **有租约的 mc 步骤不能直接改**：必须 `mc_claim` 拿 token 或带 `lease_token`。
3. **`verify_*` 不返回 pass/fail**：只给 changedLines/refs/exitCode，是否达标你判；别把 `ok:true`（工具执行成功）当成「验收通过」。
4. **`dispatch_harvest` 忽略 task_id**：脚本扫全部 stale 任务，task_id 只作回执标注。
5. **敏感内容不外发**：`notify_route` 对 sensitive 返回 `suppressed_sensitive`；priority 只记录不改渠道。
6. **Fallback 默认关**：`project_tick` 在关闭时返回 `fallback_disabled`；别拿旧状态机的 PASS/WATING_CONFIRM 当日常流程。
7. **重启后行为**：mcflow 在 `node_modules` 是实体副本，改源码后必须同步过去；其他插件是 Junction，改主目录即可。

---

## 5. 一句话记忆

- 记账/租约/环境备份 → `mc_*`（换 session 靠它恢复）
- 派活/收结果/验证 → `dispatch_*` + `verify_*`（只给事实，你判定）
- 状态 → `laoda_state` 想查就查（平时靠观察，拿不准/发通知时才查）；渠道 → `notify_route`（sensitive 不外发，priority 只记录）
- 心跳叫醒 → 自己调 `dispatch_status` / `mc_read`；没有后台 listener 替你推进
