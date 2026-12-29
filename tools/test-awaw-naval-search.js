"use strict"

/* P2-N06 海战战斗群与搜索：§22.421–22.428 编组/快慢/状态、§22.45–22.452 搜索骰与发现判定、
 * §22.452C 只有被发现才能交战、§22.411B 再开一轮后搜索骰增加。 */

const assert = require("node:assert/strict")
const R = require("../rules")
const T = R._t

function setup() {
  const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
  g.state = "move"
  g.phasing = "AX"
  g.active = "Solo"
  g.segment = "naval"
  g.strategic = 1
  g.units.fill(16)
  return g
}
const view = g => R.view(g, "Solo")
const act = (g, verb, arg) => {
  /* 22.431：编组后的舰载航空分配先确认（无 CAP/反空袭）再进入原流程。 */
  if (g && g.state === "naval_combat" && g.naval_combat && g.naval_combat.stage === "carrier_air") {
    g = R.action(g, "Solo", "naval_carrier_confirm", view(g).actions.naval_carrier_confirm[0])
    if (g.naval_combat && g.naval_combat.stage === "carrier_air") g = R.action(g, "Solo", "naval_carrier_confirm", view(g).actions.naval_carrier_confirm[0])
  }
  const offered = g.state === "naval_combat" && view(g).actions[verb]
  return R.action(g, "Solo", verb, arg ?? (Array.isArray(offered) ? offered[0] : undefined))
}
const tf = (id, cf, factors) => ({ id, cf, opening_tf: { factors, ships: [] } })

/* ---------- 战斗群编成（22.421/22.422） ---------- */
const tfA = tf("A", 22, { fastCapital: 6, slowCapital: 6, cruiser: 4, destroyer: 6 })
const tfB = tf("B", 12, { fastCapital: 12, cruiser: 0, destroyer: 0 })
const gs = T.naval_combat_groups([tfA, tfB])
assert.equal(gs.length, 2, "每支未载货 TF 单独成组（22.421A）")
assert.deepEqual(gs.map(g => g.ids), [["A"], ["B"]])
assert.equal(gs[0].fast, false, "含慢速主力舰 → slow（22.422A）")
assert.equal(gs[1].fast, true, "全快速 → fast")
assert.deepEqual(gs.map(g => g.num), [1, 2], "编号从 1 起（22.423）")
/* 受损舰使战斗群变慢（22.422A） */
const damagedTf = tf("C", 6, { fastCapital: 6 })
damagedTf.opening_tf.ships = [{ code: "bc", cf: 3, factor: "fastCapital", damaged: true }]
assert.equal(T.naval_combat_groups([damagedTf])[0].fast, false, "含受损舰 → slow")
/* 不足 10 战力的非 TF 力量合编（22.421A） */
const small1 = { id: "s1", cf: 3, code: "ca" }
const small2 = { id: "s2", cf: 2, code: "dd" }
const mixed = T.naval_combat_groups([small1, small2])
assert.equal(mixed.length, 1, "小船合编成一个战斗群")
assert.deepEqual(mixed[0].ids, ["s1", "s2"])
assert.equal(mixed[0].factors, 5)
/* 单群上限 25 战力：超出另成一群 */
const big1 = { id: "b1", cf: 20, code: "ca" }
const big2 = { id: "b2", cf: 20, code: "ca" }
const capped = T.naval_combat_groups([big1, big2])
assert.equal(capped.length, 2, "超过 25 战力另成一群")
/* 多于 6 队 → 第 7 队起 pending（22.421C） */
const many = Array.from({ length: 8 }, (_, i) => tf("T" + i, 10, { fastCapital: 10 }))
const manyGroups = T.naval_combat_groups(many)
assert.equal(manyGroups.length, 8)
assert.equal(manyGroups.filter(g => g.pending).length, 2, "第 7、8 群为 pending")
assert.equal(new Set(manyGroups.map(g => g.num)).size, 8, "编号唯一")

/* ---------- active / distant（22.425） ---------- */
const C = { round: 1, groups: { AX: manyGroups }, found: { AX: [], AW: [] } }
assert.equal(T.naval_group_status(C, "AX", manyGroups[0]), "active", "编号 1 在第 1 轮为 active")
assert.equal(T.naval_group_status(C, "AX", manyGroups[1]), "distant", "编号 2 在第 1 轮为 distant")
assert.equal(T.naval_group_status(C, "AX", manyGroups[6]), "pending", "超 6 群不参与")
C.round = 3
assert.equal(T.naval_group_status(C, "AX", manyGroups[2]), "active", "第 3 轮编号 3 转 active")

/* ---------- 搜索骰数（22.451） ---------- */
const C2 = { round: 1, groups: { AX: [
  { num: 1, factors: 22, fast: false, fastCarrier: false, pending: false },   /* active ≥10 → 1 */
  { num: 2, factors: 8, fast: true, fastCarrier: true, pending: false },      /* distant + 快航母 → 1 */
  { num: 3, factors: 9, fast: true, fastCarrier: true, pending: false },      /* distant + 快航母 → 1 */
  { num: 4, factors: 4, fast: true, fastCarrier: false, pending: false },     /* 不计 */
] }, found: { AX: [], AW: [] } }
assert.equal(T.naval_search_dice(C2, "AX"), 3, "active≥10 群 1 骰 + 每个带快航母的 distant 群 1 骰")
C2.round = 2
/* 群 2 变 active 但只有 8 战力 → 不计；群 3 仍是 distant 且带快航母 → 1；轮次 +1 */
assert.equal(T.naval_search_dice(C2, "AX"), 3, "第 2 轮：active≥10 群 1 骰 + 远距快航母 1 骰 + 轮次 1 骰")
C2.round = 3
/* 群 2、3 都转 active，但都不到 10 战力；轮次加成 +2 */
assert.equal(T.naval_search_dice(C2, "AX"), 3, "第 3 轮：只剩 active≥10 的 1 骰 + 轮次 2 骰（22.451C）")

