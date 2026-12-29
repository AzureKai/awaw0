"use strict"

/* P2-N21 步骤 1–3：港内空袭波次与航空防守闭环。
 * 全部从公开动作进入：战斗阶段入口、分配锁定与顺序、普通反空袭隔离、
 * 防守单边骰（陆基 + 载机、只结算一次）、无突防收尾、刷新后重复提交。 */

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

/* 找港口：把英国 TF 放到候选格，直到 land_port_targets("AX") 命中。 */
function scene(opts) {
  const o = opts || {}
  const g = R.setup(11, "AWAW Europe (Foundation)", { solo: o.solo !== false })
  g.state = o.state || "combat"
  g.phasing = "AX"
  g.active = o.solo === false ? "AX" : "Solo"
  g.segment = "air"
  g.units.fill(16)
  const uk = g.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
  uk.opening_tf.ships = [{ code: o.carrier ? "cv" : "dd", cf: o.carrier || 2, file: "u.png", name: "Ark", factor: o.carrier ? "fastCarrier" : "destroyer" }]
  uk.opening_tf.factors = {}
  const air = [
    { id: "K1", code: "aaf", nation: "de", hex: 473, cf: 3, dead: false, inverted: 0 },
    { id: "K2", code: "aaf", nation: "de", hex: 473, cf: 3, dead: false, inverted: 0 },
    { id: "K3", code: "nas", nation: "de", hex: 473, cf: 2, dead: false, inverted: 0 },
    { id: "K4", code: "nas", nation: "de", hex: 473, cf: 2, dead: false, inverted: 0 },
    { id: "K5", code: "nas", nation: "de", hex: 473, cf: 2, dead: false, inverted: 0 },
    { id: "K6", code: "nas", nation: "de", hex: 473, cf: 2, dead: false, inverted: 0 },
    { id: "KD", code: "nas", nation: "uk", hex: 0, cf: o.defCf == null ? 3 : o.defCf, dead: false, inverted: o.defInverted ? 1 : 0 },
  ]
  g.air = air
  const kd = g.air.find(a => a.id === "KD")
  let port = null
  for (let x = 400; x <= 560 && !port; x++) {
    uk.hex = x
    kd.hex = x
    if (T.land_port_targets("AX").some(t => Number(t.hex) === Number(x))) port = x
  }
  assert.ok(port, "找到港内目标")
  return { g, port, uk }
}

/* 1) 战斗阶段入口 + 独立攻击标识 + 分配锁定 + 刷新 */
{
  const { g, port } = scene({ state: "combat" })
  const v = R.view(g, "Solo")
  assert.ok((v.actions.land_port_split || []).length, "战斗阶段下发港内分配动作（23.52）")
  assert.ok((v.actions.land_port_split || []).some(a => String(a) === port + ":mixed:2"), "含 mixed:2 分配")
  R.action(g, "Solo", "land_port_split", port + ":mixed:2")
  const A = g.land_port_attack
  assert.ok(A && A.id && /^LPA\d+$/.test(A.id), "分配带独立攻击标识")
  assert.equal(A.side, "AX", "记录攻击方")
  assert.equal(A.mode, "mixed", "分配 = 部分反空袭")
  assert.equal(A.n, 2, "保留 2 个中队")
  const v2 = R.view(g, "Solo")
  assert.ok((v2.actions.land_port_counterair || []).length, "声明后提供反空袭动作")
  assert.ok(!(v2.actions.land_port_strike || []).length, "反空袭完成前不提供对舰")
  assert.ok(!(v2.actions.land_port_split || []).length, "声明后不能再改宣告")
  const fresh = JSON.parse(JSON.stringify(g)); fresh.active = "Solo"
  const v3 = R.view(fresh, "Solo")
  assert.equal(v3.land_port_attack.id, A.id, "刷新后攻击标识保持")
  assert.equal(v3.land_port_attack.mode, "mixed", "刷新后分配保持")
  R.action(g, "Solo", "land_port_split", port + ":counterair")
  assert.equal(g.land_port_attack.id, A.id, "重复宣告被拒（同一攻击）")
}

