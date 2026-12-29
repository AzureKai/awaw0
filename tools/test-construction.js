"use strict"
const assert = require("node:assert/strict")
const R = require("../rules")

for (const solo of [false, true]) {
	let g = R.setup(1, "Europe", { solo })
	g.state = "move"
	g.active = solo ? "Solo" : "AX"
	g.phasing = "AX"
	g.air = g.air.filter(a => a.code !== "aaf")
	g.brp.AX = 6
	const view = () => R.view(g, g.active)
	const act = (verb, arg) => { g = R.action(g, g.active, verb, arg) }
	const initial = view()
	assert.equal(initial.build.find(t => t.code === "aaf").cost_per_cf, 3)
	assert.equal(initial.build.find(t => t.code === "nas").cost_per_cf, 1)
	for (const [verb, code] of [["build_air", "aaf"], ["build_naval", "sub"]]) {
		assert.ok(view().actions[verb].includes("de:" + code + ":2"))
		assert.ok(!view().actions[verb].includes("de:" + code + ":3"))
		act(verb, "de:" + code + ":3")
		assert.equal(g.brp.AX, 6)
		assert.equal(g.build_pending, null)
		act(verb, "de:" + code + ":2")
		assert.equal(g.brp.AX, 0)
		assert.equal(g.build_pending.cost, 6)
		g = JSON.parse(JSON.stringify(g))
		act("cancel_build")
		assert.equal(g.brp.AX, 6)
	}
	assert.ok(!view().actions.build_naval.includes("de:ca:1"))
	act("build_naval", "de:ca:2")
	assert.equal(g.shipyards.at(-1).cf, 2)
	assert.equal(g.brp.AX, 0)
	act("undo")
	assert.equal(g.brp.AX, 6)
	// 旧存档保留已付金额，取消时按原交易退款。
	act("build_air", "de:aaf:2")
	g.build_pending.cost = 2
	g.brp.AX = 4
	act("cancel_build")
	assert.equal(g.brp.AX, 6)
}
console.log("建造费用、可用预算、拒付、船厂撤回与跨版本退款通过")
