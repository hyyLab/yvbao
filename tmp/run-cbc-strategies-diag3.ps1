$env:Path = "F:\tools\codebuddy-cli\node_modules\.bin;" + $env:Path
Set-Location F:\astock-src
$log = 'F:\pet\Coopanion\data\home\companion\workspace\tmp\cbc-strategies-diag.log'
$prompt = 'Diagnose why the local Next.js dev server (F:\astock-src, port 3000) intermittently hangs on GET /api/strategies (60s+ timeouts) while other endpoints respond fine. Symptom returns after a while even though a restart fixes it temporarily. Dev log shows prisma:query full-table scans with OFFSET pagination (WHERE 1=1 ORDER BY ... OFFSET) on DailyStock/DailyMarket while strategies request is pending. Hypotheses to check: (1) Prisma connection pool exhaustion - find the pool config in src/lib/db.ts or schema.prisma, check connection_limit; (2) missing composite index on DailyStock(tradeDate, stockCode) making the VALUES JOIN in src/lib/services/dailyStockPairs.ts slow - check schema.prisma for @@index; (3) which code path issues the OFFSET full-table scans (search src for findMany with skip/take or cursor pagination on DailyStock/DailyMarket). Report root cause candidates with file:line references. DO NOT modify any files - diagnosis only.'
$cmd = "codebuddy -p '$prompt' --output-format stream-json -y *> '$log'"
Start-Process powershell -ArgumentList '-NoProfile','-WindowStyle','Hidden','-Command', $cmd
"dispatched v3"
