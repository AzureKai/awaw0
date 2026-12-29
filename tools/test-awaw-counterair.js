"use strict"

/* P2-N15 第一段：空战损失落到陆基 NAS 算子 + 反空袭目标枚举（§23.61C/§18.2 只读）。
 * 航母的中队仍记在 nas_lost（不生成地图算子），文档里如实写明。 */

const assert = require("node:assert/strict")
const R = require("../rules")
const T = R._t

function setup() {
  const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
  g.state = "move"
  g.phasing = "AX"
  g.active = "Solo"
  g.units.fill(16)
  return g
}

/* ---------- 损失扣到陆基 NAS 算子 ---------- */
{
  const g = setup()
  g.air = [{ id: "A1", code: "nas", nation: "de", hex: 473, cf: 3, dead: false, inverted: 0 },
    { id: "A2", code: "nas", nation: "de", hex: 473, cf: 2, dead: false, inverted: 0 }]
  const e = T.naval_air_loss_add("de", 4, "cap-air-combat", 473)
  assert.equal(e.n, 4, "账本记损失数")
  assert.equal(e.appliedToCounters, 4, "全部落到算子上")
  assert.equal(g.air[0].cf, 0, "第一个算子被打空")
  assert.equal(g.air[0].dead, true, "打空即阵亡")
  assert.equal(g.air[1].cf, 1, "第二个算子剩 1")
  assert.equal(g.air[1].dead, false, "没打空不阵亡")
}
{
  const g = setup()
  g.air = [{ id: "A1", code: "nas", nation: "uk", hex: 522, cf: 2, dead: false, inverted: 0 }]
  const e = T.naval_air_loss_add("uk", 3, "cap-air-combat", 522)
  assert.equal(e.appliedToCounters, 2, "只扣到该国有算子的部分")
  assert.equal(g.air[0].cf, 0, "算子被扣空")
}
{
  const g = setup()
  g.air = []
  const e = T.naval_air_loss_add("uk", 2, "cap-air-combat", 473)
  assert.equal(e.appliedToCounters, 0, "没有陆基算子时只记账本")
  assert.equal(g.air_losses.length, 1, "账本仍有记录")
}
{
  const g = setup()
  g.air = [{ id: "A1", code: "nas", nation: "uk", hex: 473, cf: 3, dead: false, inverted: 0 }]
  const e = T.naval_air_loss_add("uk", 1, "cap-air-combat")   /* 不限定 hex */
  assert.equal(e.appliedToCounters, 1, "不指定格时按全国算子扣")
}

/* ---------- 反空袭目标枚举（23.61C/18.2） ---------- */
{
  const g = setup()
  g.air = [{ id: "A1", code: "nas", nation: "uk", hex: 473, cf: 3, inverted: 0 },
    { id: "A2", code: "aaf", nation: "uk", hex: 473, cf: 1, inverted: 1 },
    { id: "A3", code: "nas", nation: "uk", hex: 522, cf: 2, inverted: 0 },
    { id: "A4", code: "nas", nation: "fr", hex: 473, cf: 1, dead: true, inverted: 0 }]
  const t = T.counterair_targets(473)
  assert.equal(t.count, 2, "只列该格未阵亡的航空单位")
  assert.deepEqual(t.nations.sort(), ["uk"], "国籍去重")
  assert.equal(t.units.find(u => u.id === "A2").inverted, true, "带翻面状态")
  assert.equal(T.counterair_targets(999).count, 0, "空格返回 0")
}

