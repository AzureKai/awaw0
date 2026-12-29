"use strict"

/* P2-N08 航空对海攻击（§23.44 / §23.73 / §23.441）：
 * AS 列取行与命中、空军国籍 DRM、单次空袭机数上限、载机 NAS 折算、
 * 搜索结果门禁（22.452C）与每搜索结果一次空袭、命中落到具名舰或轻舰群。 */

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

/* ---------- AS 列（23.44） ---------- */
assert.equal(T.naval_air_attack_row(1).as, "1", "AS 1 在前段合并行")
assert.equal(T.naval_air_attack_row(9).as, "9")
assert.equal(T.naval_air_attack_row(10).as, "10", "AS 10 起接后段行")
assert.equal(T.naval_air_attack_row(20).as, "20")
assert.equal(T.naval_air_attack_row(30).as, "20", "超过印刷表上限取末行")
assert.deepEqual(T.naval_air_attack_row(10).hits, [3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8],
  "AS 10 行与实表一致")
const airHits = (as, d) => T.naval_air_strike_hits(as, d)
assert.equal(airHits(10, 2), 3)
assert.equal(airHits(10, 7), 6)
assert.equal(airHits(10, 30), 8, "超过 12 用 12+ 列")
assert.equal(airHits(1, 1), airHits(1, 2), "骰子小于 2 按 2 处理")
assert.equal(airHits(20, 12), T.NAVAL_ATTACK_TABLE[22].hits[10], "AS 20 = 末行")

/* ---------- 空军国籍 DRM（23.441A） ---------- */
assert.equal(T.naval_air_drm("de"), 2)
assert.equal(T.naval_air_drm("jp"), 2)
assert.equal(T.naval_air_drm("uk"), 2)
assert.equal(T.naval_air_drm("it"), 1)
assert.equal(T.naval_air_drm("ru"), 1)
assert.equal(T.naval_air_drm("ro"), 0, "其他小国 0")

/* ---------- 单次空袭机数上限（23.73） ---------- */
assert.equal(T.naval_air_strike_limit(["de"], true), 6, "德/意/英/澳载机 ≤6")
assert.equal(T.naval_air_strike_limit(["uk"], true), 6)
assert.equal(T.naval_air_strike_limit(["us"], true), 10, "日/美载机 ≤10")
assert.equal(T.naval_air_strike_limit(["de"], false), 8, "陆基 ≤8")
assert.equal(T.naval_air_strike_limit(["us"], false), 10, "日美陆基 NAS 可到 10")

/* ---------- 载机 NAS（17.312） ---------- */
const carrierTf = (ships) => ({ opening_tf: { ships, factors: {} }, cf: 10, nation: "uk" })
assert.equal(T.naval_carrier_nas([carrierTf([{ code: "cv", cf: 3 }])]), 3, "CV 载 NAS = 其战力")
assert.equal(T.naval_carrier_nas([carrierTf([{ code: "cv", cf: 3 }, { code: "cvl", cf: 2 }])]), 5)
assert.equal(T.naval_carrier_nas([carrierTf([{ code: "cv", cf: 3, damaged: true }])]), 0,
  "受损航母不能起降（22.463B）")
assert.equal(T.naval_carrier_nas([carrierTf([{ code: "bb", cf: 4 }])]), 0, "非航母不计")

/* ---------- 整链：搜索 → 空袭 → 舰队交战 ---------- */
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
g = act(g, "combat_search")
assert.equal(g.naval_combat.stage, "air", "22.41G：搜索后先空袭")
/* 没有航空兵力时不给空袭选项，可直接进入舰队交战 */
const v0 = view(g)
assert.equal(v0.actions.air_strike, undefined, "无航空兵力时不下发空袭")
assert.ok(v0.actions.combat_round, "可以直接进入舰队交战")
assert.ok(v0.naval_combat.air, "视图暴露空袭可用兵力")
/* 人为加一个德国陆基海航（同格），验证空袭结算 */
g.air.push({ id: "A100", code: "nas", nation: "de", hex: path[1], cf: 5, dead: false, inverted: 0 })
/* 保证对英国群有搜索结果：直接构造一条命中，等价于搜索骰掷出该群编号 */
const C = g.naval_combat
const ukNum = C.groups.AW[0].num
C.results.AX[ukNum] = 1
C.found.AW = [ukNum]
C.stage = "air"
C.air_side = "AX"
C.air_passed = []
const v1 = view(g)
assert.ok(v1.actions.air_strike, "有搜索结果 + 有海航时下发空袭")
const key = v1.actions.air_strike.find(a => String(a).includes(":" + ukNum + ":")) ||
  v1.actions.air_strike[0]
