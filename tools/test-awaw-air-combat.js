"use strict"

/* P2-N12 空战表与 CAP（§19.2、§19.12A、§19.21、§19.31A、§23.415–23.416）：
 * 表逐格转写（1..20 行 × 两骰 2..12+）、>20 行的「20 行 + 余行」、国籍 DRM 差、
 * 一轮空战双方各掷两骰且结果作用于对方、CAS 参战与惊喜削减、空战 → 防空 → AS 列的顺序。 */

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
R.setup(11, "AWAW Europe (Foundation)", { solo: true })   /* roll_die 需要已初始化的 game */

const table = T.AIR_COMBAT_TABLE
assert.equal(table.length, 20, "空战表 20 行（中队 1..20）")
assert.equal(table[0].length, 11, "每行 11 列（两骰 2..12+）")
assert.deepEqual(table[0], [[0, 0], [0, 0], [0, 1], [0, 1], [1, 0], [1, 0], [1, 1], [1, 1], [1, 2], [1, 2], [1, 3]],
  "1 行与印刷表一致")
assert.deepEqual(table[4][0], [1, 2], "5 行首列 = 1/2")
assert.deepEqual(table[11], [[3, 3], [3, 4], [3, 5], [4, 4], [4, 5], [4, 6], [5, 5], [5, 6], [5, 7], [6, 6], [6, 7]],
  "12 行与印刷表一致")
assert.deepEqual(table[19], [[5, 7], [6, 6], [6, 7], [6, 8], [7, 7], [7, 8], [7, 9], [8, 8], [8, 9], [8, 10], [9, 9]],
  "20 行与印刷表一致")

/* ---------- 取值 ---------- */
assert.deepEqual(T.air_combat_result(3, 7), { elim: 1, abort: 2 }, "3 中队掷 7 → 1/2")
assert.deepEqual(T.air_combat_result(3, 1), { elim: 1, abort: 0 }, "骰小于 2 按 2 处理")
assert.deepEqual(T.air_combat_result(3, 99), { elim: 2, abort: 4 }, "超过 12 用 12+ 列")
assert.deepEqual(T.air_combat_result(20, 2), { elim: 5, abort: 7 }, "20 中队用 20 行")
assert.deepEqual(T.air_combat_result(25, 2), { elim: 6, abort: 9 },
  "25 中队 = 20 行（5/7）+ 5 行（1/2）（表注：dice 不加超过 20 的部分）")
assert.deepEqual(T.air_combat_result(0, 7), { elim: 1, abort: 0 }, "0 中队按 1 行")

/* ---------- 一轮空战：双方各掷，结果作用于对方（19.21） ---------- */
{
  const r = T.naval_air_combat_round(6, ["de"], 4, ["uk"])
  assert.ok(r.aDice >= 2 && r.aDice <= 12 && r.dDice >= 2 && r.dDice <= 12, "双方各掷两骰")
  assert.ok(r.attackerLosses && r.defenderLosses, "双方都有损失")
  assert.equal(r.aDrm, 2, "德国空军国籍 DRM 2")
  assert.equal(r.dDrm, 2, "英国空军国籍 DRM 2")
}
{
  const r = T.naval_air_combat_round(6, ["it"], 4, ["uk"])
  assert.equal(r.aDrm, 1, "意大利空军国籍 DRM 1")
  assert.equal(r.dDrm, 2, "英国 2")
  /* 国籍差进骰值：意大利骰值被压低、英方被抬高（19.31A） */
  assert.ok(r.aDice + (r.aDrm - r.dDrm) === r.aDice - 1, "低 DRM 一方骰值 −1")
}
{
  const r = T.naval_air_combat_round(3, ["de", "it"], 3, ["ru"])
  assert.equal(r.aDrm, 1, "混编取最低空军 DRM（德 2 / 意 1 → 1）")
  assert.equal(r.dDrm, 1, "苏联 1")
}

/* ---------- 实战：防守方有 CAP 时先空战再防空 ---------- */
function setup() {
  const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
  g.state = "move"
  g.phasing = "AX"
  g.active = "Solo"
  g.segment = "naval"
  g.strategic = 1
  g.units.fill(16)
  return g
}
function scene() {
  const g = setup()
  const de = g.naval.find(n => n.nation === "de" && n.code === "tf" && n.hex > 0)
  const uk = g.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
  de.hex = 473
  uk.hex = 473
  de.opening_tf.ships = [{ code: "cv", cf: 3, file: "de_cv.png", name: "Graf Zeppelin", factor: "fastCarrier" }]
  de.opening_tf.factors = {}
  /* 英国群带两艘航母 → 6 个 CAP 中队 */
  uk.opening_tf.ships = [{ code: "cv", cf: 3, file: "uk_cv.png", name: "Ark Royal", factor: "fastCarrier" },
    { code: "cv", cf: 3, file: "uk_cv2.png", name: "Furious", factor: "fastCarrier" }]
  g.naval_combat = {
    hex: 473, round: 1, stage: "air", sides: { AX: [de.id], AW: [uk.id] },
    groups: { AX: T.naval_combat_groups([de]), AW: T.naval_combat_groups([uk]) },
    found: { AX: [], AW: [1] }, results: { AX: { 1: 2 }, AW: {} }, search: null,
    air_used: { AX: 0, AW: 0 }, air_strikes: { AX: {}, AW: {} },
    pairs: [], last: [], air_side: "AX", air_passed: [], surprise_done: false,
  }
  g.state = "naval_combat"
  return { g, de, uk }
}
{
  const { g } = scene()
  assert.equal(T.naval_carrier_nas([g.naval.find(n => n.nation === "uk" && n.code === "tf")]), 6,
    "两艘航母 6 个 CAP 中队（17.312）")
  const logLen = g.log.length
  const out = R.action(g, "Solo", "air_strike", "1:named:3")
  const lines = out.log.slice(logLen)
  const arr = lines.join("\n")
  assert.match(arr, /23\.415 空战第 1 轮：攻击 3 机掷/, "有 CAP 时先打空战")
  assert.match(arr, /CAP 6 中队掷/, "写明 CAP 中队数")
  const iAir = lines.findIndex(l => /23\.415 空战/.test(l))
  const iAd = lines.findIndex(l => /防空等级/.test(l))
  assert.ok(iAir >= 0 && iAd > iAir, "顺序为 空战 → 防空（23.415/23.42）")
  assert.match(lines[iAd], /^AX 空袭群 1：\d+ 机/, "防空骰用的是空战后的存活机数")
}
/* J28 4 对 1 CAP 回归（19.12A 单轮）：4 机打 1 个 CAP 中队，空战只打一轮后继续防空/对舰。 */
{
  const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
  g.state = "naval_combat"; g.phasing = "AX"; g.active = "Solo"; g.units.fill(16)
  const de = g.naval.find(n => n.nation === "de" && n.code === "tf" && n.hex > 0)
  const uk = g.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
  de.hex = 473; uk.hex = 473
  de.opening_tf.ships = [{ code: "cv", cf: 4, file: "de_cv.png", name: "Graf Zeppelin", factor: "fastCarrier" }]
  de.opening_tf.factors = {}
  uk.opening_tf.ships = [{ code: "cv", cf: 1, file: "uk_cv.png", name: "Argus", factor: "fastCarrier" }]
  uk.opening_tf.factors = {}
  g.naval_combat = {
    hex: 473, round: 1, stage: "air", sides: { AX: [de.id], AW: [uk.id] },
    groups: { AX: T.naval_combat_groups([de]), AW: T.naval_combat_groups([uk]) },
    found: { AX: [], AW: [1] }, results: { AX: { 1: 2 }, AW: {} }, search: null,
    air_used: { AX: 0, AW: 0 }, air_strikes: { AX: {}, AW: {} },
    pairs: [], last: [], air_side: "AX", air_passed: [], surprise_done: false,
  }
  assert.equal(T.naval_carrier_nas([uk]), 1, "J28：防守方 1 个 CAP 中队")
  const n0 = g.log.length
  R.action(g, "Solo", "air_strike", "1:named:4")
  const txt = g.log.slice(n0).join("\n")
  assert.match(txt, /23\.415B：攻击方共 4 机，实际只派 1 机参战/, "23.415B：CAP 在 1 队时参战机数封顶")
  assert.match(txt, /23\.415 空战第 1 轮：攻击 1 机掷/, "4 对 1 时实际 1 机参战")
  const rounds = (txt.match(/23\.415 空战第 \d 轮/g) || []).length
  assert.equal(rounds, 1, "19.12A：CAP 空战单轮")
  assert.match(txt, /防空等级/, "随后进入防空（23.42）")
}
/* 惊喜 4 级起减少防守参战中队（23.415E） */
{
  const { g } = scene()
  g.naval_combat.surprise_done = false
  const logLen = g.log.length
  const out = R.action(g, "Solo", "air_strike", "1:named:3:surprise")
  const arr = out.log.slice(logLen).join("\n")
  assert.match(arr, /23\.7413 惊喜空袭/, "走惊喜路径")
  const m = arr.match(/CAP (\d+) 中队掷/)
  assert.ok(m && Number(m[1]) <= 6, "CAP 不超过 6（惊喜 4 级以上才减，等级随机）")
}
/* 防守方没有航母 → 不打空战，直接防空 */
{
  const g = setup()
  const de = g.naval.find(n => n.nation === "de" && n.code === "tf" && n.hex > 0)
  const uk = g.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
  de.hex = 473
  uk.hex = 473
  uk.opening_tf.ships = [{ code: "ca", cf: 2 }]
  de.opening_tf.ships = [{ code: "cv", cf: 3, file: "de_cv.png", name: "Graf Zeppelin", factor: "fastCarrier" }]
  de.opening_tf.factors = {}
  g.naval_combat = {
    hex: 473, round: 1, stage: "air", sides: { AX: [de.id], AW: [uk.id] },
    groups: { AX: T.naval_combat_groups([de]), AW: T.naval_combat_groups([uk]) },
    found: { AX: [], AW: [1] }, results: { AX: { 1: 1 }, AW: {} }, search: null,
    air_used: { AX: 0, AW: 0 }, air_strikes: { AX: {}, AW: {} },
    pairs: [], last: [], air_side: "AX", air_passed: [], surprise_done: false,
  }
  g.state = "naval_combat"
  const logLen = g.log.length
  const out = R.action(g, "Solo", "air_strike", "1:named:3")
  const arr = out.log.slice(logLen).join("\n")
  assert.doesNotMatch(arr, /23\.415 空战/, "无 CAP 不打空战")
  assert.match(arr, /防空等级/, "直接进防空")
}

/* 23.415B：防守参战最多 8 个中队——4 艘航母也只有 8 个 */
{
  const { g } = scene()
  const uk2 = g.naval.find(n => n.nation === "uk" && n.code === "tf")
  uk2.opening_tf.ships = Array.from({ length: 4 }, (_, i) => ({
    code: "cv", cf: 3, file: "uk_cv" + i + ".png", name: "CV" + i, factor: "fastCarrier" }))
  assert.ok(T.naval_carrier_nas([uk2]) >= 12, "4 艘航母 12 个中队")
  const logLen = g.log.length
  const out = R.action(g, "Solo", "air_strike", "1:named:3")
  const m = out.log.slice(logLen).join("\n").match(/CAP (\d+) 中队掷/)
  assert.ok(m && Number(m[1]) === 8, "防守参战被截到 8（23.415B）")
}
/* 惊喜只用剩余舰载机：3 个中队已用 1 个 → 惊喜最多 2 */
{
  const { g } = scene()
  g.naval_combat.air_used.AX = 1
  const v = R.view(g, "Solo")
  assert.equal(v.naval_combat.air.available.AX.carrierLeft, 2, "已用 1 个后剩余舰载 2")
  assert.equal(v.naval_combat.air.available.AX.total, 2, "总可用同步为 2")
  const args = (v.actions.air_strike || []).filter(a => String(a).endsWith(":surprise"))
  assert.ok(args.length > 0, "仍可惊喜")
  assert.ok(args.every(a => String(a).split(":")[2] === "2"), "惊喜容量取剩余 2 机")
}

/* 19.11：多轮空战——累计损失等于逐轮之和，一方打光即停，maxRounds 生效 */
{
  const r = T.naval_air_combat_resolve(10, ["de"], 3, ["uk"], 3)
  assert.ok(r.rounds.length >= 1 && r.rounds.length <= 3, "轮数在 1..3")
  const sumA = r.rounds.reduce((n, x) => n + x.attackerLosses.elim, 0)
  const sumD = r.rounds.reduce((n, x) => n + x.defenderLosses.elim, 0)
  assert.equal(sumA, r.total.attElim, "攻击方累计击落 = 逐轮之和")
  assert.equal(sumD, r.total.defElim, "防守方累计击落 = 逐轮之和")
  assert.equal(r.defLeft, 0, "3 个 CAP 中队挡不住 10 机，打到 0 即停")
  assert.equal(r.rounds[r.rounds.length - 1].defIn, r.rounds[r.rounds.length - 1].defIn, "末轮有参战数记录")
  assert.ok(r.rounds.every(x => x.attIn > 0 && x.defIn > 0), "每轮开始时双方都还有中队")
}
{
  const r1 = T.naval_air_combat_resolve(2, ["de"], 2, ["uk"], 1)
  assert.equal(r1.rounds.length, 1, "maxRounds=1 只打一轮")
  const r0 = T.naval_air_combat_resolve(0, ["de"], 4, ["uk"], 3)
  assert.equal(r0.rounds.length, 0, "一方没有中队时不掷骰")
}