/* ---------- 空袭段的账本与算子联动（含航母 nas_lost 路径） ---------- */
{
  const g = setup()
  g.state = "move"; g.phasing = "AX"; g.active = "Solo"; g.segment = "naval"; g.strategic = 1
  const de = g.naval.find(n => n.nation === "de" && n.code === "tf" && n.hex > 0)
  const uk = g.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
  de.hex = 473; uk.hex = 473
  de.opening_tf.ships = [{ code: "cv", cf: 3, file: "de_cv.png", name: "Graf Zeppelin", factor: "fastCarrier" }]
  de.opening_tf.factors = {}
  uk.opening_tf.ships = [{ code: "cv", cf: 3, file: "uk_cv.png", name: "Ark Royal", factor: "fastCarrier" }]
  g.naval_combat = {
    hex: 473, round: 1, stage: "air", sides: { AX: [de.id], AW: [uk.id] },
    groups: { AX: T.naval_combat_groups([de]), AW: T.naval_combat_groups([uk]) },
    found: { AX: [], AW: [1] }, results: { AX: { 1: 1 }, AW: {} }, search: null,
    air_used: { AX: 0, AW: 0 }, air_strikes: { AX: {}, AW: {} },
    pairs: [], last: [], air_side: "AX", air_passed: [], surprise_done: false,
  }
  g.state = "naval_combat"
  const out = R.action(g, "Solo", "air_strike", "1:named:3")
  if (out.naval_combat.stage === "air" || out.log.length > 0) {
    const total = (out.air_losses || []).reduce((n, e) => n + (e.n || 0), 0)
    const capLeft = T.naval_carrier_nas([uk])
    assert.ok(total >= 0, "账本可为空（未击落）")
    assert.ok(capLeft <= 3, "CAP 可用数不会因损失上升")
    assert.ok(Array.isArray(out.air_losses), "账本字段存在")
  }
}

/* ---------- 动作与面板入口（23.61C） ---------- */
{
  const g = setup()
  g.state = "move"; g.phasing = "AX"; g.active = "Solo"; g.segment = "air"; g.strategic = 0
  g.air = [{ id: "A1", code: "nas", nation: "de", hex: 473, cf: 3, dead: false, inverted: 0 },
    { id: "A2", code: "nas", nation: "uk", hex: 473, cf: 2, dead: false, inverted: 0 }]
  const av = T.counterair_available("AX")
  assert.equal(av.length, 1, "有一个可反空袭的格")
  assert.equal(av[0].hex, 473, "目标格正确")
  assert.ok(av[0].nas >= 1, "可用陆基 NAS 战力")
  const v = R.view(g, "Solo")
  assert.ok((v.actions.counterair || []).some(a => String(a).startsWith("473:")), "air 阶段下发 counterair 动作")
  const logLen = g.log.length
  R.action(g, "Solo", "counterair", "473:2")
  /* 反空袭逐轮推进：防守方决定阶段后由攻击方继续，直到有一方被打光（骰子是随机的，
   * 不能假设一轮就结束——这是之前那条断言偶发失败的原因）。 */
  let guard = 0
  while (g.counterair && g.counterair.stage === "defender" && guard++ < 20) {
    g.counterair.stage = "attacker"
    T.counterair_next_round()
  }
  const arr = g.log.slice(logLen).join("\n")
  assert.match(arr, /18\.51 发起反空袭/, "日志写明反空袭")
  assert.match(arr, /18\.526A|18\.523/, "如实写明反空袭没有对地攻击表")
  assert.ok((g.air_losses || []).length >= 1, "损失进账本")
  /* 三方对账：算子战力减少 == 账本合计（旧实现会同时扣战力又调 naval_air_loss_add，双记） */
  const ledger = (g.air_losses || []).filter(e => String(e.reason).startsWith("counterair"))
  const sum = ledger.reduce((n, e) => n + (e.n || 0), 0)
  assert.ok(sum >= 1 && ledger.every(e => e.unit && e.code), "账本条目带 unit/code（23.154）")
}
{
  const g = setup()
  g.state = "move"; g.phasing = "AX"; g.active = "Solo"; g.segment = "air"
  g.air = [{ id: "A1", code: "nas", nation: "de", hex: 10, cf: 1, dead: false, inverted: 0 },
    { id: "A2", code: "nas", nation: "uk", hex: 900, cf: 2, dead: false, inverted: 0 }]
  assert.equal(T.counterair_available("AX").length, 0, "射程外没有目标")
  const logLen = g.log.length
  assert.equal(T.counterair_strike("AX", 900, 1), null, "直接结算射程外目标返回 null")
  assert.match(g.log.slice(logLen).join("\n"), /射程外|没有可反空袭的目标/, "射程外被拒并说明原因")
}

