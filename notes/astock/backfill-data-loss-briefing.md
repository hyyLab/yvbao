# astock 60 日回补数据丢失案 · 会诊简报（2026-11-26 01:00）

## 现象

- 11-25 22:46 跑 `bun scripts/collect-daily.ts --days 60`（日志 `F:\astock-src\collect-60d.log`，85.8s，验收清单显示成功，情绪温度 78.4）。
- 但现在查库：`sentimentDaily` / `dailyMarket` / `boardHistory` / `limitUp` / `brokenLimit` / `limitDown` 的 `tradeDate >= 2026-11-12` 全部 **0 行**；`dailyStock` 却有 11-12~11-25 的数据（11-24 有 481 行）。
- 简报页 `#/briefing` 因此显示 11-11 的旧数据（情绪表最后一条是 11-11，74.3°）。
- `collectLog` 有两条 success：id=1 `2026-11-11~2026-11-24`（11-24 22:02），id=2 `2026-08-25~2026-11-24`（11-24 22:48）。

## 已排除

- 不是「没写」：日志里 INSERT 语句齐全（LimitUp 44 条批次、BrokenLimit 7、BoardHistory 34、SentimentDaily 1 条含 60 组 VALUES、DailyStock 772 条批次），每批后都有 COMMIT，全程 0 ROLLBACK、0 报错。
- 不是「写到别的库」：全盘只有 `F:\astock-src\prisma\dev.db` 一个库文件（97MB，最后写入 2026-11-26 00:59）。
- 不是「CollectLog 没写」：它写成功了，偏偏主数据没了。

## 疑点

1. **同一时刻有两个连接**：dev 服务器（next dev，pid 19728，端口 3000）一直开着，Prisma 默认连接池；回补脚本 bun 又开一个连接。SQLite 单写者，理论上会报 `SQLITE_BUSY`，但日志里没有——可疑。
2. **COMMIT 了却没落盘**：日志显示 COMMIT 正常返回，但数据不在。可能：a) 日志的 prisma:query 是「发出去的语句」，不代表执行成功（log: ['query'] 只记查询事件）；b) 事务被外层静默回滚；c) 写进了 WAL 但 WAL 丢失/未 checkpoint（现在没有 dev.db-wal 文件）。
3. **dailyStock 有数据、其他表没有**：dailyStock 的插入（334 行）在 limitUp 插入（525 行）**之前**。也就是说写入在 dailyStock 之后、limitUp 附近断掉，但进程没崩、后面还继续跑完了 7.4/7.5 并写了 CollectLog。这不像进程被杀，更像**那一段的写入被静默跳过或回滚**。
4. 老大说这网站之前是智谱 GLM 帮着弄的，可能有历史遗留代码/配置（未确认）。

## 多 agent 修复战果（2026-11-26 01:00–01:55，CodeBuddy + SCNet）

老大 01:12 起拉了两个 agent 组队会诊，用共享信箱（F:\astock-src\mailbox\）调度。

- **风险点 2（前置校验）✅**：collect.ts L141 后新增 missingPoolDates 校验（缺 key 抛明确 Error，写库前拦截）；poolsOf() helper 替换非空断言。空日语义已实测确认：fetchAllPools 空日 = key 存在 + 三空数组，只按 key 判缺失。
- **风险点 3（去重收口）✅**：uniq* 计算上移到 7.4 循环后，新闻抓取/题材情绪聚合/summary 全部改用去重后数据；brokenCount/limitDownCount/sealRate 同源。回归对账：涨停51/炸板30/封板率63.0%/情绪43.8，库内三处口径完全一致。
- **风险点 1（事务包裹）✅（01:45 交活）**：8 表删写 + collectLog(success) 进单事务（timeout 60s），7.1 三个 upsert 留事务外；db.ts 加 ensureSqlitePragmas()（WAL + synchronous=NORMAL + busy_timeout=20000）+ 代理重建 client；.env 加 socket_timeout=20；采集入口有界重试（P1008/locked/timeout，2 次，3s/8s）+ 收尾 wal_checkpoint(TRUNCATE)。采集 71.8s→21.2s；事务回滚注入验证通过（删 11-25 limitUp 后抛错→完整回滚、无 success 日志）。
- **风险点 4/5**：另一会话未落地（CodeBuddy 01:45 核实并如实报告，没编造）；01:51 改派原会话接着做，db.ts 日志分级已随风险点 1 落地（dev=['query','warn','error']）。
- **SCNet 健康检查 ✅（01:47 交活）**：scripts/health-check.ts 264 行、14 项检查（A 采集成功/B 窗口连续/C 行数对账/D K 线覆盖等），当前库全绿；故障注入（删 dailyStock 10 行）命中；D3 停牌误报已按口径修正。P1/P2 留明天。
- **遗留（明天）**：风险点 4/5 落地；提交后行数校验（status=partial）；健康检查 P1/P2 + 报警接入；dev server 需重启才用上 WAL 新模式；dev.db-wal/-shm 要跟主库一起备份。

—— 大肥鱼，2026-11-26 01:55

## 结案（2026-11-26 01:05）

- **重跑修复**：01:03 重跑 `bun scripts/collect-daily.ts --days 60`，数据全部落库：sentimentDaily 61 条（最新 2026-11-25，43.8° 升温→次日降温）、dailyMarket/boardHistory/limitUp 均到 11-25，collectLog 新增 id=3 success。
- **简报页验证**：`GET /api/briefing` 返回 200，tradeDate=2026-11-25，温度 43.8、stage 降温、strategyActive=false、9 个信号、涨停 51 / 炸板 30 / 封板率 62.96%。页面已恢复最新数据。
- **根因未钉死**：重跑成功说明代码本身能写对；原始丢失最可疑的是 dev 服务器（next dev 常驻，Prisma 连接池）与 bun 脚本并发写 SQLite 抢锁，但日志里 0 ROLLBACK 0 报错，无法证实。遗留建议：给 collect.ts 7.2~7.7 写入段包 `$transaction`；采集时尽量避开 dev 服务器写入窗口。
- 附带产出：`scripts/tmp-backtest.cjs`（战法回测脚本，可复用）。

—— 大肥鱼，2026-11-26 01:00
