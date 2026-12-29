# P2-N21 港内空袭波次与航空防守闭环

状态　**部分验收通过**。战斗阶段入口、混合顺序门禁和岸基防守通过复测。溢出方向、全溢出后的重复提交与阶段隔离仍有缺项。独立复核日期 2026-12-03，自动回归 58/58，真实浏览器待验收。

## 独立复核

全套 `node tools/test-all.js` 通过 58/58，包含新增港内波次脚本和现有 DOM 走查。浏览器控制连接超时。下列结果用公开玩家动作复现。

| 验收项 | 独立结果 |
| --- | --- |
| 战斗入口与混合顺序 | J30 种子 5，战斗阶段可以宣告，生成 `LPA1`。反空袭前无对舰动作，直接提交也不结算；反空袭结算后才出现。空军转场段仍同时提供港内宣告，待核对 §23.51 的战斗阶段时点。 [§23.411B](../../tools/rulestext/23.txt#L224)、[§23.51](../../tools/rulestext/23.txt#L1461) |
| 防守单边骰 | J30 种子 5，仅 3 个岸基防守中队也能掷骰，名单记录 U1，对舰波次记录 1 击落、1 驱散。现有脚本覆盖岸基与载机合计及已翻面岸基排除。后续波次目前沿用整次攻击的 `defAirUsed`，需按 §23.54 同样结算的要求复核仍合格的防守航空。 [§23.411C](../../tools/rulestext/23.txt#L227)、[§23.54](../../tools/rulestext/23.txt#L1467) |
| P2-N20 溢出取值反例仍失败 | J30 种子 1，混合攻击派 1 个中队反空袭，防守骰对来袭机产生 2 击落、3 驱散，原始溢出应为 4，实际仍写 0。完成函数仍取作用于防守方的 `defenderLosses`。 [§23.412B](../../tools/rulestext/23.txt#L239) |
| P2-N20 全部溢出反例仍失败 | J30 种子 7，记录 3 点溢出后提交 2 个对舰中队。溢出归零，`navalDone=false`，没有追加本波无突防记录。JSON 往返后再次提交同一动作仍能掷防空骰。实现中的「无突防」记录覆盖进入防守骰或防空骰后归零的场景。 [§23.412B](../../tools/rulestext/23.txt#L239) |
| 普通反空袭与港内隔离 | 同格已有全对舰宣告时，普通反空袭不会写入港内波次，但仍把 `counterairUsed` 从 0 增到 1。原普通反空袭投入 1 个中队与 AX → AW → AX 决策交接经 JSON 往返复测通过。 [§18.522](../../tools/rulestext/18.txt#L247) |

[P2-N22 港内空袭战果与波次隔离](P2-N22-port-wave-settlement.md#对-p2-n21-的实现评价) 包含 P2-N21 三项交付的实现评价与返修计划。下文保留实现阶段的记录。

本包承接 [P2-N20 独立复核](P2-N20-air-mission-integration.md#独立复核) 的港内缺项。完成后，玩家能从战斗阶段发起港内空袭，逐波查看航空防守、防空、对舰和逐单位战果。普通陆基反空袭的席位交接与海上 CAP 单轮纳入回归。

| 步骤 | 实现 | 规则定位 | 前端验收与测试脚本 |
| --- | --- | --- | --- |
| 1. 锁定攻击类型和动作顺序 | 在战斗阶段提供陆基港内攻击入口。保存独立攻击标识和波次，按用途锁定两组实际参战单位。混合攻击先打单轮反空袭，再允许同波对舰。全反空袭在航空结算后收尾。普通反空袭沿用原阶段、席位和轮序，不能继承同一格的港内分配。 | [§18.522 普通反空袭轮序](../../tools/rulestext/18.txt#L247)、[§19.12B 单轮例外](../../tools/rulestext/19.txt#L20)、[§23.411 港内三种分配](../../tools/rulestext/23.txt#L219)、[§23.51–23.52 陆基攻击时点](../../tools/rulestext/23.txt#L1459) | 从战斗面板宣告混合攻击，反空袭完成后才出现对舰按钮。扩展 `tools/test-awaw-port-walkthrough.js`、`tools/test-awaw-counterair-rounds2.js` 和 `tools/test-awaw-port-ui-walkthrough.js`，覆盖正常回合入口、顺序拒绝、同格普通反空袭和刷新。 |
| 2. 修正航空防守与溢出结算 | 全对舰时按合格的未翻面陆基航空和港内载机计算防守单边骰；混合时使用同波反空袭中防守方对来袭机的结果。分别分配击落和驱散，先作用于指定的反空袭中队，再扣同波对舰中队；同一批防守航空只按这一分配结算。账本、剩余战力、防空输入与实际参战名单一致。 | [§17.3126 港内载机防御](../../tools/rulestext/17.txt#L116)、[§19.6 混编战果分配](../../tools/rulestext/19.txt#L629)、[§23.412–23.413 航空防守](../../tools/rulestext/23.txt#L231)、[§23.42 舰队防空](../../tools/rulestext/23.txt#L313) | 面板能逐项说明防守方掷骰、同波溢出和剩余突防机。扩展 `tools/test-awaw-412b.js`、`tools/test-awaw-air-combat.js` 和 DOM 测试，覆盖种子 1 的不对称结果、只有岸基防守机、岸基和舰载混编、已翻面防守机、0 与部分溢出。 |
| 3. 收尾全灭和后续波次 | 当同波对舰机群被全部击落或驱散，记录该波无突防并关闭本波。保存本波扣损与驱散状态，刷新和重复点击保持同一结算结果。若玩家按 §23.54 发起下一波，重新提交可用的幸存机群并按同样的顺序结算。 | [§23.411–23.412 同波约束](../../tools/rulestext/23.txt#L219)、[§23.53–23.54 对舰与后续出击](../../tools/rulestext/23.txt#L1465) | 面板显示「本波无突防」，下一波通过独立入口发起。扩展 `tools/test-awaw-412b.js`、两份港内走查脚本和 `tools/test-naval-dom.js`，覆盖 J30 种子 7、刷新后重复提交、波次编号和逐单位账本。 |

各步骤以公开玩家动作作为验收入口。收尾运行 `node tools/test-all.js`，在本地浏览器分别复验 Solo、AX/AW 席位与刷新恢复。海战舰载反空袭的搜索前时序排在港内闭环之后，后续入口见 [§22.41B](../../tools/rulestext/22.txt#L489) 与 [§22.431–22.435](../../tools/rulestext/22.txt#L642)。

## 实现登记

### 步骤 1：锁定攻击类型和动作顺序
- `states.combat.prompt()` 调 `land_port_actions(side)`；新增 combat 侧的 `land_port_split` / `land_port_counterair` / `land_port_strike` 包装器。空军段（move/air）保留既有入口，两处共用同一套动作生成。
- 独立攻击标识：`game.land_port_attack.id = "LPA" + n`（`game.land_port_seq`），同时记 `side`。已开始结算（有 `counterairDone/navalDone/waves`）后拒绝改宣告。
- 按用途锁定两组实际参战单位：`counterairGroup`（反空袭参战 ID）、`navalGroup`（对舰参战 ID），与 `waves[].counterairUnits/navalUnits` 同源；波次带 `attackId`。
- 顺序：mixed 在反空袭完成前对舰被拒（23.411B）；全反空袭结算后 `closed = true` 且动作列表不再给对舰；全对舰不给反空袭。
- 普通反空袭隔离：`counterair_strike` 只认 `game.land_port_counterair_pending`（由 `land_port_counterair` 设置），普通 `counterair` 不继承同格分配、不写港内波次、不标 `portCounterair`，轮序仍是 18.52 的多轮/席位流程。

### 步骤 2：航空防守与溢出
- `land_port_def_air(x, side)`：港内**未翻面**的敌方陆基航空（aas/nas/aaf；aaf 记 3 中队）＋港内载机（`naval_carrier_nas`，17.3126）。
- 全对舰（以及混合里未打反空袭的兜底）按该数掷**单边骰**，只采用防守方战果；`waves[].defense = {sq,kill,abort,penetration,units}` 记录防守掷骰与实际名单。
- 同一波内防守航空只结算一次：`A.defAirUsed`；混合已在同波反空袭里结算过，对舰段不再掷。**P2-N22 纠正**：`defAirUsed` 只约束当前波；发起下一波后重置，未翻面的防守航空按 23.413/23.54 重新掷骰。
- 混合溢出：`counterair_finish` 写 `waves[].defenderResult {elim,abort}` 与 `overflow`；`land_port_strike` 先按 `A.overflow` 扣同波对舰机群，再走防空/对舰。
- 派出与突防分开：`dispatched` = 参战并翻面的中队数；`penetration` = 通过防空后的突防数，写进 `waves[].squadrons`，`navalUsed` 记派出。

### 步骤 3：全灭收尾与后续波次
- `penetration === 0` → `waves[].noPenetration = true`、`land_port_last.noPenetration`、日志「23.412B：本波无突防（对舰机群被全部击落/驱散），本波收尾。」
- 刷新/重复提交：波次数组只追加不覆盖；`land_port_actions` 在 `navalDone && sortieOpen` 时继续下发对舰动作（23.54 下一波），`waves[].wave` 递增，刷新后编号与逐单位 `losses` 不变。
- UI：`update_air_mission_buttons` 一律按 `view.actions` 渲染，combat 阶段同样出现分配/声明/反空袭/对舰按钮。

## 实现阶段自动验收

| 验收点 | 测试 |
| --- | --- |
| 战斗阶段入口、独立 id、分配锁定、刷新 | `tools/test-awaw-port-sortie.js`；`test-awaw-port-ui-walkthrough.js` 第 5 段 |
| mixed 顺序拒绝（23.411B）与反空袭后对舰 | `test-awaw-port-sortie.js` |
| 全反空袭收尾、全对舰不反空袭 | `test-awaw-port-sortie.js` |
| 普通反空袭不继承港内分配 | `test-awaw-port-sortie.js` |
| 防守单边骰含陆基 4 + 载机 3、翻面排除 | `test-awaw-port-sortie.js` |
| 同一攻击只掷一次防守骰（23.413） | `test-awaw-port-sortie.js` |
| 无突防收尾（扫种子 1–80） | `test-awaw-port-sortie.js` |
| 刷新/下一波编号与逐单位账本 | `test-awaw-port-sortie.js` |
| 全套回归 | `node tools/test-all.js` → **58/58** |

## 剩余（如实）
- 真实浏览器人工复验仍无法在本仓库完成（本地站点由外部环境托管）；已用无头 DOM 执行同一 `play.js` 路径做等价断言。
- 混合攻击的击落/驱散按 **23.412B 的「超额总量」** 扣同波对舰机群（规则原文即 "the excess is taken from the air units…"，不是逐单位再分配）；波次另存 `defenderResult{elim,abort}` 供核对。
- 港内载机的「翻面」只认 `nas_inverted`，普通 18.526 翻面作用于载机时仍以 `nas_lost`/数量口径处理——这是既有舰载 NAS 模型的近似，不是本包新增。
- §23.54 后续波次：P2-N22 起改为独立 `land_port_next_wave` 动作与「发起下一波」按钮（不再用对舰按钮隐式连打）。
- 23.42 防空用的是既有 `AIR_DEFENSE_TABLE` + 港口 +2（23.4212），本包没有改表。
