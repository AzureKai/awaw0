"use strict"
const assert = require("node:assert/strict")
const R = require("../rules")
const P = require("../rulesets")
const balances = { de: 100, it: -20, uk: 60, fr: 40, ru: 500, us: 500 }
assert.equal(P.a3rInitiative(balances, { ru: null, us: null }, 1, "AL").first, "AL")
assert.equal(P.a3rInitiative(balances, {}, 1).axis, 100)
assert.equal(P.a3rInitiative(balances, {}, 1).allies, 100)
assert.equal(P.a3rInitiative(balances, { ru: 0, us: 1 }, 1).allies, 600)
assert.equal(P.a3rInitiative(balances, { ru: 0, us: 1 }, 2).allies, 1100)
assert.equal(P.a3rInitiative(balances, { ru: -1, us: -1 }, 0, "AL").first, "AX")
for (const solo of [false, true]) {
  let g = R.setup(11, "A3R Europe (Prototype)", { solo })
  // Preserve coverage of the previous save format; shared stages have their own test.
  g.allied_phases = false
  g.a3r_sr_sequence = false
  Object.assign(g, { state: "move", segment: "air", phasing: "AX", active: solo ? "Solo" : "AX",
    air: [], naval: [], airbases: [] })
  g.units.fill(16)
  const view = () => R.view(g, g.active)
  const act = action => { g = R.action(g, g.active, action) }
  function finish() {
    for (const action of ["finish_air", "finish_naval", "end_movement", "end_combat",
      "finish_construction", "finish_ground_redeployment", "finish_nr", "finish_sr"]) {
      assert.equal(view().actions[action], 1, action)
      act(action)
    }
  }
  assert.equal(view().initiative.first, "AX")
  g.national_brp.de = 0
  g.national_brp.it = 0
  finish()
  assert.equal(g.phasing, "AW")
  assert.equal(g.turn, 0)
  assert.equal(view().initiative.first, "AX", "no mid-season reorder")
  finish()
  assert.equal(g.phasing, "AS")
  finish()
  assert.equal(g.turn, 1)
  assert.equal(g.phasing, "AW", "Allies act last then first across seasons")
  assert.equal(view().initiative.first, "AL")
  assert.equal(view().initiative.axis, 0)
  assert.equal(view().actions.undo, undefined)
  // Save/load and view requests preserve the frozen initiative.
  g = JSON.parse(JSON.stringify(g))
  const snapshot = JSON.stringify(g)
  R.view(g, "Observer")
  assert.equal(JSON.stringify(g), snapshot)
  R.action(g, "Observer", "finish_air")
  assert.equal(JSON.stringify(g), snapshot)
  g.national_brp.de = 100
  g.national_brp.it = 100
  for (const next of ["AS", "AX", "AW"]) { finish(); assert.equal(g.phasing, next) }
  assert.equal(g.turn, 2)
  assert.equal(view().initiative.reason, "tie")
  assert.equal(view().initiative.first, "AL")
  g.national_brp.de = 500
  for (const next of ["AS", "AX", "AX"]) { finish(); assert.equal(g.phasing, next) }
  assert.equal(g.turn, 3)
  assert.equal(view().initiative.first, "AX", "Axis double move")
  // Last game turn ends safely under either initiative order.
  for (const first of ["AX", "AL"]) {
    g.turn = 29
    g.initiative.first = first
    g.phasing = first === "AX" ? "AS" : "AX"
    g.active = solo ? "Solo" : g.phasing
    g.state = "move"
    g.segment = "air"
    finish()
    assert.equal(g.state, "game_over")
    assert.equal(g.active, "None")
  }
}
console.log("A3R 先手：首季、同分、负余额、参战时机、双动、完整阶段交接、存档与终局通过")
