# P2-TF01 TF 编成调整（构成图内操作 / 具名舰 / CA 偶数战力 / 跨港）与图板缩尺

状态：已实现。自动回归 41/41 通过；真实浏览器待复验。

## 需求

1. 在「国家兵力 → TF 构成」里点击具名舰或巡洋舰/驱逐舰战力算子，可以把它**拆分成一支新 TF**；
2. 也可以把具名舰/战力**转给同国的另一支 TF**：同格随时可转，**跨港**（两个港口之间）也可转；
3. **所有 TF 操作都收进 TF 构成图**里做：构成图格子里点构成算子开面板，格子空白/格首 TF 算子只负责选中地图上的 TF；
4. **巡洋舰只按偶数战力成对拆出**（4 → 2 或 4，不能 1/3）；驱逐舰仍按 1 战力；
5. 地图**回合轨上的算子与地图格上的算子同大**（71px 图面、75px 外框），并支持**点击展开整叠**；
6. TF 构成图再缩小 20%（800 → 640px，最小 400px），让印刷格与算子更接近；
7. **隐藏算子**时把地图上的算子整枚隐去（不再留灰色方块），并把展开的堆叠一并收起。

## 规则来源与判定

《A World At War》海军活动中 TF 编成可以重新组合（27.7 系列海军活动与 TF 编组精神）。本地按以下口径实现，属简化模型：

- **开放窗口**：本方初设环节（与该环节 `setup_select` 同口径，即本环节可动国家），以及本方海军换港阶段（`state === "move" && segment === "naval"`）。选港途中与空军/陆军/建造阶段不开放。
- **拆分**：从原 TF 取出一枚具名舰或 N 点 CA/DD 战力，在同一格（港口或地图盒）新编一支 TF。新 TF 战力 = 取出的战力；面号取该方 1–12 中未占用的 TF 面；名字 `新编 TF <n>`；继承原 TF 的可换港港口表与 `moved` 标志（已移动过的 TF 拆出来的新 TF 本阶段不能再动，避免拆分换来额外一次移动）。拆分不得把原 TF 拆空（原 TF 至少留 1 战力）；要整支改归属请用转移。
- **巡洋舰偶数**：CA 战力只能成对拆出/转入（1、3 等奇数一律拒绝，服务端不生成这类动作）；DD 不受限。SC 卡里法、苏 TF 的 CA 合计本来就是奇数（5、3），所以会留 1 点奇数余量，属预期。
- **同格转移**：同国、同格的两支 TF 之间随时可转，不消耗海军活动；转空（战力 0）时源 TF 解散，地图上不留空 TF 算子。
- **跨港转移**：只允许同国的两个**港口**之间（地图盒之间、盒到港未开放），目的港须由该国控制且转入后不超过港口 50 战力上限；在海军换港阶段，源 TF 必须是本阶段**尚未用过海军活动**的 TF，转移后源 TF 记为已活动（`moved = 1`）。初设环节的跨港调拨不消耗活动。
- 每次动作 `push_undo()`，可撤销（含解散恢复）。

## 实现

