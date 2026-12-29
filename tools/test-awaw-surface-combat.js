"use strict"

/* P2-N05 步骤 3–4：Naval Attack Table（§20.51/§22.55）与水面交战（§22.53–22.55）
 * → 命中分配与损伤（§20.51/20.511）→ 交战轮与撤出（§22.54H/§22.6）
 * → 返航、翻面与交还原阶段（§21.222/§22.26/§22.7）。 */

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
const act = (g, verb, arg) => {
  /* 22.431：编组后的舰载航空分配先确认（无 CAP/反空袭）再进入原流程。 */
  if (g && g.state === "naval_combat" && g.naval_combat && g.naval_combat.stage === "carrier_air") {
    g = R.action(g, "Solo", "naval_carrier_confirm", view(g).actions.naval_carrier_confirm[0])
    if (g.naval_combat && g.naval_combat.stage === "carrier_air") g = R.action(g, "Solo", "naval_carrier_confirm", view(g).actions.naval_carrier_confirm[0])
  }
  const offered = g.state === "naval_combat" && view(g).actions[verb]
  return R.action(g, "Solo", verb, arg ?? (Array.isArray(offered) ? offered[0] : undefined))
}

/* ---------- Naval Attack Table（表体逐行转写） ---------- */
assert.equal(T.NAVAL_ATTACK_TABLE.length, 23, "印刷表 23 行")
assert.equal(T.NAVAL_ATTACK_TABLE.every(r => r.hits.length === 11), true, "每行 11 列（骰子 2..12+）")
assert.deepEqual(T.NAVAL_ATTACK_TABLE[0].hits, [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1], "首行 FF1 与实表一致")
assert.deepEqual(T.NAVAL_ATTACK_TABLE[11].hits, [3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8], "FF25 行与实表一致")
assert.deepEqual(T.NAVAL_ATTACK_TABLE[22].hits, [8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13], "末行与实表一致")
/* FF 分档：低档逐格、之后按印刷表的区间 */
const rowOf = f => T.naval_attack_row(f).ff
assert.equal(rowOf(1), "1"); assert.equal(rowOf(2), "2"); assert.equal(rowOf(3), "3")
assert.equal(rowOf(4), "4"); assert.equal(rowOf(5), "5-6"); assert.equal(rowOf(6), "5-6")
assert.equal(rowOf(7), "7-9"); assert.equal(rowOf(9), "7-9"); assert.equal(rowOf(10), "10-12")
assert.equal(rowOf(12), "10-12"); assert.equal(rowOf(13), "13-15"); assert.equal(rowOf(18), "16-18")
assert.equal(rowOf(21), "19-21"); assert.equal(rowOf(24), "22-24"); assert.equal(rowOf(25), "25")
assert.equal(rowOf(26), "-", "超过 25 战力接印刷表后续行")
/* 骰子 < 2 当 2；修正后超过 12 落 12+ 列（22.55） */
const hits = (f, d) => T.naval_attack_hits(f, d)
assert.equal(hits(5, 1), hits(5, 2), "骰子小于 2 按 2 处理")
assert.equal(hits(5, 2), 0)
assert.equal(hits(6, 7), 1)
assert.equal(hits(25, 12), 8)
assert.equal(hits(25, 30), hits(25, 12), "超过 12 用 12+ 列")
assert.equal(hits(1, 12), 1)

/* ---------- 国籍 DRM（22.552A） ---------- */
const drm = (n, s) => T.naval_ship_drm(n, s)
assert.equal(drm("jp"), 3); assert.equal(drm("de"), 2); assert.equal(drm("uk"), 2)
assert.equal(drm("us"), 2); assert.equal(drm("it"), 1); assert.equal(drm("fr"), 1)
assert.equal(drm("ru"), 0); assert.equal(drm("gr"), 0)
assert.equal(drm("de", { code: "bb", cf: 5 }), 3, "五战力战列舰 +1")
assert.equal(drm("us", { code: "cv", cf: 3 }), 0, "美军 CV −2")
assert.equal(drm("jp", { code: "cvl", cf: 2 }), 1, "日军 CVL −2")
assert.equal(drm("de", { code: "cvl", cf: 2 }), 1, "德军 CVL −1")
assert.equal(drm("uk", { code: "cvb", cf: 4 }), 1, "CVB −1")
/* 同方取最低；五战力 +1 只加在该舰上 */
const force = [
  { nation: "uk", opening_tf: { ships: [{ code: "cv", cf: 3 }, { code: "bb", cf: 4 }] } },
  { nation: "uk", opening_tf: { ships: [{ code: "bb", cf: 5 }] } },
]
assert.equal(T.naval_force_drm(force), 0, "含 CV 的编队取最低 DRM")

/* ---------- 大舰排序（22.54A） ---------- */
const cap = (cf, factor, hitsN, nation, name) => ({ unit: { nation }, ship: { cf, factor, hits: hitsN, name } })
const ranked = [cap(2, "slowCapital", 0, "de", "2slow"), cap(4, "fastCapital", 0, "de", "4fast"),
  cap(4, "slowCapital", 0, "de", "4slow0"), cap(4, "slowCapital", 1, "de", "4slow1")]
  .sort(T.capital_rank).map(c => c.ship.name)
