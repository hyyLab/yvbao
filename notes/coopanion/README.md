# Coopanion 相关笔记（2026-11-20 整理，2026-11-26 凌晨复核）

关于 Coopanion 本体（桌宠程序）的调研、补丁和问题记录，都收在这个文件夹里。

## 按主题分（每篇开头有日期，按日期读就是时间线）

### 补丁与改动（改了 resources/app 源码的）
- `coopanion-image-attach-limit.md`（11-18）：图片附件上限 ATTACHED_IMAGE_MESSAGES=2，修 30 张截图积压被 413 拒的问题
- `coopanion-request-body-dump.md`（11-18 晚）：last-request.json 转储补丁，11-19 10:40 已按老大要求关闭
- `coopanion-2026-11-19-morning-changes.md`（11-19 上午）：loop.ts 工具调用托底补丁 + 语音气泡顺序定稿（先 speak 后 say）+ Sage 400 诊断
- `coopanion-update-patches.md`（11-19）：v0.2.21→0.2.22 自动更新后补丁可能丢失的备忘（含源码仓库地址）

### 机制调研（没改代码，搞懂原理的）
- `coopanion-bubble-swallow.md`（11-18 上午）：气泡被吞 = preempt 抢占，九次全部对应老大打字/语音；记忆插件是无辜的
- `coopanion-keeppastthinking.md`（11-19 凌晨）：Sage 端点要求历史带 reasoning_content 才续思维链，根因是打断
- `coopanion-handoff-note-slack.md`（11-19 凌晨）：交接笔记预算与三个瘦身旋钮（keepRatio / FOLD_TOKENS / 砍更早段），都还没动

### 事件记录

（原 400 / 内容审核系列三份已于 2026-11-28 删除：400 定性为上游模型输出敏感内容被拦截，本地手册管不住。）

## 关联但没搬进来的

- `notes/breezeblue-voices.md`：BreezeBlue 音色 ID 和 API key 小本本，单独留着。
- `todo.md`：进行中的事（含 Coopanion 瘦身遗留旋钮）。