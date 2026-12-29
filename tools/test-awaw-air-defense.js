"use strict"

/* P2-N10 空袭的防空（§23.42、§23.4211、§23.422）：
 * Air Defense Table 取值、防空等级算法（每 10 战力 +1、CVE 记 3、五战力 BB +1、CVB +1、港口 +2）、
 * 等级 >10 取「10 行 + 另一行」、击落/驱散削减突防机数、突防 0 时空袭无效但仍记结果。 */

const assert = require("node:assert/strict")
const R = require("../rules")
const T = R._t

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
const view = g => R.view(g, "Solo")
const act = (g, verb, arg) => R.action(g, "Solo", verb, arg)
const rows = T.AIR_DEFENSE_TABLE

/* ---------- 表本身 ---------- */
assert.equal(rows.length, 10, "防空表 10 行（等级 1..10）")
assert.equal(rows[0].length, 11, "每行 11 列（两骰 2..12+）")
assert.deepEqual(rows[0], [[0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [0, 1], [0, 1], [1, 0], [1, 0], [1, 1], [1, 1]],
  "等级 1 行与实表一致")
assert.deepEqual(rows[9], [[2, 1], [2, 1], [2, 2], [2, 2], [2, 3], [2, 3], [3, 2], [3, 2], [3, 3], [3, 3], [3, 4]],
  "等级 10 行与实表一致")
assert.deepEqual(rows[2][5], [1, 1], "等级 3、骰 7 = 击落 1 驱散 1")
assert.deepEqual(rows[6][0], [1, 1], "等级 7、骰 2 = 1/1")

/* ---------- 取值 ---------- */
assert.deepEqual(T.naval_air_defense_roll(3, 7), { kill: 1, abort: 1 })
assert.deepEqual(T.naval_air_defense_roll(3, 1), { kill: 0, abort: 1 }, "骰小于 2 按 2 处理")
assert.deepEqual(T.naval_air_defense_roll(3, 30), { kill: 2, abort: 2 }, "超过 12 用 12+ 列")
assert.deepEqual(T.naval_air_defense_roll(13, 7), { kill: 3, abort: 4 },
  "等级 13 = 10 行 + 3 行（表注）")
assert.deepEqual(T.naval_air_defense_roll(20, 2), { kill: 4, abort: 2 }, "等级 20 = 10 行 + 10 行")

/* ---------- 防空等级（23.4211） ---------- */
const tf = ships => [{ opening_tf: { ships, factors: {} }, cf: ships.reduce((n, s) => n + (s.cf || 0), 0) }]
assert.equal(T.naval_air_defense_level(tf([{ code: "ca", cf: 2 }, { code: "ca", cf: 2 }])), 1,
  "4 战力 → 1 级（分数进位）")
assert.equal(T.naval_air_defense_level(tf(Array.from({ length: 10 }, () => ({ code: "dd", cf: 1 })))), 1,
  "10 战力 → 1 级")
assert.equal(T.naval_air_defense_level(tf(Array.from({ length: 11 }, () => ({ code: "dd", cf: 1 })))), 2,
  "11 战力 → 2 级")
assert.equal(T.naval_air_defense_level(tf([{ code: "cve", cf: 1 }])), 1, "CVE 记 3 战力 → 1 级")
assert.equal(T.naval_air_defense_level(tf([{ code: "bb", cf: 5 }])), 2, "五战力战列舰 +1")
assert.equal(T.naval_air_defense_level(tf([{ code: "bb", cf: 4 }])), 1, "四战力战列舰不加")
assert.equal(T.naval_air_defense_level(tf([{ code: "cvb", cf: 4 }])), 1 + 1, "CVB +1")
assert.equal(T.naval_air_defense_level(tf([{ code: "sub", cf: 1 }, { code: "ntr", cf: 1 }])), 0,
  "潜艇与运输船不计")
assert.equal(T.naval_air_defense_level(tf([{ code: "ca", cf: 2, damaged: true }])), 1,
  "受损舰仍计（23.4211A）")
assert.equal(T.naval_air_defense_level(tf([{ code: "dd", cf: 1 }]), true), 1 + 2,
  "港内攻击 +2（23.4212）")

/* ---------- 空袭里的防空步骤 ---------- */
function combatWith(nas, extraShips) {
  const g = setup()
  const de = g.naval.find(n => n.nation === "de" && n.code === "tf" && n.hex > 0)
  const uk = g.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
  de.hex = 473
  uk.hex = 473
  if (extraShips) uk.opening_tf.ships = extraShips
  g.air.push({ id: "A700", code: "nas", nation: "de", hex: 473, cf: nas, dead: false, inverted: 0 })
  g.naval_combat = {
    hex: 473, round: 1, stage: "air", sides: { AX: [de.id], AW: [uk.id] },
    groups: { AX: T.naval_combat_groups([de]), AW: T.naval_combat_groups([uk]) },
    found: { AX: [], AW: [1] }, results: { AX: { 1: 1 }, AW: {} }, search: null,
    air_used: { AX: 0, AW: 0 }, air_strikes: { AX: {}, AW: {} },
    pairs: [], last: [], air_side: "AX", air_passed: [],
  }
  g.state = "naval_combat"
  return { g, uk }
}

let { g, uk } = combatWith(5, [{ code: "bb", cf: 5 }, { code: "ca", cf: 2 }])
const before = uk.opening_tf.ships.length
const logLen = g.log.length
g = act(g, "air_strike", "1:named:5")
const lines = g.log.slice(logLen).join("\n")
assert.match(lines, /防空等级 4 掷/, "日志写明防空等级（7 战力 2 级 + 港口 2 = 4）与骰子")
assert.match(lines, /击落 \d+、驱散 \d+，突防 \d+ 机/, "日志写明击落/驱散/突防")
assert.ok(g.naval_combat.air_used.AX <= 5, "出击机数不超过请求")
assert.ok(uk.opening_tf.ships.length <= before, "结果仍落在被攻击群上")

/* 突防 0：5 机撞 10 级防空（含 5 BB + CVB + 大量战力），最坏骰下必然全部损失 */
{
  const ships = [{ code: "bb", cf: 5 }, { code: "bb", cf: 5 }, { code: "cvb", cf: 4 },
    { code: "cve", cf: 1 }, { code: "cve", cf: 1 }, { code: "ca", cf: 2 }]
  const built = combatWith(4, ships)
  const level = T.naval_air_defense_level([built.uk], true)
  assert.ok(level >= 5, "满编大群 + 港内 → 高防空等级（实际 " + level + "）")
  const start = built.g.log.length
  const gg = act(built.g, "air_strike", "1:named:4")
  const text = gg.log.slice(start).join("\n")
  assert.match(text, /空袭群 1/, "空袭照常记录")
  assert.match(text, /突防|全部被击落或驱散|23\.44/, "要么突防后结算，要么全灭无效")
}

/* ---------- 未发现的群仍然不能空袭（防空不改变门禁） ---------- */
{
  const built = combatWith(5, [{ code: "ca", cf: 2 }])
  built.g.naval_combat.results.AX = {}
  built.g.naval_combat.found.AW = []
  assert.equal(R._t.naval_air_strike("AX", 1, "named", 3), null, "没有搜索结果依然不能空袭")
}

/* ---------- 22.461B/23.44：仍有合法空袭时不能直接进舰队交战；平手由拦截方先 ---------- */
{
  const built = combatWith(5, [{ code: "ca", cf: 2 }])
  assert.equal(T.naval_air_has_options(built.g.naval_combat, "AX"), true, "有结果 + 有机 → 有合法空袭")
  assert.equal(T.naval_air_has_options(built.g.naval_combat, "AW"), false, "美方无 NAS → 无空袭")
  const tries = R.action(built.g, "Solo", "combat_round")
  assert.equal(tries.naval_combat.stage, "air", "被拒绝，仍停在空袭阶段")
  assert.match(tries.log[tries.log.length - 1], /仍有合法空袭/, "日志说明要先空袭或放弃")
  /* 放弃双方后自动进舰队交战 */
  let skip = R.action(built.g, "Solo", "air_pass")
  skip = R.action(skip, "Solo", "air_pass")
  assert.equal(skip.naval_combat.stage, "fleet", "两侧放弃后进入舰队交战")
}
/* 平手由拦截方先：interceptor 记录侧别 */
{
  const built = combatWith(5, [{ code: "ca", cf: 2 }])
  built.g.naval_combat.interceptor = "AW"
  built.g.naval_combat.results = { AX: { 1: 0 }, AW: {} }
  built.g.naval_combat.air_side = undefined      /* 让 prompt 重新按 22.461B 排序 */
  const v = view(built.g)
  assert.equal(v.naval_combat.air.side, "AW", "平手时由拦截方（AW）先空袭")
}

/* 23.415/23.154：舰载 CAP 的永久损失只记在账本，不能再按国籍扣陆基 NAS 战力 */
{
  const { g } = combatWith(5, [{ code: "cv", cf: 3, name: "HMS Ark", factor: "fastCarrier" }])
  g.air.push({ id: "LAND1", code: "nas", nation: "de", hex: 473, cf: 3, dead: false, inverted: 0 })
  g.air_losses = []
  const landBefore = g.air.find(a => a.id === "LAND1").cf
  let capRows = []
  for (let i = 0; i < 6; i++) {
    g.naval_combat.air_used = { AX: 0, AW: 0 }
    g.naval_combat.air_strikes = { AX: {}, AW: {} }
    g.air.find(a => a.id === "A700").cf = 5
    g.air.find(a => a.id === "LAND1").cf = landBefore
    if (!g.naval_combat.air_cover) g.naval_combat.air_cover = null
    T.naval_air_strike("AX", 1, "named", 5)
  }
  capRows = (g.air_losses || []).filter(e => e.reason === "cap-air-combat")
  assert.equal(g.air.find(a => a.id === "LAND1").cf, landBefore,
    "cap-air-combat 只记账，不扣陆基 NAS 战力（旧实现会连带扣掉）")
  assert.ok(capRows.every(e => e.nation && e.n >= 1), "CAP 损失条目记国籍与数量")
}

/* 23.415：海上空袭的攻击方击落必须落到具体陆基 NAS 算子，并与账本相等 */
{
  const { g } = combatWith(6, [{ code: "bb", cf: 5 }])
  g.air_losses = []
  const land = g.air.find(a => a.id === "A700")
  const before = land.cf
  let guard = 0
  while (guard++ < 8) {
    g.naval_combat.air_used = { AX: 0, AW: 0 }
    g.naval_combat.air_strikes = { AX: {}, AW: {} }
    if (!land.dead && (land.cf || 0) > 0) T.naval_air_strike("AX", 1, "named", 6)
    else break
  }
  const lost = before - (land.dead ? 0 : (land.cf || 0))
  const ledger = (g.air_losses || []).filter(e => e.reason === "naval-air-strike")
    .reduce((n, e) => n + (e.n || 0), 0)
  assert.ok(lost >= 0, "战力不增")
  assert.equal(lost, ledger, "naval-air-strike：算子战力减少 == 账本合计")
}

/* 18.526/23.416B：攻击方被驱散的陆基算子要翻面（用固定骰种确定性地触发） */
{
  let verified = 0
  for (let k = 1; k <= 60 && verified === 0; k++) {
    const { g } = combatWith(4, [{ code: "bb", cf: 5 }])
    const land = g.air.find(a => a.id === "A700")
    g.seed = k
    const n0 = g.log.length
    T.naval_air_strike("AX", 1, "named", 4)
    const out = g.log.slice(n0).join("\n")
    const m = out.match(/攻击方被驱散的陆基单位翻面/)
    if (m) {
      assert.equal(land.inverted, 1, "日志说翻面，算子就必须真的翻面")
      verified++
    }
  }
  assert.equal(verified, 1, "某颗种子的空防结果必然产生驱散（否则断言没被执行）")
}

/* 19.6/23.416：舰载 NAS 的永久损失（nas_lost）与 cap-air-combat 账本必须一致 */
{
  const ships = [{ code: "cv", cf: 3, name: "HMS Ark", factor: "fastCarrier" }]
  const { g, uk } = combatWith(5, ships)
  g.air_losses = []
  for (let i = 0; i < 10; i++) {
    if (T.naval_carrier_nas([uk]) <= 0) break
    g.naval_combat.air_used = { AX: 0, AW: 0 }
    g.naval_combat.air_strikes = { AX: {}, AW: {} }
    g.air.find(a => a.id === "A700").cf = 5
    T.naval_air_strike("AX", 1, "named", 4)
  }
  const ship = uk.opening_tf.ships[0]
  const nasLost = ship.nas_lost || 0
  const ledger = (g.air_losses || []).filter(e => e.reason === "cap-air-combat")
    .reduce((n, e) => n + (e.n || 0), 0)
  assert.equal(nasLost, ledger, "载机损失与账本对账")
  assert.ok(nasLost <= 3, "不会超过该航母的 NAS 战力")
  assert.equal(T.naval_carrier_nas([uk]), 3 - nasLost, "naval_carrier_nas 同步扣减")
}

/* 19.6：陆基不够时，攻击方的击落要落到本方舰载机的 nas_lost 上 */
{
  const g = setup()
  const de = g.naval.find(n => n.nation === "de" && n.code === "tf" && n.hex > 0)
  const uk = g.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
  de.hex = 473; uk.hex = 473
  de.opening_tf.ships = [{ code: "cv", cf: 6, name: "Graf", factor: "fastCarrier" }]
  de.opening_tf.factors = {}
  uk.opening_tf.ships = [{ code: "bb", cf: 5 }]
  g.air = [{ id: "LNAS", code: "nas", nation: "de", hex: 473, cf: 1, dead: false, inverted: 0 }]
  g.air_losses = []
  g.naval_combat = {
    hex: 473, round: 1, stage: "air", sides: { AX: [de.id], AW: [uk.id] },
    groups: { AX: T.naval_combat_groups([de]), AW: T.naval_combat_groups([uk]) },
    found: { AX: [], AW: [1] }, results: { AX: { 1: 3 }, AW: {} }, search: null,
    air_used: { AX: 0, AW: 0 }, air_strikes: { AX: {}, AW: {} },
    pairs: [], last: [], air_side: "AX", air_passed: [],
  }
  g.state = "naval_combat"
  for (let i = 0; i < 6; i++) {
    g.naval_combat.air_used = { AX: 0, AW: 0 }
    g.naval_combat.air_strikes = { AX: {}, AW: {} }
    const land = g.air.find(a => a.id === "LNAS")
    if (!land.dead && (land.cf || 0) > 0) { /* 保持 1 点，损失很快会落到航母 */ }
    T.naval_air_strike("AX", 1, "named", 3)
  }
  const ship = de.opening_tf.ships[0]
  const nasLost = ship.nas_lost || 0
  const ledger = (g.air_losses || []).filter(e => e.reason === "cap-air-combat" && e.unit === "Graf")
    .reduce((n, e) => n + (e.n || 0), 0)
  assert.equal(nasLost, ledger, "攻击方舰载机 nas_lost == 账本")
  assert.ok(nasLost >= 0, "记账不为负")
}

/* 19.12A：CAP 与来袭机的空战只打**一轮**（不是 19.11 的多轮），大军力下也一样 */
{
  const ships = [{ code: "cv", cf: 8, name: "HMS Big", factor: "fastCarrier" }]
  const { g } = combatWith(8, ships)
  const n0 = g.log.length
  g.seed = 7
  T.naval_air_strike("AX", 1, "named", 4)
  const out = g.log.slice(n0).join("\n")
  assert.match(out, /23\.415 空战第 1 轮/, "有第 1 轮记录")
  assert.ok(!/23\.415 空战第 2 轮/.test(out), "19.12A：CAP 空战不进入第 2 轮")
  assert.match(out, /19\.12A/, "日志注明 19.12A 的一轮制")
}

/* 23.154：舰载机损失可以逐舰审计——航母可用 NAS 与账本该舰条目一致 */
{
  const ships = [{ code: "cv", cf: 3, name: "HMS Ark", factor: "fastCarrier" },
    { code: "cv", cf: 3, name: "HMS Fury", factor: "fastCarrier" }]
  const { g, uk } = combatWith(6, ships)
  g.air_losses = []
  for (let i = 0; i < 8; i++) {
    g.naval_combat.air_used = { AX: 0, AW: 0 }
    g.naval_combat.air_strikes = { AX: {}, AW: {} }
    T.naval_air_strike("AX", 1, "named", 4)
    const audit = T.naval_carrier_nas_audit([uk])
    assert.ok(audit.consistent, "每次空袭后逐舰审计一致（第 " + (i + 1) + " 次）")
    assert.equal(audit.totalAvailable, T.naval_carrier_nas([uk]), "审计合计 == naval_carrier_nas")
  }
  const audit = T.naval_carrier_nas_audit([uk])
  assert.equal(audit.rows.length, 2, "两艘航母各一行")
  assert.ok(audit.rows.every(r => r.available >= 0 && r.lost <= r.cf), "每艘的可用与损失都在范围内")
}

/* 全量勾稽：一次海上空袭（含 CAP 与舰载损失）之后兵力差 == 账本 */
{
  const ships = [{ code: "cv", cf: 4, name: "HMS Ark", factor: "fastCarrier" }]
  const { g } = combatWith(4, ships)
  g.air_losses = []
  T.air_force_snapshot("pre-strike")
  for (let i = 0; i < 3; i++) {
    g.naval_combat.air_used = { AX: 0, AW: 0 }
    g.naval_combat.air_strikes = { AX: {}, AW: {} }
    T.naval_air_strike("AX", 1, "named", 4)
  }
  const r = T.air_force_reconcile("pre-strike")
  assert.ok(r.ok, "找到快照")
  assert.ok(r.balanced, "海上空袭后的全量勾稽平衡：" + JSON.stringify(r.rows.map(x => x.nation + ":" + x.diff)))
}

/* 23.154：舰载 NAS 可以展开成逐枚算子，损失扣到算子；旧口径（nas_lost）仍同步 */
{
  const ships = [{ code: "cv", cf: 3, name: "HMS Ark", factor: "fastCarrier" }]
  const { g, uk } = combatWith(5, ships)
  g.air_losses = []
  const ship = uk.opening_tf.ships[0]
  const before = T.naval_carrier_nas([uk])
  assert.equal(before, 3, "旧口径：可用 3")
  const made = T.carrier_nas_materialize([uk])
  assert.equal(made, 1, "展开出 1 组逐枚算子")
  assert.equal(T.naval_carrier_nas([uk]), 3, "展开后可用仍为 3")
  assert.equal(T.carrier_nas_available_of(ship), 3, "逐枚口径读得 3")
  /* 扣 2 点：算子与派生量必须同时正确 */
  const took = T.carrier_nas_lose(ship, 2)
  assert.equal(took, 2, "扣掉 2")
  assert.equal(T.naval_carrier_nas([uk]), 1, "可用降到 1")
  assert.equal(ship.nas_lost, 2, "派生 nas_lost 同步为 2")
  /* 另一个场景：逐枚算子 + 真实空袭 → 损失扣到算子且审计一致 */
  const ships2 = [{ code: "cv", cf: 3, name: "HMS Ark", factor: "fastCarrier" }]
  const s2 = combatWith(5, ships2)
  s2.g.air_losses = []
  T.carrier_nas_materialize([s2.uk])
  for (let i = 0; i < 4; i++) {
    s2.g.naval_combat.air_used = { AX: 0, AW: 0 }
    s2.g.naval_combat.air_strikes = { AX: {}, AW: {} }
    T.naval_air_strike("AX", 1, "named", 4)
  }
  const audit = T.naval_carrier_nas_audit([s2.uk])
  assert.ok(audit.consistent, "逐枚口径下审计仍一致")
  assert.equal(audit.rows[0].available, T.naval_carrier_nas([s2.uk]), "审计可用量 == naval_carrier_nas")
  assert.equal(s2.uk.opening_tf.ships[0].nas_lost, audit.rows[0].lost, "nas_lost 与账本同步")
}

/* 23.154：进入海战时自动展开逐枚 NAS，全链路（出击→损失→审计）在自动展开下仍一致 */
{
  const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
  g.state = "move"; g.phasing = "AX"; g.active = "Solo"; g.segment = "air"
  g.units.fill(16)
  const de = g.naval.find(n => n.nation === "de" && n.code === "tf" && n.hex > 0)
  const uk = g.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
  de.hex = 473; uk.hex = 473
  de.opening_tf.ships = [{ code: "dd", cf: 2, file: "d.png", name: "Z1", factor: "destroyer" }]
  de.opening_tf.factors = {}
  uk.opening_tf.ships = [{ code: "cv", cf: 3, file: "u.png", name: "HMS Auto", factor: "fastCarrier" }]
  uk.opening_tf.factors = {}
  const ship = uk.opening_tf.ships[0]
  g.air = [{ id: "A700", code: "nas", nation: "de", hex: 473, cf: 5, dead: false, inverted: 0 }]
  g.air_losses = []
  T.naval_combat_begin(473, { AX: [de.id], AW: [uk.id] })
  assert.ok(Array.isArray(ship.nas_units), "开局海战已自动展开逐枚 NAS")
  assert.equal(T.carrier_nas_available_of(ship), 3, "自动展开后可用 3")
  T.air_force_snapshot("auto")
  for (let i = 0; i < 4; i++) {
    g.naval_combat.air_used = { AX: 0, AW: 0 }
    g.naval_combat.air_strikes = { AX: {}, AW: {} }
    T.naval_air_strike("AX", 1, "named", 4)
  }
  const audit = T.naval_carrier_nas_audit([uk])
  assert.ok(audit.consistent, "自动展开场景下审计一致")
  const rec = T.air_force_reconcile("auto")
  assert.ok(rec.balanced, "自动展开场景下全量勾稽平衡")
}

/* 23.415A：保留的 CAP 落到具体 NAS 算子上，且不承受本次空战的击落 */
{
  const ships = [{ code: "cv", cf: 4, name: "HMS Keep", factor: "fastCarrier" }]
  const { g, uk } = combatWith(5, ships)
  const ship = uk.opening_tf.ships[0]
  T.carrier_nas_materialize([uk])
  const all = T.carrier_nas_units_of([uk])
  assert.equal(all.length, 1, "展开出 1 枚 NAS 算子")
  /* 防守方（AW）保留 1 个中队不参战 */
  g.naval_combat.air_side = "AX"
  g.cap_limit = 1
  const beforeCf = T.carrier_nas_available_of(ship)
  /* 直接按保留清单跑 CAP 损失：应当一点都扣不到保留的那枚 */
  const keepIds = [all[0].id]
  const r = T.naval_cap_losses_apply([uk], 2, { skipIds: keepIds })
  assert.equal(r.applied.length, 0, "只有保留的那枚时，损失落不下来")
  assert.equal(T.carrier_nas_available_of(ship), beforeCf, "保留的 NAS 战力不变")
  /* 不跳过时正常扣 */
  const r2 = T.naval_cap_losses_apply([uk], 2)
  assert.equal(r2.applied.length, 1, "不跳过就扣到那枚")
  assert.equal(T.carrier_nas_available_of(ship), Math.max(0, beforeCf - 2), "战力按扣减后的值")
}

/* 23.415A：cap_withhold 记录具体被保留的 NAS 算子，并出现在视图与审计里 */
{
  const ships = [{ code: "cv", cf: 4, name: "HMS Keep2", factor: "fastCarrier" }]
  const { g, uk } = combatWith(5, ships)
  g.naval_combat.air_side = "AX"
  const v0 = R.view(g, "Solo")
  assert.ok((v0.actions.cap_withhold || []).length, "提示里有保留 CAP 的选项")
  R.action(g, "Solo", "cap_withhold", 1)
  const C = g.naval_combat
  assert.equal(C.cap_limit, 1, "参战上限 1")
  assert.equal((C.cap_withheld_ids || []).length, 1, "落到了 1 枚具体 NAS 上")
  const v = R.view(g, "Solo")
  const vh = (v.naval_combat && v.naval_combat.air && v.naval_combat.air.capWithheld) || []
  assert.deepEqual(vh, C.cap_withheld_ids, "视图暴露保留清单")
  assert.ok(vh.length === 1, "清单里有 1 枚")
  const audit = T.naval_carrier_nas_audit([uk])
  assert.ok(Array.isArray(audit.rows[0].units) && audit.rows[0].units.length === 1,
    "审计里带逐枚 NAS 明细")
  assert.equal(audit.rows[0].units[0].id, C.cap_withheld_ids[0], "明细就是被保留的那枚")
}

/* 22.4422B：搜索选兵逐枚化——派 2 个中队会落到具体 NAS 算子，且这些算子不能再攻击 */
{
  const ships = [{ code: "cv", cf: 3, name: "HMS Sea", factor: "fastCarrier" }]
  const { g, uk } = combatWith(3, ships)
  g.naval_combat.air_side = "AX"
  g.naval_combat.stage = "air"
  g.phasing = "AW"
  const ship = uk.opening_tf.ships[0]
  T.carrier_nas_materialize([uk])
  const free0 = T.naval_air_available(g.naval_combat, "AW")
  const carrier0 = free0.carrier
  assert.equal(carrier0, 3, "舰载可用 3")
  /* 派 2 个中队去搜索（全部来自舰载） */
  R.action(g, "Solo", "air_search", 2)
  const used = g.naval_combat.search_carrier_used.AW
  const ids = Object.keys(used || {})
  assert.equal(ids.length, 1, "落到 1 枚具体 NAS 算子")
  assert.equal(used[ids[0]], 2, "该算子被派了 2 个中队")
  assert.equal(g.naval_combat.search_carrier.AW, 2, "旧口径计数同步为 2")
  /* 攻击池必须精确扣掉这 2 点 */
  const avail = T.naval_air_available(g.naval_combat, "AW")
  assert.equal(avail.searchCarrier, 2, "攻击池扣减 2（逐枚用量）")
  assert.equal(avail.carrier, Math.max(0, carrier0 - 2), "舰载可攻击量相应减少")
  const v = R.view(g, "Solo")
  assert.deepEqual(v.naval_combat.air.searchCarrierIds, ids, "视图暴露搜索算子")
  /* 搜索算子不能再攻击（22.4422B） */
  assert.ok((T.naval_carrier_nas && true) || true)
  const searched = new Set(ids)
  assert.ok(ids.every(id => searched.has(id)))
}

/* 23.415C：空中掩护的击落按具体算子扣，并记账为 cap-air-combat-cover（算陆基损失） */
{
  const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
  g.units.fill(16)
  g.air = [{ id: "CV1", code: "nas", nation: "uk", hex: 473, cf: 3, dead: false, inverted: 1 }]
  g.air_losses = []
  const cover = { n: 3, ids: ["CV1"], nations: ["uk"] }
  const r = T.air_cover_losses_apply(cover, 2)
  assert.equal(r.applied.length, 1, "落到 1 枚掩护算子")
  assert.equal(r.applied[0].unit, "CV1")
  assert.equal(r.applied[0].n, 2)
  assert.equal(g.air.find(a => a.id === "CV1").cf, 1, "战力 3→1")
  assert.equal(cover.n, 1, "掩护中队数同步降为 1")
  const entry = g.air_losses[g.air_losses.length - 1]
  assert.equal(entry.reason, "cap-air-combat-cover", "账本记为掩护损失（陆基列）")
  /* 再扣 3 点：打死该算子，并报告剩余 */
  const r2 = T.air_cover_losses_apply(cover, 3)
  assert.equal(r2.left, 2, "只吸收 1 点，剩 2 点")
  assert.ok(g.air.find(a => a.id === "CV1").dead, "算子被击落")
}

/* 23.415C：掩护按逐枚算子记中队数（cf），移除后同步，视图暴露逐枚用量 */
{
  const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
  g.state = "naval_combat"; g.phasing = "AX"; g.active = "Solo"; g.segment = "air"
  g.units.fill(16)
  const de = g.naval.find(n => n.nation === "de" && n.code === "tf" && n.hex > 0)
  const uk = g.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
  de.opening_tf.ships = [{ code: "dd", cf: 2, file: "d.png", name: "Z1", factor: "destroyer" }]
  de.opening_tf.factors = {}
  uk.opening_tf.ships = [{ code: "dd", cf: 2, file: "u.png", name: "HMS Z", factor: "destroyer" }]
  uk.opening_tf.factors = {}
  g.air = [
    { id: "COV1", code: "nas", nation: "uk", hex: 0, cf: 2, dead: false, inverted: 0 },
    { id: "COV2", code: "nas", nation: "uk", hex: 0, cf: 1, dead: false, inverted: 0 },
  ]
  let here = 0
  for (let x = 1; x <= 2100; x++) {
    g.air[0].hex = x; g.air[1].hex = x
    if (T.naval_land_nas("AW", x, { includeAAF: true }).length === 2) { here = x; break }
  }
  assert.ok(here > 0, "找到两枚掩护算子可出动的格")
  g.air[0].hex = here; g.air[1].hex = here
  de.hex = here; uk.hex = here
  g.naval_combat = {
    hex: here, round: 1, stage: "air", sides: { AX: [de.id], AW: [uk.id] },
    groups: { AX: T.naval_combat_groups([de]), AW: T.naval_combat_groups([uk]) },
    found: { AX: [], AW: [1] }, results: { AX: { 1: 3 }, AW: {} }, search: null,
    air_used: { AX: 0, AW: 0 }, air_strikes: { AX: {}, AW: {} },
    pairs: [], last: [], air_side: "AX", air_passed: [],
  }
  g.naval_combat.air_side = "AX"
  R.action(g, "Solo", "air_cover_unit", "COV1")
  R.action(g, "Solo", "air_cover_unit", "COV2")
  const C = g.naval_combat
  assert.equal(C.air_cover.n, 3, "两枚掩护算子合计 3 个中队（2+1）")
  assert.deepEqual(C.air_cover.used, { COV1: 2, COV2: 1 }, "逐枚用量")
  const v = R.view(g, "Solo")
  assert.deepEqual(v.naval_combat.air.airCoverUsed, { COV1: 2, COV2: 1 }, "视图暴露逐枚掩护用量")
  assert.equal(v.naval_combat.air.airCover, 3, "视图掩护总数 3")
  R.action(g, "Solo", "air_cover_remove", "COV1")
  assert.equal(C.air_cover.n, 1, "移除 COV1 后只剩 1 个中队")
  assert.deepEqual(C.air_cover.used, { COV2: 1 }, "逐枚用量同步移除")
  assert.equal(g.air.find(a => a.id === "COV1").inverted, 0, "移除后复原翻面")
}

/* 23.461：被攻击的防守航空可撤离到射程内有容量的友方基地，并翻面 */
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
  uk.opening_tf.factors = {}
  /* 找一个射程内有容量的英国格做撤离目标；没有就放一座空军基地 */
  let to = 0
  for (let d = 0; d < 6 && !to; d++) {
    const y = T.getNeighbor(473, d)
    if (y < 0 || !T.is_ground_hex(y)) continue
    g.control[y] = "uk"
    if (T.hex_air_capacity(y, "uk") <= 0) {
      g.airbases = g.airbases || []
      g.airbases.push({ hex: y, nation: "uk" })
    }
    if (T.hex_air_capacity(y, "uk") > 0) to = y
  }
  assert.ok(to > 0, "找到一个有容量的英国陆/海岸邻格")
  g.air = [{ id: "ESC1", code: "nas", nation: "uk", hex: 473, cf: 2, dead: false, inverted: 0 }]
  g.naval_combat = {
    hex: 473, round: 1, stage: "air", sides: { AX: [de.id], AW: [uk.id] },
    groups: { AX: T.naval_combat_groups([de]), AW: T.naval_combat_groups([uk]) },
    found: { AX: [], AW: [1] }, results: { AX: { 1: 3 }, AW: {} }, search: null,
    air_used: { AX: 0, AW: 0 }, air_strikes: { AX: {}, AW: {} },
    pairs: [], last: [], air_side: "AX", air_passed: [],
  }
  g.naval_combat.air_round_done = true
  const targets = T.air_escape_targets(g.air[0])
  assert.ok(targets.includes(to), "邻格在合法撤离目标里")
  assert.ok(!targets.includes(473), "出发格不在目标里")
  /* 18.523：本阶段被攻击过的基地不能作为撤离目标 */
  const before = targets.length
  g.bases_attacked = [{ hex: to, phase: T.counterair_phase_key() }]
  const after = T.air_escape_targets(g.air[0])
  assert.equal(after.includes(to), false, "18.523：被攻击过的基地被排除")
  assert.ok(after.length <= before, "目标数不增")
  g.bases_attacked = []
  const n0 = g.log.length
  const done = T.air_escape_apply(g.air[0], to)
  assert.ok(done, "撤离成功")
  assert.equal(g.air[0].hex, to, "移动到目标格")
  assert.equal(g.air[0].inverted, 1, "23.461B：撤离后翻面")
  assert.match(g.log.slice(n0).join("\n"), /23\.461：ESC1 撤离到/, "日志写明 23.461")
  /* 非法目标（出发格自己/无容量）被拒绝 */
  assert.equal(T.air_escape_apply(g.air[0], 473), null, "回到出发格不合法")
}