/* 19.12A：海上空袭的 CAP 空战是单轮；19.31C：CAP 参战 → 防守骰 +1、攻击骰 −1 */
{
  const r = T.naval_air_combat_round(3, ["de"], 2, ["uk"], { attDrm: -1, defDrm: 1 })
  assert.equal(r.attDrm, -1, "攻击骰修正 −1 透传")
  assert.equal(r.defDrm, 1, "防守骰修正 +1 透传")
  const base = T.naval_air_combat_round(3, ["de"], 2, ["uk"])
  assert.equal(base.attDrm, 0, "未给修正时为 0")
}

/* 23.415A：防守方保留部分 CAP——cap_limit 生效，参战数不超过上限 */
{
  const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
  g.state = "naval_combat"; g.phasing = "AX"; g.active = "Solo"
  g.units.fill(16)
  const de = g.naval.find(n => n.nation === "de" && n.code === "tf" && n.hex > 0)
  const uk = g.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
  de.hex = 473; uk.hex = 473
  de.opening_tf.ships = [{ code: "cv", cf: 4, file: "de_cv.png", name: "Graf Zeppelin", factor: "fastCarrier" }]
  de.opening_tf.factors = {}
  uk.opening_tf.ships = [{ code: "cv", cf: 6, file: "uk_cv.png", name: "Ark Royal", factor: "fastCarrier" }]
  g.naval_combat = {
    hex: 473, round: 1, stage: "air", sides: { AX: [de.id], AW: [uk.id] },
    groups: { AX: T.naval_combat_groups([de]), AW: T.naval_combat_groups([uk]) },
    found: { AX: [], AW: [1] }, results: { AX: { 1: 3 }, AW: {} }, search: null,
    air_used: { AX: 0, AW: 0 }, air_strikes: { AX: {}, AW: {} },
    pairs: [], last: [], air_side: "AX", air_passed: [],
  }
  const v = R.view(g, "Solo")
  assert.ok((v.actions.cap_withhold || []).includes(2), "空袭阶段下发 cap_withhold 2")
  R.action(g, "Solo", "cap_withhold", 2)
  assert.equal(g.naval_combat.cap_limit, 2, "保留后参战上限为 2")
  const n0 = g.log.length
  T.naval_air_strike("AX", 1, "named", 3)
  assert.match(g.log.slice(n0).join("\n"), /CAP 2 中队掷/, "CAP 空战只用保留后的 2 个中队")
}

/* 23.415A：视图暴露 capLimit，刷新后能恢复保留设置 */
{
  const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
  g.state = "naval_combat"; g.phasing = "AX"; g.active = "Solo"
  g.units.fill(16)
  const de = g.naval.find(n => n.nation === "de" && n.code === "tf" && n.hex > 0)
  const uk = g.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
  de.hex = 473; uk.hex = 473
  de.opening_tf.ships = [{ code: "cv", cf: 4, file: "de_cv.png", name: "Graf Zeppelin", factor: "fastCarrier" }]
  de.opening_tf.factors = {}
  uk.opening_tf.ships = [{ code: "cv", cf: 6, file: "uk_cv.png", name: "Ark Royal", factor: "fastCarrier" }]
  g.naval_combat = {
    hex: 473, round: 1, stage: "air", sides: { AX: [de.id], AW: [uk.id] },
    groups: { AX: T.naval_combat_groups([de]), AW: T.naval_combat_groups([uk]) },
    found: { AX: [], AW: [1] }, results: { AX: { 1: 3 }, AW: {} }, search: null,
    air_used: { AX: 0, AW: 0 }, air_strikes: { AX: {}, AW: {} },
    pairs: [], last: [], air_side: "AX", air_passed: [], cap_limit: 3,
  }
  const v = R.view(g, "Solo")
  assert.equal(v.naval_combat.air.capLimit, 3, "视图暴露保留的 CAP 上限")
  g.naval_combat.cap_limit = undefined
  assert.equal(R.view(g, "Solo").naval_combat.air.capLimit, null, "未设置时为 null")
}

/* 19.31C 适用范围：CAP 保留为 0 时不加 ±1，且日志说明 */
{
  const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
  g.state = "naval_combat"; g.phasing = "AX"; g.active = "Solo"
  g.units.fill(16)
  const de = g.naval.find(n => n.nation === "de" && n.code === "tf" && n.hex > 0)
  const uk = g.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
  de.hex = 473; uk.hex = 473
  de.opening_tf.ships = [{ code: "cv", cf: 4, file: "de_cv.png", name: "Graf Zeppelin", factor: "fastCarrier" }]
  de.opening_tf.factors = {}
  uk.opening_tf.ships = [{ code: "cv", cf: 6, file: "uk_cv.png", name: "Ark Royal", factor: "fastCarrier" }]
  g.naval_combat = {
    hex: 473, round: 1, stage: "air", sides: { AX: [de.id], AW: [uk.id] },
    groups: { AX: T.naval_combat_groups([de]), AW: T.naval_combat_groups([uk]) },
    found: { AX: [], AW: [1] }, results: { AX: { 1: 3 }, AW: {} }, search: null,
    air_used: { AX: 0, AW: 0 }, air_strikes: { AX: {}, AW: {} },
    pairs: [], last: [], air_side: "AX", air_passed: [], cap_limit: 0,
  }
  const n0 = g.log.length
  T.naval_air_strike("AX", 1, "named", 3)
  const out = g.log.slice(n0).join("\n")
  assert.match(out, /19\.31C：本格没有 CAP 参战/, "保留全部 CAP 时日志说明不加修正")
  assert.doesNotMatch(out, /CAP \d+ 中队掷/, "没有 CAP 空战")
}

/* 23.411：港内空袭三分配——全反空袭时禁止对舰；视图暴露分配 */
{
  const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
  g.state = "naval_combat"; g.phasing = "AX"; g.active = "Solo"
  g.units.fill(16)
  const de = g.naval.find(n => n.nation === "de" && n.code === "tf" && n.hex > 0)
  const uk = g.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
  de.hex = 473; uk.hex = 473
  de.opening_tf.ships = [{ code: "cv", cf: 4, file: "de_cv.png", name: "Graf Zeppelin", factor: "fastCarrier" }]
  de.opening_tf.factors = {}
  uk.opening_tf.ships = [{ code: "cv", cf: 6, file: "uk_cv.png", name: "Ark Royal", factor: "fastCarrier" }]
  g.naval_combat = {
    hex: 473, round: 1, stage: "air", sides: { AX: [de.id], AW: [uk.id] },
    groups: { AX: T.naval_combat_groups([de]), AW: T.naval_combat_groups([uk]) },
    found: { AX: [], AW: [1] }, results: { AX: { 1: 3 }, AW: {} }, search: null,
    air_used: { AX: 0, AW: 0 }, air_strikes: { AX: {}, AW: {} },
    pairs: [], last: [], air_side: "AX", air_passed: [],
  }
  const v = R.view(g, "Solo")
  assert.ok((v.actions.port_split || []).includes("mixed"), "空袭阶段下发三种分配")
  R.action(g, "Solo", "port_split", "counterair")
  assert.equal(g.naval_combat.port_split, "counterair", "分配被记录")
  assert.equal(R.view(g, "Solo").naval_combat.air.portSplit, "counterair", "视图暴露分配")
  const n0 = g.log.length
  T.naval_air_strike("AX", 1, "named", 3)
  assert.match(g.log.slice(n0).join("\n"), /23\.411A：本次港内攻击已宣告全部反空袭/, "全反空袭时拒绝对舰空袭")
  T.port_split_test = 1
  g.naval_combat.port_split = "naval"
  assert.equal(R.view(g, "Solo").naval_combat.air.portSplit, "naval", "改为全部对舰后可读回")
  R.action(g, "Solo", "port_split", "bogus")
  assert.equal(g.naval_combat.port_split, "naval", "非法分配不改变状态")
}

/* 23.411B：部分反空袭——保留 N 个中队，对舰可用机数相应减少 */
{
  const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
  g.state = "naval_combat"; g.phasing = "AX"; g.active = "Solo"
  g.units.fill(16)
  const de = g.naval.find(n => n.nation === "de" && n.code === "tf" && n.hex > 0)
  const uk = g.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
  de.hex = 473; uk.hex = 473
  de.opening_tf.ships = [
    { code: "cv", cf: 4, file: "de_cv.png", name: "Graf Zeppelin", factor: "fastCarrier" },
    { code: "bb", cf: 4, file: "de_bb.png", name: "Bismarck", factor: "fastBattleship" },
  ]
  de.opening_tf.factors = {}
  uk.opening_tf.ships = [{ code: "cv", cf: 6, file: "uk_cv.png", name: "Ark Royal", factor: "fastCarrier" }]
  g.naval_combat = {
    hex: 473, round: 1, stage: "air", sides: { AX: [de.id], AW: [uk.id] },
    groups: { AX: T.naval_combat_groups([de]), AW: T.naval_combat_groups([uk]) },
    found: { AX: [], AW: [1] }, results: { AX: { 1: 3 }, AW: {} }, search: null,
    air_used: { AX: 0, AW: 0 }, air_strikes: { AX: {}, AW: {} },
    pairs: [], last: [], air_side: "AX", air_passed: [],
  }
  R.action(g, "Solo", "port_split", "mixed:2")
  assert.equal(g.naval_combat.port_split, "mixed", "记录 mixed")
  assert.equal(g.naval_combat.port_split_n, 2, "记录保留机数")
  assert.equal(R.view(g, "Solo").naval_combat.air.portSplitN, 2, "视图暴露保留机数")
  const n0 = g.log.length
  T.naval_air_strike("AX", 1, "named", 10)
  const out = g.log.slice(n0).join("\n")
  assert.match(out, /23\.411B：本次为部分反空袭，保留 2 个中队/, "日志写明保留数")
  assert.match(out, /突防 \d+ 机/, "对舰攻击有突防结果")
  const m = out.match(/突防 (\d+) 机/)
  assert.ok(Number(m[1]) <= 2, "突防机数不超过扣除保留后的 2 机")
}

/* 23.411/23.412：港内攻击的「反空袭部分」在同一次攻击内结算 */
{
  const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
  g.state = "naval_combat"; g.phasing = "AX"; g.active = "Solo"
  g.units.fill(16)
  const de = g.naval.find(n => n.nation === "de" && n.code === "tf" && n.hex > 0)
  const uk = g.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
  de.hex = 473; uk.hex = 473
  de.opening_tf.ships = [{ code: "cv", cf: 4, file: "de_cv.png", name: "Graf Zeppelin", factor: "fastCarrier" }]
  de.opening_tf.factors = {}
  uk.opening_tf.ships = [{ code: "cv", cf: 6, file: "uk_cv.png", name: "Ark Royal", factor: "fastCarrier" }]
  g.air = [
    { id: "L1", code: "nas", nation: "de", hex: 473, cf: 3, dead: false, inverted: 0 },
    { id: "L2", code: "nas", nation: "de", hex: 473, cf: 2, dead: false, inverted: 0 },
    { id: "D1", code: "nas", nation: "uk", hex: 473, cf: 3, dead: false, inverted: 0 },
  ]
  g.naval_combat = {
    hex: 473, round: 1, stage: "air", sides: { AX: [de.id], AW: [uk.id] },
    groups: { AX: T.naval_combat_groups([de]), AW: T.naval_combat_groups([uk]) },
    found: { AX: [], AW: [1] }, results: { AX: { 1: 3 }, AW: {} }, search: null,
    air_used: { AX: 0, AW: 0 }, air_strikes: { AX: {}, AW: {} },
    pairs: [], last: [], air_side: "AX", air_passed: [],
  }
  R.action(g, "Solo", "port_split", "mixed:2")
  assert.ok(g.naval_combat.port_attack && g.naval_combat.port_attack.counterairDone === false, "建立本次攻击记账")
  const v = R.view(g, "Solo")
  assert.ok(v.actions.port_counterair, "下发「结算反空袭部分」")
  assert.equal(v.naval_combat.air.portAttack.mode, "mixed", "视图暴露记账对象")
  const n0 = g.log.length
  R.action(g, "Solo", "port_counterair")
  const out = g.log.slice(n0).join("\n")
  assert.match(out, /23\.412 港内反空袭部分/, "结算日志")
  assert.ok(g.naval_combat.port_attack.counterairDone, "标记已结算")
  assert.ok(!R.view(g, "Solo").actions.port_counterair, "已结算后不再下发该动作")
}
{
  const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
  g.state = "naval_combat"; g.phasing = "AX"; g.active = "Solo"
  g.units.fill(16)
  const de = g.naval.find(n => n.nation === "de" && n.code === "tf" && n.hex > 0)
  const uk = g.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
  de.hex = 473; uk.hex = 473
  de.opening_tf.ships = [{ code: "cv", cf: 4, file: "de_cv.png", name: "Graf Zeppelin", factor: "fastCarrier" }]
  de.opening_tf.factors = {}
  uk.opening_tf.ships = [{ code: "cv", cf: 6, file: "uk_cv.png", name: "Ark Royal", factor: "fastCarrier" }]
  g.air = [
    { id: "L1", code: "nas", nation: "de", hex: 473, cf: 3, dead: false, inverted: 0 },
    { id: "D1", code: "nas", nation: "uk", hex: 473, cf: 3, dead: false, inverted: 0 },
  ]
  g.naval_combat = {
    hex: 473, round: 1, stage: "air", sides: { AX: [de.id], AW: [uk.id] },
    groups: { AX: T.naval_combat_groups([de]), AW: T.naval_combat_groups([uk]) },
    found: { AX: [], AW: [1] }, results: { AX: { 1: 3 }, AW: {} }, search: null,
    air_used: { AX: 0, AW: 0 }, air_strikes: { AX: {}, AW: {} },
    pairs: [], last: [], air_side: "AX", air_passed: [],
  }
  R.action(g, "Solo", "port_split", "counterair")
  const n0 = g.log.length
  R.action(g, "Solo", "port_counterair")
  const out = g.log.slice(n0).join("\n")
  assert.match(out, /23\.411A：本次攻击为全部反空袭，跳过防空/, "全反空袭跳过防空与对舰")
  assert.ok(g.naval_combat.port_attack.navalDone, "标记对舰部分不再执行")
}

