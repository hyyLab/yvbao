# astock 拉长统计时间：完整交付总结（2026-11-28 上午）

## 一句话
把 astock 的统计窗口从 60 天拉长到 220 个交易日（2025-12-30 ~ 2026-11-27），已合入 main（f763286）。

## 流程回顾
1. 方案：`plan-extend-history-window`（GPT 写脚本 backfill-history.ts，东财+腾讯双源）
2. 元宝三轮审：一审 4 个 P0 → GPT 修 3 个；二审 CONDITIONAL PASS + 3 个新回归 → GPT 全修；三审（沙盒实测）N-1 部分修复，给 3 个前置条件
3. GPT 加 noHistory 保险丝（比元宝建议的 2% 阈值更严：非退市/停牌/未上市的双源空一律拦截）
4. dry-run 全过：failedStocks=0, noHistoryUnclassified=0, priceMismatch=0
5. 正式写入：146 万根 K 线、24355 条 BACKFILL DailyStock 记录、28151 条每日涨停记录（涨停 16165/炸板 6811/跌停 5175）
6. verify-history-overlap：重叠日精度 1.0
7. 健康检查：几个 ERROR 是 LIVE/BACKFILL 口径重叠误报（11-27 当天 LIVE 802 条 + BACKFILL 40 条并存），非数据问题
8. main fast-forward 合并 + push 验证（06cfe9e..f763286）

## 环境要点（下次用）
- PG 是 Docker 容器 astock-pg（E:\Tools\Docker\pgdata），机器重启后要 `docker start astock-pg`
- 派活 prompt 一律英文（GBK 乱码）
- 工作区代码文件（tools/、panel 源码）不读，会 400
- 42 条 tsc 基线旧错，别动

## 已知残留（非阻塞）
- corporateInvalid=9 条公司行为异常（已标记不入库）
- ST 历史名称漂移（无数据源，保留为已知风险）
- LIVE dailyConcept 混代（skipDuplicates 静默跳过）
- 健康检查脚本不区分 rowOrigin，回补后会有口径重叠误报

## 通道变更
- 2026-11-28 09:34 起主通道改为 Telegram（微信已删，限制大）。Telegram 支持文字/图片/文件；语音、贴纸待老大接接口。
