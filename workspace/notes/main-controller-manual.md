# 主控使用指南：mc-flow 账本 + project-flow 项目状态机

> 2026-11-29。基于真实代码写成（`data/extensions/node_modules/cortico-world-*/src/`）。
> 给主控看的「什么时候用哪个工具、干什么、注意什么」。需要时读，不必开局全读。
>
> **最高优先级定调**（`notes/laoda-on-dispatch.md`）：能力为主、流程为辅；主控永远在决策，账本只记账；小弟回复不可信，验收只信硬证据。本指南与那份定调冲突时，以那份为准。

---

## 0. 两个插件的分工（先分清，别混用）

| 插件 | 是什么 | 管什么 | 不管什么 |
|---|---|---|---|
| **mc-flow**（主控流程账本） | 你自己的**流水账 + 租约 + 环境备份** | 记项目、记步骤、记事件、抢步骤租约、环境改动前后备份/校验 | 不派活、不判定、不推进、不投递消息 |
| **project-flow**（项目完整性状态机） | 自动跑的**项目流水线** | 拆解→派单→判定→博弈→终审→实地检查→本地测试→交付 | 不发消息（只推内部事件）、不写派活库 |

**一句话**：`mc-flow` 是给你**记账**的，`project-flow` 是帮你**跑流程**的。同一个项目可以两边都有记录，但它们是两套独立数据库，互不相通。

---

## 1. mc-flow 主控账本（12 个工具）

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

## 2. project-flow 项目状态机（6 个工具）

### 2.1 节点链（固定，不可跳）

```
PLAN(元宝出方案) → CODE(chatgpt-edge 写码) → REVIEW(元宝复核) → DEBATE(chatgpt-edge 博弈)
→ FINAL_REVIEW(元宝终审) → FIELD_CHECK(chatgpt-chrome 实地查仓库) → LOCAL_TEST(CodeBuddy CLI) → DONE
```

- `REVIEW` **恒定**进 `DEBATE`（复核意见必须让 GPT 回应一轮，不能直接放行）。
- 判定失败：`REVIEW/FINAL_REVIEW/FIELD_CHECK` → 回 `DEBATE`；`PLAN/CODE/DEBATE` → 本节点重做（round+1）。
- 本地测试只跑一次，失败回 `CODE`。
- **没有轮次上限**（完整性优先，由老大判断终止）。

### 2.2 工具

| 工具 | 干什么 | 关键参数 |
|---|---|---|
| `project_create` | 建项目，进入 RUNNING | `name, goal, repo, branch`（必填，repo 如 `hyyLab/astock`） |
| `project_decompose` | 写入步骤链 | `project_id` + `steps[{node, task, require?, agent?}]`，node 是上链 7 个之一。**已有步骤会拒绝** |
| `project_status` | 查进度 | `project_id?`（省略列全部）。返回项目、步骤、最近 30 条事件 |
| `project_tick` | 推进一步 | 无参数。**这是主推进入口**，见下 |
| `project_confirm` | 协作模式确认 | `project_id`。仅项目处于 `WAITING_CONFIRM` 时可用 |
| `project_cancel` | 取消项目 | `project_id`。项目置 DONE + 记取消事件 |

### 2.3 三套状态（别混）

| 层 | 状态 | 含义 |
|---|---|---|
| 任务层（派活库） | `PENDING/RUNNING/REVIEW/FAILED` | BLOCKED/CANCELLED/COMPLETED 归一到这四态，原值记事件 |
| 项目层 | `RUNNING/WAITING_CONFIRM/DONE` | 项目整体状态 |
| 步骤层 | `PENDING/RUNNING/PASS` | **PASS 只表示节点完成，不是确认通过** |

**确认通过 ≠ PASS**：协作模式下节点完成后，项目进 `WAITING_CONFIRM`，要你调 `project_confirm` 才回 `RUNNING` 继续。

### 2.4 `project_tick` 实际做什么（核心）

**一次 tick 对每个 RUNNING 项目做一件事**：

1. **读老大状态**：读 `laoda-state.json`，`away` → AUTO（自动推进），`present` → COLLAB（等确认），读不到 → 保守 COLLAB。
2. `WAITING_CONFIRM` + AUTO → 自动确认并继续；+ COLLAB → 跳过等 `project_confirm`。
3. 当前步骤未派单 → 拼完整信封 prompt（含 repo/branch/轮次/结论/任务/失败原因）→ 调 `dispatch_task.py --bg` → 记录真实 `taskId` 和 `RUNNING`。
4. 已派单 → 按 `taskId` 精确查 `--status`：
   - RUNNING → 等下一跳
   - REVIEW → `--collect` → 判定函数 → 通过则 PASS + 推下一步，失败则回退重派
   - FAILED → 先 `--harvest --json`，成功后**重查状态**再决定（不重派）
