# 上游 400 与 response-http.ts 编码事故（2026-11-26 17:17 结案）

## 两件事，别混在一起

### 1. 上游 400（真实服务端拒收，15:40 起至 16:58）
`LLM API 400: Bad Request`，body `{"code":"upstream_request_rejected",...}`，出现在 15:40、16:45、16:58 等。
会话被清空重开后（16:49 `session已清空重开`）400 一度消失，之后仍复现两次。请求体转储里扫过敏感词、也确认没有图片消息，正文没找到明显违规内容 —— **触发原因仍未定位**，下次复现要趁 400 发生时立刻抓 `last-request.json` 做二分（删后半段消息重发）。

### 2. response-http.ts 编码事故（我造成的，已修复）
- 我在 17:03 用 PowerShell `Get-Content -Raw` / `Set-Content -Encoding UTF8` 改这个 UTF-8 文件，中文注释行和下一行声明被合并，`let retryAfterMs: number | null = null;` 落进注释里。
- 后果：`generate()` 第一次循环 `retryAfterMs = null` 抛 `ReferenceError: retryAfterMs is not defined`（17:08 重启后 core.log 明确记录，行 134）。请求在 fetch 之前就崩，被包装成 `GenerationError(status=0)`，设置页提示成「连接或响应流失败」——看着像网络问题。
- 17:13:25 文件被修复（不是我改的），17:14 重启后正常，400/ReferenceError 都没再出现。

## 教训（写进操作习惯）
- **改 .ts 一律用 `[IO.File]::WriteAllText(path, text, New-Object Text.UTF8Encoding($false))`**，别用 `Set-Content`（PS 5.1 的 `-Encoding UTF8` 会加 BOM，默认编码是 GBK，读中文注释再写回就可能串行）。
- 改完**重启应用 + 看 `data/logs/core.log`**，不要只看界面提示文案。
- 备份已留：`response-http.ts.bak-20261126-1703`（11-19 原始版）、`.bak-20261126-1702`。

## 转储补丁现状
`response-http.ts` 第 185–186 行，`dumpRequestJson` 每次请求都写 `F:/pet/Coopanion/data/logs/last-request.json`（图片 base64 已置占位符）。用完记得关掉。

## 顺带发现：sovits 云端合成 402
`worlds.gpt-sovits 云端合成失败: 云端额度不足（HTTP 402）：Insufficient credits`，`https://api.breeze.blue/v1`，从 15:25 一直到现在每次合成都在报。语音实际是本地兜底或不响。要换 key / 补额度，key 表见 notes/breezeblue-voices.md。
