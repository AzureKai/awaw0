"use strict"

/* P2-N20 收尾：无头走查——用公开动作把港内攻击的三种分配各走一遍，
 * 再走一次双席位 + 刷新恢复。随机骰子只断言结构性事实（记账、波次、动作可用性），
 * 不依赖具体点数。浏览器人工走查的等价流程。 */

const assert = require("node:assert/strict")
const R = require("../rules")
const T = R._t
const lpArg = (g, verb, hex, n, player) => {
  const v = R.view(g, player || "Solo")
  const list = (v.actions || {})[verb] || []
  const found = list.find(a => {
    const p = String(a).split(":")
    const h = verb === "land_port_split" ? p[0] : verb === "land_port_next_wave" ? p[2] : p[2]
    return Number(h) === Number(hex) && (n == null || String(p[p.length - 1]) === String(n))
  })
  assert.ok(found, "待办动作 " + verb + " " + hex + (n != null ? ":" + n : ""))
  return found
}
const NL = String.fromCharCode(10)

/* 找一个有港内舰队、且在 473 的陆基航空射程内的港口格。 */
function port_scene(opts) {
  const o = opts || {}
  const g = R.setup(11, "AWAW Europe (Foundation)", { solo: o.solo !== false })
  g.state = "combat"
  g.phasing = "AX"
  g.active = o.solo === false ? "AX" : "Solo"
  g.segment = "air"
  g.units.fill(16)
  const uk = g.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
  uk.opening_tf.ships = [{ code: "cv", cf: 3, file: "uk_cv.png", name: "Ark Royal", factor: "fastCarrier" },
    { code: "dd", cf: 2, file: "u.png", name: "HMS Dd", factor: "destroyer" }]
  uk.opening_tf.factors = {}
  const air = [
    { id: "P1", code: "aaf", nation: "de", hex: 473, cf: 3, dead: false, inverted: 0 },
    { id: "P2", code: "nas", nation: "de", hex: 473, cf: 1, dead: false, inverted: 0 },
    { id: "P3", code: "nas", nation: "de", hex: 473, cf: 1, dead: false, inverted: 0 },
    { id: "P4", code: "nas", nation: "de", hex: 473, cf: 1, dead: false, inverted: 0 },
    { id: "P5", code: "nas", nation: "de", hex: 473, cf: 1, dead: false, inverted: 0 },
    { id: "PDEF", code: "nas", nation: "uk", hex: 0, cf: 2, dead: false, inverted: 0 },
  ]
  g.air = air
  let port = null
  for (let x = 400; x <= 560 && !port; x++) {
    uk.hex = x
    g.air[5].hex = x
    if (T.land_port_targets("AX").some(t => Number(t.hex) === Number(x))) port = x
  }
  assert.ok(port, "找到一个港内攻击目标")
  return { g, port, uk }
}

function declare(g, port, alloc, player) {
  const v = R.view(g, player || "Solo")
  const offered = (v.actions.land_port_split || []).map(String)
  assert.ok(offered.includes(port + ":" + alloc), "动作列表提供分配 " + alloc)
  R.action(g, player || "Solo", "land_port_split", port + ":" + alloc)
  assert.ok(g.land_port_attack, "分配已记账")
  return g.land_port_attack
}

/* 1) Solo：全反空袭分配——只结算航空，之后不能对舰。 */
{
  const { g, port } = port_scene({ solo: true })
  const A = declare(g, port, "counterair")
  assert.equal(A.mode, "counterair", "分配 = 全反空袭")
  const n0 = g.log.length
  R.action(g, "Solo", "land_port_counterair", lpArg(g, "land_port_counterair", port, 1))
  let guard = 0
  while (g.counterair && guard++ < 10) R.action(g, "Solo", "counterair_continue")
  assert.equal(g.counterair, null, "港内反空袭单轮后结束")
  assert.equal(A.counterairDone, true, "记账反空袭完成")
  const txt = g.log.slice(n0).join(NL)
  assert.match(txt, /23\.411B：港内攻击的反空袭按单轮结算/, "走单轮空战")
  const n1 = g.log.length
  assert.equal(T.land_port_strike("AX", port, 2), null, "全反空袭不再对舰")
  assert.match(g.log.slice(n1).join(NL), /23\.411[AC]：/, "写明 23.411A/C")
}

