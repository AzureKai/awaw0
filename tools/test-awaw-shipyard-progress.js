"use strict"

/* P2-N01 船坞续建与下水 + P2-N03 新舰铺设入图（规则 27.72–27.73、27.7251）。
 * 覆盖：开局船坞图只读、季节列/阵营/阶段门控、续建扣费与下移一行、
 * 「2」行→Launch 即下水（落船厂港、舰面保留）、同季建造点上限、
 * 同一舰艇一回合只推进一次、Launch 行免费下水、BRP/建造限额不足、
 * 新舰按船坞港/行/季节列铺设（CA 两列后 2 行、DD 次列 Launch）、
 * 撤销、存读档兼容、A3R 不启用船坞图、非基础版仍走旧船厂表。 */

const assert = require("node:assert/strict")
const rules = require("../rules")

const SCENARIO = "AWAW Europe (Foundation)"
const SETUP_STEPS = 4
const TO_CONSTRUCTION = ["finish_air", "finish_naval", "end_movement", "end_combat"]

function act(game, action, arg) {
	return rules.action(game, "Solo", action, arg)
}
function view(game) {
	return rules.view(game, "Solo")
}
function offers(game, verb) {
	const list = view(game).actions[verb]
	return Array.isArray(list) ? list.slice() : []
}
function fresh() {
	return rules.setup(21, SCENARIO, { solo: true })
}
/* 走完初设与三个中间阶段：AX 的本季建造阶段（1929 秋 = turn 0）。 */
function atConstruction() {
	let game = fresh()
	for (let index = 0; index < SETUP_STEPS; index++) game = act(game, "finish_setup")
  require("./mobilization-fixture")(game)
	for (const verb of TO_CONSTRUCTION) game = act(game, verb)
	return game
}
function ship(game, id) {
	return (game.shipyards || []).find(s => s.id === id)
}
function naval(game, nation) {
	return (game.naval || []).filter(n => n.nation === nation && !n.opening_tf)
}
function yardSummary(v, port) {
	return (v.shipbuilding || []).find(entry => entry.port === port)
}
function rejects(game, verb, arg) {
	const before = JSON.stringify(game)
	const after = act(game, verb, arg)
	assert.equal(JSON.stringify(after), before, verb + " " + arg + " 应被拒绝")
}
/* 断言用的紧凑投影（整份 game JSON 太大，不方便报错）。 */
function stateOf(game) {
	return JSON.parse(JSON.stringify({
		brp: game.national_brp,
		spent: game.construction_spent,
		yards: (game.shipyards || []).map(s => [s.id, s.row, s.season, s.advanced_turn || 0]),
		naval: (game.naval || []).map(n => [n.id, n.code, n.cf, n.hex || 0, n.box || ""]),
		points: game.shipyard_spent || null,
	}))
}

/* ---------- 1. 开局船坞图只读 ---------- */
{
	const game = fresh()
	const v = view(game)
	assert.equal(v.shipyards.length, 19, "SC 卡开局 19 艘在建舰")
	assert.ok(v.shipyards.every(s => s.chart), "开局在建舰全部挂在船坞图上")
	assert.ok(v.shipyards.every(s => !s.can_advance && !s.can_launch), "初设阶段不能续建/下水")
	assert.equal(offers(game, "advance_shipyard").length, 0)
	assert.equal(offers(game, "launch_shipyard").length, 0)
	assert.equal(v.turn, 0)
	const bismarck = v.shipyards.find(s => s.name === "Bismarck")
	assert.deepEqual([bismarck.yard_port, bismarck.season, bismarck.yard_row, bismarck.cf],
		["Kiel", "Winter", 3, 4], "SC 卡坐标：Kiel／冬／3 行／4 战力")
	const graf = v.shipyards.find(s => s.name === "Graf Zeppelin")
	assert.deepEqual([graf.yard_port, graf.season, graf.yard_row, graf.cf],
		["Kiel", "Summer", 2, 2])
	const hull = v.shipyards.find(s => s.name === "Prince of Wales")
	assert.deepEqual([hull.yard_port, hull.season, hull.yard_row], ["Glasgow", "Spring", 3])
	/* 建造率/容量取 SC 卡（27.724A/B） */
	{
		const kiel = yardSummary(v, "Kiel")
		assert.deepEqual([kiel.port, kiel.nation, kiel.side, kiel.rate, kiel.capacity, kiel.spent, kiel.left, kiel.used],
			["Kiel", "de", "AX", 2, 4, 0, 2, 4])
	}
	assert.equal(yardSummary(v, "Glasgow").rate, 4)
	assert.equal(yardSummary(v, "Glasgow").capacity, 8)
	assert.equal(yardSummary(v, "Genoa").rate, 1)
}

