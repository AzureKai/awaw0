"use strict"

/* TF 编成调整：拆分新 TF / 转移具名舰与 CA/DD 战力 / 跨港调拨。
 * 覆盖：动作开放窗口（初设本环节、海军换港阶段）、拆分产物（面号/名字/编成/战力）、
 * 同格与跨港的国籍/港口/50 战力上限限制、拆空保护、转空解散、撤销、构成表视图字段。 */

const assert = require("node:assert/strict")
const rules = require("../rules")

const SCENARIO = "AWAW Europe (Foundation)"
function fresh() {
	return rules.setup(11, SCENARIO, { solo: true })
}
function act(game, action, arg) {
	return rules.action(game, "Solo", action, arg)
}
/* 22.12：换基地申报后可能进入拦截窗口（拦截专项另测），这里按「放弃拦截」继续。 */
function settle(game) {
	return game.state === "naval_interception" ? act(game, "intercept_pass") : game
}
function view(game) {
	return rules.view(game, "Solo")
}
function fleets(game) {
	return (game.naval || []).filter(n => n.opening_tf)
}
function byName(game, name) {
	return fleets(game).find(n => n.opening_tf.name === name)
}
function byNameNation(game, name, nation) {
	return fleets(game).find(n => n.opening_tf.name === name && n.nation === nation)
}
function newFleet(game, nation) {
	return fleets(game).find(n => n.nation === nation && n.opening_tf.name.startsWith("新编 TF"))
}
function toNaval(game) {
	for (let index = 0; index < 4; index++) game = act(game, "finish_setup")
	require("./mobilization-fixture")(game)
	return act(game, "finish_air")
}
function offers(game, verb) {
	const list = view(game).actions[verb]
	return Array.isArray(list) ? list.slice() : []
}
function snapshot(game) {
	return JSON.stringify(fleets(game).map(n => [n.id, n.cf, n.hex, n.box || "", n.moved || 0,
		n.opening_tf.cruiser || 0, n.opening_tf.destroyer || 0,
		(n.opening_tf.ships || []).map(item => item.file)]))
}
function rejects(game, verb, arg) {
	const before = snapshot(game)
	const after = act(game, verb, arg)
	assert.equal(snapshot(after), before, `${verb} ${arg} should be rejected`)
	return after
}

/* ---------- 1. 窗口：初设只在本环节国家上开放，海军换港阶段按本方开放 ---------- */
{
	let game = fresh()
	assert.equal(game.state, "setup")
	assert.equal(game.phasing, "AW")
	for (const verb of ["split_ship", "transfer_ship", "split_factor", "transfer_factor"])
		assert.equal(offers(game, verb).length, 0, "波兰环节（西盟代布）不能调整英法德 TF")
	rejects(game, "split_ship", byName(game, "本土舰队").id + ":uk_bb4_Nelson.png")
	game = act(game, "finish_setup")                       // 德意环节
	assert.equal(game.phasing, "AX")
	const germanSplit = offers(game, "split_ship").filter(payload =>
		payload.split(":")[0] === byName(game, "公海舰队").id)
	assert.equal(germanSplit.length, 5, "德国公海舰队 5 艘具名舰都可拆出")
	assert.equal(offers(game, "split_ship").filter(payload =>
		payload.split(":")[0] === byName(game, "本土舰队").id).length, 0, "德意环节不能拆英国 TF")
	rejects(game, "split_ship", byName(game, "本土舰队").id + ":uk_bb4_Nelson.png")
	game = act(game, "finish_setup")                       // 英法环节
	assert.equal(game.phasing, "AW")
	const british = byName(game, "本土舰队")
	assert.ok(offers(game, "split_ship").includes(british.id + ":uk_bb4_Nelson.png"), "英法环节可拆英国 TF")
	assert.equal(offers(game, "split_ship").filter(payload =>
		payload.split(":")[0] === byName(game, "公海舰队").id).length, 0, "英法环节不能拆德国 TF")
	rejects(game, "split_ship", byName(game, "公海舰队").id + ":de_bc3_Geneisenau.png")
}

