"use strict"
const assert = require("node:assert/strict")
const R = require("../rules")
const D = require("../data")

for (const solo of [false, true]) {
  let g = R.setup(3, "Europe", { solo, sequence: 1 })
  g.state = "move"
  g.segment = "air"
  g.phasing = "AX"
  g.active = solo ? "Solo" : "AX"
  g.units.fill(16)
  g.air = []
  g.naval = []
  g.airbases = []
  const u = D.unit_name.findIndex((_, i) => D.unit_nation[i] === "de" && D.unit_type[i] === "inf")
  const id = "U" + String(u + 1).padStart(4, "0")
  const origin = D.all_hexes.find(x => D.hex_city_name[x] === "Berlin")
  g.units[u] = origin << 8 | D.unit_max_steps[u] << 1
  const view = () => R.view(g, g.active)
  const act = (verb, arg) => { g = R.action(g, g.active, verb, arg) }
  const brp = g.brp.AX
  for (const finish of ["finish_air", "finish_naval", "end_movement"]) {
    assert.equal(view().actions.build_naval, undefined)
    act("build_naval", "de:sub:1")
    assert.equal(g.brp.AX, brp)
    act(finish)
  }
  act("end_combat")
  assert.equal(view().phase, "construction")
  act("end_movement")
  assert.equal(view().phase, "construction")
  act("finish_construction")
  assert.ok(view().actions.select_redeploy.includes(id))
  act("select_redeploy", id)
  const target = view().actions.redeploy[0]
  assert.ok(target)
  const sea = D.all_hexes.find(x => D.hex_terrain[x] === 1)
  act("redeploy", String(sea))
  assert.equal(g.units[u] >> 8, origin)
  assert.equal(view().actions.end_redeployment, undefined)
  act("redeploy", target)
  assert.equal(g.units[u] >> 8, Number(target))
  assert.ok(!view().actions.select_redeploy?.includes(id))
  g = JSON.parse(JSON.stringify(g))
  act("undo")
  assert.equal(g.units[u] >> 8, origin)
  assert.ok(view().actions.redeploy.includes(target))
  act("cancel_redeploy")
  const foe = D.unit_name.findIndex((_, i) => D.unit_nation[i] === "ru" && D.unit_type[i] === "inf")
  g.units[foe] = R._t.getNeighbor(origin, 0) << 8 | D.unit_max_steps[foe] << 1
  assert.ok(!view().actions.select_redeploy?.includes(id))
  act("end_redeployment")
  assert.equal(view().turn_side, "AW")
  assert.equal(view().segment, "air")
}
console.log("建造阶段隔离、战术重部署路径、敌邻接、一次性、撤回与交接通过")
