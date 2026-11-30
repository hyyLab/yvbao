# 2026-11-30 /api/strategies 间歇性挂起(已诊断,暂不修复)

> 老大 14:03 拍板:先不修,存档到 problem/,后面再改。

## 现象

- `GET /api/strategies` 间歇性挂起,60s+ 超时;冷启动请求反而 1-2s 正常。
- 其他端点(/api/review/latest 等)一直正常(20-800ms)。
- 重启 dev server 临时恢复,过一会儿又挂——「重启就好、过会儿又坏」。
- dev 日志挂起期间出现 prisma:query 全表扫描(OFFSET 分页,WHERE 1=1 ORDER BY ... OFFSET)。

## 排查过程

1. 13:35 发现打不开,重启 dev server(bun x next dev -p 3000,工作目录 F:\astock-src)后恢复,`/api/strategies` 0.1s。
2. 13:40 又挂。13:51 老大建议杀掉重启,重启后 1.1s 恢复。
3. 13:42 老大指示让 CodeBuddy CLI 去查(派活:简单自己查,难的派小弟,省主控上下文)。CodeBuddy 诊断完成(13:53 派,13:58 收,日志 tmp/cbc-strategies-diag.log,~685KB stream-json)。
4. 13:47 同时派 DeepSeek 问可能原因(结论一致:连接池被慢查询耗尽/死 Promise)。
5. 13:59 老大指示:不自己修,把问题汇报给 GPT 参考意见。GPT 方案 14:02 收到。

## CodeBuddy 诊断结论

- **索引不缺**:`DailyStock` 有 `@@unique(tradeDate, stockCode)`,排除索引问题。
- **真凶(候选)**:`src/app/api/strategies/route.ts` 的 `inFlight` Map 去重——缓存 TTL 60s,若构建超过 60s,pending promise 的 entry 永远不清理(只在 pending.finally 里清),后续所有 GET 都 await 同一个永不 settle 的 Promise,直到进程重启。
- **触发器**:构建本身重——`strategies.ts:87-91` 三个无界全表 findMany(boardHistory/limitUp/sentimentDaily)占 3 个连接,`strategySealStrength.ts:149-152` dailyMarket 全表,两个 seal 服务并行跑分块 VALUES JOIN。
- **连接池**:`.env` DATABASE_URL 没配 connection_limit,默认 2*CPU+1;竞争端点(candidates.ts:59 全表扫描、intradayPoll OFFSET 查询)可能耗尽连接。

## GPT 修复方案(2026-11-30 14:02,任务 wk-chatgpt-edge-1796018500627)

按风险/收益排序:

| 优先级 | 措施 | 说明 |
|---|---|---|
| P0 | inFlight 超时+abandon | 独立超时 30-45s(按正常构建耗时分布定),超时返回 503/504,从 Map 删除,允许新请求重建;保留 identity check 防旧 Promise 误删新 entry;处理 abandon 后的 unhandled rejection |
| P0 | abandon≠cancel | Promise.race 超时不会取消 SQL,旧查询继续占连接;要限制同 key 超时构建数量或加 retry cooldown,防止变成多个失控后台构建 |
| P0 | 缓存只存成功结果 | 确认 cachedTtl 是不是把 pending Promise 也缓存了——若是,只清 inFlight 不够;原则:只缓存成功构建的最终结果 |
| P1 | TTL 与构建超时解耦 | 拆成 cacheTTL / buildTimeout / retryCooldown 三个参数;别靠加长 TTL 解决 |
| P1 | 限制无界查询 | 三个全表 findMany 加时间窗口或 select 需要的列;chunked JOIN 限 chunk size 和并发;不能截断历史改变策略语义 |
| P1 | 连接池先查再调 | 先确认 Prisma 版本、URL 配置、是否有池等待日志;确认不足再显式配,保证 实例数×连接数 < DB 总量 |
| P2 | stale-while-revalidate | 可选,第二阶段;返回旧数据要带 asOf 和最大 stale age |

GPT 建议实施顺序:先读源码确认 cachedTtl 语义 → 修 P0 → 加可观测性(构建耗时/超时/缓存命中/SQL 耗时/行数) → 限查询负载 → 最后评估 SWR 和连接池。别一次大重构。

验收标准(可测试):构建超时后等待的 GET 都能按时结束;超时后新请求不等旧 Promise;旧 Promise 完成不误删新 entry;失败不污染成功缓存;abandon 后后台查询不无限累积;池耗尽有明确失败路径。

## 相关文件

- `src/app/api/strategies/route.ts`(TTL 108,inFlight 109,GET 117-135)
- `src/lib/services/strategies.ts`(87-91 Promise.all 三个全表)
- `src/lib/services/strategySealStrength.ts`(149-152 dailyMarket 全表;230-237 pairs)
- `src/lib/services/strategySectorFirstSeal.ts`(270-279 pairs)
- `src/lib/services/dailyStockPairs.ts`(CHUNK_SIZE 15,分块 VALUES JOIN)
- `src/lib/db.ts`(PrismaClient,无 pool 配置)
- `schema.prisma`(DailyStock 63-87,unique 84,index 85)

## 状态

- 数据库数据正常:LimitUp/DailyStock/BoardHistory 均到 2026-11-27(周五)。
- 13:51 重启后服务正常,暂未再挂。
- 修复搁置,等老大后续安排。