/* ---------- 2. 拆舰：新 TF 的编成、面号、名字、位置、战力 ---------- */
{
	let game = toNaval(fresh())
	assert.equal(game.segment, "naval")
	const home = byName(game, "公海舰队")
	const ship = home.opening_tf.ships.find(item => item.file === "de_bc3_Geneisenau.png")
	assert.ok(ship, "公海舰队含 Geneisenau")
	const payload = home.id + ":de_bc3_Geneisenau.png"
	assert.ok(offers(game, "split_ship").includes(payload), "海军换港阶段提供拆分动作")
	const before = fleets(game).length
	game = act(game, "split_ship", payload)
	assert.equal(fleets(game).length, before + 1, "拆分产出一支新 TF")
	const split = newFleet(game, "de")
	assert.ok(split, "新 TF 存在")
	assert.equal(split.cf, 3, "新 TF 战力 = 被拆出舰的战力")
	assert.deepEqual(split.opening_tf.factors, { fastCapital: 3 })
	assert.deepEqual(split.opening_tf.ships.map(item => item.name), ["Geneisenau"])
	assert.equal(split.hex, home.hex, "新 TF 与母 TF 同格")
	assert.equal(split.box || null, home.box || null)
	assert.equal(split.moved, home.moved || 0, "新 TF 继承母 TF 的 moved 标志")
	assert.equal(split.opening_tf.face, 2, "新 TF 取本方未占用的 TF 面号")
	assert.equal(split.opening_tf.name, "新编 TF 2")
	assert.deepEqual(split.opening_tf.ports, home.opening_tf.ports, "新 TF 继承可换港港口表")
	assert.equal(home.cf, 19, "母 TF 战力扣减")
	assert.deepEqual(home.opening_tf.factors, { fastCapital: 3, slowCapital: 6, cruiser: 4, destroyer: 6 })
	assert.equal(home.opening_tf.ships.length, 4)
	assert.ok(game.log.some(line => line.includes("Geneisenau") && line.includes("新编 TF 2")), "拆分写日志")
	/* 视图：新 TF 是 TF 算子，构成表能看到它 */
	const entry = view(game).units.find(unit => unit.id === split.id)
	assert.equal(entry.task_force, true)
	assert.deepEqual(entry.tf_ships.map(item => item.name), ["Geneisenau"])
	assert.equal(entry.fixed_face, "de_tf2.png")
	assert.match(entry.label, /新编 TF 2 3/)
}