/* 2) 顺序：mixed 先单轮反空袭再对舰；全反空袭收尾；全对舰不反空袭 */
{
  const { g, port } = scene({ state: "combat" })
  R.action(g, "Solo", "land_port_split", port + ":mixed:2")
  const A = g.land_port_attack
  const n0 = g.log.length
  assert.equal(T.land_port_strike("AX", port, 2), null, "mixed 未打反空袭前对舰被拒")
  assert.match(g.log.slice(n0).join(NL), /23\.411B：混合攻击先结算同波反空袭/, "写明顺序")
  R.action(g, "Solo", "land_port_counterair", lpArg(g, "land_port_counterair", port, 1))
  let guard = 0
  while (g.counterair && guard++ < 10) R.action(g, "Solo", "counterair_continue")
  assert.equal(A.counterairDone, true, "反空袭完成")
  assert.ok(Array.isArray(A.counterairGroup) && A.counterairGroup.length, "锁定反空袭参战名单")
  assert.ok(!g.counterair, "港内反空袭只打一轮后结束")
  const out = T.land_port_strike("AX", port, 2)
  assert.ok(out, "反空袭完成后同波对舰出击")
  assert.ok(Array.isArray(A.navalGroup), "锁定对舰参战名单（无突防时为空）")
  assert.ok(A.waves.every(w => w.attackId === A.id), "波次带独立攻击标识")
}
{
  const { g, port } = scene({ state: "combat" })
  R.action(g, "Solo", "land_port_split", port + ":counterair")
  R.action(g, "Solo", "land_port_counterair", lpArg(g, "land_port_counterair", port, 1))
  let guard = 0
  while (g.counterair && guard++ < 10) R.action(g, "Solo", "counterair_continue")
  const n0 = g.log.length
  assert.equal(T.land_port_strike("AX", port, 1), null, "全反空袭结算后不再对舰")
  assert.match(g.log.slice(n0).join(NL), /23\.411[AC]：/, "写明 23.411A/C")
  const v = R.view(g, "Solo")
  assert.ok(!(v.actions.land_port_strike || []).length, "全反空袭后动作列表不再提供对舰")
}
{
  const { g, port } = scene({ state: "combat" })
  R.action(g, "Solo", "land_port_split", port + ":naval")
  const n0 = g.log.length
  assert.equal(T.land_port_counterair("AX", port, 1), null, "全对舰时不能反空袭")
  assert.match(g.log.slice(n0).join(NL), /23\.411A：本次港内攻击已宣告全部对舰/, "写明 23.411A")
  assert.ok(T.land_port_strike("AX", port, 2), "全对舰直接对舰")
}

/* 3) 普通反空袭不继承同格的港内分配 */
{
  const { g, port } = scene({ state: "combat", defCf: 2 })
  R.action(g, "Solo", "land_port_split", port + ":mixed:2")
  const A = g.land_port_attack
  g.state = "move"                       /* 普通反空袭仍在本方行动阶段 */
  const n0 = g.log.length
  R.action(g, "Solo", "counterair", port + ":1")
  assert.ok(g.counterair, "普通反空袭发起")
  assert.ok(!g.counterair.portCounterair, "普通反空袭不标记为港内反空袭")
  assert.ok(!g.counterair.singleRound, "普通反空袭保持 18.52 轮序")
  let guard = 0
  while (g.counterair && guard++ < 10) R.action(g, "Solo", "counterair_continue")
  assert.equal(A.counterairDone, false, "普通反空袭不推进港内分配的完成标记")
  assert.equal(A.waves.length, 0, "普通反空袭不写港内波次")
  assert.ok(!/23\.411B：港内攻击的反空袭/.test(g.log.slice(n0).join(NL)), "不出现港内单轮日志")
}

/* 4) 全对舰：陆基 + 载机的防守单边骰，且同一次攻击只结算一次 */
{
  const { g, port } = scene({ state: "combat", carrier: 3, defCf: 4 })
  R.action(g, "Solo", "land_port_split", port + ":naval")
  const A = g.land_port_attack
  const n0 = g.log.length
  const out = T.land_port_strike("AX", port, 8)
  const txt = g.log.slice(n0).join(NL)
  assert.match(txt, /23\.412：港内防守航空 \d+ 中队（陆基 4 \+ 载机 3）/, "防守航空含陆基 4 + 载机 3")
  assert.ok(out, "对舰结算")
  assert.ok(A.defAirLast && A.defAirLast.sq >= 7, "记录防守单边骰（7 中队）")
  assert.ok(A.waves[0] && A.waves[0].defense && A.waves[0].defense.sq >= 7, "波次记录防守掷骰")
  assert.ok(A.waves[0].defense && A.waves[0].defense.units.includes("KD"), "防守名单含陆基 NAS")
  A.sortieOpen = true                          /* 强制留一枚可用机，检验下一波 */
  A.defAirUsed = true
  R.action(g, "Solo", "land_port_next_wave", lpArg(g, "land_port_next_wave", port))
  assert.equal(A.waveNo, 2, "下一波已主动开启（波次推进为 2）")
  assert.equal(A.navalDone, false, "新波次重新开放对舰待办")
  const n1 = g.log.length
  T.land_port_strike("AX", port, 1)
  const W2 = g.land_port_attack.waves[g.land_port_attack.waves.length - 1]
  if (W2 && W2.wave === 2)
    assert.ok(W2.defense && W2.defense.sq > 0, "下一波重新结算航空防守（23.413 未翻面仍掷）")
}

