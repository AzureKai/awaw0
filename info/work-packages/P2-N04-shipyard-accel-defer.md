# P2-N04 船坞图加速/推迟/拆毁（§27.7272B/C/E）

状态：已实现，42/42 自动回归通过，待实机复验。实现日期 2026-11-30。本包是 [P2-N02](P2-N02-shipyard-options.md) 的步骤 2–3。

## 目标

P2-N01/N03 之后，船坞图能「续建、下水、新铺设」，但还不能加速（跳列赶工）、推迟（避开来不及的列）、拆毁（腾容量）。
本包把 §27.7272B/C/E 三种选项接到同一套 `shipyards` 数据上，并让 §27.724B 容量在拆毁后真正释放。

## 依赖

[P2-N01](P2-N01-shipyard-construction.md)、[P2-N03](P2-N03-naval-build-tray.md)、
[§27.7272B/C/E 原文](../../tools/rulestext/27.txt#L600)。

## 规则要点（实现时逐条核对）

- §27.7272B 加速：只对 3/4/5 战力舰；额外 3 BRP（合计 6 BRP + 1 建造点）→ 下移一行、左移一列；
  额外 6 BRP（合计 9 BRP + 1 建造点）→ 下移一行、左移两列（四季循环里等价于「knight's move」两列前）。
  不能用于刚铺设的当回合；不能用于「2」行与 Launch 行。
- §27.7272C 推迟：同一行右移一列（冬季→次年春），**不花**建造点与 BRP；同样不能用于刚铺设的当回合。
- §27.7272E 拆毁：主动销毁在造舰腾容量，不受季节列限制；**法国永不可拆毁**；拆毁不退款。
- 国别限制（B/C/E 共用一张判定表）：意大利须已对西盟宣战；英国仅开战当年且德国已加速；法国推迟需任一触发
  （意大利对英法宣战 / 西线首次全力进攻 / 德国首次对西线小国宣战——目前只认「意大利对英/法宣战」这一条），且永不可拆毁；
  日本/美国按对日/对美战争或 USJT ≥ 40（USJT 数据未接入，这两国暂按「未开放」处理并写进原因）。
- §27.724B：容量 = 2 × 建造率（美/日盒 1/10 例外）；拆毁立刻释放容量，推迟/加速不改变占用量。
- 每艘舰每回合最多动一次（续建/加速/推迟共用一个 `advanced_turn` 闸门）。

## 实现与验收

| 步骤 | 实现 | 前端验证 | 自动测试 |
| --- | --- | --- | --- |
| 1. 三个动词 | `accel_shipyard("S3")`（6 BRP 一列）、`accel_shipyard("S3:two")`（9 BRP 两列）、`defer_shipyard("S3")`、`scuttle_shipyard("S3")`；行/列由服务端算（`season_shift`），扣 `change_brp` + `shipyard_spend_point`；国别限制集中在 `shipyard_option_nation_reason` / `shipyard_defer_nation_reason` / `shipyard_accel_nation_reason` 返回原因 | 船坞图格子左上角「⋯」展开面板，按舰列出「续建／加速一列／加速两列／推迟一列／拆毁」，禁用时把服务端原因写在悬停里 | `tools/test-awaw-shipyard-progress.js` 第 15 块：6/9 BRP 档位与行列变化、建造点记账、同舰本回合二次操作被拒、2 行/1-2 战力/刚铺设三种行限制、冬季→春列免费推迟、拆毁释放容量且不退款、法/意/英国别限制矩阵 |
| 2. 容量联动 | `shipyard_chart_used()` 按图板计数；拆毁后立即下降 | 拆掉一艘在建舰后，同船坞图册算子从「已满」变回可点 | 同上（`yardSummary(view, "Kiel").used` 下降断言）+ P2-N03 图册块回归 |
| 3. 前端入口与提示 | `view.shipyards` 增加 `can_accel/can_accel_two/can_defer/can_scuttle` 与四个 `*_reason`、`accel_brp` 等；`render_shipyard_ops()` 面板按 `view.actions` 载荷发动作 | 悬停能看到去哪一列/哪一行、花多少；面板关闭后收起 | `tools/test-naval-dom.js` 选项面板块：入口存在、标题写清港口/列/行、四个按钮各自下发 `accel_shipyard S3` / `accel_shipyard S3:two` / `defer_shipyard S3` / `scuttle_shipyard S3`、禁用按钮不发动且提示带原因、关闭收起 |
| 4. 文案 | 启动日志与 `economy_note` 去掉「加速/推迟/拆毁未接」；`SHIPYARD_PORT_RATES` 上方注释改为「27.7272A–E 已接」 | 开局日志不再说未接 | 全套 42/42 |

## 未实现（继续留待后续）

损伤维修（§27.7261–§27.7267，需要舰艇损伤状态与 Waiting for Repair 盒）、被敌方占领时船坞内容的消除（§27.7282）、
下水算子的翻面状态、美日地图盒船坞（Atlantic/Pacific 只有建造率没有地图格，故 US/JP 尚无可用船坞港）、
年度经济与 USJT 序列（USJT 接入后放开日美限制，以及法国推迟的其余触发条件）。

## 存档边界

新增字段只有 `laid_turn`（P2-N03）与 `game.shipyard_accel = { turn, nations }`（英国「德国先加速」判据，按回合记账）。
旧存档没有 `shipyard_accel` 时英国加速只会被拒（原因写「英国在开战当年只有德国先加速后才能加速」），不会崩。
拆毁是把条目从 `game.shipyards` 里删掉，`shipyard_seq` 不回退，所以旧 id 不会被复用。

## 实机复验

Solo 建造阶段（1939 冬）：① 点基尔 Winter 列 3 行那艘的「⋯」→「加速一列」：行 −1、列变 Fall、扣 6 BRP、建造点 1/2；
② 换一艘点「加速两列」→ 变 Summer 列、扣 9 BRP；③ 点「推迟一列」→ Winter→Spring，BRP 不变、建造点不变；
④ 点「拆毁」→ 该舰消失、`Genoa 1/2 位`之类的占用下降，图册里同港算子由灰变亮；⑤ 法国舰的面板里「拆毁」永远是灰的。记录局号与结果。

## 测试基线

`node tools/test-all.js` → 42/42 通过（P2-N04 完成状态）。
