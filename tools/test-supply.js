"use strict"
const assert = require("node:assert/strict")
const R = require("../rules")
const D = require("../data")

const byNation = nation => D.unit_name.map((_, u) => u).filter(u =>
  D.unit_nation[u] === nation && !D.unit_partisan[u] && D.unit_type[u] === "inf")
const german = byNation("de")[0]
const russian = byNation("ru")
const warsaw = D.all_hexes.find(x => D.hex_city_name[x] === "Warsaw")
const moscow = D.all_hexes.find(x => D.hex_city_name[x] === "Moscow")
const berlin = D.all_hexes.find(x => D.hex_city_name[x] === "Berlin")
function place(g, u, x) {
  g.units[u] = (x << 8) | (D.unit_max_steps[u] << 1)
}
function supply(g, u) {
  const id = "U" + String(u + 1).padStart(4, "0")
  return R.view(g, g.active).units.find(piece => piece.id === id)?.land_supply
}
for (const solo of [false, true]) {
  let g = R.setup(3, "Europe", { solo })
  g.units.fill(16)
  g.state = "move"
  g.phasing = "AX"
  g.active = solo ? "Solo" : "AX"
  const target = 575 // L30，柏林旁且不是补给源
  place(g, german, target)
  assert.equal(supply(g, german), "full")
  const neighbors = Array.from({ length: 6 }, (_, dir) => R._t.getNeighbor(target, dir))
  assert.ok(neighbors.includes(berlin))
  neighbors.forEach((x, i) => place(g, russian[i], x))
  assert.equal(supply(g, german), "none", "被敌步兵包围，无陆路")
  g.units[russian[neighbors.indexOf(berlin)]] = 16
  assert.equal(supply(g, german), "full", "柏林方向恢复通行")
  const pocket = structuredClone(g)
  const essen = D.all_hexes.find(x => D.hex_city_name[x] === "Essen")
  place(pocket, german, essen)
  for (let d = 0; d < 6; d++) place(pocket, russian[d], R._t.getNeighbor(essen, d))
  assert.equal(supply(pocket, german), "partial", "被包围的埃森仍是本地有限源")

  g = R.action(g, g.active, "end_movement")
  g = R.action(g, g.active, "end_combat")
  assert.ok(g.log.some(s => s.includes("战斗结束时陆路补给")))
  assert.ok(g.log.some(s => s.includes("移动开始时陆路补给")))
  const polish = byNation("pl")[0]
  place(g, polish, warsaw)
  assert.equal(supply(g, polish), "partial", "华沙可提供有限陆路补给")
  assert.equal(supply(g, german), null, "只显示当前行动方")
  g = R.action(g, g.active, "end_movement")
  g = R.action(g, g.active, "end_combat")
  place(g, russian[0], moscow)
  assert.equal(supply(g, russian[0]), "full", "莫斯科支持苏军")
  assert.equal(supply(JSON.parse(JSON.stringify(g)), russian[0]), "full")
}
console.log("陆路补给：包围、解围、有限源、莫斯科、阶段记录、Solo 与读档通过")
