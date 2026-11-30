# 首节课作业：任务链路图（浏览器 → 结果/事件）

> SCNet 教案《模拟GPT2首节课》作业 1：画出这条链路，每个箭头标注「写入了什么」。
> 2026-11-20 夜，陪老大过完首节课后画的。

```mermaid
flowchart LR
    A["浏览器\n(Swagger / 前端页面)"]
    B["FastAPI\n(create_task)"]
    C["SQLite\n任务表 + 队列表"]
    D["Worker\n(WorkerManager._loop)"]
    E["LangGraph\n(runtime.start)"]
    F["结果 / 事件\n(任务表 + events 表)"]

    A -->|"① POST /api/tasks\n请求体 JSON\n(project_id, research_question…)"| B
    B -->|"② 校验项目存在\n写任务表: status=queued\n建任务目录"| C
    B -->|"③ enqueue 入队\n队列表: status=pending\n返回 task_id"| C
    C -->|"④ 每 0.7s 轮询\n取最早一条 pending"| D
    D -->|"⑤ 标 running\nexecute_start"| C
    D -->|"⑥ 初始 State"| E
    E -->|"⑦ 节点逐个跑\n每步写 checkpoint"| F
    E -->|"⑧ 事件流\n(agent_name, event_type,\ntool_name, status)"| F
    D -->|"⑨ 按 checkpoint 定状态\nawaiting_plan_approval /\ncompleted / failed"| C
    A -->|"⑩ GET /api/tasks/{id}\n轮询读状态"| C
    A -->|"⑪ GET /api/tasks/{id}/events\n看 Trace"| F
```

## 每个箭头写入了什么（文字版）

| # | 从 → 到 | 写入/传了什么 |
|---|---|---|
| ① | 浏览器 → FastAPI | POST /api/tasks，请求体 JSON：project_id、task_name、research_question、analysis_config |
| ② | FastAPI → 任务表 | 校验 project 存在 → INSERT 任务记录，status=queued；建任务目录 |
| ③ | FastAPI → 队列表 | enqueue：INSERT TaskQueue(task_id, status=pending)；**立刻返回 task_id**（HTTP 结束） |
| ④ | 队列表 → Worker | _loop 每 0.7s 查 pending，按 created_at 取最早一条 |
| ⑤ | Worker → 任务表 | 标 status=running，调 execute_start |
| ⑥ | Worker → LangGraph | build_task_state 打包的初始 State |
| ⑦ | LangGraph → checkpoint | 每跑一个节点写一次 checkpoint（图停在哪、下一步是谁） |
| ⑧ | LangGraph → 事件表 | 每步写事件：agent_name、event_type、tool_name、status（Trace 的来源） |
| ⑨ | Worker → 任务表 | 跑完按 checkpoint 定状态：awaiting_plan_approval / completed / failed |
| ⑩ | 浏览器 → 任务表 | GET /api/tasks/{task_id} 轮询，读 task_status + current_stage + checkpoint |
| ⑪ | 浏览器 → 事件表 | GET /api/tasks/{task_id}/events，看整条 Trace |

## 三个关键点

1. **HTTP 请求在 ③ 就结束了**，链路 ④–⑨ 在后台继续——这就是异步：接口只管「登记 + 排队 + 返回 ID」。
2. **接口和 Worker 不直接说话**，全靠 SQLite 里的表通信——谁挂了都不丢数据，重启后 recover 还能把 running 的任务捞回来 resume。
3. **状态要三个一起看**：task_status（整体）、current_stage（阶段）、checkpoint.next_nodes（图停在哪）。