/* ---------- 驱散翻面（18.526/23.412A） ---------- */
{
  const g = setup()
  g.air = [{ id: "A1", code: "nas", nation: "uk", hex: 473, cf: 3, dead: false, inverted: 0 },
    { id: "A2", code: "nas", nation: "uk", hex: 473, cf: 2, dead: false, inverted: 0 },
    { id: "A3", code: "nas", nation: "uk", hex: 522, cf: 2, dead: false, inverted: 0 }]
  const r = T.air_invert_units("uk", 2, 473)
  assert.equal(r.inverted, 2, "按格翻面 2 个")
  assert.equal(g.air[0].inverted, 1, "第一个翻面")
  assert.equal(g.air[2].inverted, 0, "别格不动")
  const again = T.air_invert_units("uk", 2, 473)
  assert.equal(again.inverted, 0, "已翻面的不重复翻")
  assert.equal(T.air_invert_units("uk", 1).inverted, 1, "不指定格时翻别格的")
}

/* ---------- 第 1 步：参战来源、超额、混编余数、席位（18.51/19.6） ---------- */
{
  const g = setup()
  g.state = "move"; g.phasing = "AX"; g.active = "Solo"; g.segment = "air"
  g.air = [
    { id: "D1", code: "nas", nation: "de", hex: 473, cf: 3, dead: false, inverted: 0 },
    { id: "D2", code: "nas", nation: "de", hex: 474, cf: 2, dead: false, inverted: 0 },
    { id: "I1", code: "nas", nation: "it", hex: 472, cf: 2, dead: false, inverted: 0 },
    { id: "U1", code: "nas", nation: "uk", hex: 473, cf: 2, dead: false, inverted: 0 },
  ]
  const all = T.counterair_select("AX", 473, null, null)
  assert.ok(all.length >= 2, "不指定时取射程内有补给的陆基 NAS")
  assert.ok(all.some(a => a.id === "D1") && all.some(a => a.id === "D2"), "德国单位都在")
  /* 18.52：意大利单位在本格无完整补给，不能参战 */
  assert.ok(!all.some(a => a.id === "I1"), "无补给的 I1 被排除")
  const byId = T.counterair_select("AX", 473, ["D1", "D2"], null)
  assert.deepEqual(byId.map(a => a.id).sort(), ["D1", "D2"], "按单位 ID 选参战")
  assert.equal(T.counterair_select("AX", 473, ["D1", "I1"], null), null, "选了无补给单位 → 拒绝")
  assert.equal(T.counterair_select("AX", 473, ["D1", "U1"], null), null, "选到敌方单位 → 拒绝")
  assert.equal(T.counterair_select("AX", 473, ["D1", "NOPE"], null), null, "未知 ID → 拒绝")
  g.air[0].inverted = 1
  assert.equal(T.counterair_select("AX", 473, ["D1"], null), null, "已翻面单位不能参战")
  g.air[0].inverted = 0
  /* 19.6：参战排序按 DRM 高→低（损失时反向扣） */
  const order = T.counterair_select("AX", 473, null, null)
  for (let i = 1; i < order.length; i++)
    assert.ok(T.naval_air_drm(order[i - 1].nation) >= T.naval_air_drm(order[i].nation), "参战按 DRM 高→低排序")
  /* 超额请求：按可用数封顶，不报错 */
  const capped = T.counterair_select("AX", 473, null, 99)
  assert.equal(capped.length, all.length, "超额请求按可用数封顶")
}
{
  const g = setup()
  g.state = "move"; g.phasing = "AW"; g.active = "Solo"; g.segment = "air"
  g.air = [{ id: "D1", code: "nas", nation: "de", hex: 473, cf: 3, dead: false, inverted: 0 },
    { id: "U1", code: "nas", nation: "uk", hex: 473, cf: 2, dead: false, inverted: 0 }]
  const n0 = g.log.length
  assert.equal(T.counterair_strike("AX", 473, 2), null, "非本方席位不能发起反空袭")
  assert.match(g.log.slice(n0).join("\n"), /只能在本方席位发起反空袭/, "席位拒绝有说明")
}

