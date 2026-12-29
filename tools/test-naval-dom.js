"use strict"
/* 海军备用池 DOM 渲染自检：用 vm + 极简 DOM stub 真实执行 play.js 的
 * render_pools → render_naval_pool → layout_pool_column → apply_face 链路。
 * 运行：node tools/test-naval-dom.js   （在 awaw 目录下）
 */
const vm = require("vm")
const fs = require("fs")
const path = require("path")

const dir = path.join(__dirname, "..")
const read = f => fs.readFileSync(path.join(dir, f), "utf8")

let fails = 0
function ok(cond, msg) {
	if (cond)
		console.log("  ✓", msg)
	else {
		fails++
		console.log("  ✗ FAIL:", msg)
	}
}

/* ---------- DOM stub ---------- */
function mk_el(tag) {
	const el = {
		tagName: (tag || "div").toUpperCase(),
		style: {}, dataset: {}, children: [], parentNode: null,
		className: "", title: "", textContent: "", innerHTML: "",
		offsetWidth: 0, offsetHeight: 0,
		appendChild(c) { this.children.push(c); c.parentNode = this; return c },
		replaceChildren(...nodes) {
			for (const child of this.children) child.parentNode = null
			this.children.length = 0
			for (const node of nodes) this.appendChild(node)
		},
		removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); return c },
		remove() { if (this.parentNode) this.parentNode.removeChild(this) },
		listeners: {}, addEventListener(type, fn) { this.listeners[type] = fn }, removeEventListener() {},
		setAttribute() {}, getAttribute() { return null },
		closest() { return null },
		getBoundingClientRect() { return { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 } },
		classList: { toggle() {}, add() {}, remove() {}, contains() { return false } },
	}
	Object.defineProperty(el, "firstChild", { get() { return this.children[0] || null } })
	return el
}
const by_id = {}
const doc = {
	getElementById(id) { return by_id[id] || (by_id[id] = mk_el("div")) },
	createElement: mk_el,
	createElementNS: (ns, t) => mk_el(t),
	addEventListener() {},
	querySelector() { return mk_el("div") },
	querySelectorAll() { return [] },
	body: mk_el("body"),
	documentElement: mk_el("html"),
}
class FakeImage {
	constructor() { this.complete = false; this.naturalWidth = 0 }
	set src(v) { this._src = v }
	get src() { return this._src }
}
const win = {
	addEventListener() {}, removeEventListener() {},
	location: { pathname: "/awaw/play.html", search: "?game=1", href: "http://localhost/awaw/play.html?game=1" },
	history: { replaceState() {} },
	devicePixelRatio: 1, innerWidth: 1280, innerHeight: 900,
	document: doc,
}

const sandbox = {
	console, window: win, document: doc, Image: FakeImage,
	setTimeout: (fn) => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {},
	addEventListener: () => {}, XMLHttpRequest: function () {},
	Math, JSON, parseInt, parseFloat, isNaN, Number, String, Array, Object, Set, Map, Date, RegExp,
	fetch: () => Promise.reject(new Error("no net")),
	navigator: { userAgent: "node" },
}
sandbox.globalThis = sandbox
vm.createContext(sandbox)

/* ---------- 加载数据脚本（与浏览器同样的全局词法环境） ---------- */
vm.runInContext(read("data.js"), sandbox, { filename: "data.js" })
vm.runInContext(read("units.js"), sandbox, { filename: "units.js" })
sandbox.data = win.data
/* client.js 提供的全局（play.js 直接引用裸名） */
sandbox.view = {
	units: [], build: [], actions: {}, pool_sel: null,
	turn_side: "AX", phase: "movement", overflow: [], flash: null,
}
sandbox.player = "AX"
sandbox.game_log = []
vm.runInContext(read("play.js"), sandbox, { filename: "play.js" })

/* ---------- 跑渲染链 ---------- */
let err = null
try {
	sandbox.render_pools()
} catch (e) {
	err = e
}
if (err) console.log(err.stack)
ok(!err, "render_pools() 全程无异常" + (err ? "（" + err.message + "）" : ""))

/* 遍历 pb_naval_body 统计 */
const body = by_id["pb_naval_body"]
let secs = 0, rows = 0, cols = 0, units = 0
const faces = []
const walk = (el) => {
	for (const c of el.children || []) {
		if (c.className === "pb_sec") secs++
		if (c.className === "pool_nation") rows++
		if (c.className === "pool_column") cols++
		if (c.className && c.className.indexOf("unit ") === 0) {
			units++
			faces.push(c.style.backgroundImage || "")
		}
		walk(c)
	}
}
if (body) walk(body)
ok(!!body, "pb_naval_body 元素存在")
ok(secs === 4, "4 个阵营分区（AX/AW/AS/NEUTRAL）（实际 " + secs + "）")
ok(units === sandbox.data.naval_types.length,
	"海军算子全部入 DOM（期望 " + sandbox.data.naval_types.length + "，实际 " + units + "）")
console.log("  face samples:", JSON.stringify(faces.slice(0, 2)), JSON.stringify(faces[faces.length - 1]))
ok(faces.every(f => /^url\("images\/NAVAL\/[A-Za-z0-9_.\-]+\.png"\)$/.test(f)),
	"每枚 face 均指向 images/NAVAL/<file>")
ok(cols >= Math.ceil(sandbox.data.naval_types.length / 15),
	"列数 " + cols + "（每列 ≤15 枚 → 分块生效）")
/* 抽查 label 与图片名 */
const bismarck = by_id && null
const flat = []
const dig = (el) => { for (const c of el.children || []) { if (c.u) flat.push(c.u); dig(c) } }
if (body) dig(body)
const bm = flat.find(u => u.file === "de_bb4_Bismarck.png")
ok(!!bm && String(bm.label).includes("4 战力"), "Bismarck 标签含战力（" + (bm ? bm.label : "-") + "）")
const dca = flat.find(u => u.file === "de_ca.png")
ok(!!dca && String(dca.label).includes("可变战力"), "de_ca 标记可变战力（M3 接入）")
ok(flat.every(u => u.id.indexOf("NV_") === 0), "全部 id 前缀 NV_（不与游戏算子冲突）")

/* ---------- 第 11 轮：A 类两小类面规格（naval_face_plan 纯函数） ---------- */
const nplan = sandbox.naval_face_plan
ok(!!nplan, "naval_face_plan 已暴露")
const P_SUB = { unit_class: "naval", nav_kind: "strategic", cf_pos: "top",
	type_code: "sub", nation: "de", level: 3, fixed_face: "de_sub.png" }
const p1 = nplan(P_SUB)
ok(p1.mode === "cf" && p1.pos === "top" && p1.text === "3",
	"SUB/ASUB：战力数字上半区中央")
const p2 = nplan({ unit_class: "naval", nav_kind: "strategic", cf_pos: "bottom",
	type_code: "asw", nation: "uk", level: 4 })
ok(p2.mode === "cf" && p2.pos === "bottom" && p2.text === "4",
	"ASW/CVE/NTR：战力数字下半区中央（同 StrB）")
const p3 = nplan({ unit_class: "naval", nav_kind: "line", cf_pos: "bottom",
	type_code: "dd", nation: "de", level: 4 })
ok(p3.mode === "code" && p3.pos === "bottom" && p3.text === "DD4",
	"DD 可变面：「DD+战力」下半区")
const p4 = nplan({ unit_class: "naval", nav_kind: "line", cf_pos: "bottom",
	type_code: "ca", nation: "uk", level: 6 })
ok(p4.mode === "code" && p4.text === "CA6", "CA 可变面：「CA+战力」下半区")
const p5 = nplan({ unit_class: "naval", nav_kind: "line", cf_pos: "bottom",
	type_code: "dd", nation: "es", level: 1, embedded: 1 })
ok(p5.mode === "raw", "底图已印战力的 DD/CA（小国固定面）→ 只显底图")
ok(nplan({ unit_class: "naval", nav_kind: "strategic", cf_pos: "top",
	type_code: "sub", nation: "de" }).mode === "raw",
	"备用池条目（无战力）→ 原图展示")
/* get_face 海军实例：底图未加载时先回原图 URL（不抛、不合成） */
const gf = sandbox.get_face(P_SUB)
ok(gf === "images/NAVAL/de_sub.png",
	"get_face 海军实例：Image 未就绪 → 回退原图（onload 后重渲合成面）")
/* 池条目仍走原图（无 cf/level） */
const gf2 = sandbox.get_face({ unit_class: "naval", file: "uk_asw.png" })
ok(gf2 === "images/NAVAL/uk_asw.png", "uk_asw 已入海军池并以原图展示")
ok(sandbox.data.naval_types.some(t => t.type === "asw" && t.nation === "uk"),
	"ASW 迁入 naval_types（第 11 轮）")
ok(sandbox.data.air_types.every(t => t.code !== "asw"),
	"air_types 不再含 asw")

/* ---------- 第 12 轮：船厂表面板（铺设算子 + 下水按钮） ---------- */
sandbox.view.shipyards = [
	{ id: "S1", nation: "de", code: "dd", cf: 4, turn: 0, side: "AX", ready: true,
	  file: "de_dd.png", nav_kind: "line", cf_pos: "bottom", embedded: 0 },
	{ id: "S2", nation: "uk", code: "ca", cf: 2, turn: 0, side: "AW", ready: false,
	  file: "uk_ca.png", nav_kind: "line", cf_pos: "bottom", embedded: 0 },
]
sandbox.view.actions.launch_naval = ["S1"]
let err2 = null
try { sandbox.render_pools() } catch (e) { err2 = e }
ok(!err2, "船厂表渲染全程无异常" + (err2 ? "（" + err2.message + "）" : ""))
const countryCard = nation => by_id.country_pools.children.find(el => el.dataset.nation === nation)
const countryPool = (nation, kind) => countryCard(nation)?.children.find(el => el.dataset.pool === kind)
const countryButton = nation => by_id.force_pool_countries.children.find(el => el.dataset.nation === nation)
const selectCountry = nation => countryButton(nation).listeners.click()
const board = () => by_id.force_pool_board
const sheet = () => board().children[1].children[0]
const countersIn = zone => sheet().children.find(el => el.dataset.zone === zone)?.children[1].children || []
const shopRows = () => board().children[2]?.children.filter(el => el.className === "shop_row") || []
function descendants(elements) {
	return elements.flatMap(el => [el, ...descendants(el.children)])
}
ok(!board().hidden && board().dataset.nation === "de", "直接打开德国大图，无需点缩略图")
ok(countersIn("yard").length === 1 && countersIn("yard")[0].dataset.unit === "S1", "德国船厂只显示本国舰艇")
const germanYard = countersIn("yard")[0]
ok(germanYard.tagName === "BUTTON" && germanYard.title.includes("可下水"), "S1 的下水权限在图板中保留")
ok(/^images\/NAVAL\/de_dd\.png$/.test(germanYard.children[0].src), "船厂算子使用现有 NAVAL 图面")
selectCountry("uk")
ok(countersIn("yard").length === 1 && countersIn("yard")[0].dataset.unit === "S2", "切换英国后仅显示英国舰艇")
ok(countersIn("yard")[0].tagName === "SPAN" && countersIn("yard")[0].title.includes("在建"), "未完工舰艇为只读算子")
selectCountry("de")
ok(!countryCard("de") && !countryCard("uk"), "有 SC 图的国家不重复显示旧面板")
/* 构成图与 SC 兵力池图缩小，让印刷格与算子接近一比一（TF 图在 800 基础上再缩 20%） */
const playCss = read("play.css")
ok(/\.fleet_status_sheet \{[^}]*width: min\(100%, 640px\)/.test(playCss) &&
	/\.fleet_status_sheet \{[^}]*min-width: 400px/.test(playCss) &&
	/\.force_pool_sheet \{[^}]*max-width: 800px/.test(playCss) &&
	/\.force_pool_sheet \{[^}]*min-width: 496px/.test(playCss),
	"TF 构成图再缩小 20%（800→640），SC 图保持 800")
