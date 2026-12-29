"use strict"

const assert = require("node:assert/strict")
const rules = require("../rules")
const scenario = "AWAW Europe (Foundation)"
const phases = ["finish_air", "finish_naval", "end_movement", "end_combat",
	"finish_construction", "finish_ground_redeployment", "finish_nr", "finish_sr", "end_redeployment"]
const view = game => rules.view(game, "Solo")
const act = (game, verb, arg) => rules.action(game, "Solo", verb, arg)
const aaf = game => view(game).build.find(item => item.nation === "de" && item.code === "aaf")

const normal = rules.setup(21, scenario, { solo: true })
const realPool = view(normal).pool_schedule || []
assert.ok(realPool.filter(unit => unit.unit_class === "ground").length > 0, "默认剧本带 SC 卡待建地面库存")
assert.ok(realPool.some(unit => unit.release_turn > 0), "默认剧本带后续回合轨条目")
assert.equal(view(normal).shipyards.length, 19, "SC 卡开局船坞表 19 艘在建（de4 it4 fr4 uk7）")
assert.ok(view(normal).shipyards.every(s => s.opening && !s.ready && s.chart),
	"开局在建舰挂在船坞图上（季节列/等级行），走 27.72 续建而不是铺设回合门控")
assert.equal(view(rules.setup(21, "A3R Europe (Prototype)", { solo: true, opening_inventory: true })).pool_schedule, undefined)

let game = rules.setup(21, scenario, { solo: true, opening_inventory: true, fleet_opening: true })
const initial = view(game)
assert.equal(initial.units.filter(unit => unit.task_force).length, 9)
const fixture = initial.shipyards.find(s => s.code === "dd" && !s.opening)
assert.equal(fixture.yard_port, "Kiel")
assert.equal(fixture.ready, false)
assert.equal(fixture.cf, 3)
const [fall, winter] = initial.pool_schedule.filter(unit => unit.unit_class === "ground")
assert.equal(fall.release_turn, 0)
assert.equal(winter.release_turn, 1)
assert.ok(initial.pool_schedule.some(unit => unit.unit_class === "air" && unit.release_turn === 1))
assert.equal(aaf(game).cap, 2)
assert.equal(aaf(normal).cap, 10, "SC 卡 1939 秋德国陆航 10 点提高该型可建造上限")
assert.equal(initial.actions.build_opening_ground, undefined)

for (let step = 0; step < 4; step++) game = act(game, "finish_setup")
require("./mobilization-fixture")(game)
for (const verb of phases.slice(0, 4)) game = act(game, verb)
assert.deepEqual(view(game).actions.build_opening_ground, [fall.id])
const before = JSON.stringify(game)
assert.equal(JSON.stringify(act(game, "build_opening_ground", winter.id)), before, "future reserve is locked")
const funds = game.national_brp.de
game = act(game, "build_opening_ground", fall.id)
assert.equal(game.national_brp.de, funds - fall.build_cost)
assert.ok(view(game).actions.select_pool_unit.includes(fall.id))
assert.ok(!view(game).pool_schedule.some(unit => unit.id === fall.id))
const after = JSON.stringify(game)
assert.equal(JSON.stringify(act(game, "build_opening_ground", fall.id)), after, "cannot charge twice")
game = act(game, "undo")
assert.equal(game.national_brp.de, funds)
assert.deepEqual(view(game).actions.build_opening_ground, [fall.id])
game = act(game, "build_opening_ground", fall.id)
game = act(game, "select_pool_unit", fall.id)
const [drop] = view(game).actions.deploy
game = act(game, "deploy", drop)
assert.equal(view(game).units.find(unit => unit.id === fall.id).grid, drop)

game = act(game, "build_air", "de:aaf:2")
assert.ok(view(game).actions.place_built.length > 0)
game = act(game, "place_built", view(game).actions.place_built[0])
assert.equal(aaf(game).cap, 0)

for (const verb of phases.slice(4)) game = act(game, verb)
require("./mobilization-fixture")(game)
for (const verb of phases) {
	game = act(game, verb)
	game = act(game, verb)
}
assert.equal(game.turn, 1)
game = JSON.parse(JSON.stringify(game))
assert.equal(aaf(game).cap, 1)
assert.deepEqual(view(game).pool_schedule.filter(unit => unit.source !== "mobilization").map(unit => unit.id), [winter.id])
for (const verb of phases.slice(0, 4)) game = act(game, verb)
assert.deepEqual(view(game).actions.build_opening_ground, [winter.id])
assert.ok(view(game).actions.launch_naval.includes(fixture.id))
game = act(game, "launch_naval", fixture.id)
const data = require("../data")
const kiel = data.all_hexes.find(hex => data.hex_city_name[hex] === "Kiel" && data.hex_port[hex])
assert.deepEqual(view(game).actions.place_built, [String(kiel)])
game = act(game, "place_built", String(kiel))
assert.equal(view(game).shipyards.length, 19, "下水的测试舰离表后只剩 SC 卡在建舰")
assert.ok(view(game).units.some(unit => unit.nation === "de" && unit.type_code === "dd" && unit.level === 3))

console.log("AWAW opening test: option, reserved construction, deployment, undo, saved winter release and launch")
