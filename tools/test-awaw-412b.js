"use strict"

/* P2-N18 第一段：23.412B —— 反空袭超杀削减打港内舰队的机数。 */

const assert = require("node:assert/strict")
const R = require("../rules")
const T = R._t

function scene() {
  const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
  g.state = "naval_combat"
  g.phasing = "AX"
  g.active = "Solo"
  g.units.fill(16)
  const de = g.naval.find(n => n.nation === "de" && n.code === "tf" && n.hex > 0)
  const uk = g.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
  de.hex = 473
  uk.hex = 473
  de.opening_tf.ships = [{ code: "cv", cf: 4, file: "de_cv.png", name: "Graf Zeppelin", factor: "fastCarrier" }]
  de.opening_tf.factors = {}
  uk.opening_tf.ships = [{ code: "cv", cf: 3, file: "uk_cv.png", name: "Ark Royal", factor: "fastCarrier" }]
  g.naval_combat = {
    hex: 473, round: 1, stage: "air", sides: { AX: [de.id], AW: [uk.id] },
    groups: { AX: T.naval_combat_groups([de]), AW: T.naval_combat_groups([uk]) },
    found: { AX: [], AW: [1] }, results: { AX: { 1: 3 }, AW: {} }, search: null,
    air_used: { AX: 0, AW: 0 }, air_strikes: { AX: {}, AW: {} },
    pairs: [], last: [], air_side: "AX", air_passed: [], surprise_done: false,
  }
  return { g, de, uk }
}

/* ---------- 超杀量计算 ---------- */
{
  assert.equal(T.counterair_excess_of(5, 2), 3, "结果 5 压 2 个参战机 → 超杀 3")
  assert.equal(T.counterair_excess_of(2, 2), 0, "打平不超杀")
  assert.equal(T.counterair_excess_of(1, 3), 0, "结果小于参战数不超杀")
  assert.equal(T.counterair_excess_of(0, 0), 0, "零对零")
}

/* ---------- 扣减消费：机数上限降低，超杀一次性用掉 ---------- */
{
  const { g } = scene()
  g.counterair_excess = { side: "AX", hex: 473, n: 2 }
  const n0 = g.log.length
  const out = T.naval_air_strike("AX", 1, "named", 5)
  const lines = g.log.slice(n0).join("\n")
  assert.match(lines, /23\.412B：反空袭超杀 2，本轮打港内舰队可用机数降为 2/, "日志写明扣减后的上限")
  assert.equal(g.counterair_excess, null, "超杀只用一次")
  if (out) {
    const m = lines.match(/23\.415 空战第 1 轮：攻击 (\d+) 机/)
    if (m) assert.ok(Number(m[1]) <= 2, "实际出击不超过扣减后的上限")
  }
}

/* ---------- 超杀吃光：本轮不能再打 ---------- */
{
  const { g } = scene()
  g.counterair_excess = { side: "AX", hex: 473, n: 99 }
  const n0 = g.log.length
  assert.equal(T.naval_air_strike("AX", 1, "named", 5), null, "没有剩余机数时返回 null")
  assert.match(g.log.slice(n0).join("\n"), /23\.412B：反空袭超杀 99 用尽了本轮可打港内舰队的机数/, "日志写明用尽")
}

/* ---------- 不是自己/不是同格：不该扣 ---------- */
{
  const { g } = scene()
  g.counterair_excess = { side: "AW", hex: 473, n: 2 }
  const n0 = g.log.length
  T.naval_air_strike("AX", 1, "named", 3)
  assert.doesNotMatch(g.log.slice(n0).join("\n"), /23\.412B/, "别家的超杀不影响本方")
  assert.notEqual(g.counterair_excess, null, "没消费就别清空")
}
{
  const { g } = scene()
  g.counterair_excess = { side: "AX", hex: 900, n: 2 }
  const n0 = g.log.length
  T.naval_air_strike("AX", 1, "named", 3)
  assert.doesNotMatch(g.log.slice(n0).join("\n"), /23\.412B/, "别格的超杀不影响本格")
}

/* 连续两次结算只消耗当波的投入。 */
{
  const { g, uk } = scene()
  g.state = "combat"
  delete g.naval_combat
  g.seed = 7
  g.air = [1, 2].map((cf, i) => ({ id: "D" + i, nation: "de", hex: 473, code: "nas", cf }))
  T.land_port_split("AX", uk.hex, "mixed:1")
  T.land_port_counterair("AX", uk.hex, 1)
  T.land_port_strike("AX", uk.hex, 1)
  const w = g.land_port_attack.waves[1]
  assert.equal(w.overflowApplied.abort, 1)
  assert.equal(w.navalDetails[0].ready, 1)
  assert.equal(w.fleetDefense, null)
  assert.deepEqual(w.losses, [])
  assert.equal(g.land_port_attack.pendingResult, null)
}

console.log("test-awaw-412b: ok")
