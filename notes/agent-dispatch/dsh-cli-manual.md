# DeepSeek Harness CLI (dsh) 使用手册

> DeepSeek 官方 Harness 的命令行入口。当前状态：**已安装、未配置 API key，headless 派活尚不可用**。派活总规矩见主控守则插件，本文件只记 CLI 用法与环境。

## 安装与环境

- 命令：`dsh`（全局）
- 包：`@deepseek-ai/dsh@0.2.2-rc.5`（npm 全局安装）
- 路径：`C:\Users\Haoyuan\AppData\Roaming\npm\dsh.ps1`
- Node：v24.14.0（要求 ≥24.9.0）
- 配置目录：`C:\Users\Haoyuan\.dsh`（`profiles/`、`sessions/`、`.credentials.yaml`）
- 官方仓库：`github.com/deepseek-ai/deepseek-harness`
- 安装时需要代理：`$env:HTTPS_PROXY='http://127.0.0.1:7897'`（git/npm 不读 Windows 系统代理）

## 前置：API key（**未配置，阻塞中**）

headless 派活必须要有 DeepSeek API key，否则报：
```
MISSING_CREDENTIAL: llm-deepseek: no API key for provider route "deepseek-official"
```

两种配法（二选一）：
1. **Web UI 写入**：`dsh web` → 打开 `http://127.0.0.1:3080` → Models 页面填 key（写进 `~/.dsh/.credentials.yaml`）
2. **环境变量**：`$env:DEEPSEEK_API_KEY='sk-...'`（只对当前进程有效；要持久就设到用户环境变量）

> 老大配置完成后，把本文件顶部"未配置"改成"已配置"并记日期。

## Profiles（已安装）

`~/.dsh/profiles/` 下有三个：`desktop` / `headless` / `web`。

- `dsh web` — 浏览器 Web UI（默认 `http://127.0.0.1:3080`，`--no-open` 不自动开浏览器，`--port` 改端口）
- `dsh desktop` — 桌面 profile
- `dsh headless` — 单次问答，答案走 stdout、诊断走 stderr（**派活用这个**）

辅助命令：
```powershell
dsh --version                            # 版本号
dsh --dump-config --profile <name>       # 查看 profile 组合树
dsh --dump-config-schema --profile <name># profile 条目的 JSON Schema
dsh --from-default-profile web --profile <name>   # 从 web 模板重建自定义 profile
dsh plugin --profile <name> add <pkg>    # 给 profile 装插件（底层转发 pnpm）
```

## 基本派活（headless）

```powershell
# 单次问答（prompt 当参数，多个词自动拼接）
dsh headless "Review this repo and report the top 3 issues"

# 从 stdin 读任务（适合长 prompt）
Get-Content task.txt | dsh headless -

# 机器可读输出（ndjson 事件流，给脚本解析用）
dsh headless --json "run the tests"

# 续接已有会话
dsh headless --session-id <id> "continue with the fix"
```

**headless 参数**：
| 参数 | 作用 |
|---|---|
| `--json` | stdout 输出 ndjson 运行事件，不是最终消息（给脚本用） |
| `--session-id <id>` | 续接已持久化的 Session；未知 id 报错 |
| `--permission-mode <preset>` | 选权限预设（含续接时） |
| `--approval-policy ask\|never` | 审批行为（选完 preset 后生效） |
| `--add-dir <path>` | 在 workspace-write 下追加一个物理绝对目录（可重复） |

例（带 Git 元数据权限去 commit）：
```powershell
dsh headless --permission-mode workspace-write --add-dir F:\repo\.git "commit the fix"
```

## 派活纪律（遵守主控守则）

1. **短调用**：headless 单次问答可能跑几分钟——按主控规矩，工具调用 ≤15s（默认）不然心跳接不住。长任务用后台进程 + 心跳查状态，不干等。
2. **英文 prompt**：与 CodeBuddy 一致，中文容易 GBK 乱码；要中文先 `chcp 65001`。
3. **只取答案正文**：`--json` 模式输出 ndjson 事件流，别整段打印——按行解析取最终结果。
4. **注意额度**：DeepSeek 官方 API 按 token 计费；长任务先看 prompt 大小。
5. **确认落地**：改仓库的活，派完要 `git diff` / `git ls-remote` 核实，不能只信 agent 说"改好了"。

## 状态

- 2026-11-27：安装完成（`0.2.2-rc.5`），`dsh web` / `--dump-config-schema` 等命令可用。
- 2026-11-27：`dsh headless` 实测报 `MISSING_CREDENTIAL`——**等老大配 API key 后才能派活**。
