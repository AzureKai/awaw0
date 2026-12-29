"use strict"
/* 地图盒子（MAP BOX）DOM 渲染自检：vm + DOM stub 执行 play.js 的 render_mapboxes，
 * 校验 8 盒的几何换算与元素数量。运行：node tools/test-mapboxes-dom.js */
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

const html = read("play.html")
ok(/id="mapboxes_button"[^>]*aria-pressed="true"[^>]*>地图盒子<\/button>/.test(html) &&
	/id="country_pools_button"[^>]*>国家兵力<\/button>/.test(html) &&
	/id="unit_button"[^>]*>隐藏算子<\/button>/.test(html) &&
	!html.includes("/images/map-box.svg"), "工具栏使用正确的中文按钮，不依赖缺失的图标")
ok(/id="status_panel" aria-label="回合与资源状态">/.test(html) &&
	/id="minor_builds" aria-label="各阵营小国待建造" hidden>/.test(html) &&
	/<summary>TF 构成图<\/summary>/.test(html) &&
	/<summary>未来回合轨<\/summary>/.test(html) &&
	[...html.matchAll(/TF 表<\/a>/g)].length === 4, "侧栏与兵力池的中文标签和闭合标签完整")

/* ---------- DOM stub（同 test-naval-dom 极简版，但 setAttribute 记账） ---------- */
const by_id = {}
function mk_el(tag) {
	const el = {
		tagName: (tag || "div").toUpperCase(),
		style: {}, dataset: {}, children: [], parentNode: null,
		className: "", title: "", _text: "", innerHTML: "", attrs: {},
		appendChild(c) {
			this.children.push(c)
			c.parentNode = this
			/* 带 id 的节点挂上后视为可被 getElementById 找到（模拟真实 DOM） */
			if (c.attrs && c.attrs.id && !by_id[c.attrs.id])
				by_id[c.attrs.id] = c
			return c
		},
		removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); return c },
		remove() { if (this.parentNode) this.parentNode.removeChild(this) },
		addEventListener() {}, removeEventListener() {},
		setAttribute(k, v) { this.attrs[k] = String(v) },
		getAttribute(k) { return this.attrs[k] != null ? this.attrs[k] : null },
		closest() { return null },
		getBoundingClientRect() { return { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 } },
		classList: { toggle() {}, add() {}, remove() {}, contains() { return false } },
	}
	Object.defineProperty(el, "textContent", {
		get() { return this._text },
		set(v) { this._text = v; this.children.length = 0 },
	})
	Object.defineProperty(el, "firstChild", { get() { return this.children[0] || null } })
	return el
}
by_id.mapsvg = mk_el("svg")
const doc = {
	getElementById(id) { return by_id[id] || null },
	createElement: mk_el,
	createElementNS: (ns, t) => mk_el(t),
	addEventListener() {},
	querySelector() { return mk_el("div") },
	querySelectorAll() { return [] },
	body: mk_el("body"),
	documentElement: mk_el("html"),
}
const win = {
	addEventListener() {}, removeEventListener() {},
	location: { pathname: "/awaw/play.html", search: "?game=1" },
	history: { replaceState() {} },
	devicePixelRatio: 1, innerWidth: 1280, innerHeight: 900,
	document: doc,
}
const sandbox = {
	console, window: win, document: doc,
	Image: function () {},
	setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {},
	addEventListener: () => {}, XMLHttpRequest: function () {},
	Math, JSON, parseInt, parseFloat, isNaN, Number, String, Array, Object, Set, Map, Date, RegExp,
	fetch: () => Promise.reject(new Error("no net")),
	navigator: { userAgent: "node" },
}
sandbox.globalThis = sandbox
vm.createContext(sandbox)

vm.runInContext(read("data.js"), sandbox, { filename: "data.js" })
vm.runInContext(read("units.js"), sandbox, { filename: "units.js" })
vm.runInContext(read("map.js"), sandbox, { filename: "map.js" })
sandbox.data = win.data
sandbox.view = {
	units: [], build: [], actions: {}, pool_sel: null,
	turn_side: "AX", phase: "movement", overflow: [], flash: null,
}
sandbox.player = "AX"
sandbox.game_log = []
vm.runInContext(read("play.js"), sandbox, { filename: "play.js" })

