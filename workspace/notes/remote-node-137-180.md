# Remote node 137.180 (2026-11-29)

## Basic info
- IP: <LAN-NODE-IP> (hotspot subnet, this machine is <LAN-HOST-IP> hotspot host)
- Hostname: <LAN-NODE-HOSTNAME>
- Account: TR
- Connect: `ssh -i C:\Users\Haoyuan\.ssh\<SSH-KEY-FILE> TR@<LAN-NODE-IP> <cmd>`

## Server status (verified)
- sshd service Running, auto-start, listening 0.0.0.0:22
- Firewall rule "OpenSSH Server - Hotspot" only allows hotspot subnet inbound
- ping disabled (ICMP blocked by firewall), does not affect SSH
- Environment: node v16.19.0, git 2.39.1; no python
- Default shell: PowerShell 5.1

## Tests passed (2026-11-29 14:34)
1. Key login OK
2. Remote command execution (echo/hostname/whoami/Get-Date) OK
3. scp file transfer OK (test file at C:\Users\TR\ssh-test.txt)

## Purpose (laoda 14:31)
Add 137.180 to the compute pool: agents can run there, messages/tasks fetched from there, local machine stays the controller. Role TBD (candidates: run collection scripts, backup message source, install python for scripts).

## Workspace (laoda 16:57)
- E: and F: drives are our workspace (~500GB total on these two drives)
- E: has OpenSSH, SSHSetup, workbuddy; F: has deepseek, E_backup_2026-11-29
- TR account is admin; full read/write on all drives; python via `py` launcher (Anaconda at D:\Anaconda, Python 3.11.5, requests/aiohttp/pandas included, git user configured). No mouse/GUI control - SSH command line only.

## Notes
- sshd config at E:\OpenSSH (server installed there), logs at E:\SSHSetup
- Host keys use the system set, first-connect fingerprint accepted into known_hosts
- Remote ops follow same red lines: passwords, deletions, payments - ask laoda first

> Note: this file is intentionally ASCII-only (laoda 2026-11-29: no Chinese labels, he won't read it; avoids PowerShell 5.1 GBK mojibake when editing via scripts).


## 2026-11-29 17:57 追加：137.180 算力节点建成 ✅

- **WSL 3.0.5**：功能启用后内核没装，`wsl --install --no-distribution` 在 SSH 会话里不生效；从 GitHub 下 msi（那台直连超时，本机下载后 scp 过去）静默安装成功。
- **Docker Desktop 29.9.3**：静默安装 `install --quiet --accept-license` 成功；启动后 `docker info` 正常。
- **凭证报错绕过**：SSH 会话里 `docker pull` 报 "error getting credentials"（credsStore desktop 在非桌面会话起不来）。改用 `docker save` 本机导出 postgres:16（164MB）→ scp → `docker load`，绕开 pull。
- **PostgreSQL 16 容器**：`astock-pg`，端口 5432，密码 <REDACTED-PG-PASSWORD>，数据卷 F:\astock-pg-data，--restart unless-stopped。init 需约 1 分钟，别急着 exec。
- **数据灌入**：本机 `pg_dump -Fc`（45.7MB）→ scp → docker cp → pg_restore，库 321MB。验证：DailyStock 69088 条，2025-12-30 ~ 2026-11-27，与本机一致。
- **本机连远程库**：`docker run --rm -e PGPASSWORD=<REDACTED-PG-PASSWORD> postgres:16 psql -h <LAN-NODE-IP> ...` 通。注意表名大小写敏感（"DailyStock" 要带引号，PowerShell 里引号转义麻烦，用 sql 文件 + docker cp 最稳）。
- 137.180 定位：**算力节点**，以后回测/批量计算跑它，本机只收结果。
- 老大新增需求：**每日信号扫描器**（收盘后跑全部战法 → 推 Telegram 信号清单：标的/战法/介入价/止损/目标），记入趋势战法项目最终交付形态。
- 老大亲授第 5 条趋势候选：涨停启动→趋势延续（1 个月 ≥2 板 + 筹码集中度>15 或 20 日涨幅>20%），已记 notes/astock/trend-strategy-candidates.md。待查：腾讯自选股「筹码集中度」的量化算法。
