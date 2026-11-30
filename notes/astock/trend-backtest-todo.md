# 趋势战法回测 · 待办清单（老大 20:48 确认版）

1. CODE 第 2 轮收尾：chatgpt-edge 统一四条战法规则+修统计（进行中）；C 均线回踩、D 动量轮动还没实现
2. REVIEW：元宝复核代码
3. DEBATE：GPT 回应元宝意见
4. FINAL_REVIEW：元宝终审放行
5. FIELD_CHECK：GPT-chrome 实地抽查
6. LOCAL_TEST：CodeBuddy 本地编译+真跑回测
7. DONE 后跑回测出报告（年化/回撤/Sharpe/分阶段/分市值+与打板战法互补性）→「哪些战法值得上实盘」拍板材料

## 小事
- 回测挪 137.180 跑：需装 bun/tsx 依赖；node20 已解压在 F:\tools\node20（v16 跑不了 Prisma 6）
- 第 5 条候选「涨停启动→趋势延续」（老大亲授）未进回测队列，要查筹码集中度算法
- 137.180 卡点：localhost:5432 连的库可能不是 docker astock-pg（wslrelay 也在听 5432）
# 趋势战法回测 · 待办清单（2026-11-30 01:20 更新）

## 已完成
- ✅ CODE 第 2/3 轮 + REVIEW + DEBATE + FINAL_REVIEW：元宝终审 **PASS**（2026-11-30 01:20，老大剪贴板确认）
  - 六项全过、无回归；残留 3 条建议级（trendBacktest.ts:253 静态报错文案、:273 不可达分支、docs:34 过期描述），不改判
- ✅ 回测报告 + 指数对比：notes/astock/trend-backtest-vs-index.md（四条战法全跑赢上证，仅 D 正收益 +0.7%）

## 待办（按优先级）
1. **补历史流通市值数据源**：capRate ≥ 90% 才能解除 BLOCKED，出真实收益结论（元宝指出的数据前提 a）
2. **B 策略日期化题材成分**：非涨停股的按日题材归属数据（数据前提 b），补上才能重开 B
3. **/api/strategies 性能优化**（进行中，2026-11-30 01:20）：两处 DailyStock 全表读取改精确 (date,code) 对查询 + 接口缓存；已写 dailyStockPairs.ts，strategySealStrength.ts 改完一半（残留一个旧 dailyStockByKey 块要删），strategySectorFirstSeal.ts 还没改
4. 残留建议级修复（trendBacktest.ts:253/:273、docs:34）
5. FIELD_CHECK / LOCAL_TEST 老大陪跑

## 环境备忘
- 本地 dev：localhost:3000（node 20）；远程 137.180：F:\astock（git 仓库，非 astock-src），计划任务 astock-web
- 远端构建：`D:\nvm\v16.19.0\bun.cmd x next build --webpack`，产物要 Copy .next/static 和 public 到 .next/standalone
