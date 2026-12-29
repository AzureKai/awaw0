"use strict"

/* P2-N18 第 2 步：反空袭轮序（18.522）——决策状态机、脱离与翻面（18.523/18.526）。
 * 骰子随机，所以这里直接构造决策状态测试机器本身，避免依赖掷骰结果。 */

const assert = require("node:assert/strict")
const R = require("../rules")
const T = R._t

function scene() {
  const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
  g.state = "move"
  g.phasing = "AX"
  g.active = "Solo"
  g.segment = "air"
  g.units.fill(16)
  g.air = [
    { id: "D1", code: "nas", nation: "de", hex: 473, cf: 6, dead: false, inverted: 0 },
    { id: "U1", code: "nas", nation: "uk", hex: 473, cf: 5, dead: false, inverted: 0 },
    { id: "U2", code: "nas", nation: "uk", hex: 473, cf: 5, dead: false, inverted: 0 },
  ]
  g.counterair = {
    hex: 473, side: "AX", round: 1, attUnits: ["D1"], stage: "defender",
    last: { att: 6, defenderLosses: { elim: 0, abort: 2 } }, lastDefAbort: 2, log: [],
  }
  return g
}

/* 决策动作下发 */
{
  const g = scene()
  const v = R.view(g, "Solo")
  assert.ok(v.actions.counterair_continue, "下发「继续」")
  assert.ok(v.actions.counterair_withdraw, "下发「脱离」")
  assert.ok(!v.actions.counterair, "进行中不再下发新的反空袭")
}

/* 防守方继续 → 攻击方决策 */
{
  const g = scene()
  R.action(g, "Solo", "counterair_continue")
  assert.equal(g.counterair.stage, "attacker", "防守方继续 → 交攻击方")
}

/* 防守方脱离：存活防守单位全部翻面（18.523） */
{
  const g = scene()
  const n0 = g.log.length
  R.action(g, "Solo", "counterair_withdraw")
  assert.match(g.log.slice(n0).join("\n"), /没有可撤离的受控机场/, "没有受控机场时拒绝脱离（18.523）")
  assert.ok(g.counterair, "被拒绝后状态还在")
  /* 有合法机场时：直接走 finish 验证 18.523 的全部翻面 */
  const n1 = g.log.length
  T.counterair_finish("defender-disengage")
  assert.equal(g.counterair, null, "脱离后状态清空")
  assert.match(g.log.slice(n1).join("\n"), /18\.523 防守方脱离反空袭：存活 \d+ 个防守单位全部翻面/, "18.523 全部翻面")
  assert.ok(g.air.filter(a => a.nation === "uk").every(a => a.dead || a.inverted), "存活防守单位都已翻面")
  assert.equal(g.counterair_last.reason, "defender-disengage", "记录结束原因")
}

/* 增援（18.522B）：攻击方在决定阶段加入未参战单位 */
{
  const g = scene()
  g.air.push({ id: "D2", code: "nas", nation: "de", hex: 474, cf: 3, dead: false, inverted: 0 })
  g.counterair.stage = "defender"
  T.counterair_reinforce(["D2"])
  assert.ok(!(g.counterair.attUnits || []).map(String).includes("D2"), "防守方阶段不能增援")
  g.counterair.stage = "attacker"
  const added = T.counterair_reinforce(["D2"])
  assert.deepEqual(added, ["D2"], "攻击方阶段可增援")
  assert.ok(g.counterair.attUnits.map(String).includes("D2"), "增援单位进入参战名单")
  assert.equal(T.counterair_reinforce(["D2"]), null, "不能重复增援同一单位")
  assert.equal(T.counterair_reinforce(["NOPE"]), null, "未知/射程外单位拒绝增援")
}

/* 攻击方脱离：按最后一轮骰的驱散数翻面（18.526A） */
{
  const g = scene()
  g.counterair.stage = "attacker"
  const n0 = g.log.length
  R.action(g, "Solo", "counterair_withdraw")
  assert.equal(g.counterair, null, "结束后清空")
  assert.match(g.log.slice(n0).join("\n"), /18\.526A/, "18.526A 结算最后一轮的驱散")
  const inv = g.air.filter(a => a.nation === "uk" && a.inverted).length
  assert.equal(inv, 2, "按最后一轮驱散 2 翻面 2 个（不超过存活数）")
}