/* ---------- 2. 门控：本季列 / 阵营 / 阶段 ---------- */
{
	let game = atConstruction()
	/* 1939 秋本季 = Fall 列：只有 Kiel 的 CA 在列，德方是行动方。 */
	assert.deepEqual(offers(game, "advance_shipyard"), ["S2"], "本季列里的在建舰才可续建")
	assert.equal(ship(game, "S2").row, 2)
	assert.equal(offers(game, "launch_shipyard").length, 0, "Launch 行为空")

	/* 英法（AW）不在行动回合：即使同季列也不能续建 */
	rejects(game, "advance_shipyard", "S13")   /* Glasgow 秋列 CA，AW */
	/* 不在本季列（Graf Zeppelin 夏列） */
	rejects(game, "advance_shipyard", "S1")
	/* 不存在的编号 */
	rejects(game, "advance_shipyard", "S99")

	/* 换到非建造阶段：门控关闭 */
	let navalPhase = fresh()
	for (let index = 0; index < SETUP_STEPS; index++) navalPhase = act(navalPhase, "finish_setup")
  require("./mobilization-fixture")(navalPhase)
	navalPhase = act(navalPhase, "finish_air")
	assert.equal(offers(navalPhase, "advance_shipyard").length, 0, "海军阶段没有续建")
}

/* ---------- 3. 续建：扣 1 建造点 + 3 BRP，下移一行 ---------- */
{
	let game = atConstruction()
	const brp = game.national_brp.de
	const limit = view(game).construction_remaining.de
	game.turn = 1                              /* Winter 1939：Bismarck/Tirpitz 在列 */
	const v1 = view(game)
	assert.deepEqual(offers(game, "advance_shipyard").sort(), ["S3", "S4"])
	assert.equal(v1.shipyards.find(s => s.id === "S3").yard_row, 3, "Bismarck 起步在 3 行")
	const kielBefore = yardSummary(v1, "Kiel")
	assert.deepEqual([kielBefore.spent, kielBefore.left], [0, 2])

	game = act(game, "advance_shipyard", "S3")
	assert.equal(ship(game, "S3").row, 2, "3 行 → 2 行")
	assert.equal(ship(game, "S3").advanced_turn, 1, "记录本回合已续建")
	assert.equal(game.national_brp.de, brp - 3, "扣 3 BRP")
	assert.equal(view(game).construction_remaining.de, 47, "建造限额已用 3")
	const v2 = view(game)
	assert.deepEqual([yardSummary(v2, "Kiel").spent, yardSummary(v2, "Kiel").left], [1, 1])
	assert.equal(offers(game, "advance_shipyard").includes("S3"), false, "同一舰艇一回合只推进一次")

	/* 同一回合第二次点同一艘：不产生变化 */
	const frozen = JSON.stringify(game)
	game = act(game, "advance_shipyard", "S3")
	assert.equal(JSON.stringify(game), frozen)

	/* 基尔建造率 2：Tirpitz 用掉第二点后就该挡住第三艘 */
	game = act(game, "advance_shipyard", "S4")
	assert.equal(ship(game, "S4").row, 3, "4 行 → 3 行")
	assert.equal(yardSummary(view(game), "Kiel").left, 0, "基尔建造点已用尽")
	assert.equal(offers(game, "advance_shipyard").length, 0, "本季建造点用尽后无续建候选")
	assert.equal(limit, 50, "本回合开始时的德国建造限额")
}