/* ---------- 3. 拆 CA/DD 战力：巡洋舰只按偶数成对拆；驱逐舰按 1 战力拆；母 TF 至少留 1 战力 ---------- */
{
	let game = toNaval(fresh())
	const home = byName(game, "公海舰队")
	assert.equal(home.opening_tf.cruiser, 4)
	const payloads = offers(game, "split_factor").filter(item => item.startsWith(home.id + ":ca:"))
	assert.deepEqual(payloads.sort(), [home.id + ":ca:2", home.id + ":ca:4"].sort(),
		"巡洋舰只能按偶数战力拆（4 → 2 或 4）")
	rejects(game, "split_factor", home.id + ":ca:0")
	rejects(game, "split_factor", home.id + ":ca:1")
	rejects(game, "split_factor", home.id + ":ca:3")
	rejects(game, "split_factor", home.id + ":ca:5")
	rejects(game, "split_factor", home.id + ":ca:6")
	rejects(game, "split_factor", home.id + ":dd:7")
	rejects(game, "split_factor", home.id + ":submarine:2")
	game = act(game, "split_factor", home.id + ":ca:2")
	const split = newFleet(game, "de")
	assert.ok(split, "拆战力产出一支新 TF")
	assert.equal(split.cf, 2)
	assert.deepEqual(split.opening_tf.factors, { cruiser: 2 })
	assert.equal(split.opening_tf.cruiser, 2)
	assert.equal(split.opening_tf.ships.length, 0)
	assert.equal(split.hex, home.hex)
	assert.equal(split.opening_tf.name, "新编 TF 2")
	assert.equal(home.opening_tf.cruiser, 2, "母 TF 巡洋舰战力扣减")
	assert.equal(home.cf, 20)
	assert.ok(game.log.some(line => line.includes("巡洋舰 2 战力")), "拆战力写日志")
	const entry = view(game).units.find(unit => unit.id === split.id)
	assert.equal(entry.tf_cruiser, 2)
	assert.equal(entry.tf_ships.length, 0)
	assert.equal(entry.attack, 2)
	/* 拆空保护：只剩 2 战力的新 TF 不能再把自己的 2 战力全拆走 */
	assert.ok(!offers(game, "split_factor").includes(split.id + ":ca:2"))
	rejects(game, "split_factor", split.id + ":ca:2")
	/* 驱逐舰允许奇数战力 */
	let setupGame = act(act(fresh(), "finish_setup"), "finish_setup")
	const rosyth = byNameNation(setupGame, "罗塞斯分舰队", "uk")
	assert.equal(rosyth.opening_tf.destroyer, 4)
	assert.ok(offers(setupGame, "split_factor").includes(rosyth.id + ":dd:3"), "初设环节可拆驱逐舰战力")
	setupGame = act(setupGame, "split_factor", rosyth.id + ":dd:3")
	const ddSplit = newFleet(setupGame, "uk")
	assert.equal(ddSplit.cf, 3)
	assert.deepEqual(ddSplit.opening_tf.factors, { destroyer: 3 })
	assert.equal(rosyth.opening_tf.destroyer, 1)
}

/* ---------- 4. 转移：同格随时；跨港在换港阶段要源 TF 还没用过本阶段活动 ---------- */
{
	let game = toNaval(fresh())
	const it1 = byNameNation(game, "第 1 舰队", "it")
	const it2 = byNameNation(game, "第 2 舰队", "it")
	assert.notEqual(it1.hex, it2.hex)
	const payload = it1.id + ":" + it2.id + ":" + it1.opening_tf.ships[0].file
	assert.ok(offers(game, "transfer_ship").includes(payload), "意大利两支 TF 跨港（塔兰托↔那不勒斯）可转移")
	game = act(game, "transfer_ship", payload)
	assert.ok(it2.opening_tf.ships.some(item => item.file === payload.split(":")[2]))
	assert.equal(it1.moved, 1, "跨港调拨用掉源 TF 本阶段的海军活动")
	assert.ok(!offers(game, "transfer_ship").some(item => item.startsWith(it1.id + ":")),
		"源 TF 本阶段不能再做跨港调拨")
	/* 同格转移：不消耗活动，双向、逐舰可转 */
	game = toNaval(fresh())
	const home = byName(game, "公海舰队")
	game = act(game, "split_ship", home.id + ":de_bc3_Geneisenau.png")
	const split = newFleet(game, "de")
	const back = split.id + ":" + home.id + ":de_bc3_Geneisenau.png"
	const forth = home.id + ":" + split.id + ":" + home.opening_tf.ships[0].file
	assert.ok(offers(game, "transfer_ship").includes(back), "同格反向转移提供")
	assert.ok(offers(game, "transfer_ship").includes(forth), "同格正向转移提供")
	game = act(game, "transfer_ship", back)
	assert.equal(split.cf, 0, "转空后源 TF 战力为 0")
	assert.equal(fleets(game).filter(n => n.nation === "de").length, 1, "被转空的 TF 解散")
	assert.equal(home.opening_tf.ships.length, 5)
	/* 跨国不可转移（同格也按国籍分开） */
	rejects(game, "transfer_ship", home.id + ":" + it1.id + ":de_bc3_Lutzow.png")
}