ok(/\.chart_cell \{[^}]*overflow: visible/.test(playCss) &&
	/\.chart_cell \.tf_component \{[^}]*width: 34px/.test(playCss) &&
	!/\.chart_cell \.tf_chart_select/.test(playCss),
	"构成图格内算子按 34px 显示（不再挤成 22px 小图），超出格子时可见不滚动")

sandbox.player = "Solo"
sandbox.data.cells = { "473": {} }
sandbox.view.actions = { select_naval: ["N1"] }
for (const [side, nation] of [["AX", "de"], ["AW", "uk"], ["AS", "ru"]]) {
	sandbox.view.turn_side = side
	const ship = { id: "N1", grid: "473", nation, unit_class: "naval" }
	ok(sandbox.is_selectable(ship), "Solo 在 " + side + " 回合可点击本方舰艇")
	const other = { ...ship, nation: nation === "uk" ? "ru" : "uk" }
	ok(!sandbox.is_selectable(other), "Solo 在 " + side + " 回合不能点击他方舰艇")
}

sandbox.view.turn_side = "AX"
sandbox.view.brp = { AX: 6 }
/* P2-N03：有 SC 图的国家海军建造移到右侧建造托盘，数量输入行只留空军/地面。 */
sandbox.view.build = [{ kind: "air", side: "AX", nation: "de", code: "aaf",
	cn: "陆航", producible: true, unlimited: true, max: 10, cost_per_cf: 3,
	cost_by_cf: Array.from({ length: 11 }, (_, cf) => cf * 3) }]
sandbox.view.actions = { build_air: ["de:aaf:1", "de:aaf:2"] }
sandbox.render_pools()
const shopRow = shopRows()[0]
ok(countersIn("setup")[0]?.className === "force_pool_empty" && !!shopRow,
	"无库存时说明当前为空，无限制造项目保留独立建造操作")
const qty = shopRow.children.find(el => el.tagName === "INPUT")
const price = shopRow.children.find(el => el.className === "shop_cost")
const buy = shopRow.children.find(el => el.className === "shop_buy")
qty.value = "3"
qty.listeners.input()
ok(buy.disabled && price.textContent.includes("差 3"), "预算不足时显示差额并禁用制造")
qty.value = "2"
qty.listeners.input()
ok(!buy.disabled && price.textContent.includes("购买后余 0"), "恰好付清时允许制造")

sandbox.view.phase = "redeployment"
// A3R uses the server's rounded price table.
sandbox.view.ruleset = "a3r"
sandbox.view.national_brp = { de: 6, it: 100 }
sandbox.view.brp = { AX: 106 }
sandbox.view.build = [{ kind: "air", side: "AX", nation: "de", code: "strb",
  cn: "SAC", producible: true, cap: 5, max: 5, cost_per_cf: 2,
  cost_by_cf: [0, 2, 3, 5, 6, 8] }]
sandbox.view.actions = { build_air: ["de:strb:3"] }
sandbox.render_pools()
const a3rRow = shopRows()[0]
const a3rQty = a3rRow.children.find(el => el.tagName === "INPUT")
a3rQty.value = "3"
a3rQty.listeners.input()
ok(a3rRow.children.find(el => el.className === "shop_cost").textContent.includes("购买后余 1"),
  "A3R 前端按服务端价格表显示 3 SAC 花费 5 BRP")
a3rQty.value = "5"
a3rQty.listeners.input()
ok(a3rRow.children.find(el => el.className === "shop_cost").textContent.includes("差 2"),
  "A3R 前端不能使用同盟国家余额购买")

const mapBoard = mk_el("main")
sandbox.document.querySelector = selector => selector === "main" ? mapBoard : null
const poolPage = sandbox.document.getElementById("unit_pools")
poolPage.hidden = true
sandbox.toggle_country_pools()
ok(!poolPage.hidden && mapBoard.inert, "顶部入口打开独立兵力页，地图停止接收输入")
sandbox.view.actions = { place_built: ["473"] }
sandbox.update_move_targets()
ok(poolPage.hidden && !mapBoard.inert, "收到建造落点后自动返回地图")

/* ---------- 建造托盘：兵力池表右边的 counter tray ---------- */
{
	const traySent = []
	const trayBase = { ...sandbox.view }
	const prevSend = sandbox.send_action
	sandbox.send_action = (...args) => traySent.push(args)
	const trayView = {
		...trayBase,
		phase: "construction",
		turn_side: "AX",
		build: [
			{ kind: "naval", side: "AX", nation: "de", code: "ca", cn: "CA", shipyard: 1,
				producible: 0, unlimited: 1, max: 10, cf_step: 2, cost_per_cf: 3 },
			{ kind: "naval", side: "AX", nation: "de", code: "sub", cn: "潜艇", shipyard: 0,
				producible: 1, unlimited: 1, max: 10, cf_step: 1, cost_per_cf: 3 },
		],
		shipbuilding: [{ port: "Kiel", nation: "de", side: "AX", rate: 2, capacity: 4,
			spent: 0, left: 2, used: 2 }],
		actions: { build_naval: ["de:ca:2:Kiel", "de:sub:1"] },
	}
	sandbox.view = trayView
	sandbox.render_pools()
	selectCountry("de")
	const tray = () => board().children[1].children[1]
	ok(tray().className === "build_tray" && tray().dataset.nation === "de", "兵力池表右侧有建造托盘")
	ok(/图册/.test(tray().children[0].textContent), "托盘标题写的是海军备用算子图册")
	const groups = () => tray().children.filter(el => el.className === "tray_group")
	const sheetOf = kind => groups().find(el => el.dataset.kind === kind)
		.children.find(el => el.className === "tray_sheet")
	const counterOf = (kind, key) => sheetOf(kind).children
		.find(el => el.dataset.key === String(key))
	const caCounter = counterOf("ca", 2)
	ok(caCounter.className === "tray_counter" && /\.png$/.test(caCounter.children[0].src),
		"托盘里是可点的舰算子（counter face），不是文字按钮")
	ok(!caCounter.disabled && caCounter.dataset.payload === "de:ca:2:Kiel", "CA 算子对应 Kiel 船坞图载荷")
	caCounter.listeners.click()
	ok(traySent.at(-1).join() === "build_naval,de:ca:2:Kiel", "点算子直接把新 CA 放进船坞图")
	const subCounter = counterOf("sub", 1)
	ok(!subCounter.disabled, "潜艇等直落型在图册里也有算子")
	subCounter.listeners.click()
	ok(traySent.at(-1).join() === "build_naval,de:sub:1", "直落型下单后再去地图/SW 盒选落点")

	/* 船坞满 / 建造点用完：算子变灰，原因写进提示，而不是悄悄失败 */
	sandbox.view = { ...trayView, actions: { build_naval: ["de:sub:1"] },
		shipbuilding: [{ port: "Kiel", nation: "de", side: "AX", rate: 2, capacity: 4,
			spent: 2, left: 0, used: 4 }] }
	sandbox.render_pools()
	selectCountry("de")
	const full = counterOf("ca", 2)
	ok(full.disabled && /建造点用完|已满/.test(full.title), "船坞满/无点时 CA 算子禁用并标注原因")

	/* 真实规则视图 + 图册：具名舰每艘只有一枚，在场的不出现 */
	const engine = require("../rules")
	let real = engine.setup(21, "AWAW Europe (Foundation)", { solo: true })
	for (let index = 0; index < 4; index++) real = engine.action(real, "Solo", "finish_setup")
	require("./mobilization-fixture")(real)
	for (const verb of ["finish_air", "finish_naval", "end_movement", "end_combat"])
		real = engine.action(real, "Solo", verb)
	real = engine.action(real, "Solo", "advance_shipyard", "S2")   /* 秋列 CA 下水，腾出 Kiel 一个位 */
	const realView = engine.view(real, "Solo")
	const reserve = realView.naval_reserve.de.map(hull => hull.name)
	ok(reserve.includes("Moltke") && !reserve.includes("Bismarck") && !reserve.includes("GrafSpee"),
		"图册只列还没上板的具名舰（Bismarck 在船坞图上、GrafSpee 在 TF 里）")
	ok((realView.actions.build_naval || []).includes("de:bb:Moltke"), "规则侧给具名舰提供无港载荷")
	sandbox.view = realView
	sandbox.render_pools()
	selectCountry("de")
	const moltke = counterOf("named", "Moltke")
	ok(moltke && moltke.dataset.code === "bb" && !moltke.disabled &&
		moltke.dataset.payload === "de:bb:Moltke",
		"真实视图下 Moltke 算子可点，载荷与规则一致")
	ok(moltke.children[0].src === "images/NAVAL/de_bb4_Moltke.png", "具名舰用自己那枚固定面")
	moltke.listeners.click()
	ok(traySent.at(-1).join() === "build_naval,de:bb:Moltke", "点具名舰算子直接进船坞图")
	const liveCa = counterOf("ca", 2)
	ok(!liveCa.disabled && liveCa.dataset.payload === "de:ca:2:Kiel", "真实视图中 CA 用 Kiel 载荷")
	const plus = sheetOf("ca").parentNode.children
		.find(el => el.className === "tray_cfbar").children.find(el => el.textContent === "+")
	plus.listeners.click()
	const caFour = counterOf("ca", 4)
	ok(caFour && caFour.dataset.payload === "de:ca:4:Kiel", "± 调战力后算子载荷跟着变")
	sandbox.view = trayBase
	sandbox.send_action = prevSend
	sandbox.render_pools()
}

