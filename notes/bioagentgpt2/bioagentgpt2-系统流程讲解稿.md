# BioResearch Agent 系统流程讲解稿（新手版）

> 2026-11-23 整理。按「一次任务从生到死」的执行顺序走，每个函数标清楚：在哪个文件、做什么、为什么要有它。
> 读法：先通读一遍有个整体印象，然后打开对应文件对着代码走，一遍就能记住。

## 0. 全景：三层结构

```
浏览器/前端
   │  HTTP (FastAPI)          backend/api/main.py
   ▼
SQLite 表（任务表 + 队列表 + 事件表 + 审批表…）   backend/db/models.py
   │  轮询                     backend/services/tasks.py
   ▼
Worker 线程 → LangGraph 图     backend/agents/graph.py
   │  每个节点调一个 agent
   ▼
ReAct 循环 → 白名单工具        backend/agents/react.py + backend/tools/
```

一句话：**接口只管登记排队，后台线程跑图，图里每个节点是一个 agent，agent 只能用白名单工具。**

---

## 第一幕：任务出生（HTTP 层）

### 1. `POST /api/tasks` → `create_task()`（main.py:275）

- 干嘛：校验 project 存在 → 往任务表插一条记录（`task_status="queued"`）→ 建任务目录 → 往队列表插一条 pending → **立刻返回 task_id**。
- 为什么：分析要跑几分钟到几小时，HTTP 不能干等。所以接口只做「登记 + 排队」，真正的活在后台。这就是异步。

### 2. `enqueue()`（services/tasks.py）

- 干嘛：把 task_id 写进 TaskQueue 表，status=pending。
- 为什么：接口和 Worker 不直接说话，全靠 SQLite 表通信。谁挂了都不丢数据。

### 3. `WorkerManager._loop()`（tasks.py）

- 干嘛：后台线程每 0.7s 查一次队列表，取最早的 pending → 标 running → 调 `execute_start()`。
- 为什么：把「谁该跑」变成数据库里的一行，天然支持重启恢复——`recover()` 只捞 running 状态的，接着跑。

### 4. `execute_start()` → `runtime.start(task_id, state)`（graph.py:807）

- 干嘛：打包初始 State（研究问题、数据集、配置），调 LangGraph 的 `graph.invoke()`。图开始跑。
- 关键：`GraphRuntime`（graph.py:791）持有 SQLite checkpoint 连接，`thread_id == task_id`。**每跑一个节点写一次 checkpoint**——图停在哪、下一步是谁，都记着。这是后面「暂停等审批」和「重启续跑」的本钱。

---

## 第二幕：图里跑（agent 层，graph.py）

图的结构（`build_state_graph()`，graph.py:723）：

```
supervisor → planner ─┬→ await_user_input → data_qc（信息不够，回头补）
                      └→ data_qc ─┬→ await_user_input（数据有问题，回头补）
                                  └→ human_approval ─┬→ research_manager（批准）
                                                     └→ finish（拒绝）

research_manager ─→ （LLM 在白名单里选下一站）
    ├→ workflow_fastq / workflow_counts   ← 跑生信流程
    ├→ biology_evidence_enrichment / _literature ← 查证据
    ├→ scientific_reviewer               ← 科学审校
    ├→ report_generator → finish
    └→ supervisor_recovery → finish      ← 出问题兜底
（每个专家干完都回到 research_manager，由它决定下一步）
```

三个 interrupt 点（`interrupt_before`，graph.py:801）：`await_user_input`、`human_approval`、`upload_authorization`。跑到这里图就停，等人点按钮。

### 逐个节点

| 节点 | 函数 | 干嘛 | 为什么 |
|---|---|---|---|
| supervisor | `supervisor_node` (475) | 入口，初始化状态 | 图的起点 |
| planner | `planner_node` (494) | LLM 出研究方案（步骤/工具清单） | 先想清楚再动手 |
| data_qc | `data_qc_node` (507) | 检查数据：count matrix、分组合理性 | 数据不行后面全白跑；只看**最终** verdict，中间被挡又自己修复的不算 |
| await_user_input | `await_user_input_node` (529) | 停下来，把澄清问题写给用户 | 信息不够就问，不瞎猜 |
| human_approval | `human_approval_node` (542) | 停下来等用户批准方案 | 人的 gate：花钱花时间的活儿先过目 |
| research_manager | `research_manager_node` (271) | **调度员**：看当前状态，LLM（或无 LLM 时规则）决定下一个节点 | 专家干完都回它这，路线不是写死的，是运行时选的，但只能在 allow-list 里选（`route_manager`，701） |
| workflow_fastq/counts | `_workflow_node` (605) | 跑生信：FASTQ 走 Galaxy，counts 走 PyDESeq2 | 两种数据两种流程 |
| evidence_enrichment/literature | (623/629) | 差异基因 → GO/Reactome 富集、文献 | 结果 0 条也如实写，不编 |
| scientific_reviewer | `reviewer_node` (635) | 科学审校：结果 + 证据 → 意见 | 出报告前再把关一道 |
| report_generator | `report_node` (641) | 汇总所有状态和事件，出报告 | 可追溯：报告里每个结论都能查到来源 |
| supervisor_recovery | `supervisor_recovery_node` (662) | 兜底：路线选错/出错时收尾 | 保证图不会卡死 |