/* ---------- 完整流程：搜索决定谁能打 ---------- */
let g = setup()
const ger = g.naval.filter(n => n.nation === "de" && n.code === "tf" && n.hex > 0)[0]
const uk = g.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
g = act(g, "select_naval", ger.id)
const dests = view(g).actions.naval_move || []
g = act(g, "naval_move", dests[0])
const path = g.intercept.mission.path
uk.hex = path[1]
g = act(g, "intercept_hex", String(path[1]))
g = act(g, "intercept_ship", uk.id)
g = act(g, "intercept_roll")
g = act(g, "counter_pass")
assert.equal(g.state, "naval_combat")
/* 22.431：编组后的舰载航空分配先确认（无 CAP/反空袭）。 */
while (g.naval_combat && g.naval_combat.stage === "carrier_air") {
  const before = g.naval_combat.stage
  g = act(g, "naval_carrier_confirm")
  if (g.naval_combat && g.naval_combat.stage === before) break
}
assert.equal(g.naval_combat.stage, "search", "交战先进入搜索阶段（22.41E）")
const v0 = view(g)
assert.ok(v0.actions.combat_search, "可以掷搜索骰")
assert.equal(v0.actions.combat_round, undefined, "搜索前不能直接交战")
assert.ok(v0.naval_combat.groups.AX.length >= 1 && v0.naval_combat.groups.AW.length >= 1, "双方都有战斗群")
assert.ok(v0.naval_combat.groups.AX[0].status === "active", "第 1 轮群 1 为 active")
/* 掷搜索骰：结果如实记录，命中编号与发现标记一致 */
g = act(g, "combat_search")
const C3 = g.naval_combat
assert.equal(C3.stage, "air", "搜索后进入空袭阶段（22.41G，23.44）")
assert.ok(C3.search.AX && Array.isArray(C3.search.AX.rolls), "记录本方搜索骰")
assert.ok(Array.isArray(C3.search.AW.rolls), "记录对手搜索骰")
assert.equal(C3.search.AX.hits.every(n => C3.groups.AW.some(x => x.num === n)), true,
  "命中的编号只能是敌方战斗群编号（22.452）")
assert.deepEqual([...C3.found.AW].sort(), [...C3.search.AX.hits].sort(), "发现标记与命中一致")
/* 舰队交战只打被发现的对子 */
g = act(g, "combat_round")
assert.equal(g.naval_combat.stage, "after")
const pairs = g.naval_combat.pairs || []
for (const p of pairs)
  assert.ok((g.naval_combat.found[p.attacker === "AX" ? "AW" : "AX"] || []).includes(p.t),
    "只有被发现的战斗群进入交战（22.452C）")
/* 再开一轮：轮次 +1、重新搜索、骰数按 22.451C 增加 */
const diceBefore = g.naval_combat.search.AX.dice
g = act(g, "combat_continue")
assert.equal(g.naval_combat.round, 2)
assert.ok(["carrier_air", "search"].includes(g.naval_combat.stage), "新轮先分配或搜索")
assert.deepEqual(g.naval_combat.found, { AX: [], AW: [] }, "新一轮重新搜索")
assert.equal(g.naval_combat.search, null, "清掉上轮搜索记录")
g = act(g, "combat_search")
assert.ok(g.naval_combat.search.AX.dice >= diceBefore, "第 2 轮搜索骰不少于第 1 轮（22.451C +1）")
/* 撤出：返航翻面、清理状态 */
g = act(g, "withdraw_aw")
assert.equal(g.state, "move", "撤出后交还原阶段（22.7）")
assert.equal(g.naval_combat, undefined)
assert.ok(g.log.some(l => /22\.6/.test(l)), "日志写明撤出依据")

/* §22.4422 当轮搜索加骰，已选 CAP 不得参加搜索。 */
{
  const state = setup()
  const ax = state.naval.find(t => t.nation === "de" && t.code === "tf" && t.hex > 0)
  const aw = state.naval.find(t => t.nation === "uk" && t.code === "tf" && t.hex > 0)
  ax.opening_tf.ships = [{ code: "cv", cf: 3, name: "Graf" }]
  aw.opening_tf.ships = [{ code: "dd", cf: 2 }]
  state.state = "naval_combat"
  state.air = []
  const C = T.naval_combat_begin(471, { AX: [ax.id], AW: [aw.id] })
  const click = (verb, suffix = "") => {
    const arg = view(state).actions[verb].find(v => v.endsWith(suffix))
    assert.ok(arg)
    R.action(state, "Solo", verb, arg)
  }
  click("naval_carrier_assign", ":cap:1")
  click("naval_carrier_confirm")
  const before = T.naval_search_dice(C, "AX")
  click("naval_carrier_order", ":search:2")
  assert.equal(T.carrier_search_free_cf("AX", C), 0)
  click("naval_carrier_order", ":clear:0")
  click("naval_carrier_order", ":search:1")
  click("combat_search")
  assert.equal(C.search.AX.dice, before + 1)
  assert.equal(view(state).naval_combat.air.available.AX.carrier, 1)
}

console.log("test-awaw-naval-search: ok")
