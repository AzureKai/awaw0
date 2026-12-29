"use strict"
const assert = require("node:assert/strict")
const R = require("../rules")
const finishes = ["finish_air", "finish_naval", "end_movement", "end_combat",
  "finish_construction", "finish_nr", "finish_sr"]
for (const solo of [false, true]) {
  let g = R.setup(21, "A3R Europe (Prototype)", { solo })
  Object.assign(g, { state: "move", segment: "air", phasing: "AX", active: solo ? "Solo" : "AX",
    air: [], naval: [], airbases: [] })
  g.units.fill(16)
  const v = () => R.view(g, g.active)
  const act = action => { assert.equal(v().actions[action], 1, action); g = R.action(g, g.active, action) }
  for (const action of finishes) act(action)
  assert.equal(g.phasing, "AW")
  assert.equal(g.turn, 0)
  assert.ok(v().allied_phases)
  g.national_brp.de = 0
  g.national_brp.it = 0
  function alliedTurn() {
    for (const action of finishes) {
      assert.equal(g.phasing, "AW")
      const phase = g.state, segment = g.segment
      if (action === "finish_construction") {
        g.build_pending = { nation: "uk", cost: 3 }
        R.action(g, g.active, action)
        assert.equal(g.phasing, "AW", "pending purchase blocks handoff")
        g.build_pending = null
      }
      if (action === "end_movement") { g.moved = [10]; g.mp = { 10: 0 } }
      if (action === "end_combat") g.attacked = [100]
      if (action === "finish_nr") g.nr_done = ["AW-test-ship"]
      act(action)
      assert.equal(g.phasing, "AS")
      assert.equal(g.active, solo ? "Solo" : "AS")
      assert.equal(g.state, phase)
      assert.equal(g.segment, segment)
      assert.equal(v().actions.undo, undefined)
      if (action === "end_movement") {
        assert.deepEqual(g.moved, [10])
        assert.equal(g.mp[10], 0)
      }
      if (action === "end_combat") assert.deepEqual(g.attacked, [100])
      const before = JSON.stringify(g)
      R.action(g, solo ? "Observer" : "AW", action)
      assert.equal(JSON.stringify(g), before, "previous seat cannot finish AS stage")
      g = JSON.parse(JSON.stringify(g))
      if (action === "finish_nr") {
        // A different seat's logistics record must not be inherited.
        assert.deepEqual(g.nr_done, [])
        assert.ok(g.post_combat_supply)
        g.nr_done = ["AS-test-ship"]
      }
      act(action)
      assert.equal(v().actions?.undo, undefined)
      if (action !== "finish_sr") assert.equal(g.phasing, "AW")
      if (action === "finish_construction") {
        assert.equal(g.state, "naval_redeployment", "A3R has no extra AWAW TR phase")
        assert.equal(v().actions.finish_ground_redeployment, undefined)
      }
      if (action === "finish_nr") assert.deepEqual(g.nr_done, ["AW-test-ship"])
    }
  }
  alliedTurn()
  assert.equal(g.turn, 1)
  assert.equal(g.phasing, "AW", "Allied double move starts with shared air stage")
  assert.equal(g.segment, "air")
  assert.equal(g.initiative.first, "AL")
  alliedTurn()
  assert.equal(g.phasing, "AX")
  assert.equal(g.turn, 1)
  for (const action of finishes) act(action)
  assert.equal(g.turn, 2)
  assert.equal(g.phasing, "AW")
  // Final Allied turn ends the game when Axis held initiative.
  g.turn = 29
  g.initiative.first = "AX"
  alliedTurn()
  assert.equal(g.state, "game_over")
}
console.log("A3R 盟军共享阶段：逐段交接、权限、读档、移动/战斗记录、补给、双动及终局通过")
