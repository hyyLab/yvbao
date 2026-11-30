# Coopanion 附图上限改动（2026-11-18）

## 为什么改

屏幕陪伴每轮推一张截图进上下文，`renderMessagesWithMedia` 会把上下文里**所有**消息的图片都转成 data URL 塞进同一个请求。累积到 30 张时上游以 413 拒了一次（`Model service rejected a request with images`），并且带图的大请求更容易被上游中途掐断流（`Chat transport ended without finish_reason`，status 0，21:20–21:31 共 6 次）。

## 改了什么

`F:\pet\Coopanion\resources\app\build\cortico\src\providers\transport\history.ts`

- 新增导出常量 `ATTACHED_IMAGE_MESSAGES = 2`：一条请求最多两条消息带图。
- `renderMessagesWithMedia` 先倒序找出最近 2 条含图的消息，只给它们附图；更早的消息只留正文里的 `[blob …]` 行。opts 里可传 `maxImageMessages` 覆盖。

`F:\pet\Coopanion\resources\app\build\cortico\src\providers\transport\responses-input.ts`

- 同样只给最近 2 条带图的记录附图（Responses API 那条路，换供应商时会走到）。

## 备份

同目录下 `history.ts.bak-20261118`、`responses-input.ts.bak-20261118`，要退回直接改名覆盖。

## 注意

- 改的是 build 产物，**应用更新/重装会覆盖**，到时候要重新打这个补丁。
- 生效要重启应用。
- 2026-11-18 22:05 左右老大把 `data\home\companion\data\media` 里 1317 张截图（948MB）全删了；会话里那 61 个句柄还在，读不到文件就直接跳过，不会报错。
