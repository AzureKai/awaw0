# P2-N09 船坞修理、打捞与重新下水

状态　**已实现（第一段）**。日期 2026-12-01。开包基线 47/47，收尾 **48/48**。

本包把 P2-N07 的损伤记录、待修队列与打捞接成一条可复验的流程：受损具名舰/巡洋舰在合法船坞港进入
Waiting for Repair 盒 → 到期进图板 Launch 行 → 建造阶段按 P2-N01 的下水流程重新落位。

## 已实现（对应本包四步）

### 1. 战损身份与待修（§20.521–20.522、20.533、21.314、27.724B/D、27.7261/4、27.7281）

- 受损舰仍是 `opening_tf.ships[]` 上的条目，保留 `file`/`name`/`code`/`cf`/`factor`，并新增 `damaged_turn`
  （首次进入 damaged 的回合；`naval_hit_named` 打伤时写入）。
- `naval_repair_candidates(side)` 只在本方建造阶段、舰队停在有船坞港口、舰已受损、**且不在受损当回合**（27.7264）时列出；
  `naval_repair_block_reason()` 给出同一套拒绝原因（前端不自己猜）。
- 船坞港由 `naval_yard_port_at(hex)` 判定：`hex_city_name[hex]` 必须命中 `SHIPYARD_PORT_RATES`。
- 入修后舰进 `game.naval_repairs[]`（Waiting for Repair 盒：身份、港口、回合数、已付费用）。

### 2. 修理扣费与船坞占用（§27.721、27.7262、27.74）

- 巡洋舰受损：1 回合、0 造船点、0 BRP；具名舰受损：2 回合、**1 造船点 + 3 BRP**。
- 开修即 `shipyard_spend_point(port)` + `change_brp(nation, -3)`；建造点/BRP 不足时拒绝并写日志。
- **27.7261：入修即离开可部署编成** —— 舰从 `opening_tf.ships` 移除，`unit.cf` 与 `opening_tf.factors[factor]`
  同步扣减，因此换港的 TF 不会把在修舰带走。
- 完成判定用玩家回合差，`naval_repairs_sweep()` 在 `goto_turn_start` 与进入建造阶段时各跑一次。

### 3. 打捞与位置一致性（§20.5214、20.5223–26、27.7262–3）

- 港内沉舰：击沉时 `naval_record_wreck()` 只把「本国、有船坞港口」的具名舰记入 `game.naval_wrecks[]`；
  巡洋舰/驱逐舰/CVE 港内沉没直接永久消灭（20.5226）。
- 打捞：1 造船点 + 3 BRP → 以 `damaged`（`hits = cf−1`）回到原舰队编成，恢复 `unit.cf` 与编成系数，
  写 `damaged_turn = 当前回合`（打捞当回合不能开修）。
- **港口没有接收舰队时**新建一支只含该受损舰的编成留在原港（本包「原地受损舰」用例）。

### 4. 修复完成与重新下水（§27.7267、27.7272D、27.742）

- 到期后条目离开待修盒，进图板 **Launch 行**（`row: "launch"`、当季 `season`、`yard_port` = 修理港、`repaired: true`、
  沿用原 `file`/`name`/`code`/`cf`）。
- 复用 P2-N01 的 `launch_shipyard`：本方建造阶段点一下即在船坞港重新出现（免费落位），船坞槽随之释放。
- 日志分三段：「进入待修」「修理完成，进图板 Launch 行」「下水」。

### 5. 前端

- `#naval_repair_status` 面板三段：受损舰（舰名/战力/港口/回合数/造船点，按钮按 `view.actions.naval_repair` 启用）、
  待修盒（剩余回合）、港内沉舰（打捞按钮按 `view.actions.naval_salvage` 启用）。
- `view.naval_damaged` / `view.naval_repairs`（含 `remaining`、`sb`、`brp`）/ `view.naval_wrecks` 同源下发。
- `segment_actions.construction` 白名单加入 `naval_repair`/`naval_salvage`（否则被阶段白名单滤掉）。

### 6. 测试

`tools/test-awaw-naval-repair.js`（重写）：费用表（CA 免费 / 具名舰 1 造船点 + 3 BRP）、船坞港判定、
受损当回合不给候选且原因含 27.7264、候选键 = 舰队/编成下标、建造阶段窗口、开修扣 3 BRP 与 1 建造点、
入修离开编成且战力/系数同步扣减、同回合不到期、到期进图板 Launch 行并可下水落港、巡洋舰 1 回合且不收费、
沉舰记残骸与 CA/DD/CVE 不可打捞、无船坞港不记残骸、打捞扣 3 BRP + 1 建造点且当回合不能开修、
无接收舰队时新建编成接收打捞舰。`tools/test-naval-dom.js` 覆盖修理面板块。
`node tools/test-all.js` → **48/48**。

## 明确留给后续

- 图板 Waiting-for-Repair 的视觉排布、§27.7281 待修舰再调动（改港）、§27.724D 容量超限处理。
- 位置一致性的完整校验（断补给、无锚港、TF 调拨/解散后的身份匹配）目前只走「原舰队 → 原港口 → 新建编成」。
- 受损舰航速与行动限制细则（§20.52–20.54）仍按「自动屏护 + 战斗群变慢」近似。
- 运输船返航即免费修复（一战力单位不进入 damaged，需海运流程先落地）。
- 缴获船坞（§27.714B）、修理与加速/推迟（§27.7272B/C）的交互、P2-U02 的翻面时点细化。
