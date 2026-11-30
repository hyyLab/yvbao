# DTAE Surv 论文（第一篇小论文）速览

2026-11-21 老大让我看的。PDF：`C:\Users\Haoyuan\Downloads\DTAESurv (10).pdf`（11 页，IEEE 双栏模板）。
作者：Fei Han, Haoyuan Yang, Henry Han, Yanqiong Ren。

- 三个卖点：不确定性感知的自适应 swap noise（按方差+相关性算每个特征的噪声概率）、子空间 Transformer 分层表征、SHAP 可解释性。
- 源码：`E:\PycharmProject\DenosingTransformerAutoEnocder`（与 `Desktop\work\第一篇小论文\源代码` 同一套）。消融实验在 `ablation\`（wo_mask / wo_noise / wo_rec），训练日志在 `ablation\logs\`。
- 状态：今年 2 月投的，至今 under review，没消息。老大担心单组学方法现在市面上少、竞争力不够。
- 我的看法：单组学是差异化定位而非缺点——写成「针对只有单一组学数据的现实场景」；两篇论文（DTAE 单组学去噪、SCRSurv 多组学对齐）是同一套技术栈的两次落地，故事连贯。
- 老大自述：消融实验波动大，论文里选的是最好的值。
