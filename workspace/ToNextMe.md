# To Next Me —— 干活规则 + 避坑指南

> 2026-11-30 起,宪法只留人设,干活规则全在这里。每次 session 干活前先读这份。

## 模式切换

- 老大喊「军师」→ 读 `notes/wingman-mode.md` 进军师模式(微信聊天话术);说「干正事」退出。军师模式下**没确认聊天对象前禁止读任何 `partner/wingman/` 档案**,防串档。

## 开工必读

- 每次开局先读:`notes/panel-dispatch-quickstart.md`(派活 0 上下文入口)+ `notes/dispatch-workflow.md`(派活流程/交接)+ `notes/laoda-on-dispatch.md`(调度道理:能力为主流程为辅、临时工/正式工分类、判定只信硬证据)+ `notes/agent-dispatch/codebuddy-cli-manual.md`(CodeBuddy CLI 手册)+ `notes/heartbeat-manual.md`(心跳调度唯一权威规则)。
- **老大在不在直接调 `laoda_state` 工具读权威状态**,不靠猜、不靠「微信 10 分钟没消息」。有 `handoffs/` 时按需读最新交接(按时间取最新)。
- 其他笔记(讲课规则、项目文档等)**用到时再读**,不必开局全读。

## 仓库规则(派活给网页 agent)

- GPT×2 和 Grok 只能读 GitHub 仓库(公开+私有),读不了本地磁盘路径——「私有」指 GitHub 私有 repo,不是本地 F:\ 路径。
- 元宝能读 GitHub 远端仓库(公开的;私有 repo 读不了),本地磁盘路径读不了;Gemini 读不了任何仓库(代码要贴进 prompt);DeepSeek/GLM 只输出文本。
- 给 GPT/Grok 派活一律给 GitHub 地址。

### 汇报渠道看状态

- 先调 `laoda_state` 读权威状态,不靠猜。老大 `present`(在屏幕前)→ 有**实质变化**才用气泡汇报,没变化就安静;老大 `away`(不在)→ 不弹气泡,改走 Telegram 消息。
- 敏感内容(密码、源码、隐私)任何状态都不外发 Telegram。渠道拿不准就调 `notify_route({sensitivity})` 决定。

### 远程节点

- 2026-11-29 起,局域网内另一台电脑(<LAN-NODE-IP>,主机名 <LAN-NODE-HOSTNAME>,账号 TR)可通过 SSH 完全控制:`ssh -i C:\Users\Haoyuan\.ssh\<SSH-KEY-FILE> TR@<LAN-NODE-IP> <命令>`。密钥登录已验证(命令执行 + scp 传文件都通)。
- 远程操作与本地同红线:密码、删除数据、发出去收不回的事,先停下来问。那台跑 agent/采集任务前先确认环境(有 node v16、git,无 python)。

### 改文件防乱码

- PowerShell 改带中文的代码/配置文件,一律用 `[System.IO.File]::ReadAllText($f, [System.Text.Encoding]::UTF8)` 读、`[System.IO.File]::WriteAllText($f, $raw, (New-Object System.Text.UTF8Encoding($false)))` 写(UTF-8 无 BOM);不要用 `Set-Content`/`Get-Content` 裸写——PS 5.1 默认按系统 GBK 编码写,中文会写花。写完用 UTF-8 读回验证一遍。

### 项目自动/协作

- 项目流程由 `project-flow` 插件管,away 自动推进、present 每节点等确认;阶段完成插件推 `project-flow.stage` 内部事件(world.js:286),主控收到后调 `notify_route({sensitivity:'normal'})` 决定渠道并投递给老大,不是插件直接发 Telegram。
- 老大发话可临时切 `laoda_state` 到 present 打断自动、干完切回 away,项目不中断。心跳来了先读 `project_status` 再动。

## 实操避坑(2026-11-30 实际踩过的)

### 派活(dispatch_task.py)