/* 注入当前地图并执行渲染（play.js 顶层 let 可在同 context 内引用） */
let err = null
try {
	vm.runInContext("current_map = window.data.maps.europe; current_map_id = 'europe'; render_mapboxes()", sandbox)
} catch (e) {
	err = e
}
ok(!err, "render_mapboxes 无运行时异常" + (err ? "（" + err.message + "）" : ""))

const svg = by_id.mapsvg
const g = svg && svg.children.find(c => c.tagName === "G" && c.attrs.id === "mapboxes")
if (!g) {
	ok(false, "#mapsvg 下生成 g#mapboxes")
	process.exit(1)
}
ok(true, "#mapsvg 下生成 g#mapboxes")

const rects = g.children.filter(c => c.tagName === "RECT")
const lines = g.children.filter(c => c.tagName === "LINE")
const texts = g.children.filter(c => c.tagName === "TEXT")

/* 理论值：8 盒外框 + 8 标题；摩尔曼斯克 1 竖线 + 2 区字；
 * 大西洋SW 1 横线 + 1 竖线 + 3 区字；回合轨 32 rect + 64 字 */
ok(rects.length === 8 + 32, "外框+回合格 rect 数 = 40（实际 " + rects.length + "）")
ok(lines.length === 1 + 2, "分区切线数 = 3（实际 " + lines.length + "）")
ok(texts.length === 8 + 2 + 3 + 64, "文字数 = 77（实际 " + texts.length + "）")

const txt = t => t.textContent
ok(texts.some(t => txt(t) === "大西洋美国盒子"), "标题：大西洋美国盒子")
ok(texts.some(t => txt(t) === "AL 放置区"), "摩尔曼斯克左半 AL 放置区")
ok(texts.some(t => txt(t) === "AX 放置区"), "摩尔曼斯克右半 AX 放置区")
ok(texts.some(t => txt(t) === "西线区"), "大西洋SW 上方西线区")
ok(texts.some(t => txt(t) === "地中海战线区"), "下方左侧地中海战线区")
ok(texts.some(t => txt(t) === "东线区"), "下方右侧东线区")
ok(texts.some(t => txt(t) === "1939") && texts.some(t => txt(t) === "1946"), "回合轨 1939/1946 列标")
ok(texts.filter(t => txt(t) === "春").length === 8, "8 列各有春标")

/* 几何抽查：外框绝对坐标（8 盒按声明序） */
const want = [
	[ 50, 77, 475, 448 ],        /* 大西洋美国 */
	[ 542, 79, 221, 258 ],       /* 摩尔曼斯克 */
	[ 50, 572, 475, 473 ],       /* 大西洋SW */
	[ 65, 3182, 1370, 810 ],     /* 回合（bl: 4042-860=3182, 高 810） */
	[ 5561, 3847, 330, 150 ],    /* 南非（br 换算） */
	[ 5561, 3687, 330, 147 ],    /* 埃塞俄比亚 */
	[ 5561, 3517, 330, 150 ],    /* 印度洋SW */
	[ 5451, 70, 440, 260 ],      /* 乌拉尔（tr 换算） */
]
/* 前 8 个「宽边框」rect：stroke-width 3；回合格是 1.8 → 过滤 */
const frames = rects.filter(c => c.attrs["stroke-width"] === "3")
ok(frames.length === 8, "8 个盒外框（stroke-width 3）识别（实际 " + frames.length + "）")
frames.forEach((c, i) => {
	const w = want[i]
	const got = [Number(c.attrs.x), Number(c.attrs.y), Number(c.attrs.width), Number(c.attrs.height)]
	ok(Math.abs(got[0] - w[0]) < 0.01 && Math.abs(got[1] - w[1]) < 0.01 &&
		Math.abs(got[2] - w[2]) < 0.01 && Math.abs(got[3] - w[3]) < 0.01,
		"盒 " + i + " 几何 " + got.join(",") + "（预期 " + w.join(",") + "）")
})

