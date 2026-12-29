"use strict"
const assert = require("node:assert/strict")
const R = require("../rules")
const D = require("../data")

let game = R.setup(1, "Europe", {})
game.state = "move"
game.active = "AX"
const plane = game.air.find(a => a.id === "A1")
const origin = plane.hex
R.action(game, "AX", "select_air", plane.id)
const view = () => R.view(game, "AX")
const targets = view().actions.air_move
const adjacent = Array.from({ length: 6 }, (_, dir) => R._t.getNeighbor(origin, dir))
const target = targets.find(id => !adjacent.includes(Number(id)))
assert.ok(target, "存在跨越多个六角格的转场")
assert.match(view().prompt, /8 格/)
assert.ok(!targets.includes(String(origin)))
// 柏林到利比亚的友方港口超出八格范围。
const distant = D.all_hexes.find(x => D.hex_nation[x] === "li" && D.hex_port[x])
assert.ok(distant)
assert.ok(!targets.includes(String(distant)))
R.action(game, "AX", "air_move", String(distant))
assert.equal(plane.hex, origin)
game.air.push({ ...plane, id: "full", hex: Number(target), cf: 20 })
assert.ok(!(view().actions.air_move || []).includes(target))
R.action(game, "AX", "air_move", target)
assert.equal(plane.hex, origin)
game.air.pop()
R.action(game, "AX", "air_move", target)
assert.equal(plane.hex, Number(target))
assert.ok(!view().actions.select_air?.includes(plane.id))
game = R.action(game, "AX", "undo")
assert.equal(game.air.find(a => a.id === plane.id).hex, origin)
assert.ok(view().actions.air_move.includes(target))
console.log("空军转场：多格、超程、容量、重复行动和撤回通过")
