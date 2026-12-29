"use strict"
/* P2-N20 收尾：无头 UI 走查——真实 play.js + 极简 DOM stub，
 * 用引擎视图驱动港内面板的三种分配、反空袭逐波/逐轮展示与双席位可见性。
 * 这是浏览器人工走查的等价脚本流程（没有真实浏览器可用时）。 */

const vm = require("vm")
const fs = require("fs")
const path = require("path")
const assert = require("node:assert/strict")
const R = require("../rules")
const T = R._t

const dir = path.join(__dirname, "..")
const read = f => fs.readFileSync(path.join(dir, f), "utf8")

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
vm.runInContext(read("data.js"), sandbox, { filename: "data.js" })
vm.runInContext(read("units.js"), sandbox, { filename: "units.js" })
sandbox.data = win.data
sandbox.view = { units: [], build: [], actions: {}, pool_sel: null, turn_side: "AX", phase: "movement", overflow: [], flash: null }
sandbox.player = "AX"
sandbox.game_log = []
vm.runInContext(read("play.js"), sandbox, { filename: "play.js" })

const sent = []
sandbox.send_action = (...args) => sent.push(args)

function push_view(seat) {
	const v = R.view(g_state, seat)
	for (const key of Object.keys(sandbox.view)) delete sandbox.view[key]
	Object.assign(sandbox.view, v)
	return v
}
function buttons(id) { return by_id[id] ? by_id[id].children : [] }
function texts(id) { return buttons(id).map(b => b.textContent || "") }
function find_btn(id, re) { return buttons(id).find(b => re.test(b.textContent || "")) }
function text_of_box(box) {
	if (!box) return ""
	return ((box.children || []).map(c => c.textContent || "").join(" | "))
}

/* ---------- 场景：AX 的港内攻击（Solo） ---------- */
let g_state = null
let port = null
{
	const g = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
	g.state = "combat"; g.phasing = "AX"; g.active = "Solo"; g.segment = "air"; g.units.fill(16)
	const uk = g.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
	uk.opening_tf.ships = [
		{ code: "cv", cf: 3, file: "uk_cv.png", name: "Ark Royal", factor: "fastCarrier" },
		{ code: "dd", cf: 2, file: "u.png", name: "HMS Dd", factor: "destroyer" },
	]
	uk.opening_tf.factors = {}
	g.air = [
		{ id: "UIA", code: "aaf", nation: "de", hex: 473, cf: 3, dead: false, inverted: 0 },
		{ id: "UIB", code: "nas", nation: "de", hex: 473, cf: 1, dead: false, inverted: 0 },
		{ id: "UIC", code: "nas", nation: "de", hex: 473, cf: 1, dead: false, inverted: 0 },
		{ id: "UID", code: "nas", nation: "de", hex: 473, cf: 1, dead: false, inverted: 0 },
		{ id: "UIE", code: "nas", nation: "de", hex: 473, cf: 1, dead: false, inverted: 0 },
	]
	let p = null
	for (let x = 400; x <= 560 && !p; x++) {
		uk.hex = x
		if (T.land_port_targets("AX").some(t => Number(t.hex) === Number(x))) p = x
	}
	assert.ok(p, "找到港内目标")
	port = p
	g_state = g
}

/* 1) 分配按钮：三种分配都下发；点「部分反空袭」按钮真的发动作 */
push_view("Solo")
sandbox.update_air_mission_buttons()
const all = texts("air_mission_buttons")
assert.ok(!all.some(t => /港内空袭/.test(t)), "未宣告前不出现对舰按钮")
assert.ok(all.some(t => /分配 .*全反空袭/.test(t)), "分配按钮：全反空袭")
assert.ok(all.some(t => /分配 .*全对舰/.test(t)), "分配按钮：全对舰")
assert.ok(all.some(t => /分配 .*部分反空袭 2/.test(t)), "分配按钮：部分反空袭 2")
sent.length = 0
find_btn("air_mission_buttons", /分配 .*部分反空袭 2/).listeners.click()
assert.ok(sent.some(a => a[0] === "land_port_split" && a[1] === port + ":mixed:2"), "点分配按钮发送 land_port_split mixed:2")
const offered = (sandbox.view.actions.land_port_split || []).map(String)
assert.ok(offered.includes(port + ":counterair"), "动作列表含全反空袭")
assert.ok(offered.includes(port + ":naval"), "动作列表含全对舰")
assert.ok(offered.some(a => a === port + ":mixed:2"), "动作列表含部分反空袭 mixed:2")
R.action(g_state, "Solo", "land_port_split", port + ":mixed:2")
assert.equal(g_state.land_port_attack.mode, "mixed", "宣告部分反空袭")