/* ---------- 4. 「2」行 → Launch：当场上板（船厂港） ---------- */
{
	let game = atConstruction()
	const navalBefore = naval(game, "de").length
	const kiel = naval(game, "de").find(n => n.code === "sub").hex   /* SC 卡德国潜艇在 Kiel */
	game = act(game, "advance_shipyard", "S2")   /* Kiel 秋列 CA 2 战力，2 行 → Launch */
	assert.equal(ship(game, "S2"), undefined, "下水后离开船坞图")
	const launched = naval(game, "de").filter(n => n.code === "ca")
	assert.equal(launched.length, 1, "当场上板一枚 2 战力巡洋舰")
	assert.equal(launched[0].cf, 2)
	assert.equal(launched[0].hex, kiel, "落在船厂港 Kiel")
	assert.equal(naval(game, "de").length, navalBefore + 1)
	assert.match(game.flash, /下水于/)
	assert.match(game.log.join("\n"), /CA 2 战力完成建造，下水于/)
	assert.equal(view(game).construction_remaining.de, 47, "2 行 → Launch 仍收 3 BRP")
}

/* ---------- 5. 跨季：Bismarck 一路到下水 ---------- */
{
	let game = atConstruction()
	game.turn = 1                                 /* 1939 冬 */
	game = act(game, "advance_shipyard", "S3")    /* 3 → 2 */
	assert.equal(ship(game, "S3").row, 2)
	game.turn = 5                                 /* 1940 冬 */
	assert.deepEqual(offers(game, "advance_shipyard").sort(), ["S3", "S4"])
	game = act(game, "advance_shipyard", "S3")    /* 2 → Launch 即下水 */
	assert.equal(ship(game, "S3"), undefined)
	const bb = naval(game, "de").find(n => n.code === "bb" && n.cf === 4)
	assert.ok(bb, "Bismarck 4 战力上板")
	assert.ok(bb.file && bb.file.indexOf("Bismarck") >= 0, "舰面保留 Bismarck")
	assert.equal(game.national_brp.de, 110 - 6, "两次续建共 6 BRP")
}

/* ---------- 6. Launch 行免费下水（跨季触发） ---------- */
{
	let game = atConstruction()
	game.turn = 1
	game.shipyards.push({ id: "SX", nation: "de", code: "ca", cf: 2, turn: 1, opening: 1,
		yard_port: "Kiel", yard_level: 2, launch_season: "Winter", row: "launch", season: "Winter" })
	const brp = game.national_brp.de
	assert.ok(offers(game, "launch_shipyard").includes("SX"), "Launch 行本季可下水")
	game = act(game, "launch_shipyard", "SX")
	assert.equal(ship(game, "SX"), undefined)
	assert.equal(game.national_brp.de, brp, "免费下水不扣 BRP")
	assert.ok(naval(game, "de").some(n => n.code === "ca" && n.cf === 2))
}

/* ---------- 7. BRP / 建造限额不足时拒绝 ---------- */
{
	let game = atConstruction()
	game.national_brp.de = 2
	assert.equal(offers(game, "advance_shipyard").length, 0, "BRP 不足 3 时无候选")
	rejects(game, "advance_shipyard", "S2")

	let other = atConstruction()
	other.construction_spent.de = 50              /* 建造限额已满 */
	assert.equal(offers(other, "advance_shipyard").length, 0, "建造限额用尽时无候选")
}

/* ---------- 8. 撤销 ---------- */
{
	let game = atConstruction()
	const snapshot = stateOf(game)
	game = act(game, "advance_shipyard", "S2")
	assert.notDeepEqual(stateOf(game), snapshot)
	game = act(game, "undo")
	assert.deepEqual(stateOf(game), snapshot, "撤销恢复船坞图、BRP 与建造点")
}

/* ---------- 9. 存读档兼容 ---------- */
{
	let game = atConstruction()
	game.turn = 1
	game = act(game, "advance_shipyard", "S3")
	const loaded = JSON.parse(JSON.stringify(game))
	const v = view(loaded)
	const bismarck = v.shipyards.find(s => s.id === "S3")
	assert.deepEqual([bismarck.yard_row, bismarck.season, bismarck.advanced], [2, "Winter", true])
	assert.deepEqual([yardSummary(v, "Kiel").spent, yardSummary(v, "Kiel").left], [1, 1])
	assert.ok(v.actions.advance_shipyard.includes("S4"), "读档后仍可续建其它在列舰艇")
}

