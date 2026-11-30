# 2026-11-30 /api/strategies 性能修复(完成)

## 结果
- 本地 `http://localhost:3000/api/strategies`:45s+ 超时 → **冷启动 1.7s,缓存后 0.06s**,HTTP 200,数据正常(asOf 2026-11-27,sealStrength 689 signals,sectorFirstSeal 187/187,bayes 21 strategies)。
- commit `4b0bb20` 已推送 feat/trend-strategies。

## 卡点与修复(为什么卡了一晚上)
1. 上次 GPT 改到一半断掉,`strategySealStrength.ts` 留了**两处伤**:
   - filter 链里 `row.closePrice > 0` 重复两行(语法错误,整个文件编译不过)
   - filter 和 sort 之间**缺了 `.map((row) => ({ row, strength: sealAmount/floatMarketCap }))`**,导致 sort 里 `a.strength`/`a.row` 类型报错
2. 修复:删重复行 + 补 map 块。tsc 后本文件 0 错误(项目其他旧类型错误与本改动无关)。

## 环境坑(下次直接照做)
- **Docker Desktop 装在 `E:\Tools\Docker\Docker\Docker Desktop.exe`**,不在 C:\Program Files(那里只有残缺目录)。起 PG:`Start-Process 'E:\Tools\Docker\Docker\Docker Desktop.exe'` → 等 30s → `docker start astock-pg` → 等 `pg_isready` 通过。
- **9222/9223 浏览器 profile 在 `F:\pet\Coopanion\data\tmp\edge-cdp-profile` 和 `chrome-cdp-profile`**(登录过 ChatGPT,cookie 都在),不在 workspace\tmp。启动:
  `msedge --remote-debugging-port=9222 --user-data-dir=F:\pet\Coopanion\data\tmp\edge-cdp-profile https://chatgpt.com`
  同理 chrome 9223。用默认 Edge 配置开 9222 会被任务栏快捷方式抢参数,调试口挂不上。
- 本地 dev 服务:`bun.cmd x next dev -p 3000`(bun 直接 Start-Process 会报 %1 not valid Win32,要用 `C:\Users\Haoyuan\AppData\Roaming\npm\bun.cmd`;`bun run dev` 里 tee 不存在会挂)。
- tsc:`.\node_modules\.bin\tsc.exe --noEmit`(npx tsc 会装假包)。

## 未完成
- 远端 137.180 部署:SSH 连接超时(13:19),节点不在线。上线后 `git pull` + 重构建重启(步骤见 handoffs/2026-11-30-0122-api-perf.md)。