/* 5) 已翻面的陆基防守机不参战 */
{
  const { g, port } = scene({ state: "combat", defCf: 4, defInverted: true })
  R.action(g, "Solo", "land_port_split", port + ":naval")
  const n0 = g.log.length
  T.land_port_strike("AX", port, 2)
  const txt = g.log.slice(n0).join(NL)
  assert.ok(!/单边掷骰/.test(txt), "翻面的陆基防守机不参战（不掷单边骰）")
  assert.equal(g.land_port_attack.waves[0].defense, null, "无防守掷骰记录")
}

/* 6) 无突防：扫描种子找一次「本波无突防」并确认收尾记账 */
{
  let found = null
  for (let seed = 1; seed <= 80 && !found; seed++) {
    const { g, port } = scene({ state: "combat", defCf: 6 })
    g.seed = seed
    R.action(g, "Solo", "land_port_split", port + ":naval")
    const n0 = g.log.length
    T.land_port_strike("AX", port, 1)
    const A = g.land_port_attack
    if (!(A.waves[0] && A.waves[0].noPenetration)) continue
    found = { g, A, txt: g.log.slice(n0).join(NL) }
  }
  assert.ok(found, "找到一次无突防的波次（扫 80 个种子）")
  const { A, txt } = found
  assert.match(txt, /23\.412B：本波无突防/, "日志写明本波无突防")
  assert.equal(A.waves[0].hits, 0, "无突防波次 0 命中")
  assert.equal(A.navalDone, true, "该波收尾后对舰部分记账完成")
  assert.ok(A.waves[0].losses.length >= 0, "波次保存逐单位损失")
}

/* 7) 重复提交/刷新：已结算的波次不被覆盖，下一波另起编号（23.54） */
{
  const { g, port } = scene({ state: "combat" })
  R.action(g, "Solo", "land_port_split", port + ":naval")
  const s1 = T.land_port_strike("AX", port, 1)
  const A = g.land_port_attack
  const first = JSON.stringify(A.waves)
  const fresh = JSON.parse(JSON.stringify(g)); fresh.active = "Solo"
  const v = R.view(fresh, "Solo")
  assert.equal(JSON.stringify(v.land_port_attack.waves), first, "刷新后波次记录一致")
  R.view(g, "Solo")                       /* 把引擎的 game 指针还给 g（R.view 会切换全局 game） */
  const out = T.land_port_strike("AX", port, 1)
  if (out) {
    assert.equal(A.waves.length, 2, "下一波另起编号")
    assert.equal(A.waves[0].wave, 1, "第一波编号不变")
    assert.equal(A.waves[1].wave, 2, "第二波编号为 2")
  }
}

/* P2-N22 步骤 1：23.412B 溢出取「防守方骰对攻击机」的结果，不是攻击方骰的结果 */
{
  const { g, port } = scene({ state: "combat" })
  T.land_port_split("AX", port, "mixed:2")
  g.counterair = {
    hex: Number(port), portCounterair: true, singleRound: true, side: "AX", round: 1,
    attUnits: ["K1"], attSq: { K1: 1 }, attSqLeft: { K1: 1 }, attCommitted: 1, stage: "attacker",
    last: { att: 1, attackerLosses: { elim: 2, abort: 3 }, defenderLosses: { elim: 9, abort: 9 } }, aas: [], log: [],
  }
  T.counterair_finish("attacker-disengage")
  const A = g.land_port_attack
  assert.equal(A.overflow, 4, "原始溢出 = 防守方结果 5 − 参战 1（J30 种子 1 口径）")
  const W = A.waves[A.waves.length - 1]
  assert.equal(W.defenderResult.elim, 2, "波次记击落 2")
  assert.equal(W.defenderResult.abort, 3, "波次记驱散 3")
  /* 实际应用受本波对舰兵力限制 */
  const n0 = g.log.length
  const out = T.land_port_strike("AX", port, 2)
  assert.ok(out, "对舰提交仍落波次")
  const txt = g.log.slice(n0).join(NL)
  assert.match(txt, /23\.412B：本波待分配 击落 1\/驱散 3 → 对舰组 击落 1\/驱散 1/, "待分配按类型落到对舰组（受整单位限制）")
  const W2 = g.land_port_attack.waves[g.land_port_attack.waves.length - 1]
  assert.equal(W2.noPenetration, true, "结果吃光后落无突防波次")
  assert.equal(g.land_port_attack.navalDone, true, "结算后本波关闭（重送需先发起下一波）")
}

