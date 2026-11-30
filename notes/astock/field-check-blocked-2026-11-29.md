# 2026-11-29 20:39 现场状态（趋势战法回测 FIELD_CHECK 卡点）

## 项目
- prj-1795944658316-yhpm / 趋势战法回测，RUNNING，节点 CODE 第 2 轮
- GPT-edge 已交付：3 个 commit 到 feat/trend-strategies（7b90641 最新），静态规则核对完成
- GPT 结论：代码已提交但未达真实 DB 运行验收；下一步在有 PG 的机器跑 `bun run backtest:trend all`，先看 coverage CSV，把首次运行结果发回给 GPT 继续核查

## 老大指令（20:38）
- 「停停停」——我抢跑了：GPT 还没确认完就自己去 137.180 跑 FIELD_CHECK
- 已道歉，等老大发话再继续

## 137.180 环境卡点（已查明，待继续）
- F:\astock 已克隆 feat/trend-strategies，bun install 完成，node 20.18.1 已解压到 F:\tools\node20（v16 太老跑不了 Prisma 6 WASM）
- prisma generate 用 node20 路径已成功
- 卡点：`bun run backtest:trend` 报 `relation "DailyBarAll" does not exist`
- 奇怪点：docker exec astock-pg 里表明明建好了（CREATE TABLE 成功，count=0 行），但 bun 连 localhost:5432 却说表不存在
- netstat：127.0.0.1:5432 有两个监听进程——22316 com.docker.backend 和 24156 wslrelay（docker-desktop WSL 的转发）。怀疑 localhost:5432 实际打到 WSL 里另一个 PG，而不是 astock-pg 容器
- 下一步（等发话）：确认 bun 实际连到的库；要么改 DATABASE_URL 指到正确端口，要么把表建到实际连的那个库；然后跑首次回测，coverage CSV 发回 GPT

## 其他待办
- binance-radar 分支盘点已发 Telegram（7 条分支，6 条未合并 feature），重构方向等老大定
- GPT 回复已读完（CDP 9222 chatgpt tab）
