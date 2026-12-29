"use strict"
// P2-N27. 每次动作均经真实视图校验、JSON 存读。固定搜索结果便于分别覆盖各类接战。
const assert = require("node:assert/strict")
const R = require("../rules")
const T = R._t
let g
const C = () => g.naval_combat
const E = () => C().engagement
const V = () => R.view(g, g.active)
const offered = verb => V().actions[verb] || []
function act(verb, match = () => true) {
  const arg = offered(verb).find(match)
  assert.ok(arg, verb + " missing in " + JSON.stringify(V().actions))
  g = JSON.parse(JSON.stringify(R.action(g, g.active, verb, arg)))
  return arg
}
function reject(verb, arg, role = g.active) {
  const before = JSON.stringify(g)
  R.action(g, role, verb, arg)
  assert.equal(JSON.stringify(g) === before, true, "unexpected change on " + verb)
}
function set(id, n) {
  const i = E().rows.findIndex(r => r.id === id)
  return act("naval_engage_set", a => a.endsWith(":" + i + ":" + n))
}
const confirm = () => act("naval_engage_confirm")
const declare = (surprise = false) => act("air_strike", a => a.startsWith("1:light:") && a.includes(":surprise@") === surprise)
function order(id, suffix) {
  const i = V().naval_combat.searchOrders.findIndex(r => r.id === id)
  act("naval_carrier_order", a => a.endsWith(":" + i + ":" + suffix))
}
function battle({ solo = true, cap = 1, cover = 0, seed = 1, search = false, land = 3, us = false } = {}) {
  g = R.setup(14, "AWAW Europe (Foundation)", { solo })
  Object.assign(g, { phasing: "AX", active: solo ? "Solo" : "AX", state: "naval_combat", segment: "naval" })
  const sides = {}
  for (const [side, nation] of [["AX", "de"], ["AW", "uk"]]) {
    const tf = g.naval.find(u => u.nation === nation && u.code === "tf" && u.hex > 0)
    if (us && side === "AW") tf.nation = "us"
    tf.hex = 471
    tf.opening_tf.ships = [{ code: "cv", cf: 3, name: nation + "CV", factor: "fastCarrier" }]
    tf.opening_tf.factors = {}
    sides[side] = [tf.id]
  }
  g.air = [
    { id: "F", nation: "fr", code: "nas", hex: 519, cf: land },
    { id: "D", nation: "de", code: "nas", hex: 472, cf: cover },
  ].filter(r => r.cf)
  T.naval_combat_begin(471, sides, "AX")
  if (cap) act("naval_carrier_assign", a => a.endsWith(":cap:1"))
  act("naval_carrier_confirm")
  act("naval_carrier_confirm")
  if (cover) order("D", "cover:1")
  if (!solo) act("combat_search")
  if (search) {
    order("NASukCV", "search:1")
    order("F", "cover:1")
  }
  act("combat_search")
  Object.assign(C(), { air_side: "AW", found: { AX: [1], AW: [] }, results: { AX: {}, AW: { 1: 2 } } })
  g.active = solo ? "Solo" : "AW"
  g.seed = seed
  V()
  T.air_force_snapshot("strike")
}
function audit() {
  const report = V().naval_combat.strikeReport
  assert.ok(report)
  const stats = T.air_force_reconcile("strike")
  assert.equal(stats.balanced, true, JSON.stringify(stats.rows))
  for (const r of [...report.attack, ...report.defense]) {
    assert.equal(r.committed, r.elim + r.abort + r.left)
    assert.ok(r.left >= 0)
  }
  assert.equal(report.attack.reduce((sum, r) => sum + r.left, 0), report.flying)
  assert.equal(E(), undefined)
  return report
}

// 双席，指定法国陆基参战，英国 NAS 受超额损失。空战全灭后不消耗后续骰。
battle({ solo: false })
assert.equal(V().actions.cap_withhold, undefined)
assert.equal(V().actions.port_split, undefined)
const stale = declare()
const cancel = act("naval_engage_cancel")
assert.equal(g.seed, 1)
assert.deepEqual(C().air_strikes.AW, {})
reject("air_strike", stale)
declare()
reject("naval_engage_cancel", cancel)
const staleConfirm = offered("naval_engage_confirm")[0]
set("F", 0)
set("NASukCV", 0)
assert.equal(V().actions.naval_engage_confirm, undefined)
set("F", 1)
set("NASukCV", 1)
reject("naval_engage_confirm", staleConfirm)
const locked = confirm()
assert.equal(g.active, "AX")
assert.equal(E().step, "defend")
assert.equal(R.view(g, "AW").naval_combat, undefined)
reject("naval_engage_confirm", locked)
reject("naval_engage_confirm", offered("naval_engage_confirm")[0], "AW")
for (const verb of ["air_pass", "combat_round", "combat_finish", "withdraw_ax", "undo", "air_strike", "naval_engage_cancel"])
  assert.equal(V().actions[verb], undefined)
confirm()
assert.equal(g.active, "AW")
assert.equal(E().step, "engage")
assert.equal(E().limit, 1)
set("NASukCV", 0)
assert.equal(V().actions.naval_engage_confirm, undefined)
set("F", 1)
act("naval_engage_first")
assert.equal(E().rows[0].id, "F")
const old = confirm()
reject("naval_engage_confirm", old)
let r = audit()
assert.equal(r.combat.aDrm, 1)
assert.equal(r.combat.defDrm, 1)
assert.equal(r.combat.first.elim, 1)
assert.equal(r.combat.extra.abort, 1)
assert.equal(r.attack.find(a => a.id === "F").elim, 1)
assert.equal(r.ad, null)
assert.equal(r.airDice, null)
assert.equal(r.hits, 0)
let expected = 1
for (let i = 0; i < 4; i++) expected = expected * 200105 % 34359738337
assert.equal(g.seed, expected)
assert.equal(C().air_strikes.AW[1], 1)
assert.equal(g.active, "AW")
assert.equal(R.view(g, "AX").naval_strike_report.sorties, 2)
assert.ok(offered("air_strike").every(a => !a.includes("surprise")))
declare()
assert.deepEqual(E().rows.map(r => r.max), [2, 2])