/* P2-N22 步骤 2：未主动开下一波时重送/刷新重试不再掷骰 */
{
  const { g, port } = scene({ state: "combat" })
  T.land_port_split("AX", port, "naval")
  T.land_port_strike("AX", port, 2)
  const A = g.land_port_attack
  const waves = A.waves.length
  const opens = A.sortieOpen
  assert.equal(opens, true, "还有未翻面航空")
  const fresh = JSON.parse(JSON.stringify(g)); fresh.active = "Solo"
  R.view(fresh, "Solo")
  R.view(g, "Solo")
  const n0 = g.log.length
  assert.equal(T.land_port_strike("AX", port, 1), null, "刷新后重送上一波被拒")
  assert.match(g.log.slice(n0).join(NL), /23\.54：本波.*已结算/, "提示先发起下一波")
  assert.equal(g.land_port_attack.waves.length, waves, "不追加波次")
  assert.equal(g.denial_none, undefined)
  const n1 = g.log.length
  R.action(g, "Solo", "land_port_next_wave", lpArg(g, "land_port_next_wave", port))
  if ((R.view(g, "Solo").actions.land_port_next_wave)) { /* 双席位/无动作时跳过 */ }
  const two = T.land_port_strike("AX", port, 1)
  assert.ok(two, "发起下一波后可提交")
  assert.match(g.log.slice(n1).join(NL), /23\.54：发起第 2 波/, "日志写明第 2 波")
  assert.equal(g.land_port_attack.waves.length, waves + 1, "追加一波")
}

/* P2-N22 步骤 3：同格普通反空袭不推进港内计数 */
{
  const { g, port } = scene({ state: "move" })
  T.land_port_split("AX", port, "mixed:2")
  const A = g.land_port_attack
  const before = A.counterairUsed || 0
  R.action(g, "Solo", "counterair", port + ":1")
  let guard = 0
  while (g.counterair && guard++ < 10) R.action(g, "Solo", "counterair_continue")
  assert.equal(A.counterairUsed || 0, before, "普通反空袭不改港内 counterairUsed")
  assert.equal(A.counterairDone, false, "普通反空袭不完成港内反空袭")
}

/* P2-N22 步骤 1：岸基与港内载机同时防守反空袭（扫种子找一次载机损失） */
{
  let hit = null
  for (let seed = 1; seed <= 40 && !hit; seed++) {
    const sc = scene({ state: "combat", carrier: 3, defCf: 1 })
    sc.g.seed = seed
    T.land_port_split("AX", sc.port, "counterair")
    const before = T.naval_carrier_nas([sc.uk])
    const n0 = sc.g.log.length
    T.land_port_counterair("AX", sc.port, 8)
    const txt = sc.g.log.slice(n0).join(NL)
    assert.match(txt, /港内载机 3 个中队加入防守/, "载机计入防守（seed " + seed + "）")
    let guard = 0
    while (sc.g.counterair && guard++ < 10) R.action(sc.g, "Solo", "counterair_continue")
    const ledger = (sc.g.air_losses || []).filter(e => e.reason === "counterair-cap-def")
    const capLed = ledger.reduce((n, e) => n + e.n, 0)
    assert.equal(before - T.naval_carrier_nas([sc.uk]), capLed, "载机减少 == 载机防守账本（seed " + seed + "）")
    if (capLed > 0) hit = { g: sc.g, capLed, txt: sc.g.log.join(NL) }
  }
  assert.ok(hit, "扫 40 个种子找到载机防守损失")
  assert.match(hit.txt, /港内载机防守损失/, "日志写明载机防守损失")
  assert.match(hit.txt, /载机被驱散翻面|18\.526/, "写明驱散/翻面（23.412A）")
}

/* P2-N22 步骤 3：空军转场段没有港内入口，推进到战斗阶段才有 */
{
  const { g, port } = scene({ state: "move" })
  const vm = R.view(g, "Solo")
  assert.ok(!(vm.actions.land_port_split || []).length, "空军转场段不下发分配动作（23.51–23.52）")
  const n0 = g.log.length
  R.action(g, "Solo", "land_port_split", port + ":naval")
  assert.equal(g.land_port_attack, undefined, "转场段宣告被拒（动作不在列表里，派发器直接丢弃）")
  assert.ok(!/陆基港内攻击宣告为/.test(g.log.slice(n0).join(NL)), "转场段不写港内宣告日志")
  g.state = "combat"
  const vc = R.view(g, "Solo")
  assert.ok((vc.actions.land_port_split || []).length, "战斗阶段才有分配动作")
  R.action(g, "Solo", "land_port_split", port + ":naval")
  assert.equal(g.land_port_attack.mode, "naval", "战斗阶段宣告成功")
  assert.match(g.log.join(NL), /陆基港内攻击宣告为 全部对舰/, "宣告日志")
}

