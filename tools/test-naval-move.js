"use strict"
const assert = require("node:assert/strict")
const R = require("../rules")
const D = require("../data")

let game = R.setup(1, "Europe", {})
game.state = "move"
game.active = "AX"
const origin = D.all_hexes.find(x => D.hex_nation[x] === "de" && D.hex_port[x])
const ship = { id: "N1", code: "dd", nation: "de", hex: origin, cf: 2 }
game.naval = [ship, { ...ship, id: "N2", hex: 0, box: "atlantic" }]
const view = () => R.view(game, "AX")
assert.deepEqual(view().actions.select_naval, ["N1"])
R.action(game, "AX", "select_naval", ship.id)
assert.equal(view().sel, ship.id)
const targets = view().actions.naval_move
assert.ok(targets.length)
assert.ok(targets.every(id => D.hex_port[Number(id)] && Number(id) !== origin))
const farPort = D.all_hexes.find(x => D.hex_city_name[x] === "Tripoli")
assert.ok(farPort)
assert.ok(!targets.includes(String(farPort)), "北德出发的舰艇不能直接转往的黎波里")
R.action(game, "AX", "naval_move", String(farPort))
assert.equal(ship.hex, origin)
const target = targets[0]
const inland = D.all_hexes.find(x => D.hex_nation[x] === "de" && D.hex_terrain[x] === 3)
R.action(game, "AX", "naval_move", String(inland))
assert.equal(ship.hex, origin)
game.naval.push({ ...ship, id: "full", hex: Number(target), cf: 49 })
assert.ok(!(view().actions.naval_move || []).includes(target))
R.action(game, "AX", "naval_move", target)
assert.equal(ship.hex, origin)
game.naval.pop()
R.action(game, "AX", "stop_naval")
assert.equal(game.state, "move")
R.action(game, "AX", "select_naval", ship.id)
R.action(game, "AX", "naval_move", target)
assert.equal(ship.hex, Number(target))
/* 21.224：同一战场内港口→港口的正常换基地不翻面（21.311 的活动清单不含换港） */
assert.equal(ship.inverted, undefined)
assert.ok(!view().actions.select_naval?.includes(ship.id))
game = R.action(game, "AX", "undo")
assert.equal(game.naval[0].hex, origin)
assert.ok(view().actions.naval_move.includes(target))
console.log("海军换港：地图选择、港口、容量、取消、重复行动和撤回通过")