/* 分区线抽查：摩尔曼斯克竖线 x = 542+221/2 = 652.5 */
const vm2 = lines.find(l => l.attrs.x1 === l.attrs.x2)
ok(!!vm2 && Math.abs(Number(vm2.attrs.x1) - 652.5) < 0.01, "摩尔曼斯克中线竖切 x=652.5")
/* 大西洋 SW 盒印刷黑线的地图原图坐标。 */
function hasDivider(x1, y1, x2, y2) {
	return lines.some(line => [["x1", x1], ["y1", y1], ["x2", x2], ["y2", y2]]
		.every(([key, expected]) => Math.abs(Number(line.attrs[key]) - expected) < 0.01))
}
ok(hasDivider(50, 930, 525, 930), "SW 盒水平线覆盖印刷边界 y=930")
ok(hasDivider(286, 930, 286, 1045), "地中海和东线的纵向分线贯穿整个底部区域")
for (const [name, x] of [["地中海战线区", 168], ["东线区", 405.5]]) {
	const label = texts.find(t => txt(t) === name)
	ok(!!label && Math.abs(Number(label.attrs.x) - x) < 0.01 && Number(label.attrs.y) === 986,
		name + "标签居中，避开底图原有标题")
}
/* 回合格几何：第一格 (65,3182) 158.125×202.5；第二列 x = 65+158.125+15 */
const cells = rects.filter(c => c.attrs["stroke-width"] === "1.8")
ok(cells.length === 32, "回合格总数 = 32（实际 " + cells.length + "）")
const first = cells.find(c => Math.abs(Number(c.attrs.x) - 65) < 0.01 &&
	Math.abs(Number(c.attrs.y) - 3182) < 0.01)
ok(!!first && Math.abs(Number(first.attrs.width) - 158.125) < 0.01 &&
	Math.abs(Number(first.attrs.height) - 202.5) < 0.01, "回合格 158.125×202.5")
const col2 = rects.filter(c => Math.abs(Number(c.attrs.x) - (65 + 158.125 + 15)) < 0.01)
ok(col2.length === 4, "第二列 4 格（列间隔 15px 生效）")

/* 可见性开关 */
by_id.mapboxes_button = mk_el("button")
vm.runInContext("toggle_mapboxes(); toggle_mapboxes()", sandbox)
ok(g.style.display === "" && by_id.mapboxes_button.attrs["aria-pressed"] === "true", "toggle 两次后恢复显示")
vm.runInContext("toggle_mapboxes()", sandbox)
ok(g.style.display === "none" && by_id.mapboxes_button.attrs["aria-pressed"] === "false", "toggle 一次后隐藏")
vm.runInContext("toggle_mapboxes(); render_mapboxes()", sandbox)
ok(g.style.display === "", "重渲后保持当前开关状态")

/* ---------- 回合标记（第 10 轮）：neu-turn.png 锚 1939 秋格，随季/年移动 ---------- */
by_id.units = mk_el("div")
sandbox.view.turn_year = 1939
sandbox.view.turn_season = "Fall"
err = null
try {
	vm.runInContext("unit_host = document.getElementById('units'); render_turn_marker()", sandbox)
} catch (e) { err = e }
ok(!err, "render_turn_marker 无异常" + (err ? "（" + err.message + "）" : ""))
const mk = by_id.units.children.find(c => c.id === "turn_marker")
ok(!!mk, "算子层挂出 #turn_marker")
const mkx = el => el ? Number(String(el.style.left).replace("px", "")) : NaN
const mky = el => el ? Number(String(el.style.top).replace("px", "")) : NaN
/* 回合盒绝对矩形 (65,3182,1370×810)：列宽 158.125 + 列隔 15，行高 202.5；
 * 1939 Fall = 第 0 列第 2 行（春夏秋冬）→ 偏左上 8px：(73, 3595) */
