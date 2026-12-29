"use strict"
/* P2-N25 B 段：22.431/22.432 海战编组后的舰载航空分配与逐基地反空袭。 */

const assert = require("node:assert/strict")
const R = require("../rules")
const T = R._t
const NL = String.fromCharCode(10)

function setup(opts) {
  const o = opts || {}
  const g = R.setup(11, "AWAW Europe (Foundation)", { solo: o.solo !== false })
  g.state = "naval_combat"
  g.phasing = "AX"
  g.active = o.solo === false ? "AX" : "Solo"
  g.units.fill(16)
  const de = g.naval.find(n => n.nation === "de" && n.code === "tf" && n.hex > 0)
  const uk = g.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
  de.hex = 473
  uk.hex = 473
  de.opening_tf.ships = [{ code: "cv", cf: 3, file: "de_cv2_GZepelin.png", name: "Graf", factor: "fastCarrier" }]
  de.opening_tf.factors = {}
  uk.opening_tf.ships = [{ code: "dd", cf: 2, file: "u.png", name: "HMS Dd", factor: "destroyer" }]
  uk.opening_tf.factors = {}
  g.air = []
  /* 在 473 的 NAS 航程内找一个有容量的陆基机场 */
  let base = null
  for (const x of T.all_hexes) {
    if (!T.hex_air_capacity(x)) continue
    if (T.naval_air_hex_distance(x, 473, 3) == null) continue
    base = x
    break
  }
  assert.ok(base != null, "找到 NAS 航程内的陆基机场")
  g.air.push({ id: "T1", code: "aaf", nation: "uk", hex: base, cf: 3, dead: false, inverted: 0 })
  T.naval_combat_begin(473, { AX: [de.id], AW: [uk.id] }, "AW")
  return { g, base, de, uk }
}
function view(g, seat) { return R.view(g, seat || "Solo") }
function offered(g, verb, arg, seat) {
  const options = view(g, seat).actions?.[verb] || []
  if (arg == null) return options[0]
  const suffix = verb.endsWith("_target") && !String(arg).includes(":") ? arg + ":1" : arg
  return options.find(x => x.endsWith(":" + suffix))
}
function act(g, verb, arg, seat) {
  const ticket = offered(g, verb, arg, seat)
  assert.ok(ticket, verb + " " + (arg || ""))
  return R.action(g, seat || "Solo", verb, ticket)
}

/* ---------- B1：编组后先分配，双方确认前不能搜索 ---------- */
{
  const { g } = setup()
  assert.equal(g.naval_combat.stage, "carrier_air", "编组后先进入舰载航空分配（22.431）")
  const v0 = view(g)
  assert.equal(v0.actions.combat_search, undefined, "分配未确认时不能搜索")
  assert.ok((v0.actions.naval_carrier_assign || []).some(x => x.endsWith(":cap:1")), "可分配 CAP")
  assert.ok((v0.actions.naval_carrier_assign || []).some(x => x.endsWith(":counterair:1")), "可分配反空袭")
  assert.equal(v0.actions.naval_carrier_confirm.length, 1, "可确认")
  assert.equal(v0.naval_combat.carrierAir.AX.cap, 0, "初始 CAP 为 0")
  assert.ok(g.log.some(l => /22\.431/.test(l)), "日志写明舰载航空分配")
}

/* ---------- B2：选目标、逐基地单轮、CAP 不得挪用 ---------- */
{
  let { g, base } = setup()
  let v = view(g)
  g = act(g, "naval_carrier_assign", "cap:1")
  assert.equal(g.naval_combat.carrier_air.AX.cap, 1, "CAP 分配 1")
  v = view(g)
  assert.ok((v.actions.naval_carrier_assign || []).some(x => x.endsWith(":counterair:2")), "扣掉 CAP 后反空袭可用 2")
  assert.equal((v.actions.naval_carrier_assign || []).some(x => x.endsWith(":counterair:3")), false, "超量动作被拒")
  g = act(g, "naval_carrier_assign", "counterair:1")
  assert.equal(g.naval_combat.carrier_air.AX.counterair, 1, "反空袭分配 1")
  g = R.action(g, "Solo", "naval_carrier_assign", offered(g, "naval_carrier_assign", "counterair:1").replace(/1$/, "3"))
  assert.equal(g.naval_combat.carrier_air.AX.counterair, 1, "超量分配不改变状态")
  g = act(g, "naval_carrier_confirm")
  assert.equal(g.naval_combat.stage, "carrier_counterair", "确认后进入反空袭（22.432）")
  v = view(g)
  assert.ok((v.actions.naval_carrier_counterair_target || []).length > 0, "列出航程内基地")
  assert.equal(v.actions.combat_search, undefined, "反空袭未完成时不能搜索")
  assert.ok(v.naval_combat.carrierTargets.includes(base), "基地在航程内")
  const n0 = g.log.length
  g = act(g, "naval_carrier_counterair_target", String(base))
  const txt = g.log.slice(n0).join(NL)
  assert.match(txt, /22\.432：舰载反空袭/, "写明逐基地单轮")
  assert.equal(g.naval_combat.carrier_air.AX.used, 1, "记录实际投入")
  const def = g.air.find(a => a.id === "T1")
  assert.ok(!def || def.cf < 3 || def.dead, "防守方承受击落")
  assert.equal(g.naval_combat.stage, "search", "本基地结算后进入搜索")
  assert.ok(view(g).actions.combat_search, "搜索可用")
}

