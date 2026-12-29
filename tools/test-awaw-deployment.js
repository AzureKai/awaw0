"use strict"
const assert = require("node:assert/strict"), R = require("../rules"), D = require("../data"), G = require("../awaw-deployment")
const uid = u => "U" + String(u + 1).padStart(4, "0")
let g = R.setup(23, "AWAW Europe (Foundation)", { solo: true })
const v = () => R.view(g, g.active)
function act(name, arg) { g = R.action(g, g.active, name, arg) }
for (const [id, spec] of Object.entries(G.garrisons)) {
  const u = D.unit_appearance.indexOf(id)
  assert.ok(spec.region.includes(D.hex_nation[g.units[u] >> 8]))
}
for (const id of G.ethiopia) {
  const u = D.unit_appearance.indexOf(id)
  assert.equal(v().units.find(p => p.id === uid(u)).grid, "BOX:eth")
  assert.equal(g.units[u] >> 8, 0)
}
const bomber = g.air.find(a => a.nation === "uk" && a.code === "strb")
assert.equal(v().units.find(p => p.id === bomber.id).grid, "BOX:atl_sw")
for (const country of ["sy", "lb"]) {
  const x = D.all_hexes.find(x => D.hex_nation[x] === country)
  assert.equal(v().control[x], country, "Sweden/Luxembourg must not be French colonies")
}
act("finish_setup") // Poland -> Axis
assert.ok(!(v().actions.select_pool_unit || []).some(id => G.ethiopia.includes(D.unit_appearance[Number(id.slice(1)) - 1])))
act("finish_setup") // Axis -> WA
assert.ok(!(v().actions.select_air_pool || []).includes(bomber.id), "SW bomber cannot teleport to a land base")
const u = D.unit_appearance.indexOf("fr_1x3_Levant")
act("setup_select", uid(u))
assert.ok(v().actions.deploy.length)
assert.ok(v().actions.deploy.every(x => D.hex_nation[Number(x)] === "ls"))
const paris = D.all_hexes.find(x => D.hex_city_name[x] === "Paris")
const before = JSON.stringify(g)
act("deploy", String(paris))
assert.equal(JSON.stringify(g), before)
const dest = v().actions.deploy[0]
act("deploy", dest)
assert.equal(g.units[u] >> 8, Number(dest))
act("undo")
act("cancel_setup")
const malformed = structuredClone(g)
malformed.units[u] = paris << 8
assert.equal(R.view(malformed, "Solo").actions.finish_setup, undefined, "garrison validation cannot be skipped")
assert.equal(R.action(malformed, "Solo", "finish_setup").setup_step, 2)
act("finish_setup"); act("finish_setup")
  require("./mobilization-fixture")(g)
assert.equal(g.state, "move")
// National movement restrictions apply after setup, not just to setup targets.
const polish = D.unit_nation.findIndex(n => n === "pl")
const edge = D.all_hexes.flatMap(x => Array.from({length:6},(_,d) => [x,R._t.getNeighbor(x,d)]))
  .find(([x,y]) => D.hex_nation[x] === "po" && D.hex_nation[y] === "de")
assert.ok(edge)
const movement = structuredClone(g)
movement.units[polish] = edge[0] << 8
R.view(movement, movement.active)
assert.equal(R._t.can_move_to(polish, edge[1]).reason, "national_deployment_restriction")
g = JSON.parse(JSON.stringify(g))
assert.equal(v().units.find(p => p.id === bomber.id).grid, "BOX:atl_sw")
// All deployment features are absent in older foundation saves, and A3R.
const old = R.setup(23, "AWAW Europe (Foundation)", {})
delete old.awaw_deployment; delete old.awaw_construction
assert.doesNotThrow(() => R.view(old, old.active))
assert.equal(R.setup(23, "A3R Europe (Prototype)", {}).awaw_deployment, undefined)
console.log("AWAW opening: French regions, Ethiopian/SW boxes, geography codes, illegal setup, save compatibility")