/* 2) 反空袭段：面板给出结算按钮；结算后逐波表格出现「第 1 波 反空袭」 */
push_view("Solo")
sandbox.update_air_mission_buttons()
assert.ok(texts("air_mission_buttons").some(t => /结算反空袭 .* ×1/.test(t)), "反空袭结算按钮出现")
assert.ok(texts("air_mission_buttons").some(t => /本次港内攻击：部分反空袭/.test(t)), "声明行显示分配")
R.action(g_state, "Solo", "land_port_counterair", (sandbox.view.actions.land_port_counterair || [])[0])
let guard = 0
while (g_state.counterair && guard++ < 10) R.action(g_state, "Solo", "counterair_continue")
push_view("Solo")
sandbox.update_air_mission_buttons()
const waveBox1 = by_id.air_mission_buttons.children.find(b => b.className === "land_port_waves")
assert.ok(!!waveBox1, "逐波表格容器出现（23.51–23.54）")
assert.match(text_of_box(waveBox1), /第 1 波 反空袭/, "第 1 波显示为反空袭")
assert.match(text_of_box(waveBox1), /参战 UI/, "第 1 波显示参战名单")
assert.match(text_of_box(waveBox1), /防守结果 击落 \d+\/驱散 \d+/, "第 1 波显示击落/驱散（P2-N23）")

/* 3) 对舰段：点按钮 → 发 land_port_strike；面板出现「第 1 波 对舰」 */
push_view("Solo")
sandbox.update_naval_air_buttons()
sandbox.update_air_mission_buttons()
const strikeBtn = find_btn("air_mission_buttons", /港内空袭/)
assert.ok(!!strikeBtn, "对舰按钮出现")
sent.length = 0
strikeBtn.listeners.click()
assert.ok(sent.some(a => a[0] === "land_port_strike"), "点击对舰按钮发送 land_port_strike")
{
	const arg = sent.find(a => a[0] === "land_port_strike")[1]
	const p = String(arg).split(":")
	assert.equal(p.length, 4, "对舰动作带 攻击ID:波次ID:格:中队数")
	assert.match(p[0], /^LPA\d+$/, "动作带攻击 ID")
	assert.equal(p[1], "1", "动作带当前波次 ID")
	assert.equal(Number(p[2]), Number(port), "动作带目标格")
}
T.land_port_strike("AX", port, 2)
push_view("Solo")
sandbox.update_air_mission_buttons()
const waveBox2 = by_id.air_mission_buttons.children.find(b => b.className === "land_port_waves")
assert.match(text_of_box(waveBox2), /第 1 波 对舰/, "混合攻击两段同属第一波")
assert.match(text_of_box(waveBox2), /投入 1 击落 0 驱散 1 可用 0/, "驱散明细")
assert.ok(Array.isArray(g_state.land_port_attack.waves[1].losses), "对舰波次记录逐单位损失（23.42/23.53）")

/* 4) 双席位：AW 的视图不出现港内动作按钮 */
{
	const g2 = R.setup(11, "AWAW Europe (Foundation)", { solo: false })
	g2.state = "combat"; g2.phasing = "AX"; g2.active = "AX"; g2.segment = "air"; g2.units.fill(16)
	const uk2 = g2.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
	uk2.opening_tf.ships = [{ code: "dd", cf: 2, file: "u.png", name: "HMS S", factor: "destroyer" }]
	uk2.opening_tf.factors = {}
	g2.air = [{ id: "V1", code: "aaf", nation: "de", hex: 473, cf: 3, dead: false, inverted: 0 }]
	let p2 = null
	for (let x = 400; x <= 560 && !p2; x++) {
		uk2.hex = x
		if (T.land_port_targets("AX").some(t => Number(t.hex) === Number(x))) p2 = x
	}
	assert.ok(p2, "双席位找到港内目标")
	T.land_port_split("AX", p2, "naval")
	g2.active = "AW"
	Object.keys(sandbox.view).forEach(k => delete sandbox.view[k])
	Object.assign(sandbox.view, R.view(g2, "AW"))
	sandbox.update_air_mission_buttons()
	assert.ok(!texts("air_mission_buttons").some(t => /港内空袭|分配 /.test(t)), "AW 看不到 AX 的港内动作")
}

/* 5) 战斗阶段入口（P2-N21 步骤 1）：combat 视图下同样渲染分配/对舰按钮 */
{
	const g3 = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
	g3.state = "combat"; g3.phasing = "AX"; g3.active = "Solo"; g3.units.fill(16)
	const uk3 = g3.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
	uk3.opening_tf.ships = [{ code: "dd", cf: 2, file: "u.png", name: "HMS C", factor: "destroyer" }]
	uk3.opening_tf.factors = {}
	g3.air = [{ id: "C1", code: "aaf", nation: "de", hex: 473, cf: 3, dead: false, inverted: 0 }]
	let p3 = null
	for (let x = 400; x <= 560 && !p3; x++) {
		uk3.hex = x
		if (T.land_port_targets("AX").some(t => Number(t.hex) === Number(x))) p3 = x
	}
	assert.ok(p3, "战斗阶段找到港内目标")
	Object.keys(sandbox.view).forEach(k => delete sandbox.view[k])
	Object.assign(sandbox.view, R.view(g3, "Solo"))
	sandbox.update_air_mission_buttons()
	assert.ok(texts("air_mission_buttons").some(t => /分配 .*全对舰/.test(t)), "战斗阶段渲染分配按钮（23.52）")
	T.land_port_split("AX", p3, "naval")
	Object.assign(sandbox.view, R.view(g3, "Solo"))
	sandbox.update_air_mission_buttons()
	assert.ok(texts("air_mission_buttons").some(t => /本次港内攻击：全对舰/.test(t)), "战斗阶段显示声明行")
	assert.ok(!!find_btn("air_mission_buttons", /港内空袭/), "战斗阶段提供对舰按钮")
}

