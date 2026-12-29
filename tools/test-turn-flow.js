"use strict"
const assert = require("node:assert/strict")
const R = require("../rules")

for (const solo of [false, true]) {
  let g = R.setup(2024, "Europe", { solo })
  // 从完成初设后的 AX 移动阶段进入；完整初设另由 test-solo 覆盖。
  g.state = "move"
  g.active = solo ? "Solo" : "AX"
  g.phasing = "AX"
  g.mp = { 0: 1 }
  g.air[0].dead = 1
  g.air[0].starved = 1
  g.air[0].hex = 0
  const isolated = g.air[0].id
  const view = () => R.view(g, g.active)
  function act(verb) { g = R.action(g, g.active, verb) }

  for (const [side, next] of [["AX", "AW"], ["AW", "AS"], ["AS", "AX"]]) {
    assert.equal(view().turn_side, side)
    assert.equal(view().actions.end_movement, 1)
    assert.equal(view().actions.finish_movement, undefined)
    const before = JSON.stringify(g)
    R.action(g, solo ? "Observer" : next, "end_movement")
    assert.equal(JSON.stringify(g), before)
    act("end_movement")
    assert.equal(view().phase, "combat")
    assert.deepEqual(view().next_turn, { side: next, turn: side === "AS" ? 1 : 0 })
    act("undo")
    assert.equal(view().phase, "movement")
    if (side === "AX") assert.equal(g.mp[0], 1)
    act("end_movement")
    act("end_combat")
    assert.equal(view().turn_side, next)
    assert.equal(view().phase, "movement")
    assert.equal(view().actions.undo, undefined)
    assert.deepEqual(g.mp, {})
    assert.equal(g.air.some(a => a.id === isolated), next !== "AX")
  }
  assert.equal(view().turn_name, "Winter 1939")

  // 每季都经正常动作交接，直到最后一个玩家回合。
  while (view().turn_name !== "Winter 1946" || view().turn_side !== "AS") {
    assert.ok(g.turn < 30)
    act("end_movement")
    act("end_combat")
  }
  act("end_movement")
  assert.equal(view().next_turn, null)
  act("end_combat")
  assert.equal(g.active, "None")
  for (const role of ["Solo", "AX", "Observer"]) {
    const v = R.view(g, role)
    assert.equal(v.phase, "game_over")
    assert.equal(v.actions, undefined)
    assert.equal(v.turn_name, "Winter 1946")
  }
  const oldSave = { ...g, turn: g.turn + 1 }
  assert.equal(R.view(oldSave, "Observer").turn_name, "Winter 1946")
}
console.log("阶段交接、行动权、撤回、移动力、孤立释放、跨季和最后回合均通过")
