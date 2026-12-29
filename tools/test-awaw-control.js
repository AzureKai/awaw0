"use strict"
const assert = require("node:assert/strict")
const R = require("../rules"), D = require("../data")
let g = R.setup(31, "AWAW Economy & Control Test", { solo: true })
const v = () => R.view(g, "Solo")
const act = (verb, arg) => { g = R.action(g, "Solo", verb, arg) }
act("finish_air"); act("finish_naval")
const { unit, target } = g.test_fixture
act("select_unit", unit)
assert.ok(v().actions.move.includes(target))
const before = structuredClone(g)
act("move", target)
assert.equal(g.control[target], "de")
assert.equal(g.control_events.at(-1).from, "pl")
g = JSON.parse(JSON.stringify(g))
act("undo")
assert.deepEqual(g.control, before.control)
assert.deepEqual(g.control_events, before.control_events)
act("move", target)
const next = v().actions.move.find(x => x !== target)
assert.ok(next)
act("move", next)
assert.equal(g.control[target], "de", "occupation persists after leaving")
act("stop")
// Inject hostile control to test integration, without a fake occupation action.
const berlin = D.all_hexes.find(x => D.hex_city_name[x] === "Berlin")
g.control[berlin] = "pl"
v()
assert.equal(R._t.trace_land_supply("AX")[berlin], 0)
act("end_movement"); act("end_combat")
act("build_air", "de:aaf:1")
assert.equal(g.state, "build_place")
assert.ok(!(v().actions.place_built || []).includes(String(berlin)), "lost construction site rejected; no other full supply source may remain")
const saved = JSON.stringify(g)
act("place_built", String(berlin))
assert.equal(JSON.stringify(g), saved)
act("cancel_build")
// Neutral land must not be invaded even when unoccupied.
const u = Number(unit.slice(1)) - 1
const border = D.all_hexes.flatMap(x => Array.from({ length: 6 }, (_, d) => [x, R._t.getNeighbor(x, d)]))
  .find(([x,y]) => D.hex_nation[x] === "de" && D.hex_nation[y] === "be")
assert.ok(border, "German/Belgian border fixture exists")
{
  g.state = "move"; g.segment = "ground"; g.units[u] = border[0] << 8; g.mp = {}; g.moved = []
  v()
  assert.equal(R._t.can_move_to(u, border[1]).reason, "neutral_or_no_access")
}
// §29.22/24: friendly transit preserves ownership; liberation restores home.
v()
const paris = D.all_hexes.find(x => D.hex_city_name[x] === "Paris")
g.control[paris] = "de"
R._t.occupy_hex(paris, "uk")
assert.equal(g.control[paris], "fr")
R._t.occupy_hex(paris, "uk")
assert.equal(g.control[paris], "fr")
R._t.occupy_hex(paris, "de")
assert.equal(g.control[paris], "de")
g.awaw_version = 999
assert.throws(() => v(), /Unsupported/)
console.log("AWAW control: occupation, persistent control, save/undo, lost supply/build site, neutral access")
