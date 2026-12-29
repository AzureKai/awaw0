"use strict"
const assert = require("node:assert/strict")
const R = require("../rules")
const D = require("../data")
const berlin = D.all_hexes.find(x => D.hex_city_name[x] === "Berlin")
const essen = D.all_hexes.find(x => D.hex_city_name[x] === "Essen")
const u = D.unit_name.findIndex((_, i) => D.unit_nation[i] === "de" && D.unit_type[i] === "inf")
const id = "U" + String(u + 1).padStart(4, "0")
for (const solo of [false, true]) {
  let g = R.setup(3, "Europe", { sequence: 3, solo })
  Object.assign(g, { state: "naval_redeployment", active: solo ? "Solo" : "AX",
    phasing: "AX", nr_done: [], naval: [], air: [], airbases: [], selected: -1 })
  g.units.fill(16)
  g.units[u] = berlin << 8 | 2
  const act = (verb, arg) => { g = R.action(g, g.active, verb, arg) }
  const view = () => R.view(g, g.active)
  act("finish_nr")
  assert.ok(view().actions.select_redeploy.includes(id))
  g.sr_sent[berlin] = 2
  assert.ok(!view().actions.select_redeploy?.includes(id))
  g.sr_sent[berlin] = 1
  act("select_redeploy", id)
  g.sr_received[essen] = 2
  act("redeploy", String(essen))
  assert.equal(g.units[u] >> 8, berlin)
  g.sr_received[essen] = 1
  assert.ok(view().actions.redeploy.includes(String(essen)))
  act("redeploy", String(essen))
  assert.equal(g.units[u] >> 8, essen)
  assert.equal(g.sr_sent[berlin], 2)
  assert.equal(g.sr_received[essen], 2)
  act("undo")
  assert.equal(g.sr_received[essen], 1)
  act("redeploy", String(essen))
  act("finish_sr")
  assert.deepEqual(view().actions.select_redeploy, [id])
  act("select_redeploy", id)
  act("redeploy", view().actions.redeploy[0])
  assert.ok(!view().actions.select_redeploy)
  act("end_redeployment")
  assert.equal(view().turn_side, "AW")
}
console.log("SR：目标城、独立收发名额、撤回、追加 TR 与交接通过")
