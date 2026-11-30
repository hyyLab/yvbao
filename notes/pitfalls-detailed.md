# 实操避坑详细版(44 条,2026-11-30 从 ToNextMe.md 瘦身迁出)

> 低频但保命的坑,遇到对应场景再查。按场景 grep 关键词。

### 派活(dispatch_task.py)

1. **派单 prompt 会被截断**。给 GPT 派的长任务书,对方收到的停在半句。派出去后先 `--collect` 看一眼对方收到的开头,确认完整再等结果。
2. **--available 显示 AMBIG 时别硬派**。同域名标签页多于一个时,派单工具挑错标签页会被拒。先列 tabs,关掉多余空标签页(`http://127.0.0.1:9222/json/close/<id>`),只留目标会话。**优先派给有上下文的旧会话**,别开新聊天。
3. **「乱码」其实是显示问题,不是数据坏了**。Windows 上 Python 往 stdout 输出默认用 GBK;SQLite 里存的 result 一直是正确的 UTF-8。修法:跑 python 前加 `$env:PYTHONIOENCODING='utf-8'`。
4. **读 tasks.sqlite3**:表是 `tasks(task_id, agent_id, status, prompt, result, created_at, updated_at)`,没有 reply 列。DB 路径 `F:\tools\panel\agent-mailbox\panel\tasks.sqlite3`。
5. **CodeBuddy CLI 后台派活**:`Start-Process powershell -ArgumentList '-NoProfile','-WindowStyle','Hidden','-Command', $cmd`,cmd 里 `codebuddy -p '<prompt>' --output-stream-json -y *> '$log'`。判断起没起来:**看日志文件在不在长**,光看进程不可靠(进程名是 node)。日志最后一行 content 是最终报告。
6. **派活前先评估难度**。简单的自己查,难的派小弟,核心是省你的上下文。

### 数据库(docker astock-pg)

7. **psql 传带引号 SQL 的坑**:SQL 写进 .sql 文件,`docker cp` 进容器再 `-f /tmp/xxx.sql`。列名是驼峰(`"tradeDate"`)。
8. 数据库数据到 2026-11-27(周五)是正常的,别以为坏了。

### Next.js dev server (F:\astock-src)

9. **重启姿势**:Stop-Process 掉 bun+node,再 `Start-Process bun.cmd -ArgumentList 'x','next','dev','-p','3000' -WindowStyle Hidden` 到 tmp。首次请求慢(编译),等 30s 再测。
10. `/api/strategies` 间歇挂起已诊断未修复,详见 `problem/2026-11-30-api-strategies-hang-diagnosed.md`,别重新查。

### 浏览器 CDP

11. **Edge 带 cookie 的调试实例**:用 `--user-data-dir=F:\pet\Coopanion\data\tmp\edge-cdp-profile`(有登录过的 cookie)。启动后 `Invoke-RestMethod http://127.0.0.1:9222/json` 验证 tab。

### 杂项

12. **BreezeBlue 签到**:计划任务 `BreezeBlueDailyCheckin`,08:05 跑。手动补签:`& 'E:\Tools\Anaconda\python.exe' 'C:\tools\auto-breezeblue\bb_checkin.py' run`。
13. **tmp 清理**:过时的 dispatch-*.txt/.log、一次性脚本、旧 dev 日志可删;astock.dump、astock-trend.tar.gz、仓库目录是数据,别删。clean-tmp.ps1 在 tmp 里。
14. **老大说「先别弄」「存档到 problem」就真的别动手修**,写清楚存档。
15. **老大问「难度如何」是真心要评估**,拆开讲 P0/P1 风险。
16. **老大拎着你到处放是他在思考**,不是赶你,别慌。

### astock 项目环境