// 未选者同轮不再接战。全部保留不掷空战骰，攻方只受防空影响。
battle({ cover: 2, seed: 7, search: true })
declare()
assert.deepEqual(E().rows.map(r => [r.id, r.max]), [["NASukCV", 2]])
set("NASukCV", 1)
confirm()
set("NASdeCV", 0)
set("D", 0)
confirm()
r = audit()
assert.equal(r.combat, null)
assert.equal(r.ad.dice, 12)
assert.equal(r.ad.applied.elim + r.ad.applied.abort, 1)
assert.equal(r.withheld.length, 2)
assert.equal(V().naval_combat.air.cap.AX, 0)
assert.equal(C().air_side, "AW")
declare()
confirm()
r = audit()
assert.equal(r.combat, null)
assert.equal(C().air_strikes.AW[1], 2)
act("air_pass")
act("air_pass")
act("combat_round")
act("combat_continue")
assert.deepEqual(C().withheld, {})
assert.equal(C().strike_report, undefined)
assert.equal(C().round, 2)

// 掩护与 CAP 合并，取消 CAP 修正，防守方忽略驱散且可再次接战。
battle({ cover: 2, seed: 3 })
declare()
set("F", 0)
set("NASukCV", 1)
confirm()
set("D", 1)
confirm()
r = audit()
assert.equal(r.combat.engaged, 1)
assert.equal(r.combat.defenders, 2)
assert.equal(r.combat.defDrm, 0)
assert.equal(r.combat.attDrm, 0)
assert.equal(r.combat.defenderLosses.abort, 1)
assert.ok(r.defense.every(a => !a.abort))
assert.equal(C().air_side, "AW")
declare()
confirm()
assert.deepEqual(E().rows.map(r => r.max), [1, 1])

// 惊喜只编舰载机，等级 7 合并上限从 8 减至 4，保留 CAP 并指定掩护承担损失。
battle({ cover: 8, seed: 1, land: 8 })
declare()
assert.equal(E().limit, 8)
act("naval_engage_cancel")
declare(true)
assert.equal(E().rows.length, 1)
confirm()
assert.equal(E().fx.level, 7)
assert.equal(E().limit, 4)
const rolled = g.seed
set("NASdeCV", 0)
set("D", 4)
assert.equal(g.seed, rolled)
assert.equal(offered("naval_engage_set").some(a => a.endsWith(":1:5")), false)
confirm()
r = audit()
assert.equal(r.combat.defDrm, 0)
assert.equal(r.combat.defenders, 4)
assert.equal(r.combat.engaged, 3)
assert.ok(r.combat.applied.elim > 0)
assert.equal(g.air.find(a => a.id === "D").cf, 8 - r.combat.applied.elim)
assert.equal(C().carrier_air.AX.cap, 1)
assert.equal(C().surprise_done, true)
assert.equal(C().air_side, "AW")
assert.ok(offered("air_strike").length)
assert.ok(offered("air_strike").every(a => !a.includes("surprise")))

// 无防守来源时直接防空。实际可用兵力、命中及对舰骰可追踪。
battle({ cap: 0, seed: 6 })
declare()
confirm()
r = audit()
assert.equal(r.combat, null)
assert.equal(r.ad.dice, 2)
assert.equal(r.flying, 6)
assert.equal(r.airDrm, 1)
assert.ok(r.airDice)
assert.equal(C().air_used.AW, 6)
assert.equal(C().air_side, "AX")

// 23.421 过港格仍在海上，战斗群基础防空为 1，不加港防。
battle({ cap: 0, land: 0, seed: 6 })
const { hex_port } = require("../data")
C().hex = Number(Object.keys(hex_port).find(h => hex_port[h] > 0))
assert.ok(hex_port[C().hex] > 0)
for (const side of ["AX", "AW"]) g.naval.find(a => a.id === C().sides[side][0]).hex = C().hex
assert.equal(V().naval_combat.air.defense.AX, 1)
declare()
confirm()
assert.equal(audit().ad.level, 1)

// 22.461B 先手明确放弃后，次手可连续攻击，首方不能重返。
battle({ solo: false, cap: 0, seed: 6 })
C().air_side = g.active = "AX"
act("air_pass")
declare()
set("F", 0)
confirm()
assert.equal(g.active, "AW")
declare()
confirm()
assert.equal(C().air_strikes.AW[1], 2)
act("air_pass")
assert.equal(C().stage, "fleet")
// 23.73C 地面 AAS 排在 NAS 前面也能选满 10 队。改选 AAS 后上限降到 8。
battle({ us: true, land: 8, cap: 0 })
g.air.unshift({ id: "A", code: "aasa", nation: "uk", hex: 519, cf: 2 })
declare()
assert.equal(E().limit, 10)
assert.equal(E().rows.find(r => r.id === "F").n, 7)
set("F", 4)
set("A", 1)
assert.equal(E().rows.reduce((sum, row) => sum + row.n, 0), 8)
assert.ok(!offered("naval_engage_set").some(a => a.endsWith(":1:5")))
console.log("test-awaw-naval-air-engagement: ok")
