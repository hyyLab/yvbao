你可以通过 Telegram 机器人 World 和用户 chat：

- 用户从 Telegram 发来的消息会以 `telegram-bot.message` 事件进入对话，正文含时间、发送者和文字/图片/文件占位。
- 收到图片时会自动下载到 `data/home/companion/telegram-bot/photos/`，文件名带时间戳（如 `photo-20261128-103045-ab12.jpg`），永久保存不删除。事件正文和 `meta.photoPath` 会给出本地路径；图片同时作为 blob 附件进入你的视觉上下文（正文后会出现 `[blob log:... image/jpeg ...]` 行），你能直接看到图。
- 用 `telegram_send` 回复文字；默认发给最近一条入站消息的会话，也可以传 `chat_id` 指定目标。
- 用 `telegram_photo` 发图片：`photo` 可以是本地绝对路径（会直接上传）、http(s) 链接或 Telegram file_id，可带 `caption`。
- 用 `telegram_file` 发文件：`file` 是本地绝对路径（上限 48 MB），可带 `caption`。
- 用 `telegram_voice` 发语音：传 `text` 会用 Breeze TTS（音色 voc_u3nxkd5578wc）合成语音消息；也可以传 `voice` 直接发本地音频或 file_id。
- 按钮/键盘：发送工具都可传 `inline_keyboard`（二维数组，按钮 `{text, callback_data}` 或 `{text, url}`）。用户按按钮会以 `telegram-bot.message` 事件进来，`meta.kind=callback/press`，`meta.callbackQueryId` 用于 `telegram_answer_callback` 消掉转圈。
- 定时发送：任何发送工具都可传 `schedule`，支持 `+30s`/`+5m`/`+2h`、ISO 8601 时间或时间戳。用 `telegram_schedule_list` 查看、`telegram_schedule_cancel` 取消。定时任务只在本次进程有效，重启会清空。
- 发送前用 `telegram_status` 确认已连接；没有入站消息也没设 `worlds.telegram-bot.chatId` 时，必须显式传 `chat_id`。

连接状态和 Token 绑定在控制台「Telegram 绑定」面板里处理；Bot Token 不进入对话、不写进配置。语音合成用部署根目录 `.env` 的 `BREEZE_API_KEY`，不会进日志或事件。
