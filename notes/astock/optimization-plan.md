# astock 网站优化方案（2026-11-27 四 agent 交叉汇总）

> 4 单派活（chatgpt-edge / deepseek / gemini / grok），全部 REVIEW 收回。

## 共识（四家都指向）

- **数据库索引**性价比最高（Gemini 评分：体验4/成本1）
- **缓存策略**第二（Next.js 缓存/ISR，复盘数据按日更新，不必每请求全量渲染）

## 优先级（我排的，等老大拍板）

1. **复合索引**：交易日、股票代码等高频 where/orderBy 字段（DeepSeek：避免全表扫描）
2. **Next.js 缓存/ISR**：按需 revalidate，别一刀切 force-dynamic（DeepSeek 坑3）
3. **WAL 模式 + connection_limit=1**：解决 SQLite 读写锁（DeepSeek 坑1；与 astock 数据丢失案风险点4 呼应——dev server 重启才生效）
4. **长列表虚拟滚动 + memo**（Gemini 第3位）
5. **软更新 + 错误兜底**（Grok：keepPreviousData、缓存兜底+「数据可能过时」时间戳、Suspense 流式渲染压 CLS）
6. 换轻量图表库 / 采集脚本并行化（性价比低，最后）

## 二期（架构级，动静大）

- ChatGPT：统一数据访问层（九视图查询封装 Service，别让页面直连 Prisma）
- 采集与展示解耦（独立任务调度+状态管理）
- 增量采集幂等回补（按交易日 Upsert）
- 数据质量监控（完整性校验/失败重试）

## 各家原文要点

- ChatGPT（架构 5 点）：统一数据层 > 采集解耦 > 增量幂等回补 > 索引 > 数据质量监控；实施顺序先数据层再性能后质量。
- DeepSeek（5 坑）：① SQLite rollback 模式读写互斥→WAL+connection_limit=1；② N+1→include；③ force-dynamic 滥用→按需 revalidate；④ RSC payload 膨胀→纯展示子树下沉客户端组件（实测 -42%）；⑤ 无索引→复合索引+partial index。
- Gemini（排序）：索引(4.0) > 缓存/ISR(2.0) > memo/虚拟列表(1.6) > 轻量图表库(1.17) > 采集并行化(0.67)。
- Grok（3 个盲点）：软更新不闪白、错误兜底不给空白页、Suspense 骨架屏对齐压 CLS。
