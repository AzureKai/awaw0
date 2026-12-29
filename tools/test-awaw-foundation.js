"use strict"
const assert = require("node:assert/strict")
const R = require("../rules")
const D = require("../data")
const A = require("../awaw-foundation")
const opening = require("../awaw-opening.json")
const fresh = (solo = true, fixture = false) => R.setup(421, A.SCENARIOS[fixture ? 1 : 0], { solo })
const view = g => R.view(g, g.active)
function act(g, name, arg) {
  const offered = view(g).actions[name]
  assert.ok(Array.isArray(offered) ? offered.includes(arg) : offered === 1, `${g.phasing}/${g.state}/${g.segment}: ${name} ${arg}`)
  return R.action(g, g.active, name, arg)
}
const finishes = ["finish_air", "finish_naval", "end_movement", "end_combat", "finish_construction",
  "finish_ground_redeployment", "finish_nr", "finish_sr", "end_redeployment"]

// Real setup through public actions; Solo and multiplayer are equivalent.
let solo = fresh(), multi = fresh(false)
assert.equal(R.scenarios[0], A.SCENARIOS[0])
assert.deepEqual(solo.national_brp, { de: 110, it: 40, uk: 60, fr: 40, ru: 80, us: 160 })
for (const [n, config] of Object.entries(opening.nations)) {
  assert.equal(new Set(config.ground).size, config.ground.length)
  for (const id of config.ground) assert.equal(D.unit_nation[D.unit_appearance.indexOf(id)], n)
}
function both(name, arg) {
  solo = act(solo, name, arg); multi = act(multi, name, arg)
  assert.deepEqual(view(solo), view(multi))
  const before = JSON.stringify(solo)
  view(solo); assert.equal(JSON.stringify(solo), before, "view is pure")
}
for (let i = 0; i < 4; i++) {
  assert.deepEqual(view(solo).overflow, [])
  both("finish_setup")
}
function bothMobilize() {
  solo = require("./mobilization-fixture")(solo)
  multi = require("./mobilization-fixture")(multi)
  assert.deepEqual(view(solo), view(multi))
}
bothMobilize()
for (let season = 0; season < 2; season++) {
  assert.equal(solo.phasing, "AX")
  for (const finish of finishes) both(finish)
  assert.equal(solo.phasing, "AW")
  if (season === 0) bothMobilize()
  for (const finish of finishes) {
    both(finish)
    assert.equal(solo.phasing, "AS")
    const before = JSON.stringify(multi)
    R.action(multi, "AW", finish)
    assert.equal(JSON.stringify(multi), before, "previous seat rejected")
    solo = JSON.parse(JSON.stringify(solo)); multi = JSON.parse(JSON.stringify(multi))
    both(finish)
  }
}
assert.equal(solo.turn, 2)
assert.equal(solo.state, "year_start_pending")
assert.equal(solo.year_start_pending, 1940)
assert.equal(view(solo).year_start.step, "economy")
assert.deepEqual(Object.keys(view(solo).actions), ["year_order"])
const legacyAnnual = structuredClone(solo)
delete legacyAnnual.annual
assert.deepEqual(view(legacyAnnual).actions, {})

// National construction, partial factors, original payer/amount refunds and undo.
let g = fresh(true, true)
for (const verb of finishes.slice(0, 4)) g = act(g, verb)
assert.equal(g.segment, "construction")
assert.ok(view(g).actions.build_air.includes("de:aaf:2"))
g.national_brp.de = 5
assert.ok(!view(g).actions.build_air.includes("de:aaf:2"), "Italy cannot pay for Germany")
g.national_brp.de = 6
g = act(g, "build_air", "de:aaf:2")
assert.equal(g.national_brp.de, 0)
assert.equal(g.national_brp.it, 40)
assert.equal(g.construction_spent.de, 6)
assert.equal(g.build_pending.payer, "de")
const pending = JSON.stringify(g)
R.action(g, "Solo", "finish_construction")
R.action(g, "Solo", "build_air", "de:aaf:2")
R.action(g, "Observer", "cancel_build")
assert.equal(JSON.stringify(g), pending, "pending blocks finish/duplicate/observer")
g = JSON.parse(pending)
g = act(g, "cancel_build")
assert.equal(g.national_brp.de, 6)
assert.equal(g.construction_spent.de, 0)
assert.equal(g.transactions.at(-1).delta, 6)
g = act(g, "undo")
assert.equal(g.national_brp.de, 0)
assert.equal(g.build_pending.cost, 6)
g = act(g, "cancel_build")
g.national_brp.de = 100
g.construction_spent.de = 49
assert.ok(!view(g).actions.build_air.includes("de:aaf:1"), "construction limit independent of cash")
/* P2-N03：海军建造不再整体屏蔽，改由船坞港建造点/容量（27.724B）与建造限额约束。 */
assert.deepEqual((view(g).actions.build_naval || []).filter(arg => arg.startsWith("de:ca:")), [],
	"Kiel 船坞已满 4/4 时不能无限铺设 CA")
g.shipyards = g.shipyards.filter(s => s.yard_port !== "Kiel")
g.construction_spent.de = 0
assert.ok((view(g).actions.build_naval || []).includes("de:ca:2:Kiel"), "腾出 Kiel 空位后可以把新 CA 下到船坞图")
assert.ok(!(view(g).actions.build_naval || []).includes("de:ca:1:Kiel"), "CA 只按偶数战力铺设")
assert.equal(A.cost("tank", 4), 8)
assert.equal(A.cost("inf", 3), 3)
assert.equal(A.cost("nas", 2), 2)
assert.equal(A.cost("strb", 2), 6)
assert.equal(A.payer("ca"), "uk")
assert.equal(A.atWar(g.diplomacy, "de", "ru"), false)
assert.equal(A.atWar(g.diplomacy, "de", "pl"), true)
assert.equal(R.setup(1, "Europe", {}).awaw_version, undefined)
assert.equal(R.setup(1, "A3R Europe (Prototype)", {}).awaw_version, undefined)
console.log("AWAW foundation: legal setup, full seasons, allied handoffs, YSS boundary, national economy, compatibility")