/* ---------- 10. A3R 不启用船坞图 ---------- */
{
	const a3r = rules.setup(21, "A3R Europe (Prototype)", { solo: true })
	const v = view(a3r)
	assert.ok((v.shipyards || []).every(s => !s.chart && !s.can_advance), "A3R 没有船坞图")
	assert.equal(v.shipbuilding, undefined)
}

/* ---------- 11. 27.7251：建造阶段把新舰放进船坞图 ---------- */
{
	let game = atConstruction()
	/* 基尔开局 4/4 已满：不提供新舰载荷，也不接受下单。 */
	assert.equal(offers(game, "build_naval").filter(arg => arg.startsWith("de:ca:")).length, 0,
		"船坞满时不提供 CA 铺设")
	rejects(game, "build_naval", "de:ca:2:Kiel")

	/* 先把秋列 CA 续建成下水，腾出基尔一个位置 */
	game = act(game, "advance_shipyard", "S2")
	const kiel = yardSummary(view(game), "Kiel")
	assert.deepEqual([kiel.used, kiel.capacity, kiel.left], [3, 4, 1])
	const brpBefore = game.national_brp.de
	assert.ok(offers(game, "build_naval").includes("de:ca:2:Kiel"), "有空位后提供 CA 铺设")
	assert.ok(offers(game, "build_naval").includes("de:dd:1:Kiel"), "DD 同样按船坞港提供")
	assert.ok(!offers(game, "build_naval").includes("de:ca:3:Kiel"), "CA 只按偶数战力铺设")

	/* CA：1 建造点 + 3 BRP，落到「2」行、两列后的季节列 */
	game = act(game, "build_naval", "de:ca:2:Kiel")
	const ca = game.shipyards.at(-1)
	assert.deepEqual([ca.nation, ca.code, ca.cf, ca.yard_port, ca.row, ca.season],
		["de", "ca", 2, "Kiel", 2, "Spring"], "秋 + 2 列 = 次年春、2 行")
	assert.equal(game.national_brp.de, brpBefore - 3, "下单 3 BRP")
	assert.equal(yardSummary(view(game), "Kiel").left, 0, "下单吃掉一个建造点")
	assert.match(game.log.join("\n"), /下单 巡洋舰 2 战力/)

	/* DD：Launch 行、下一列（冬季），次回合免费自动下水 */
	let ddGame = atConstruction()
	ddGame = act(ddGame, "advance_shipyard", "S2")
	ddGame = act(ddGame, "build_naval", "de:dd:1:Kiel")
	const dd = ddGame.shipyards.at(-1)
	assert.deepEqual([dd.code, dd.cf, dd.row, dd.season], ["dd", 1, "launch", "Winter"])
	ddGame.turn = 1
	assert.ok(offers(ddGame, "launch_shipyard").includes(dd.id), "DD 落 Launch 行，当季即可免费下水")
	ddGame = act(ddGame, "launch_shipyard", dd.id)
	assert.ok(naval(ddGame, "de").some(n => n.code === "dd" && n.cf === 1 && n.hex > 0), "DD 上板在船坞港")

	/* 建造点用尽后不再提供，也不接受第二次下单 */
	let spent = atConstruction()
	spent = act(spent, "advance_shipyard", "S2")
	spent = act(spent, "build_naval", "de:ca:2:Kiel")
	spent = act(spent, "build_naval", "de:dd:1:Kiel")
	assert.equal(yardSummary(view(spent), "Kiel").left, 0, "基尔 2 点用完")
	assert.equal(offers(spent, "build_naval").filter(arg => arg.endsWith(":Kiel")).length, 0)
	rejects(spent, "build_naval", "de:dd:2:Kiel")

	/* 直落型（潜艇）也要吃建造点，且落点是港口/SW 盒 */
	let sub = atConstruction()
	const subBrp = sub.national_brp.de
	sub = act(sub, "build_naval", "de:sub:2")
	assert.equal(sub.build_pending?.yard, "Kiel", "潜艇下单占用船坞港建造点")
	assert.equal(sub.national_brp.de, subBrp - 6, "潜艇按 3 BRP/战力收费")
	assert.equal(yardSummary(view(sub), "Kiel").left, 1, "潜艇吃 1 个建造点")
	assert.equal(offers(sub, "build_naval").includes("de:sub:2"), false, "落格中不能再下单")
	sub = act(sub, "cancel_build")
	assert.equal(sub.national_brp.de, subBrp)

	/* 撤销：下单可回滚 */
	let undo = atConstruction()
	undo = act(undo, "advance_shipyard", "S2")
	const before = stateOf(undo)
	undo = act(undo, "build_naval", "de:ca:2:Kiel")
	assert.notDeepEqual(stateOf(undo), before)
	undo = act(undo, "undo")
	assert.deepEqual(stateOf(undo), before, "撤销回到下单前")

	/* 存读档：新入图舰保留行/季节/船坞港 */
	let load = atConstruction()
	load = act(load, "advance_shipyard", "S2")
	load = act(load, "build_naval", "de:ca:2:Kiel")
	const reloaded = view(JSON.parse(JSON.stringify(load)))
	const layout = reloaded.shipyards.find(s => s.id === "S20")
	assert.deepEqual([layout.yard_row, layout.season, layout.chart], [2, "Spring", true],
		"读档后新舰仍在船坞图上")
}