/* 船坞图同一格多艘在建舰：叠成一摞、右下角标艘数、能动的那艘在最上面 */
{
	const stackedBase = { ...sandbox.view }
	const prevSend = sandbox.send_action
	const stackedSent = []
	sandbox.send_action = (...args) => stackedSent.push(args)
	const stackShip = (id, code, cf, name, file, canAdvance) => ({
		id, nation: "de", code, cf, name, file, chart: true, side: "AX",
		yard_port: "Kiel", launch_season: "Fall", yard_row: 2, season: "Fall",
		in_column: true, advanced: false, laid: false,
		can_advance: canAdvance, can_launch: false, points_left: 1, yard_rate: 2,
	})
	sandbox.view = {
		...stackedBase,
		phase: "construction", turn_side: "AX", build: [], shipbuilding: [
			{ port: "Kiel", nation: "de", side: "AX", rate: 2, capacity: 4, spent: 0, left: 2, used: 2 }],
		shipyards: [
			stackShip("S1", "ca", 2, "CA", "de_ca.png", false),
			stackShip("S2", "bb", 4, "Moltke", "de_bb4_Moltke.png", true),
		],
		actions: { advance_shipyard: ["S2"], build_naval: [] },
	}
	sandbox.render_pools()
	selectCountry("de")
	const cell = sheet().children.find(el => el.dataset.yardSlot === "Kiel:Fall:2")
	ok(!!cell, "同格的两艘在建舰共用一个格子")
	ok(cell.className.includes("is_stack") && cell.dataset.count === "2",
		"同格多艘标成堆叠并记录艘数")
	ok(cell.children.some(el => el.className === "chart_cell_count" && el.textContent === "×2"),
		"堆叠角标显示 ×2")
	const counters = cell.children.filter(el => el.className === "force_pool_counter")
	ok(counters.length === 2 && counters[1].dataset.unit === "S2",
		"能续建的那艘排在最上面")
	ok(counters[0].style.transform === "translate(0%, 0%)" &&
		counters[1].style.transform === "translate(7%, 7%)",
		"两枚算子错开摆放而不是完全重叠")
	ok(counters[1].style.zIndex === "2", "上面的算子层级高于下面的")
	sandbox.view = stackedBase
	sandbox.send_action = prevSend
	sandbox.render_pools()
}

/* 船坞图一格的其他选项面板：加速/推迟/拆毁按服务端载荷下发，不可用禁用并写原因 */
{
	const opsBase = { ...sandbox.view }
	const prevSend = sandbox.send_action
	const opsSent = []
	sandbox.send_action = (...args) => opsSent.push(args)
	const opsShip = (id, cf, name, file, extra = {}) => ({
		id, nation: "de", code: "bb", cf, name, file, chart: true, side: "AX",
		yard_port: "Kiel", launch_season: "Winter", yard_row: 3, season: "Winter",
		in_column: true, advanced: false, laid: false, can_advance: false, can_launch: false,
		points_left: 2, yard_rate: 2, accel_brp: 6, accel_two_brp: 9, ...extra,
	})
	sandbox.view = {
		...opsBase,
		phase: "construction", turn_side: "AX", build: [], shipbuilding: [
			{ port: "Kiel", nation: "de", side: "AX", rate: 2, capacity: 4, spent: 0, left: 2, used: 2 }],
		shipyards: [
			opsShip("S3", 4, "Bismarck", "de_bb4_Bismarck.png", {
				can_accel: true, can_accel_two: true, can_defer: true, can_scuttle: true }),
			opsShip("S4", 4, "Tirpitz", "de_bb4_Tirpitz.png", {
				can_accel: false, accel_reason: "本回合这艘舰已经动过一次。" }),
		],
		actions: { accel_shipyard: ["S3", "S3:two"], defer_shipyard: ["S3"],
			scuttle_shipyard: ["S3", "S4"] },
	}
	sandbox.render_pools()
	selectCountry("de")
	const cell = () => sheet().children.find(el => el.dataset.yardSlot === "Kiel:Winter:3")
	const more = cell().children.find(el => el.className === "chart_cell_more")
	ok(!!more, "船坞图格子有「其他选项」入口")
	more.listeners.click()
	const panel = board().children[1].children.find(el => el.className === "shipyard_ops")
	ok(!!panel, "点入口展开其他选项面板")
	ok(panel.children[0].textContent.includes("Kiel") &&
		panel.children[0].textContent.includes("3 行"), "面板标题写清港口/季节列/行")
	const opsOf = unit => panel.children.find(el => el.className === "shipyard_ops_ship" &&
		el.dataset.unit === unit)
	const verbOf = (unit, verb, arg) => opsOf(unit).children[1].children.find(el =>
		el.className === "shipyard_ops_verb" && el.dataset.verb === verb && el.dataset.arg === arg)
	ok(/加速一列/.test(verbOf("S3", "accel_shipyard", "S3").textContent) && !verbOf("S3", "accel_shipyard", "S3").disabled,
		"可加速时按钮亮起")
	verbOf("S3", "accel_shipyard", "S3").listeners.click()
	verbOf("S3", "accel_shipyard", "S3:two").listeners.click()
	verbOf("S3", "defer_shipyard", "S3").listeners.click()
	verbOf("S3", "scuttle_shipyard", "S3").listeners.click()
	ok(JSON.stringify(opsSent) === JSON.stringify([["accel_shipyard", "S3"],
		["accel_shipyard", "S3:two"], ["defer_shipyard", "S3"], ["scuttle_shipyard", "S3"]]),
		"四个选项各自下发服务端载荷")
	const blocked = verbOf("S4", "accel_shipyard", "S4")
	ok(!!blocked && blocked.disabled && /已经动过一次/.test(blocked.title),
		"不可加速的那艘禁用并把服务端原因写在提示里")
	blocked.listeners.click()
	ok(opsSent.length === 4, "禁用按钮点击不发动作")
	panel.children.at(-1).listeners.click()
	const closed = board().children[1].children.find(el => el.className === "shipyard_ops")
	ok(!closed, "关闭按钮收起面板")
	sandbox.view = opsBase
	sandbox.send_action = prevSend
	sandbox.render_pools()
}

const fleetGame = require("../rules").setup(42, "AWAW Europe (Foundation)", { solo: true, fleet_opening: true })
const fleetView = require("../rules").view(fleetGame, "Solo")
const previousView = sandbox.view
const previousSendAction = sandbox.send_action
sandbox.view = { ...previousView }
sandbox.view.units = fleetView.units.filter(unit => unit.task_force)
sandbox.view.phase = "construction"
sandbox.view.turn_side = "AW"
sandbox.view.national_brp = { de: 100, uk: 40, ca: 3, at: 0 }
const minorBuild = { kind: "air", side: "AW", code: "aaf", cn: "陆航", producible: true, cap: 1, max: 1, cost_per_cf: 3 }
sandbox.view.build = [{ ...minorBuild, nation: "ca" }, { ...minorBuild, nation: "at" }]
sandbox.view.actions = { build_air: ["ca:aaf:1"] }
sandbox.render_pools()
const germanChart = sheet().children[0]
ok(germanChart.src === "images/GLOBAL/GerESC.jpg" && fs.existsSync(path.join(dir, germanChart.src)),
	"德国栏引用现有欧洲战区 SC 图")
const chartFiles = [...read("play.html").matchAll(/href="(images\/GLOBAL\/[^\"]*60\.jpg)"/g)]
ok(chartFiles.length === 4 && chartFiles.every(([,file]) => fs.existsSync(path.join(dir, file))), "四张 TF 表链接指向现有图片")
const chartSections = () => Array.from(by_id.fleet_status_sheets.children).filter(el => el.dataset?.chart)
const chartCells = () => chartSections().flatMap(section => descendants([section]).filter(el => el.dataset?.fleet))
ok(chartCells().some(cell => /波罗的海舰队/.test(cell.title || "") &&
	/慢速主力舰 4、巡洋舰 2、驱逐舰 4/.test(cell.title || "")),
	"没有阵营图的舰队也在构成图格子里给出战力明细（格子提示）")
ok(chartSections().length > 0, "构成图按阵营分块")
const smallGroup = by_id.minor_builds.children[0]
ok(by_id.minor_builds.children.length === 1 && smallGroup.dataset.faction === "AW" && smallGroup.children.length === 2,
	"同阵营小国合并为一组，只显示实际可执行的建造")
ok(!countryPool("ca", "build") && !countryPool("at", "build"), "小国条目不在国家栏重复出现")
const sent = []
sandbox.send_action = (...args) => sent.push(args)
const caBuild = smallGroup.children.find(row => row.dataset.nation === "ca")
const atBuild = smallGroup.children.find(row => row.dataset.nation === "at")
caBuild.children.find(el => el.className === "shop_buy").listeners.click()
ok(!atBuild && JSON.stringify(sent) === JSON.stringify([["build_air", "ca:aaf:1"]]), "无合法动作的条目不显示，合并后仍用原国籍发动作")
smallGroup.open = true
sandbox.render_pools()
ok(by_id.minor_builds.children[0].open, "刷新兵力区后保留小国展开状态")
sandbox.view.units = []
sandbox.view.build = []
sandbox.render_pools()
ok(by_id.minor_builds.hidden && chartCells().length === 0, "清理旧的舰队和小国分组")

const activeSetup = require("../rules").action(fleetGame, "Solo", "finish_setup")
activeSetup.shipyards = [{ id: "S3", nation: "de", code: "bb", cf: 4, turn: 0,
	yard_port: "Kiel", yard_level: 4, launch_season: "Winter", file: "de_bb4_Tirpitz.png" }]
sandbox.view = require("../rules").view(activeSetup, "Solo")
sandbox.view.shipyards.push(
	{ id: "S1", nation: "de", code: "dd", cf: 4, file: "de_dd.png", ready: false, side: "AX", launch_season: "Winter" },
	{ id: "S2", nation: "de", code: "dd", cf: 1, file: "de_dd.png", ready: true, side: "AX", launch_season: "Fall" },
)
const sampleAircraft = sandbox.view.units.find(unit => unit.nation === "de" && unit.unit_class === "air")
sandbox.view.pool_schedule = [
	{ ...sampleAircraft, id: "RES-FALL", label: "秋季待建", grid: null, release_turn: 0 },
	{ ...sampleAircraft, id: "RES-WINTER", label: "冬季增援", grid: null, release_turn: 1 },
]
sandbox.render_pools()
selectCountry("de")
const liveBoard = by_id.force_pool_board
const liveSheet = () => liveBoard.children[1].children[0]
ok(!liveBoard.hidden && liveSheet().children[0].src === "images/GLOBAL/GerESC.jpg", "德国图板显示原版 SC 底图")
ok(!liveSheet().children.some(el => el.dataset.zone === "fleet"), "已部署的 TF 不再复制到 SC 图")
const autumnStock = descendants(countersIn("setup")).filter(el => el.dataset.unit === "stock-de-" + sampleAircraft.type_code)
ok(autumnStock.length === 1 && Number(autumnStock[0].children[1].textContent) >= sampleAircraft.level &&
	!descendants(countersIn("setup")).some(el => el.u?.id === sampleAircraft.id),
	"1939 秋空军库存使用一枚算子，已部署飞机不重复进入图板")
