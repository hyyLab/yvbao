# Coopanion 0.2.21 → 0.2.25 可搬更新清单（调研中，2026-11-30 15:29）

> 老大要求：不整体覆盖本地源码（本地有请求体优化+本地插件），只从 v0.2.25 挑有用的搬。
> 本地安装版 F:\pet\Coopanion（0.2.21）与 F:\Coopanion 仓库的 v0.2.21 **逐文件 MD5 一致**（core/app/packages 全查过），本地改码不在源码树里，在 data\home\companion\（worlds、providers、config）。

## 版本跨度
- v0.2.21(338854e) → v0.2.25(5210501)，主仓 287 文件 +9662/-1947；vendor/cortico 子模块 9569f55(v0.2.16) → cf1216b(v0.2.19)。
- F:\Coopanion 已 fetch v0.2.25 tag；vendor/cortico 的 remote 已改指 Pal-AI-Lab/Cortico，已 fetch v0.2.19。

## 强烈建议搬（修的都是我们遇过的痛点）

### A. 交接 bug（0.2.25 核心，两个 commit）
1. **8149d96** fix(core): Persona 只覆写通知文字，第一次交接之后照常提醒和交接（#847）
   - 根因：Persona 覆写 onDelivery/onOpening/onWorldLifecycle 且不调基类，把「刚交接过」标记的复位挡掉 → 第一次交接后不再交接，上下文涨到模型上限。
   - 改法：core/persona.ts 三个钩子改用基类，只覆写 deliveryNotice 等文字方法。+33/-27，带测试。
2. **5210501** release v0.2.25：交接压不下上下文时只再试一次（Cortico#456）
   - 交接后第一次请求仍超软阈值 → 工作区清单只列顶层再交接一次；还超 → 停止提醒/交接，记 warn/error 写明怎么调（调大「上下文阶段预算」、精简提示词/常驻记忆/停用扩展）。
   - 主要在 vendor/cortico 的 bots/cormini/persona/persona.ts（f4b844bc 引入 handoffFellShort/compactListingAt/handoffUnreachableAt 状态机，9569f55 已含）+ core/persona.ts 不再覆写钩子。

### B. 请求体/附件相关（和老大本地优化同区域，要小心合并）
3. **0216a01** fix(provider-coo): 上下文里的附件每次请求都发，不再只发最近一批（#812）
   - 删掉 packages/cortico-provider-coo/src/context.ts 的 sinceLastDelivery 过滤；ImageFallback→AttachmentFallback（按 mime 判 accepts）。
   - ⚠️ 老大本地有「请求体优化」，如果他的优化就是改的这个行为，搬之前要先确认。
4. **f7f2cc7/64e1987** 旧批次附件/旧 PDF 不再挤掉新截图；Gemini 不预筛 18MiB 内联附件。
5. **6922bf05** 工具回执后紧跟投递时，下一次请求仍带回执里的图片（#603）。
6. **2d790ab** fix(core): 删掉 0.1.2 端点迁移，峰谷计价实例重启不再被改成 coo（#806）——如果老大有 DeepSeek 峰谷实例，这个必搬。

### C. 桌宠体验（独立性强，好搬）
7. **8528930/24a3950** Coo 可以变淡（透明度 0-95%，全屏时自动 40%）+ 鼠标穿透时按住右 Ctrl 可点到 Coo。
8. **e7763df** 用量页「按 World」分组（#837）——多 World 场景有用。
9. **9d8a4a9** 输入超字数上限不再截断（对话页 4000/气泡 500）。
10. **1c81a76/9a6ce50/f2c39d0** 气泡折行等宽、关闭按钮移到气泡外、尾巴不压圆角。
11. **bd7387a** 改屏幕缩放后桌宠重新铺满工作区（#819）；**4e3d503** 拖过双屏交界不闪帧。
12. **60f673c** Core 同端口重启后设置窗口重载（#828）；**77b70ca** 渲染进程退出记日志。
13. **3f01f89** 录音投递与识别解耦，识别服务可独立启停。

### D. 其他
14. **c0e7ee6** 进程崩溃留 minidump（Crashpad\reports）。
15. **a030beb** Windows 更新先校验新文件并支持回滚（#792）。
16. 0.2.23：Gemini 默认模型改 gemini-4-hydrogen（更贵：$1.50/$7.50 per M）。
17. 0.2.22：Gemini/豆包上游可收原声语音输入；WoA 原生版。

## 搬法建议（待老大拍板）
- 主仓改动：在 F:\Coopanion 按 commit cherry-pick 到本地分支（或打 patch），逐个验证。
- vendor/cortico：把子模块指到 v0.2.19（cf1216b）——但 9569f55→v0.2.19 有 38 个 commit，含大量桌面宠物/console 改动，需整体验证。
- 附件相关（B 组）与本地请求体优化可能冲突，最后搬、单独测。
- 搬完跑构建+冒烟：启动、对话一轮、触发一次交接看是否正常提醒。

## 调研过程记录
- vendor/cortico 的 git log 9569f55..v0.2.19 = 38 commits；f4b844bc（交接压不回软阈值状态机）在 0.2.14 就进了，9569f55(0.2.16) 已包含 → 我们 0.2.21 的 vendor 里已有 fallback 状态机，缺的是 core/persona.ts 不覆写钩子那半（8149d96）+ Cortico#456 的「按模型实报输入判断」。
- persona.ts 在 9569f55 已有 handedOff/onBatchEnd 检查逻辑（读过源码确认）。
- tmp/log-*.txt 是各段 commit log 备查。
