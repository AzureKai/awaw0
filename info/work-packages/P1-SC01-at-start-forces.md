# P1-SC01 默认剧本 At start 按 SC 卡落位

状态　已实现（含 1939 秋建造池与回合轨），40/40 自动回归通过，待实机复验。

## 规则来源

`info/awaw-sc-opening-reference.md`（1939 年秋欧洲战役 SC 卡整理：GerESC / ItalESC / BritESC / FraESC / Rus_ESC / US_ESC）。本包做「At start」与「Fall 1939 开局建造池 / 回合轨」两栏：开局在场的地面、补充兵、空军、空军基地、TF 舰队与船坞表、地图盒驻留，以及当季可建兵力与后续各季增援。

数据落在 `awaw-opening.json`（version 3），字段含义：

- `ground[]`：At start 地面算子，按国别取番号；`boxes{盒: [番号]}` 指定驻盒而不进地图。
- `replacements`：补充兵枚数；`replacement_box` 用于没有地图国土的国家（美国）。
- `air[{code,cf}]`：地图上空军战力；`air_boxes[{code,cf,box}]`：盒内空军（英国战略轰炸机、苏联乌拉尔陆航）。
- `bases`：空军基地枚数；`base_spread`：基地是否铺在首都邻格（德国）。
- `naval.taskForces[{id,face,name,port|box,ships[],cruiser,destroyer,factors,strength}]`：起始 TF。**水面兵力只以 TF 算子落图**；`ships[]` 是具名舰（数据集实际文件名），`cruiser`/`destroyer` 是该 TF 内的 CA/DD 战力合计，`factors` 是「快速主力舰/慢速主力舰/快速航母/巡洋舰/驱逐舰」分项。
- `naval.units[{code,cf,port|box}]`：不属于 TF 编成的潜艇、反潜，仍为独立算子。
- `naval_totals`：SC 卡舰种合计，装载时逐项核对，不符即抛错。
- `builds.ground[{id,release_turn}]`：1939 秋及后续各季待建地面算子（`release_turn`：0=1939 秋、1=1939 冬、2=1940 春、4=1940 秋、6=1941 春）；`builds.air[{code,cf,release_turn}]`：空军增额，抬高对应机型的可建造上限。
- `shipyards[{yard,season,level,file|code,cf,name}]`：船坞表的「船坞／季节列／等级行」坐标。
- `gaps[]`：数据集缺项与替代说明，不被静默忽略。

## 落位结果（默认剧本 AWAW Europe (Foundation)）

| 国 | 地面（在场/驻盒） | 补充兵 | 空军 | TF（战力） | 独立舰艇 | 秋建造池 | 在建 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| de | 27 / 0（含 8 补充兵） | 8 | AAF20 ATR1 | DE-HOME 22 | SUB1 | 地面 20 + 陆航 10；冬 9 | 4 |
| it | 12 / 3（埃塞俄比亚） | 6 | AAF5 NAS1 | IT-1 23、IT-2 10 | SUB1 | 地面 5 | 4 |
| fr | 22 / 0（含黎叙/北非驻军） | 4 | AAF5 | FR-ATL 15、FR-MED 19 | – | 地面 6 | 4 |
| uk | 10 / 0 | 6 | NAS11 AAF8 + STRB1（atl_sw） | GB-HOME 25、GB-ROSYTH 25、GB-WEST 23、GB-GIB 21、GB-MED 13 | SUB1、ASW1（atl_sw） | 陆航 5 海航 1；1940 春 +5/+1 | 7 |
| ru | 21 / 3（乌拉尔） | 0 | AAF10 + AAF1（乌拉尔） | SU-BALTIC 10、SU-BLACK 8 | – | 地面 17 + 陆航 5 | 0 |
| pl | 10 / 0 | 0 | AAF2 | – | – | – | 0 |
| us | 0 / 8（us_atl） | 6 | – | US-1 21、US-2 17（us_atl） | –（ASW 缺算子） | 1940 春陆航 2 海航 8 | 0 |
| ca / za / at / in | 0 / 1 / 4 / 3（atl_sw、sa、ind_sw） | 0 | – | – | – | 加 1940 秋 1、1941 春 1 | 0 |

14 支 TF 覆盖 SC 卡全部水面战力：德 22、意 33、法 34、英 107（含 32 CA、20 DD、38 慢速主力舰、9 快速主力舰、8 快速航母）、苏 18、美 38。舰名沿用数据集拼写（`Geneisenau`、`RSovereign`、`Ramilles`、`ProtWales`）。西盟 25 艘运输船仍由 `awaw-transports` 独立配置，不并入本表。

