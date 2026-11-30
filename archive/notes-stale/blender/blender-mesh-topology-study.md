# Blender 网格拓扑学习笔记（鲸鱼娘项目）

2026-11-22 晚开始啃官方文档 + 用 MCP 拆自己的模型。目标：搞明白「为什么代码捏出来的全是圆滚滚的球和锥，真角色有棱有角」。

## 拆 v18 的 Face（whalegirl_v18.blend，MCP 实测）

- Face：1106 顶点 / 2256 边 / 1152 面，全是四边面；顶点度数分布 {4: 1104, 48: 2}——**就是一个 UV 球**（两个 48 度的极点）。
- 所以 v18 的「眼窝」根本不是布线做出来的：EyeWhite 是两个独立小球**穿插**进球面里，靠遮挡关系看着像嵌进去的。HairBack 也是同一个 1106 顶点的 UV 球，套在头上当头发。
- 结论：v18 的可爱 100% 来自「摆放和配色」，拓扑上和 v27 一样是 primitive 拼装。之前我以为 v18 有嵌眼方案可以抄——没有，抄的只是位置。

## 官方文档要点（Blender 5.3 Manual，Modeling > Meshes）

- 网格由顶点/边/面构成；四边面（quad）网格 + 环线（edge loop）是角色布线的标准做法。
- 关键工具（都在 Edit Mode 的 Edge/Face Operators 里）：
  - **Loop Cut and Slide**：沿环线切一圈新边——做眉弓、眼窝、下巴转折就靠它在脸上加环线。
  - **Extrude Faces / Extrude Along Normals**：把面沿法线挤出来——鼻梁、锁骨、裙褶。
  - **Inset Faces**：面内缩——眼睛周围先 inset 一圈再往里挤，就是眼窝。
  - **Bevel**：把硬边倒角——「棱」的来源，全平滑的球没有棱是因为没有 bevel/crease。
  - **Shrink/Fatten、Smooth Vertices**：沿法线推拉、平滑——雕大形。
- 文档 URL 备忘：`docs.blender.org/manual/en/latest/modeling/meshes/structure.html`、`.../editing/mesh/operators/`（edge/loop_cut 等，具体页面路径还没摸准，404 过几次）。

## 下一步计划

1. 在 v27 的 Face 上试 loop cut + inset：给眼眶加一圈环线、inset 出眼窝，看能不能做出眉弓和下巴的转折。
2. 给发束加 bevel/弯曲，别再用光锥。
3. 实在绕不过去的（比如整张脸怎么起形）总结成问题清单交给老大去问 GPT 姐姐。