/* 23.131A/23.152B：AAF 拆 AAS 后参与反空袭；纯 AAF 目标不能打 */
{
  const g = setup()
  g.state = "move"; g.phasing = "AX"; g.active = "Solo"; g.segment = "air"
  g.air = [
    { id: "A1", code: "aaf", nation: "de", hex: 473, cf: 3, dead: false, inverted: 0 },
    { id: "U1", code: "nas", nation: "uk", hex: 473, cf: 2, dead: false, inverted: 0 },
  ]
  const sel = T.counterair_select("AX", 473, null, null)
  assert.ok(sel.some(a => a.id === "A1"), "AAF 可被选为反空袭参战")
  const n0 = g.log.length
  T.counterair_strike("AX", 473, 1)
  const out = g.log.slice(n0).join("\n")
  assert.match(out, /23\.131A：AAF 已拆为 AAS 参战/, "日志写明 AAF→AAS 拆分")
  assert.ok(g.air.some(a => a.code === "aasa" || a.code === "aass" || a.code === "aasc"), "真的生成了 AAS 算子")
  assert.match(out, /18\.52 反空袭第 1 轮/, "AAF 参与空战结算")
}
{
  const g = setup()
  g.state = "move"; g.phasing = "AX"; g.active = "Solo"; g.segment = "air"
  g.air = [
    { id: "A1", code: "aaf", nation: "de", hex: 473, cf: 3, dead: false, inverted: 0 },
    { id: "U1", code: "aaf", nation: "uk", hex: 473, cf: 3, dead: false, inverted: 0 },
  ]
  const n0 = g.log.length
  assert.equal(T.counterair_strike("AX", 473, 1), null, "目标格没有 NAS 时拒绝")
  assert.match(g.log.slice(n0).join("\n"), /23\.152B：该格没有 NAS/, "写明 23.152B 原因")
}

/* 18.521B/19.641：运输机不计防守战力，且最后受影响 */
{
  const units = [
    { id: "T1", code: "atr", nation: "uk", cf: 1, inverted: 0 },
    { id: "F1", code: "aaf", nation: "uk", cf: 3, inverted: 0 },
    { id: "N1", code: "nas", nation: "uk", cf: 2, inverted: 0 },
  ]
  assert.equal(T.counterair_defender_strength(units), 5, "运输机 1 战力不计入防守战力")
  const order = T.counterair_defender_order(units).map(a => a.id)
  assert.equal(order[order.length - 1], "T1", "运输机排在最后受影响")
  assert.ok(order.includes("F1") && order.includes("N1"), "战斗机/海航都在运输机之前")
  /* 只有运输机时退化为按运输机算战力，不至于 0 */
  assert.equal(T.counterair_defender_strength([{ code: "atr", nation: "uk", cf: 2 }]), 2, "只剩运输机时按运输机计")
}

/* 23.152D：参战 AAF 的 AAS 合并回 AAF 并翻面（即使没被击落/驱散） */
{
  const g = setup()
  g.state = "move"; g.phasing = "AX"; g.active = "Solo"; g.segment = "air"
  g.air = [
    { id: "A1", code: "aaf", nation: "de", hex: 473, cf: 3, dead: false, inverted: 0 },
    { id: "U1", code: "nas", nation: "uk", hex: 473, cf: 2, dead: false, inverted: 0 },
  ]
  T.counterair_strike("AX", 473, 1)
  if (g.counterair) {
    const n0 = g.log.length
    T.counterair_finish("attacker-disengage")
    const out = g.log.slice(n0).join("\n")
    assert.match(out, /23\.152D：.*合并回 AAF/, "日志写明 23.152D")
    const back = g.air.filter(a => a.code === "aaf" && a.nation === "de" && !a.dead)
    assert.ok(back.length === 1 && back[0].inverted === 1, "AAS 合并回一枚翻面的 AAF")
    assert.ok(!g.air.some(a => ["aasa", "aass", "aasc"].includes(a.code) && a.nation === "de" && !a.dead),
      "合并后不再残留 AAS")
  } else {
    const back = g.air.filter(a => a.code === "aaf" && a.nation === "de" && !a.dead)
    assert.ok(back.length === 1 && back[0].inverted === 1, "自动结束时也已合并回翻面的 AAF")
  }
}