const slots = liveSheet().children.filter(el => el.dataset.yardSlot)
ok(slots.some(el => el.dataset.yardSlot === "Kiel:Winter:2" && el.children[0].dataset.unit === "S1" && el.children[0].tagName === "SPAN"), "未完工舰艇放到对应季节与级数的船坞格")
ok(slots.some(el => el.dataset.yardSlot === "Kiel:Fall:launch" && el.children[0].dataset.unit === "S2"), "完工舰艇放到对应季节的下水格")
ok(slots.some(el => el.dataset.yardSlot === "Kiel:Winter:4" && /Tirpitz/.test(el.children[0].title) &&
	el.children[0].children[0].src === "images/NAVAL/de_bb4_Tirpitz.png"), "具名舰艇采用本局保存的图面和船坞格")
const italianGarrison = fleetView.units.filter(unit => unit.grid === "BOX:eth")
ok(italianGarrison.length > 0, "测试使用实际开局中的埃塞俄比亚驻军")
const infantry = fleetView.units.find(unit => unit.nation === "it" && unit.unit_class === "ground")
const italianAir = fleetView.units.find(unit => unit.nation === "it" && unit.unit_class === "air" && unit.type_code === "aaf")
const pendingAir = { ...italianAir, grid: null, id: "AIR-1", level: 2 }
const scheduledView = sandbox.view
const poolFixture = { ...fleetView, pool_schedule: [], units: [
	...italianGarrison,
	{ ...infantry, grid: null, id: "POOL-IT" },
	{ ...infantry, grid: null, id: "ISOLATED-IT", destroyed: true, starved: true },
	{ ...infantry, grid: null, id: "POOL-LI", nation: "li" },
	{ ...infantry, grid: "BOX:eth", id: "DEPLOYED-LI", nation: "li" },
	{ ...infantry, grid: null, id: "POOL-PL", nation: "pl" },
	{ ...infantry, grid: null, id: "POOL-ES", nation: "es" },
	pendingAir, { ...pendingAir, id: "AIR-2", level: 1 },
	{ ...pendingAir, id: "AIR-LOST", level: 1, destroyed: true },
], build: [
	{ ...minorBuild, nation: "it", side: "AX", cap: 2 },
	{ ...minorBuild, nation: "it", side: "AX", code: "nas", cap: 0 },
	{ kind: "naval", nation: "it", side: "AX", code: "sub", file: "it_sub.png", cn: "潜艇", producible: true, cap: 2 },
	{ kind: "naval", nation: "it", side: "AX", code: "asw", file: "it_asw.png", cn: "ASW", producible: true, cap: 0 },
	{ kind: "naval", nation: "uk", side: "AW", code: "asw", file: "uk_asw.png", cn: "ASW", producible: true, cap: 3 },
	{ kind: "naval", nation: "it", side: "AX", code: "dd", file: "it_dd.png", cn: "驱逐舰", shipyard: 1, unlimited: true },
], actions: { select_air_pool: ["AIR-1"], rebuild_unit: ["ISOLATED-IT"] } }
sandbox.view = poolFixture
selectCountry("it")
const zoneUnits = zone => descendants(countersIn(zone)).filter(el => el.u).map(el => el.u.id)
ok(zoneUnits("isolated").join() === "ISOLATED-IT", "意大利左上只出现断补损失")
ok(zoneUnits("minor").join() === "POOL-LI" && !countryCard("li"),
	"轴心小国池内单位放入左下，已驻地图盒及他方小国均不混入")
ok(descendants(countryPool("es", "force").children).some(el => el.u?.id === "POOL-ES"),
	"无对应阵营图板的中立小国库存保留在其国家栏")
ok(zoneUnits("setup").includes("POOL-IT") && !zoneUnits("setup").some(id => italianGarrison.some(unit => unit.id === id)),
	"普通兵力回到右侧，已部署的埃塞俄比亚驻军不进池")
const aafDetails = countersIn("setup").find(el => el.dataset.stock === "it:aaf")
ok(aafDetails.children[0].children[0].title === "陆航 5",
	"实际空军库存与剩余可建战力合并为一枚，普通空军损失不重复计数")
ok(countersIn("setup").filter(el => el.dataset.unit).map(el => el.dataset.unit).join() === "stock-it-sub",
	"有限潜艇库存显示，零库存 NAS、ASW 与无限驱逐舰省略")
aafDetails.open = true
const pending = descendants(aafDetails.children).find(el => el.u?.id === "AIR-1")
sandbox.on_pool_unit({}, pending)
const openStock = countersIn("setup").find(el => el.dataset.stock === "it:aaf")
ok(openStock.open, "展开空军后选择单枚算子不会收起明细")
sandbox.on_pool_unit({}, descendants(openStock.children).find(el => el.u?.id === "AIR-1"))
ok(sent.at(-1)?.join() === "select_air_pool,AIR-1", "合计后仍可部署原空军算子")
selectCountry("uk")
ok(zoneUnits("minor").join() === "POOL-PL", "切换到西盟后左下显示本阵营小国库存")
ok(countersIn("setup").some(el => el.dataset.unit === "stock-uk-asw" &&
	el.children[0].src === "images/NAVAL/uk_asw.png" && el.children[1].textContent === "3"),
	"有限 ASW 库存使用已有 NAVAL 算子")
sandbox.view = scheduledView
sandbox.render_pools()
selectCountry("de")
const ruleEngine = require("../rules")
let launchGame = ruleEngine.setup(42, "Europe", { solo: true, sequence: 3 })
launchGame.state = "move"
launchGame.segment = "construction"
launchGame.phasing = "AX"
launchGame.active = "Solo"
launchGame.turn = 1
launchGame.shipyards = structuredClone(activeSetup.shipyards)
launchGame = ruleEngine.action(launchGame, "Solo", "launch_naval", "S3")
launchGame = ruleEngine.action(launchGame, "Solo", "place_built", "473")
const launched = ruleEngine.view(launchGame, "Solo").units.find(unit => /Tirpitz/.test(unit.label))
ok(launchGame.shipyards.length === 0 && launched?.fixed_face === "de_bb4_Tirpitz.png" && launched.grid === "473",
	"具名舰艇下水后保留原图和名称")
ok(by_id.pool_release_cells.children.length === 1 && by_id.pool_release_cells.children[0].dataset.turn === "1" &&
	by_id.pool_release_cells.children[0].children[0].textContent === "1939 年冬", "未来增援按回合放入对应季节格")
const axisSheet = () => by_id.fleet_status_sheets.children.find(item => item.dataset.chart === "AX").children[1]
const germanId = sandbox.view.units.find(unit => unit.task_force && unit.nation === "de").id
const germanSlot = () => axisSheet().children.find(item => item.dataset.fleet === germanId)
const chartShip = germanSlot().children[0]
ok(axisSheet().children[0].src === "images/GLOBAL/EAXN60.jpg" && germanSlot().children.length === 4 &&
	chartShip.children[0].src === "images/NAVAL/de_tf1.png" &&
	germanSlot().children.some(item => item.textContent === "驱逐舰 4"), "轴心舰种构成叠放在现有阵营 TF 图格内")
chartShip.listeners.click()
ok(JSON.stringify(sent.at(-1)) === JSON.stringify(["setup_select", germanId]), "图板 TF 点击沿用已有初设动作")
sandbox.view = require("../rules").view(activeSetup, "Observer")
sandbox.render_pools()
ok(germanSlot().children[0].tagName === "SPAN", "旁观图板刷新后无初设操作按钮")
selectCountry("it")
ok(!liveBoard.hidden && sheet().children[0].src === "images/GLOBAL/ItalESC.jpg", "切换意大利直接显示其完整图板")

/* ---------- P2-N01：船坞图的续建/下水入口 ---------- */
const yardEngine = require("../rules")
let yardGame = yardEngine.setup(21, "AWAW Europe (Foundation)", { solo: true })
for (let step = 0; step < 4; step++) yardGame = yardEngine.action(yardGame, "Solo", "finish_setup")
require("./mobilization-fixture")(yardGame)
for (const verb of ["finish_air", "finish_naval", "end_movement", "end_combat"])
	yardGame = yardEngine.action(yardGame, "Solo", verb)
yardGame.turn = 1                                   /* 1939 冬：Bismarck / Tirpitz 在列 */
const yardSlots = () => sheet().children.filter(el => el.dataset.yardSlot)
const yardSlot = key => yardSlots().find(el => el.dataset.yardSlot === key)
sent.length = 0
sandbox.view = yardEngine.view(yardGame, "Solo")
sandbox.render_pools()
selectCountry("de")
ok(yardSlot("Kiel:Winter:3")?.children[0].dataset.unit === "S3", "在建舰按季节列与当前等级行落格（Bismarck 3 行）")
ok(yardSlot("Kiel:Winter:4")?.children[0].dataset.unit === "S4", "Tirpitz 仍在 4 行")
ok(/Winter 列 3 行/.test(yardSlot("Kiel:Winter:3").children[0].title || "") &&
	/建造点 2\/2/.test(yardSlot("Kiel:Winter:3").children[0].title || ""),
	"船坞算子提示带季节列、等级行与剩余建造点")
ok(yardSlot("Kiel:Winter:3").children[0].tagName === "BUTTON" &&
	/点击续建/.test(yardSlot("Kiel:Winter:3").children[0].title || ""), "本季列的在建舰可点续建")
ok(yardSlot("Kiel:Summer:2")?.children[0].tagName === "SPAN" &&
	/不在本季列/.test(yardSlot("Kiel:Summer:2").children[0].title || ""), "不在本季列的舰艇只读")
yardSlot("Kiel:Winter:3").children[0].listeners.click()
ok(JSON.stringify(sent.at(-1)) === JSON.stringify(["advance_shipyard", "S3"]), "点船坞算子发送续建")
const advancedYard = yardEngine.action(yardGame, "Solo", "advance_shipyard", "S3")
sandbox.view = yardEngine.view(advancedYard, "Solo")
sandbox.render_pools()
selectCountry("de")
ok(yardSlot("Kiel:Winter:2")?.children[0].dataset.unit === "S3" && !yardSlot("Kiel:Winter:3"),
	"续建后算子移到下一行（3 → 2 行）")
ok(/建造点 1\/2/.test(yardSlot("Kiel:Winter:2").children[0].title || ""), "续建后剩余建造点同步减少")
ok(/本回合已续建/.test(yardSlot("Kiel:Winter:2").children[0].title || ""), "同一艘舰本回合不能再次续建")
const launchYard = structuredClone(advancedYard)
launchYard.shipyards.push({ id: "SX", nation: "de", code: "ca", cf: 2, turn: 1, opening: 1,
	yard_port: "Kiel", yard_level: 2, launch_season: "Winter", row: "launch", season: "Winter" })
sandbox.view = yardEngine.view(launchYard, "Solo")
sandbox.render_pools()
selectCountry("de")
ok(yardSlot("Kiel:Winter:launch")?.children[0].tagName === "BUTTON" &&
	/点击下水/.test(yardSlot("Kiel:Winter:launch").children[0].title || ""), "Launch 行的舰艇可免费下水")
