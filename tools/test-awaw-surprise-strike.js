"use strict"

/* P2-N11 惊喜空袭（§22.461A、§23.7411–23.7413）：
 * 资格（舰载机、发现敌群且自己未被发现、每轮一次、该群首击）、掷骰修正
 * （对敌群 2 个搜索结果 +1、3 个以上 +2）、等级效果（≥2 防空 −1、≥3 对舰 +1、≥4 削减 CAP、≥7 暴击占位）。 */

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

/* 造一个空袭阶段：德国 TF 带一艘 CV（载机 3），英国群被发现、德群未被发现。 */
function scene(opts = {}) {
  const g = setup()
  const de = g.naval.find(n => n.nation === "de" && n.code === "tf" && n.hex > 0)
  const uk = g.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
  de.hex = 473
  uk.hex = 473
  if (!opts.noCarrier)
    de.opening_tf.ships = [{ code: "cv", cf: 3, file: "de_cv.png", name: "Graf Zeppelin", factor: "fastCarrier" }]
  de.opening_tf.factors = {}
  uk.opening_tf.ships = [{ code: "ca", cf: 2 }, { code: "dd", cf: 1 }]
  if (opts.landNas)
    g.air.push({ id: "A800", code: "nas", nation: "de", hex: 473, cf: 2, dead: false, inverted: 0 })
  g.naval_combat = {
    hex: 473, round: 1, stage: "air", sides: { AX: [de.id], AW: [uk.id] },
    groups: { AX: T.naval_combat_groups([de]), AW: T.naval_combat_groups([uk]) },
    found: { AX: [], AW: opts.selfFound ? [1] : [1] },
    results: { AX: { 1: opts.results ?? 1 }, AW: {} }, search: null,
    air_used: { AX: 0, AW: 0 }, air_strikes: { AX: {}, AW: {} },
    pairs: [], last: [], air_side: "AX", air_passed: [], surprise_done: false,
  }
  if (opts.selfFound) g.naval_combat.found.AX = [1]
  g.state = "naval_combat"
  return { g, de, uk }
}

/* ---------- 掷骰修正（23.74122） ---------- */
const fakeC = (n) => ({ results: { AX: { 1: n } } })
assert.equal(T.naval_surprise_level(fakeC(1), "AX", 1, 3), 3, "一个搜索结果无修正")
assert.equal(T.naval_surprise_level(fakeC(2), "AX", 1, 3), 4, "两个搜索结果 +1")
assert.equal(T.naval_surprise_level(fakeC(3), "AX", 1, 3), 5, "三个及以上 +2")
assert.equal(T.naval_surprise_level(fakeC(4), "AX", 1, 6), 7, "上限 7")
assert.equal(T.naval_surprise_level(fakeC(1), "AX", 1, 0), 1, "最低 1 级")

/* ---------- 等级效果（23.7413） ---------- */
assert.deepEqual(T.naval_surprise_effects(1),
  { level: 1, adDown: 0, attackDrm: 0, lessCap: 0, critical: false }, "1 级：只取得惊喜")
assert.deepEqual(T.naval_surprise_effects(2),
  { level: 2, adDown: 1, attackDrm: 0, lessCap: 0, critical: false }, "2 级：防空 −1")
assert.deepEqual(T.naval_surprise_effects(3),
  { level: 3, adDown: 1, attackDrm: 1, lessCap: 0, critical: false }, "3 级：再 +1 对舰")
assert.deepEqual(T.naval_surprise_effects(5),
  { level: 5, adDown: 1, attackDrm: 1, lessCap: 2, critical: false }, "5 级：防守少 2 个中队")
assert.deepEqual(T.naval_surprise_effects(7),
  { level: 7, adDown: 1, attackDrm: 1, lessCap: 4, critical: true }, "7 级：暴击")

/* ---------- 资格（23.7411） ---------- */
{
  const { g } = scene()
  assert.equal(T.naval_surprise_eligible(g.naval_combat, "AX", 1), null, "有舰载机 + 未被发现 → 可惊喜")
  const v = view(g)
  assert.ok((v.actions.air_strike || []).some(a => String(a).endsWith(":surprise")),
    "面板下发惊喜空袭参数")
}
{
  const { g } = scene({ selfFound: true })
  assert.notEqual(T.naval_surprise_eligible(g.naval_combat, "AX", 1), null,
    "本方群也被发现 → 不能惊喜（23.7411B）")
}
{
  const { g } = scene({ noCarrier: true, landNas: true })
  assert.match(T.naval_surprise_eligible(g.naval_combat, "AX", 1) || "", /舰载机/,
    "只有陆基海航 → 不能惊喜（23.7411A）")
}
{
  const { g } = scene()
  g.naval_combat.surprise_done = true
  assert.match(T.naval_surprise_eligible(g.naval_combat, "AX", 1) || "", /本轮/,
    "每轮只能用一次（23.7411）")
}
{
  const { g } = scene()
  g.naval_combat.air_strikes.AX[1] = 1
  assert.match(T.naval_surprise_eligible(g.naval_combat, "AX", 1) || "", /已空袭/,
    "对该群的第二次空袭只能是普通空袭（23.7411C）")
}
{
  const { g } = scene()
  g.naval_combat.found.AW = []
  assert.match(T.naval_surprise_eligible(g.naval_combat, "AX", 1) || "", /未被发现/,
    "没发现敌群就不能空袭，更不能惊喜")
}

/* ---------- 实战：惊喜空袭写日志、置标记、交棒 ---------- */
{
  const { g, de } = scene({ results: 2 })
  const key = view(g).actions.air_strike.find(a => String(a).endsWith(":surprise"))
  assert.ok(key, "有惊喜空袭动作")
  const logLen = g.log.length
  const out = act(g, "air_strike", key)
  const lines = out.log.slice(logLen).join("\n")
  assert.match(lines, /23\.7413 惊喜空袭：掷 \d+ → 等级 \d+/, "日志写明惊喜等级")
  assert.ok(out.naval_combat.surprise_done, "本轮惊喜已用")
  assert.ok(out.naval_combat.surprise_level >= 1, "记录惊喜等级")
  assert.match(lines, /防空等级/, "惊喜后仍走防空骰")
  assert.ok(out.naval_combat.air_used.AX > 0, "记录出击机数")
  /* 同一轮不能再惊喜 */
  out.naval_combat.stage = "air"
  out.naval_combat.air_side = "AX"
  assert.match(T.naval_surprise_eligible(out.naval_combat, "AX", 1) || "", /本轮|已空袭/,
    "第二次惊喜被拒")
  /* 新一轮重置：按合法路径走（空袭阶段不能直接 combat_continue，动作受下发列表门控） */
  let ng = act(out, "air_pass")
  ng = act(ng, "air_pass")
  ng = act(ng, "combat_round")
  ng = act(ng, "combat_continue")
  assert.equal(ng.naval_combat.surprise_done, false, "新一轮惊喜标记清零")
  assert.equal(ng.naval_combat.surprise_level, 0, "新一轮惊喜等级清零")
}

console.log("test-awaw-surprise-strike: ok")
