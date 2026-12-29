"use strict"

/* P2-U02 海军解翻面时点与行动资格。
 * 覆盖（规则 21.31/21.34/21.71–21.73、27.81–27.82B、28.82）：
 *  1. 下水即翻面，`uninvert_after` = 当前玩家回合序号，`inverted_reason` = built；
 *  2. 留港新舰在**本方回合末**（重部署之后、交给对手之前）就解翻面；
 *  3. 建造当回合在 NR 换基地的新舰要随一个对手回合，到本方下个回合才解；
 *  4. 对手分段里不会给本方舰艇解翻面（21.72E）；
 *  5. 解翻面要过完整补给（21.72A）；21.73 的 SW 盒 ASW/运输船即使断补也自动解；
 *  6. 巡逻返航后立刻翻面（21.31/21.32），本回合结束再解；
 *  7. 旧存档缺翻面字段不卡死，撤回能回退翻面状态。 */

const assert = require("node:assert/strict")
const rules = require("../rules")
const T = rules._t

const SCENARIO = "AWAW Europe (Foundation)"
const TO_CONSTRUCTION = ["finish_air", "finish_naval", "end_movement", "end_combat"]
const FINISH_ORDER = ["finish_air", "finish_naval", "end_movement", "end_combat", "finish_construction",
	"finish_ground_redeployment", "finish_nr", "finish_sr", "end_redeployment"]

function act(game, action, arg) {
	const next = rules.action(game, "Solo", action, arg)
	return next.state === "mobilization_pool" ? require("./mobilization-fixture")(next) : next
}
function view(game) {
	return rules.view(game, "Solo")
}
function offers(game, verb) {
	const list = view(game).actions[verb]
	return Array.isArray(list) ? list.slice() : []
}
function nextFinish(game) {
	const actions = view(game).actions
	return FINISH_ORDER.find(verb => actions[verb])
}
function atConstruction() {
	let game = rules.setup(21, SCENARIO, { solo: true })
	for (let index = 0; index < 4; index++) game = act(game, "finish_setup")
	for (const verb of TO_CONSTRUCTION) game = act(game, verb)
	return game
}
function navalOf(game, nation) {
	return (game.naval || []).filter(n => n.nation === nation && !n.opening_tf)
}
/* 走完当前玩家回合的其余阶段（直到换玩家回合）。 */
function advanceToNextTurn(game) {
	const turn = game.turn
	let guard = 0
	while (game.turn === turn && guard++ < 120) {
		const verb = nextFinish(game)
		if (!verb) break
		game = act(game, verb)
	}
	return game
}
function advanceToSegment(game, segment) {
	let guard = 0
	while (game.state === "move" && game.segment !== segment && guard++ < 40) {
		const verb = nextFinish(game)
		if (!verb) break
		game = act(game, verb)
	}
	return game
}
function endConstruction(game) {
	let out = game
	for (const verb of ["finish_construction", "finish_ground_redeployment", "finish_nr",
		"finish_sr", "end_redeployment"]) out = act(out, verb)
	return out
}
function launchCA() {
	const game = atConstruction()
	const after = act(game, "advance_shipyard", "S2")      /* 秋列 CA 下水进基尔 */
	return { game: after, ship: navalOf(after, "de").find(n => n.code === "ca") }
}

/* ---------- 1. 下水即翻面 ---------- */
const first = launchCA()
let game = first.game
const launched = first.ship
assert.ok(launched, "CA 已下水上板")
assert.equal(launched.inverted, 1, "新造舰上板即翻面（21.34/27.81）")
assert.equal(launched.inverted_reason, "built")
assert.equal(launched.built_slot, T.naval_side_slot("de"), "记录建造回合序号")
assert.equal(launched.uninvert_after, T.naval_side_slot("de"), "默认本回合末即可解翻面")
const launchedView = view(game).units.find(u => u.id === launched.id)
assert.equal(launchedView.inverted, true, "视图把翻面状态带给前端")
assert.match(launchedView.inverted_note, /新造|21\.34/)
const stall = view(game)
assert.ok(!(stall.actions.select_naval || []).includes(launched.id), "下水当回合不能选中换港")

/* ---------- 2. 留港新舰：本方回合末就解翻面 ---------- */
let waiting = endConstruction(game)                    /* 走完轴心回合 → 盟军回合开始 */
assert.equal(waiting.phasing, "AW", "轴心回合结束")
assert.equal(navalOf(waiting, "de").find(n => n.id === launched.id).inverted, undefined,
	"留港新舰在本方回合末（交给对手之前）已解翻面（21.71/21.72B）")