/* ---------- B1：射程外基地不列出；无航母时直接搜索 ---------- */
{
  let { g } = setup()
  const far = T.all_hexes.find(x => T.hex_air_capacity(x) && T.naval_air_hex_distance(x, 473, 3) == null)
  assert.ok(far, "找到射程外机场")
  g.air.push({ id: "FAR", code: "aaf", nation: "uk", hex: far, cf: 3, dead: false, inverted: 0 })
  g = act(g, "naval_carrier_assign", "counterair:1")
  g = act(g, "naval_carrier_confirm")
  const targets = view(g).actions.naval_carrier_counterair_target || []
  assert.equal(targets.some(t => t.endsWith(":" + far + ":1")), false, "射程外目标被拒")
}
{
  const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
  g.state = "naval_combat"; g.phasing = "AX"; g.active = "Solo"; g.units.fill(16)
  const de = g.naval.find(n => n.nation === "de" && n.code === "tf" && n.hex > 0)
  const uk = g.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
  de.hex = 473; uk.hex = 473
  de.opening_tf.ships = [{ code: "dd", cf: 2, file: "d.png", name: "Dd", factor: "destroyer" }]
  de.opening_tf.factors = {}
  uk.opening_tf.ships = [{ code: "dd", cf: 2, file: "u.png", name: "Ud", factor: "destroyer" }]
  uk.opening_tf.factors = {}
  g.air = []
  T.naval_combat_begin(473, { AX: [de.id], AW: [uk.id] })
  assert.equal(g.naval_combat.stage, "search", "无航母直接进入搜索")
  assert.ok(view(g).actions.combat_search, "搜索动作可用")
}

/* ---------- B1：双席位各自分配/确认，未轮到的一方不能动 ---------- */
{
  let { g, base } = setup({ solo: false })
  assert.equal(g.active, "AX", "AX 先分配")
  let v = view(g, "AX")
  assert.ok((v.actions.naval_carrier_assign || []).length, "AX 可分配")
  assert.equal((view(g, "AW").actions || {}).naval_carrier_assign, undefined, "AW 未轮到不能分配")
  g = act(g, "naval_carrier_assign", "counterair:1", "AX")
  g = act(g, "naval_carrier_confirm", undefined, "AX")
  assert.equal(g.active, "AW", "AX 确认后轮到 AW")
  assert.equal(g.naval_combat.stage, "carrier_air", "AW 未确认前仍停在分配")
  assert.ok(view(g, "AW").actions.naval_carrier_confirm.length === 1, "AW 可确认")
  assert.equal((view(g, "AW").actions || {}).combat_search, undefined, "确认前不能搜索")
  g = act(g, "naval_carrier_confirm", undefined, "AW")
  assert.equal(g.naval_combat.stage, "carrier_counterair", "双方确认后进入反空袭")
  assert.equal(g.active, "AX", "反空袭交回 AX")
  assert.ok(offered(g, "naval_carrier_counterair_target", base, "AX"), "AX 可选目标")
}