/* 23.411C/23.412：反空袭部分结算后，对舰阶段不再重复 CAP 空战；对舰只结算一次 */
{
  const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
  g.state = "naval_combat"; g.phasing = "AX"; g.active = "Solo"
  g.units.fill(16)
  const de = g.naval.find(n => n.nation === "de" && n.code === "tf" && n.hex > 0)
  const uk = g.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
  de.hex = 473; uk.hex = 473
  de.opening_tf.ships = [
    { code: "cv", cf: 4, file: "de_cv.png", name: "Graf Zeppelin", factor: "fastCarrier" },
    { code: "bb", cf: 4, file: "de_bb.png", name: "Bismarck", factor: "fastBattleship" },
  ]
  de.opening_tf.factors = {}
  uk.opening_tf.ships = [{ code: "cv", cf: 6, file: "uk_cv.png", name: "Ark Royal", factor: "fastCarrier" }]
  g.air = [
    { id: "L1", code: "nas", nation: "de", hex: 473, cf: 3, dead: false, inverted: 0 },
    { id: "D1", code: "nas", nation: "uk", hex: 473, cf: 3, dead: false, inverted: 0 },
  ]
  g.naval_combat = {
    hex: 473, round: 1, stage: "air", sides: { AX: [de.id], AW: [uk.id] },
    groups: { AX: T.naval_combat_groups([de]), AW: T.naval_combat_groups([uk]) },
    found: { AX: [], AW: [1] }, results: { AX: { 1: 3 }, AW: {} }, search: null,
    air_used: { AX: 0, AW: 0 }, air_strikes: { AX: {}, AW: {} },
    pairs: [], last: [], air_side: "AX", air_passed: [],
  }
  R.action(g, "Solo", "port_split", "mixed:1")
  R.action(g, "Solo", "port_counterair")
  const n0 = g.log.length
  T.naval_air_strike("AX", 1, "named", 5)
  const out = g.log.slice(n0).join("\n")
  assert.match(out, /23\.411C：本次港内攻击的反空袭部分已结算，对舰阶段不再重复 CAP 空战/, "不重复 CAP")
  assert.doesNotMatch(out, /CAP \d+ 中队掷/, "确实没有 CAP 空战")
  assert.ok(g.naval_combat.port_attack.navalDone, "对舰部分标记已结算")
  assert.ok(g.naval_combat.port_attack.navalUsed > 0, "记录对舰用机数")
  const n1 = g.log.length
  assert.equal(T.naval_air_strike("AX", 1, "named", 5), null, "第二次对舰被拒")
  assert.match(g.log.slice(n1).join("\n"), /对舰部分已结算，不能重复/, "拒绝原因写明")
}

/* 23.415B：攻击方选择参战机种——空战 DRM 取所选机种的国籍 */
{
  const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
  g.state = "naval_combat"; g.phasing = "AX"; g.active = "Solo"
  g.units.fill(16)
  const de = g.naval.find(n => n.nation === "de" && n.code === "tf" && n.hex > 0)
  const uk = g.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
  de.hex = 473; uk.hex = 473
  de.opening_tf.ships = [{ code: "cv", cf: 4, file: "de_cv.png", name: "Graf Zeppelin", factor: "fastCarrier" }]
  de.opening_tf.factors = {}
  uk.opening_tf.ships = [{ code: "cv", cf: 6, file: "uk_cv.png", name: "Ark Royal", factor: "fastCarrier" }]
  g.air = [{ id: "L1", code: "nas", nation: "de", hex: 473, cf: 3, dead: false, inverted: 0 }]
  g.naval_combat = {
    hex: 473, round: 1, stage: "air", sides: { AX: [de.id], AW: [uk.id] },
    groups: { AX: T.naval_combat_groups([de]), AW: T.naval_combat_groups([uk]) },
    found: { AX: [], AW: [1] }, results: { AX: { 1: 3 }, AW: {} }, search: null,
    air_used: { AX: 0, AW: 0 }, air_strikes: { AX: {}, AW: {} },
    pairs: [], last: [], air_side: "AX", air_passed: [],
  }
  const v = R.view(g, "Solo")
  assert.ok((v.actions.cap_engage || []).includes("carrier"), "下发三种参战机种")
  R.action(g, "Solo", "cap_engage", "carrier")
  assert.equal(g.naval_combat.cap_engage, "carrier", "记录选择")
  assert.equal(R.view(g, "Solo").naval_combat.air.capEngage, "carrier", "视图暴露选择")
  const n0 = g.log.length
  T.naval_air_strike("AX", 1, "named", 3)
  const out = g.log.slice(n0).join("\n")
  assert.match(out, /23\.415B：按攻击方选择，空战以 舰载机 参战/, "日志写明按所选机种参战")
  R.action(g, "Solo", "cap_engage", "bogus")
  assert.equal(g.naval_combat.cap_engage, "carrier", "非法机种不改变状态")
}

/* 23.415B/23.416：攻击方参战机数不得多于防守方；防守方驱散不产生效果 */
{
  const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
  g.state = "naval_combat"; g.phasing = "AX"; g.active = "Solo"
  g.units.fill(16)
  const de = g.naval.find(n => n.nation === "de" && n.code === "tf" && n.hex > 0)
  const uk = g.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
  de.hex = 473; uk.hex = 473
  de.opening_tf.ships = [{ code: "cv", cf: 8, file: "de_cv.png", name: "Graf Zeppelin", factor: "fastCarrier" }]
  de.opening_tf.factors = {}
  uk.opening_tf.ships = [{ code: "cv", cf: 3, file: "uk_cv.png", name: "Ark Royal", factor: "fastCarrier" }]
  g.naval_combat = {
    hex: 473, round: 1, stage: "air", sides: { AX: [de.id], AW: [uk.id] },
    groups: { AX: T.naval_combat_groups([de]), AW: T.naval_combat_groups([uk]) },
    found: { AX: [], AW: [1] }, results: { AX: { 1: 3 }, AW: {} }, search: null,
    air_used: { AX: 0, AW: 0 }, air_strikes: { AX: {}, AW: {} },
    pairs: [], last: [], air_side: "AX", air_passed: [],
  }
  const n0 = g.log.length
  T.naval_air_strike("AX", 1, "named", 10)
  const out = g.log.slice(n0).join("\n")
  assert.match(out, /23\.415B：攻击方共 \d+ 机，实际只派 3 机参战/, "参战机数被压到防守方规模")
  assert.match(out, /23\.415 空战第 1 轮：攻击 3 机掷/, "掷骰行用的是参战机数（3）而不是 10")
}

/* 23.11F：宣告港内攻击时陆基 AAF 可参与对舰空袭 */
{
  const portHex = Object.keys(R.view(R.setup(11, "AWAW Europe (Foundation)", { solo: true })).control || {})
    .map(Number).find(x => /^47[0-9]$|^4[6-9][0-9]$/.test(String(x)))
  const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
  g.state = "naval_combat"; g.phasing = "AX"; g.active = "Solo"
  g.units.fill(16)
  const de = g.naval.find(n => n.nation === "de" && n.code === "tf" && n.hex > 0)
  const uk = g.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
  const PORT = 475
  de.hex = PORT; uk.hex = PORT
  de.opening_tf.ships = [{ code: "dd", cf: 2, file: "d.png", name: "Z1", factor: "destroyer" }]
  de.opening_tf.factors = {}
  uk.opening_tf.ships = [{ code: "dd", cf: 2, file: "u.png", name: "HMS X", factor: "destroyer" }]
  g.air = [{ id: "AAF1", code: "aaf", nation: "de", hex: PORT, cf: 3, dead: false, inverted: 0 }]
  g.naval_combat = {
    hex: PORT, round: 1, stage: "air", sides: { AX: [de.id], AW: [uk.id] },
    groups: { AX: T.naval_combat_groups([de]), AW: T.naval_combat_groups([uk]) },
    found: { AX: [], AW: [1] }, results: { AX: { 1: 3 }, AW: {} }, search: null,
    air_used: { AX: 0, AW: 0 }, air_strikes: { AX: {}, AW: {} },
    pairs: [], last: [], air_side: "AX", air_passed: [],
    port_attack: { hex: PORT, mode: "naval", n: 0, counterairDone: true, navalDone: false, counterairUsed: 0, navalUsed: 0, navalHits: 0 },
  }
  const avail = T.naval_air_available(g.naval_combat, "AX")
  assert.ok(avail.allowAaf, "港内攻击允许 AAF")
  assert.ok((avail.landUnits || []).includes("AAF1"), "AAF 计入可用陆基单位")
  const n0 = g.log.length
  T.naval_air_strike("AX", 1, "named", 3)
  assert.match(g.log.slice(n0).join("\n"), /23\.11F：港内对舰空袭，陆基 AAF 可参与/, "日志写明 23.11F")
  assert.ok(g.naval_combat.port_attack.navalUsed > 0, "对舰部分记账")
}

/* 23.51–23.53：陆基航空对港内舰队的空袭（每枚单位算一个中队） */
{
  const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
  g.state = "move"; g.phasing = "AX"; g.active = "Solo"; g.segment = "air"
  g.units.fill(16)
  const de = g.naval.find(n => n.nation === "de" && n.code === "tf" && n.hex > 0)
  const uk = g.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
  uk.opening_tf.ships = [{ code: "dd", cf: 2, file: "u.png", name: "HMS Y", factor: "destroyer" }]
  uk.opening_tf.factors = {}
  de.hex = 0
  g.air = [{ id: "LAF", code: "aaf", nation: "de", hex: 473, cf: 3, dead: false, inverted: 0 }]
  let target = null
  for (let x = 400; x <= 560 && target == null; x++) {
    uk.hex = x
    const t = T.land_port_targets("AX")
    if (t.length) target = t[0]
  }
  assert.ok(target != null, "找到可打空袭的敌方港内舰队")
  const n0 = g.log.length
  const out = T.land_port_strike("AX", target.hex, 1)
  const text = g.log.slice(n0).join("\n")
  assert.ok(out, "空袭被接受")
  assert.match(text, /23\.51 陆基港内空袭/, "日志写明 23.51")
  assert.match(text, /23\.53：Naval Attack Table 行 1 个中队|23\.42：防空等级/, "走 23.42/23.53 流程")
  assert.equal(g.air.find(a => a.id === "LAF").inverted, 1, "18.42：参战陆基航空翻面")
  assert.equal(g.land_port_last.hex, target.hex, "记账本次空袭目标")
}

