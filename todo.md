# 待办(2026-11-30 深夜瘦身版,只留挂起的)

## 挂起中

- **PG 密码轮换**(等 137.180 开机):astock-pg 容器密码 astock_dev 已进公开仓库历史,开机后 ALTER USER 换密码→更新本地连接配置→更新 notes/remote-node-137-180.md。
- **audit SKIP 3 World 门禁缺口**:scripts/audit.mjs 有 3 个 World 被 SKIP,要补门禁。
- **workspace/tools/dispatch_task.py 同步**:F:\tools\panel\agent-mailbox\panel\dispatch_task.py 的 _load_panel_module 修法已落地,workspace/tools/ 下旧副本未同步。
- **astock /api/strategies 挂起**:已诊断未修复(problem/2026-11-30-api-strategies-hang-diagnosed.md),GPT P0 方案在案,等老大拍板派工。
- **插件瘦身**(老大提过):删 project-flow(已 DEPRECATED+门控关),mc-flow 接管,laoda_state 保留。
- **桌宠定位插件**(老大提过):给桌宠加鼠标/元素坐标定位能力,点 UI 按钮更准(现有 ocr_find 可先顶着)。

## 已完成(2026-11-30,细节在 git 历史/任务库/notes)

- yvbao 设计评审三轮+终极方案施工+五项修复+两个小尾巴+telegram 抢占+提示词瘦身,全部推送。分支 codebuddy-ultimate-plan 最新 552096b。
- A+B 交接补丁、estimateTools 崩溃修复、agent-mailbox 生产修复。
- tmp/ 清理:96→9 个文件(删 89 个,腾 30MB;astock-dev3 日志被进程占用暂留)。