/* ---------- C1：反空袭战果进入同轮搜索/空袭；CAP 与驱散不反复使用 ---------- */
{
  let { g, base } = setup()
  g = act(g, "naval_carrier_assign", "cap:1")
  g = act(g, "naval_carrier_assign", "counterair:1")
  g = act(g, "naval_carrier_confirm")
  g = act(g, "naval_carrier_counterair_target", String(base))
  assert.equal(g.naval_combat.stage, "search", "反空袭结束进入搜索")
  g = act(g, "combat_search")
  const av = view(g).naval_combat.air.available.AX
  const aborted = g.naval_combat.carrier_air.AX.aborted || 0
  assert.equal(av.carrier, 3 - 1 - g.naval_combat.carrier_counterair_last.res.attElim - aborted, "扣除 CAP、实际击落和驱散")
  assert.equal(av.total >= 0, true, "同轮空袭可用量由剩余舰载机计算")
  const def = g.air.find(a => a.id === "T1")
  assert.ok(!def || def.dead || def.inverted || def.cf < 3 || (def.inverted_sq || 0) > 0,
    "被击落/驱散的陆基机不再具备同轮搜索资格")
  const land = T.naval_land_nas("AW", def ? def.hex : base, { includeAAF: true }).map(a => a.id)
  assert.equal(land.includes("T1"), false, "同轮可用陆基列表已剔除该机")
}

/* J28：用公开待办驱动多基地、双席交接、真实轮末和存档恢复。 */
function battle(seed, solo = true, both = false) {
  const { g, de, uk } = setup({ solo })
  g.seed = seed
  de.hex = uk.hex = 471
  if (both) uk.opening_tf.ships = [{ code: "cv", cf: 3, name: "Ark" }]
  g.air = [
    { id: "U0", code: "nas", nation: "uk", hex: 519, cf: seed === 19 ? 1 : 3 },
    { id: "U1", code: "nas", nation: "uk", hex: 520, cf: 1 },
    { id: "D1", code: "nas", nation: "de", hex: 520, cf: 1 },
  ]
  T.naval_combat_begin(471, { AX: [de.id], AW: [uk.id] }, "AW")
  return g
}
function play(g, verb, arg) {
  return act(g, verb, arg, g.active)
}
function restore(g) {
  const copy = JSON.parse(JSON.stringify(g))
  assert.deepEqual(view(copy, copy.active).actions, view(g, g.active).actions)
  return copy
}
function finishRound(g) {
  play(g, "combat_search")
  if (!g.solo) play(g, "combat_search")
  play(g, "air_pass")
  play(g, "air_pass")
  play(g, "combat_round")
  assert.equal(g.naval_combat.stage, "after")
}
const assign = "naval_carrier_assign"
const confirm = "naval_carrier_confirm"
const target = "naval_carrier_counterair_target"

for (const solo of [true, false]) {
  for (const skip of [true, false]) {
    let g = battle(11, solo, true)
    const old = offered(g, confirm, null, g.active)
    assert.equal(offered(g, assign, "cap:2", g.active), undefined, "§23.33 三中队最多一个 CAP")
    play(g, assign, "cap:1")
    play(g, assign, "cap:0")
    play(g, assign, "counterair:2")
    R.action(g, g.active, confirm, old)
    assert.equal(g.naval_combat.carrier_air.AX.confirmed, false)
    play(g, confirm)
    g = restore(g)
    assert.equal(view(g, g.active).naval_combat.carrierSide, "AW")
    if (!solo) {
      assert.equal(view(g, "AW").naval_combat.carrierAir.AX, undefined)
      assert.ok(!g.log.some(l => /反空袭 2/.test(l)))
      assert.equal(view(g, "AX").actions, undefined)
    }
    play(g, assign, "counterair:1")
    play(g, confirm)
    assert.equal(g.naval_combat.carrier_side, "AX")
    assert.equal(view(g, g.active).actions.combat_finish, undefined)
    const ticket = offered(g, target, "519:1", g.active)
    play(g, target, "519:1")
    g = restore(g)
    const before = JSON.stringify([g.seed, g.air_losses, g.naval_combat.carrier_results])
    R.action(g, g.active, target, ticket)
    assert.equal(JSON.stringify([g.seed, g.air_losses, g.naval_combat.carrier_results]), before)
    assert.deepEqual(view(g, g.active).naval_combat.carrierTargets, [520])
    if (skip) play(g, "naval_carrier_skip")
    else play(g, target, "520:1")
    assert.equal(g.naval_combat.carrier_side, "AW")
    assert.equal(g.naval_combat.carrier_air.AW.counterair, 1)
    play(g, target, "520:1")
    assert.equal(g.naval_combat.stage, "search")
    assert.equal(g.naval_combat.carrier_air.AX.used, skip ? 1 : 2)
    assert.equal(g.naval_combat.carrier_air.AW.used, 1)
    finishRound(g)
    play(g, "combat_finish")
    assert.equal(g.active, solo ? "Solo" : "AX")
  }
}