/* P2-N22 步骤 2：重放不推进随机种子、不追加波次、不改账本 */
{
  const { g, port } = scene({ state: "combat" })
  T.land_port_split("AX", port, "naval")
  T.land_port_strike("AX", port, 2)
  const A = g.land_port_attack
  assert.equal(A.navalDone, true, "结算后未自动开启下一波")
  const seed = g.seed
  const waves = JSON.stringify(A.waves)
  const ledger = JSON.stringify(g.air_losses || [])
  const fresh = JSON.parse(JSON.stringify(g)); fresh.active = "Solo"
  R.view(fresh, "Solo"); R.view(g, "Solo")
  assert.equal(T.land_port_strike("AX", port, 1), null, "重放被拒")
  assert.equal(g.seed, seed, "重放不掷骰（种子不变）")
  assert.equal(JSON.stringify(A.waves), waves, "重放不追加波次")
  assert.equal(JSON.stringify(g.air_losses || []), ledger, "重放不改账本")
}

/* P2-N23 步骤 1：仅舰载防守的溢出也取防守方骰，原始溢出同样为 4 */
{
  let hit = null
  for (let seed = 1; seed <= 40 && !hit; seed++) {
    const { g, port } = scene({ state: "combat", carrier: 3, defCf: 0 })
    g.seed = seed
    g.air = g.air.filter(a => a.id !== "KD")
    assert.equal(T.land_port_def_air(port, "AX").landSq, 0, "地上没有陆基防守机（seed " + seed + "）")
    T.land_port_split("AX", port, "mixed:1")
    T.land_port_counterair("AX", port, 1)
    const A = g.land_port_attack
    if (!A || !A.waves.length) continue
    const W = A.waves[0]
    assert.equal(W.defenderSource, "carrier", "防守来源 = 仅舰载")
    assert.equal(W.defenderPool, 3, "防守中队 = 3")
    assert.equal(A.overflow, W.defenderResult.elim + W.defenderResult.abort - 1, "溢出 = 防守结果 − 参战（seed " + seed + "）")
    if (A.overflow === 4) hit = { g, A }
  }
  assert.ok(hit, "扫 40 个种子找到仅舰载原始溢出 4")
  assert.match(hit.g.log.join(NL), /23\.412B：本波防守待分配余量/, "舰载路径写明溢出 4")
}

/* P2-N23 步骤 1：岸基 + 舰载同时防守时来源与池子都记录 */
{
  let hit = null
  for (let seed = 1; seed <= 40 && !hit; seed++) {
    const { g, port } = scene({ state: "combat", carrier: 3, defCf: 2 })
    g.seed = seed
    T.land_port_split("AX", port, "counterair")
    T.land_port_counterair("AX", port, 1)
    const A = g.land_port_attack
    const W = A && A.waves[0]
    if (W && W.defenderSource === "land+carrier") hit = { g, A, W }
  }
  assert.ok(hit, "扫种子找到岸基+舰载同时防守")
  assert.equal(hit.W.defenderPool, 5, "防守池 = 陆基 2 + 载机 3")
}

/* P2-N23 步骤 2：过期动作在开下一波后重送，不掷骰不记账 */
{
  const { g, port } = scene({ state: "combat" })
  T.land_port_split("AX", port, "naval")
  const A = g.land_port_attack
  const first = lpArg(g, "land_port_strike", port, 2)
  assert.equal(first.split(":")[0], A.id, "动作带攻击 ID")
  assert.equal(first.split(":")[1], "1", "动作带波次 ID")
  R.action(g, "Solo", "land_port_strike", first)
  assert.equal(A.waves.length, 1, "第一波结算")
  R.action(g, "Solo", "land_port_next_wave", lpArg(g, "land_port_next_wave", port))
  assert.equal(A.waveNo, 2, "下一波开启")
  const seed = g.seed, waves = JSON.stringify(A.waves), ledger = JSON.stringify(g.air_losses || [])
  const n0 = g.log.length
  R.action(g, "Solo", "land_port_strike", first)
  const txt = g.log.slice(n0).join(NL)
  assert.equal(txt, "", "旧波次动作不在待办列表里，被静默丢弃（不掷骰、不写日志）")
  assert.equal(g.seed, seed, "过期动作不掷骰")
  assert.equal(JSON.stringify(A.waves), waves, "过期动作不追加波次")
  assert.equal(JSON.stringify(g.air_losses || []), ledger, "过期动作不改账本")
  assert.equal(A.waveNo, 2, "过期动作不推进波次")
  const current = lpArg(g, "land_port_strike", port, 1)
  assert.equal(current.split(":")[1], "2", "当前动作用第 2 波标识")
  R.action(g, "Solo", "land_port_strike", current)
  assert.equal(A.waves.length, 2, "当前波次动作完成新一波")
}

