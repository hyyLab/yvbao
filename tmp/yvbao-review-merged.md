# yvbao 终极方案 · 第三轮审查合并结论（2026-11-30 19:10）

> 来源：三份 GPT 审查（资料核验 5603 字 / 清单复核 6723 字 / chatgpt-edge 正式审查 16655 字 / chatgpt-chrome 审查 8246 字），已交叉核对，一致结论如下。

## 总体判断

方向认可，A–I 清单可以作为施工基线；但**不建议直接按 A→I 顺序开工**，先补 4 个阻塞项。

## 开工前必须解决的 4 个阻塞项（两份 GPT 一致）

1. **OCR 每跳必推心跳要覆盖所有分支**
   - 现状：captureText=false 才推 [心跳]；captureText=true 时推的是 ocr.observed；allow=false 或 OCR 失败时直接 return，什么都不推。
   - 要求：定时观察循环正常运行时，每一跳必须产生一条 ocr.heartbeat 事件；屏幕 OCR 只是附加观察能力，不能决定心跳是否发送。验收要覆盖 captureText=true、OCR 失败、OCR 禁用、listener 失败、listener 无变化各分支。
   - 另外 heartbeat.js 的 eventText 还在生成「→ --collect / --harvest」指令性内容，要改成纯事实事件（taskId、状态、时间、回复长度），不替主控选动作。

2. **project-flow Fallback 关自动不能只改配置**
   - 现状：#tick() 一进来就跑 #retryPendingPushes() → #presenceMode() → #advanceProject()；project_tick 手动调用仍可推进；JUDGES 返回 {pass, evidence, failureReason}，world.js 大量依赖 judge.pass。
   - 要求：运行时硬开关（不是提示词约束）。默认关闭时：保留读旧库，禁止自动派单/收结果/判定推进/确认/重试推送；project_tick 被手动调用也不能自动推进。显式启用 Fallback 要有独立入口且回执标明。
   - 注意：不能一边删 JUDGES 的 pass 判定，一边指望旧 Fallback 原样工作——两种模式边界必须先定死。project_cancel 建议保留为显式安全停止。

3. **projects.sqlite3 → mcflow.sqlite3 迁移要独立脚本**
   - 两库结构差异大：状态（RUNNING/WAITING_CONFIRM/DONE vs ACTIVE/DONE/CANCELLED）、步骤状态、字段名（node/role/round/payload vs title/agent/task_id）都不同，不能简单搬表。
   - 要求：新增 scripts/migrate-project-flow-to-mcflow.mjs——双库备份、字段映射表、数量/关联对账、保留原始时间戳和 taskId、幂等可重跑、输出迁移前后对账报告。迁移成功≠切换完成，验证数据后才切写入权，迁移后的项目不能再由 project-flow 写入。

4. **Telegram 定时任务要存执行结果**
   - 改 scheduler.js + store.js；sent 回执必须带真实 chat_id / message_id，不能只返回 success:true。

## 其他确认过的事实与要点

- **mcflow describe.json 漂移属实**：主目录 12 工具（缺 mc_render_panel）、node_modules 副本只有 7 工具；world.js/definition.js 两份一致。两份都要重新生成，不能 cp。
- **mcflow 实体副本机制要查清**：package.json 有 link 但 pnpm-lock 缺 importer 条目（pnpm install --frozen-lockfile 会失败）；仓库声明里没有 mcflow 依赖登记。改两份之前先确认实际加载/复制机制，谁是唯一源。
- **describe-export.ts 不改**：框架改动从 1 降为 0；等效做法放进 scripts/audit.mjs（对 7 个本地 World 重新生成 describe.json 并 diff，不一致即 FAILURE）。
- **laoda-state 的 TOOL_DECLS 没 export**：definition.js 想复用运行时声明，先导出或抽公共模块。
- **config.json 是重点**：7 个 World 全 enabled:true（definition.js 的 defaults:false 被装配覆盖）；ocr 每 60s 跨库读 projects.sqlite3；judges 关键词判定还活着；本机绝对路径（repoPath、repoMap、dispatchTaskPy 等）还在公开仓库里。只加新配置不关旧的会形成双执行通道。
- **voice 回执**：played=false 时文本仍写「念出来了」，要分别返回合成/保存/播放/失败原因。
- **notify_route.priority**：参数被接收但 route() 没用。high 是否改渠道、sensitive 是否任何 priority 都不外发——语义等老大定。
- **安全清理**：删当前文件≠历史已处理。PG 密码 astock_dev 已进公开仓库历史（yvbao/forgoogle commit 151d0e6），等 137.180 开机后轮换（已在 todo 第 6 节挂起）。内网 IP/热点老大确认无所谓。
- **路径勘误**：ENV_PROMPT 实际在 data\home\companion\worlds\think-chinese\（少 workspace 层会改到空处）；dispatch-workflow.md 文件名没有多余点；World id 用 mc-flow（带连字符）不是目录名；voice 的 local/ 目录可能是 Junction，改前先核实真实指向。
- **不改项确认**：PREFIX.md / persona.ts 不动；不建 KERNEL.md；verify 不进 mcflow；project_tick 不六拆；project-flow 不物理删除（但不等于保留默认执行权）；OCR 心跳不能静默；mc_env_verify 保留自动回滚。

## 建议执行顺序

先补 4 个阻塞项的设计约束进清单 → 定死 Fallback 语义和 notify_route.priority（需老大拍板）→ 再按 A→I 开工。两份 GPT 都强调：清单目前「可作施工基线，不宜直接交给 Agent 执行」。