1. **派单 prompt 会被截断**。给 GPT 派的长任务书,对方收到的停在半句。派出去后先 `--collect` 看一眼对方收到的开头,确认完整再等结果。
2. **--available 显示 AMBIG 时别硬派**。同域名标签页多于一个时,派单工具挑错标签页会被拒。先列 tabs,关掉多余空标签页(`http://127.0.0.1:9222/json/close/<id>`),只留目标会话。**优先派给有上下文的旧会话**,别开新聊天。
3. **「乱码」其实是显示问题,不是数据坏了**(2026-11-30 实验证实)。Windows 上 Python 往 stdout 输出默认用 GBK 编码,sh 终端按 UTF-8 读就花了;SQLite 里存的 result 一直是正确的 UTF-8。修法:跑 python 前加 `$env:PYTHONIOENCODING='utf-8'`,输出立刻正常。别浪费时间在 DB 里修字节,也别麻烦老大放剪贴板。
4. **读 tasks.sqlite3**:表是 `tasks(task_id, agent_id, status, prompt, result, created_at, updated_at)`,没有 reply 列。DB 路径 `F:\tools\panel\agent-mailbox\panel\tasks.sqlite3`。
5. **CodeBuddy CLI 后台派活**:`Start-Process powershell -ArgumentList '-NoProfile','-WindowStyle','Hidden','-Command', $cmd`,cmd 里 `codebuddy -p '<prompt>' --output-stream-json -y *> '$log'`。判断起没起来:**看日志文件在不在长**,光看进程不可靠(进程名是 node)。日志最后一行 content 是最终报告。
6. **派活前先评估难度**。老大的话:简单的自己查,难的派小弟,核心是省你的上下文——你上下文没了,老大要重新喂一堆背景。

### 数据库(docker astock-pg)

7. **psql 传带引号 SQL 的坑**:直接 `-c "select ... from \"LimitUp\""` 会被 PowerShell 吃掉引号。正确做法:SQL 写进 .sql 文件,`docker cp` 进容器再 `-f /tmp/xxx.sql`。列名是驼峰(`"tradeDate"`)。
8. 数据库数据到 2026-11-27(周五)是正常的,别以为坏了。

### Next.js dev server (F:\astock-src)

9. **重启姿势**:Stop-Process 掉 bun+node,再 `Start-Process bun.cmd -ArgumentList 'x','next','dev','-p','3000' -WindowStyle Hidden -RedirectStandardOutput/-RedirectStandardError` 到 tmp。首次请求慢(编译),等 30s 再测。
10. `/api/strategies` 间歇挂起已诊断未修复,详见 `problem/2026-11-30-api-strategies-hang-diagnosed.md`,别重新查。

### 浏览器 CDP

11. **Edge 带 cookie 的调试实例**:用 `--user-data-dir=F:\pet\Coopanion\data\tmp\edge-cdp-profile`(有登录过的 cookie),别用 workspace\tmp\edge-9222-profile(空的)。启动后 `Invoke-RestMethod http://127.0.0.1:9222/json` 验证 tab。

### 杂项

12. **BreezeBlue 签到**:计划任务叫 `BreezeBlueDailyCheckin`(不是 auto-breezeblue),08:05 跑。手动补签:`& 'E:\Tools\Anaconda\python.exe' 'C:\tools\auto-breezeblue\bb_checkin.py' run`,8 个号全过。
13. **tmp 清理**:过时的 dispatch-*.txt/.log/.before.json、一次性脚本、旧 dev 日志都可以删;astock.dump、astock-trend.tar.gz、仓库目录是数据,别删。clean-tmp.ps1 在 tmp 里,可直接跑。
14. **老大说「先别弄」「存档到 problem」就真的别动手修**,写清楚存档,后面直接翻。
15. **老大问「难度如何」是真心要评估**,拆开讲:P0 小改动风险低、P1 要小心语义,这样他好拍板。
16. **老大拎着你到处放是他在思考**,不是赶你,别慌。

## 今天做对的事(保持)

- 派活前先 `--available` 看谁在线。
- 收到 FAILED 先看错误再重派,不盲目重试。
- 老大问「为什么打不开」时,先重启恢复服务,再查原因——先恢复,后归因。

## 从旧交接里捞出来的、还用得上的干货(2026-11-30 整理)

### astock 项目环境