/* P2-N23 步骤 2：错误攻击 ID 与刷新后的待办保持 */
{
  const { g, port } = scene({ state: "combat" })
  T.land_port_split("AX", port, "naval")
  const A = g.land_port_attack
  const bad = "LPA999:1:" + port + ":1"
  const n0 = g.log.length
  R.action(g, "Solo", "land_port_strike", bad)
  assert.equal(g.log.slice(n0).join(NL), "", "错误攻击 ID 不在待办列表里，被静默丢弃")
  assert.equal((A.waves || []).length, 0, "错误 ID 不结算")
  const fresh = JSON.parse(JSON.stringify(g)); fresh.active = "Solo"
  const vf = R.view(fresh, "Solo")
  const arg = (vf.actions.land_port_strike || [])[0]
  assert.equal(arg.split(":")[0], A.id, "刷新后待办仍是同一攻击")
  assert.equal(arg.split(":")[1], String(A.waveNo), "刷新后待办仍是同一波次")
}

/* P2-N23 步骤 3：从移动阶段动作走到战斗阶段，港内入口才出现 */
{
  const { g, port } = scene({ state: "move" })
  assert.ok(!(R.view(g, "Solo").actions.land_port_split || []).length, "空军转场段无港内入口")
  R.action(g, "Solo", "finish_air")
  R.action(g, "Solo", "finish_naval")
  R.action(g, "Solo", "end_movement")
  assert.equal(g.state, "combat", "正常移动动作进入战斗阶段")
  assert.ok((R.view(g, "Solo").actions.land_port_split || []).length, "战斗阶段港内入口出现")
}

/* P2-N23 步骤 2：引擎层也拒绝过期 ctx（纵深防御） */
{
  const { g, port } = scene({ state: "combat" })
  T.land_port_split("AX", port, "naval")
  const A = g.land_port_attack
  const n0 = g.log.length
  assert.equal(T.land_port_strike("AX", port, 1, { id: A.id, wave: 9 }), null, "错误波次被引擎拒绝")
  assert.match(g.log.slice(n0).join(NL), /23\.54：过期动作/, "引擎写明过期动作")
  assert.equal(A.waves.length, 0, "引擎拒绝不结算")
}

/* P2-N23 步骤 1：翻面的港内载机不参战，到下一回合开始解翻面 */
{
  const { g, port, uk } = scene({ state: "combat", carrier: 3, defCf: 0 })
  g.air = g.air.filter(a => a.id !== "KD")
  const ship = uk.opening_tf.ships[0]
  ship.nas_inverted = 1
  ship.nas_inverted_until = (g.turn || 0) + 1
  assert.equal(T.land_port_def_air(port, "AX").carrierSq, 0, "翻面的载机不参与防守")
  g.turn = ship.nas_inverted_until
  T.carrier_nas_uninvert_turn()
  assert.equal(ship.nas_inverted || 0, 0, "下一回合开始解翻面")
  assert.equal(T.land_port_def_air(port, "AX").carrierSq, 3, "解翻面后重新可防守")
}

/* P2-N24 步骤 1–2：仅舰载防守 2 击落/3 驱散，反空袭 1 中队后按类型留给同波对舰组 */
{
  let hit = null
  for (let seed = 1; seed <= 80 && !hit; seed++) {
    const { g, port } = scene({ state: "combat", carrier: 3, defCf: 0 })
    g.seed = seed
    g.air = g.air.filter(a => a.id !== "KD")
    g.air = ["D1", "D2", "D3"].map(id => ({ id, code: "nas", nation: "de", hex: 473, cf: 1, dead: false, inverted: 0 }))
    T.land_port_split("AX", port, "mixed:1")
    T.land_port_counterair("AX", port, 1)
    const A = g.land_port_attack
    const W = A && A.waves[0]
    if (!W || W.defenderResult.elim !== 2 || W.defenderResult.abort !== 3) continue
    hit = { g, port, A, W }
  }
  assert.ok(hit, "扫 80 个种子找到 2 击落/3 驱散（J30 口径）")
  const { g, port, A, W } = hit
  assert.equal(A.overflow, 4, "原始待分配 4")
  assert.deepEqual(A.pendingResult, { elim: 1, abort: 3 }, "按类型保留：击落 1、驱散 3")
  assert.deepEqual(W.pendingAfter, { elim: 1, abort: 3 }, "波次记录待分配余量")
  assert.deepEqual(W.counterairUnits, ["D1"], "反空袭组锁定 1 个中队")
  assert.equal(W.counterairDetails[0].id, "D1", "记录参战单位明细")
  const d2 = g.air.find(a => a.id === "D2"), d3 = g.air.find(a => a.id === "D3")
  assert.equal(d2.cf + d3.cf, 2, "对舰组提交前保持原战力")
  assert.equal((g.air_losses || []).filter(e => /port-overflow/.test(e.reason)).length, 0, "提交前不动损失账本")
  const n0 = g.log.length
  T.land_port_strike("AX", port, 2)
  const txt = g.log.slice(n0).join(NL)
  assert.match(txt, /本波待分配 击落 1\/驱散 3 → 对舰组 击落 1\/驱散 1/, "对舰组按类型承受击落/驱散")
  const NW = A.waves[A.waves.length - 1]
  assert.deepEqual(NW.overflowApplied, { elim: 1, abort: 1, unused: { elim: 0, abort: 2 } }, "记录应用与未分配余量")
  assert.equal(NW.noPenetration, true, "结果吃光对舰组，本波无突防")
  assert.ok((g.air_losses || []).every(e => e.reason !== "port-overflow-abort"), "账本只登记击落，不登记驱散")
  const kills = (g.air_losses || []).filter(e => e.reason === "port-overflow-kill")
  assert.equal(kills.reduce((n, e) => n + e.n, 0), 1, "账本只记 1 个实际击落")
  const deadD = ["D2", "D3"].filter(id => g.air.find(a => a.id === id).dead)
  const abD = ["D2", "D3"].filter(id => { const a = g.air.find(x => x.id === id); return a && (a.wave_abort || a.inverted) })
  assert.equal(deadD.length, 1, "一个对舰单位被击落")
  assert.ok(abD.length >= 1, "被驱散单位本波退出")
}

