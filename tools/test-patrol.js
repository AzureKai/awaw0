"use strict"
const assert = require("node:assert/strict")
const R = require("../rules")
const D = require("../data")
for (const [code, cf, cost] of [["sub", 1, 0], ["dd", 2, 2], ["ca", 2, 1]]) {
  let g = R.setup(7, "Europe", { solo: true, sequence: 3 })
  const home = D.all_hexes.find(x => D.hex_nation[x] === "de" && D.hex_port[x])
  Object.assign(g, { phasing: "AX", state: "move", segment: "naval",
    naval: [{ code, cf, id: "N1", nation: "de", hex: home }] })
  const act = (verb, arg) => { g = R.action(g, "Solo", verb, arg) }
  const view = () => R.view(g, "Solo")
  act("select_naval", "N1")
  g.brp.AX = 0
  if (cost) assert.ok(!view().actions.plan_patrol)
  g.brp.AX = cost
  act("plan_patrol")
  const destinations = view().actions.patrol
  assert.ok(destinations.length && destinations.every(x => D.hex_terrain[x] === 1))
  act("patrol", String(home))
  assert.equal(g.state, "patrol_destination")
  const target = destinations[0]
  act("patrol", target)
  assert.equal(g.brp.AX, 0)
  assert.equal(g.naval[0].hex, home)
  assert.equal(view().units.find(n => n.id === "N1").grid, target)
  assert.ok(!view().actions.select_naval?.includes("N1"))
  act("undo")
  assert.equal(g.brp.AX, cost)
  act("patrol", target)
  act("finish_naval")
  act("end_movement")
  g = JSON.parse(JSON.stringify(g))
  act("end_combat")
  assert.equal(view().units.find(n => n.id === "N1").grid, String(home))
  /* 21.31/21.32：巡逻返航后翻面，要等本回合重部署之后才可能解（21.72B） */
  assert.equal(g.naval[0].inverted, 1, "巡逻返航后翻面")
  assert.equal(g.naval[0].inverted_reason, "patrol")
  assert.match(view().units.find(n => n.id === "N1").inverted_note, /巡逻/)
}
console.log("巡逻：海格、费用、换港互斥、母港保留、读档、撤回和返航通过")