- `rules.js`：`tf_location / tf_port_hex / tf_cross_port_ok / tf_transfer_targets / tf_own_factors / tf_recount / tf_reorg_window / tf_reorg_open / tf_split_ships / tf_reorg_actions / tf_free_face / tf_new_fleet / tf_dissolve / tf_split_ship / tf_split_factor / tf_transfer_ship / tf_transfer_factor`；`tf_reorg_actions` 只对 CA 生成偶数动作，`tf_split_factor` / `tf_transfer_factor` 对奇数 CA 直接拒绝；`segment_actions.naval` 含 `split_ship`、`transfer_ship`、`split_factor`、`transfer_factor`；`states.setup` / `states.move` 注册同名处理函数。
- 动作载荷：`split_ship = "<TF>:<舰面文件>"`、`split_factor = "<TF>:<ca|dd>:<战力>"`、`transfer_ship = "<源 TF>:<目标 TF>:<舰面文件>"`、`transfer_factor = "<源 TF>:<目标 TF>:<ca|dd>:<战力>"`。
- `play.js`：
  - **只剩构成图**：原来的文字「TF 构成表」整块删掉（信息重复），具名舰/战力明细放进每个格子的 `title`（hover 可见），TF 清单只由图板和「构成图外」列表呈现。
  - **构成图即操作台**：窗口内点 TF 格的**任何位置**都就地打开该 TF 的编成面板（默认落在第一个可调整的构成算子上），不会误选中地图。面板里除拆分/转入/取消外，还有「**选中地图上的 TF**」按钮负责选中地图（窗口外则点格子直接选中）。面板渲染在 `.tf_chart_actions`，挂在图板 `<details>` 里 `fleet_status_sheet` 之外，不撑高图板、不破坏按 % 定位的格子。
  - **构成算子尺寸**：格内构成算子统一 34px（此前 22px 太小），格子高 9%、`overflow: visible`，装不下时按行折行（最多两行，仍在印刷行距内），不再出现内部滚动条和指甲盖大的图。格子里只排构成算子。
  - **构成图外的 TF**：超出图板格数的 TF（AX 每国 4 支、AW 7+6 支）排进图板下方的 `.tf_chart_overflow`，格子同样是「点哪都开面板、格首选中」，照样能开面板。
  - **苏联/中立**没有印刷构成图，单独一块「苏联/中立构成（无印刷图）」用同一套格子排出，不再依赖已删除的构成表。
  - `render_fleet_components()` 只有一套「点击调整编成」行为；`ship_focus = { fleet, key }`；CA/DD 面板给偶数战力下拉 +「拆分为新 TF」+ 每个目标一个「转入 X」（跨港显示「跨港转入 X」）。
  - **回合轨**：`render_scheduled_counters()` 把算子按 `unit_SIZE`（71px）画、容器 75px；同格多枚叠放，点一下横向展开整叠（再点收回），展开时 `z-index` 抬高并加黄色描边。
  - **隐藏算子**：`apply_face()` 隐藏分支改成 `backgroundImage: none` + `backgroundColor: ""` + `opacity: 0`（保留位置与点击），`toggle_unit_display()` 同时 `blur_stack()` 收起展开的堆叠。
- `play.css`：`.fleet_status_sheet` 缩到 `min(100%, 640px)` / `min-width: 400px`；构成图格内构成算子 34px、战力分项算子图 30px；`.tf_chart_overflow`、`.tf_chart_actions` 样式；删除 `#fleet_composition` 列表样式与 `.tf_chart_select`；`.scheduled_turn_stack` 75px、`.scheduled_turn_stack img` 71px。
- `play.html`：删掉 `#fleet_composition`，`<details>` 摘要改为「TF 构成图」；`play.js?v=57`、`play.css?v=37`。

## 验收

- `node tools/test-naval-tf-split.js`（规则层）：窗口（波兰环节全关、德意环节只动德意、英法环节只动英法、选港途中关闭、空军阶段关闭）、拆舰产物、**CA 只拆偶数（4→2/4，拒绝 1/3/5/6）**、DD 可拆奇数、拆空保护、同格双向转移、跨港转移（塔兰托↔那不勒斯消耗活动、普利茅斯↔直布罗陀、法舰双向、目的港满 50 拒绝、**跨港 CA 仍要偶数**）、转空解散、撤销、已移动 TF 拆分、初设拆分后初设仍可完成。
- `node tools/test-naval-dom.js`（前端）：**构成表整块已删除**（`#fleet_composition` 不存在，编成信息只在格子提示里）、14 支 SC TF 全部落在构成图、苏联舰队进「无印刷图」区；**窗口内点 TF 格就地开面板、面板里「选中地图上的 TF」发送 `setup_select`/`select_naval`**；格内构成算子 34px、格内无 TF 面按钮（不再有小图）；构成算子 = 编成面板（拆分/转入/取消）；CA 面板只列偶数（4、2）并发送 `split_factor`/`transfer_factor`；跨港面板显示「跨港转入」并发送带目的港的载荷；超出格数的 TF 进「构成图外」仍可开面板；**回合轨算子 71px 与地图同大、点击展开/收拢整叠**；**隐藏算子后所有算子 opacity 0 且不留灰色底**；构成图 640px/400px 的 CSS 回归断言。
- `node tools/test-all.js`：41/41。

## 未实现（本包外）

1. 地图盒之间、盒到港的调拨（只允许同盒或港到港）。
2. 跨港调拨的航路校验（距离、海域、敌方拦截）；现按「同国两个港口 + 目的港容量」处理。
3. 拆分后的 TF 面号只取未占用的 1–12；用尽时回退面 1（本方 TF 超过 12 支才会撞面）。
4. 构成图外的 TF 用列表式格子排在图板下方，不占印刷格；若要按印刷格整齐摆放得改图板版式。苏联/中立没有印刷图，只有这块格子区。
5. 被转空解散的 TF 不写历史/不返还编组成本（编组本身不计成本）。