sent.length = 0
yardSlot("Kiel:Winter:launch").children[0].listeners.click()
ok(JSON.stringify(sent.at(-1)) === JSON.stringify(["launch_shipyard", "SX"]), "点 Launch 行算子发送下水")
/* 恢复后续用例依赖的旁观视图 */
sandbox.view = yardEngine.view(activeSetup, "Observer")
sandbox.render_pools()
selectCountry("it")

vm.runInContext(read("map.js"), sandbox, { filename: "map.js" })
vm.runInContext(`current_map = data.maps.europe
	data.cells = current_map.cells
	data.map_width = current_map.map_width
	data.map_height = current_map.map_height
	unit_host = document.getElementById("units")`, sandbox)
sandbox.view = fleetView
sandbox.render_units()
const deployedUnits = by_id.units.children.filter(el => el.u)
ok(deployedUnits.length === fleetView.units.filter(unit => unit.grid).length &&
	deployedUnits.every(el => el.style.left && el.style.top && el.style.backgroundImage?.startsWith('url("')),
	"空兵力池的实际初设对局照常绘制所有地图格与地图盒算子")
const italianDeployed = fleetView.units.filter(unit => unit.nation === "it" && unit.grid).length
ok(countersIn("setup").some(el => el.dataset.unit) &&
	liveBoard.children[0].children[1].textContent.includes("已部署 " + italianDeployed + " 枚"),
	"新局右侧直接列出 1939 秋待建地面算子，并提示部署算子所在位置")
let scGame = ruleEngine.setup(42, "AWAW Europe (Foundation)", { solo: true })
sandbox.view = ruleEngine.view(ruleEngine.action(scGame, "Solo", "finish_setup"), "Solo")
sandbox.render_pools()
const scFleetCells = chartCells()
ok(scFleetCells.length === 14 &&
	scFleetCells.some(cell => /本土舰队/.test(cell.title) && /Hood 3/.test(cell.title)) &&
	scFleetCells.some(cell => /罗塞斯分舰队/.test(cell.title) && /巡洋舰 6、驱逐舰 4/.test(cell.title)),
	"SC 卡 14 支 TF 全部落在构成图里，格内提示带具名舰与巡洋舰/驱逐舰战力")
/* 构成图 = 构成算子 + 编成操作台：点格子就地开面板，面板里有「选中地图上的 TF」。 */
const scGerman = sandbox.view.units.find(unit => unit.task_force && unit.nation === "de")
const axisSection = () => by_id.fleet_status_sheets.children.find(section => section.dataset.chart === "AX")
const axSheet = () => axisSection().children[1]
const cellFor = id => axSheet().children.find(cell => cell.dataset.fleet === id)
const scCell = () => cellFor(scGerman.id)
const scParts = scCell().children.filter(node => node.dataset?.component)
ok(scParts.length === 7 && scCell().children.length === 7 &&
	scParts.every(node => node.tagName === "BUTTON" && node.children[0].tagName === "IMG") &&
	scParts.slice(0, 5).every((node, index) =>
		node.children[0].src === "images/NAVAL/" + scGerman.tf_ships[index].file) &&
	scParts[5].children[0].src === "images/NAVAL/de_ca.png" &&
	scParts[6].children[0].src === "images/NAVAL/de_dd.png",
	"德国构成图 TF1 格只排构成算子：5 艘具名舰 + 巡洋舰/驱逐舰")
const cellComponent = (id, key) => descendants([cellFor(id)]).find(el => el.dataset?.component === key)
const chartBox = () => axisSection().children.find(el => el.className === "tf_chart_actions")
const chartPanel = () => chartBox() && descendants([chartBox()]).find(el => el.className === "tf_ship_actions")
const chartButtons = () => descendants([chartBox()]).filter(el => el.className === "tf_ship_action")
const chartSelects = () => descendants([chartBox()]).filter(el => el.tagName === "SELECT")
/* 窗口内点 TF 格任何位置都就地开编成面板，不会误选中地图。 */
scCell().listeners.click()
ok(!!chartPanel() && chartButtons().some(node => node.textContent === "拆分为新 TF"),
	"点构成图 TF 格就地打开编成面板（不跳地图）")
chartButtons().find(node => node.textContent === "选中地图上的 TF").listeners.click()
ok(JSON.stringify(sent.at(-1)) === JSON.stringify(["setup_select", scGerman.id]),
	"面板里的「选中地图上的 TF」发送初设选中")
chartButtons().find(node => node.textContent === "取消").listeners.click()
cellComponent(scGerman.id, "s-" + scGerman.tf_ships[0].file).listeners.click()
ok(!!chartPanel() && chartButtons().some(node => node.textContent === "拆分为新 TF"),
	"点构成图里的具名舰打开编成面板（拆分新 TF）")
chartButtons().find(node => node.textContent === "取消").listeners.click()
ok(!chartPanel(), "取消后收起编成面板")
for (let index = 0; index < 3; index++)
	scGame = ruleEngine.action(scGame, "Solo", "finish_setup")
require("./mobilization-fixture")(scGame)
scGame = ruleEngine.action(scGame, "Solo", "finish_air")
sandbox.view = ruleEngine.view(scGame, "Solo")
sandbox.render_pools()
const navalGerman = sandbox.view.units.find(unit => unit.task_force && unit.nation === "de")
cellFor(navalGerman.id).listeners.click()
ok(!!chartPanel(), "海军移动阶段点构成图 TF 格同样就地开编成面板")
chartButtons().find(node => node.textContent === "取消").listeners.click()
cellFor(navalGerman.id).listeners.click()
chartButtons().find(node => node.textContent === "选中地图上的 TF").listeners.click()
ok(JSON.stringify(sent.at(-1)) === JSON.stringify(["select_naval", navalGerman.id]),
	"面板里的「选中地图上的 TF」在海军换港阶段发送 select_naval")
const scCell4 = cellFor(scGerman.id)
ok(descendants([scCell4]).filter(el => el.dataset?.component).length === 7 &&
	descendants([scCell4]).some(el => el.children?.[0]?.src === "images/NAVAL/de_bc3_Geneisenau.png"),
	"构成图格子就是唯一一处构成算子图（不再有重复的构成表）")
/* 编成操作全部收进构成图：拆舰、转入、拆战力、跨港转入 */
ok(cellComponent(navalGerman.id, "s-de_bc3_Geneisenau.png")?.title.includes("点击调整编成"),
	"构成图里的具名舰可点击调整编成")
ok(!by_id.fleet_composition && !descendants([by_id.unit_pools]).some(el => el.className === "tf_ship_actions"),
	"TF 构成表已删除，编成面板只出现在构成图的操作条里")
cellComponent(navalGerman.id, "s-de_bc3_Geneisenau.png").listeners.click()
ok(chartButtons().some(node => node.textContent === "拆分为新 TF"), "点构成图具名舰展开「拆分为新 TF」")
chartButtons().find(node => node.textContent === "拆分为新 TF").listeners.click()
ok(JSON.stringify(sent.at(-1)) === JSON.stringify(["split_ship", navalGerman.id + ":de_bc3_Geneisenau.png"]),
	"拆分为新 TF 发送 split_ship")
scGame = ruleEngine.action(scGame, "Solo", "split_ship", navalGerman.id + ":de_bc3_Geneisenau.png")
sandbox.view = ruleEngine.view(scGame, "Solo")
sandbox.render_pools()
const splitFleet = sandbox.view.units.find(unit => unit.task_force && unit.nation === "de" && unit.id !== navalGerman.id)
ok(!!splitFleet && /新编 TF/.test(splitFleet.label), "拆出的新 TF 出现在构成表")
cellComponent(navalGerman.id, "s-de_bc3_Scharnhorst.png").listeners.click()
const transfers = chartButtons().filter(node => node.textContent.startsWith("转入 "))
ok(transfers.some(node => node.textContent.includes("新编 TF")),
	"同格 TF 之间列出可转入的构成（点构成图具名舰 → 转入）")
transfers.find(node => node.textContent.includes("新编 TF")).listeners.click()
ok(JSON.stringify(sent.at(-1)) === JSON.stringify(["transfer_ship",
	navalGerman.id + ":" + splitFleet.id + ":de_bc3_Scharnhorst.png"]),
	"转入按钮发送 transfer_ship（同格同国）")
/* CA 战力：点构成图里的巡洋舰算子开战力面板；巡洋舰只给偶数拆分 */
cellComponent(navalGerman.id, "ca").listeners.click()
ok(/巡洋舰 4 战力/.test(descendants([chartPanel()]).map(el => el.textContent || "").join("")),
	"点构成图的巡洋舰战力展开战力面板")
ok(chartSelects().length === 2 && chartSelects()[0].children.map(el => el.textContent).join(",") === "4,2",
	"战力面板只列偶数战力（4、2）与同格转入目标")
chartSelects()[0].value = "2"
chartButtons().find(node => node.textContent === "拆分为新 TF").listeners.click()
ok(JSON.stringify(sent.at(-1)) === JSON.stringify(["split_factor", navalGerman.id + ":ca:2"]),
	"拆分为新 TF 对战力发送 split_factor")
chartButtons().find(node => node.textContent.startsWith("转入 ")).listeners.click()
ok(JSON.stringify(sent.at(-1)) === JSON.stringify(["transfer_factor",
	navalGerman.id + ":" + splitFleet.id + ":ca:4"]),
	"转入按钮对战力发送 transfer_factor")
/* 跨港：拆出的 TF 开到基尔后，母 TF 的构成图面板列出「跨港转入」 */
scGame = ruleEngine.action(scGame, "Solo", "split_factor", navalGerman.id + ":ca:2")
sandbox.view = ruleEngine.view(scGame, "Solo")
sandbox.render_pools()
const kielFleet = sandbox.view.units.find(unit => unit.task_force && unit.nation === "de" && unit.id !== navalGerman.id)
scGame = ruleEngine.action(scGame, "Solo", "select_naval", kielFleet.id)
scGame = ruleEngine.action(scGame, "Solo", "naval_move", "473")
/* 22.12：换基地申报后可能进入拦截窗口，UI 用例按「放弃拦截」继续 */
if (scGame.state === "naval_interception") scGame = ruleEngine.action(scGame, "Solo", "intercept_pass")
sandbox.view = ruleEngine.view(scGame, "Solo")
sandbox.render_pools()
cellComponent(navalGerman.id, "ca").listeners.click()
const crossButtons = chartButtons().filter(node => node.textContent.startsWith("跨港转入 "))
ok(crossButtons.length === 1 && crossButtons[0].textContent.includes("新编 TF"),
	"跨港同国 TF 在构成图面板列出「跨港转入」")
crossButtons[0].listeners.click()
ok(JSON.stringify(sent.at(-1)) === JSON.stringify(["transfer_factor",
	navalGerman.id + ":" + kielFleet.id + ":ca:2"]),
	"跨港转入发送 transfer_factor（目的港）")