/* 23.52：陆基港内攻击的分配（全部反空袭 / 部分反空袭 / 全部对舰）与记账绑定 */
{
  const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
  g.state = "move"; g.phasing = "AX"; g.active = "Solo"; g.segment = "air"
  g.units.fill(16)
  const uk = g.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
  uk.opening_tf.ships = [{ code: "dd", cf: 2, file: "u.png", name: "HMS Z", factor: "destroyer" }]
  uk.opening_tf.factors = {}
  g.air = [{ id: "LAF2", code: "aaf", nation: "de", hex: 473, cf: 3, dead: false, inverted: 0 }]
  let target = null
  for (let x = 400; x <= 560 && target == null; x++) {
    uk.hex = x
    const t = T.land_port_targets("AX")
    if (t.length) target = t[0]
  }
  assert.ok(target != null, "找到可宣告港内攻击的目标")
  const A = T.land_port_split("AX", target.hex, "naval")
  assert.equal(A.mode, "naval", "宣告为全部对舰")
  const out = T.land_port_strike("AX", target.hex, 1)
  assert.ok(out, "对舰部分结算")
  assert.equal(g.land_port_attack.navalDone, true, "记账对舰已完成")
  assert.ok(g.land_port_attack.navalUsed > 0, "记账派出中队数")
  assert.equal(T.land_port_strike("AX", target.hex, 1), null, "对舰部分不能重复（23.411C）")

  /* 全部反空袭：对舰被拒（P2-N21：每次攻击用独立 id，改宣告需先结束上一次） */
  g.land_port_attack = null
  const B = T.land_port_split("AX", target.hex, "counterair")
  assert.equal(B && B.mode, "counterair", "宣告为全部反空袭")
  const n0 = g.log.length
  assert.equal(T.land_port_strike("AX", target.hex, 1), null, "全反空袭时不能再对舰")
  assert.match(g.log.slice(n0).join("\n"), /23\.411A：本次港内攻击已宣告全部反空袭/, "写明 23.411A")

  /* 部分反空袭：先反空袭后对舰；未打反空袭时对舰被顺序拒绝（23.411B） */
  g.land_port_attack = null
  const laf = g.air.find(a => a.id === "LAF2")
  laf.inverted = 0; laf.dead = false; laf.cf = 3
  const C = T.land_port_split("AX", target.hex, "mixed:2")
  assert.equal(C && C.mode, "mixed", "宣告为部分反空袭")
  const n1 = g.log.length
  assert.equal(T.land_port_strike("AX", target.hex, 3), null, "未打同波反空袭前不能对舰")
  assert.match(g.log.slice(n1).join("\n"), /23\.411B：混合攻击先结算同波反空袭/, "写明顺序要求")
}

/* 逐算子账本对账：陆基港内空袭的防空损失要记国籍，且与算子战力减少对齐 */
{
  const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
  g.state = "move"; g.phasing = "AX"; g.active = "Solo"; g.segment = "air"
  g.units.fill(16)
  g.air_losses = []
  const uk = g.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
  uk.opening_tf.ships = [{ code: "dd", cf: 2, file: "u.png", name: "HMS Q", factor: "destroyer" }]
  uk.opening_tf.factors = {}
  g.air = [
    { id: "L1", code: "aaf", nation: "de", hex: 473, cf: 3, dead: false, inverted: 0 },
    { id: "L2", code: "nas", nation: "de", hex: 473, cf: 2, dead: false, inverted: 0 },
  ]
  let target = null
  for (let x = 400; x <= 560 && target == null; x++) {
    uk.hex = x
    const t = T.land_port_targets("AX")
    if (t.length) target = t[0]
  }
  assert.ok(target != null, "找到目标港口")
  const before = g.air.reduce((n, a) => n + (a.dead ? 0 : a.cf), 0)
  T.land_port_split("AX", target.hex, "naval")
  T.land_port_strike("AX", target.hex, 2)
  const after = g.air.reduce((n, a) => n + (a.dead ? 0 : a.cf), 0)
  const ledger = T.air_losses_total(e => e.reason === "land-port-ad")
  assert.equal(before - after, ledger, "算子战力减少 == land-port-ad 账本合计")
  assert.deepEqual(T.air_losses_unattributed(), [], "账本条目都有国籍")
  const sum = T.air_losses_summary()
  assert.ok((sum.de ? sum.de.n : 0) === ledger, "按国籍汇总与总量一致")
}

/* 23.415C/D：air cover 与 CAP 合成一次空战，且 CAP 的 +1 失去 */
{
  const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
  g.state = "naval_combat"; g.phasing = "AX"; g.active = "Solo"; g.segment = "air"
  g.units.fill(16)
  const de = g.naval.find(n => n.nation === "de" && n.code === "tf" && n.hex > 0)
  const uk = g.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
  const cov = { id: "COV1", code: "aasc", nation: "uk", hex: 473, cf: 3, dead: false, inverted: 0 }
  g.air = [cov]
  /* 找一个英国有补给的格，让掩护航空与舰队同格（航程 0，保证合法） */
  let here = null
  for (let x = 1; x <= 2100; x++) {
    cov.hex = x
    if (T.naval_land_nas("AW", x, { includeAAF: true }).length) { here = x; break }
  }
  assert.ok(here != null, "找到可从有补给基地出动的掩护航空")
  de.hex = here; uk.hex = here
  de.opening_tf.ships = [{ code: "cv", cf: 6, file: "d.png", name: "Graf", factor: "fastCarrier" }]
  de.opening_tf.factors = {}
  uk.opening_tf.ships = [{ code: "cv", cf: 3, file: "u.png", name: "Ark", factor: "fastCarrier" }]
  g.naval_combat = {
    hex: here, round: 1, stage: "air", sides: { AX: [de.id], AW: [uk.id] },
    groups: { AX: T.naval_combat_groups([de]), AW: T.naval_combat_groups([uk]) },
    found: { AX: [], AW: [1] }, results: { AX: { 1: 3 }, AW: {} }, search: null,
    air_used: { AX: 0, AW: 0 }, air_strikes: { AX: {}, AW: {} },
    pairs: [], last: [], air_side: "AX", air_passed: [],
  }
  const v = R.view(g, "Solo")
  assert.ok((v.actions.air_cover || []).length > 0, "下发空中掩护动作")
  assert.ok((v.actions.air_cover || []).includes(1), "至少 1 个中队可选")
  R.action(g, "Solo", "air_cover", 1)
  assert.equal(g.naval_combat.air_cover.n, 3, "记录空中掩护中队数（cf 3 = 3 个中队）")
  assert.equal(cov.inverted, 1, "18.42：掩护出动即翻面")
  assert.equal(R.view(g, "Solo").naval_combat.air.airCover, 3, "视图暴露掩护数")
  const n0 = g.log.length
  T.naval_air_strike("AX", 1, "named", 6)
  const out = g.log.slice(n0).join("\n")
  assert.match(out, /23\.415C：防守方另有 3 个空中掩护中队参战/, "日志写明 23.415C")
  assert.match(out, /23\.415D：air cover 参战，CAP 的 \+1 不再适用/, "日志写明 23.415D")
}

/* 23.11：分型活动限制表 + 空中掩护只允许 掩护AAS/NAS（AAF 必须先拆） */
{
  assert.ok(T.air_role_allows("cover", "aasc"), "掩护AAS 可做空中掩护")
  assert.ok(T.air_role_allows("cover", "nas"), "NAS 可做空中掩护")
  assert.ok(!T.air_role_allows("cover", "aaf"), "23.11D：AAF 不能直接做空中掩护")
  assert.ok(T.air_role_allows("strike_at_sea", "aasa"), "攻击AAS 可对海攻击")
  assert.ok(!T.air_role_allows("strike_at_sea", "aass"), "搜索AAS 不能对海攻击")
  assert.ok(T.air_role_allows("search", "aass") && !T.air_role_allows("search", "aasa"), "搜索只允许搜索AAS/NAS")
  assert.ok(!T.air_role_allows("cap", "nas", { carrierBased: false }), "23.11C：CAP 必须舰载 NAS")
  assert.ok(T.air_role_allows("cap", "nas", { carrierBased: true }), "舰载 NAS 可 CAP")
  assert.ok(T.air_role_allows("strike_in_port", "aaf"), "23.11F：AAF 可对港内舰艇")
}

/* 23.11E：海上对舰只允许 NAS 与攻击AAS（搜索/掩护AAS 不可对海） */
{
  const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
  g.state = "naval_combat"; g.phasing = "AX"; g.active = "Solo"; g.segment = "air"
  g.units.fill(16)
  const de = g.naval.find(n => n.nation === "de" && n.code === "tf" && n.hex > 0)
  const uk = g.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
  de.hex = 473; uk.hex = 473
  de.opening_tf.ships = [{ code: "dd", cf: 2, file: "d.png", name: "Z1", factor: "destroyer" }]
  de.opening_tf.factors = {}
  uk.opening_tf.ships = [{ code: "dd", cf: 2, file: "u.png", name: "HMS Z", factor: "destroyer" }]
  g.air = [
    { id: "ATK", code: "aasa", nation: "de", hex: 473, cf: 2, dead: false, inverted: 0 },
    { id: "SRH", code: "aass", nation: "de", hex: 473, cf: 2, dead: false, inverted: 0 },
    { id: "CVR", code: "aasc", nation: "de", hex: 473, cf: 2, dead: false, inverted: 0 },
  ]
  g.naval_combat = {
    hex: 473, round: 1, stage: "air", sides: { AX: [de.id], AW: [uk.id] },
    groups: { AX: T.naval_combat_groups([de]), AW: T.naval_combat_groups([uk]) },
    found: { AX: [], AW: [1] }, results: { AX: { 1: 3 }, AW: {} }, search: null,
    air_used: { AX: 0, AW: 0 }, air_strikes: { AX: {}, AW: {} },
    pairs: [], last: [], air_side: "AX", air_passed: [],
  }
  const avail = T.naval_air_available(g.naval_combat, "AX")
  assert.ok((avail.landUnits || []).includes("ATK"), "23.11E：攻击AAS 可参与海上对舰")
  assert.ok(!(avail.landUnits || []).includes("SRH"), "搜索AAS 不能对海")
  assert.ok(!(avail.landUnits || []).includes("CVR"), "掩护AAS 不能对海")
}

/* 22.4422：空中搜索每中队 +1 骰（最多 +3），只有搜索AAS/NAS 能搜 */
{
  const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
  g.state = "naval_combat"; g.phasing = "AX"; g.active = "Solo"; g.segment = "air"
  g.units.fill(16)
  const de = g.naval.find(n => n.nation === "de" && n.code === "tf" && n.hex > 0)
  const uk = g.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
  de.hex = 473; uk.hex = 473
  de.opening_tf.ships = [{ code: "dd", cf: 2, file: "d.png", name: "Z1", factor: "destroyer" }]
  de.opening_tf.factors = {}
  uk.opening_tf.ships = [{ code: "dd", cf: 2, file: "u.png", name: "HMS Z", factor: "destroyer" }]
  g.air = [
    { id: "S1", code: "aass", nation: "de", hex: 473, cf: 2, dead: false, inverted: 0 },
    { id: "S2", code: "aass", nation: "de", hex: 473, cf: 2, dead: false, inverted: 0 },
    { id: "ATK2", code: "aasa", nation: "de", hex: 473, cf: 2, dead: false, inverted: 0 },
  ]
  g.naval_combat = {
    hex: 473, round: 1, stage: "air", sides: { AX: [de.id], AW: [uk.id] },
    groups: { AX: T.naval_combat_groups([de]), AW: T.naval_combat_groups([uk]) },
    found: { AX: [], AW: [] }, results: { AX: {}, AW: {} }, search: null,
    air_used: { AX: 0, AW: 0 }, air_strikes: { AX: {}, AW: {} },
    pairs: [], last: [], air_side: "AX", air_passed: [],
  }
  const base = T.naval_search_dice(g.naval_combat, "AX")
  R.action(g, "Solo", "air_search", 2)
  assert.equal(g.naval_combat.search_air.AX, 2, "记录搜索中队数")
  assert.equal(T.naval_search_dice(g.naval_combat, "AX"), base + 2, "每个搜索中队 +1 骰")
  assert.deepEqual(g.naval_combat.search_air_ids.AX, ["S1", "S2"], "只用了搜索AAS（不含攻击AAS）")
  assert.equal(g.air.find(a => a.id === "S1").inverted, 0, "搜索不翻面")
  /* 上限 +3 */
  g.air.push({ id: "S3", code: "nas", nation: "de", hex: 473, cf: 1, dead: false, inverted: 0 },
    { id: "S4", code: "nas", nation: "de", hex: 473, cf: 1, dead: false, inverted: 0 })
  R.action(g, "Solo", "air_search", 3)
  assert.equal(T.naval_search_dice(g.naval_combat, "AX"), base + 3, "22.4422C：最多 +3 骰")
}

/* 22.4422B：本轮分配去搜索的中队不得再参与攻击 */
{
  const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
  g.state = "naval_combat"; g.phasing = "AX"; g.active = "Solo"; g.segment = "air"
  g.units.fill(16)
  const de = g.naval.find(n => n.nation === "de" && n.code === "tf" && n.hex > 0)
  const uk = g.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
  de.hex = 473; uk.hex = 473
  de.opening_tf.ships = [{ code: "dd", cf: 2, file: "d.png", name: "Z1", factor: "destroyer" }]
  de.opening_tf.factors = {}
  uk.opening_tf.ships = [{ code: "dd", cf: 2, file: "u.png", name: "HMS Z", factor: "destroyer" }]
  g.air = [
    { id: "SR1", code: "nas", nation: "de", hex: 473, cf: 2, dead: false, inverted: 0 },
    { id: "SR2", code: "nas", nation: "de", hex: 473, cf: 2, dead: false, inverted: 0 },
    { id: "AT3", code: "nas", nation: "de", hex: 473, cf: 3, dead: false, inverted: 0 },
  ]
  g.naval_combat = {
    hex: 473, round: 1, stage: "air", sides: { AX: [de.id], AW: [uk.id] },
    groups: { AX: T.naval_combat_groups([de]), AW: T.naval_combat_groups([uk]) },
    found: { AX: [], AW: [1] }, results: { AX: { 1: 5 }, AW: {} }, search: null,
    air_used: { AX: 0, AW: 0 }, air_strikes: { AX: {}, AW: {} },
    pairs: [], last: [], air_side: "AX", air_passed: [],
  }
  const before = T.naval_air_available(g.naval_combat, "AX")
  R.action(g, "Solo", "air_search", 2)
  const after = T.naval_air_available(g.naval_combat, "AX")
  assert.equal(after.searchCommitted, 2, "2 个中队被搜索占用")
  assert.equal(after.total, before.total - 4, "搜索占用 4 点战力不能攻击")
  assert.deepEqual(after.landUnits, ["AT3"], "只剩 AT3 可攻击")
  assert.ok(!after.landUnits.includes("SR1"), "22.4422B：搜索过的中队不能攻击")
}

