"use strict"
const assert = require("node:assert/strict")
const R = require("../rules")
const D = require("../data")
for (const solo of [false, true]) {
  let g = R.setup(7, "A3R Europe (Prototype)", { solo })
  Object.assign(g, { state: "move", segment: "construction", active: solo ? "Solo" : "AX", phasing: "AX" })
  const act = (name, arg) => { g = R.action(g, g.active, name, arg) }
  const view = () => R.view(g, g.active)
  assert.equal(view().brp.AX, 200)
  assert.match(view().economy_note, /测试预算/)
  g.national_brp.de = 0
  g.national_brp.it = 100
  assert.ok(!view().actions.build_naval?.includes("de:sub:1"))
  act("build_naval", "de:sub:1")
  assert.equal(g.build_pending, null)
  assert.equal(g.national_brp.it, 100)
  g.national_brp.de = 2
  act("build_naval", "de:sub:2")
  assert.equal(g.national_brp.de, 0)
  assert.equal(g.national_brp.it, 100)
  g = JSON.parse(JSON.stringify(g))
  act("cancel_build")
  assert.equal(g.national_brp.de, 2)
  assert.equal(g.national_brp.it, 100)
  act("build_naval", "de:sub:2")
  act("undo")
  assert.equal(g.national_brp.de, 2)
  const u = D.unit_name.findIndex((_, i) => D.unit_nation[i] === "de" && D.unit_type[i] === "inf")
  const id = "U" + String(u + 1).padStart(4, "0")
  g.units[u] = 16
  g.national_brp.de = 0
  act("rebuild_unit", id)
  assert.equal(g.units[u], 16)
  g.national_brp.de = 20
  act("rebuild_unit", id)
  assert.equal(g.national_brp.de, 20 - D.unit_attack[u])
  assert.equal(g.national_brp.it, 100)
  g.air.push({ id: "A999", nation: "de", code: "aaf", cf: 2, dead: 1, hex: 0 })
  act("rebuild_air", "A999")
  assert.equal(g.national_brp.de, 14 - D.unit_attack[u])
  assert.equal(view().brp.AX, g.national_brp.de + 100)
  assert.deepEqual(g.national_brp_base, {}, "test funds must not become the US SR base")
}
console.log("A3R 国家经济：国家隔离、越权预算拒绝、退款、读档、撤回、陆空重建及阵营合计通过")