/* ---------- 12. 非基础版仍走旧船厂表路线 ---------- */
{
	const europe = rules.setup(21, "Europe", { solo: true })
	europe.state = "move"
	europe.segment = "construction"
	europe.phasing = "AX"
	europe.active = "Solo"
	europe.brp.AX = 30
	const v = rules.view(europe, "Solo")
	assert.ok((v.actions.build_naval || []).includes("de:ca:2"), "Europe 无船坞港后缀")
	assert.equal(v.shipbuilding, undefined)
}

/* ---------- 13. 备用算子图册：具名舰每艘一枚，已在场的不再出现 ---------- */
{
	let game = atConstruction()
	/* 基尔 4/4 已满：图册里连具名舰也不提供下单 */
	const full = view(game)
	assert.ok((full.naval_reserve.de || []).some(hull => hull.name === "Moltke"),
		"图册列出尚未上板的具名舰")
	assert.ok(!(full.naval_reserve.de || []).some(hull => hull.name === "Bismarck"),
		"Bismarck 已在船坞图上，图册不再给第二枚")
	assert.ok(!(full.naval_reserve.de || []).some(hull => hull.name === "GrafSpee"),
		"GrafSpee 在 TF 编成里，同样不出现")
	assert.equal(offers(game, "build_naval").filter(arg => /:bb:/.test(arg)).length, 0,
		"船坞满时不提供具名舰铺设")

	/* 秋列 CA 下水腾出基尔一个位：具名舰载荷出现，按吨位行进图 */
	game = act(game, "advance_shipyard", "S2")
	const brp = game.national_brp.de
	assert.ok(offers(game, "build_naval").includes("de:bb:Moltke"), "有空位后给具名舰无港载荷")
	game = act(game, "build_naval", "de:bb:Moltke")
	const hull = game.shipyards.at(-1)
	assert.deepEqual([hull.name, hull.file, hull.code, hull.cf, hull.yard_port, hull.row, hull.season],
		["Moltke", "de_bb4_Moltke.png", "bb", 4, "Kiel", 4, "Fall"], "4 战力具名舰落 4 行本季列")
	assert.equal(game.national_brp.de, brp - 3, "铺设具名舰同样 1 建造点 + 3 BRP")
	assert.ok(!(view(game).naval_reserve.de || []).some(item => item.name === "Moltke"),
		"下单后 Moltke 从图册消失")
	rejects(game, "build_naval", "de:bb:Moltke")

	/* 已下水的具名舰仍不在图册里（换成场上算子） */
	let other = atConstruction()
	other = act(other, "advance_shipyard", "S2")
	other = act(other, "build_naval", "de:cv:Europa")
	/* 2 战力具名舰落「2」行：下一季同一列再推进一次即下水 */
	other.turn = 4
	other = act(other, "advance_shipyard", "S20")
	assert.equal(ship(other, "S20"), undefined, "「2」行再推进一次即下水")
	assert.ok((other.naval || []).some(n => n.code === "cv" && n.cf === 2 &&
		/Europa/.test(n.file || "")), "Europa 已上板")
	assert.ok(!(view(other).naval_reserve.de || []).some(item => item.name === "Europa"),
		"下水后仍不在图册里")

	/* 服务端自己挑船坞港：无港载荷落到第一个有点+有位的船坞 */
	let ported = atConstruction()
	ported = act(ported, "advance_shipyard", "S2")
	const before = ported.shipyards.length
	ported = act(ported, "build_naval", "de:bb:Sigfried")
	assert.equal(ported.shipyards.length, before + 1, "无港载荷也能铺设")
	assert.equal(ported.shipyards.find(s => s.name === "Sigfried").yard_port, "Kiel",
		"自动挑中基尔船坞")
}