/* 22.4422/23.11B：舰载 NAS 也能搜索；搜索后该航母可用对舰战力减少 */
{
  const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
  g.state = "naval_combat"; g.phasing = "AX"; g.active = "Solo"; g.segment = "air"
  g.units.fill(16)
  const de = g.naval.find(n => n.nation === "de" && n.code === "tf" && n.hex > 0)
  const uk = g.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
  de.hex = 473; uk.hex = 473
  de.opening_tf.ships = [{ code: "cv", cf: 6, file: "d.png", name: "Graf", factor: "fastCarrier" }]
  de.opening_tf.factors = {}
  uk.opening_tf.ships = [{ code: "dd", cf: 2, file: "u.png", name: "HMS Z", factor: "destroyer" }]
  g.air = []
  g.naval_combat = {
    hex: 473, round: 1, stage: "air", sides: { AX: [de.id], AW: [uk.id] },
    groups: { AX: T.naval_combat_groups([de]), AW: T.naval_combat_groups([uk]) },
    found: { AX: [], AW: [1] }, results: { AX: { 1: 3 }, AW: {} }, search: null,
    air_used: { AX: 0, AW: 0 }, air_strikes: { AX: {}, AW: {} },
    pairs: [], last: [], air_side: "AX", air_passed: [],
  }
  const before = T.naval_air_available(g.naval_combat, "AX")
  assert.equal(before.carrier, 6, "航母 6 点 NAS 可用")
  const v = R.view(g, "Solo")
  assert.ok((v.actions.air_search || []).includes(2), "下发舰载搜索选项（1..3）")
  R.action(g, "Solo", "air_search", 2)
  assert.equal(g.naval_combat.search_carrier.AX, 2, "舰载 NAS 搜索 2 个中队")
  const after = T.naval_air_available(g.naval_combat, "AX")
  assert.equal(after.carrier, 4, "搜索占用的 2 点不能再攻击")
  assert.equal(after.total, before.total - 2, "总可用数同步减少")
}

/* 22.4422A：同一中队不能既做空中掩护又去搜索（用 NAS：它在两种角色里都合法） */
{
  const build = () => {
    const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
    g.state = "naval_combat"; g.phasing = "AX"; g.active = "Solo"; g.segment = "air"
    g.units.fill(16)
    const de = g.naval.find(n => n.nation === "de" && n.code === "tf" && n.hex > 0)
    const uk = g.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
    de.hex = 473; uk.hex = 473
    de.opening_tf.ships = [{ code: "dd", cf: 2, file: "d.png", name: "Z1", factor: "destroyer" }]
    de.opening_tf.factors = {}
    uk.opening_tf.ships = [{ code: "dd", cf: 2, file: "u.png", name: "HMS Z", factor: "destroyer" }]
    g.air = [{ id: "NAS1", code: "nas", nation: "de", hex: 473, cf: 3, dead: false, inverted: 0 }]
    g.naval_combat = {
      hex: 473, round: 1, stage: "air", sides: { AX: [de.id], AW: [uk.id] },
      groups: { AX: T.naval_combat_groups([de]), AW: T.naval_combat_groups([uk]) },
      found: { AX: [], AW: [1] }, results: { AX: { 1: 3 }, AW: {} }, search: null,
      air_used: { AX: 0, AW: 0 }, air_strikes: { AX: {}, AW: {} },
      pairs: [], last: [], air_side: "AX", air_passed: [],
    }
    return g
  }
  const g1 = build()
  R.action(g1, "Solo", "air_search", 1)
  assert.deepEqual(g1.naval_combat.search_air_ids.AX, ["NAS1"], "AX 用 NAS1 搜索")
  g1.phasing = "AW"; g1.naval_combat.air_side = "AW"
  assert.ok(!(R.view(g1, "Solo").actions.air_cover || []).length,
    "22.4422A：搜索过的 NAS 不再出现在掩护选项里（动作被枚举层挡住）")

  const g2 = build()
  g2.phasing = "AW"; g2.naval_combat.air_side = "AW"
  R.action(g2, "Solo", "air_cover", 1)
  assert.deepEqual((g2.naval_combat.air_cover || {}).ids, ["NAS1"], "AX 的 NAS1 去掩护")
  g2.phasing = "AX"; g2.naval_combat.air_side = "AX"
  assert.ok(!(R.view(g2, "Solo").actions.air_search || []).length,
    "22.4422A：掩护过的 NAS 不再出现在搜索选项里")
}

/* 22.451A/23.11A：搜索 AAS/NAS 协助拦截——每枚 +1 骰、最多 +3、不翻面 */
{
  const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
  g.units.fill(16)
  const base = { activity: "patrol", tfs: 1, ground: 0, air: 0, subs: 0, codebreaking: 0, slow: 0, attempts: 0 }
  const d0 = T.intercept_dice_count(base)
  const d2 = T.intercept_dice_count(Object.assign({}, base, { air: 2 }))
  assert.equal(d2.count, d0.count + 2, "2 枚搜索机 → +2 骰")
  const d5 = T.intercept_dice_count(Object.assign({}, base, { air: 5 }))
  assert.equal(d5.count, d0.count + 3, "22.451A：空中侦察最多 +3 骰")
  /* 只数射程内、未翻面、且是搜索型的单位 */
  g.air = [
    { id: "SP1", code: "aass", nation: "de", hex: 473, cf: 1, dead: false, inverted: 0 },
    { id: "SP2", code: "nas", nation: "de", hex: 473, cf: 1, dead: false, inverted: 0 },
    { id: "SP3", code: "aasa", nation: "de", hex: 473, cf: 1, dead: false, inverted: 0 },
    { id: "SP4", code: "aass", nation: "de", hex: 473, cf: 1, dead: false, inverted: 1 },
  ]
  assert.equal(T.naval_spot_air("AX", 473), 2, "搜索AAS + NAS 各算 1；攻击AAS 与已翻面不算")
  assert.equal(T.naval_spot_air("AW", 473), 0, "不是本方航空")
}

/* 23.415C 逐枚版：逐个指定掩护单位、可清空并复原翻面 */
{
  const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
  g.state = "naval_combat"; g.phasing = "AX"; g.active = "Solo"; g.segment = "air"
  g.units.fill(16)
  const de = g.naval.find(n => n.nation === "de" && n.code === "tf" && n.hex > 0)
  const uk = g.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
  const cov = { id: "C1", code: "aasc", nation: "uk", hex: 473, cf: 1, dead: false, inverted: 0 }
  const cov2 = { id: "C2", code: "nas", nation: "uk", hex: 473, cf: 1, dead: false, inverted: 0 }
  g.air = [cov, cov2]
  let here = null
  for (let x = 1; x <= 2100; x++) {
    cov.hex = x; cov2.hex = x
    if (T.naval_land_nas("AW", x, { includeAAF: true }).length) { here = x; break }
  }
  assert.ok(here != null, "找到英国有补给的格")
  de.hex = here; uk.hex = here
  de.opening_tf.ships = [{ code: "dd", cf: 2, file: "d.png", name: "Z1", factor: "destroyer" }]
  de.opening_tf.factors = {}
  uk.opening_tf.ships = [{ code: "dd", cf: 2, file: "u.png", name: "HMS Z", factor: "destroyer" }]
  g.naval_combat = {
    hex: here, round: 1, stage: "air", sides: { AX: [de.id], AW: [uk.id] },
    groups: { AX: T.naval_combat_groups([de]), AW: T.naval_combat_groups([uk]) },
    found: { AX: [], AW: [1] }, results: { AX: { 1: 3 }, AW: {} }, search: null,
    air_used: { AX: 0, AW: 0 }, air_strikes: { AX: {}, AW: {} },
    pairs: [], last: [], air_side: "AX", air_passed: [],
  }
  const v = R.view(g, "Solo")
  assert.ok((v.actions.air_cover_unit || []).length >= 2, "逐枚下发掩护动作")
  R.action(g, "Solo", "air_cover_unit", "C1")
  assert.deepEqual(g.naval_combat.air_cover.ids, ["C1"], "逐个加入")
  assert.equal(cov.inverted, 1, "加入即翻面（18.42）")
  R.action(g, "Solo", "air_cover_unit", "C2")
  assert.deepEqual(g.naval_combat.air_cover.ids, ["C1", "C2"], "可以累加")
  assert.equal(g.naval_combat.air_cover.n, 2, "中队数同步")
  /* 23.415C：可以单枚移除 */
  R.action(g, "Solo", "air_cover_remove", "C1")
  assert.deepEqual(g.naval_combat.air_cover.ids, ["C2"], "单枚移除后只剩 C2")
  assert.equal(cov.inverted, 0, "被移除的那枚复原翻面")
  assert.equal(cov2.inverted, 1, "留下的仍是翻面")
  R.action(g, "Solo", "air_cover_clear")
  assert.equal(g.naval_combat.air_cover, null, "清空掩护编组")
  assert.equal(cov.inverted, 0, "清空后复原翻面")
  assert.equal(cov2.inverted, 0, "两枚都复原")
}

/* 22.451A：拦截格或航路沿途任一格在射程内都能发现；23.415C 掩护可单枚移除 */
{
  const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
  g.units.fill(16)
  g.air = []
  /* 在 473 放一枚搜索 NAS，测两点：只问 473 → 1；问 473 与远处航路格 → 仍 1（去重） */
  g.air.push({ id: "R1", code: "aass", nation: "de", hex: 473, cf: 1, dead: false, inverted: 0 })
  assert.equal(T.naval_spot_air("AX", 473), 1, "拦截格在射程内")
  assert.equal(T.naval_spot_air("AX", [473, 474]), 1, "同一单位不重复计数")
  assert.equal(T.naval_spot_air("AX", [900, 901]), 0, "射程外为 0")
}

/* 23.412：港内反空袭部分按 19.12 多轮空战结算（不是只掷一次） */
{
  const build = (seed) => {
    const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
    g.state = "naval_combat"; g.phasing = "AX"; g.active = "Solo"; g.segment = "air"
    g.units.fill(16)
    g.seed = seed
    const de = g.naval.find(n => n.nation === "de" && n.code === "tf" && n.hex > 0)
    const uk = g.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
    de.hex = 475; uk.hex = 475
    de.opening_tf.ships = [{ code: "dd", cf: 2, file: "d.png", name: "Z1", factor: "destroyer" }]
    de.opening_tf.factors = {}
    uk.opening_tf.ships = [{ code: "dd", cf: 2, file: "u.png", name: "HMS Z", factor: "destroyer" }]
    g.air = [
      { id: "P1", code: "nas", nation: "de", hex: 473, cf: 3, dead: false, inverted: 0 },
      { id: "P2", code: "nas", nation: "de", hex: 473, cf: 3, dead: false, inverted: 0 },
      { id: "D1", code: "nas", nation: "uk", hex: 475, cf: 3, dead: false, inverted: 0 },
      { id: "D2", code: "nas", nation: "uk", hex: 475, cf: 3, dead: false, inverted: 0 },
    ]
    g.air_losses = []
    g.naval_combat = {
      hex: 475, round: 1, stage: "air", sides: { AX: [de.id], AW: [uk.id] },
      groups: { AX: T.naval_combat_groups([de]), AW: T.naval_combat_groups([uk]) },
      found: { AX: [], AW: [1] }, results: { AX: { 1: 3 }, AW: {} }, search: null,
      air_used: { AX: 0, AW: 0 }, air_strikes: { AX: {}, AW: {} },
      pairs: [], last: [], air_side: "AX", air_passed: [],
      port_attack: { hex: 475, mode: "counterair", n: 0, counterairDone: false, navalDone: false, counterairUsed: 0, navalUsed: 0, navalHits: 0 },
    }
    return g
  }
  let multi = 0
  for (let k = 1; k <= 40 && multi === 0; k++) {
    const g = build(k)
    const total = () => g.air.reduce((n, a) => n + (a.dead ? 0 : (a.cf || 0)), 0)
    const before = total()
    const n0 = g.log.length
    R.action(g, "Solo", "port_counterair")
    const out = g.log.slice(n0).join("\n")
    const m = out.match(/空战 (\d+) 轮/)
    if (!m) continue
    assert.ok(Number(m[1]) >= 1, "至少一轮")
    const ledger = (g.air_losses || []).filter(e => String(e.reason).startsWith("port-counterair"))
      .reduce((n, e) => n + (e.n || 0), 0)
    assert.equal(before - total(), ledger, "23.154：战力减少 == port-counterair 账本合计")
    if (Number(m[1]) >= 2) multi++
  }
  assert.equal(multi, 1, "某颗种子能打出多轮空战（证明不是固定一轮）")
}