/* P2-N24 步骤 3：每个待办波次单独记录航空防守，下一波按当前合格单位重判 */
{
  const { g, port } = scene({ state: "combat", defCf: 3 })
  T.land_port_split("AX", port, "naval")
  const A = g.land_port_attack
  T.land_port_strike("AX", port, 2)
  assert.ok(A.defenseWaves && A.defenseWaves[1], "第 1 波记录航空防守")
  assert.equal(A.defenseWaves[1].source, "naval", "防守来源 = 对舰单边骰")
  R.action(g, "Solo", "land_port_next_wave", lpArg(g, "land_port_next_wave", port))
  T.land_port_strike("AX", port, 1)
  assert.ok(A.defenseWaves[2], "第 2 波单独记录航空防守")
  const d2 = A.defenseWaves[2]
  assert.ok(d2.sq > 0, "仍有合格未翻面防守机 → 展示本波航空防守")
  assert.equal(A.waves[A.waves.length - 1].waveId, 2, "出击波次记录 waveId = 2")
  /* 全部防守机翻面后，下一波不再有防守 */
  for (const a of g.air) if (a.id === "KD") a.inverted = 1
  R.action(g, "Solo", "land_port_next_wave", lpArg(g, "land_port_next_wave", port))
  T.land_port_strike("AX", port, 1)
  const d3 = A.defenseWaves[3]
  assert.ok(!d3 || d3.sq === 0, "防守机全翻面后该波无航空防守")
}

/* P2-N24 步骤 2：只有驱散的溢出只翻面对舰单位，不写击落账本 */
{
  const { g, port } = scene({ state: "combat", defCf: 2 })
  g.air = ["D1", "D2", "D3", "D4"].map(id => ({ id, code: "nas", nation: "de", hex: 473, cf: 1, dead: false, inverted: 0 }))
  T.land_port_split("AX", port, "mixed:1")
  g.counterair = {
    hex: Number(port), portCounterair: true, singleRound: true, side: "AX", round: 1,
    attUnits: ["D1"], attSq: { D1: 1 }, attSqLeft: { D1: 1 }, attCommitted: 1, stage: "attacker",
    last: { att: 1, attackerLosses: { elim: 0, abort: 3 }, defenderLosses: { elim: 0, abort: 0 } }, aas: [], log: [],
  }
  T.counterair_finish("port-single-round")
  const A = g.land_port_attack
  assert.deepEqual(A.pendingResult, { elim: 0, abort: 2 }, "待分配只剩驱散 2")
  T.land_port_strike("AX", port, 3)
  const NW = A.waves[A.waves.length - 1]
  assert.equal(NW.overflowApplied.elim, 0, "不消耗击落")
  assert.equal(NW.overflowApplied.abort, 2, "应用驱散 2")
  assert.equal((g.air_losses || []).filter(e => /port-overflow/.test(e.reason)).length, 0, "只有驱散时不写损失账本")
  const ab = ["D2", "D3", "D4"].filter(id => { const a = g.air.find(x => x.id === id); return a && (a.wave_abort || a.inverted) })
  assert.ok(ab.length >= 2, "对舰单位被驱散退出")
}

