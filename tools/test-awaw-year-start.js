"use strict"
const assert = require("node:assert/strict")
const R = require("../rules")
const Y = require("../awaw-year-start")
const A = require("../awaw-foundation")
const D = require("../data")
const copy = g => JSON.parse(JSON.stringify(g))
const phases = ["finish_air","finish_naval","end_movement","end_combat","finish_construction",
  "finish_ground_redeployment","finish_nr","finish_sr","end_redeployment"]
let g
const v = () => R.view(g, g.active)
function act(action, arg) {
  const options = v().actions[action]
  assert.ok(Array.isArray(options) ? options.includes(arg) : options === 1, [g.state, action, arg].join(" "))
  g = copy(R.action(g, g.active, action, arg))
}
function reject(role, arg) {
  const before = JSON.stringify(g)
  assert.equal(JSON.stringify(R.action(g, role, "year_order", arg)) === before, true)
}
function order(suffix) {
  const arg = v().year_start.ticket + ":" + suffix
  act("year_order", arg)
  return arg
}
function select(suffix) {
  act("mobilize_set", v().mobilization_plan.ticket + ":" + suffix)
}
function season(first) {
  for (const side of ["AX","AW"]) {
    if (first) {
      if (side === "AX") {
        select("inf3-3:1")
        select("tank2-5:1")
        select("nas:1")
        act("mobilize_confirm", v().mobilization_plan.ticket)
      } else require("./mobilization-fixture")(g)
    }
    for (const a of phases) {
      act(a)
      if (side === "AW") act(a)
    }
  }
}

let baseline
for (const solo of [true, false]) {
  g = R.setup(31, "AWAW Europe (Foundation)", { solo })
  for (let i = 0; i < 4; i++) act("finish_setup")
  season(true)
  season(false)
  assert.equal(g.state, "year_start_pending")
  const draft = g.annual.pending
  const snap = draft.snap
  assert.equal(snap.turn, 1)
  assert.equal(snap.powers.it.unbuilt, 8, "spring reserves must not reduce winter growth")
  assert.deepEqual(draft.issues, [])
  assert.equal(v().actions.build_opening_ground, undefined)
  assert.equal(v().year_start.rows[0].growth, 0)
  assert.equal(v().year_start.rows[1].growth, 4)
  const old = v().year_start.ticket + ":confirm"
  reject("Observer", old)
  if (!solo) reject("AW", old)
  order("it:0")
  assert.equal(v().year_start.rows[1].growth, 0)
  reject(g.active, old)
  order("it:1")
  order("confirm")
  assert.equal(v().year_start.s, "AW")
  assert.equal(v().year_start.rows.find(r => r.n === "uk").income, 70)
  assert.equal(v().year_start.rows.find(r => r.n === "fr").income, 20)
  order("confirm")
  assert.equal(v().year_start.rows[0].ic, 70)
  assert.equal(g.national_brp.it, 50)
  const paid = order("confirm")
  assert.equal(g.national_brp.it, 74)
  assert.equal(g.national_brp_base.it, 64)
  assert.equal(A.limit(g,"it"), 21)
  assert.equal(g.national_brp.uk, 198)
  assert.equal(g.national_brp.fr, 84)
  assert.equal(g.transactions.filter(t => t.reason === "year_start").length, 6)
  reject(g.active, paid)
  for (const s of ["AX","AW","AS"]) {
    const w = v().year_start
    assert.equal(w.s, s)
    assert.ok(w.projects.every(r => !["喷气机","火箭"].includes(r.label)))
    assert.equal(w.projects.some(r => r.key === "dp_usat"), s !== "AS")
    reject(g.active, w.ticket + ":confirm")
    reject(g.active, w.ticket + ":rp0:4")
    reject(g.active, w.ticket + ":dp_bg:" + (w.third + 1))
    order("rp0:1")
    order("reset")
    const replay = order("suggest")
    reject(g.active, replay)
    const filled = v().year_start
    assert.deepEqual(filled.remaining, {rp:0,dp:0})
    assert.ok(filled.projects.every(r => r.n <= r.limit))
    for (const group of new Set(filled.projects.map(r => r.group).filter(Boolean)))
      assert.ok(filled.projects.filter(r => r.group === group).reduce((n,r) => n+r.n,0) <= w.category)
    if (!solo) assert.equal(R.view(g, s === "AX" ? "AW" : "AX").year_start, undefined)
    order("confirm")
  }
  assert.equal(g.turn, 2)
  assert.equal(g.state, "move")
  assert.equal(g.active, solo ? "Solo" : "AX")
  assert.equal(g.annual.pending, undefined)
  const closed = g.annual.history[1940]
  if (solo) baseline = copy(closed)
  else {
    assert.deepEqual(closed, baseline)
    for (const seat of ["AX","AW","AS"]) assert.deepEqual(Object.keys(R.view(g,seat).year_record.orders), [seat])
  }
  for (const role of ["Observer", solo ? "AX" : "Solo"]) {
    const bill = R.view(g,role).year_record
    assert.deepEqual(bill.orders,{})
    assert.deepEqual(bill.labels,{})
  }
  const bill = v().year_record
  assert.equal(bill.year,1940)
  assert.deepEqual(Object.keys(bill.orders),solo ? ["AX","AW","AS"] : ["AX"])
  assert.equal(bill.labels.rp0,"航空基础")
  assert.deepEqual(Object.keys(bill.labels).sort(), [...new Set(Object.values(bill.orders).flatMap(Object.keys))].sort())
  for (const a of phases.slice(0,4)) act(a)
  const u = g.awaw_mobilization.events.it.orders.find(r => r.code === "inf").units[0]
  const id = "U" + String(u+1).padStart(4,"0")
  act("build_opening_ground", id)
  assert.equal(g.national_brp.it,71)
  act("undo")
  assert.equal(g.national_brp.it,74)
  act("build_opening_ground", id)
  assert.equal(g.national_brp.it,71)
  assert.equal(g.construction_spent.it,3)
  assert.equal(g.transactions.filter(t => t.reason === "year_start").length,6)
}

