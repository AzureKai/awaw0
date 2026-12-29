"use strict"
const assert = require("node:assert/strict"), R = require("../rules"), D = require("../data")
const uid = u => "U" + String(u + 1).padStart(4, "0")
let g
const fresh = () => { g = R.setup(13, "AWAW Poland Rebuild Test", { solo: true }); return g.test_fixture.losses }
const v = () => R.view(g, g.active)
function act(name, arg) {
  const offered = v().actions[name]
  assert.ok(Array.isArray(offered) ? offered.includes(arg) : offered === 1, name + " " + arg)
  g = R.action(g, g.active, name, arg)
}
let [one, other, two] = fresh()
const balances = structuredClone(g.national_brp)
act("rebuild_unit", one)
assert.equal(g.state, "minor_rebuild_place")
assert.ok(v().actions.deploy.length)
assert.ok(v().actions.deploy.every(x => D.hex_nation[Number(x)] === "po"))
act("cancel_deploy")
assert.deepEqual(g.minor_built, {})
act("rebuild_unit", one)
g = JSON.parse(JSON.stringify(g))
const dest = v().actions.deploy[0]
const pending = JSON.stringify(g)
R.action(g, "Observer", "deploy", dest)
R.action(g, "Solo", "finish_construction")
assert.equal(JSON.stringify(g), pending)
act("deploy", dest)
assert.equal(g.minor_built.pl, 1)
assert.deepEqual(g.national_brp, balances)
assert.equal(g.transactions.length, 0)
assert.ok(!v().actions.rebuild_unit.includes(two))
assert.ok(v().actions.rebuild_unit.includes(other))
const built = JSON.stringify(g)
R.action(g, "Solo", "rebuild_unit", one)
assert.equal(JSON.stringify(g), built, "duplicate rebuild rejected")
act("undo")
assert.deepEqual(g.minor_built, {})
assert.equal(g.minor_build_log.length, 0)
act("cancel_deploy")
act("rebuild_unit", two); act("deploy", v().actions.deploy[0])
assert.equal(g.minor_built.pl, 2)
assert.equal(v().actions.rebuild_unit.length, 0)

// Rebuilding two separate one-factor counters is the Polish exception.
;[one, other] = fresh()
for (const id of [one, other]) { act("rebuild_unit", id); act("deploy", v().actions.deploy[0]) }
assert.equal(g.minor_built.pl, 2)
assert.equal(g.minor_build_log.length, 2)

// Full national supply, initial control, enemy ZoC and current control are distinct.
;[one] = fresh()
act("rebuild_unit", one)
const legal = v().actions.deploy.map(Number)
const x = legal.find(x => !D.hex_fort[x])
assert.ok(x)
g.construction_control[x] = "de"
assert.ok(!(v().actions.deploy || []).includes(String(x)), "recapture this player turn cannot construct")
g.construction_control[x] = "pl"
g.control[x] = "de"
assert.ok(!(v().actions.deploy || []).includes(String(x)), "lost hex cannot construct")
g.control[x] = "pl"
const armor = D.unit_nation.findIndex((n,u) => n === "de" && D.unit_type[u] === "tank")
const adjacent = Array.from({length:6},(_,d) => R._t.getNeighbor(x,d)).find(y => D.hex_terrain[y] >= 2)
assert.ok(adjacent)
g.units[armor] = adjacent << 8
assert.ok(!(v().actions.deploy || []).includes(String(x)), "enemy armor ZoC blocks building")
g.units[armor] = 0
const warsaw = D.all_hexes.find(x => D.hex_city_name[x] === "Warsaw")
g.control[warsaw] = "de"
assert.equal((v().actions.deploy || []).length, 0, "no Polish reconstruction after loss of capital")
// An allied major power does not inherit Poland's unlimited national supply.
g.control[warsaw] = "pl"; v()
assert.equal(R._t.trace_land_supply("AW", "pl")[warsaw], 2)
assert.equal(R._t.trace_land_supply("AW", "uk")[warsaw], 1)
// Per-turn quota persists over AW/AS handoff, resets at next Allied turn.
fresh(); g.minor_built.pl = 2
const finish = ["finish_construction", "finish_ground_redeployment", "finish_nr", "finish_sr", "end_redeployment"]
for (const f of finish) { act(f); assert.equal(g.minor_built.pl, 2); act(f) }
assert.equal(g.phasing, "AX")
for (const f of ["finish_air", "finish_naval", "end_movement", "end_combat", ...finish]) act(f)
assert.equal(g.phasing, "AW")
assert.deepEqual(g.minor_built, {})
console.log("AWAW Polish rebuild: zero cost, two-factor quota, atomic placement, cancel/undo/save, control/supply/ZoC, handoff reset")