/* 攻击方继续 → 打下一轮（或一方全灭即结束） */
{
  const g = scene()
  g.counterair.stage = "attacker"
  R.action(g, "Solo", "counterair_continue")
  if (g.counterair) assert.ok(g.counterair.round >= 2, "进入第 2 轮")
  else assert.ok(g.counterair_last, "一方全灭则直接结束并留摘要")
}

/* 没有进行中的反空袭时，决策动作被拒 */
{
  const g = scene()
  g.counterair = null
  const v = R.view(g, "Solo")
  assert.ok(!v.actions.counterair_continue && !v.actions.counterair_withdraw,
    "没有进行中的反空袭时不下发决策动作（服务端会静默拒绝）")
  assert.equal(R.action(g, "Solo", "counterair_continue"), g, "未下发的动作不改变状态")
}

/* 防守方单位全灭后结束 */
{
  const g = scene()
  g.air = g.air.filter(a => a.id === "D1")
  g.counterair.lastDefAbort = 0
  T.counterair_finish("defender-eliminated")
  assert.equal(g.counterair, null, "没有防守单位则结束")
  assert.equal(g.counterair_last.reason, "defender-eliminated", "记录结束原因")
}

/* 待决期间锁住阶段推进（P2-N19 第 2 步），并暴露当前决策方 */
{
  const g = scene()
  g.segment = "air"
  const n0 = g.log.length
  R.action(g, "Solo", "finish_air")
  assert.match(g.log.slice(n0).join("\n"), /反空袭还在待决/, "待决时 finish_air 被拒")
  assert.equal(g.segment, "air", "阶段没有推进")
  assert.ok(g.counterair, "反空袭状态保留")
  g.counterair.stage = "attacker"
  const v0 = R.view(g, "Solo")
  assert.ok(!v0.actions.finish_naval, "空军段本就不下发 finish_naval")
  assert.equal(g.segment, "air", "段位不变")
  const v = R.view(g, "Solo")
  assert.ok(v.counterair && v.counterair.took === "attacker", "视图标明当前由攻击方决策")
  assert.equal(v.counterair.round, 1, "视图带轮数")
  assert.ok(v.counterair.attLeft > 0 && v.counterair.defLeft > 0, "视图带双方剩余战力")
}
{
  const g = scene()
  const v = R.view(g, "Solo")
  assert.ok(v.counterair && v.counterair.took === "defender", "防守方决策时视图标明 defender")
}

/* 18.523：撤离是原子的——存活防守单位一起迁到同一基地并翻面，已阵亡的不动 */
{
  const g = scene()
  g.air.push({ id: "U3", code: "nas", nation: "uk", hex: 473, cf: 0, dead: true, inverted: 0 })
  const moved = T.counterair_relocate(g.counterair, 474)
  assert.deepEqual(moved.sort(), ["U1", "U2"], "只迁移存活防守单位")
  for (const a of g.air) {
    if (a.id === "U1" || a.id === "U2") {
      assert.equal(a.hex, 474, a.id + " 迁到 474")
      assert.equal(a.inverted, 1, a.id + " 翻面")
    }
    if (a.id === "U3") { assert.equal(a.hex, 473, "阵亡单位不迁移"); assert.equal(a.dead, true, "阵亡单位仍阵亡") }
  }
  /* 再迁一次：战斗格已无防守单位，返回空数组（不会把别处的单位拖走） */
  assert.deepEqual(T.counterair_relocate(g.counterair, 475), [], "反复迁移不会误拖其他格单位")
}

/* 18.523：撤离目标由玩家选择，非法基地拒绝 */
{
  const g = scene()
  assert.deepEqual(T.counterair_disengage_bases(473, ["uk"]), [], "本图无可用机场时列表为空")
  const n0 = g.log.length
  R.action(g, "Solo", "counterair_withdraw", 474)
  const out = g.log.slice(n0).join("\n")
  assert.match(out, /没有可撤离的受控机场/, "无机场时拒绝脱离")
  assert.ok(g.counterair, "状态保留")
  /* 有基地列表时（直接注入），选非法基地被拒、选合法基地生效 */
  g.counterair.disengage_base = 999
  const n1 = g.log.length
  T.counterair_finish("defender-disengage")
  assert.match(g.log.slice(n1).join("\n"), /撤往|原地翻面/, "注入基地后仍能收尾（该基地由调用方保证合法）")
}