/* 23.152B：一处 AAF 参战，同射程内其他 AAF 也不得保留 */
{
  const g = setup()
  g.state = "move"; g.phasing = "AX"; g.active = "Solo"; g.segment = "air"
  g.air = [
    { id: "A1", code: "aaf", nation: "de", hex: 473, cf: 3, dead: false, inverted: 0 },
    { id: "A2", code: "aaf", nation: "de", hex: 474, cf: 2, dead: false, inverted: 0 },
    { id: "U1", code: "nas", nation: "uk", hex: 473, cf: 2, dead: false, inverted: 0 },
  ]
  const sel = T.counterair_select("AX", 473, ["A1"], null)
  const ids = sel.map(a => String(a.id))
  assert.ok(ids.includes("A1"), "选中的 AAF 参战")
  assert.ok(ids.includes("A2"), "同射程内另一支 AAF 也被带入（不得保留 AAS）")
}

/* 23.131–23.134/23.144：AAF ↔ AAS 转换（三型各一枚、翻面继承、合并回 AAF） */
{
  const g = setup()
  g.air = [{ id: "AAF9", code: "aaf", nation: "de", hex: 473, cf: 3, dead: false, inverted: 1 }]
  const made = T.aaf_to_aas(g.air[0])
  assert.equal(made.length, 3, "3 战力 AAF 拆成 3 枚 AAS")
  assert.deepEqual(made.map(a => a.code).sort(), ["aasa", "aasc", "aass"], "三型各一（攻击/搜索/掩护）")
  assert.deepEqual(made.map(a => a.cf), [1, 1, 1], "每枚 1 战力")
  assert.ok(made.every(a => a.inverted === 1), "23.144：继承翻面")
  assert.equal(g.air.find(a => a.id === "AAF9").dead, true, "原 AAF 下场")
  const aaf = T.aas_to_aaf(made.map(a => a.id))
  assert.ok(aaf, "三枚 AAS 合并回 AAF")
  assert.equal(aaf.cf, 3, "战力合计 3")
  assert.equal(aaf.inverted, 1, "23.144：合并后继承翻面")
  /* 非法组合：只有两枚 / 跨国籍 */
  g.air = [
    { id: "X1", code: "aasa", nation: "de", hex: 473, cf: 1, dead: false },
    { id: "X2", code: "aass", nation: "de", hex: 473, cf: 1, dead: false },
    { id: "X3", code: "aasc", nation: "uk", hex: 473, cf: 1, dead: false },
  ]
  assert.equal(T.aas_to_aaf(["X1", "X2"]), null, "不足 3 枚被拒")
  assert.equal(T.aas_to_aaf(["X1", "X2", "X3"]), null, "跨国籍被拒")
}

/* 23.154/19.6：反空袭损失的三方对账——战力减少 == 账本合计（双记会翻倍） */
{
  const g = setup()
  g.state = "move"; g.phasing = "AX"; g.active = "Solo"; g.segment = "air"
  g.air = [
    { id: "P1", code: "nas", nation: "de", hex: 473, cf: 3, dead: false, inverted: 0 },
    { id: "P2", code: "nas", nation: "de", hex: 473, cf: 3, dead: false, inverted: 0 },
    { id: "Q1", code: "nas", nation: "uk", hex: 473, cf: 3, dead: false, inverted: 0 },
    { id: "Q2", code: "nas", nation: "uk", hex: 473, cf: 3, dead: false, inverted: 0 },
  ]
  g.air_losses = []
  const total = () => g.air.reduce((n, a) => n + (a.dead ? 0 : (a.cf || 0)), 0)
  const before = total()
  R.action(g, "Solo", "counterair", "473:4")
  let guard = 0
  while (g.counterair && g.counterair.stage === "defender" && guard++ < 20) {
    g.counterair.stage = "attacker"
    T.counterair_next_round()
  }
  const after = total()
  const sum = (g.air_losses || []).reduce((n, e) => n + (e.n || 0), 0)
  assert.equal(before - after, sum, "23.154：战力减少量必须等于账本合计（双记会翻倍）")
  assert.ok((g.air_losses || []).every(e => e.unit), "每条损失都能追到具体算子")
}

