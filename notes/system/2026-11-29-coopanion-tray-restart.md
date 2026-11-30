# Coopanion 托盘「重新启动」实现位置（2026-11-29 20:05 CodeBuddy CLI 查明）

> 起因：老大在托盘右键菜单点「重新启动」重启了 Coopanion，让我记下代码位置，省得下次断片。GPT（网页 agent）找不到（它只能读 GitHub，本地路径读不了），改派本地 CodeBuddy CLI（hy4flash-free，session 01a22730-a0d9-774d-afa8-a694495fb41d）查清。

## 关键纠错

`build/console/index.js` 是 **console 渲染进程打包产物**——只有 i18n key 和 WebUI 重启对话框，**没有** `Tray`、`Menu.buildFromTemplate`、`app.relaunch`、`spawn`（已验证 0 处）。托盘菜单在 Electron 主进程：`F:\pet\Coopanion\resources\app\app\main.cjs`。

## 托盘菜单（main.cjs）

- `main.cjs:607-617` `trayItems()` 构建菜单模板；重启项在 `main.cjs:614`：
  `{ label: t.trayRestart, click: () => void core.restart() }`
- 中文标签「重新启动」在 `app/i18n/zh.cjs:13`
- `main.cjs:623-627` `popupTray()` → `tray.popUpContextMenu(Menu.buildFromTemplate(trayItems()))`
- `main.cjs:643-656` `buildTray()`；Windows 右键绑定在 `main.cjs:655`：`tray.on('right-click', () => void popupTray())`

## 重启点击后发生什么

`core` 是 `CoreHost` 实例（`main.cjs:266`，来自 `app/core-host.cjs`）。**不是 app.relaunch，也不重启 Electron 本体，只重启被监督的 Core 子进程**：

```js
// app/core-host.cjs:281-286
async restart() {
  await this.stop();
  this.stopping = false;
  await this.start();
}
```

- `stop()`（core-host.cjs:244-279）：IPC 发 `companion:shutdown`，等优雅退出（35s，扩展操作最多再加 65s），超时 5s 后 SIGKILL。
- `start()`（core-host.cjs:85-100）：`fork(core/boot.ts, [], { execArgv: ['--use-env-proxy','--use-system-ca','--expose-gc','--import','tsx'], env: coreEnvironment(...) })` 重新拉起 Core。

## doneRestartSupervised 的来源（WebUI/扩展重启路径，与托盘不同）

- `build/console/index.js:124` 的 `cx()`：POST `/api/run/restart`，按 `capabilities.supervised` 显示 `doneRestartSupervised`（「已结束，等待重新启动」）或 `doneRestart`。
- supervised 能力来自 `CORTICO_SUPERVISED: '1'`（`main.cjs:275`）→ `isSupervised()`（`build/cortico/src/boot.ts:21-23`）→ `bot.ts:1119` 暴露。
- `/api/run/restart`（`build/cortico/src/web/server.ts:1893-1903`）→ `bot.ts:1115-1118`：`requestRestart(loaded.dataDir)` 写 `<dataDir>/.restart-request` + `process.send({type:'cortico:restart'})`，然后 `beginShutdown('WebUI 重启', { closeWeb:false, exit:true })`。
- CoreHost 两条路检测重启请求：IPC `cortico:restart`（core-host.cjs:140-141）；子进程退出后查 `.restart-request` 标志文件（core-host.cjs:172-176），置 `restarting` 并 `start()` 重新 fork。
- 崩溃自动重启：意外崩溃 3 秒后拉起，5 分钟内最多 5 次（core-host.cjs:202-212）。
- UI 每秒轮询 `/api/run/lifecycle`（index.js:125），新部署 ready 后 `location.reload()`；`reloadWait` = 「等待 Coo 的新进程就绪」。

## 结论（托盘 vs WebUI）

- **托盘重启** = `CoreHost.restart()`：宿主发 `companion:shutdown`，然后立刻重新 fork Core。
- **WebUI/扩展重启** = Core 自己写 `.restart-request` + 发 `cortico:restart`，优雅退出后由同一个 CoreHost 在退出时重新 fork。

## 教训

- 网页 agent（GPT 等）读不了本地磁盘路径，本地文件排查直接派 CodeBuddy CLI（或桌面端 CodeBuddy 客户端）。
- CLI 长任务用 Start-Process 脱离会话跑，stream-json 日志落 workspace\tmp\（注意日志是 UTF-16 编码，读之前先 decode）。