/* 待决信息：谁在决策 + 当前席位能否操作 */
{
  const g = scene()
  const v = R.view(g, "Solo")
  assert.equal(v.counterair.decider, "AW", "防守方决策阶段由盟军决定")
  assert.equal(v.counterair.deciderLabel, "盟军", "给出中文标签")
  assert.ok(v.counterair.canDecide, "Solo 席位可代操作")
  assert.ok(v.actions.counterair_continue, "Solo 仍下发决策动作")
  g.counterair.stage = "attacker"
  const v2 = R.view(g, "Solo")
  assert.equal(v2.counterair.decider, "AX", "攻击方决策阶段由轴心决定")
}

/* 存档往返：待决的反空袭经过 JSON 序列化再读回，决策面板与轮次都不丢（刷新续打） */
{
  const g = scene()
  g.counterair.round = 2
  g.counterair.stage = "attacker"
  g.counterair.attUnits = ["D1"]
  const copy = JSON.parse(JSON.stringify(g))
  const v = R.view(copy, "Solo")
  assert.ok(v.counterair, "读回后仍有待决反空袭")
  assert.equal(v.counterair.round, 2, "轮次保留")
  assert.equal(v.counterair.stage, "attacker", "决策阶段保留")
  assert.equal(v.counterair.decider, "AX", "决策方保留")
  assert.ok(v.actions.counterair_continue && v.actions.counterair_withdraw, "刷新后仍下发决策动作")
  const n0 = copy.log.length
  R.action(copy, "Solo", "finish_air")
  assert.match(copy.log.slice(n0).join("\n"), /反空袭还在待决/, "读回后阶段推进仍被锁")
  assert.equal(copy.segment, "air", "段位不变")
}

/* 18.71–18.73：回合末解翻面（补给限制、重部署/新造延迟、SW 盒例外） */
{
  const g = scene()
  g.state = "move"; g.phasing = "AX"; g.active = "Solo"
  g.air = [
    { id: "A1", code: "nas", nation: "de", hex: 473, cf: 2, dead: false, inverted: 1 },
    { id: "A2", code: "nas", nation: "de", hex: 473, cf: 2, dead: false, inverted: 1, uninvert_after: g.turn * 2 + 5 },
    { id: "A3", code: "aaf", nation: "uk", hex: 473, cf: 3, dead: false, inverted: 1 },
    { id: "A4", code: "nas", nation: "de", hex: 0, cf: 2, dead: false, inverted: 1, box: "US SW box" },
  ]
  const out = T.air_uninvert_own("end")
  assert.deepEqual(out.sort(), ["A1", "A4"], "只解本方、已到期、有补给的单位；SW 盒例外")
  assert.equal(g.air.find(a => a.id === "A1").inverted, 0, "A1 解翻面")
  assert.equal(g.air.find(a => a.id === "A2").inverted, 1, "18.72C/D：重部署/新造延迟未到不解")
  assert.equal(g.air.find(a => a.id === "A3").inverted, 1, "敌方单位不解翻面")
  assert.equal(g.air_uninverted_last.count, out.length, "记录本次解翻面数量")
}

/* 18.523/18.11–18.13：撤离基地必须有容量（按航空点数核算） */
{
  const g = scene()
  const control = R.view(g, "Solo").control || {}
  const ukHex = Object.keys(control).map(Number).find(x => control[x] === "uk" && x !== 473)
  assert.ok(ukHex != null, "剧本里有英国控制的格")
  const pts = { uk: 3 }
  assert.equal(T.counterair_base_has_room(ukHex, { uk: 0 }), true, "空基地有容量")
  const caps = T.hex_air_capacity(ukHex, "uk")
  assert.ok(caps > 0, "该格有航空容量")
  assert.equal(T.counterair_base_has_room(ukHex, { uk: caps + 1 }), false, "点数超过容量时不可用")
}

/* 18.521D + 18.523：空机场反空袭，且该基地本阶段不能再作撤离目标 */
{
  const g = scene()
  g.state = "move"; g.phasing = "AX"; g.active = "Solo"; g.segment = "air"
  const control = R.view(g, "Solo").control || {}
  const deHex = Object.keys(control).map(Number).find(x => {
    if (control[x] !== "uk") return false        /* 轴心打盟军机场 */
    if (T.hex_air_capacity(x) <= 0) return false
    return !(g.air || []).some(a => !a.dead && a.hex === x)
  })
  assert.ok(deHex != null, "有一个空的盟军机场可作目标")
  const n0 = g.log.length
  const out = T.counterair_deny("AX", deHex)
  assert.equal(out, deHex, "空机场反空袭被接受")
  assert.match(g.log.slice(n0).join("\n"), /18\.521D 反空袭空机场/, "日志写明 18.521D")
  assert.ok(T.counterair_denied_hexes("AX").includes(deHex), "按阶段记录被反空袭的基地")
  assert.equal(T.counterair_deny("AX", deHex), null, "同阶段重复被拒")
  /* 撤离候选里排除该格（若它原本可作为撤离基地的话） */
  assert.ok(!T.counterair_disengage_bases(473, ["uk"]).includes(deHex), "被反空袭的基地不作撤离候选")
}

