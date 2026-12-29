# P2-TF02 编成调整随时可做（含海军重部署）

状态：已实现，42/42 自动回归通过，待实机复验。实现日期 2026-11-30。

## 目标

用户反馈：「海军重部署时也应当可以拆分转移同格 TF——事实上，任何时候都可以转移」。

此前 `tf_reorg_window()` 只在**本方初设环节**与**海军换港阶段**（`move`/`naval`）开放；
`states.move` 的 sequence 白名单还会把拆分/转移动词从空军、陆军、建造三个阶段的动作表里过滤掉。
结果是重部署段（尤其海军重部署 NR）完全看不到编成入口。

## 规则依据

TF 只是同名舰只的组织方式，拆/并同一格里的舰只不消耗活动权（P2-TF01 已按此实现同格转移不置 `moved`）。
跨港调拨本体是「舰只换了港」，仍应受该阶段是否已调动约束。因此：

- **同格**拆分/转移：本方回合内任何阶段都可以做；
- **跨港**调拨：初设、移动阶段（含换港/空军/陆军/建造各段）、战术重部署、海军重部署、
  战略重部署开放；源 TF 本阶段已调动（移动段看 `moved`，重部署段看 `nr_done`）则不再提供。

## 实现

| 步骤 | 实现 | 前端验证 | 自动测试 |
| --- | --- | --- | --- |
| 1. 窗口放开 | `tf_reorg_window()` 改为「非 game_over 即开放」；`tf_reorg_open()` 保持初设按本环节国家、其余按本方；新增 `tf_cross_port_window()` 收紧跨港时段 | 建造段、战斗段、两段重部署里点 TF 格仍出编成面板 | `tools/test-naval-tf-split.js` 第 11 块：战斗段拆分/转移、建造段拆战力、NR 同格与跨港 |
| 2. 白名单 | `TF_REORG_VERBS` 加入 air/naval/ground/construction 四个段的 `segment_actions`，保证 sequence 局里这四个动词不被过滤（finish 动词仍在末尾） | 建造段动作条里仍能点「拆分」而不影响 `finish_construction` | 同上（建造段 case） |
| 3. 各段接线 | `states.combat`、`states.redeployment`、`states.naval_redeployment`、`states.strategic_redeployment` 增加四个动词别名并在 `prompt()` 里调用 `tf_reorg_actions()` | NR 段点 TF 格弹出面板；`nr_done` 里已调动的源 TF 只保留同格入口 | 同上（NR case：先跨港可用、`nr_done` 后跨港消失而同格仍可用、转空解散） |

## 边界与已知差异

- 选港中间态（`naval_destination`、`place_destination`、`move_destination` 等）仍不开放编成，
  避免与待落点选择冲突；`stop_naval` 后可继续。
- 跨港调拨在重部署段不写入 `nr_done`（不消耗该舰本阶段的重部署机会），只受「源 TF 未调动」约束；
  这是本轮的模型选择，已在 NR 测试中固定。
- 混编国籍、50 战力港口上限、CA 偶数战力、拆空保护等既有约束全部保留。

## 实机复验

Solo：① 建造段点开 TF 构成图，点巡洋舰算子 → 拆分为新 TF；② 进海军重部署阶段，两支 TF 同格时
点舰只算子出现「转入」按钮；③ 先把一支 TF 重部署到别的港，再回看它与原同格 TF 的跨港按钮消失、
同格按钮仍在。记录局号与结果。

## 测试基线

`node tools/test-all.js` → 42/42 通过（本地 Node v24.17.0）。