const snap = copy(baseline.snapshot)
snap.year = 1941
snap.powers.uk.balance = -15
const debt = Y.calculate("uk",snap,0)
assert.deepEqual([debt.reduction,debt.carried,debt.total],[3,12,175])
snap.powers.uk.balance = -16
assert.equal(Y.calculate("uk",snap,0).reduction,4)
snap.powers.de.areas.push({kind:"conquest",value:17})
assert.equal(Y.calculate("de",snap,10).growth,8)
assert.equal(Y.calculate("de",snap,1).growth,5)
snap.year = 1946
assert.deepEqual(["de","it","uk","fr"].map(n=>Y.rate(n,snap)),[50,20,40,30])
snap.germanWar = true
assert.equal(Y.rate("ru",snap),50)
snap.USAT = 52
assert.equal(Y.rate("us",snap),50)
const at = name => D.all_hexes.find(x=>D.hex_city_name[x]===name)
g.control[at("Paris")] = "de"
g.control[at("Leningrad")] = "de"
g.control[at("Tunis")] = "it"
g.annual.effective = { turn:g.turn, USAT:0, die:3 }
const zero = Object.fromEntries(Object.keys(A.opening).map(n=>[n,0]))
Y.freeze(g,1941,zero,g.control)
const captured = g.annual.pending.snap
assert.equal(Y.calculate("fr",captured,4).loss,20)
assert.equal(Y.calculate("ru",captured,4).ic,60)
assert.equal(Y.calculate("it",captured,4).income,15)
assert.equal(Y.calculate("de",captured,4).income,30)
delete g.annual.effective
Y.freeze(g,1941,zero,g.control)
assert.ok(g.annual.pending.issues.length)
assert.deepEqual(Y.view(g.annual).actions,[])
assert.equal(R.setup(1,"A3R Europe (Prototype)",{solo:true}).annual,undefined)
console.log("AWAW YSS: natural spring, role isolation, winter costs, control, growth, deficits and limits OK")