/* ---------- 14. 当回合刚铺设的舰不能同回合继续建造 ---------- */
{
	let game = atConstruction()
	game = act(game, "advance_shipyard", "S2")      /* 腾出基尔一个位，剩 1 建造点 */
	const dd = act(game, "build_naval", "de:dd:1:Kiel")
	const laid = dd.shipyards.at(-1)
	assert.equal(laid.laid_turn, 0, "记录铺设回合")
	assert.equal(view(dd).shipyards.find(s => s.id === laid.id).laid, true, "视图标出本回合新铺设")
	assert.equal(offers(dd, "advance_shipyard").includes(laid.id), false,
		"刚铺设的舰不出现在续建候选里")
	rejects(dd, "advance_shipyard", laid.id)

	/* 具名舰落在本季列也一样：当回合不能再付一次费 */
	let named = atConstruction()
	named = act(named, "advance_shipyard", "S2")
	named = act(named, "build_naval", "de:bb:Moltke")
	const hull = named.shipyards.find(s => s.name === "Moltke")
	assert.equal(hull.row, 4)
	assert.equal(offers(named, "advance_shipyard").includes(hull.id), false,
		"当季列的具名舰同回合也不能续建")
	rejects(named, "advance_shipyard", hull.id)
	/* 下一回合（同一季节列）恢复可续建 */
	named.turn = 4
	assert.ok(offers(named, "advance_shipyard").includes(hull.id), "下一回合恢复续建候选")
	named = act(named, "advance_shipyard", hull.id)
	assert.equal(ship(named, hull.id).row, 3, "跨回合续建生效")

	/* 当回合铺设的 DD 也不会被同回合下水（Launch 行在下一列） */
	assert.ok(!offers(dd, "launch_shipyard").includes(laid.id))
	assert.equal(dd.shipyards.find(s => s.id === laid.id).season, "Winter", "DD 落在下一列")
}