## 实现位置

- `awaw-opening.json` v3：数据。
- `rules.js`：`sc_place_ground / sc_place_air / sc_place_bases / sc_place_task_forces / sc_build_pool / sc_place_shipyards / apply_sc_opening`，仅在 `foundation()` 剧本生效；旧 `Europe` 与 A3R 两个原型仍走 RS08 近似预置。
- `sc_place_task_forces()`：按 `naval.taskForces` 生成 `code: "tf"` 算子，编成存进 `opening_tf`（`ships/factors/cruiser/destroyer/ports`）；装载时校验舰种合计、港口 50 战力上限、苏联两港各 ≥6，数据错误直接抛错。
- `sc_build_pool()`：把 `builds` 写入 `game.opening_inventory`，复用既有 `view.pool_schedule` / `build_opening_ground` / 未来回合轨面板；空军条目通过 `air_pool_total()` 抬高可建造上限。
- `opening_errors()`：保留苏联乌拉尔盒、埃塞俄比亚、黎叙/北非驻军、英国轰炸机 SW 盒校验。
- `view.units[]`：TF 条目新增 `tf_ships / tf_cruiser / tf_destroyer`，`fixed_face` 用数据里的 TF 面号；盒内 TF 的标签显示盒名。
- `play.js`：「国家兵力 → TF 构成」表现在列出全部 TF（不只没有阵营图的），每行含国别、TF 名、五类战力与具名舰/CA/DD 构成，并渲染与构成图同一批构成算子图；阵营 TF 构成图（EAXN60/WAEN60 等）的格子内直接放这批构成算子（具名舰原印面 + CA/DD 可变面），点击任一构成算子 = 选中地图上该 TF 算子（按阶段取 `setup_select`/`select_naval`/`select_redeploy`/`reselect_unit`/`select_unit`）；只有没有具名舰编成的预置舰队（舰队初设草案）仍显示 TF 标记 + 战力分项。`play.html` 资源版本 `play.js?v=51`、`play.css?v=30`。

## 存档边界

只影响新建局。已存在的存档没有 `opening` 标记的实体，行为不变；`naval_launch_ready()` 对 `opening` 船坞项恒为假，避免旧存档数据被误判为可下水。

## 未实现（本包外，已记录）

1. 地面算子与空军基地的精确地图格：SC 卡未印格号，现按「首都 → 邻格 BFS，每格 2 枚」铺开，仅保证编成与盒驻留正确。
2. 船坞下水时机（27.72）：开局在建舰只显示在船坞表，`launch_naval` 不提供。
3. 海军建造每季限额：SC 卡各国的 SUB/ASW 许可未做成限次；未建运输船 5 艘由 `awaw-transports` 记录。
4. 美国 `strb 1` 与 ASW 1：数据集无对应算子（`air_types.pool_total = 0`、无 `us asw/asub` 可变面），已在 `gaps` 标注。
5. 澳大利亚 1940 秋 AAF 2 与 2×2-2、1×1-2 步兵：数据集没有对应算子，回合轨未录入。
6. 英联邦与美军地图盒之间的调动（盒间调动全局尚未开放）。
7. TF 编组不是 SC 卡原文：卡上只有各港舰名与舰种合计，`naval.taskForces` 按港口整理，需剧本配套资料核对。
8. 舰队初设草案（`fleet_opening`）现为替代方案：开启时用 9 支草案 TF 取代 SC 卡水面 TF（潜艇/反潜仍按 SC 卡落位），两者不再同局并存。

## 验收

- `node tools/test-awaw-sc-opening.js`：数据自校验（TF 编成=标称=舰种合计、舰名图面存在、待建算子不与 At start 重叠）+ 逐项核对上表（编成、补充兵、空军战力与盒、14 支 TF 的战力/构成/港口容量、19 艘在建、建造池与回合轨数量、空军上限随回合抬升、建造阶段可买秋季条目而后续锁定、初设四阶段无超堆叠、旧剧本不受影响）。
- `node tools/test-awaw-opening-inventory.js`：测试夹具在 SC 卡建造池之后覆盖它，秋冬释放、撤销、下水门控不变。
- `node tools/test-all.js`：40/40。
- 前端：新建局选默认剧本后，国家兵力页可见 14 枚 TF 算子与「TF 构成」表（具名舰 + CA/DD，同一批图像也铺在阵营 TF 构成图的格子里，点击选中地图上的 TF）；19 艘船坞在建舰、1939 秋待建算子与未来回合轨；`node tools/test-naval-dom.js` 覆盖图板位置、构成表文字、构成图内的构成算子与点击动作、船坞格。
