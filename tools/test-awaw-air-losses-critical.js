"use strict"

/* P2-N13 CAP 损失归属与惊喜暴击：
 * 19.6/23.416 把 CAP 击落永久记到载机 `nas_lost`（naval_carrier_nas 随之减少）；
 * 20.524–20.526 暴击骰「修正后 > 舰艇大小」触发，效果按未受损/受损在海上/港内三种状态落地；20.525 每舰每次攻击至多一次。 */

const assert = require("node:assert/strict")
const R = require("../rules")
const T = R._t
R.setup(11, "AWAW Europe (Foundation)", { solo: true })

const mk = ships => ({ opening_tf: { ships } })

/* ---------- CAP 损失落库 ---------- */
{
  const u = mk([{ code: "cv", cf: 3, name: "Ark Royal" }, { code: "cvl", cf: 2, name: "Furious" }])
  assert.equal(T.naval_carrier_nas([u]), 5, "初始 5 个舰载中队")
  const r = T.naval_cap_losses_apply([u], 4)
  assert.deepEqual(r.applied, [{ ship: "Ark Royal", n: 3 }, { ship: "Furious", n: 1 }],
    "损失按载体顺序逐艘扣")
  assert.equal(r.remaining, 0, "全部损失已落库")
  assert.equal(T.naval_carrier_nas([u]), 1, "后续空袭只剩 1 个中队")
}
{
  const u = mk([{ code: "cv", cf: 3, name: "A" }])
  const r = T.naval_cap_losses_apply([u], 5)
  assert.equal(r.applied[0].n, 3, "不能超过该航母的可用中队数")
  assert.equal(r.remaining, 2, "多出的损失没有载体")
  assert.equal(T.naval_carrier_nas([u]), 0, "该航母已无中队")
}
{
  const u = mk([{ code: "cv", cf: 3, damaged: true, name: "Bad" }, { code: "cv", cf: 2, name: "Good" }])
  const r = T.naval_cap_losses_apply([u], 1)
  assert.deepEqual(r.applied, [{ ship: "Good", n: 1 }], "受损航母不承担 CAP 损失（22.463B）")
}
/* 驱散不落库：naval_cap_losses_apply 只吃击落数 */
{
  const u = mk([{ code: "cv", cf: 3, name: "A" }])
  T.naval_cap_losses_apply([u], 0)
  assert.equal(T.naval_carrier_nas([u]), 3, "只驱散时后续可用数不变")
}

/* ---------- 暴击骰（20.524） ---------- */
assert.equal(T.naval_critical_roll({ cf: 1 }, 0).size, 1, "读舰艇大小")
{
  let seen = new Set()
  for (let i = 0; i < 200; i++) seen.add(T.naval_critical_roll({ cf: 3 }, 0).crit)
  assert.deepEqual([...seen].sort(), [false, true], "3 战力舰：既可能暴击也可能不暴击")
  for (let i = 0; i < 50; i++)
    assert.equal(T.naval_critical_roll({ cf: 10 }, 0).crit, false, "10 战力舰一骰不可能超过")
}
/* ---------- 暴击效果（20.526） ---------- */
{
  const ship = { code: "bb", cf: 1, name: "Small", damaged: 0, sunk: 0 }
  const out = T.naval_critical_apply({ ship }, [], false)
  assert.equal(out, true, "暴击成立")
  assert.equal(ship.damaged, 1, "20.526A：未受损舰改为受损")
  assert.equal(ship.sunk, 0, "不直接击沉")
}
{
  const ship = { code: "bb", cf: 1, name: "Damaged", damaged: 1, sunk: 0 }
  T.naval_critical_apply({ ship }, [], false)
  assert.equal(ship.sunk, 1, "20.526B：受损舰在海上被击沉")
}
{
  const ship = { code: "bb", cf: 1, name: "InPort", damaged: 1, sunk: 0 }
  T.naval_critical_apply({ ship }, [], true)
  assert.equal(ship.sunk, 1, "20.526C：受损舰在港内沉没")
}
{
  const ship = { code: "bb", cf: 10, name: "Big" }
  const text = []
  assert.equal(T.naval_critical_apply({ ship }, text, false), false, "大舰不易暴击（可能不成立）")
  if (text.length) assert.match(text[0], /20\.524 暴击骰/, "日志写明暴击骰")
}