/* 超过构成图格数的 TF 排在图下方的「构成图外」区，仍然带编成操作 */
for (const amount of ["2", "2"])
	scGame = ruleEngine.action(scGame, "Solo", "split_factor", navalGerman.id + ":dd:" + amount)
sandbox.view = ruleEngine.view(scGame, "Solo")
sandbox.render_pools()
const overflow = () => axisSection().children.find(el => el.className === "tf_chart_overflow")
const overflowCells = () => overflow().children.filter(el => el.dataset?.fleet)
ok(overflowCells().length === 1 &&
	descendants([overflowCells()[0]]).filter(el => el.dataset?.component).length > 0,
	"超过构成图格数的 TF 排在图下方，仍带构成算子")
descendants([overflowCells()[0]]).find(el => el.dataset?.component).listeners.click()
ok(!!chartPanel() && chartButtons().some(node => node.textContent === "拆分为新 TF" ||
	node.textContent === "取消"), "构成图外的 TF 也能打开编成面板")
sandbox.view = fleetView
sandbox.render_pools()
sandbox.view = { ...fleetView, pool_schedule: [], build: [] }
sandbox.render_pools()
selectCountry("it")
ok(countersIn("setup")[0]?.textContent.includes("1939 秋待建清单未录入"),
	"缺少待建清单时明示未录入，并提示部署算子所在位置")
sandbox.view = fleetView
sandbox.render_pools()
selectCountry("it")
sandbox.toggle_unit_display()
ok(by_id.unit_button.textContent === "显示算子" && deployedUnits.every(el =>
	el.style.backgroundImage === "none" && el.style.opacity === "0" && el.style.backgroundColor !== "#888"),
	"隐藏算子后地图上所有算子（含堆叠）都隐去，不留灰底")
sandbox.view = { ...fleetView, units: [...fleetView.units, { ...infantry, grid: null, id: "POOL-FACE" }] }
sandbox.render_units()
ok(descendants(countersIn("setup")).find(el => el.u?.id === "POOL-FACE")?.style.backgroundImage?.startsWith('url("'),
	"地图隐藏图面时，兵力池中的算子图面仍可见")
sandbox.toggle_unit_display()
ok(by_id.unit_button.textContent === "隐藏算子" &&
	deployedUnits.every(el => el.style.backgroundImage?.startsWith('url("') && el.style.opacity === ""),
	"单击显示算子还原地图算子图面")
/* 回合轨：算子与地图算子同大（71px），点一下在原地展开整叠 */
const sched = (fleetView.pool_schedule || []).filter(unit =>
	!unit.grid && Number.isInteger(unit.release_turn) && unit.release_turn > fleetView.turn)
ok(sched.length > 0, "未来增援清单里有落在回合轨上的算子")
sandbox.view = { ...fleetView, pool_schedule: [...sched, { ...sched[0], id: sched[0].id + "-DUP" }] }
sandbox.render_scheduled_counters()
const turnGroups = by_id.scheduled_counters.children
const bigGroup = turnGroups.find(group => group.children.length > 1)
ok(turnGroups.length > 0 && turnGroups.every(group =>
	group.children.every(img => img.style.width === "71px" && img.style.height === "71px")),
	"地图回合轨上的算子与地图格子上的算子同大（71px）")
ok(!!bigGroup, "回合轨同一格可堆叠多枚算子")
bigGroup.listeners.click()
ok(bigGroup.children[1].style.left !== bigGroup.children[0].style.left &&
	bigGroup.style.width === String(bigGroup.children.length * 79) + "px", "点回合轨算子原地展开整叠")
bigGroup.listeners.click()
ok(bigGroup.children[1].style.left === "3px", "再点一次收回回合轨堆叠")
sandbox.view = fleetView
sandbox.render_scheduled_counters()

let inventory = ruleEngine.setup(42, "AWAW Europe (Foundation)", { solo: true, opening_inventory: true })
const showInventory = () => {
	sandbox.view = ruleEngine.view(inventory, "Solo")
	sandbox.render_pools()
	selectCountry("de")
}
showInventory()
const fallReserve = sandbox.view.pool_schedule.find(unit => unit.release_turn === 0)
ok(countersIn("setup").some(el => el.dataset.unit === fallReserve.id && el.tagName === "SPAN") &&
	countersIn("setup").some(el => el.dataset.unit === "stock-de-aaf" && el.children[1].textContent === "2"),
	"新局直接把秋季待建陆空算子放在右侧")
ok(by_id.pool_release_cells.children[0].dataset.turn === "1" &&
	by_id.pool_release_cells.children[0].children.length === 3, "冬季陆空库存都显示在回合轨")
ok(sheet().children.some(el => el.dataset.yardSlot === "Kiel:Winter:2" &&
	el.children[0].children[0].src === "images/NAVAL/de_dd.png"), "初设船坞使用已有驱逐舰算子")
for (let i = 0; i < 4; i++) inventory = ruleEngine.action(inventory, "Solo", "finish_setup")
require("./mobilization-fixture")(inventory)
for (const verb of ["finish_air", "finish_naval", "end_movement", "end_combat"])
	inventory = ruleEngine.action(inventory, "Solo", verb)
showInventory()
const buyGround = countersIn("setup").find(el => el.dataset.unit === fallReserve.id)
buyGround.listeners.click()
ok(buyGround.tagName === "BUTTON" && sent.at(-1)?.join() === "build_opening_ground," + fallReserve.id,
	"建造阶段可直接点击右侧待建地面算子购买")
inventory = ruleEngine.action(inventory, "Solo", ...sent.at(-1))
showInventory()
ok(zoneUnits("setup").includes(fallReserve.id) && !countersIn("setup").some(el => el.dataset.unit === fallReserve.id),
	"购买后换成同一枚可部署算子")

sandbox.view = previousView
sandbox.send_action = previousSendAction
sandbox.view.economy_note = "测试预算"
sandbox.document.getElementById("role_Solo").querySelector = () => ({ textContent: "" })
sandbox.update_role_panel()
ok(by_id.national_economy.textContent.includes("德国 6 BRP") &&
  by_id.national_economy.textContent.includes("意大利 100 BRP"), "国家经济面板显示独立余额")
sandbox.view.initiative = { first: "AL", axis: 60, allies: 60, reason: "tie" }
sandbox.update_role_panel()
ok(by_id.initiative_status.textContent.includes("同分沿用上季") &&
  by_id.initiative_status.textContent.includes("AW → AS → AX"), "先手面板显示判定原因与实际操作顺序")
sandbox.view.allied_phases = true
sandbox.view.turn_side = "AW"
sandbox.update_role_panel()
ok(by_id.initiative_status.textContent.includes("各阶段 AW → AS"), "先手面板显示联盟共享阶段顺序")
ok(sandbox.turn_status_text(sandbox.view).includes("共享阶段 1/2"), "西盟阶段显示盟军进度")
sandbox.view.turn_side = "AX"
sandbox.view.segment = "naval_redeployment"
sandbox.view.actions = { select_redeploy: ["N1"] }
ok(sandbox.is_selectable({ id: "N1", grid: "473", nation: "de", unit_class: "naval" }),
	"Solo 海军重部署段可点选港内舰艇")
ok(sandbox.turn_status_text(sandbox.view).includes("海军重部署"), "阶段栏显示海军重部署")
sandbox.view.a3r_sr_sequence = true
ok(sandbox.turn_status_text(sandbox.view).includes("战略重部署：海军"), "A3R 阶段栏标识海军 SR 子阶段")
sandbox.view.segment = "strategic_redeployment"
ok(sandbox.turn_status_text(sandbox.view).includes("战略重部署：陆军"), "A3R 阶段栏标识陆军 SR 子阶段")

/* P2-U01/U02：翻面舰艇的算子上挂角标（21.31/21.34），悬停说明来自服务端的 inverted_note */
const flipEl = mk_el("div")
const flipUnit = { id: "N-flip", nation: "de", level: 4, level_min: 1, level_max: 4, speed: 0,
	unit_class: "naval", type_code: "bb", grid: "473", inverted: true,
	inverted_note: "新造/修复完成即翻面（21.34、27.81）；重部署之后、本回合结束前可解（21.72B）" }
sandbox.apply_face(flipEl, flipUnit, false)
ok(/is_inverted/.test(flipEl.className), "翻面舰算子带 is_inverted 类")
const flipMark = (flipEl.children || []).find(c => c.className === "inverted_mark")
ok(!!flipMark && flipMark.textContent === "翻", "翻面角标已挂上")
ok(/21\.31|21\.34/.test(flipMark.title || ""), "角标 title 写明规则依据")
ok(/可解|21\.72B/.test(flipMark.title || ""), "角标 title 说明何时可解翻面")
/* 同一算子重画时，title 跟着新的原因更新 */
sandbox.apply_face(flipEl, Object.assign({}, flipUnit,
	{ inverted_note: "巡逻后返航翻面（21.32）；重部署之后、本回合结束前可解（21.72B）" }), false)
ok(/巡逻/.test((flipEl.children || []).find(c => c.className === "inverted_mark").title), "重画后 title 跟随新原因")
sandbox.apply_face(flipEl, Object.assign({}, flipUnit, { inverted: false }), false)
ok(!/is_inverted/.test(flipEl.className), "解翻面后去掉 is_inverted 类")
ok(!(flipEl.children || []).some(c => c.className === "inverted_mark"), "解翻面后角标已移除")

/* P2-N05 步骤 1：拦截窗口的前端路径——地图点亮可拦截格、点舰选拦截方。
 * （掷骰/放弃/结算按钮由 action_button 按 view.actions 自动下发，同 plan_patrol。） */
{
	const interceptSent = []
	const prevSend = sandbox.send_action
	sandbox.send_action = (...args) => interceptSent.push(args)

	const ruleEngine2 = require("../rules")
	let ig = ruleEngine2.setup(21, "AWAW Europe (Foundation)", { solo: true })
	ig = ruleEngine2.action(ig, "Solo", "finish_setup")
	ig.state = "move"
	ig.segment = "naval"
	ig.phasing = "AX"
	ig.strategic = 1
	ig.active = "Solo"
	ig.units.fill(16)
	sandbox.view = ruleEngine2.view(ig, "Solo")
	const gerTf = sandbox.view.units.find(u => u.task_force && u.nation === "de" && u.grid)
	const ukTf = sandbox.view.units.find(u => u.task_force && u.nation === "uk" && u.grid)
	ok(!!gerTf && !!ukTf, "德国/英国 TF 都在地图上")
	ig = ruleEngine2.action(ig, "Solo", "select_naval", gerTf.id)
	const targets = ruleEngine2.view(ig, "Solo").actions.naval_move || []
	ig = ruleEngine2.action(ig, "Solo", "naval_move", targets[0])
	ok(ig.state === "naval_interception", "换基地申报后进入拦截窗口")
	sandbox.view = ruleEngine2.view(ig, "Solo")
	by_id.movetargets_click.children.length = 0
	sandbox.update_move_targets()
	const tiles = (by_id.movetargets_click.children || [])
	ok(tiles.length === (sandbox.view.actions.intercept_hex || []).length && tiles.length > 0,
		"可拦截格在地图上点亮（22.12）")
	tiles[0].listeners.mousedown({ button: 0, stopPropagation() {}, preventDefault() {} })
	ok(interceptSent.length === 1 && interceptSent[0][0] === "intercept_hex" &&
		(sandbox.view.actions.intercept_hex || []).includes(interceptSent[0][1]),
		"点拦截格发送 intercept_hex")
	/* 选格后：点英国 TF 舰算子 = 选为拦截方 */
	ig = ruleEngine2.action(ig, "Solo", "intercept_hex", interceptSent[0][1])
	sandbox.view = ruleEngine2.view(ig, "Solo")
	sandbox.render_units()
	const pieces = descendants([by_id.units]).filter(el => el.listeners && el.listeners.mousedown)
	const ukPiece = pieces.find(el => el.u && el.u.id === ukTf.id)
	ok(!!ukPiece, "英国 TF 渲染为可点算子")
	ukPiece.listeners.mousedown({ type: "mousedown", button: 0, currentTarget: ukPiece,
		stopPropagation() {}, preventDefault() {} })
	ok(interceptSent.at(-1)?.[0] === "intercept_ship" && interceptSent.at(-1)?.[1] === ukTf.id,
		"点舰算子发送 intercept_ship")
	sandbox.send_action = prevSend
}

