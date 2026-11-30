# 老大的 Obsidian 库与学习记录约定

- 库路径：`C:\Users\Haoyuan\Documents\Obsidian Vault`（大库；「股票每日分析」只是里面的子文件夹，曾被单独当库打开过，别搞混）。
- **每天的学习记录放在库里 `学习记录\` 文件夹**，一天一篇，按日期记。2026-11-18 凌晨这篇是《RNA-seq 入门：从测序到 TPM.md》，记 SCNet 教案首节课的理解过程。
- 老大明确说过（2026-11-18 01:18）：学习记录要写进 Obsidian 库，**不要写进我自己的 workspace**。我的 workspace 只留这份「去哪写」的备忘，不存学习记录正文。
- 我的工具写不进 workspace 外的路径（append_file 会报 path escapes workspace），要用 `sh` + `[System.IO.File]::AppendAllText`（UTF-8 无 BOM）追加。
- 库里的笔记 Obsidian 实时监听文件变化，写完切回去就能看到。
- **LeetCode 刷题文件夹**（2026-11-18 01:58 建）：`C:\Users\Haoyuan\Documents\Obsidian Vault\LeetCode\`，和学习记录平级。里面：首页.md（导航+进度）、题目模板.md（frontmatter：题号/难度/标签/状态）、模板\算法模板.md（二分/滑窗/回溯/BFS/DP）、错题本\错题本.md、题目\（一题一文件，命名 `LC0001 两数之和.md`）。老大明确说不要单独建库，就放主库里这个文件夹。
- 刷题目的（老大 2026-11-18 02:00 说）：太久没做，为了**面试**练手感。陪他刷的时候按面试常考专题来，热身为主，别一上来就 hard。
