# 趋势战法回测 · 现场状态（2026-11-29 21:40 交接）

## 双账本已归一（重要）
- project-flow prj-1795944658316-yhpm 已按老大指示 **CANCELLED**（21:38）。它卡在 CODE 第 2 轮是僵尸状态：自动裁判只认 file:line 格式，GPT 回复不按格式就被判失败打回，实际工作早往前走了。根因：present 非自动模式 + 老大插话打断了它的节奏，这是设计时没考虑的场景。
- mc-flow mcproj-1ab3ba06-6565-4081-9781-e86c062f7c8c 是唯一有效账本，ACTIVE。**以后只维护这一本，每跳先 mc_read。**
- 剩余步骤（FIELD_CHECK / LOCAL_TEST）老大陪跑人工推进，不再自动派。

## 当前进度
- PLAN✅ → CODE✅(7b90641) → REVIEW+DEBATE✅（元宝评审 6 致命问题，GPT 全认）→ 修码✅（4f505f9+1c65b06，远端 HEAD 1c65b06 已核实）→ FINAL_REVIEW✅（元宝 CONDITIONAL PASS）
- **第 3 轮修码在跑**：wk-chatgpt-edge-1795959538（21:38 派），3 件活：①历史市值欠账（collect.ts:337，补源或写死"当前库不可产出收益结论"）②CLI try/catch + summary.json + 文档同步 ③停牌占仓 maxPendingExitDays 死配置 + B 策略题材门槛被 __RET5_ 分桶回退架空（S2 遗留）

## 元宝终审要点（CONDITIONAL PASS）
- 6/6 修复落地无致命回归；加分：涨跌停方向性成交假设顺带修对、题材映射没引入新前视
- 4 条一般风险：加权覆盖率局部静默、停牌占仓、期末成本口径不一致（:211 全额 vs :212 半程）、CLI/文档未同步
- 关键认知：现在跑回测会在 A 策略就报错——是数据欠账不是代码退步

## 今晚踩坑复盘（老大纠偏，已内化）
1. 上下文清空后规矩丢失 → 规矩写 CONSTITUTION.md，任务状态落盘本文件
2. 交接只读最新一份 → 多读几份 + 蒸馏版 notes/2026-11-28to29-handoff-distilled.md
3. CDP 旧版串轮问题已由工作区未提交修复解决，不用记。
4. 派单提示词别写「讲人话」——报告是给我看的，我提炼给老大
5. 长回复落地成文件只读摘要，不整段灌上下文
6. 派单绕 argv 限制：tmp/dispatch-*.py 启动器 + Start-Process 脱会话跑

## 待办
- 等 wk-chatgpt-edge-1795959538 回来（--collect / --harvest），核对 3 件修活
- agent-mailbox 的 CDP 修复提交 push（问过老大，还没等到明确答复，下次心跳再问）
- FIELD_CHECK / LOCAL_TEST 老大陪跑
