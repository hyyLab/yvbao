# Agent 路由表（按需读，不进常驻前缀）

> 从 `worlds/think-chinese/ENV_PROMPT.md` 迁出（2026-11-30）。派活时用工具 `dispatch_run {agent, prompt}`；**同 agent 串行，不同 agent 并行**。

## 分工

- 写代码 → chatgpt-edge 优先（最强）；所有 agent 都能写，按任务挑
- 问答 / 调研 → deepseek
- 方案复核 / 交叉验证 / 备用 → yuanbao、gemini
- 逻辑测试 / 边界 → glm5.4（网页端，一天 10 次额度，省着用）
- 方案评审 → scnet（桌面端 SCNet 计算服务）
- 本机 / 最后验收 → CodeBuddy（桌面客户端有上下文，优先；CLI 只留最后一步本地终验）

## 仓库能力

- chatgpt-edge / chatgpt-chrome / gemini：能读 GitHub 仓库（公开+私有），读不了本地路径；能改文件/建分支/commit/push
- yuanbao：只能读公开仓库
- 其他 agent 只输出文本，落地靠主控

## 特殊规则

- GLM：只用 `--send-only`（`dispatch_run {agent:'glm', mode:'send-only'}`），别用 bg；心跳 harvest 补收；单会话串行，别并发
- GLM 禁止生成本地 MD 文档（回复抓取会把文章整篇辑出来，后续消息发不进去）——prompt 里写明「直接在回复里给结论」或只让它跑测试
- 多 agent 改同一仓库：派活前按文件切死所有权；共享文件（入口/config/adapter）只归一人或主控；同时 push 被 non-fast-forward 拒，被拒者 rebase 重推；declare done 前用 `verify_git_diff` / `verify_file_refs` 核实

## 桌面客户端输入（SCNet / CodeBuddy 桌面端）

- 打开目标窗口 → 按坐标定位输入框 → 文字写进剪贴板 → ctrl+v 粘贴 → Enter 发送（不逐字敲、不找发送按钮坐标）
- SCNet 输入框原始像素 (510, 617)；CodeBuddy 桌面端约 (786, 580)（窗口会挪，以截图为准）
- 先逐台截图或用 `pet_cua_focus` 拉前台再定位，别只看一块屏

## 派活前提醒

派活前先确认目标 agent 可用（底层 `dispatch_task.py --available`；`dispatch_status` 只查任务状态，不查 agent 可用性）。`AGENT_NOT_IN_PANEL` 就换人。话术轮换，别对多个 agent 用同一句 prompt。