/* 21.72E：对手回合里不会再给自己解翻面——盟军阶段该舰本来也不归属盟军 */
assert.equal(offers(waiting, "select_naval").includes(launched.id), false,
	"对手阶段不可能拿对方舰艇换港")
let backToAxis = waiting
let guard2 = 0
while (backToAxis.phasing !== "AX" && guard2++ < 4) backToAxis = advanceToNextTurn(backToAxis)
backToAxis = advanceToSegment(backToAxis, "naval")
assert.equal(backToAxis.phasing, "AX")
assert.ok(offers(backToAxis, "select_naval").includes(launched.id),
	"下个本方回合可以正常换港")

/* ---------- 3. 建造当回合 NR 换基地：随一个对手回合 ---------- */
const second = launchCA()
let moved = second.game
const movedShip = second.ship
let nr = act(moved, "finish_construction")
nr = act(nr, "finish_ground_redeployment")
assert.equal(nr.state, "naval_redeployment", "进入海军重部署段")
nr = act(nr, "select_redeploy", movedShip.id)
const homeHex = navalOf(nr, "de").find(n => n.id === movedShip.id).hex
const destinations = offers(nr, "redeploy").filter(hex => Number(hex) !== homeHex)
assert.ok(destinations.length > 0, "重部署有可选目的港")
nr = act(nr, "redeploy", destinations[0])
const afterRedeploy = navalOf(nr, "de").find(n => n.id === movedShip.id)
assert.ok(afterRedeploy.hex !== homeHex, "舰艇已换到新港口")
assert.equal(afterRedeploy.redeployed_slot, T.naval_side_slot("de"), "记下重部署回合")
assert.equal(afterRedeploy.uninvert_after, T.naval_side_slot("de") + 2,
	"翻面舰重部署后要再随一个对手回合（21.72D/28.82B）")
/* 交棒之后先跑对手分段：仍应保持翻面（21.72D/28.82B） */
let opposing = nr
let guardMid = 0
while (opposing.phasing === "AX" && guardMid++ < 20) {
	const verb = nextFinish(opposing)
	if (!verb) break
	opposing = act(opposing, verb)
}
assert.equal(opposing.phasing, "AW", "轴心回合交出，轮到盟军")
assert.equal(navalOf(opposing, "de").find(n => n.id === movedShip.id).inverted, 1,
	"对手玩家回合里仍保持翻面（21.72D）")
let later = advanceToNextTurn(opposing)
assert.equal(later.turn, 1, "进入下一游戏回合")
assert.equal(navalOf(later, "de").find(n => n.id === movedShip.id).inverted, undefined,
	"本方下个玩家回合开始时解翻面（21.72B）")

/* ---------- 4. 补给与自动解翻面（21.72A/21.73） ---------- */
/* 4a：港口不完整补给时不解翻面（直接改地图补给数据太脆，用规则层函数断言）。 */
const probe = {
	id: "N-probe", nation: "de", code: "ca", cf: 4,
	hex: navalOf(game, "de").find(n => n.id === launched.id).hex, box: null,
	inverted: 1, uninvert_after: T.naval_side_slot("de"),
}
assert.equal(T.naval_fully_supplied(probe), true, "基尔港按陆上补给 2 视为完整补给")
const dry = Object.assign({}, probe, { hex: 1 })
assert.equal(T.naval_fully_supplied(dry), false, "非港口格（hex 1）不是完整补给")
/* 21.73A：潜艇即使断补也自动解；21.73B：SW 盒里的 ASW/运输船自动解 */
assert.equal(T.naval_auto_uninvert({ nation: "de", code: "sub", box: null }), true, "潜艇自动解翻面")
assert.equal(T.naval_auto_uninvert({ nation: "uk", code: "asw", box: "atl_sw" }), true, "SW 盒 ASW 自动解")
assert.equal(T.naval_auto_uninvert({ nation: "uk", code: "ntr", box: "atl_sw" }), true, "SW 盒运输船自动解")
assert.equal(T.naval_auto_uninvert({ nation: "uk", code: "cve", box: "atl_sw" }), true,
	"西盟 SW 盒里的海军按 21.73C 自动解（新造 NR 进盒的由 28.83 推到下回合）")