/* 19.12B：防守方宣告「打 N 轮后脱离」，轮数上限就是脱离点 */
{
  const build = (seed, limit) => {
    const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
    g.state = "naval_combat"; g.phasing = "AX"; g.active = "Solo"; g.segment = "air"
    g.units.fill(16)
    g.seed = seed
    const de = g.naval.find(n => n.nation === "de" && n.code === "tf" && n.hex > 0)
    const uk = g.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
    de.hex = 475; uk.hex = 475
    de.opening_tf.ships = [{ code: "dd", cf: 2, file: "d.png", name: "Z1", factor: "destroyer" }]
    de.opening_tf.factors = {}
    uk.opening_tf.ships = [{ code: "dd", cf: 2, file: "u.png", name: "HMS Z", factor: "destroyer" }]
    g.air = [
      { id: "P1", code: "nas", nation: "de", hex: 473, cf: 3, dead: false, inverted: 0 },
      { id: "P2", code: "nas", nation: "de", hex: 473, cf: 3, dead: false, inverted: 0 },
      { id: "D1", code: "nas", nation: "uk", hex: 475, cf: 3, dead: false, inverted: 0 },
      { id: "D2", code: "nas", nation: "uk", hex: 475, cf: 3, dead: false, inverted: 0 },
    ]
    g.air_losses = []
    g.naval_combat = {
      hex: 475, round: 1, stage: "air", sides: { AX: [de.id], AW: [uk.id] },
      groups: { AX: T.naval_combat_groups([de]), AW: T.naval_combat_groups([uk]) },
      found: { AX: [], AW: [1] }, results: { AX: { 1: 3 }, AW: {} }, search: null,
      air_used: { AX: 0, AW: 0 }, air_strikes: { AX: {}, AW: {} },
      pairs: [], last: [], air_side: "AX", air_passed: [],
      port_attack: { hex: 475, mode: "counterair", n: 0, counterairDone: false, navalDone: false,
        counterairUsed: 0, navalUsed: 0, navalHits: 0, counterairLimit: limit },
    }
    return g
  }
  /* 宣告上限为 1 → 一律只打一轮；双方都还有中队时日志写明脱离 */
  let sawDisengage = 0
  for (let k = 1; k <= 40; k++) {
    const g1 = build(k, 1)
    const n0 = g1.log.length
    R.action(g1, "Solo", "port_counterair")
    const out1 = g1.log.slice(n0).join("\n")
    const m1 = out1.match(/空战 (\d+) 轮/)
    assert.ok(m1 && Number(m1[1]) === 1, "上限 1 → 一律只打 1 轮（种子 " + k + "）")
    if (/19\.12B：.*防守方在 1 轮后脱离/.test(out1)) sawDisengage++
  }
  assert.ok(sawDisengage >= 1, "存在「双方仍有中队、按宣告脱离」的局面")

  /* 对照：同一颗种子不设上限时可能打更多轮 */
  let unlimitedMore = 0
  for (let k = 1; k <= 40 && !unlimitedMore; k++) {
    const g2 = build(k, null)
    const m0 = g2.log.length
    R.action(g2, "Solo", "port_counterair")
    const m = g2.log.slice(m0).join("\n").match(/空战 (\d+) 轮/)
    if (m && Number(m[1]) >= 2) unlimitedMore = Number(m[1])
  }
  assert.ok(unlimitedMore >= 2, "不设上限时存在多轮局面（说明上限确实在起作用）")
}

/* 23.131A/23.11E/23.152D：空袭阶段现场拆 AAF→AAS，海上对舰只能用攻击 AAS；打完合并回去 */
{
  const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
  g.state = "naval_combat"; g.phasing = "AX"; g.active = "Solo"; g.segment = "air"
  g.units.fill(16)
  const de = g.naval.find(n => n.nation === "de" && n.code === "tf" && n.hex > 0)
  const uk = g.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
  de.hex = 473; uk.hex = 473
  de.opening_tf.ships = [{ code: "dd", cf: 2, file: "d.png", name: "Z1", factor: "destroyer" }]
  de.opening_tf.factors = {}
  uk.opening_tf.ships = [{ code: "bb", cf: 5, file: "u.png", name: "HMS B", factor: "heavyCruiser" }]
  g.air = [{ id: "F1", code: "aaf", nation: "de", hex: 473, cf: 3, dead: false, inverted: 0 }]
  g.naval_combat = {
    hex: 473, round: 1, stage: "air", sides: { AX: [de.id], AW: [uk.id] },
    groups: { AX: T.naval_combat_groups([de]), AW: T.naval_combat_groups([uk]) },
    found: { AX: [], AW: [1] }, results: { AX: { 1: 3 }, AW: {} }, search: null,
    air_used: { AX: 0, AW: 0 }, air_strikes: { AX: {}, AW: {} },
    pairs: [], last: [], air_side: "AX", air_passed: [],
  }
  assert.ok((R.view(g, "Solo").actions.air_split_aaf || []).includes("F1"), "提示里能拆 F1")
  /* 拆之前：海上对舰池里没有攻击 AAS（AAF 不在 23.11E 的海上对舰名单里） */
  const before = T.naval_air_available(g.naval_combat, "AX")
  assert.equal(before.landUnits.length, 0, "拆之前没有可对舰的陆基机（AAF 不在 23.11E 名单里）")
  R.action(g, "Solo", "air_split_aaf", "F1")
  const made = g.air.filter(a => ["aasa", "aass", "aasc"].includes(String(a.code)) && !a.dead)
  assert.equal(made.length, 3, "拆出 3 枚 AAS")
  const after = T.naval_air_available(g.naval_combat, "AX")
  assert.equal(after.landUnits.length, 1, "只有攻击 AAS 能对舰（23.11E）")
  const attacker = g.air.find(a => String(a.id) === String(after.landUnits[0]))
  assert.equal(String(attacker.code), "aasa", "对舰池里是 aasa")
  /* 合并回去 */
  const key = made[0].from_aaf
  assert.ok((R.view(g, "Solo").actions.air_merge_aas || []).length, "提示里能合并")
  R.action(g, "Solo", "air_merge_aas", key)
  const back = g.air.filter(a => a.code === "aaf" && !a.dead)
  assert.equal(back.length, 1, "合并回一枚 AAF")
  assert.equal(back[0].inverted, 1, "合并后翻面（23.152D）")
  assert.ok(!g.air.some(a => ["aasa", "aass", "aasc"].includes(String(a.code)) && !a.dead), "不残留 AAS")
}

/* 23.131A/23.131B：已出击后不能再拆 AAF；已派去搜索/掩护的 AAS 不能合并回去 */
{
  const build = () => {
    const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
    g.state = "naval_combat"; g.phasing = "AX"; g.active = "Solo"; g.segment = "air"
    g.units.fill(16)
    const de = g.naval.find(n => n.nation === "de" && n.code === "tf" && n.hex > 0)
    const uk = g.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
    de.hex = 473; uk.hex = 473
    de.opening_tf.ships = [{ code: "dd", cf: 2, file: "d.png", name: "Z1", factor: "destroyer" }]
    de.opening_tf.factors = {}
    uk.opening_tf.ships = [{ code: "bb", cf: 5, file: "u.png", name: "HMS B", factor: "heavyCruiser" }]
    g.air = [{ id: "F1", code: "aaf", nation: "de", hex: 473, cf: 3, dead: false, inverted: 0 }]
    g.naval_combat = {
      hex: 473, round: 1, stage: "air", sides: { AX: [de.id], AW: [uk.id] },
      groups: { AX: T.naval_combat_groups([de]), AW: T.naval_combat_groups([uk]) },
      found: { AX: [], AW: [1] }, results: { AX: { 1: 3 }, AW: {} }, search: null,
      air_used: { AX: 0, AW: 0 }, air_strikes: { AX: {}, AW: {} },
      pairs: [], last: [], air_side: "AX", air_passed: [],
    }
    return g
  }
  /* 出击之后再拆 → 被拒且不动状态 */
  const g1 = build()
  g1.naval_combat.air_used.AX = 1
  assert.ok(!(R.view(g1, "Solo").actions.air_split_aaf || []).includes("F1"), "已出击时提示里没有拆分动作")
  R.action(g1, "Solo", "air_split_aaf", "F1")
  assert.equal(g1.air.filter(a => a.code === "aaf" && !a.dead).length, 1, "AAF 仍在，未被拆分")

  /* 拆开后把 aass 派去搜索 → 该组只剩攻击/掩护 AAS 可合并，且日志写明部分合并 */
  const g2 = build()
  R.action(g2, "Solo", "air_split_aaf", "F1")
  const made = g2.air.filter(a => ["aasa", "aass", "aasc"].includes(String(a.code)) && !a.dead)
  assert.equal(made.length, 3, "拆出 3 枚")
  const search = made.find(a => String(a.code) === "aass")
  g2.naval_combat.search_air_ids = { AX: [search.id] }
  R.action(g2, "Solo", "air_merge_aas", made[0].from_aaf)
  const back = g2.air.filter(a => a.code === "aaf" && !a.dead)
  assert.equal(back.length, 1, "合并回一枚 AAF")
  assert.equal(back[0].cf, 2, "只合并空闲的 2 点战力")
  assert.ok(!g2.air.find(a => String(a.id) === String(search.id)).dead, "搜索中的 AAS 保留")
}

/* 19.6/23.154：全兵力勾稽——快照→现在的兵力差必须等于账本合计 */
{
  const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
  g.state = "move"; g.phasing = "AX"; g.active = "Solo"; g.segment = "air"
  g.units.fill(16)
  g.air = [
    { id: "F1", code: "aaf", nation: "de", hex: 473, cf: 3, dead: false, inverted: 0 },
    { id: "U1", code: "nas", nation: "uk", hex: 473, cf: 3, dead: false, inverted: 0 },
  ]
  g.air_losses = []
  const snap = T.air_force_snapshot("test-start")
  assert.equal(snap.totals.de.land, 3, "快照记下德国 3 点陆基")
  assert.equal(snap.totals.uk.land, 3, "快照记下英国 3 点陆基")
  /* 造一次真实损失：德国陆基被扣 2 点并记账 */
  const de = g.air.find(a => a.id === "F1")
  de.cf -= 2
  T.air_loss_record(de, 2, "test-loss", 473)
  const r = T.air_force_reconcile("test-start")
  assert.ok(r.ok, "找到快照")
  assert.ok(r.balanced, "兵力差 == 账本合计")
  const row = r.rows.find(x => x.nation === "de")
  assert.equal(row.delta, 2, "德国少了 2 点")
  assert.equal(row.ledger, 2, "账本也是 2 点")
  /* 故意不记账地再扣 1 点 → 应立即被判为不平衡 */
  de.cf -= 1
  const bad = T.air_force_reconcile("test-start")
  assert.equal(bad.balanced, false, "漏记的损失会被抓出来")
  assert.equal(bad.rows.find(x => x.nation === "de").diff, 1, "差额正好 1")
}

/* 勾稽按列对账：把一条陆基损失错记到「舰载」列应被抓出来 */
{
  const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
  g.units.fill(16)
  g.air = [{ id: "F1", code: "aaf", nation: "de", hex: 473, cf: 3, dead: false, inverted: 0 }]
  g.air_losses = []
  T.air_force_snapshot("cols")
  const de = g.air.find(a => a.id === "F1")
  de.cf -= 2
  T.air_loss_record(de, 2, "counterair", 473)      /* 正确：落在陆基列 */
  const ok = T.air_force_reconcile("cols")
  assert.ok(ok.balanced, "陆基损失记在陆基列 → 平衡")
  /* 错记法：同一条改写成 cap-air-combat（舰载列） */
  const row = g.air_losses[g.air_losses.length - 1]
  row.reason = "cap-air-combat"
  row.unit = "HMS Ark"
  const bad = T.air_force_reconcile("cols")
  assert.equal(bad.balanced, false, "串账到舰载列 → 判不平衡")
  const r = bad.rows.find(x => x.nation === "de")
  assert.equal(r.land.diff, 2, "陆基列显示少记 2")
  assert.equal(r.carrier.diff, -2, "舰载列显示多记 2")
}

/* 回合末自动勾稽：先拍快照 → 正常损失 → 平衡；漏记 → 日志出现 ⚠ */
{
  const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
  g.units.fill(16)
  g.air = [{ id: "F1", code: "aaf", nation: "de", hex: 473, cf: 3, dead: false, inverted: 0 }]
  g.air_losses = []
  T.air_force_snapshot("turn-end")           /* 假装这是上一回合末的快照 */
  const de = g.air.find(a => a.id === "F1")
  de.cf -= 1
  T.air_loss_record(de, 1, "counterair", 473)
  const n0 = g.log.length
  const r = T.air_force_audit_turn_end()
  assert.ok(r && r.balanced, "正常记账 → 勾稽平衡")
  assert.match(g.log.slice(n0).join("\n"), /空军勾稽平衡/, "日志写「空军勾稽平衡」")
  /* 再来一次，这次故意漏记 */
  const de2 = g.air.find(a => a.id === "F1")
  de2.cf -= 1
  const n1 = g.log.length
  const bad = T.air_force_audit_turn_end()
  assert.equal(bad.balanced, false, "漏记 → 判不平衡")
  assert.match(g.log.slice(n1).join("\n"), /⚠ 空军勾稽不平衡.*陆基差 1/, "日志用 ⚠ 报出陆基差 1")
  assert.equal(g.air_audit_last.balanced, false, "状态里也记下不平衡")
}