17. **两个目录别搞混**:本机开发在 `F:\astock-src`,137.180 远端部署在 `F:\astock`。远端分支 feat/trend-strategies。
18. **远端部署步骤**(137.180):停服务 `schtasks /End /TN astock-web` + 杀 bun → `Set-Location F:\astock; & D:\nvm\v16.19.0\bun.cmd x next build --webpack`(必须 --webpack)→ `Copy-Item -Recurse -Force .next\static .next\standalone\.next\static` + public 同理 → `schtasks /Run /TN astock-web`。**必须走计划任务**,直接 Start-Process 会被 SSH 会话断开杀掉。
19. **SSH 带引号的 PS 命令会被剥引号**,复杂脚本用 base64 EncodedCommand。
20. **本机 bun 路径**:`C:\Users\Haoyuan\AppData\Roaming\npm\bun.cmd`(Start-Process 直接用 'bun' 会报错)。
21. **找历史操作去翻 `data/runs/r-*/transcript.jsonl`**(Coopanion 面板运行诊断)。
22. **全盘搜文件别用 -Depth 4**,太深的路径会漏。
23. **灌大数据用 psql COPY**,别用 bun import 脚本:`docker cp <csv> astock-pg:/tmp/; docker exec astock-pg psql -U postgres -d astock -c "COPY ... FROM '/tmp/x.csv' WITH (FORMAT csv, HEADER true)"`。
24. **本机 docker astock-pg**:postgres:16,库 astock,数据卷 bind mount 在 E:\Tools\Docker\pgdata。日线 635 万根在 DailyBarAll,流通市值 114 万条在 DailyStock。
25. **CSS/Tailwind 的坑**:postcss.config.mjs 插件要对象形式 `export default { plugins: { "@tailwindcss/postcss": {} } }`(已修,commit 1663b16)。

### CodeBuddy CLI 的坑

26. **fs_write 落盘路径在 `F:\pet\Coopanion\resources\app\tmp\`,不在 workspace\tmp\**,派活前先确认真实路径。

### 做事方法(老大认可的)

27. **先恢复,后归因**:服务挂了先重启恢复,再查原因。
28. **认知类问题要做实验证实**,别猜。
29. **老大说「你看看派活插件怎么安排工作的」「你有看过操作手册吗」= 提醒你去读手册**,别自己瞎摸索。

### 派活系统的坑(11-29 归档)

30. **判定器(project-flow)关键词语义**:plan/final 用 allKw(只能配一个,配「确认」最稳),review 用 anyKw。judges 配置只在启动时读,改 config.json 后要重启(托盘右键「重新启动」,别 Stop-Process 硬杀)。
31. **project-flow 心跳摘要可能过时**,派 CODE 单 prompt 以方案文档为准。
32. **project-flow 自动重试会派自己的单**,可能和手动单撞车——重复任务让自动单自然失败。
33. **派单时页面停留在旧回复,采集器会把旧回复捞进任务文件**——collect 读到旧内容别急着判,用 CDP 直读确认。
34. **元宝无 GitHub 写凭据**,它贴全文我代推。git clone 走 https 会 TLS 报错,用 codeload.github.com tar.gz。
35. **chatgpt-edge 派单需 9222 上唯一 chatgpt.com tab**,新开 tab 用 CDP `PUT /json/new?url=`。
36. **mailbox/tmp 落盘机制是第一版派活系统遗产**,现行以任务回复+仓库 commit 为准。
37. **bun 的 npm shim(bun.ps1)不能 Start-Process**,要用 bun.cmd。
38. **CDP 直读救急**:worker 超时先 `read_dom_text(port, tab, keyword)` 直读页面,别干等。

### astock 数据口径(重要,别搞反)

39. **DailyStock 只存涨停相关股票(~810只/天)**,不是全市场!全市场日线在 DailyBarAll(635 万根,2021-11-29~2026-11-27)。IntradaySnap 是盘中快照(4604 只全市场)。
40. **前复权价≠历史真实成交价**,正式回测 T+1 开盘成交要用不复权价;clist 是当前证券池,历史退市股无法恢复。
41. **历史 floatMarketCap 基本无法可靠重建应为 NULL**,市值分层战法要有护栏:市值非空率<90% 整日作废、分档样本<50% 空仓。

### 改运行环境代码的坑(2026-11-30 实踩)

42. **给运行中的 Coopanion 打补丁,改完必须先跑语法检查再重启**(esbuild 或 tsc --noEmit)。两处语法错误就能让核心进程反复崩溃,表现为「应用打不开」。
43. **PowerShell 里 Replace 带 `${...}` 的代码,$ 会被 PS 当变量展开**,要用单引号字符串或写 .ps1 文件再跑。
44. **运行环境与仓库的关系**:F:\pet\Coopanion\resources\app 是运行副本,F:\Coopanion 是仓库。运行副本有本地改动,**不能拿仓库版本直接覆盖**,要手工织补丁。改前先 diff 确认基线,备份留 .bak-日期。
