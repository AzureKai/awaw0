"use strict"
const assert = require("node:assert/strict")
const R = require("../rules")
const D = require("../data")
const port = name => D.all_hexes.find(x => D.hex_city_name[x] === name)
const start = port("Scapa Flow"), relay = port("Plymouth"), end = port("Gibraltar")
for (const solo of [false, true]) {
  let g = R.setup(3, "Europe", { sequence: 2, solo })
  Object.assign(g, { active: solo ? "Solo" : "AW", phasing: "AW", state: "redeployment",
    redeployed: [], air: [], airbases: [], relay_ports: [], post_combat_supply: Array(2020).fill(0) })
  g.units.fill(16)
  g.naval = [{ id: "N1", nation: "uk", code: "dd", cf: 2, hex: start, moved: 1 }]
  g.post_combat_supply[end] = 1
  g.post_combat_supply[relay] = 2
  const v = () => R.view(g, g.active)
  const act = (verb, arg) => { g = R.action(g, g.active, verb, arg) }
  act("end_redeployment")
  assert.equal(g.state, "redeployment")
  act("finish_ground_redeployment")
  act("select_redeploy", "N1")
  assert.equal(v().sel, "N1", "断补起港和此前换港均不妨碍 NR")
  assert.ok(v().actions.redeploy.includes(String(relay)))
  assert.ok(!v().actions.redeploy.includes(String(end)), "单段超过 20 格")
  act("redeploy", String(end))
  assert.equal(g.naval[0].hex, start)
  g.relay_ports = [relay]
  assert.ok(v().actions.redeploy.includes(String(end)), "接续完整补给港后可达有限补给港")
  g.post_combat_supply[end] = 0
  assert.ok(!v().actions.redeploy.includes(String(end)))
  g.post_combat_supply[end] = 1
  g.naval.push({ id: "N2", nation: "uk", cf: 49, hex: end, code: "dd" })
  assert.ok(!v().actions.redeploy.includes(String(end)), "目的港超容")
  g.naval.pop()
  const foe = D.unit_nation.findIndex(n => n === "de")
  g.units[foe] = relay << 8 | 2
  assert.ok(!v().actions.redeploy?.includes(String(end)), "中继港被占后航线中断")
  g.units[foe] = 16
  act("redeploy", String(end))
  assert.equal(g.naval[0].hex, end)
  assert.ok(!v().actions.select_redeploy?.includes("N1"))
  g = JSON.parse(JSON.stringify(g))
  act("undo")
  assert.equal(g.naval[0].hex, start)
  assert.equal(v().sel, "N1")
  act("cancel_redeploy")
  act("end_redeployment")
  assert.equal(v().turn_side, "AS")
}
console.log("海军重部署：独立阶段、补给、20 格中继、敌占、容量、撤回和交接通过")

/* 28.82A/B：NR 本身不翻面；已翻面的舰 NR 后要随一个对手回合才可能解翻面。 */
for (const inverted of [false, true]) {
  let g = R.setup(3, "Europe", { sequence: 2, solo: true })
  Object.assign(g, { active: "Solo", phasing: "AW", state: "redeployment",
    redeployed: [], air: [], airbases: [], relay_ports: [], post_combat_supply: Array(2020).fill(0) })
  g.units.fill(16)
  const ship = { id: "N1", nation: "uk", code: "dd", cf: 2, hex: start, moved: 1 }
  const slot = R._t.naval_side_slot("uk")
  if (inverted) Object.assign(ship, { inverted: 1, inverted_slot: slot, uninvert_after: slot })
  g.naval = [ship]
  g.post_combat_supply[relay] = 2
  const act = (verb, arg) => { g = R.action(g, "Solo", verb, arg) }
  act("finish_ground_redeployment")
  act("select_redeploy", "N1")
  act("redeploy", String(relay))
  assert.equal(g.naval[0].hex, relay, "NR 已到新港")
  if (inverted) {
    assert.equal(g.naval[0].inverted, 1, "翻面舰 NR 后仍翻面（28.82B）")
    assert.equal(g.naval[0].uninvert_after, slot + 2, "要随一个对手回合才可能解")
  } else {
    assert.equal(g.naval[0].inverted, undefined, "未翻面的舰 NR 后不翻面（28.82A）")
    assert.equal(g.naval[0].uninvert_after, undefined)
  }
}
console.log("解翻面边界：正常 NR 不翻面、已翻面舰跨对手回合通过")