assert.equal(T.naval_auto_uninvert({ nation: "de", code: "ca", box: null }), false, "水面舰艇要过补给检查")
/* 21.73A 的例外：本回合在地图上 NR 过的潜艇不自动解 */
const subNred = { nation: "de", code: "sub", box: null, redeployed_slot: T.naval_side_slot("de") }
assert.equal(T.naval_auto_uninvert(subNred), false, "地图 NR 过的潜艇不自动解（21.73A）")
/* 28.83：新造 SW 单位在建造当回合 NR 进 SW 盒，不按舰艇推迟到下一个对手回合 */
const builtAsw = { nation: "uk", code: "asw", box: "atl_sw", inverted: 1,
	inverted_slot: T.naval_side_slot("uk"), uninvert_after: T.naval_side_slot("uk") }
T.naval_note_redeploy(builtAsw)
assert.equal(builtAsw.uninvert_after, T.naval_side_slot("uk"), "新造 ASW 进 SW 盒当回合末可解（28.83）")
const builtCve = { nation: "uk", code: "cve", box: "atl_sw", inverted: 1,
	inverted_slot: T.naval_side_slot("uk"), uninvert_after: T.naval_side_slot("uk") }
T.naval_note_redeploy(builtCve)
assert.equal(builtCve.uninvert_after, T.naval_side_slot("uk") + 2,
	"新造 CVE 进 SW 盒仍要随一个对手回合（28.83）")
/* 21.72D 美国例外：改派到美军尚未作战的战场可以解翻面，不延后 */
assert.equal(T.naval_us_theater_at_war({ nation: "us", box: null }), false, "开局美军未对德意宣战")
assert.equal(T.naval_us_theater_at_war({ nation: "de", box: null }), false, "非美国单位不适用例外")
const usShip = { nation: "us", code: "dd", box: null, inverted: 1,
	inverted_slot: T.naval_side_slot("us"), uninvert_after: T.naval_side_slot("us") }
T.naval_note_redeploy(usShip)
assert.equal(usShip.uninvert_after, T.naval_side_slot("us"),
	"美国例外：未作战战场的改派不推迟解翻面（21.72D）")

/* 4b：SW 盒里的 ASW 在本方回合末真的解翻面；同盒 CVE 走 21.73C 也解，
 * 只有「新造当回合 NR 进盒」的 CVE 才被推到再下一个回合（28.83）。 */
let boxGame = atConstruction()
boxGame.naval.push({ id: "N" + (++boxGame.naval_seq), nation: "uk", code: "asw", cf: 1, hex: 0, box: "atl_sw" })
boxGame.naval.push({ id: "N" + (++boxGame.naval_seq), nation: "uk", code: "cve", cf: 1, hex: 0, box: "atl_sw" })
boxGame.naval.push({ id: "N" + (++boxGame.naval_seq), nation: "uk", code: "cve", cf: 1, hex: 0, box: "ind_sw" })
const aswId = boxGame.naval[boxGame.naval.length - 3].id
const cveId = boxGame.naval[boxGame.naval.length - 2].id
const cveNredId = boxGame.naval[boxGame.naval.length - 1].id
const markUnsupplied = n => {
	n.inverted = 1
	n.inverted_slot = T.naval_side_slot(n.nation)
	n.inverted_reason = "built"
	n.uninvert_after = T.naval_side_slot(n.nation)
}
for (const id of [aswId, cveId, cveNredId]) markUnsupplied(boxGame.naval.find(n => n.id === id))
/* 28.83：新造 CVE 在建造当回合 NR 进 SW 盒 → 再随一个对手回合 */
T.naval_note_redeploy(boxGame.naval.find(n => n.id === cveNredId))
boxGame = endConstruction(boxGame)                     /* 轴心回合结束 → 盟军回合 */
assert.equal(boxGame.naval.find(n => n.id === aswId).inverted, undefined, "SW 盒 ASW 自动解翻面（21.73B）")
assert.equal(boxGame.naval.find(n => n.id === cveId).inverted, undefined, "SW 盒 CVE 自动解翻面（21.73C）")
assert.equal(boxGame.naval.find(n => n.id === cveNredId).inverted, 1,
	"新造 CVE 当回合 NR 进盒保持翻面（28.83）")