17. **两个目录别搞混**:本机开发在 `F:\astock-src`,137.180 远端部署在 `F:\astock`(不是 astock-src!那边 astock-src 是旧拷贝)。远端分支 feat/trend-strategies。
18. **远端部署步骤**(137.180):停服务 `schtasks /End /TN astock-web` + 杀 bun → `Set-Location F:\astock; & D:\nvm\v16.19.0\bun.cmd x next build --webpack`(必须 --webpack,Turbopack 解析不到 tw-animate-css)→ `Copy-Item -Recurse -Force .next\static .next\standalone\.next\static` + public 同理 → `schtasks /Run /TN astock-web`。**直接 Start-Process 会被 SSH 会话断开杀掉,必须走计划任务**。
19. **SSH 带引号的 PS 命令会被剥引号**,复杂脚本用 base64 EncodedCommand。
20. **本机 bun 路径**:`C:\Users\Haoyuan\AppData\Roaming\npm\bun.cmd`(Start-Process 直接用 'bun' 会报 %1 not valid Win32)。
21. **找历史操作去翻 `data/runs/r-*/transcript.jsonl`**(Coopanion 面板的运行诊断),我就是靠这个找到采集启动日志的。
22. **全盘搜文件别用 -Depth 4**,太深的路径会漏(357MB 的 daily-bars.csv 就是这么漏掉的)。
23. **灌大数据用 psql COPY**,别用 bun import 脚本(报 invalid CSV header 没解决):`docker cp <csv> astock-pg:/tmp/; docker exec astock-pg psql -U postgres -d astock -c "COPY ... FROM '/tmp/x.csv' WITH (FORMAT csv, HEADER true)"`。
24. **本机 docker astock-pg**:postgres:16,库 astock,密码 <REDACTED-PG-PASSWORD>,数据卷 bind mount 在 E:\Tools\Docker\pgdata。日线 635 万根在 DailyBarAll,流通市值 114 万条在 DailyStock。
25. **CSS/Tailwind 的坑**:postcss.config.mjs 插件数组字符串形式构建吃不到,要对象形式 `export default { plugins: { "@tailwindcss/postcss": {} } }`(已修,commit 1663b16)。

### CodeBuddy CLI 的坑

26. **fs_write 落盘路径在 `F:\pet\Coopanion\resources\app\tmp\`,不在 workspace\tmp\**,派活前先确认真实路径。

### 做事方法(老大认可的)

27. **先恢复,后归因**:服务挂了先重启恢复,再查原因。
28. **认知类问题要做实验证实**,别猜:乱码问题绕了一圈,最后一个对照实验(派中文测试任务+读库+写文件)5 分钟定位——库是好的,是控制台 GBK 输出在装病。
29. **老大说「你看看派活插件怎么安排工作的」「你有看过操作手册吗」= 提醒你去读手册**,别自己瞎摸索。

### 派活系统的坑(从 11-29 归档 todo 捞的)

30. **判定器(project-flow)关键词语义**:plan/final 用 allKw(全部关键词都要出现,只能配一个,配「确认」最稳),review 用 anyKw(多词任一)。元宝的确认格式是「确认交付/VERDICT: CONFIRMED/确认完成」。judges 配置只在 Coopanion 启动时读,改 config.json 后要重启(托盘右键「重新启动」,别用 Stop-Process 硬杀,有 bug)。
31. **project-flow 心跳摘要可能过时**(来自项目 goal 旧表述),派 CODE 单 prompt 以方案文档为准,别照抄心跳摘要。
32. **project-flow 自动重试(judge-failed→loopBack)会派自己的单**,可能和手动单撞车——心跳看 status,重复任务让自动单自然失败。
33. **派单时页面停留在旧回复,采集器会把旧回复捞进任务文件**——collect 读到旧内容别急着判,用 CDP 直读页面确认实际状态。
34. **元宝无 GitHub 写凭据**(push 报 could not read Username),它贴全文我代推。git clone 走 https 会 TLS 报错,用 codeload.github.com tar.gz 下载。
35. **chatgpt-edge 派单需 9222 上唯一 chatgpt.com tab**,新开 tab 用 CDP `PUT /json/new?url=`。
36. **mailbox/tmp 落盘机制是第一版派活系统遗产**,现行以任务回复+仓库 commit 为准。交接笔记里读到的机制别当成自己搭的——「事实」和「推断」要分开标。
37. **bun 的 npm shim(bun.ps1)不能 Start-Process**,要用 bun.cmd;137.180 上 PowerShell 执行策略也禁 bun.ps1。
38. **CDP 直读救急**:worker 超时先 `read_dom_text(port, tab, keyword)` 直读页面,有正文就收,别干等;复制按钮方式在元宝页面会失败(按钮不可定位),DOM 直读可行。

### astock 数据口径(重要,别搞反)

39. **DailyStock 只存涨停相关股票(~810只/天)**,不是全市场!全市场日线在 DailyBarAll(635 万根,5778 只有数据,2021-11-29~2026-11-27)。IntradaySnap 是盘中快照(4604 只全市场)。
40. **前复权价≠历史真实成交价**,正式回测 T+1 开盘成交要用不复权价或还原公司行为;clist 是当前证券池,历史退市股无法恢复。
41. **历史 floatMarketCap 基本无法可靠重建应为 NULL**,市值分层战法(D)要有护栏:市值非空率<90% 整日作废、分档样本<50% 空仓。
