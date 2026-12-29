"use strict"

/* P2-N05 欧洲水面海战与返航 — 步骤 1–2：
 * 任务申报与航路 → 拦截资格与拦截格 → 逐支舰队掷骰与迟到轮次（22.21–22.24）
 * → 反拦截窗口（22.25–22.26）→ 水面交战入场（22.141/22.161，步骤 3 待接）。 */

const assert = require("node:assert/strict")
const R = require("../rules")
const D = require("../data")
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
const tfOf = (g, nation) => g.naval.find(n => n.nation === nation && n.code === "tf" && n.hex > 0)

/* ---------- 航路申报（22.12/22.13） ---------- */
const ports = Object.keys(D.hex_port).map(Number)
const german = ports.filter(x => D.hex_nation[x] === "de" && D.hex_port[x])
const route = T.sea_path(german[0], german[1])
assert.ok(route, "两个德国港之间应有海路")
assert.equal(route.path.length, route.distance + 1)
assert.equal(route.path[0], german[0])
assert.equal(route.path[route.path.length - 1], german[1])
assert.ok(route.distance <= 40, "海路申报上限 40 格")
assert.equal(T.sea_path(german[0], german[0]).distance, 0)

/* ---------- 拦截骰数（22.21） ---------- */
const dice = ctx => T.intercept_dice_count(ctx)
assert.equal(dice({ activity: "patrol", tfs: 1 }).count, 3, "巡逻 = 基础 2 + 1 TF")
assert.equal(dice({ activity: "counter", tfs: 1 }).count, 3, "拦截格内反拦截 = 基础 2 + 1 TF")
assert.equal(dice({ activity: "base_change", tfs: 1 }).count, 1, "换基地 = 每支在编 TF 1")
assert.equal(dice({ activity: "base_change", tfs: 3 }).count, 3, "三支 TF 三骰")
assert.equal(dice({ activity: "base_change" }).count, 0, "无关因素时不掷骰（22.21 说明）")
assert.equal(dice({ activity: "patrol", tfs: 1, ground: 9 }).count, 6, "地面部队上限 +3")
assert.equal(dice({ activity: "patrol", tfs: 1, air: 9 }).count, 6, "空中侦察上限 +3")
assert.equal(dice({ activity: "patrol", tfs: 1, subs: 9 }).count, 6, "潜艇上限 +3")
assert.equal(dice({ activity: "patrol", tfs: 1, codebreaking: 5 }).count, 4, "密码上限 +1")
assert.equal(dice({ activity: "patrol", tfs: 1, slow: 1 }).count, 2, "慢速舰/潜艇 −1")
assert.equal(dice({ activity: "patrol", tfs: 1, attempts: 2 }).count, 1, "重复拦截每次 −1")
assert.equal(dice({ activity: "base_change", slow: 3 }).count, 0, "不会出现负骰")

/* ---------- 迟到轮次（22.23/22.24） ---------- */
const arr = (total, distance, theater = "europe") => T.intercept_arrival(total, distance, theater)
assert.equal(arr(6, 6), 1, "总点数刚好等于距离 → 第一轮到位")
assert.equal(arr(9, 6), 1, "超过距离 → 第一轮到位")
for (let over = 1; over <= 4; over++) assert.equal(arr(6 - over, 6), 2, `欧洲超出 ${over} 格 → 第二轮`)
assert.equal(arr(1, 6), 3, "欧洲超出 5 格 → 第三轮")
assert.equal(arr(0, 6), 3, "欧洲超出 6 格 → 第三轮")
assert.equal(arr(0, 10), 4, "欧洲超出 10 格 → 第四轮")
assert.equal(arr(0, 3, "pacific"), 3, "太平洋超出 3 格 → 第三轮")
assert.equal(arr(0, 2, "pacific"), 2, "太平洋超出 2 格 → 第二轮")

/* ---------- 拦截资格（22.11/22.114） ---------- */
let g = setup()
const ger = tfOf(g, "de")
const uk = tfOf(g, "uk")
assert.ok(ger && uk, "剧本有德英 TF")
const ukPort = ports.find(x => D.hex_nation[x] === "uk" && D.hex_port[x] && x !== ger.hex)
g.naval.push({ id: "N-UK-T", nation: "uk", code: "tf", cf: 4, hex: ukPort })
const mission = { id: "M1", type: "base_change", side: "AX", ships: [ger.id],
  from: ger.hex, to: route.path[1], path: route.path, theater: "europe" }