/* ---------- 5. 跨港约束：目的港须本国控制，且不超过 50 战力 ---------- */
{
	let game = act(act(fresh(), "finish_setup"), "finish_setup")   // 英法环节
	const plymouth = byNameNation(game, "西部航道分舰队", "uk")    // 普利茅斯 23
	const home = byNameNation(game, "本土舰队", "uk")              // 斯卡帕 25
	const rosyth = byNameNation(game, "罗塞斯分舰队", "uk")        // 罗塞斯 25
	const gibraltar = byNameNation(game, "直布罗陀分舰队", "uk")   // 直布罗陀 21
	const ship = plymouth.opening_tf.ships[0].file
	assert.ok(offers(game, "transfer_ship").includes(plymouth.id + ":" + gibraltar.id + ":" + ship),
		"初设环节可跨港转移（目的港有余量）")
	/* 先把罗塞斯分舰队调进斯卡帕，凑满 50 战力上限 */
	game = act(game, "setup_select", rosyth.id)
	assert.ok(offers(game, "deploy").includes(String(home.hex)), "初设可把 TF 转位到同一港口")
	game = act(game, "deploy", String(home.hex))
	assert.equal(rosyth.hex, home.hex)
	assert.ok(!offers(game, "transfer_ship").some(item =>
		item.startsWith(plymouth.id + ":") && [home.id, rosyth.id].indexOf(item.split(":")[1]) >= 0),
		"目的港已满 50 战力时不提供转入")
	rejects(game, "transfer_ship", plymouth.id + ":" + home.id + ":" + ship)
	/* 拆战力同样受港口容量约束 */
	const cruiser = plymouth.id + ":" + home.id + ":ca:2"
	assert.ok(!offers(game, "transfer_factor").includes(cruiser), "港口满员时也不提供战力转入")
	rejects(game, "transfer_factor", cruiser)
	rejects(game, "transfer_factor", plymouth.id + ":" + gibraltar.id + ":ca:3")
	/* 法国两支 TF 都有具名舰：初设环节跨港双向都提供 */
	const brest = byNameNation(game, "大西洋舰队", "fr")
	const marseille = byNameNation(game, "地中海舰队", "fr")
	const frForth = brest.id + ":" + marseille.id + ":" + brest.opening_tf.ships[0].file
	const frBack = marseille.id + ":" + brest.id + ":" + marseille.opening_tf.ships[0].file
	assert.ok(offers(game, "transfer_ship").includes(frForth), "跨港正向转移提供")
	assert.ok(offers(game, "transfer_ship").includes(frBack), "跨港反向转移同样提供")
	game = act(game, "transfer_ship", frForth)
	assert.equal(brest.moved || 0, 0, "初设环节跨港调拨不消耗海军活动")
	assert.ok(marseille.opening_tf.ships.some(item => item.file === frForth.split(":")[2]))
	/* 同格战力调拨在海军阶段不消耗活动 */
	game = toNaval(fresh())
	const italian = byNameNation(game, "第 1 舰队", "it")
	game = act(game, "split_factor", italian.id + ":ca:2")
	const italianSplit = newFleet(game, "it")
	assert.ok(offers(game, "transfer_factor").includes(italianSplit.id + ":" + italian.id + ":ca:2"),
		"同格战力转回母 TF 提供")
	game = act(game, "transfer_factor", italianSplit.id + ":" + italian.id + ":ca:2")
	assert.equal(italianSplit.cf, 0)
	assert.equal(fleets(game).filter(n => n.nation === "it").length, 2, "被转空战力的 TF 解散")
	assert.equal(italian.opening_tf.cruiser, 6)
	assert.equal(italian.moved, 0, "同格调拨不消耗海军活动")
}