/* ---------- 空袭流程里的顺序与落库 ---------- */
{
  const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
  g.state = "move"; g.phasing = "AX"; g.active = "Solo"; g.segment = "naval"; g.strategic = 1
  g.units.fill(16)
  const de = g.naval.find(n => n.nation === "de" && n.code === "tf" && n.hex > 0)
  const uk = g.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
  de.hex = 473; uk.hex = 473
  de.opening_tf.ships = [{ code: "cv", cf: 3, file: "de_cv.png", name: "Graf Zeppelin", factor: "fastCarrier" }]
  de.opening_tf.factors = {}
  uk.opening_tf.ships = [{ code: "cv", cf: 3, file: "uk_cv.png", name: "Ark Royal", factor: "fastCarrier" },
    { code: "ca", cf: 2 }]
  g.naval_combat = {
    hex: 473, round: 1, stage: "air", sides: { AX: [de.id], AW: [uk.id] },
    groups: { AX: T.naval_combat_groups([de]), AW: T.naval_combat_groups([uk]) },
    found: { AX: [], AW: [1] }, results: { AX: { 1: 1 }, AW: {} }, search: null,
    air_used: { AX: 0, AW: 0 }, air_strikes: { AX: {}, AW: {} },
    pairs: [], last: [], air_side: "AX", air_passed: [], surprise_done: false,
  }
  g.state = "naval_combat"
  const before = T.naval_carrier_nas([uk])
  const logLen = g.log.length
  const out = R.action(g, "Solo", "air_strike", "1:named:3")
  const lines = out.log.slice(logLen).join("\n")
  assert.match(lines, /23\.415 空战/, "有空战")
  const m = lines.match(/防守方损失 击落 (\d+)\/驱散 \d+，突防/)
  const elim = m ? Number(m[1]) : 0
  const after = T.naval_carrier_nas([uk])
  assert.equal(after, before - Math.min(elim, before), "CAP 击落数从航母可用中队里扣除")
  const capShip = uk.opening_tf.ships.find(s => s.code === "cv")
  assert.equal((capShip.nas_lost || 0), Math.min(elim, before), "损失记在载机 nas_lost 上")
  /* 19.6：损失同时进持久账本（算子级记录） */
  if (elim > 0) {
    assert.ok(Array.isArray(out.air_losses) && out.air_losses.length >= 1, "损失进 air_losses 账本")
    const ukRow = out.air_losses.find(e => e.nation === "uk" && e.reason === "cap-air-combat")
    assert.ok(ukRow, "账本记防守方国籍（cap-air-combat 条目）")
    assert.equal(ukRow.code, "nas", "账本记 NAS")
    assert.equal(ukRow.reason, "cap-air-combat", "账本记来源")
    assert.ok(ukRow.n > 0 && ukRow.turn === out.turn, "账本记数量与回合")
  }
}

/* 单个中队遭受超额战果，另一个 NAS 算子的 CAP 仍在。 */
{
  const g = R.setup(1, "AWAW Europe (Foundation)", { solo: true })
  g.state = "naval_combat"
  g.phasing = "AX"
  g.active = "Solo"
  const de = g.naval.find(u => u.nation === "de" && u.code === "tf")
  const uk = g.naval.find(u => u.nation === "uk" && u.code === "tf")
  de.opening_tf.ships = [{ name: "Graf", code: "cv", cf: 3,
    nas_units: [{ id: "Guard", cf: 1 }, { id: "Raid", cf: 2 }] }]
  uk.opening_tf.ships = [{ code: "dd", cf: 2 }]
  g.air = [{ id: "D", nation: "uk", code: "nas", hex: 519, cf: 3 }]
  T.naval_combat_begin(471, { AX: [de.id], AW: [uk.id] })
  g.seed = 1
  for (const [verb, suffix] of [["assign", ":0:cap:1"], ["assign", ":1:counterair:1"],
    ["confirm", ""], ["counterair_target", ":519:1"]]) {
    const key = "naval_carrier_" + verb
    const arg = R.view(g, "Solo").actions[key].find(a => a.endsWith(suffix))
    assert.ok(arg)
    R.action(g, "Solo", key, arg)
  }
  assert.deepEqual(de.opening_tf.ships[0].nas_units, [{ id: "Guard", cf: 1 }, { id: "Raid", cf: 1 }])
  assert.equal(g.air_losses.find(e => e.reason === "carrier-counterair-att").nas, "Raid")
  assert.equal(T.naval_air_available(g.naval_combat, "AX").carrier, 1)
  assert.ok(T.naval_carrier_nas_audit([de]).consistent)
}

console.log("test-awaw-air-losses-critical: ok")