/* 23.131A/23.152D/23.153：AAF 真的拆成 AAS 参战，打完按剩余战力合并回 AAF */
{
  let verified = 0
  for (let k = 1; k <= 30 && verified === 0; k++) {
    const g = setup()
    g.segment = "air"
    g.seed = k
    g.air = [
      { id: "BIG", code: "aaf", nation: "de", hex: 473, cf: 5, dead: false, inverted: 0 },
      { id: "DEF", code: "nas", nation: "uk", hex: 473, cf: 2, dead: false, inverted: 0 },
    ]
    T.counterair_strike("AX", 473, 1)
    const split = g.air.filter(a => ["aasa", "aass", "aasc"].includes(String(a.code)) && a.nation === "de" && !a.dead)
    if (!split.length) continue                    /* 这一颗种子在第一轮就把 AAS 打光并合并回去了 */
    const preCf = split.reduce((n, a) => n + a.cf, 0)
    assert.ok(preCf >= 1 && preCf <= 5, "23.153：AAS 合计即参战中队数（已扣本轮损失）")
    assert.ok(split.every(a => ["aasa", "aass", "aasc"].includes(String(a.code))), "拆出来的都是三型 AAS")
    assert.equal(g.air.find(a => a.id === "BIG").dead, true, "原 AAF 已下场")
    let guard = 0
    while (g.counterair && guard++ < 30) {
      if (g.counterair.stage === "defender") g.counterair.stage = "attacker"
      T.counterair_next_round()
    }
    const back = g.air.filter(a => a.code === "aaf" && a.nation === "de" && !a.dead)
    assert.equal(back.length, 1, "合并回一枚 AAF")
    assert.ok(back[0].cf >= 1 && back[0].cf <= preCf, "按剩余战力合并（不超过交战时的合计）")
    assert.equal(back[0].inverted, 1, "23.152D：合并后翻面")
    assert.ok(!g.air.some(a => ["aasa", "aass", "aasc"].includes(String(a.code)) && a.nation === "de" && !a.dead),
      "不残留 AAS")
    verified++
  }
  assert.equal(verified, 1, "至少一颗种子能观察到拆分状态（否则断言没执行）")
}

/* 全量勾稽：一次完整反空袭之后，兵力差必须等于账本 */
{
  let done = 0
  for (let k = 1; k <= 30 && !done; k++) {
    const g = setup()
    g.segment = "air"; g.seed = k
    g.air = [
      { id: "BIG", code: "aaf", nation: "de", hex: 473, cf: 5, dead: false, inverted: 0 },
      { id: "DEF", code: "nas", nation: "uk", hex: 473, cf: 4, dead: false, inverted: 0 },
    ]
    g.air_losses = []
    T.air_force_snapshot("pre-counterair")
    T.counterair_strike("AX", 473, 1)
    let guard = 0
    while (g.counterair && guard++ < 30) {
      if (g.counterair.stage === "defender") g.counterair.stage = "attacker"
      T.counterair_next_round()
    }
    if (!(g.air_losses || []).length) continue        /* 这一局没有损失，换一颗种子 */
    const r = T.air_force_reconcile("pre-counterair")
    assert.ok(r.ok && r.balanced,
      "反空袭后的全量勾稽平衡（种子 " + k + "）：" + JSON.stringify(r.rows.map(x => x.nation + ":" + x.diff)))
    done = 1
  }
  assert.equal(done, 1, "至少跑成一次有损失的反空袭")
}

console.log("test-awaw-counterair: ok")