assert.ok(T.intercept_candidates("AW", mission).some(n => n.id === "N-UK-T"), "未动未翻面 TF 可拦截")
g.naval.find(n => n.id === "N-UK-T").inverted = 1
assert.equal(T.intercept_candidates("AW", mission).some(n => n.id === "N-UK-T"), false, "翻面 TF 不能拦截")
g.naval.find(n => n.id === "N-UK-T").inverted = 0
g.naval.find(n => n.id === "N-UK-T").moved = 1
assert.equal(T.intercept_candidates("AW", mission).some(n => n.id === "N-UK-T"), false, "已动 TF 不能拦截")
g.naval.find(n => n.id === "N-UK-T").moved = 0
g.naval.find(n => n.id === "N-UK-T").box = "atl_sw"
assert.equal(T.intercept_candidates("AW", mission).some(n => n.id === "N-UK-T"), false, "SW 盒 TF 不能拦截")
g.naval.find(n => n.id === "N-UK-T").box = null
g.naval.push({ id: "N-UK-SUB", nation: "uk", code: "sub", cf: 1, hex: ukPort })
assert.equal(T.intercept_candidates("AW", mission).some(n => n.id === "N-UK-SUB"), false,
  "潜艇不随水面舰队拦截（22.114）")
assert.equal(T.intercept_candidates("AX", mission).some(n => n.id === "N-UK-T"), false, "同阵营不互拦")
assert.equal(T.intercept_candidates("AW", mission).some(n => n.id === ger.id), false, "被拦截舰不在候选里")

/* ---------- 全流程：换基地 → 拦截 → 交战入场（22.141） ---------- */
g = setup()
const gerA = tfOf(g, "de")
const ukA = tfOf(g, "uk")
g.naval_sel = gerA.id
g.state = "naval_destination"
const moves = view(g).actions.naval_move || []
assert.ok(moves.length, "德国 TF 有换港目标")
let target = null
for (const id of moves) {
  const p = T.sea_path(gerA.hex, Number(id))
  if (p && p.path.length >= 3) { target = Number(id); break }
}
assert.ok(target, "找到至少 3 格的海路")
const path = T.sea_path(gerA.hex, target).path
g = act(g, "naval_move", String(target))
assert.equal(g.state, "naval_interception", "换基地航路申报后进入拦截窗口（22.12）")
assert.ok(g.naval_mission, "任务已登记（22.15）")
assert.deepEqual(g.naval_mission.path, path, "申报航路与最短海路一致")
assert.equal(g.naval_mission.side, "AX")
assert.equal(g.naval.find(n => n.id === gerA.id).hex, gerA.hex, "拦截未决前任务未完成")
let v = view(g)
assert.ok(v.actions.intercept_hex, "对手可选拦截格")
assert.ok(v.actions.intercept_ship, "对手可选拦截舰")
assert.ok(v.actions.intercept_pass, "对手可放弃拦截")
assert.equal(v.actions.intercept_roll, undefined, "未选格与舰艇前不能掷骰")