assert.ok(key, "空袭参数带目标群")
const ukCfBefore = uk.cf
const ukShipsBefore = uk.opening_tf.ships.length
const logLen = g.log.length
g = act(g, "air_strike", key)
if (g.naval_combat.engagement) g = act(g, "naval_engage_confirm")
assert.ok(g.log.length > logLen, "空袭写日志")
assert.match(g.log.slice(logLen).join("\n"), /空袭群|23\.44/, "日志写明空袭")
assert.ok(g.naval_combat.air_used.AX > 0, "记录本轮已用机数")
assert.ok((g.naval_combat.air_strikes.AX[ukNum] || 0) === 1, "每个搜索结果限一次空袭")
assert.ok(g.naval_combat.air_side === "AW", "空袭后交棒给对方")
const afterStrike = JSON.stringify([g.seed, g.air_losses, g.naval_combat.air_used])
R.action(g, "Solo", "air_strike", key)
assert.equal(JSON.stringify([g.seed, g.air_losses, g.naval_combat.air_used]), afterStrike, "交棒后旧空袭无效")
/* 同一搜索结果不能再用 */
const C2 = g.naval_combat
C2.stage = "air"; C2.air_side = "AX"
assert.equal((view(g).actions.air_strike || []).filter(a => String(a).startsWith(ukNum + ":")).length,
  0, "搜索结果用完后不再给同一群的空袭")
/* 空袭后进入舰队交战 */
g = act(g, "combat_round")
assert.equal(g.naval_combat.stage, "after")
assert.ok(uk.cf <= ukCfBefore && uk.opening_tf.ships.length <= ukShipsBefore, "命中落在英国编成上")
/* 再开一轮：空袭用量与搜索结果清零 */
g = act(g, "combat_continue")
assert.deepEqual(g.naval_combat.results, { AX: {}, AW: {} }, "新一轮搜索结果清零")
assert.deepEqual(g.naval_combat.air_used, { AX: 0, AW: 0 }, "新一轮机数清零")
assert.ok(["carrier_air", "search"].includes(g.naval_combat.stage), "新轮先分配或搜索")
/* 撤出收尾 */
g = act(g, "withdraw_aw")
assert.equal(g.state, "move")

/* ---------- 空袭不能越过搜索结果（22.452C） ---------- */
let g2 = setup()
const de2 = g2.naval.filter(n => n.nation === "de" && n.code === "tf" && n.hex > 0)[0]
const uk2 = g2.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
de2.hex = 473; uk2.hex = 473
g2.naval_combat = {
  hex: 473, round: 1, stage: "air", sides: { AX: [de2.id], AW: [uk2.id] },
  groups: { AX: T.naval_combat_groups([de2]), AW: T.naval_combat_groups([uk2]) },
  found: { AX: [], AW: [] }, results: { AX: {}, AW: {} }, search: null,
  air_used: { AX: 0, AW: 0 }, air_strikes: { AX: {}, AW: {} }, pairs: [], last: [],
  air_side: "AX", air_passed: [],
}
g2.state = "naval_combat"
g2.air.push({ id: "A101", code: "nas", nation: "de", hex: 473, cf: 5, dead: false, inverted: 0 })
assert.equal(T.naval_air_strike("AX", g2.naval_combat.groups.AW[0].num, "named", 3), null,
  "没有搜索结果不能空袭")
/* 双方放弃空袭后进入舰队交战 */
g2 = act(g2, "air_pass")
g2 = act(g2, "air_pass")
assert.equal(g2.naval_combat.stage, "fleet", "两侧都放弃空袭 → 舰队交战（23.44）")

console.log("test-awaw-air-naval-strike: ok")
