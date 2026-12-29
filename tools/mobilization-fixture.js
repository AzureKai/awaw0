"use strict"
// 旧流程测试用公开动作为本方完成首季动员，不直接改阶段或额度。
const assert = require("node:assert/strict")
const R = require("../rules")
module.exports = function mobilize(g) {
  assert.equal(g.state, "mobilization_pool")
  const nation = g.awaw_mobilization.pending.nation
  const orders = nation === "it" ? ["aaf:2", "nas:2"] : ["aaf:5", "nas:1"]
  for (const suffix of orders) {
    const arg = R.view(g, g.active).actions.mobilize_set.find(a => a.endsWith(":" + suffix))
    assert.ok(arg)
    g = R.action(g, g.active, "mobilize_set", arg)
  }
  g = R.action(g, g.active, "mobilize_confirm", R.view(g, g.active).actions.mobilize_confirm[0])
  assert.equal(g.state, "move")
  return g
}