/* ---------- 5. 巡逻返航后翻面 ---------- */
const third = launchCA()
let patrolGame = endConstruction(third.game)           /* 轴心回合结束 → 盟军回合 */
patrolGame = advanceToNextTurn(patrolGame)             /* 到下一个游戏回合（轴心） */
let guardP = 0
while (patrolGame.phasing !== "AX" && guardP++ < 4) patrolGame = advanceToNextTurn(patrolGame)
/* 走到轴心的战斗阶段：把该舰当作「已出港巡逻」 */
let guardC = 0
while (!(patrolGame.state === "combat" && patrolGame.phasing === "AX") && guardC++ < 30) {
	const verb = nextFinish(patrolGame)
	if (!verb) break
	patrolGame = act(patrolGame, verb)
}
assert.equal(patrolGame.state, "combat", "已到战斗阶段")
const patrolShip = navalOf(patrolGame, "de").find(n => n.id === third.ship.id)
assert.ok(patrolShip, "有可巡逻的水面舰")
assert.equal(patrolShip.inverted, undefined, "跨回后已解翻面")
patrolShip.patrol_hex = patrolShip.hex               /* 模拟巡航中（返航在 end_combat） */
const combatEnded = act(patrolGame, "end_combat")
const returned = navalOf(combatEnded, "de").find(n => n.id === third.ship.id)
assert.equal(returned.patrol_hex, undefined, "巡逻结束返港")
assert.equal(returned.inverted, 1, "巡逻返航立刻翻面（21.31/21.32）")
assert.equal(returned.inverted_reason, "patrol")

/* ---------- 6. 旧存档与撤回 ---------- */
/* 旧存档：没有翻面字段 → 视作未翻面，不影响选中 */
let legacy = atConstruction()
for (const n of legacy.naval) { delete n.inverted; delete n.built_slot; delete n.uninvert_after }
legacy = act(legacy, "finish_construction")
legacy = advanceToNextTurn(legacy)
let guard5 = 0
while (legacy.phasing !== "AX" && guard5++ < 4) legacy = advanceToNextTurn(legacy)
const legacyNaval = advanceToSegment(legacy, "naval")
assert.equal(legacyNaval.segment, "naval")
const legacyOffers = view(legacyNaval).actions.select_naval || []
assert.ok(legacyOffers.length > 0, "旧存档舰艇照常可选（缺翻面字段按未翻面处理）")
/* 撤回：下水后用 undo 退回建造前，翻面标记随之消失 */
let undoGame = atConstruction()
const beforeNaval = undoGame.naval.length
undoGame = act(undoGame, "advance_shipyard", "S2")
undoGame = act(undoGame, "undo")
assert.equal(undoGame.naval.length, beforeNaval, "撤回后新舰回到船坞图")
assert.equal((undoGame.shipyards || []).filter(s => s.id === "S2").length, 1, "S2 回到船坞图")

/* ---------- 7. AW/AS 共享阶段：中间交接不解翻面，整个盟军回合结束才解 ---------- */
let allied = advanceToSegment(endConstruction(atConstruction()), "construction")
assert.equal(allied.phasing, "AW", "建造阶段轮到盟军")
/* 取一艘本土港内的英国开局舰当作「本回合刚上板」的翻面舰（免造船厂/BRP 依赖） */
const ukShip = (allied.naval || []).find(n => n.nation === "uk" && n.hex > 0 && !n.box && !n.opening_tf)
assert.ok(ukShip, "有英国本土港舰艇")
T.naval_invert(ukShip, "built")
assert.equal(navalOf(allied, "uk").find(n => n.id === ukShip.id).inverted, 1, "英国新造舰已上板并翻面")
/* 在同一个盟军玩家回合内（AW ↔ AS 分段交替）一路推进，翻面舰不该中途解翻面 */
let guardAllied = 0
let sawAS = false
while (allied.turn === 0 && guardAllied++ < 60) {
	const verb = nextFinish(allied)
	if (!verb) break
	allied = act(allied, verb)
	if (allied.phasing === "AS") {
		sawAS = true
		const now = navalOf(allied, "uk").find(n => n.id === ukShip.id)
		assert.equal(now.inverted, 1, "AW→AS 分段交接不解翻面（同一个盟军玩家回合）")
	}
}
assert.ok(sawAS, "本回合内出现过 AW/AS 分段交接")
assert.equal(allied.turn, 1, "盟军玩家回合结束，进入下一游戏回合")
assert.equal(navalOf(allied, "uk").find(n => n.id === ukShip.id).inverted, undefined,
	"盟军玩家回合结束才解翻面（21.71/21.72B）")

console.log("test-naval-inversion: ok")