{
  const g = battle(1)
  const de = g.naval.find(t => t.id === g.naval_combat.sides.AX[0])
  const it = g.naval.find(t => t.nation === "it" && t.code === "tf" && t.hex > 0)
  it.opening_tf.ships = [{ code: "cv", cf: 2, name: "Aquila" }]
  T.naval_combat_begin(471, { AX: [de.id, it.id], AW: g.naval_combat.sides.AW })
  const rows = g.naval_combat.carrier_air.AX.rows
  assert.notEqual(rows[0].group, rows[1].group)
  T.air_force_snapshot("carrier")
  play(g, assign, "0:cap:1")
  play(g, assign, "1:counterair:1")
  play(g, confirm)
  play(g, target, "519:1")
  const r = g.naval_combat.carrier_counterair_last
  assert.deepEqual(r.raw.att, { elim: 2, abort: 4 })
  assert.equal(r.res.attElim, 1)
  assert.equal(r.res.attAbort, 0)
  assert.equal(rows[0].cap, 1)
  assert.equal(rows[0].cf, 3)
  const loss = g.air_losses.find(e => e.reason === "carrier-counterair-att")
  assert.deepEqual([loss.nation, loss.unit, loss.nas], ["it", "Aquila", rows[1].id])
  assert.ok(T.naval_carrier_nas_audit([de, it]).consistent)
  assert.ok(T.air_force_reconcile("carrier").balanced)
}

for (const search of [0, 1]) {
  let g = battle(19)
  play(g, assign, "cap:1")
  play(g, assign, "counterair:1")
  play(g, confirm)
  play(g, target, 519)
  assert.deepEqual(g.naval_combat.carrier_counterair_last.raw.att, { elim: 0, abort: 0 })
  assert.equal(T.carrier_search_free_cf("AX", g.naval_combat), 2)
  if (search) play(g, "naval_carrier_order", "0:search:1")
  g = restore(g)
  play(g, "combat_search")
  const air = view(g).naval_combat.air
  assert.equal(air.available.AX.carrier, 2 - search)
  assert.equal(air.cap.AX, 1)
  assert.equal(air.cap.AW, 0)
  assert.equal(air.available.AX.searchCarrier, search)
  assert.equal(view(g).actions.air_search, undefined)
}

for (const ending of ["withdraw_ax", "withdraw_aw", "combat_finish"]) {
  let g = battle(3)
  play(g, assign, "counterair:1")
  play(g, confirm)
  play(g, target, 519)
  assert.equal(g.naval_combat.land_aborts.U0, 1)
  assert.equal(view(g).naval_combat.searchOrders.find(o => o.id === "U0").max, 2)
  assert.ok(!g.air[0].inverted_sq)
  finishRound(g)
  const stale = offered(g, ending)
  play(g, "combat_continue")
  g = restore(g)
  assert.deepEqual(g.naval_combat.land_aborts, {})
  assert.equal(g.naval_combat.carrier_air.AX.used, 0)
  play(g, confirm)
  assert.equal(view(g).naval_combat.searchOrders.find(o => o.id === "U0").max, 3)
  finishRound(g)
  R.action(g, "Solo", ending, stale)
  assert.equal(g.naval_combat.round, 2)
  play(g, ending)
  assert.equal(g.naval_combat, undefined)
  assert.equal(g.air[0].inverted_sq, 1, "海战结束才应用最后一次反空袭结果")
}

/* 末次结果覆盖首轮，先前驱散不叠加。 */
{
  const g = battle(3)
  play(g, assign, "counterair:1")
  play(g, confirm)
  play(g, target, 519)
  finishRound(g)
  play(g, "combat_continue")
  g.seed = 1
  play(g, assign, "counterair:1")
  play(g, confirm)
  play(g, target, 519)
  assert.equal(g.naval_combat.final_aborts.U0, 0)
  play(g, "combat_finish")
  assert.ok(!g.air[0].inverted && !g.air[0].inverted_sq)
}

/* 旧档续接时按编组还原，无目标自动进入搜索。 */
{
  const g = battle(19)
  g.air = []
  play(g, assign, "counterair:1")
  for (const side of ["AX", "AW"]) delete g.naval_combat.carrier_air[side].rows
  const loaded = JSON.parse(JSON.stringify(g))
  assert.equal(view(loaded).naval_combat.carrierAir.AX.rows[0].counterair, 1)
  play(loaded, confirm)
  assert.equal(loaded.naval_combat.stage, "search")
  assert.equal(T.carrier_search_free_cf("AX", loaded.naval_combat), 3)
}

console.log("test-awaw-naval-carrier-counterair: ok")