/* 2) Solo：全对舰分配——先结算合格防守航空的单边骰，再打舰队。 */
{
  const { g, port } = port_scene({ solo: true })
  const A = declare(g, port, "naval")
  assert.equal(A.mode, "naval", "分配 = 全对舰")
  const n0 = g.log.length
  const out = T.land_port_strike("AX", port, 2)
  const txt = g.log.slice(n0).join(NL)
  assert.match(txt, /23\.412B：港内防守航空 \d+ 中队单边掷骰/, "全对舰先掷防守航空单边骰（23.411C）")
  assert.ok(out ? out.squadrons >= 0 : true, "对舰段已结算")
  if (out) {
    assert.equal(A.navalDone, true, "记账对舰完成")
    assert.equal(A.waves.length, 1, "记录一波对舰")
    assert.equal(A.waves[0].role, "naval", "波次 role = naval")
  }
}

/* 3) Solo：部分反空袭（mixed:2）——先反空袭再对舰，波次分开记。 */
{
  const { g, port } = port_scene({ solo: true })
  const A = declare(g, port, "mixed:2")
  assert.equal(A.mode, "mixed", "分配 = 部分反空袭")
  assert.equal(A.n, 2, "保留 2 个中队")
  R.action(g, "Solo", "land_port_counterair", lpArg(g, "land_port_counterair", port, 1))
  let guard = 0
  while (g.counterair && guard++ < 10) R.action(g, "Solo", "counterair_continue")
  assert.equal(A.counterairDone, true, "反空袭完成")
  assert.equal(A.waves.length, 1, "第一波是反空袭")
  assert.equal(A.waves[0].role, "counterair", "波次 role = counterair")
  assert.ok(Array.isArray(A.waves[0].counterairUnits) && A.waves[0].counterairUnits.length, "记录参战名单")
  const n0 = g.log.length
  const out = T.land_port_strike("AX", port, 2)
  assert.ok(out, "对舰部分仍可出击")
  assert.equal(A.waves.length, 2, "第二波是对舰")
  assert.equal(A.waves[1].role, "naval", "第二波 role = naval")
  assert.equal(A.navalDone, true, "记账对舰完成")
  if (A.waves[0].overflow > 0) {
    assert.match(g.log.slice(n0).join(NL), /本波待分配/, "同波溢出写日志")
  }
}

/* 4) 双席位：港内攻击由 AX 发起，视图只把动作给当前行动方；刷新后状态与波次保持。 */
{
  const { g, port } = port_scene({ solo: false })
  const A = declare(g, port, "mixed:2", "AX")
  R.action(g, "AX", "land_port_counterair", lpArg(g, "land_port_counterair", port, 1, "AX"))
  let guard = 0
  while (g.counterair && guard++ < 10) R.action(g, "AX", "counterair_continue")
  assert.equal(A.counterairDone, true, "双席位下反空袭完成")
  const vAX = R.view(g, "AX")
  assert.ok((vAX.actions.land_port_strike || []).length, "AX 看到对舰动作")
  const vAW = R.view(g, "AW") || { actions: {} }
  assert.ok(!((vAW.actions || {}).land_port_strike || []).length, "AW 不该拿到 AX 的港内动作")
  const before = JSON.stringify(g.land_port_attack)
  const fresh = JSON.parse(JSON.stringify(g))
  fresh.active = "AX"
  const vf = R.view(fresh, "AX")
  const wavesAtRefresh = vf.land_port_attack.waves.length
  assert.equal(JSON.stringify(vf.land_port_attack), before, "刷新后港内攻击状态一致")
  const out = T.land_port_strike("AX", port, 2)
  assert.ok(out, "刷新后仍能发起对舰")
  assert.equal(wavesAtRefresh, 1, "刷新时只有反空袭波次")
}

/* P2-N23 步骤 2：双席位下只有当前待办方能推进波次 */
{
  const { g, port } = port_scene({ solo: false })
  declare(g, port, "naval", "AX")
  const A = g.land_port_attack
  R.action(g, "AX", "land_port_strike", lpArg(g, "land_port_strike", port, 2, "AX"))
  assert.equal(A.waves.length, 1, "AX 完成第一波")
  assert.ok((R.view(g, "AX").actions.land_port_next_wave || []).length, "AX 看到下一波待办")
  assert.ok(!((R.view(g, "AW").actions || {}).land_port_next_wave || []).length, "AW 看不到下一波待办")
  const n0 = g.log.length
  const awNext = A.id + ":2:" + port
  R.action(g, "AW", "land_port_next_wave", awNext)
  assert.equal(A.waveNo, 1, "AW 无法推进波次")
  assert.equal(g.log.slice(n0).join(NL), "", "AW 的动作被静默丢弃")
  R.action(g, "AX", "land_port_next_wave", lpArg(g, "land_port_next_wave", port, null, "AX"))
  assert.equal(A.waveNo, 2, "AX 推进到第 2 波")
  assert.ok((R.view(g, "AX").actions.land_port_strike || []).length, "AX 拿到第 2 波对舰待办")
}

console.log("test-awaw-port-walkthrough: ok")