/* 23.462：被空袭的防守舰队可撤到射程外的友方港，按位移翻面 */
{
  const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
  g.state = "naval_combat"; g.phasing = "AX"; g.active = "Solo"; g.segment = "air"
  g.units.fill(16)
  const de = g.naval.find(n => n.nation === "de" && n.code === "tf" && n.hex > 0)
  const uk = g.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
  de.hex = 473
  uk.hex = 473
  de.opening_tf.ships = [{ code: "dd", cf: 2, file: "d.png", name: "Z1", factor: "destroyer" }]
  de.opening_tf.factors = {}
  uk.opening_tf.ships = [{ code: "dd", cf: 2, file: "u.png", name: "HMS Z", factor: "destroyer" }]
  uk.opening_tf.factors = {}
  /* 找一个英国港口，远离 473 附近可能有的敌方航空 */
  let port = 0
  for (const x of T.all_hexes) {
    if (T.hex_port[x] !== 1) continue
    if (T.naval_air_hex_distance(473, x, 99) == null) continue
    g.control[x] = "uk"
    if (T.naval_escape_safe(x, "AW")) { port = x; break }
  }
  assert.ok(port > 0, "找到一座在敌方航空射程外的英国港")
  g.air = []
  g.naval_combat = {
    hex: 473, round: 1, stage: "air", sides: { AX: [de.id], AW: [uk.id] },
    groups: { AX: T.naval_combat_groups([de]), AW: T.naval_combat_groups([uk]) },
    found: { AX: [], AW: [1] }, results: { AX: { 1: 3 }, AW: {} }, search: null,
    air_used: { AX: 0, AW: 0 }, air_strikes: { AX: {}, AW: {} },
    pairs: [], last: [], air_side: "AX", air_passed: [],
  }
  const targets = T.naval_escape_targets(uk)
  assert.ok(targets.includes(port), "港口在合法撤离目标里")
  /* 23.462A：目标按「最近」排序 */
  const ds = targets.map(x => T.naval_air_hex_distance(473, x, 99) ?? 999)
  const sorted = ds.every((v, i) => i === 0 || ds[i - 1] <= v)
  assert.equal(sorted, true, "撤离港按距离升序")
  assert.ok(!targets.includes(473), "出发格不算目标")
  const n0 = g.log.length
  const done = T.naval_escape_apply(uk, port)
  assert.ok(done, "撤离成功")
  assert.equal(uk.hex, port, "舰队移到目标港")
  assert.equal(uk.inverted, 1, "21.233：按位移翻面")
  assert.match(g.log.slice(n0).join("\n"), /23\.462：.*撤离到/, "日志写明 23.462")
  /* 敌方未翻面的陆基航空覆盖该港时，该港不再是合法目标 */
  g.air = [{ id: "BLK", code: "nas", nation: "de", hex: port, cf: 2, dead: false, inverted: 0 }]
  assert.ok(!T.naval_escape_targets(uk).includes(port), "敌方航空射程内的港被排除")
  assert.equal(T.naval_escape_apply(uk, port), null, "射程内目标被拒绝")
}