/* P2-N06：海战面板——战斗群编号/快慢/状态/搜索骰渲染在 #naval_combat_status。
 * （掷搜索骰/交战/撤出/结束按钮由 action_button 按 view.actions 下发。） */
{
	const ruleEngine3 = require("../rules")
	const T3 = ruleEngine3._t
	let ig = ruleEngine3.setup(21, "AWAW Europe (Foundation)", { solo: true })
	ig.state = "move"; ig.segment = "naval"; ig.phasing = "AX"; ig.strategic = 1; ig.active = "Solo"
	ig.units.fill(16)
	const ger = ig.naval.find(n => n.nation === "de" && n.code === "tf" && n.hex > 0)
	const uk = ig.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
	ig.naval_combat = {
		hex: ger.hex, round: 1, stage: "search", pending: true,
		sides: { AX: [ger.id], AW: [uk.id] }, found: { AX: [], AW: [] },
		groups: { AX: T3.naval_combat_groups([ger]), AW: T3.naval_combat_groups([uk]) },
		search: null, pairs: [], last: [],
	}
	ig.state = "naval_combat"
	sandbox.view = ruleEngine3.view(ig, "Solo")
	sandbox.update_naval_combat_panel()
	const panel = by_id.naval_combat_status
	ok(panel.hidden === false, "海战面板显示")
	ok(/海战第 1 轮（搜索）/.test(panel.textContent), "面板显示轮次与阶段")
	ok(/群1\(\d+战力/.test(panel.textContent), "面板显示战斗群编号与战力")
	ok(/active/.test(panel.textContent), "面板显示 active/distant 状态")
	ok(!!sandbox.view.actions.combat_search, "搜索阶段下发 combat_search")
	ig = ruleEngine3.action(ig, "Solo", "combat_search", ruleEngine3.view(ig, "Solo").actions.combat_search[0])
	sandbox.view = ruleEngine3.view(ig, "Solo")
	sandbox.update_naval_combat_panel()
	ok(/搜索 \d+ 骰/.test(panel.textContent), "掷骰后面板显示搜索骰与结果")
	ok(/空袭/.test(panel.textContent), "搜索后阶段转为空袭（23.44）")
	/* 结束交战后面板隐藏 */
	ig = ruleEngine3.action(ig, "Solo", "combat_round", ruleEngine3.view(ig, "Solo").actions.combat_round[0])
	ig = ruleEngine3.action(ig, "Solo", "combat_finish", ruleEngine3.view(ig, "Solo").actions.combat_finish[0])
	sandbox.view = ruleEngine3.view(ig, "Solo")
	sandbox.update_naval_combat_panel()
	ok(panel.hidden === true, "交战结束后海战面板隐藏")
}

/* P2-N07：修理面板——受损舰行、开始修理按钮按 view.actions 启用、点击发 naval_repair。 */
{
	const ruleEngine4 = require("../rules")
	const T4 = ruleEngine4._t
	const sentR = []
	const prevSendR = sandbox.send_action
	sandbox.send_action = (...args) => sentR.push(args)
	let rg = ruleEngine4.setup(21, "AWAW Europe (Foundation)", { solo: true })
	rg.state = "move"; rg.phasing = "AX"; rg.active = "Solo"
	rg.segment = "construction"; rg.units.fill(16)
	const rtf = rg.naval.find(n => n.nation === "de" && n.code === "tf" && n.hex > 0)
	const rship = rtf.opening_tf.ships.find(s => s.code === "bc") || rtf.opening_tf.ships[0]
	rtf.hex = 473
	rship.hits = (rship.cf || 2) - 1
	rship.damaged = true
	sandbox.view = ruleEngine4.view(rg, "Solo")
	sandbox.update_naval_repair_panel()
	const panel = by_id.naval_repair_status
	ok(panel.hidden === false, "修理面板显示")
	const text = panel.children.map(c => c.textContent).join(" | ")
	ok(+(T4.naval_repair_candidates("AX").length) === 1, "受损舰是修理候选")
	const btn = panel.children.flatMap(c => c.children || []).find(c => c.tagName === "BUTTON" &&
		c.textContent === "开始修理")
	ok(!!btn, "有「开始修理」按钮")
	ok(btn && btn.disabled === false, "建造阶段按钮可用")
	btn.listeners.click()
	ok(sentR.length === 1 && sentR[0][0] === "naval_repair" &&
		sentR[0][1] === rtf.id + "/" + rtf.opening_tf.ships.indexOf(rship),
		"点按钮发送 naval_repair（舰队/编成下标）")
	sandbox.send_action = prevSendR
}

/* P2-N08：空袭按钮——按 view.actions.air_strike 逐条渲染，点击发 air_strike。 */
{
	const ruleEngine5 = require("../rules")
	const T5 = ruleEngine5._t
	const sentA = []
	const prevSendA = sandbox.send_action
	sandbox.send_action = (...args) => sentA.push(args)
	let ag = ruleEngine5.setup(21, "AWAW Europe (Foundation)", { solo: true })
	ag.state = "move"; ag.segment = "naval"; ag.phasing = "AX"; ag.active = "Solo"; ag.strategic = 1
	ag.units.fill(16)
	const atf = ag.naval.find(n => n.nation === "de" && n.code === "tf" && n.hex > 0)
	const utf = ag.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
	atf.hex = 473; utf.hex = 473
	ag.air.push({ id: "A900", code: "nas", nation: "de", hex: 473, cf: 4, dead: false, inverted: 0 })
	ag.naval_combat = {
		hex: 473, round: 1, stage: "air", sides: { AX: [atf.id], AW: [utf.id] },
		groups: { AX: T5.naval_combat_groups([atf]), AW: T5.naval_combat_groups([utf]) },
		found: { AX: [], AW: [1] }, results: { AX: { 1: 2 }, AW: {} }, search: null,
		air_used: { AX: 0, AW: 0 }, air_strikes: { AX: {}, AW: {} },
		pairs: [], last: [], air_side: "AX", air_passed: [],
	}
	ag.state = "naval_combat"
	sandbox.view = ruleEngine5.view(ag, "Solo")
	sandbox.update_naval_air_buttons()
	sandbox.update_naval_combat_panel()
	ok(/防空等级/.test(by_id.naval_combat_status.textContent), "空袭阶段海战面板显示防空等级（23.42）")
	ok(/空袭方 AX/.test(by_id.naval_combat_status.textContent), "面板标明出手方（22.461B）")
	ok(/CAP 轴心 \d+/.test(by_id.naval_combat_status.textContent), "面板显示 CAP 中队数（23.415）")
	ok(/空战损失 轴心 \d+/.test(by_id.naval_combat_status.textContent), "面板显示空战损失账本（19.6）")
	sandbox.view.actions.cap_withhold = [0, 1, 2]
	sandbox.view.actions.port_split = ["counterair", "mixed:2", "naval"]
	sandbox.view.actions.cap_engage = ["carrier", "land", "mixed"]
	sandbox.view.actions.air_cover = [1, 2]
	sandbox.view.actions.air_search = [1, 2, 3]
	sandbox.view.actions.air_cover_unit = ["C1", "C2"]
	sandbox.view.actions.escape_air = ["A1:473"]
	sandbox.view.actions.escape_naval = ["TF1:475"]
	sandbox.view.actions.chase_naval = ["TF1:2"]
	sandbox.view.actions.air_search_unit = ["NASArk"]
	sandbox.view.actions.air_cover_unit = ["NASArk", "C1"]
	sandbox.view.actions.air_split_aaf = ["F1"]
	sandbox.view.air_reconcile = { ok: true, label: "turn-end", balanced: true, rows: [], entries: 0 }
	sandbox.view.air_audit = { turn: 3, balanced: false, rows: [{ nation: "de", land: { diff: 1 }, carrier: { diff: -1 } }] }
	sandbox.view.actions.air_merge_aas = ["F1"]
	sandbox.view.actions.port_counterair_limit = [1, 2]
sandbox.view.actions.land_port_strike = ["473:1", "473:2"]
sandbox.view.actions.counterair_deny = [474]
	sandbox.view.actions.port_counterair = true
	sandbox.view.naval_combat = Object.assign({}, sandbox.view.naval_combat, { air: { carrierAudit: { AX: { rows: [], consistent: true }, AW: { consistent: true, rows: [{ unit: "N10", ship: "Ark", nation: "uk", cf: 3, lost: 1, available: 2, ledger: 1, units: [{ id: "NASArk", cf: 2 }] }] } } } })
	sandbox.view.naval_combat.carrierAudit = { AX: { rows: [], consistent: true, totalAvailable: 0 }, AW: { rows: [{ unit: "U1", ship: "HMS Ark", nation: "uk", cf: 3, lost: 1, available: 2, ledger: 1, units: [{ id: "NASArk", cf: 2 }] }], consistent: true, totalAvailable: 2 } }
	sandbox.update_naval_air_buttons()
	sandbox.update_air_mission_buttons()
	ok(by_id.air_mission_buttons.children.some(b => /港内空袭/.test(b.textContent || "")), "23.51 港内空袭按钮")
	sandbox.view.land_port_attack = {
		mode: "mixed", n: 1, wave: 2, overflow: 1, counterairDone: true, navalDone: true,
		waves: [
			{ wave: 1, role: "counterair", counterairUnits: ["A1"], overflow: 1 },
			{ wave: 2, role: "naval", navalUnits: ["N1", "N2"], squadrons: 1, hits: 2, losses: [{ unit: "N2", n: 1, reason: "land-port-ad" }] },
		],
	}
	sandbox.update_air_mission_buttons()
	const waveBox = by_id.air_mission_buttons.children.find(b => b.className === "land_port_waves")
	ok(!!waveBox, "港内逐波记录容器（23.51–23.54）")
	ok(waveBox && /第 1 波 反空袭：参战 A1；溢出 1/.test((waveBox.children[1] || {}).textContent || ""), "第 1 波反空袭行")
	ok(waveBox && /第 2 波 对舰：参战 N1\/N2；出击 1 中队；命中 2；损失 N2×1/.test((waveBox.children[2] || {}).textContent || ""), "第 2 波对舰行（含逐单位损失）")
	ok(by_id.air_mission_buttons.children.some(b => /反空袭空机场/.test(b.textContent || "")), "18.521D 空机场按钮")
	ok(by_id.naval_air_buttons.children.some(b => /参战：舰载机/.test(b.textContent)), "参战机种按钮（23.415B）")
	ok(by_id.naval_air_buttons.children.some(b => /空中掩护 1/.test(b.textContent)), "空中掩护按钮（23.415C）")
	ok(by_id.naval_air_buttons.children.some(b => /搜索 2/.test(b.textContent)), "空中搜索按钮（22.4422）")
	ok(by_id.naval_air_buttons.children.some(b => /掩护 C1/.test(b.textContent)), "逐枚掩护按钮（23.415C）")
	ok(by_id.naval_air_buttons.children.some(b => /脱离 1/.test(b.textContent)), "19.12B 脱离轮数按钮")
	ok(by_id.naval_air_buttons.children.some(b => /撤离 A1 →/.test(b.textContent)), "撤离按钮（23.461）")
	ok(by_id.naval_air_buttons.children.some(b => /舰队撤离 TF1 →/.test(b.textContent)), "舰队撤离按钮（23.462）")
	ok(by_id.naval_air_buttons.children.some(b => /追击 TF1 ×2/.test(b.textContent)), "追击按钮（23.462B）")
	const chipBox = by_id.naval_air_buttons.children.find(e => e.className === "nas_chips")
	ok(!!chipBox, "逐枚 NAS chip 容器")
	const chipSpans = chipBox ? chipBox.children.filter(e => e.className === "nas_chip") : []
	ok(chipSpans.some(e => (e.textContent || "").includes("NASArk×2")), "逐枚 NAS chip 渲染")
	const chipButtons = chipSpans.length ? (chipSpans[0].children || []).map(e => e.textContent || "") : []
	ok(chipButtons.includes("搜索") && chipButtons.includes("掩护"), "逐枚 NAS 命令按钮（搜索/掩护）")
	ok(by_id.naval_air_buttons.children.some(b => /拆 F1/.test(b.textContent)), "23.131A 拆分 AAF 按钮")
	ok(by_id.naval_air_buttons.children.some(b => /载机审计：AW HMS Ark 2\/3/.test(b.textContent)), "23.154 载机审计行")
	ok(by_id.naval_air_buttons.children.some(b => /兵力勾稽（turn-end）：平衡/.test(b.textContent)), "全量勾稽行")
	sandbox.update_air_audit_line()
	ok(/空军勾稽不平衡（第 3 回合末）/.test(by_id.air_audit_line.textContent), "空军勾稽行（不平衡提示）")
	ok(/de 陆基差 1／舰载差 -1/.test(by_id.air_audit_line.textContent), "空军勾稽行（逐国差额）")
	ok(by_id.naval_air_buttons.children.some(b => /合 F1/.test(b.textContent)), "23.152D 合并 AAS 按钮")
	sandbox.update_naval_air_buttons()
	ok(by_id.naval_air_buttons.children.some(b => /港内：全反空袭/.test(b.textContent)), "港内分配按钮（23.411）")
	ok(by_id.naval_air_buttons.children.some(b => /结算反空袭部分/.test(b.textContent)), "港内反空袭结算按钮（23.412）")
	sandbox.update_naval_air_buttons()
	ok(by_id.naval_air_buttons.children.some(b => /CAP 参战 2/.test(b.textContent)), "CAP 保留按钮（23.415A）")
	ok(/本格陆基航空 \d+ 单位/.test(by_id.naval_combat_status.textContent), "面板枚举本格陆基航空（23.61C）")
	sandbox.view.actions.counterair = ["473:2"]
		sandbox.view.counterair = { hex: 473, round: 2, stage: "defender", attLeft: 2, defLeft: 1,
		decider: "AW", deciderLabel: "盟军",
		rounds: ["18.52 反空袭第 1 轮：2 中队掷 7（防守 1 中队掷 8）→ 攻击方 击落 1/驱散 0；防守方 击落 0/驱散 1"] }
sandbox.update_counterair_buttons()
	const ca = by_id.counterair_buttons
	ok(ca.children.some(b => /反空袭格 473/.test(b.textContent || "")), "反空袭按钮渲染（23.61C）")
	ok(ca.children.some(b => b.className === "counterair_rounds" && (b.children || []).some(c => /第 1 轮/.test(c.textContent || ""))), "反空袭逐轮明细（18.52）")
	sandbox.view.actions.counterair_reinforce = ["D2"]
	sandbox.update_counterair_buttons()
	ok(ca.children.some(b => /增援 D2/.test(b.textContent)), "反空袭增援按钮（18.522B）")
	sandbox.view.counterair = { hex: 473, round: 2, attLeft: 3, defLeft: 4, decider: "AW", deciderLabel: "盟军", stage: "defender", took: "defender" }
	sandbox.view.actions.counterair_continue = [true]
	sandbox.view.actions.counterair_withdraw = [474]
	sandbox.update_counterair_buttons()
	ok(ca.children.some(b => /反空袭待决/.test(b.textContent || "")), "待决状态行显示决策方（18.522）")
	const box = by_id.naval_air_buttons
	ok(box.hidden === false, "空袭按钮容器显示")
	const strikes = (box.children || []).filter(c => c.className === "naval_air_strike")
	ok(strikes.length >= 2, "按 action 下发空袭按钮（具名舰/轻舰群）")
	ok(/空袭群1/.test(strikes[0].textContent), "按钮标明目标群")
	strikes[0].listeners.click()
	ok(sentA.length === 1 && sentA[0][0] === "air_strike" && /^1:(named|light):\d+$/.test(sentA[0][1]),
		"点空袭按钮发送 air_strike（目标群:类型:机数）")
	const passBtn = (box.children || []).find(c => c.className === "naval_air_pass")
	ok(!!passBtn, "有空袭放弃按钮（23.44）")
	sandbox.send_action = prevSendA
}

/* P2-N11：惊喜空袭按钮（23.7413）——满足资格时与普通空袭并列下发。 */
{
	const ruleEngine6 = require("../rules")
	const T6 = ruleEngine6._t
	const sentS = []
	const prevSendS = sandbox.send_action
	sandbox.send_action = (...args) => sentS.push(args)
	let sg = ruleEngine6.setup(21, "AWAW Europe (Foundation)", { solo: true })
	sg.state = "move"; sg.segment = "naval"; sg.phasing = "AX"; sg.active = "Solo"; sg.strategic = 1
	sg.units.fill(16)
	const stf = sg.naval.find(n => n.nation === "de" && n.code === "tf" && n.hex > 0)
	const utf2 = sg.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
	stf.hex = 473; utf2.hex = 473
	stf.opening_tf.ships = [{ code: "cv", cf: 3, file: "de_cv.png", name: "Graf Zeppelin", factor: "fastCarrier" }]
	stf.opening_tf.factors = {}
	utf2.opening_tf.ships = [{ code: "ca", cf: 2 }]
	sg.naval_combat = {
		hex: 473, round: 1, stage: "air", sides: { AX: [stf.id], AW: [utf2.id] },
		groups: { AX: T6.naval_combat_groups([stf]), AW: T6.naval_combat_groups([utf2]) },
		found: { AX: [], AW: [1] }, results: { AX: { 1: 2 }, AW: {} }, search: null,
		air_used: { AX: 0, AW: 0 }, air_strikes: { AX: {}, AW: {} },
		pairs: [], last: [], air_side: "AX", air_passed: [], surprise_done: false,
	}
	sg.state = "naval_combat"
	sandbox.view = ruleEngine6.view(sg, "Solo")
	sandbox.update_naval_air_buttons()
	const box2 = by_id.naval_air_buttons
	const surpriseBtn = (box2.children || []).find(c => c.className.includes("naval_air_surprise"))
	ok(!!surpriseBtn, "有惊喜空袭按钮（23.7413）")
	ok(/惊喜空袭群1/.test(surpriseBtn.textContent), "按钮标明惊喜空袭")
	surpriseBtn.listeners.click()
	ok(sentS.length === 1 && /:surprise$/.test(String(sentS[0][1])),
		"点惊喜按钮发送带 surprise 尾缀的 air_strike")
	sandbox.send_action = prevSendS
}

/* P2-N26：用真实规则视图点击分配、逐基地反空袭和搜索按钮。 */
{
	const R = require("../rules")
	const g = R.setup(19, "AWAW Europe (Foundation)", { solo: true })
	Object.assign(g, { state: "naval_combat", active: "Solo", phasing: "AX", seed: 19 })
	const ax = g.naval.find(t => t.nation === "de" && t.code === "tf")
	const aw = g.naval.find(t => t.nation === "uk" && t.code === "tf")
	ax.opening_tf.ships = [{ name: "Graf", code: "cv", cf: 3 }]
	aw.opening_tf.ships = [{ name: "Ark", code: "cv", cf: 3 }]
	g.air = [{ id: "U0", code: "nas", nation: "uk", hex: 519, cf: 1 }]
	R._t.naval_combat_begin(471, { AX: [ax.id], AW: [aw.id] })
	const oldSend = sandbox.send_action
	sandbox.send_action = (verb, arg) => R.action(g, "Solo", verb, arg)
	const render = () => {
		sandbox.view = R.view(g, "Solo")
		sandbox.update_naval_air_buttons()
		return by_id.naval_air_buttons.children
	}
	const click = (verb, suffix = "") => {
		const b = render().find(b => b.className === "naval_carrier_" + verb && b.dataset.arg.endsWith(suffix))
		ok(!!b, "舰载按钮 " + verb + " " + suffix)
		b.listeners.click()
	}
	click("assign", ":cap:1")
	click("assign", ":counterair:1")
	click("confirm")
	ok(render().some(b => /确认 AW 分配/.test(b.textContent)), "Solo 可继续分配 AW")
	click("confirm")
	click("counterair_target", ":519:1")
	ok(render().some(b => /NASGraf ×1 · 击落 0 驱散 0 余 1/.test(b.textContent)), "反空袭实际返航数")
	click("order", ":0:search:1")
	ok(g.naval_combat.search_air.AX === 1, "搜索按钮按实际可用量提交")
	sandbox.send_action = oldSend
}

console.log(fails === 0 ? "\nALL PASS (naval-dom)" : "\n" + fails + " FAILURES")
process.exit(fails ? 1 : 0)