ok(mk && Math.abs(mkx(mk) - 73) < 0.01 && Math.abs(mky(mk) - 3595) < 0.01,
	"1939 秋格锚位 (73,3595)（实际 " + (mk ? mk.style.left + " " + mk.style.top : "-") + "）")
ok(mk && /neu-turn\.png/.test(mk.style.backgroundImage || ""), "底图 images/GLOBAL/neu-turn.png")
ok(mk && mk.style.pointerEvents === "none" && mk.style.display === "", "不可点、可见")
sandbox.view.turn_year = 1946
sandbox.view.turn_season = "Winter"
vm.runInContext("render_turn_marker()", sandbox)
ok(mk && Math.abs(mkx(mk) - (65 + 7 * 173.125 + 8)) < 0.01 &&
	Math.abs(mky(mk) - (3182 + 3 * 202.5 + 8)) < 0.01, "1946 冬 → 移动至轨道末格")
sandbox.view.turn_year = null
vm.runInContext("render_turn_marker()", sandbox)
ok(mk && mk.style.display === "none", "turn 字段缺失（非欧洲剧本）→ 隐藏")

by_id.scheduled_counters = mk_el("div")
by_id.scheduled_counters.replaceChildren = function () { this.children.length = 0 }
sandbox.view.turn = 0
sandbox.view.pool_schedule = [
	{ id:"R1", unit_class:"naval", nation:"de", type_code:"dd", file:"de_dd.png", label:"冬季舰艇", release_turn:1 },
	{ id:"R2", unit_class:"naval", nation:"de", type_code:"dd", file:"de_dd.png", label:"秋季舰艇", release_turn:0 },
	{ id:"R3", unit_class:"naval", nation:"de", type_code:"dd", file:"de_dd.png", label:"已上地图", release_turn:2, grid:"473" },
]
sandbox.render_scheduled_counters()
const scheduled = by_id.scheduled_counters.children[0]
ok(by_id.scheduled_counters.children.length === 1 && scheduled.title === "冬季舰艇" &&
	Math.abs(mkx(scheduled) - 73) < 0.01 && Math.abs(mky(scheduled) - (3182 + 3 * 202.5 + 8)) < 0.01,
	"未来算子叠放到地图回合轨冬季格，已上图和 39 秋算子不重复")

by_id.turn_status = mk_el("p")
sandbox.view = { phase: "combat", turn: 0, turn_name: "Fall 1939", turn_side: "AS",
	next_turn: { turn: 1, side: "AX" }, actions: {} }
sandbox.update_role_panel()
ok(by_id.turn_status.textContent.includes("下一季 AX"), "面板显示跨季交接对象")
sandbox.data.cells = { "45": { x: 100, y: 100 } }
for (const verb of ["declare_battle", "resolve_battle", "advance", "redeploy", "patrol"]) {
	sandbox.view.actions = { [verb]: ["45"] }
	let sent = null
	sandbox.send_action = (v, hex) => { sent = [v, hex] }
	sandbox.on_mouse_unit({ type: "mousedown", button: 0, stopPropagation() {},
		currentTarget: { u: { id: "test", grid: "45" } } })
	ok(sent && sent[0] === verb && sent[1] === "45", "点击覆盖目标格的算子可提交 " + verb)
}

by_id.land_supply_summary = mk_el("p")
by_id.supply_toggle = mk_el("button")
sandbox.view.units = ["full", "partial", "none", "exempt", null].map(land_supply => ({ land_supply }))
sandbox.toggle_supply()
ok(!by_id.land_supply_summary.hidden && by_id.supply_toggle.attrs["aria-pressed"] === "true" &&
	by_id.land_supply_summary.textContent.includes("全 1，限 1，无 1，免 1"), "陆路补给按钮显示四类单位数量")
sandbox.toggle_supply()
ok(by_id.land_supply_summary.hidden && by_id.supply_toggle.attrs["aria-pressed"] === "false",
	"再次点击关闭补给显示")

console.log(fails === 0 ? "\nALL PASS (mapboxes-dom)" : "\nFAILURES: " + fails)
process.exit(fails === 0 ? 0 : 1)