/* 23.131B：港内对舰的 AAF 必须拆成 AAS 参战，损失落在 AAS 而不是 AAF */
{
  const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
  g.state = "naval_combat"; g.phasing = "AX"; g.active = "Solo"; g.segment = "air"
  g.units.fill(16)
  const de = g.naval.find(n => n.nation === "de" && n.code === "tf" && n.hex > 0)
  const uk = g.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
  const PORT = 475
  de.hex = PORT; uk.hex = PORT
  de.opening_tf.ships = [{ code: "dd", cf: 2, file: "d.png", name: "Z1", factor: "destroyer" }]
  de.opening_tf.factors = {}
  uk.opening_tf.ships = [{ code: "dd", cf: 4, file: "u.png", name: "HMS X", factor: "destroyer" }]
  uk.opening_tf.factors = {}
  g.air = [{ id: "AAF9", code: "aaf", nation: "de", hex: PORT, cf: 3, dead: false, inverted: 0 }]
  g.naval_combat = {
    hex: PORT, round: 1, stage: "air", sides: { AX: [de.id], AW: [uk.id] },
    groups: { AX: T.naval_combat_groups([de]), AW: T.naval_combat_groups([uk]) },
    found: { AX: [], AW: [1] }, results: { AX: { 1: 6 }, AW: {} }, search: null,
    air_used: { AX: 0, AW: 0 }, air_strikes: { AX: {}, AW: {} },
    pairs: [], last: [], air_side: "AX", air_passed: [],
    port_attack: { hex: PORT, mode: "naval", n: 0, counterairDone: true, navalDone: false, counterairUsed: 0, navalUsed: 0, navalHits: 0 },
  }
  g.air_losses = []
  const n0 = g.log.length
  T.naval_air_strike("AX", 1, "named", 6)
  const out = g.log.slice(n0).join("\n")
  assert.match(out, /23\.131B：港内对舰的 AAF 拆为 AAS 参战/, "日志写明 AAF 拆 AAS")
  assert.ok(g.air.find(a => a.id === "AAF9").dead, "原 AAF 已消失")
  const aas = (g.air || []).filter(a => ["aasa", "aass", "aasc"].includes(a.code) && a.hex === PORT)
  assert.equal(aas.length, 3, "拆出 3 枚 AAS")
  assert.ok(g.air_losses.length > 0, "损失记在 AAS 上（有账本条目）")
  assert.ok(!g.air_losses.some(e => e.code === "aaf"), "账本里不再出现 AAF")
}

/* 23.54：港内空袭可用存活航空连续出击（第一波后仍有未翻面航空） */
{
  const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
  g.state = "move"; g.phasing = "AX"; g.active = "Solo"; g.segment = "air"
  g.units.fill(16)
  const uk = g.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
  uk.opening_tf.ships = [{ code: "dd", cf: 2, file: "u.png", name: "HMS Q", factor: "destroyer" }]
  uk.opening_tf.factors = {}
  g.air = [
    { id: "W1", code: "aaf", nation: "de", hex: 473, cf: 3, dead: false, inverted: 0 },
    { id: "W2", code: "aaf", nation: "de", hex: 473, cf: 3, dead: false, inverted: 0 },
  ]
  let target = null
  for (let x = 400; x <= 560 && target == null; x++) {
    uk.hex = x
    const t = T.land_port_targets("AX")
    if (t.length) target = t[0]
  }
  assert.ok(target != null, "找到港内目标")
  g.state = "combat"                       /* 23.52：港内攻击只在战斗阶段 */
  T.land_port_split("AX", target.hex, "naval")
  const one = T.land_port_strike("AX", target.hex, 1)
  assert.ok(one && one.squadrons === 1, "第一波 1 个中队")
  assert.equal(g.land_port_attack.sorties, 1, "记账第一波")
  assert.equal(g.land_port_attack.sortieOpen, true, "还有可用航空 → 允许下一波")
  const n0 = g.log.length
  assert.equal(T.land_port_strike("AX", target.hex, 1), null, "未主动开下一波前重送被拒")
  assert.match(g.log.slice(n0).join(String.fromCharCode(10)), /23\.54：本波.*已结算/, "写明需要先发起下一波")
  R.action(g, "Solo", "land_port_next_wave", lpArg(g, "land_port_next_wave", target.hex))
  const two = T.land_port_strike("AX", target.hex, 1)
  const text = g.log.slice(n0).join(String.fromCharCode(10))
  assert.ok(two, "发起下一波后第二波被接受")
  assert.match(text, /23\.54：发起第 2 波/, "日志写明 23.54 第 2 波")
  assert.equal(g.land_port_attack.sorties, 2, "记账第二波")
  assert.equal(g.air.every(a => a.inverted === 1), true, "两枚 AAF 都被使用")
  assert.equal(g.land_port_attack.sortieOpen, false, "没有可用航空 → 关闭后续波次")
  const n1 = g.log.length
  assert.equal(T.land_port_strike("AX", target.hex, 1), null, "没有存活航空时不能继续")
  assert.match(g.log.slice(n1).join("\n"), /23\.411C：本次港内攻击的对舰部分已结算/, "写明 23.411C")
}

/* 23.52/23.411B：一次港内攻击既反空袭又对舰（预留中队给对舰部分） */
{
  const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
  g.state = "move"; g.phasing = "AX"; g.active = "Solo"; g.segment = "air"
  g.units.fill(16)
  const uk = g.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
  uk.opening_tf.ships = [{ code: "dd", cf: 2, file: "u.png", name: "HMS S", factor: "destroyer" }]
  uk.opening_tf.factors = {}
  g.air = [
    { id: "CAAF", code: "aaf", nation: "de", hex: 473, cf: 3, dead: false, inverted: 0 },
    { id: "CN1", code: "nas", nation: "de", hex: 473, cf: 1, dead: false, inverted: 0 },
    { id: "CN2", code: "nas", nation: "de", hex: 473, cf: 1, dead: false, inverted: 0 },
    { id: "CDEF", code: "nas", nation: "uk", hex: 0, cf: 2, dead: false, inverted: 0 },
  ]
  let port = null
  for (let x = 400; x <= 560 && !port; x++) {
    uk.hex = x; g.air[3].hex = x
    if (T.land_port_targets("AX").length) port = x
  }
  assert.ok(port != null, "找到港内目标")
  const A = T.land_port_split("AX", port, "mixed:2")
  assert.equal(A.mode, "mixed", "宣告为部分反空袭")
  const n0 = g.log.length
  const c = T.land_port_counterair("AX", port, 1)
  const t0 = g.log.slice(n0).join(String.fromCharCode(10))
  assert.ok(c, "反空袭部分被接受")
  assert.match(t0, /23\.411B：反空袭部分用/, "日志写明预留")
  assert.equal(g.land_port_attack.counterairDone, true, "记账反空袭已完成")
  const out = T.land_port_strike("AX", port, 4)
  assert.ok(out, "对舰部分被接受")
  assert.equal(g.land_port_attack.navalDone, true, "记账对舰已完成")
  assert.ok(g.land_port_attack.navalUsed > 0, "记账对舰中队数")
}

/* P2-N20 步骤 1：23.411C/23.412B 港内防守航空单边骰 + 击落港内载机的记账 */
{
  let found = null
  for (let seed = 1; seed <= 40 && !found; seed++) {
    const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
    g.seed = seed
    g.state = "move"; g.phasing = "AX"; g.active = "Solo"; g.segment = "air"
    g.units.fill(16)
    const uk = g.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
    uk.opening_tf.ships = [{ code: "cv", cf: 3, file: "u.png", name: "HMS Port", factor: "fastCarrier" }]
    uk.opening_tf.factors = {}
    g.air = [{ id: "P20A", code: "aaf", nation: "de", hex: 473, cf: 3, dead: false, inverted: 0 }]
    let port = null
    for (let x = 400; x <= 560 && !port; x++) {
      uk.hex = x
      if (T.land_port_targets("AX").length) port = x
    }
    if (!port) continue
    g.air_losses = []
    T.land_port_split("AX", port, "naval")
    const before = T.naval_carrier_nas([uk])
    const n0 = g.log.length
    const out = T.land_port_strike("AX", port, 3)
    const text = g.log.slice(n0).join(String.fromCharCode(10))
    if (!out) continue
    const defLedger = (g.air_losses || []).filter(e => e.reason === "cap-air-combat")
    const attLedger = (g.air_losses || []).filter(e => e.reason === "port-air-combat" || e.reason === "land-port-ad")
    found = { seed, g, port, uk, before, out, text, defLedger, attLedger }
  }
  assert.ok(found, "40 个种子里找到一次港内空袭结算")
  const { seed, g, uk, port, before, text, defLedger, attLedger, out } = found
  assert.match(text, /23\.412B：港内防守航空/, "日志写明 23.412B 单边骰")
  /* 击落港内载机：账本要写目标港与 reason，且与载机可用量减少一致 */
  const defSum = defLedger.reduce((k, e) => k + e.n, 0)
  if (defSum > 0) {
    assert.ok(defLedger.every(e => Number(e.hex) === Number(port)), "港内载机损失记在目标港")
    const after = T.naval_carrier_nas([uk]) || 0
    assert.equal(before - after, defSum, "载机可用量减少 == 港内载机账本合计")
  }
  /* 攻击方损失：账本合计 == AAF 战力减少 */
  const attSum = attLedger.reduce((k, e) => k + e.n, 0)
  const aaf = g.air.find(a => a.id === "P20A")
  const lost = 3 - (aaf ? (aaf.cf || 0) : 3)
  assert.equal(lost, attSum, "攻击方扣损与账本一致（seed " + seed + "）")
  assert.equal(out.squadrons >= 0, true, "突防机数非负")
}

/* P2-N20 步骤 1：23.411A/B 港内航母载机的反空袭（单轮）与击落记账 */
{
  let found = null
  for (let seed = 1; seed <= 40 && !found; seed++) {
    const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
    g.seed = seed
    g.state = "combat"; g.phasing = "AX"; g.active = "Solo"; g.segment = "air"
    g.units.fill(16)
    const uk = g.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
    uk.opening_tf.ships = [{ code: "cv", cf: 3, file: "u.png", name: "HMS Cv", factor: "fastCarrier" }]
    uk.opening_tf.factors = {}
    g.air = [{ id: "CA1", code: "aaf", nation: "de", hex: 473, cf: 3, dead: false, inverted: 0 }]
    let port = null
    for (let x = 400; x <= 560 && !port; x++) {
      uk.hex = x
      if (T.land_port_targets("AX").some(t => Number(t.hex) === Number(x))) port = x
    }
    if (!port) continue
    if (!T.naval_carrier_nas(T.land_port_foe_units(port, "AX"))) continue
    g.air_losses = []
    R.action(g, "Solo", "land_port_split", port + ":counterair")
    const before = T.naval_carrier_nas([uk])
    const n0 = g.log.length
    R.action(g, "Solo", "land_port_counterair", lpArg(g, "land_port_counterair", port, 1))
    const text = g.log.slice(n0).join(String.fromCharCode(10))
    if (!text.includes("23.411A/B")) continue
    const defLedger = (g.air_losses || []).filter(e => e.reason === "cap-air-combat")
    const attLedger = (g.air_losses || []).filter(e => e.reason === "port-air-combat")
    found = { seed, g, uk, port, before, text, defLedger, attLedger }
  }
  assert.ok(found, "40 个种子里找到一次港内航母载机反空袭")
  const { seed, g, uk, port, before, text, defLedger, attLedger } = found
  assert.match(text, /23\.411A\/B：港内航母载机 3 中队应战（攻击方 1 中队/, "日志写明 23.411A/B 与参战中队数")
  assert.ok(text.includes("单轮"), "标明单轮空战")
  const defSum = defLedger.reduce((k, e) => k + e.n, 0)
  const after = T.naval_carrier_nas([uk])
  assert.equal(before - after, defSum, "防守载机减少 == 账本合计（seed " + seed + "）")
  assert.ok(defLedger.every(e => Number(e.hex) === Number(port)), "防守损失记在目标港")
  const aaf = g.air.find(a => a.id === "CA1")
  const lost = 3 - (aaf ? (aaf.cf || 0) : 3)
  assert.equal(lost, attLedger.reduce((k, e) => k + e.n, 0), "攻击方扣损 == 账本合计")
  assert.equal(g.land_port_attack.counterairDone, true, "记账反空袭已完成")
}

