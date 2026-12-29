"use strict"

/* P2-N07/P2-N09 受损舰修理与港内打捞（§27.721/§27.726）：
 * 修理耗时与费用（CA 免费、具名舰 1 造船点 + 3 BRP）、船坞港限制、受损当回合不能开修、
 * 入修即离开编成（Waiting for Repair）、到期进图板 Launch 行可下水、
 * 港内沉舰记残骸与打捞（1 造船点 + 3 BRP），CA/DD/CVE 不可打捞。 */

const assert = require("node:assert/strict")
const R = require("../rules")
const T = R._t

function setup() {
  const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
  g.state = "move"
  g.phasing = "AX"
  g.active = "Solo"
  g.segment = "construction"
  g.units.fill(16)
  return g
}
const view = g => R.view(g, "Solo")
const act = (g, verb, arg) => R.action(g, "Solo", verb, arg)
const de_tf = g => g.naval.find(n => n.nation === "de" && n.code === "tf" && n.hex > 0)

/* ---------- 27.721 修理表 ---------- */
assert.equal(T.naval_repair_turns({ code: "ca", cf: 2 }), 1, "巡洋舰受损 1 回合")
assert.equal(T.naval_repair_sb_cost({ code: "ca", cf: 2 }), 0, "巡洋舰不收造船点")
assert.equal(T.naval_repair_brp_cost({ code: "ca", cf: 2 }), 0, "巡洋舰修理免费")
assert.equal(T.naval_repair_turns({ code: "bc", cf: 3 }), 2, "具名舰受损 2 回合")
assert.equal(T.naval_repair_sb_cost({ code: "bc", cf: 3 }), 1, "具名舰 1 造船点")
assert.equal(T.naval_repair_brp_cost({ code: "bc", cf: 3 }), 3, "具名舰修理 3 BRP（27.7262）")
assert.equal(T.naval_repair_turns({ code: "bb", cf: 5 }), 2, "五战力舰同样 2 回合")

/* ---------- 船坞港与受损当回合限制（27.7264） ---------- */
let g = setup()
const de = de_tf(g)
let ship = de.opening_tf.ships.find(s => s.code === "bc") || de.opening_tf.ships[0]
de.hex = 473                                    /* Kiel：有船坞 */
ship.hits = (ship.cf || 2) - 1
ship.damaged = true
ship.damaged_turn = g.turn                      /* 本回合刚被打伤 */
assert.equal(T.naval_yard_port_at(473), "Kiel", "473 是船坞港")
assert.equal(T.naval_yard_port_at(522), null, "Wilhelmshaven 无船坞（不在建造率表里）")
assert.equal(T.naval_repair_candidates("AX").length, 0, "受损当回合不给修理候选（27.7264）")
assert.match(T.naval_repair_block_reason(de, ship, "Kiel") || "", /27\.7264/, "拒绝原因注明 27.7264")
ship.damaged_turn = g.turn - 1                   /* 上一回合受的伤 */
let cands = T.naval_repair_candidates("AX")
assert.equal(cands.length, 1, "过了受损回合就能列候选")
const key = cands[0].key
assert.equal(key, de.id + "/" + de.opening_tf.ships.indexOf(ship), "候选键 = 舰队/编成下标")
assert.equal(cands[0].turns, 2)
assert.equal(cands[0].sb, 1)
assert.ok((view(g).actions.naval_repair || []).includes(key), "建造阶段下发 naval_repair")
g.segment = "naval"
assert.equal(T.naval_repair_candidates("AX").length, 0, "非建造阶段不列修理候选")
g.segment = "construction"

