# 主控交接备忘（跨 session 必读）

> 给下一个我：这是 mc-flow 主控流程项目的状态与规矩。先读这个再干活。

## 项目状态
- 分支 main-control-flow（hyyLab/yvbao），旧状态机版已打 tag project-flow-review-final 存档
- 目标：新插件 cortico-world-mcflow-local（主控流程账本），设计书见 docs/mc-flow-design.md
- 开发走派活通道（dispatch_task.py 派给网页 agent），**不走旧 project-flow 通道**
- 阶段：GPT-edge 开发中 → 我验收 → GPT-chrome 找茬 → CodeBuddy CLI 本地测试 → 装进 Coopanion 重启验证

## 铁律（老大定调，见 notes/laoda-on-dispatch.md）
1. 主控永远在决策，账本只记账。没有自动确认、没有判定函数替我拍板。
2. 心跳 = 我的决策点：每跳醒来先读账本（mc_read）再行动。
3. 能力为主，流程为辅；防御只防真会犯的错（由老大拍板）。
4. 不把小弟当人：回复是不可靠输入，验收只信硬证据（diff、测试结果）。
5. 派活验收单第一句要求 agent 回报「我看到的 HEAD」，版本对上才开审。

## CodeBuddy 使用规矩
- CLI 用 **sage** 那个（不是默认）
- 可以在代码/配置里明确写「需要重启 Coopanion」，CodeBuddy 能帮重启
- 重启后我的思路可能变成代码写的思路——重启后先重读本文件对齐
- 随时截屏看运行状态

## 每阶段完成向老大汇报（Telegram）

## 续状态手段（2026-11-29 02:59 老大教）
- 让 CodeBuddy（sage）向主控的 Coopanion 控制台发送**定时备忘消息**：本地执行、到点送达主控。用于跨重启/跨 session 续状态。
- 重启后第一动作：重读本文件 + todo.md 的 mc-flow 进度段，对齐后再干活。