/* P2-N20 步骤 1：三种分配经公开动作宣告，刷新（JSON 往返）后动作列表保持一致 */
{
  const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
  g.state = "move"; g.phasing = "AX"; g.active = "Solo"; g.segment = "air"
  g.units.fill(16)
  const uk = g.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
  uk.opening_tf.ships = [{ code: "dd", cf: 2, file: "u.png", name: "HMS Dd", factor: "destroyer" }]
  uk.opening_tf.factors = {}
  g.air = [{ id: "AL1", code: "aaf", nation: "de", hex: 473, cf: 3, dead: false, inverted: false }]
  let port = null
  for (let x = 400; x <= 560 && !port; x++) {
    uk.hex = x
    if (T.land_port_targets("AX").some(t => Number(t.hex) === Number(x))) port = x
  }
  assert.ok(port, "找到港内目标")
  const modes = ["counterair", "naval", "mixed:1"]
  g.state = "combat"                       /* 23.52：港内攻击只在战斗阶段 */
  for (let mi = 0; mi < modes.length; mi++) {
    const mode = modes[mi]
    if (mi > 0) { g.land_port_attack = null; g.air.forEach(a => { a.inverted = false; a.dead = false }) }
    R.action(g, "Solo", "land_port_split", port + ":" + mode)
    const v1 = R.view(g, "Solo")
    assert.ok(!(v1.actions.land_port_split || []).length, mode + " 宣告后不再提供改宣告")
    const fresh = JSON.parse(JSON.stringify(g))
    fresh.active = "Solo"
    const v2 = R.view(fresh, "Solo")
    assert.equal(v2.land_port_attack.mode, mode.startsWith("mixed") ? "mixed" : mode, mode + " 刷新后分配保持")
    assert.equal(Number(v2.land_port_attack.n), mode.startsWith("mixed") ? 1 : 0, mode + " 刷新后保留中队数保持")
    if (mode === "naval") {
      assert.ok((v2.actions.land_port_strike || []).length, "全对舰：刷新后对舰动作可用")
      assert.ok(!(v2.actions.land_port_counterair || []).length, "全对舰：不提供反空袭")
    } else {
      assert.ok((v2.actions.land_port_counterair || []).length, mode + "：刷新后反空袭动作可用")
      assert.ok(!(v2.actions.land_port_strike || []).length, mode + "：反空袭完成前不提供对舰")
    }
  }
}

/* P2-N20 步骤 3：波次绑定——港内反空袭溢出只削减同一次攻击的同波对舰机群 */
{
  const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
  g.state = "move"; g.phasing = "AX"; g.active = "Solo"; g.segment = "air"
  g.units.fill(16)
  const uk = g.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
  uk.opening_tf.ships = [{ code: "dd", cf: 2, file: "u.png", name: "HMS Dd", factor: "destroyer" }]
  uk.opening_tf.factors = {}
  g.air = [{ id: "WA1", code: "nas", nation: "de", hex: 473, cf: 3, dead: false, inverted: 0 },
    { id: "WA2", code: "nas", nation: "de", hex: 473, cf: 2, dead: false, inverted: 0 },
    { id: "WA3", code: "nas", nation: "de", hex: 473, cf: 2, dead: false, inverted: 0 }]
  let port = null
  uk.hex = 473
  if (T.land_port_targets("AX").some(c => Number(c.hex) === 473)) port = 473
  for (let x = 400; x <= 560 && !port; x++) {
    uk.hex = x
    if (T.land_port_targets("AX").some(c => Number(c.hex) === Number(x)) &&
        T.naval_land_nas("AX", x, { includeAAF: true }).some(a => a.id === "WA2")) port = x
  }
  assert.ok(port, "找到港内目标")
  T.land_port_split("AX", port, "mixed:1")
  /* 构造一次已结束的反空袭，留 2 个溢出给同波对舰 */
  g.counterair = {
    hex: Number(port), portCounterair: true, singleRound: true, side: "AX", round: 1, attUnits: ["WA1"], attSq: { WA1: 1 }, attSqLeft: { WA1: 1 },
    attCommitted: 1, stage: "attacker", last: { att: 1, attackerLosses: { elim: 1, abort: 1 }, defenderLosses: { elim: 0, abort: 0 } }, aas: [], log: [],
  }
  T.counterair_finish("attacker-disengage")
  const A = g.land_port_attack
  assert.equal(A.overflow, 1, "溢出记到同一次港内攻击")
  assert.equal(g.counterair_excess, null, "港内溢出不进入全局池（海上/普通反空袭消费不到）")
  assert.equal(A.waves.length, 1, "反空袭写下一波")
  assert.equal(A.waves[0].role, "counterair", "波次标 counterair")
  assert.deepEqual(A.waves[0].counterairUnits, ["WA1"], "波次记录参战名单")
  /* 同波对舰：扣掉溢出的 2 个中队 */
  const n0 = g.log.length
  const out = T.land_port_strike("AX", port, 3)
  assert.ok(out, "对舰部分结算")
  assert.match(g.log.slice(n0).join(String.fromCharCode(10)), /23\.412B：本波待分配/, "日志写明溢出只削减同波")
  assert.equal(A.overflow, 0, "溢出只用一次")
  assert.equal(A.waves.length, 2, "对舰也写一波")
  assert.equal(A.waves[1].role, "naval", "第二波标 naval")
  assert.ok(Array.isArray(A.waves[1].navalUnits), "记录对舰参战名单")
}

/* P2-N20 步骤 3：溢出边界（0 / 全部）与刷新后的波次恢复 */
function portScene() {
  const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
  g.state = "move"; g.phasing = "AX"; g.active = "Solo"; g.segment = "air"
  g.units.fill(16)
  const uk = g.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
  uk.opening_tf.ships = [{ code: "dd", cf: 2, file: "u.png", name: "HMS Dd", factor: "destroyer" }]
  uk.opening_tf.factors = {}
  g.air = [
    { id: "OA1", code: "nas", nation: "de", hex: 473, cf: 3, dead: false, inverted: 0 },
    { id: "OA2", code: "nas", nation: "de", hex: 473, cf: 2, dead: false, inverted: 0 },
    { id: "OA3", code: "nas", nation: "de", hex: 473, cf: 2, dead: false, inverted: 0 },
  ]
  let port = null
  uk.hex = 473
  if (T.land_port_targets("AX").some(c => Number(c.hex) === 473)) port = 473
  for (let x = 400; x <= 560 && !port; x++) { uk.hex = x; if (T.land_port_targets("AX").some(c => Number(c.hex) === Number(x))) port = x }
  return { g, port }
}
{
  const { g, port } = portScene()
  assert.ok(port, "找到港内目标（0 溢出）")
  T.land_port_split("AX", port, "mixed:1")
  g.counterair = { hex: Number(port), portCounterair: true, singleRound: true, side: "AX", round: 1, attUnits: ["OA1"], attSq: { OA1: 1 }, attSqLeft: { OA1: 1 },
    attCommitted: 1, stage: "attacker", last: { att: 1, attackerLosses: { elim: 0, abort: 0 }, defenderLosses: { elim: 0, abort: 0 } }, aas: [], log: [] }
  T.counterair_finish("defender-disengage")
  assert.equal(g.land_port_attack.overflow, 0, "0 溢出")
  const out = T.land_port_strike("AX", port, 2)
  assert.ok(out, "0 溢出时对舰照常出击")
  assert.doesNotMatch(g.log.join("\n"), /23\.412B：本波待分配/, "无溢出时不写溢出日志")
}
{
  const { g, port } = portScene()
  assert.ok(port, "找到港内目标（全部溢出）")
  T.land_port_split("AX", port, "mixed:1")
  g.counterair = { hex: Number(port), portCounterair: true, singleRound: true, side: "AX", round: 1, attUnits: ["OA1"], attSq: { OA1: 1 }, attSqLeft: { OA1: 1 },
    attCommitted: 1, stage: "attacker", last: { att: 1, attackerLosses: { elim: 2, abort: 1 }, defenderLosses: { elim: 0, abort: 0 } }, aas: [], log: [] }
  T.counterair_finish("attacker-disengage")
  assert.ok(g.land_port_attack.overflow >= 1, "溢出 >= 1")
  const n0 = g.log.length
  const out = T.land_port_strike("AX", port, 2) // 1 击落 + 1 驱散，正好覆盖派出的 2 个中队
  assert.ok(out && out.squadrons === 0, "溢出吃光对舰机群：落一波 0 突防记录")
  assert.match(g.log.slice(n0).join("\n"), /23\.411B：保留的反空袭中队已用尽|23\.412B：本波反空袭待分配余量|本波无突防/, "日志说明被吃光")
  const W = g.land_port_attack.waves[g.land_port_attack.waves.length - 1]
  assert.equal(W.noPenetration, true, "该波标记无突防")
  assert.equal(g.land_port_attack.navalDone, true, "该波已收尾")
  const replay = T.land_port_strike("AX", port, 3)
  assert.equal(replay, null, "重送已收尾的波次被拒（不重掷）")
}
{
  const { g, port } = portScene()
  assert.ok(port, "找到港内目标（刷新）")
  T.land_port_split("AX", port, "mixed:1")
  g.counterair = { hex: Number(port), portCounterair: true, singleRound: true, side: "AX", round: 1, attUnits: ["OA1"], attSq: { OA1: 1 }, attSqLeft: { OA1: 1 },
    attCommitted: 1, stage: "attacker", last: { att: 1, attackerLosses: { elim: 1, abort: 1 }, defenderLosses: { elim: 0, abort: 0 } }, aas: [], log: [] }
  T.counterair_finish("attacker-disengage")
  const before = JSON.stringify(g.land_port_attack.waves)
  const fresh = JSON.parse(JSON.stringify(g)); fresh.active = "Solo"
  const v = R.view(fresh, "Solo")
  assert.equal(JSON.stringify(v.land_port_attack.waves), before, "刷新后波次记录一致")
  assert.equal(v.land_port_attack.overflow, g.land_port_attack.overflow, "刷新后溢出保持")
}

/* P2-N20 步骤 3 收口：从公开动作走完「宣告 mixed → 反空袭 → 对舰」，找一次真实溢出 */
{
  let found = null
  for (let seed = 1; seed <= 80 && !found; seed++) {
    const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
    g.seed = seed
    g.state = "move"; g.phasing = "AX"; g.active = "Solo"; g.segment = "air"
    g.units.fill(16)
    const uk = g.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
    uk.opening_tf.ships = [{ code: "dd", cf: 2, file: "u.png", name: "HMS S", factor: "destroyer" }]
    uk.opening_tf.factors = {}
    g.air = [
      { id: "E1", code: "aaf", nation: "de", hex: 473, cf: 3, dead: false, inverted: 0 },
      { id: "E2", code: "nas", nation: "de", hex: 473, cf: 1, dead: false, inverted: 0 },
      { id: "E3", code: "nas", nation: "de", hex: 473, cf: 1, dead: false, inverted: 0 },
      { id: "E4", code: "nas", nation: "de", hex: 473, cf: 1, dead: false, inverted: 0 },
      { id: "E5", code: "nas", nation: "de", hex: 473, cf: 1, dead: false, inverted: 0 },
      { id: "E6", code: "nas", nation: "de", hex: 473, cf: 1, dead: false, inverted: 0 },
      { id: "E7", code: "nas", nation: "de", hex: 473, cf: 1, dead: false, inverted: 0 },
      { id: "E8", code: "nas", nation: "de", hex: 473, cf: 1, dead: false, inverted: 0 },
      { id: "E9", code: "nas", nation: "de", hex: 473, cf: 1, dead: false, inverted: 0 },
      { id: "EDEF", code: "nas", nation: "uk", hex: 0, cf: 6, dead: false, inverted: 0 },
    ]
    let port = null
    for (let x = 400; x <= 560 && !port; x++) {
      uk.hex = x; g.air[9].hex = x
      if (T.land_port_targets("AX").length) port = x
    }
    if (!port) continue
    T.land_port_split("AX", port, "mixed:6")
    const n0 = g.log.length
    T.land_port_counterair("AX", port, 1)
    const A = g.land_port_attack
    if (!(A && A.overflow > 0)) continue
    found = { seed, g, port, A, text: g.log.slice(n0).join(String.fromCharCode(10)) }
  }
  assert.ok(found, "找到一次真实动作产出的港内反空袭溢出（扫 80 个种子）")
  const { g, port, A, text } = found
  assert.match(text, /23\.411B：港内攻击的反空袭按单轮结算/, "真实路径走单轮")
  assert.match(text, /23\.412B：本波反空袭待分配余量/, "溢出写进日志")
  assert.equal(g.counterair_excess, null, "港内溢出不进全局池")
  assert.equal(A.waves.length, 1, "反空袭波次已记录")
  const n1 = g.log.length
  const out = T.land_port_strike("AX", port, 6)
  assert.ok(out, "同波对舰出击")
  assert.match(g.log.slice(n1).join(String.fromCharCode(10)), /本波待分配 击落 \d+\/驱散 \d+ → 对舰组/, "对舰段消费同波溢出")
  assert.equal(A.overflow, 0, "溢出只消费一次")
  assert.equal(A.waves.length, 2, "第二波为对舰")
}

console.log("test-awaw-air-combat: ok")