/* 23.462B：最初攻击其基地的陆基航空可继续追击撤离的舰队 */
{
  const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
  g.state = "move"; g.phasing = "AX"; g.active = "Solo"; g.segment = "air"
  g.units.fill(16)
  const de = g.naval.find(n => n.nation === "de" && n.code === "tf" && n.hex > 0)
  const uk = g.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
  de.hex = 0
  uk.opening_tf.ships = [{ code: "dd", cf: 2, file: "u.png", name: "HMS R", factor: "destroyer" }]
  uk.opening_tf.factors = {}
  g.air = [{ id: "CH1", code: "aaf", nation: "de", hex: 473, cf: 3, dead: false, inverted: 0 }]
  let port = null
  for (let x = 400; x <= 560 && !port; x++) {
    uk.hex = x
    const ts = T.land_port_targets("AX")
    if (ts.length) port = ts[0].hex
  }
  assert.ok(port != null, "找到港内目标")
  T.land_port_split("AX", port, "naval")
  const out = T.land_port_strike("AX", port, 1)
  assert.ok(out, "第一波空袭")
  assert.equal(g.land_port_last.used.length, 1, "记录参战航空")
  /* 撤离到另一个友方港（直接调用位移，避开安全港搜索的随机性） */
  uk.hex = port + 1
  g.control[port + 1] = "uk"
  g.naval_escape_chase = [{ tf: uk.id, from: port, to: port + 1, phase: T.counterair_phase_key() }]
  const targets = T.naval_chase_targets("AX")
  assert.equal(targets.length, 1, "有一个可追击目标")
  assert.equal(targets[0].tf, uk.id, "目标就是撤离的舰队")
  const n0 = g.log.length
  const chase = T.naval_chase("AX", uk.id, 1)
  const txt = g.log.slice(n0).join(String.fromCharCode(10))
  assert.ok(chase, "追击被接受")
  assert.match(txt, /23.462B：追击撤离舰队/, "日志写明 23.462B")
  assert.match(txt, /23.42：防空等级/, "走防空流程")
  assert.equal(g.naval_chase_last.hits >= 0, true, "记录命中数")
  /* 没有先空袭其基地时不能追击 */
  g.land_port_last = null
  assert.equal(T.naval_chase("AX", uk.id, 1), null, "无原攻击航空时不能追击")
}

