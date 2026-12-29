"use strict"
const assert = require("node:assert/strict")
const R = require("../rules")

assert.deepEqual(R.roles("Europe", { solo: true }), ["Solo"])
assert.deepEqual(R.roles("Europe", {}), ["AX", "AW", "AS"])
let solo = R.setup(2024, "Europe", { solo: true, sequence: 3 })
let multi = R.setup(2024, "Europe", { sequence: 3 })

function compareViews() {
  assert.equal(solo.active, "Solo")
  const v = R.view(solo, "Solo")
  assert.equal(v.turn_side, multi.active)
  assert.deepEqual(v, R.view(multi, multi.active))
  return v
}

function act(name, arg) {
  solo = R.action(solo, "Solo", name, arg)
  multi = R.action(multi, multi.active, name, arg)
  compareViews()
}

for (const role of ["Observer", "AX", "AW", "AS"]) {
  assert.equal(R.view(solo, role).actions, undefined)
  const before = JSON.stringify(solo)
  R.action(solo, role, "finish_setup")
  assert.equal(JSON.stringify(solo), before)
}

// 将预置的超额空军调往可容纳它的基地；用正常选择与落格动作走完初设。
for (const side of ["AW", "AX", "AW", "AS"]) {
  let v = compareViews()
  assert.equal(v.setup_stage.actor, side)
  for (let tries = 0; v.overflow.length; tries++) {
    assert.ok(tries < 100, "初设调整应收敛")
    const plane = solo.air.find(a => v.overflow.includes(String(a.hex)) &&
      v.actions.setup_select.includes(a.id))
    assert.ok(plane)
    act("setup_select", plane.id)
    const dest = compareViews().actions.deploy.find(id => {
      if (id === String(plane.hex)) return false
      const trial = R.action(structuredClone(solo), "Solo", "deploy", id)
      return !R.view(trial, "Solo").overflow.includes(id)
    })
    assert.ok(dest)
    act("deploy", dest)
    v = compareViews()
  }
  act("finish_setup")
}

for (const side of ["AX", "AW", "AS"]) {
  assert.equal(compareViews().segment, "air")
  act("finish_air")
  assert.equal(compareViews().segment, "naval")
  act("finish_naval")
  const v = compareViews()
  assert.equal(v.turn_side, side)
  assert.equal(v.phase, "movement")
  act("select_unit", v.actions.select_unit[0])
  const dest = compareViews().actions.move?.[0]
  if (dest) {
    act("move", dest)
    act("undo")
  }
  act("stop")
  solo = JSON.parse(JSON.stringify(solo))
  act("end_movement")
  assert.equal(compareViews().phase, "combat")
  act("end_combat")
  assert.equal(compareViews().phase, "construction")
  if (side === "AX") {
    act("build_naval", "de:sub:1")
    const port = compareViews().actions.place_built.find(x => !x.startsWith("BOX:"))
    act("place_built", port)
    assert.equal(compareViews().phase, "construction")
  }
  act("finish_construction")
  assert.equal(compareViews().phase, "redeployment")
  act("finish_ground_redeployment")
  assert.equal(compareViews().segment, "naval_redeployment")
  if (side === "AX") {
    act("select_redeploy", compareViews().actions.select_redeploy[0])
    act("redeploy", compareViews().actions.redeploy[0])
  }
  act("finish_nr")
  assert.equal(compareViews().segment, "strategic_redeployment")
  act("finish_sr")
}
assert.equal(compareViews().turn_side, "AX")
assert.equal(solo.turn, 1)
act("finish_air")
/* 21.72B/27.82B：上季新造的潜艇在建造当回合的重部署阶段换过港，
 * 随了一个对手回合，到本方这个回合开始就解翻面，可以正常换港。 */
const builtSub = solo.naval.find(n => n.code === "sub")
assert.equal(builtSub.inverted, undefined, "跨对手回合后本方回合开始解翻面")
const built = compareViews().actions.select_naval[0]
act("select_naval", built)
const port = compareViews().actions.naval_move[0]
assert.ok(port, "上季建造的舰艇本季有换港目标")
act("naval_move", port)
assert.equal(solo.naval.find(n => n.id === built).hex, Number(port))
console.log("Solo：席位、旁观、四次初设、三方行动、撤回、存档和跨季与三人局一致")