### 节点内部怎么干活：`_run_agent()`（graph.py:445）

每个节点都调它：拿 ToolContext（task_id、db、事件记录器）→ 跑 ReAct 循环 → `_harvest()` 把结果摘回状态。事件每步都写库，这就是前端 Trace 页的来源。

### ReAct 循环（react.py）

- 干嘛：决策 → 调工具 → 看结果 → 再决策，直到 agent 认为做完。
- 两套策略：有 LLM key 用真模型 tool calling；没有就用规则决策，但**工具都是真的**，并如实报告 `model_driven=False`。
- 安全：工具调用次数、重试次数都有上限；LLM 只能从白名单里点菜。

### 工具白名单（tools/registry.py）

- `ToolSpec`：名字、描述、Pydantic 参数模型、处理函数、**允许哪些 agent 用**。
- LLM 永远不能执行任意 shell/python/SQL，只能报一个工具名 + 参数，参数先过 Pydantic 校验，真正的活由确定性 Python 函数干。
- 工具分几类：`deseq2.py`（差异分析）、`enrichment.py`（GO/Reactome）、`galaxy.py`（FASTQ 远程流程）、还有别的。

---

## 第三幕：人介入（审批回路）

图停在 interrupt 后，任务表状态变成 `awaiting_plan_approval` 之类。前端轮询 `GET /api/tasks/{id}` 看到，弹出审批框。人点按钮：

| 接口 | 干嘛 |
|---|---|
| `POST /approve` (main.py:332) | 写 Approval 表 → `decide_approval()` → `enqueue(mode="resume")` 重新入队 |
| `POST /reject` (339) | 同上，决定是 reject，图走 finish |
| `POST /provide-input` (353) | 回答澄清问题，写进状态 |
| `POST /authorize-upload` (362) | FASTQ 上传外部 Galaxy 前的知情同意，**记录在案** |

Worker 取到 resume 任务 → `runtime.resume(task_id, updates, as_node)`（graph.py:810）：把人的决定 update 进状态，再 `invoke(None, cfg)` 从 checkpoint 继续。
- 细节：`as_node` 必须给，不然 LangGraph 会把更新当成上一个节点的输出重新路由，await_user_input 的数据复检就被跳过了——注释里专门写了这个坑。

---

## 第四幕：看结果

| 接口 | 给什么 |
|---|---|
| `GET /api/tasks/{id}` | 状态三件套：task_status + current_stage + checkpoint |
| `GET /api/tasks/{id}/events` | 整条 Trace（每个 agent 每步干了啥） |
| `GET /api/tasks/{id}/events/stream` | SSE 实时推 |
| `GET /api/tasks/{id}/results` / `report` / `evidence` / `files/...` | 结果文件、报告、证据 |

---

## 走一遍的顺序建议（带你走时按这个来）

1. `main.py:275` create_task —— 任务怎么出生
2. `tasks.py` WorkerManager —— 谁把它捡起来
3. `graph.py:723` build_state_graph —— 图长什么样（先看这张图）
4. `graph.py:445` _run_agent —— 节点里怎么调 agent
5. `react.py` —— agent 怎么决策和用工具
6. `registry.py` —— 工具怎么被关进白名单
7. `main.py:332` approve —— 人怎么把停下的图推回去
8. `graph.py:810` resume —— 图怎么从 checkpoint 接着跑
9. `report_node` + 结果接口 —— 最后怎么交卷

## 三个最容易懵的点

1. **为什么接口返回了任务还在跑？** —— 异步：接口只登记排队，Worker 后台跑。
2. **图怎么知道停在哪？** —— SQLite checkpoint，每节点一写；interrupt 前强制停。
3. **LLM 会不会乱来？** —— 三重锁：路线只能选 allow-list 里的；工具只能点白名单；参数过 Pydantic。没有 LLM 时退化成规则决策，工具照样是真的。