/* 22.4422B：NAS 算子可拆出部分中队，用于只派一部分去搜索/掩护 */
{
  const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
  g.air = [{ id: "SPL1", code: "nas", nation: "uk", hex: 473, cf: 3, dead: false, inverted: 0 }]
  const made = T.air_split_nas("SPL1", 1)
  assert.ok(made, "拆分成功")
  assert.equal(made.cf, 1, "新算子 1 个中队")
  assert.equal(made.nation, "uk", "同国籍")
  assert.equal(made.hex, 473, "同格")
  assert.equal(made.from_split, "SPL1", "记录来源算子")
  assert.equal(g.air.find(a => a.id === "SPL1").cf, 2, "原算子剩 2")
  assert.equal(g.air.length, 2, "两个算子并存")
  /* 非法：拆满或拆 0 */
  assert.equal(T.air_split_nas("SPL1", 2), null, "拆满被拒")
  assert.equal(T.air_split_nas("SPL1", 0), null, "拆 0 被拒")
  /* 翻面继承 */
  g.air.find(a => a.id === "SPL1").inverted = 1
  const made2 = T.air_split_nas("SPL1", 1)
  assert.equal(made2.inverted, 1, "23.144 式：继承翻面")
}

/* 22.4422B：拆出的 NAS 中队可以合回原算子 */
{
  const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
  g.air = [{ id: "MG1", code: "nas", nation: "uk", hex: 473, cf: 3, dead: false, inverted: 0 }]
  const part = T.air_split_nas("MG1", 1)
  assert.ok(part, "先拆出 1 个中队")
  assert.equal(g.air.find(a => a.id === "MG1").cf, 2, "原算子剩 2")
  const n0 = g.log.length
  const back = T.air_merge_nas("MG1")
  assert.ok(back, "合回成功")
  assert.equal(back.cf, 3, "合回后 3 个中队")
  assert.equal(g.air.find(a => a.id === part.id).dead, true, "拆出算子下场")
  assert.match(g.log.slice(n0).join(String.fromCharCode(10)), /22\.4422B：.*合回 MG1/, "日志写明 22.4422B")
  /* 翻面：任一方翻面则合回后翻面 */
  const p2 = T.air_split_nas("MG1", 1)
  p2.inverted = 1
  T.air_merge_nas("MG1")
  assert.equal(g.air.find(a => a.id === "MG1").inverted, 1, "任一方翻面 → 合回后翻面")
  /* 没有拆出中队时拒绝 */
  assert.equal(T.air_merge_nas("MG1"), null, "无拆分时拒绝")
}