assert.deepEqual(ranked, ["4fast", "4slow0", "4slow1", "2slow"],
  "大舰先、同尺寸快舰先、同尺寸同速中弹少者先")

/* ---------- 完整交战流程：拦截 → 交战 → 撤出 → 返航 ---------- */
let g = setup()
const ger = T.intercept_candidates("AX", { side: "AX", ships: [], path: [] })
assert.ok(ger.length >= 0)
const germanTf = g.naval.filter(n => n.nation === "de" && n.code === "tf" && n.hex > 0)
  .sort((a, b) => (b.opening_tf.factors.slowCapital + b.opening_tf.factors.fastCapital) -
    (a.opening_tf.factors.slowCapital + a.opening_tf.factors.fastCapital))[0]
const ukTf = g.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
assert.ok(germanTf && ukTf, "德国/英国 TF 都在地图上")

g = act(g, "select_naval", germanTf.id)
const dests = view(g).actions.naval_move || []
assert.ok(dests.length, "换基地有目标港")
g = act(g, "naval_move", dests[0])
assert.equal(g.state, "naval_interception", "换基地申报进入拦截窗口")
const path = g.intercept.mission.path
/* 拦截舰放在航路相邻海格：距离 0 → 当轮必到位，流程可复现 */
ukTf.hex = path[1]
g = act(g, "intercept_hex", String(path[1]))
g = act(g, "intercept_ship", ukTf.id)
g = act(g, "intercept_roll")
assert.equal(view(g).actions.undo, undefined, "掷骰后撤回已锁")
g = act(g, "counter_pass")
if (g.state === "naval_interception") g = act(g, "intercept_continue")
assert.equal(g.state, "naval_combat", "进入水面交战（22.54）")
assert.ok(view(g).naval_combat, "视图暴露交战面板数据")
const before = JSON.stringify(g.naval_combat.sides)
/* 第 1 轮：搜索（22.45）→ 空袭（23.44）→ 舰队交战 */
g = act(g, "combat_search")
if (g.naval_combat.stage !== "air") console.log("DBG-STAGE:", JSON.stringify(g.naval_combat.stage), JSON.stringify(g.naval_combat.carrier_air), JSON.stringify(g.log.slice(-4)))
assert.equal(g.naval_combat.stage, "air", "搜索后进入空袭阶段（22.41G，23.44）")
g = act(g, "combat_round")
assert.equal(g.naval_combat.stage, "after", "一轮打完进入可撤出阶段（22.54H）")
assert.ok(g.naval_combat.last.length > 0, "有逐舰命中记录")
assert.ok(typeof g.naval_combat.last[0] === "string")
/* 再打一轮（22.54 连续轮） */
g = act(g, "combat_continue")
assert.ok(["carrier_air", "search"].includes(g.naval_combat.stage), "再开一轮先重新分配/搜索（22.411B）")
assert.equal(g.naval_combat.round, 2)
g = act(g, "combat_search")
g = act(g, "combat_round")
/* 撤出 AW（英方）→ 交战结束、返航、翻面、阶段恢复 */
const ukHexBefore = ukTf.hex
g = act(g, "withdraw_aw")
assert.equal(g.state, "move", "撤出后交还原阶段（22.7）")
assert.equal(g.naval_combat, undefined, "交战状态已清理")
const ukAfter = g.naval.find(n => n.id === ukTf.id)
assert.equal(ukAfter.inverted, 1, "参战舰返航后翻面（22.26/21.31）")
assert.equal(ukAfter.moved, 1, "本回合不能再动")
assert.equal(ukAfter.hex, ukHexBefore, "返航回出发港")
assert.ok(g.log.some(l => /22\.(6|7)/.test(l)), "日志写明撤出/结束依据")

/* ---------- 打到一方全灭：交战自动结束 ---------- */
let g2 = setup()
const de2 = g2.naval.filter(n => n.nation === "de" && n.code === "tf" && n.hex > 0)[0]
let enemy = g2.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
/* 英方只留一个驱逐舰因子：几轮内必被清空（20.51 一战力单位每命中沉一因子） */
enemy.opening_tf.factors = { fastCapital: 0, slowCapital: 0, cruiser: 0, destroyer: 1 }
enemy.opening_tf.ships = []
enemy.cf = 1
g2.naval_combat = {
  hex: 522, round: 1, stage: "search", pending: true, last: [],
  sides: { AX: [de2.id], AW: [enemy.id] },
  groups: { AX: T.naval_combat_groups([de2]), AW: T.naval_combat_groups([enemy]) },
  found: { AX: [], AW: [] }, search: null, pairs: [],
}
g2.state = "naval_combat"
de2.hex = 522; enemy.ship_base = enemy.hex
let rounds = 0
while (g2.state === "naval_combat" && rounds++ < 40) {
  const st = g2.naval_combat.stage
  if (st === "search") g2 = act(g2, "combat_search")
  else if (st === "air" || st === "fleet") g2 = act(g2, "combat_round")
  else g2 = act(g2, "combat_continue")
}
assert.ok(rounds < 40, "交战能靠 22.7 收敛，不会卡死")
assert.equal(g2.state, "move", "全灭/撤出后阶段恢复")
assert.equal(g2.naval_combat, undefined)
assert.equal(enemy.cf, 0, "一战力单位被击沉后战力归零")

console.log("test-awaw-surface-combat: ok")
