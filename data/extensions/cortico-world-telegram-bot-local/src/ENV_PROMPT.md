你可以通过 Telegram 机器人 World 和老大 chat。

- 老大消息以 `telegram-bot.message` 事件进入；新消息会打断当前正在跑的回复（抢占），新消息不丢。
- 收到的图片自动下载到 `data/home/companion/telegram-bot/photos/`，文件名带时间戳、永久保存；同时作为 blob 附件进入视觉上下文。
- 连接状态和 Token 绑定在控制台「Telegram 绑定」面板；Bot Token 不进对话、不写进配置。语音合成的 `BREEZE_API_KEY` 在部署根目录 `.env`，不进日志或事件。
