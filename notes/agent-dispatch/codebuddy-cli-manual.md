# CodeBuddy CLI 使用手册

> 本地小弟（CodeBuddy）的命令行派活通道。派活规矩见主控守则插件第一节，本文件只记 CLI 用法与环境。
>
> 2026-11-29 15:05 老大定调（选型规则）：读/改本地项目优先用桌面端 CodeBuddy 客户端——它有会话上下文，能命中缓存，最快；CLI 每次新起进程是白纸，项目结构、读过的代码全要重读，又慢又费 token。CLI 只留作最后一步本地终验（跑测试、真机回归这类一次性活）。
>
> 2026-11-28 01:10 更新：长任务必须用 Start-Process 脱离会话跑（详见派活纪律第 3 条），直接 sh 拉起会被连坐杀掉。日志落 workspace\tmp\，心跳查岗。

## 安装与登录

- 路径：`F:\tools\codebuddy-cli`（npm 包 `@tencent-ai/codebuddy-code@2.187.0`）
- 命令：`codebuddy` 或 `cbc`
- 登录：2026-11-26 10:00 老大扫码登录成功（中国站）。`codebuddy -p "回复一个字：好"` → 回「好」，链路通。
- `codebuddy /login` 不是命令；登录要在 TUI 里 `/login`，或直接启动时引导。

## 基本派活

```powershell
$env:Path = "F:\tools\codebuddy-cli\node_modules\.bin;" + $env:Path
Set-Location <工作目录>
codebuddy -p "任务描述" --output-format json
```

常用参数：
- `-p "prompt"` — 非交互执行（派活用这个）
- `--output-format json / stream-json` — 结构化输出；长任务一律用 `stream-json`（边跑边吐事件，能实时看进度；`json` 要跑完才写，中途是 0 字节，像卡死）
- `-c` — 继续上次会话；`--session-id` — 固定会话 ID
- `--model` — 选模型（见下）
- `-y` — 跳过权限确认（每轮必加，但要注意提示词有没有风险）；
- `--serve` — 起 HTTP 服务（Web UI + REST API），端口自动分配
- `--acp` — Agent Client Protocol 模式（stdin/stdout ndJsonStream）

模型：默认 `hy4flash-free`（免费，已验证）。本地 API：`custom-local:Sage-S2.1-Flash`（2026-11-27 配好，`-p` 实测通过，hy4flash-free 额度用尽时的替代，直接替换重跑无需再问）。可用：`hy4flash-free`、`hy4flash`、`glm-5.3-flash`、`custom-local:Sage-S2.1-Flash`。

## 派活纪律（必须遵守）

1. 一律英文 prompt：中文会被 GBK 编码截断；要中文先 `chcp 65001`。
2. 拿结果只取 `result` 字段：别把整段 JSON `ConvertFrom-Json` 后打印——上万行、截断上下文、看着像卡死。用 `Select-Object -Last 1`。
3. 长任务必须脱离会话跑：直接用 sh 拉起的进程挂在本轮 turn 下，turn 断了进程被连坐杀掉（2026-11-28 凌晨实测两次）。正确做法：`Start-Process powershell -ArgumentList '-NoProfile','-WindowStyle','Hidden','-Command',$cmd` 完全脱离会话，日志重定向到文件，心跳查岗。单次工具调用不超 60 秒，不干等。
4. 同类型任务续同一个会话：用 `-c`（续最近会话）或 `-r <sessionId>` 接着发，不要每次新开进程。
5. 确认落地再喊发出去了：任务书 commit + push（或贴全文），`git ls-remote` 确认远端有。

## 可编程调用

- Agent SDK：`@tencent-ai/agent-sdk`（JS/TS），可编程调用。
- 交互式 TUI 工作目录：`F:\tools\codebuddy-cli\workspace`（cmd 窗口）。
