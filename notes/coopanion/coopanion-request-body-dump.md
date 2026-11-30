# Coopanion 请求体抓取补丁与图片积压排查（2026-11-18 晚）

## 背景
老大问「为什么看视频的时候会推那么多图片」「为什么会积压30张图片」。原因:屏幕陪伴桌宠每 10s 观察一次,变化超阈值就推截图;而 API 是无状态的,每次请求都重发整个上下文,历史截图全部累积在 body 里。之前没有限制,看视频时几十张 base64 截图全塞进每次请求。

## 已打的补丁（都在 F:\pet\Coopanion\resources\app\build\cortico\src\providers\transport\）
1. `history.ts` 22:11:加 `ATTACHED_IMAGE_MESSAGES = 2`,限制随请求携带的图片消息数(默认 2 张最新)。
2. `responses-input.ts` 22:11:配套引用该常量。
3. `response-http.ts` 22:40:fetch 前把完整请求体转储到 `F:\pet\Coopanion\data\logs\last-request.json`,方便检查。备份:`response-http.ts.bak-20261118`。
   - 22:43 修坑:路径单反斜杠被 JS 转义吞掉,改成正斜杠。
   - 22:51 按老大要求:转储时把图片 base64 换成 `[image base64 omitted: N chars]` 占位符(`dumpRequestJson` 函数),真实请求不受影响。文件从 1.6MB 降到 330KB。
   - 22:53 按老大要求:只存第一次请求(`dumpedOnce` 标志),不用每次都覆盖。老大说这只是做个测试。

## 踩的坑
- 第一次转储不生效:路径写的是单反斜杠 `'F:\pet\...'`,在 JS 字符串里 `\p` `\C` 等被当转义符吃掉,变成 `F:petCoopaniondatalogs...`,写入失败还被 `catch {}` 静默吞掉。改成正斜杠 `'F:/pet/...'` 后正常。
- 应用以 tsx 直接跑 `resources/app/build/cortico/src`(boot.ts 入口),改 .ts 源码后重启应用即生效;`dist` 里只有 web 客户端。

## 抓到的请求体结构(2026-11-18 22:45)
- 文件:`data\logs\last-request.json`,1.6MB,OpenAI chat completions 格式
- model: Sage-S2.1-Flash,stream: true,tools: 58 个
- messages: 74 条(system 1 / user 11 / assistant 31 / tool 31)
- 图片:仅 1 张(最后一条 user 消息,最新截图,base64 约 660KB)——积压问题确认已解决
- 系统提示词约 15K 字符

## 相关配置
- 屏幕陪伴:每 10000ms 观察一次,变化超阈值推截图;pushCooldownMs 默认 20000(20s 冷却)
- OCR World(cortico-world-ocr):Windows 自带 OCR,已试过,老大觉得体感一般
## 补丁关闭（2026-11-19 10:40）

- 老大说「把那个开关给关掉」：已把 response-http.ts:186 的转储调用替换成注释行 `// DEBUG dump disabled 2026-11-19 10:40 (request-body debugging done; re-enable when needed)`。dumpRequestJson 函数和 dumpedOnce 标志保留在源码里，要再开时把那行 try writeFileSync 加回去即可。
- **改 .ts 源码需要重启 Coopanion 才生效**（应用以 tsx 跑源码，启动时加载）。重启前 last-request.json 仍会被覆盖。
- 同场整理工作区：tmp-patch/（8 个一次性补丁脚本）整体挪去 archive/tmp-patch-2026-11-18/；handoffs 里 11-18 的 14 份挪去 archive/handoffs-2026-11-18/（留 11-19 的 5 份在 handoffs/）；根目录的 bioagentgpt2-业务流程图.md、obsidian-vault.md 挪进 notes/。