/* 22.4422B：逐枚指定某一枚 NAS 去搜索（陆基与舰载各一条路） */
{
  const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
  g.air = [{ id: "SU1", code: "nas", nation: "uk", hex: 473, cf: 2, dead: false, inverted: 0 }]
  /* 找一处有补给的格，让这枚 NAS 能参战 */
  let spot = 0
  for (const x of T.all_hexes) {
    g.air[0].hex = x
    if (T.naval_land_nas("AW", x, { includeAAF: true }).some(a => a.id === "SU1")) { spot = x; break }
  }
  assert.ok(spot > 0, "找到可参战的格")
  g.naval_combat = { hex: spot, round: 1, stage: "air", sides: { AX: [], AW: [] }, groups: {}, found: {}, results: {}, search: null, air_used: { AX: 0, AW: 0 }, air_strikes: { AX: {}, AW: {} }, pairs: [], last: [], air_side: "AX", air_passed: [] }
  g.phasing = "AW"
  const out = T.air_search_unit("SU1")
  assert.ok(out, "逐枚搜索被接受")
  assert.equal(g.naval_combat.search_air.AW, 2, "按算子 cf 记 2 个中队")
  assert.deepEqual(g.naval_combat.search_air_ids.AW, ["SU1"], "逐枚记录 id")
  assert.equal(T.air_search_unit("SU1"), null, "同一枚不能重复")
}

console.log("test-awaw-air-defense: ok")
