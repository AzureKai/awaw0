"use strict"
const assert = require("node:assert/strict")
const R = require("../rules")
const D = require("../data")
const scenario = "AWAW Mobilization Economy Test"
const phases = ["finish_air", "finish_naval", "end_movement", "end_combat", "finish_construction",
  "finish_ground_redeployment", "finish_nr", "finish_sr", "end_redeployment"]
let g
const v = () => R.view(g, g.active)
const json = state => JSON.parse(JSON.stringify(state))
function act(verb, arg) {
  const offered = v().actions[verb]
  assert.ok(Array.isArray(offered) ? offered.includes(arg) : offered === 1, verb + "/" + arg)
  g = json(R.action(g, g.active, verb, arg))
}
function reject(verb, arg, role = g.active) {
  const before = JSON.stringify(g)
  assert.equal(JSON.stringify(R.action(g, role, verb, arg)) === before, true, verb + " mutated game")
}
const ticket = () => v().mobilization_plan.ticket
const choose = order => act("mobilize_set", ticket() + ":" + order)
const confirm = () => act("mobilize_confirm", ticket())
const cap = (nation, code) => v().build.find(r => r.nation === nation && r.code === code).cap
const id = u => "U" + String(u + 1).padStart(4, "0")
const offered = u => (v().actions.build_opening_ground || []).includes(id(u))
let reference
for (const solo of [true, false]) {
  g = R.setup(73, scenario, { solo })
  act("begin_mobilization_test")
  assert.equal(g.state, "mobilization_pool")
  assert.equal(v().mobilization_plan.remaining, 8)
  const ledger = json(g.transactions)
  const before = json(g.opening_inventory)
  const initial = ticket()
  for (const role of ["Observer", "AW", "AS"]) {
    reject("mobilize_set", initial + ":nas:1", role)
    assert.equal(R.view(g, role).mobilization_plan, undefined)
  }
  reject("finish_air")
  reject("mobilize_confirm", initial)
  for (const order of ["tank4-5:1", "tank2-5:2", "nas:9", "nas:-1", "nas:0.5", "sub:1", "shipyard:1", "rep:1"])
    reject("mobilize_set", initial + ":" + order)
  choose("nas:8")
  const old = ticket()
  choose("reset")
  reject("mobilize_confirm", old)
  reject("mobilize_set", initial + ":nas:1")
  choose("tank2-5:1")
  choose("inf3-3:1")
  reject("mobilize_set", ticket() + ":aaf:1")
  choose("nas:1")
  assert.deepEqual(g.opening_inventory, before)
  const confirmed = ticket()
  confirm()
  reject("mobilize_confirm", confirmed)
  assert.equal(g.segment, "air")
  assert.deepEqual(g.transactions, ledger)
  assert.equal(g.national_brp.it, 50)
  assert.equal(g.construction_spent.it, 0)
  assert.equal(g.awaw_mobilization.pending, undefined)
  const schedule = v().pool_schedule.filter(e => e.source === "mobilization")
  assert.deepEqual(schedule.map(e => e.release_turn).sort(), [2, 4, 6])
  const orders = g.awaw_mobilization.events.it.orders
  const infantry = orders.find(r => r.code === "inf").units[0]
  const tank = orders.find(r => r.code === "tank").units[0]
  for (const u of [infantry, tank]) {
    assert.ok(!g.gavail[u])
    assert.equal(D.unit_nation[u], "it")
    assert.equal(before.ground.some(r => r.unit === u), false)
  }
  for (const a of phases.slice(0, 4)) act(a)
  assert.equal(offered(infantry), false)
  assert.equal(offered(tank), false)
  reject("build_opening_ground", id(tank))
  const construction = json(g)
  for (const a of phases.slice(4)) act(a)
  assert.equal(g.active, solo ? "Solo" : "AW")
  assert.equal(v().mobilization_plan.remaining, 16)
  reject("mobilize_confirm", confirmed)
  reject("mobilize_set", ticket() + ":aaf:6")
  reject("mobilize_set", ticket() + ":mech3-4:2")
  reject("mobilize_set", ticket() + ":tank4-5:2")
  choose("tank4-5:1")
  choose("tank2-5:1")
  choose("mech3-4:1")
  choose("nas:1")
  confirm()
  const uk = g.awaw_mobilization.events.uk.orders
  assert.deepEqual(uk.filter(r => r.code === "tank").map(r => r.cost).sort(), [4, 8])
  assert.equal(uk.find(r => r.code === "mech").release_turn, 4)
  assert.equal(g.national_brp.uk, 80)
  assert.equal(g.transactions.filter(t => t.reason === "mobilization").length, 2)
  if (solo) reference = json(g.awaw_mobilization)
  else assert.deepEqual(g.awaw_mobilization, reference)
  for (const a of phases) { act(a); act(a) }
  assert.equal(g.turn, 1)
  assert.equal(g.state, "move")
  assert.deepEqual(g.awaw_mobilization, reference)

  // 年度结转仍未实现。使用同一份建造阶段快照验证未来季度，经过真实视图和购买动作。
  g = construction
  g.turn = 1
  assert.equal(offered(infantry), false)
  g.turn = 2
  assert.ok(offered(infantry))
  assert.equal(offered(tank), false)
  act("build_opening_ground", id(infantry))
  assert.equal(g.national_brp.it, 47)
  assert.equal(g.gavail[infantry], 1)
  assert.equal(offered(infantry), false)
  act("undo")
  assert.equal(g.national_brp.it, 50)
  assert.ok(offered(infantry))
  g.turn = 3
  const base = cap("it", "nas")
  g.turn = 4
  assert.equal(cap("it", "nas"), base + 1)
  assert.equal(v().pool_schedule.some(e => e.source === "mobilization" && e.unit_class === "air"), false)
  assert.ok(v().actions.build_air.includes("it:nas:1"))
  const beforeAir = json(g)
  act("build_air", "it:nas:1")
  assert.equal(g.national_brp.it, 49)
  assert.equal(g.construction_spent.it, 1)
  act("cancel_build")
  assert.equal(g.national_brp.it, 50)
  assert.equal(g.construction_spent.it, 0)
  assert.deepEqual(g.opening_inventory, beforeAir.opening_inventory)
  g.turn = 5
  assert.equal(offered(tank), false)
  g.turn = 6
  act("build_opening_ground", id(tank))
  assert.equal(g.national_brp.it, 46)
  assert.equal(g.construction_spent.it, 4)
}
g = R.setup(1, scenario, { solo: true })
g.awaw_mobilization = { version: 1, events: {} }
act("begin_mobilization_test")
assert.equal(g.state, "move")
assert.equal(g.awaw_mobilization.events.it.forcePoolUnimplemented, 8)
assert.equal(g.national_brp.it, 50)
assert.equal(v().mobilization_plan, undefined)
console.log("P1-M02 mobilization: roles, limits, inventory, timeline, purchases, undo, JSON and legacy OK")