/* 6) P2-N22：波次显示防守掷骰，结算后出现「发起下一波」 */
{
	const g4 = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
	g4.state = "combat"; g4.phasing = "AX"; g4.active = "Solo"; g4.units.fill(16)
	const uk4 = g4.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
	uk4.opening_tf.ships = [{ code: "cv", cf: 3, file: "uk_cv.png", name: "Ark", factor: "fastCarrier" }]
	uk4.opening_tf.factors = {}
	g4.air = []
	for (let i = 1; i <= 6; i++)
		g4.air.push({ id: "P" + i, code: "nas", nation: "de", hex: 473, cf: 1, dead: false, inverted: 0 })
	let p4 = null
	for (let x = 400; x <= 560 && !p4; x++) {
		uk4.hex = x
		if (T.land_port_targets("AX").some(c => Number(c.hex) === Number(x))) p4 = x
	}
	assert.ok(p4, "P2-N22 找到港内目标")
	T.land_port_split("AX", p4, "naval")
	const out = T.land_port_strike("AX", p4, 2)
	assert.ok(out && out.squadrons <= 2, "对舰波次结算")
	Object.keys(sandbox.view).forEach(k => delete sandbox.view[k])
	Object.assign(sandbox.view, R.view(g4, "Solo"))
	sandbox.update_air_mission_buttons()
	const box = by_id.air_mission_buttons.children.find(b => b.className === "land_port_waves")
	const txt = text_of_box(box)
	assert.match(txt, /防守 3 中队掷骰 击落 \d+\/驱散 \d+|载机/, "波次显示防守掷骰")
	if (g4.land_port_attack.sortieOpen) {
		const nb = find_btn("air_mission_buttons", /发起下一波/)
		assert.ok(!!nb, "结算后出现「发起下一波」按钮")
	{
		const p = String(nb.dataset.arg).split(":")
		assert.equal(p.length, 3, "下一波动作 = 攻击ID:下一波次:格")
		assert.match(p[0], /^LPA\d+$/, "下一波带攻击 ID")
		assert.equal(p[1], "2", "下一波带下一波次 ID")
	}
		sent.length = 0
		nb.listeners.click()
		assert.ok(sent.some(a => a[0] === "land_port_next_wave"), "点按钮发送 land_port_next_wave")
	}
}

/* 7) P2-N24：面板显示本波待分配余量 */
{
	const g5 = R.setup(11, "AWAW Europe (Foundation)", { solo: true })
	g5.state = "combat"; g5.phasing = "AX"; g5.active = "Solo"; g5.units.fill(16)
	const uk5 = g5.naval.find(n => n.nation === "uk" && n.code === "tf" && n.hex > 0)
	uk5.opening_tf.ships = [{ code: "cv", cf: 3, file: "u.png", name: "Ark", factor: "fastCarrier" }]
	uk5.opening_tf.factors = {}
	g5.air = [{ id: "Z1", code: "nas", nation: "de", hex: 473, cf: 1, dead: false, inverted: 0 }]
	let p5 = null
	for (let x = 400; x <= 560 && !p5; x++) {
		uk5.hex = x
		if (T.land_port_targets("AX").some(c => Number(c.hex) === Number(x))) p5 = x
	}
	assert.ok(p5, "P2-N24 找到港内目标")
	g_state = g5
	T.land_port_split("AX", p5, "mixed:1")
	g_state.land_port_attack.pendingResult = { elim: 1, abort: 2 }
	g_state.land_port_attack.waves = [{ attackId: g_state.land_port_attack.id, hex: p5, wave: 1, role: "counterair", counterairUnits: ["Z1"] }]
	push_view("Solo")
	sandbox.update_air_mission_buttons()
	const wavesBox = by_id.air_mission_buttons.children.find(b => b.className === "land_port_waves")
	const head = wavesBox && wavesBox.children.find(b => b.className === "land_port_wave_head")
	assert.ok(!!head, "分配表头出现")
	assert.match(String(head.textContent), /待分配 击落 1\/驱散 2/, "待分配余量显示")
}

console.log("test-awaw-port-ui-walkthrough: ok")