/* ---------- 15. §27.7272B 加速 / C 推迟 / E 拆毁 ---------- */
{
	/* 1939 冬：Bismarck 在 Winter 列 3 行，是加速的合法目标 */
	const winter = () => {
		const game = atConstruction()
		game.turn = 1
		return game
	}
	let game = winter()
	const winterView = view(game)
	const s3 = winterView.shipyards.find(s => s.id === "S3")
	assert.ok(s3.can_accel && s3.can_accel_two, "Win 列 3 行具名舰可加速（一列/两列）")
	assert.ok(offers(game, "accel_shipyard").includes("S3") &&
		offers(game, "accel_shipyard").includes("S3:two"), "加速载荷按 id / id:two 下发")

	const brp = game.national_brp.de
	game = act(game, "accel_shipyard", "S3")
	assert.deepEqual([ship(game, "S3").season, ship(game, "S3").row, game.national_brp.de],
		["Fall", 2, brp - 6], "加速一列：下一行 + 左一列，1 建造点 + 6 BRP")
	assert.deepEqual([game.shipyard_spent.turn, game.shipyard_spent.ports.Kiel], [1, 1],
		"加速同样花 1 个建造点")
	assert.deepEqual(game.shipyard_accel, { turn: 1, nations: ["de"] }, "记录本回合加速国")
	assert.equal(offers(game, "accel_shipyard").includes("S3"), false, "同一艘舰本回合不能再加速")
	assert.equal(view(game).shipyards.find(s => s.id === "S3").advanced, true)

	/* 加速两列 = knight's move：Winter 4 行 → Summer 2 行（两列前 + 一行下） */
	let two = winter()
	const brpTwo = two.national_brp.de
	two = act(two, "accel_shipyard", "S4:two")
	assert.deepEqual([ship(two, "S4").season, ship(two, "S4").row, two.national_brp.de],
		["Summer", 3, brpTwo - 9], "加速两列：下一行 + 两列，1 建造点 + 9 BRP")

	/* 加速限制：2 行、Launch 行、1-2 战力、刚铺设的那回合 */
	let guard = winter()
	assert.equal(offers(guard, "accel_shipyard").includes("S2"), false, "2 行的舰不能加速")
	rejects(guard, "accel_shipyard", "S2")
	guard.shipyards.find(s => s.id === "S3").cf = 2
	const weak = view(guard).shipyards.find(s => s.id === "S3")
	assert.match(weak.accel_reason, /1-2 战力/)
	rejects(guard, "accel_shipyard", "S3")
	let fresh = winter()
	fresh.shipyards.find(s => s.id === "S3").laid_turn = 1
	assert.match(view(fresh).shipyards.find(s => s.id === "S3").accel_reason, /刚铺设/)
	rejects(fresh, "accel_shipyard", "S3")

	/* 推迟：同列右移一列，不花建造点与 BRP */
	let defer = winter()
	const brpDefer = defer.national_brp.de
	defer = act(defer, "defer_shipyard", "S3")
	assert.deepEqual([ship(defer, "S3").season, ship(defer, "S3").row, defer.national_brp.de,
		(defer.shipyard_spent?.ports || {}).Kiel || 0], ["Spring", 3, brpDefer, 0],
		"推迟一列：Spring 列、同一行、免费")
	assert.equal(view(defer).shipyards.find(s => s.id === "S3").can_defer, false,
		"同一艘舰本回合不能再推迟")

	/* 拆毁：直接消失并腾出船坞位 */
	let scuttle = winter()
	const usedBefore = yardSummary(view(scuttle), "Kiel").used
	scuttle = act(scuttle, "scuttle_shipyard", "S1")
	assert.equal(ship(scuttle, "S1"), undefined, "拆毁后条目消失")
	assert.equal(yardSummary(view(scuttle), "Kiel").used, usedBefore - 1, "船坞占用同步下降")
	assert.equal(scuttle.national_brp.de, 110, "拆毁不退款也不扣钱")
	assert.match(scuttle.flash, /拆毁/)

	/* 国家级限制：法国永不拆毁；意大利宣战前不能推迟/拆毁；英国开战年要看德国 */
	let france = winter()
	france.phasing = "AW"
	assert.match(view(france).shipyards.find(s => s.id === "S16").scuttle_reason, /法国永不拆毁/)
	rejects(france, "scuttle_shipyard", "S16")
	let italy = atConstruction()               /* 秋（turn 0），把意大利舰挪进本季列 */
	italy.shipyards.find(s => s.id === "S5").season = "Fall"
	assert.match(view(italy).shipyards.find(s => s.id === "S5").defer_reason,
		/意大利在对西方盟国宣战前/)
	rejects(italy, "defer_shipyard", "S5")
	let uk = winter()
	uk.phasing = "AW"
	assert.match(view(uk).shipyards.find(s => s.id === "S15").accel_reason, /英国在开战当年只有德国先加速/)
	rejects(uk, "accel_shipyard", "S15")
	uk.phasing = "AX"
	uk = act(uk, "accel_shipyard", "S3")      /* 德国先加速 */
	uk.phasing = "AW"
	assert.equal(view(uk).shipyards.find(s => s.id === "S15").can_accel, true,
		"开战年且德国已加速后，英国同列 3 行舰可加速")
	/* 过了开战年（1940 冬）英国就不能再拿这条理由加速 */
	uk.turn = 5
	assert.match(view(uk).shipyards.find(s => s.id === "S15").accel_reason, /英国只在开战当年/)
	assert.equal(view(uk).shipyards.find(s => s.id === "S15").can_accel, false)
}

console.log("test-awaw-shipyard-progress: ok")