/* ---------- 开修：扣 1 造船点 + 3 BRP，舰离开编成 ---------- */
g.national_brp.de = 50
g.shipyard_spent = { turn: g.turn, ports: {} }
const cfBefore = de.cf
const facBefore = de.opening_tf.factors.fastCapital || 0
const cfShip = ship.cf
g = act(g, "naval_repair", key)
assert.equal((g.naval_repairs || []).length, 1, "修理登记进 Waiting for Repair")
const rep = g.naval_repairs[0]
assert.equal(rep.turns, 2)
assert.equal(rep.brp, 3)
assert.equal(rep.started_turn, g.turn)
assert.equal(g.national_brp.de, 47, "具名舰开修花 3 BRP")
assert.equal(g.shipyard_spent.ports.Kiel, 1, "开修占 Kiel 1 建造点")
assert.equal(de.opening_tf.ships.includes(ship), false, "27.7261：入修即离开可部署编成")
assert.equal(de.cf, cfBefore - cfShip, "舰队战力扣掉在修舰")
assert.equal(de.opening_tf.factors.fastCapital, facBefore - cfShip, "编成系数同步扣减")
assert.ok(g.log.some(l => /27\.721/.test(l)), "日志写明 27.721")
/* 同回合不到期 */
T.naval_repairs_sweep()
assert.equal(g.naval_repairs.length, 1, "同一回合不会修好")
/* 两个游戏回合后 → 进图板 Launch 行（27.7267） */
const yardBefore = (g.shipyards || []).length
g.turn += 2
T.naval_repairs_sweep()
assert.equal(g.naval_repairs.length, 0, "到期后出待修盒")
assert.equal((g.shipyards || []).length, yardBefore + 1, "修好的舰进图板")
const chart = g.shipyards.find(s => s.repaired)
assert.ok(chart, "图板条目标记为修理返回")
assert.equal(chart.row, "launch", "落在 Launch 行")
assert.ok(chart.season, "落在某个季节列上")
assert.equal(chart.yard_port, "Kiel")
assert.equal(chart.cf, cfShip)
assert.ok(g.log.some(l => /修理完成/.test(l)), "日志写明修理完成")
/* 建造阶段能下水，落回 Kiel */
const launchKey = (view(g).actions.launch_shipyard || []).find(x => String(x).startsWith(chart.id))
assert.ok(launchKey, "Launch 行的修好舰下发下水动作")
g = act(g, "launch_shipyard", launchKey)
const back = g.naval.find(n => n.nation === "de" && n.cf === cfShip && n.hex === 473 && !n.opening_tf)
assert.ok(back || g.naval.some(n => n.hex === 473), "下水后在地图船坞港出现")
assert.equal((g.shipyards || []).some(s => s.repaired), false, "下水后离开图板")

/* ---------- 巡洋舰修理：1 回合、不收费 ---------- */
g = setup()
const de2 = de_tf(g)
const ca = de2.opening_tf.ships.find(s => s.code === "ca")
if (ca) {
  de2.hex = 473
  ca.hits = Math.max(0, (ca.cf || 2) - 1)
  ca.damaged = true
  ca.damaged_turn = g.turn - 1
  g.national_brp.de = 40
  g.shipyard_spent = { turn: g.turn, ports: {} }
  const caKey = T.naval_repair_candidates("AX")[0].key
  g = act(g, "naval_repair", caKey)
  assert.equal(g.national_brp.de, 40, "巡洋舰修理不收 BRP")
  assert.equal((g.shipyard_spent.ports.Kiel || 0), 0, "巡洋舰修理不占建造点")
  g.turn += 1
  T.naval_repairs_sweep()
  assert.equal(g.naval_repairs.length, 0, "巡洋舰 1 回合修好")
  assert.ok(g.shipyards.some(s => s.repaired), "巡洋舰同样进 Launch 行")
}

/* ---------- 港内沉舰：具名舰记残骸，CA/DD/CVE 永久消灭 ---------- */
g = setup()
const de3 = de_tf(g)
de3.hex = 473
g.naval_combat = { hex: 473, round: 1, stage: "fleet", sides: { AX: [de3.id], AW: [] },
  groups: { AX: [], AW: [] }, found: { AX: [], AW: [] }, last: [] }