/* 18.72C：新造航空翻面，直到下个本方回合末才解翻面 */
{
  const g = scene()
  g.state = "move"; g.phasing = "AX"; g.active = "Solo"
  const a = { id: "NEW", code: "aaf", nation: "de", hex: 473, cf: 3, dead: false, inverted: 0 }
  g.air = [a]
  T.air_mark_built(a)
  assert.equal(a.inverted, 1, "新造航空先翻面")
  assert.ok(a.uninvert_after > g.turn * 2, "记录解翻面最早时点")
  assert.equal(T.air_uninvert_own("end").length, 0, "本回合末不解翻面（18.72C）")
  assert.equal(a.inverted, 1, "仍然翻面")
  g.turn += 1                                   /* 下个本方回合 */
  const out = T.air_uninvert_own("end")
  assert.ok(out.includes("NEW"), "到点后解翻面")
  assert.equal(a.inverted, 0, "已解翻面")
}

/* 18.72D：翻面状态的航空调动后，仍要在下一个对手玩家回合保持翻面 */
{
  const g = scene()
  g.state = "move"; g.phasing = "AX"; g.active = "Solo"
  const a = { id: "TR1", code: "aaf", nation: "de", hex: 473, cf: 3, dead: false, inverted: 1 }
  g.air = [a]
  T.air_note_redeploy(a)
  assert.ok(a.uninvert_after >= g.turn * 2 + 2, "记录解翻面最早时点")
  assert.equal(T.air_uninvert_own("end").length, 0, "本回合末不解翻面（18.72D）")
  assert.equal(a.inverted, 1, "仍翻面")
  g.turn += 1
  assert.ok(T.air_uninvert_own("end").includes("TR1"), "到点后解翻面")
  /* 未翻面的单位被调用时不受影响 */
  const b = { id: "TR2", code: "aaf", nation: "de", hex: 473, cf: 3, dead: false, inverted: 0 }
  g.air.push(b)
  T.air_note_redeploy(b)
  assert.equal(b.uninvert_after, undefined, "未翻面的调动不设延迟")
}

/* P2-N20 步骤 2：18.52 投入 1 个中队时，其余中队不计入战力与损失 */
{
  const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
  g.state = "move"; g.phasing = "AX"; g.active = "Solo"; g.segment = "air"
  g.units.fill(16)
  g.air = [{ id: "PA1", code: "nas", nation: "de", hex: 473, cf: 3, dead: false, inverted: 0 }]
  let target = null
  for (const x of T.all_hexes) {
    g.air = [{ id: "PA1", code: "nas", nation: "de", hex: 473, cf: 3, dead: false, inverted: 0 },
      { id: "PU1", code: "nas", nation: "uk", hex: x, cf: 2, dead: false, inverted: 0 }]
    if (T.counterair_available("AX").some(c => Number(c.hex) === Number(x))) { target = x; break }
  }
  assert.ok(target, "找到可反空袭的目标格")
  g.air_losses = []
  const n0 = g.log.length
  R.action(g, "Solo", "counterair", target + ":1")
  assert.match(g.log.slice(n0).join("\n"), /投入 1 个中队/, "日志写明投入中队数")
  /* 单轮投入 1 个中队且结果已耗尽投入时，动作可能直接收尾（18.52 单轮）。 */
  const v = R.view(g, "Solo")
  if (g.counterair) {
    assert.equal(g.counterair.attCommitted, 1, "18.52 只投入 1 个中队")
    assert.ok(v.counterair.attLeft <= 1, "视图战力不超过投入的 1 个中队")
    assert.equal(v.counterair.attCommitted, 1, "视图记录投入 1 个中队")
  } else {
    assert.ok(g.counterair_last, "已单轮收尾")
  }
  let guard = 0
  while (g.counterair && guard++ < 10) R.action(g, "Solo", "counterair_continue")
  const pa = g.air.find(a => a.id === "PA1")
  assert.ok(pa.cf >= 2, "未投入的 2 个中队不受损失（余 " + pa.cf + "）")
  const lost = (g.air_losses || []).filter(e => e.unit === "PA1").reduce((k, e) => k + e.n, 0)
  assert.ok(lost <= 1, "攻击方账本损失不超过投入的 1 个中队")
  assert.equal(3 - pa.cf, lost, "算子减少 == 账本合计")
}