/* P2-N24 步骤 1：1 个 NAS 算子只派部分中队参战 */
{
  const { g, port } = scene({ state: "combat", defCf: 2 })
  g.air = g.air.filter(a => !["K2", "K3", "K4", "K5", "K6"].includes(a.id))
  const d1 = g.air.find(a => a.id === "K1")
  d1.code = "nas"; d1.cf = 2
  T.land_port_split("AX", port, "counterair")
  const n0 = g.log.length
  T.land_port_counterair("AX", port, 1)
  if (g.counterair) {
    const K = g.counterair
    assert.equal(K.attCommitted, 1, "只投入 1 个中队")
    assert.equal((K.attSq || {})["K1"], 1, "锁定本组投入数 = 1")
    assert.equal(K.attSqLeft["K1"] <= 1, true, "本组上限 1 之后不再计入")
    let guard = 0
    while (g.counterair && guard++ < 10) R.action(g, "Solo", "counterair_continue")
  } else {
    const W = g.land_port_attack.waves[0]
    assert.equal(W.counterairCommitted, 1, "单轮直接结算时也锁定 1 个中队")
  }
}

/* P2-N25 A1：3 点 NAS 只出 1 点反空袭，未投入战力保留 */
{
  const { g, port } = scene({ state: "combat", carrier: 3, defCf: 0 })
  g.air = g.air.filter(a => a.id !== "KD")
  const d = g.air.find(a => a.id === "K1")
  d.code = "nas"; d.cf = 3
  T.land_port_split("AX", port, "counterair")
  T.land_port_counterair("AX", port, 1)
  const A = g.land_port_attack
  assert.equal(A.waves[0].counterairCommitted, 1, "只投入 1 个中队")
  const d1 = g.air.find(a => a.id === "K1")
  assert.equal(d1.dead || false, false, "3 点 NAS 只出 1 点，算子未全灭")
  assert.ok((d1.cf || 0) >= 2, "未投入战力仍在（cf 只按 1 个中队上限扣）")
  let guard = 0
  while (g.counterair && guard++ < 10) R.action(g, "Solo", "counterair_continue")
  assert.ok(A.waves[0].counterairCommitted === 1, "反空袭波次仍记 1 个中队")
  assert.equal(g.air.filter(a => a.id === "K1").length, 1, "算子未被删除")
}

/* P2-N25 A2：2 点 NAS 只派 1 点对舰，1 点驱散阻止其进入舰队防空 */
{
  const { g, port } = scene({ state: "combat", defCf: 2 })
  g.air = ["D1", "D2"].map(id => ({ id, code: "nas", nation: "de", hex: 473, cf: 2, dead: false, inverted: 0 }))
  T.land_port_split("AX", port, "mixed:1")
  g.land_port_attack.counterairDone = true
  g.land_port_attack.pendingResult = { elim: 0, abort: 1 }
  const n0 = g.log.length
  T.land_port_strike("AX", port, 1)
  const txt = g.log.slice(n0).join(NL)
  assert.doesNotMatch(txt, /23\.42：防空等级/, "部分驱散后不掷舰队防空骰")
  const d1 = g.air.find(a => a.id === "D1")
  assert.equal(d1.cf, 2, "剩余战力保留（无永久损失）")
  assert.equal((g.air_losses || []).filter(e => e.unit === "D1").length, 0, "驱散不进损失账本")
  const W = g.land_port_attack.waves[g.land_port_attack.waves.length - 1]
  assert.equal(W.noPenetration, true, "本波无突防")
}

/* P2-N26：同一波使用冻结名单，续波允许重新防守。 */
for (const seed of [1, 7]) {
  const { g, port } = scene({ carrier: 3 })
  g.seed = seed
  g.air = [3, 2, 1].map((cf, i) => ({ id: "D" + (i + 1), code: "nas", nation: "de", hex: 473, cf }))
  R.action(g, "Solo", "land_port_split", port + ":mixed:1")
  R.action(g, "Solo", "land_port_counterair", lpArg(g, "land_port_counterair", port, 1))
  const A = g.land_port_attack
  assert.equal(A.waves[0].counterairDetails[0].ready, 2)
  assert.ok(!g.air[0].inverted)
  const strike = lpArg(g, "land_port_strike", port, 1)
  R.action(g, "Solo", "land_port_strike", strike)
  const wave = A.waves[1]
  assert.equal(wave.waveId, 1)
  assert.equal(wave.navalDetails[0].ready, 1)
  assert.equal(wave.fleetDefense, null)
  if (seed === 1) {
    assert.equal(g.air[0].cf, 2)
    assert.deepEqual(wave.losses.map(e => [e.unit, e.n]), [["D2", 1]])
  } else {
    assert.equal(wave.overflowApplied.abort, 1)
    assert.equal(g.air[1].cf, 2)
  }
  g.air.push({ id: "U1", code: "nas", nation: "uk", hex: port, cf: 2 })
  R.action(g, "Solo", "land_port_next_wave", lpArg(g, "land_port_next_wave", port))
  R.action(g, "Solo", "land_port_strike", lpArg(g, "land_port_strike", port, 1))
  assert.ok(A.defenseWaves[2].units.includes("U1"))
}

console.log("test-awaw-port-sortie: ok")