/* ---------- 6. 跨港战力转移：换港阶段目的港与容量同时校验；巡洋舰仍需偶数 ---------- */
{
	let game = toNaval(fresh())
	const it1 = byNameNation(game, "第 1 舰队", "it")
	const it2 = byNameNation(game, "第 2 舰队", "it")
	assert.ok(offers(game, "transfer_factor").includes(it1.id + ":" + it2.id + ":ca:2"))
	rejects(game, "transfer_factor", it1.id + ":" + it2.id + ":ca:3")
	game = act(game, "transfer_factor", it1.id + ":" + it2.id + ":ca:2")
	assert.equal(it1.opening_tf.cruiser, 4)
	assert.equal(it2.opening_tf.cruiser, 8)
	assert.equal(it1.moved, 1)
	assert.ok(!offers(game, "transfer_factor").some(item => item.startsWith(it1.id + ":")),
		"源 TF 本阶段不能再跨港调拨战力")
}

/* ---------- 7. 撤销：拆分、解散恢复 ---------- */
{
	let game = toNaval(fresh())
	const home = byName(game, "公海舰队")
	const before = snapshot(game)
	game = act(game, "split_ship", home.id + ":de_pb2_GrafSpee.png")
	game = act(game, "undo")
	assert.equal(snapshot(game), before, "撤销后编成回到拆分前")
	game = toNaval(fresh())
	const base = byName(game, "公海舰队")
	game = act(game, "split_factor", base.id + ":dd:2")
	const two = newFleet(game, "de")
	const count = fleets(game).length
	game = act(game, "transfer_factor", two.id + ":" + base.id + ":dd:2")
	assert.equal(fleets(game).length, count - 1, "被转空战力的 TF 解散")
	game = act(game, "undo")
	assert.equal(fleets(game).length, count, "撤销后解散的 TF 恢复")
	assert.equal(byName(game, "公海舰队").cf, 20, "撤销回到拆战力之后、转回之前")
}

/* ---------- 8. 已移动的 TF：拆出的新 TF 继承 moved，本阶段不能再移动 ---------- */
{
	let game = toNaval(fresh())
	const home = byName(game, "公海舰队")
	game = act(game, "select_naval", home.id)
	const destination = offers(game, "naval_move")[0]
	game = settle(act(game, "naval_move", destination))
	assert.equal(home.moved, 1)
	game = act(game, "split_ship", home.id + ":de_bc3_Scharnhorst.png")
	const split = newFleet(game, "de")
	assert.ok(split, "已移动的 TF 也能拆分")
	assert.equal(split.hex, home.hex, "拆分算子在母 TF 的新位置")
	assert.equal(split.moved, 1, "新 TF 继承已移动标志")
	assert.ok(!offers(game, "select_naval").includes(split.id), "新 TF 本阶段不能再移动")
}

/* ---------- 9. 初设环节调整后，初设仍可完成 ---------- */
{
	let game = act(act(fresh(), "finish_setup"), "finish_setup")   // 英法环节
	const british = byName(game, "本土舰队")
	game = act(game, "split_ship", british.id + ":" + british.opening_tf.ships[0].file)
	const split = newFleet(game, "uk")
	assert.ok(split, "初设环节拆分成功")
	assert.ok(offers(game, "setup_select").includes(split.id), "新 TF 在初设中可转位")
	for (let index = 0; index < 2; index++)
		game = act(game, "finish_setup")
	require("./mobilization-fixture")(game)
	assert.equal(game.state, "move", "拆分后初设可正常完成")
	assert.ok(fleets(game).some(n => n.id === split.id), "初设完成后新 TF 仍在场")
}