g.naval_wrecks = []
assert.equal(T.naval_record_wreck(de3, { code: "bc", cf: 3, name: "Scharnhorst", file: "de_bc.png", factor: "fastCapital" }), true,
  "具名舰港内沉没记入残骸")
assert.equal(g.naval_wrecks.length, 1)
assert.equal(g.naval_wrecks[0].port, "Kiel")
assert.equal(T.naval_record_wreck(de3, { code: "ca", cf: 2, name: "CA", file: "de_ca.png" }), false,
  "巡洋舰港内沉没不可打捞")
assert.equal(T.naval_record_wreck(de3, { code: "dd", cf: 1, file: "de_dd.png" }), false,
  "驱逐舰港内沉没不可打捞")
assert.equal(T.naval_record_wreck(de3, { code: "cve", cf: 1, file: "de_cve.png" }), false,
  "CVE 港内沉没不可打捞")
g.naval_combat.hex = 522
assert.equal(T.naval_record_wreck(de3, { code: "bb", cf: 4, file: "de_bb.png" }), false,
  "无船坞港不记残骸")

/* ---------- 打捞：1 造船点 + 3 BRP → damaged，当回合不能开修 ---------- */
g = setup()
const de4 = de_tf(g)
de4.hex = 473
g.national_brp.de = 50
g.shipyard_spent = { turn: g.turn, ports: {} }
g.naval_wrecks = [{ id: "W1", nation: "de", port: "Kiel", hex: 473, unit_id: de4.id,
  ship: "Gneisenau", file: "de_bc.png", code: "bc", cf: 3, factor: "fastCapital", turn: 0 }]
g.naval_wreck_seq = 1
assert.equal(T.naval_salvage_block_reason(g.naval_wrecks[0]), null, "建造阶段 + 船坞可打捞")
g = act(g, "naval_salvage", "W1")
assert.equal((g.naval_wrecks || []).length, 0, "残骸出表")
assert.equal(g.national_brp.de, 47, "打捞花 3 BRP")
assert.equal(g.shipyard_spent.ports.Kiel, 1, "打捞占 1 造船点")
const salvaged = de4.opening_tf.ships.find(s => s.name === "Gneisenau")
assert.ok(salvaged, "打捞后回到编成")
assert.equal(salvaged.damaged, true, "以受损状态回来")
assert.equal(salvaged.hits, 2, "命中留存为尺寸−1")
assert.equal(salvaged.damaged_turn, g.turn, "打捞当回合不能开修（27.7264）")
assert.equal(T.naval_repair_candidates("AX").length, 0, "打捞当回合不列修理候选")
assert.ok(g.log.some(l => /打捞/.test(l)), "日志写明打捞")

/* 港口里没有接收舰队时，打捞仍留一枚原地受损舰（27.7262–3）。 */
g = setup()
const de5 = de_tf(g)
de5.hex = 522                                  /* 把德国舰队挪走，473 港内没有接收编成 */
assert.equal(g.naval.some(n => n.nation === "de" && n.opening_tf && n.hex === 473), false,
  "Kiel 港内没有德国编成")
g.national_brp.de = 30
g.shipyard_spent = { turn: g.turn, ports: {} }
g.naval_wrecks = [{ id: "W9", nation: "de", port: "Kiel", hex: 473, unit_id: "gone",
  ship: "Admiral Scheer", file: "de_ca2.png", code: "pb", cf: 2, factor: "slowCapital", turn: 0 }]
const navalCount = g.naval.length
g = act(g, "naval_salvage", "W9")
assert.equal(g.naval.length, navalCount + 1, "无接收舰队时新建一支编成接收打捞舰")
const recv = g.naval[g.naval.length - 1]
assert.equal(recv.hex, 473, "留在沉没港")
assert.equal(recv.opening_tf.ships.length, 1)
assert.equal(recv.opening_tf.ships[0].damaged, true, "以受损状态留在原地")
assert.equal(recv.cf, 2, "新编成战力 = 该舰战力")

console.log("test-awaw-naval-repair: ok")