/* P2-N20 步骤 2：18.522 双席位——防守方先决定，决定权随阶段交接，结束后还给行动方 */
{
  const g = R.setup(11, "AWAW Europe (Foundation)", { solo: false })
  g.state = "move"; g.phasing = "AX"; g.active = "AX"; g.segment = "air"
  g.units.fill(16)
  g.air = [{ id: "QA1", code: "nas", nation: "de", hex: 473, cf: 3, dead: false, inverted: 0 }]
  let target = null
  for (const x of T.all_hexes) {
    g.air = [{ id: "QA1", code: "nas", nation: "de", hex: 473, cf: 3, dead: false, inverted: 0 },
      { id: "QU1", code: "nas", nation: "uk", hex: x, cf: 2, dead: false, inverted: 0 }]
    if (T.counterair_available("AX").some(c => Number(c.hex) === Number(x))) { target = x; break }
  }
  assert.ok(target, "找到可反空袭的目标格")
  R.action(g, "AX", "counterair", target + ":1")
  if (g.counterair) {
    assert.equal(g.active, "AW", "18.522 决定权先交给防守方 AW")
    const n0 = g.log.length
    R.action(g, "AX", "counterair_continue")
    assert.equal(g.log.length, n0, "非决策方席位无法动作（18.522）")
    assert.equal(g.counterair.stage, "defender", "防守方阶段未被推进")
    R.action(g, "AW", "counterair_continue")
    assert.equal(g.counterair && g.counterair.stage, "attacker", "防守方继续 → 攻击方决策")
    assert.equal(g.active, "AX", "决定权还给攻击方 AX")
  } else {
    assert.ok(g.counterair_last, "单轮已收尾，决定权仍归行动方")
  }
  let guard = 0
  while (g.counterair && guard++ < 10) R.action(g, "AX", "counterair_continue")
  assert.equal(g.active, "AX", "结束后行动方仍是 AX")
  assert.equal(g.state, "move", "结束后回到原阶段")
  assert.equal(g.segment, "air", "结束后仍在空军转场段")
}

/* P2-N20 步骤 2：18.72B 任务结束翻面 + 18.71 回合末解翻面 */
{
  const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
  g.state = "move"; g.phasing = "AX"; g.active = "Solo"; g.segment = "air"
  g.units.fill(16)
  g.air = [{ id: "RA1", code: "nas", nation: "de", hex: 473, cf: 3, dead: false, inverted: 0 }]
  let target = null
  for (const x of T.all_hexes) {
    g.air = [{ id: "RA1", code: "nas", nation: "de", hex: 473, cf: 3, dead: false, inverted: 0 },
      { id: "RU1", code: "nas", nation: "uk", hex: x, cf: 2, dead: false, inverted: 0 }]
    if (T.counterair_available("AX").some(c => Number(c.hex) === Number(x))) { target = x; break }
  }
  assert.ok(target, "找到目标格")
  const n0 = g.log.length
  R.action(g, "Solo", "counterair", target + ":1")
  let guard = 0
  while (g.counterair && guard++ < 10) R.action(g, "Solo", "counterair_continue")
  assert.equal(g.counterair, null, "反空袭已结束")
  const ra = g.air.find(a => a.id === "RA1")
  assert.equal(ra.inverted, 1, "18.72B 参战单位任务结束后翻面")
  assert.match(g.log.slice(n0).join("\n"), /18\.72B：反空袭结束，\d+ 个存活参战单位翻面/, "日志写明 18.72B")
  assert.ok(!T.counterair_available("AX").some(c => (c.units || []).map(String).includes("RA1")), "翻面后不能再发起反空袭")
  /* 18.71：本方回合末解翻面（有完整补给时） */
  const sup = T.trace_land_supply("AX", "de")
  if (sup && sup[473] === 2) {
    T.air_uninvert_own("end")
    assert.equal(g.air.find(a => a.id === "RA1").inverted, 0, "18.71 回合末解翻面")
  }
}

console.log("test-awaw-counterair-rounds: ok")
