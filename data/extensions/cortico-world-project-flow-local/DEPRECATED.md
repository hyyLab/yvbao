# DEPRECATED — project-flow 项目状态机（2026-11-30）

## 状态

**日常流程已停用**。默认 `project_flow_fallback.enabled = false`，`project_tick` 返回 `fallback_disabled`。
显式开启后也只作为主控主动调用的 Fallback：回执标 `executionMode:'fallback'`，不隐式触发定时器/事件监听。

## 数据已迁出

- 2026-11-30 执行 `scripts/migrate-project-flow-to-mcflow.mjs --apply`：1 项目 / 7 步骤 / 22 事件已迁入 `mcflow.sqlite3`。
- 对账：迁移项目 7 步骤 / 22 事件 / 2 个 taskId 保留 / 0 孤儿步骤。
- 幂等复跑验证：全 skip，目标库总数不变。
- **迁移后的项目不再由本插件写入**；写入权归 mc-flow。

## 保留什么

- 旧库 `projects.sqlite3` 只读保留（备份在 `data/home/companion/data/_migration-backups/`），供审计回溯。
- 6 个工具代码保留，作为 Fallback 的物质基础；不物理删除。

## 替代方案

- 记账：`mc-flow`（`mc_read` / `mc_step` / `mc_event` / 租约）
- 派活与验证：`dispatch` World（`dispatch_run/status/collect/harvest` + `verify_*`）
- 决策：全在主控；工具只给客观事实，不返回 pass/fail

## 还原点

完整改动前备份：`F:\pet\Coopanion\_restore-point-2026-11-30T12-02-05`