/* 把英国 TF 摆到航路中段拦截格（距离 0 → 必定第一轮到位） */
const mid = path[1]
g.naval.find(n => n.id === ukA.id).hex = mid
g = act(g, "intercept_hex", String(mid))
assert.equal(view(g).intercept.hex, String(mid), "拦截格已选定（22.13）")
g = act(g, "intercept_ship", ukA.id)
assert.ok(view(g).intercept.ships.includes(ukA.id), "拦截舰已选")
assert.ok(view(g).actions.intercept_roll, "选好后可以掷骰")
g = act(g, "intercept_roll")
v = view(g)
assert.equal(v.intercept.results.length, 1, "有拦截骰结果")
const res = v.intercept.results[0]
assert.equal(res.id, ukA.id)
assert.equal(res.dice, 1, "换基地 = 每支在编 TF 1 骰")
assert.equal(res.distance, 0, "距离按拦截舰所在港到拦截格计算")
assert.equal(res.arrive, 1, "距离 0 必定第一轮到位")
assert.equal(v.actions.undo, undefined, "掷骰后锁撤回")
assert.equal(v.intercept.phase, "counter", "拦截成功后进入反拦截窗口（22.25）")
assert.ok(v.actions.counter_pass, "行动方可放弃反拦截")
assert.ok(v.actions.intercept_continue, "也可以直接结算")
g = act(g, "counter_pass")
assert.equal(g.state, "naval_combat", "到位后进入水面交战（22.54，步骤 3）")
assert.equal(g.naval_combat?.hex, mid, "水面交战登记在拦截格（22.141）")
assert.equal(g.naval.find(n => n.id === ukA.id).hex, mid, "拦截舰进入拦截格")
assert.equal(g.naval.find(n => n.id === ukA.id).inverted, 1, "参战拦截舰翻面（22.26）")
assert.equal(g.naval.find(n => n.id === gerA.id).hex, gerA.hex, "被拦截任务中止、返港（22.28）")
assert.equal(g.naval.find(n => n.id === gerA.id).inverted, 1, "被拦截舰也翻面")
assert.match(g.log.join("\n"), /22\.141/, "日志写明交战入场")
/* 交战后返航并交还原阶段（22.45/22.54H/22.7） */
while (g.naval_combat && g.naval_combat.stage === "carrier_air") {
  const before = g.naval_combat.stage
  g = act(g, "naval_carrier_confirm")
  if (g.naval_combat && g.naval_combat.stage === before) break
}
assert.ok(view(g).actions.combat_search, "进入交战后先掷搜索骰（22.45）")
g = act(g, "combat_search")
assert.equal(g.naval_combat.stage, "air", "搜索后进入空袭阶段（22.41G，23.44）")
g = act(g, "combat_round")
assert.equal(g.naval_combat.stage, "after", "一轮后进入可撤出阶段")
const finishTicket = view(g).actions.combat_finish[0]
g = JSON.parse(JSON.stringify(g))
assert.equal(view(g).actions.combat_finish[0], finishTicket, "实际拦截交战读档后保留结束待办")
g = act(g, "combat_finish", finishTicket)
assert.equal(g.active, "Solo")
assert.equal(g.state, "move", "交战结束后回到移动阶段")
assert.equal(g.naval_combat, undefined, "交战状态清理")

/* ---------- 迟到：不立即开战，任务照常完成（22.24B） ---------- */
g = setup()
const gerB = tfOf(g, "de")
const ukB = tfOf(g, "uk")
g.naval_sel = gerB.id
g.state = "naval_destination"
const movesB = view(g).actions.naval_move || []
let targetB = null
for (const id of movesB) {
  const p = T.sea_path(gerB.hex, Number(id))
  if (p && p.path.length >= 3) { targetB = Number(id); break }
}
const pathB = T.sea_path(gerB.hex, targetB).path
g = act(g, "naval_move", String(targetB))
assert.equal(g.state, "naval_interception")
/* 拦截格取出发港，英国 TF 远在斯卡帕湾：单骰最多 6，距离 ≥ 7 → 迟到 */
g = act(g, "intercept_hex", String(pathB[0]))
g = act(g, "intercept_ship", ukB.id)
g = act(g, "intercept_roll")
const late = view(g).intercept.results[0]
assert.ok(late.distance >= 7, "斯卡帕湾到基尔超过 6 格")
assert.ok(late.arrive >= 2, "单骰落后 → 迟到轮次（22.24B）")
g = act(g, "intercept_continue")
assert.equal(g.state, "move")
assert.equal(g.naval_combat, undefined, "迟到者第一轮不参战")
assert.equal(g.naval.find(n => n.id === ukB.id).moved, 1, "迟到者本轮未到")
assert.equal(g.naval.find(n => n.id === gerB.id).hex, targetB, "任务照常完成")
assert.equal(g.naval.find(n => n.id === gerB.id).inverted, undefined, "未被交战不翻面")

/* ---------- 放弃拦截（22.24A） ---------- */
g = setup()
const gerC = tfOf(g, "de")
g.naval_sel = gerC.id
g.state = "naval_destination"
const targetC = (view(g).actions.naval_move || [])[0]
g = act(g, "naval_move", targetC)
assert.equal(g.state, "naval_interception")
g = act(g, "intercept_pass")
assert.equal(g.state, "move", "放弃拦截后窗口关闭")
assert.equal(g.naval.find(n => n.id === gerC.id).hex, Number(targetC), "活动照常完成（22.24A）")
assert.equal(g.naval_combat, undefined)

/* ---------- 无对手可拦截时直接完成（回归） ---------- */
g = setup()
g.naval = g.naval.filter(n => n.nation === "de")
const gerD = tfOf(g, "de")
g.naval_sel = gerD.id
g.state = "naval_destination"
const targetD = (view(g).actions.naval_move || [])[0]
g = act(g, "naval_move", targetD)
assert.equal(g.state, "move", "无拦截舰时不开窗口")
assert.equal(g.naval.find(n => n.id === gerD.id).hex, Number(targetD))

console.log("test-awaw-naval-interception: ok")