5. `LOCAL_TEST` → spawn CodeBuddy 跑 `testCommand`，退出码 0 且 stdout 含 `PASS` 才过。
6. 每跳都有 per-project 单飞锁（同项目不会并发跑两个 tick）。

### 2.5 判定靠客观证据，不信 agent 自报

| 节点 | 判定方式 |
|---|---|
| `PLAN` / `FINAL_REVIEW` | 结构化 `{"verdict":"pass"}` 优先；否则关键词 + 长度 + 无否定（fail-closed） |
| `CODE` | 真 `git diff --numstat` 有改动 + 回复含要求的产出物 + `文件:行号` 校验通过 |
| `REVIEW` | 恒定通过（回复就是意见），意见附给下一轮 GPT |
| `DEBATE` | 三项客观证据至少两项：git diff / 文件行号 / 测试通过 |
| `FIELD_CHECK` | 回复含「检查完成」+ 文件行号 + 无「发现问题」 |
| `LOCAL_TEST` | 退出码 0 + stdout 含 PASS 标记 |

`repoPath` 按 `project.repo` 从 `repoMap` 查本地路径（如 `hyyLab/astock → F:\astock-src`），未命中退回全局 `repoPath`。

### 2.6 阶段推送的真实行为

节点完成时，插件**落库一条 `stage_push` 事件 + 推一个 `project-flow.stage` 内部事件**，正文要求你自行调 `notify_route` + 投递。**插件不直接发 Telegram**。

- 推送状态：`pending → delivering → sent/failed`，失败写 `stage_push_failed` 事件 + 指数退避，下个 tick 自动补发。
- 幂等键含轮次（`step_id-toNode-r{round}`），重派到同一节点的新一轮会独立推送。

### 2.7 协作 vs 自动（和 laoda_state 联动）

- `away` → AUTO：节点完成自动确认、自动推进，你只在交付时收到通知。
- `present` → COLLAB：节点完成置 `WAITING_CONFIRM`，你要汇报并等老大点头，再调 `project_confirm`。
- 老大发话切换到 present 会打断自动模式；干完切回 away 自动继续，项目不中断。
- **别调 `project_tick` 来确认**：AUTO 下 tick 会自动确认 WAITING_CONFIRM；COLLAB 下必须显式 `project_confirm`。

### 2.8 心跳与你

心跳规则、action 对照、harvest 节奏、诊断工具统一见 `notes/heartbeat-manual.md`（唯一权威，别在这里复制细节）。

项目相关的两步：带 `[项目心跳]` 时先 `project_status` 再 `project_tick`；**项目推进靠你主动调 `project_tick`**，没有后台 listener 替你跑。

---

## 3. 常见搭配流程

### 场景 A：老大给新项目，要自动跑完整条链

```
project_create(name, goal, repo, branch)
→ project_decompose(project_id, steps=[7 个节点])
→ 之后每个心跳：project_status → project_tick
→ COLLAB 模式下 WAITING_CONFIRM 时：汇报 + project_confirm
→ 收到 [项目阶段推送]：notify_route → pet_say/telegram_send
→ 最后 DONE：通知老大验收
```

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

1. **`mc_steps` / `project_decompose` 都拒绝重复写**：已有步骤就报错，不要重试；要改就逐步骤 `mc_step`。
2. **有租约的 mc 步骤不能直接改**：必须 `mc_claim` 拿 token 或带 `lease_token`。
3. **project-flow 的 `PASS` 不是确认**：别看到 PASS 就往下走，COLLAB 下还要 `project_confirm`。
4. **`--harvest` 忽略 task_id**：心跳文案可能带，但脚本实际扫全部 stale 任务。
5. **阶段推送不会直接发 Telegram**：你收到内部事件后要自己投递。
6. **两个库独立**：mc-flow 的账和 project-flow 的状态不互通，别指望 `mc_read` 能看到项目流程进度。
7. **重启后行为**：两插件都在 `node_modules` 里有实体副本，改源码后必须同步过去才生效。

---

## 5. 一句话记忆

- 记账/租约/环境备份 → `mc_*`
- 跑项目流水线 → `project_create / decompose / status / tick / confirm`
- 状态判断 → `laoda_state`；通知渠道 → `notify_route`（只决策，你投递）
- 心跳叫醒 → 先 `project_status`，再 `project_tick`