/* ---------- 10. 换港阶段之外关闭 ---------- */
{
	let game = toNaval(fresh())
	const home = byName(game, "公海舰队")
	game = act(game, "select_naval", home.id)
	assert.equal(game.state, "naval_destination")
	for (const verb of ["split_ship", "transfer_ship", "split_factor", "transfer_factor"])
		assert.equal(offers(game, verb).length, 0, "选港过程中不提供编成调整")
	rejects(game, "split_ship", home.id + ":de_bc3_Geneisenau.png")
	rejects(game, "split_factor", home.id + ":ca:3")
	game = act(game, "stop_naval")
	assert.equal(game.state, "move")
	assert.ok(offers(game, "split_ship").length > 0, "回到换港阶段后恢复")
	assert.ok(offers(game, "split_factor").length > 0, "战力调整同时恢复")
}

/* ---------- 11. 同格编成调整随时可做：战斗段 / 建造段 / 海军重部署 ---------- */
{
	/* (a) 战斗段：进攻方仍可拆并同格 TF */
	let game = toNaval(fresh())
	const german = byName(game, "公海舰队")
	game = act(game, "finish_naval")
	game = act(game, "end_movement")
	assert.equal(game.state, "combat")
	assert.ok(offers(game, "split_ship").includes(german.id + ":de_bc3_Geneisenau.png"),
		"战斗段仍提供同格拆分")
	game = act(game, "split_ship", german.id + ":de_bc3_Geneisenau.png")
	const combatSplit = newFleet(game, "de")
	assert.ok(combatSplit, "战斗段拆分成功")
	assert.ok(offers(game, "transfer_factor").includes(german.id + ":" + combatSplit.id + ":ca:2"),
		"战斗段仍提供同格战力转移")
	/* (b) 建造段：sequence 白名单放行编成调整 */
	game = toNaval(fresh())
	const home = byName(game, "公海舰队")
	game = act(game, "finish_naval")
	game = act(game, "end_movement")
	game = act(game, "end_combat")
	assert.equal(game.segment, "construction")
	assert.ok(offers(game, "split_factor").includes(home.id + ":ca:2"),
		"建造段仍提供同格战力拆分（白名单放行）")
	game = act(game, "split_factor", home.id + ":ca:2")
	assert.equal(newFleet(game, "de").opening_tf.cruiser, 2)
	/* (c) 海军重部署段：同格随时、跨港要源 TF 本阶段尚未调动 */
	let nr = rules.setup(11, SCENARIO, { solo: true, sequence: 3 })
	for (let index = 0; index < 4; index++) nr = act(nr, "finish_setup")
	require("./mobilization-fixture")(nr)
	for (const verb of ["finish_air", "finish_naval", "end_movement", "end_combat",
		"finish_construction", "finish_ground_redeployment"]) nr = act(nr, verb)
	assert.equal(nr.state, "naval_redeployment")
	const itA = byNameNation(nr, "第 1 舰队", "it")
	const itB = byNameNation(nr, "第 2 舰队", "it")
	const cross = itA.id + ":" + itB.id + ":" + itA.opening_tf.ships[0].file
	assert.ok(offers(nr, "transfer_ship").includes(cross), "海军重部署阶段可跨港转移（源 TF 尚未调动）")
	nr = act(nr, "split_factor", itB.id + ":ca:2")
	const same = newFleet(nr, "it")
	const back = same.id + ":" + itB.id + ":ca:2"
	assert.ok(offers(nr, "transfer_factor").includes(back), "海军重部署阶段同格可转移")
	nr.nr_done.push(same.id)
	assert.ok(offers(nr, "transfer_factor").includes(back), "同格转移不受 nr_done 影响")
	nr.nr_done.push(itA.id)
	assert.ok(!offers(nr, "transfer_factor").some(item => item.startsWith(itA.id + ":")),
		"已调动的源 TF 不再提供跨港调拨")
	nr = act(nr, "transfer_factor", back)
	assert.equal(same.cf, 0, "重部署段的同格转移实际生效")
	assert.equal(fleets(nr).filter(n => n.nation === "it").length, 2, "转空的 TF 在重部署段同样解散")
}

console.log("TF reorganisation: split ship/factor, same-hex and cross-port transfer, guards and undo")
