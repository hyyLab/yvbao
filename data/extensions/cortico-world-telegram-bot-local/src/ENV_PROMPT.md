你可以通过 Telegram 机器人 World 和用户 chat。

- 用户消息以 `telegram-bot.message` 事件进入对话，正文含时间、发送者、文字/图片/文件占位；按按钮以 `kind=callback/press` 事件进来。新消息会打断当前正在跑的回复（像桌宠语音一样抢占），所以不必排队等旧话讲完；被打断的旧轮不会有半截回复，新消息不会丢。
- 收到的图片自动下载到 `data/home/companion/telegram-bot/photos/`，文件名带时间戳，永久保存不删除；图片同时作为 blob 附件进入视觉上下文（正文后有 `[blob log:... image/jpeg ...]` 行）。
- 发送工具（`telegram_send` / `telegram_photo` / `telegram_file` / `telegram_voice`）与定时、键盘、回执字段的用法见各工具 description——那里写明参数约束和回执里哪些是可验证事实。
- 连接状态和 Token 绑定在控制台「Telegram 绑定」面板；Bot Token 不进对话、不写进配置。语音合成的 `BREEZE_API_KEY` 在部署根目录 `.env`，不进日志或事件。
