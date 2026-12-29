"use strict"

/* ============================================================
 * A World At War — 客户端（欧洲剧本）
 * 改编自欧洲前线 play.js。关键差异：
 *   - 多地图：剧本 → 地图 id → 切换 hex 参数与背景（on_init）
 *   - 三阵营侧 AX / AW / AS → 两大阵营 AX / AL（faction_of）
 *   - 回合：游戏回合 → AX 玩家回合 → AL 玩家回合，各 5 阶段
 *   - 单位两类：A 多图层合成 / B 固定面
 *   - 本期仅实现「移动」「战斗」两阶段；补给 / 生产 / 重部署占位
 *
 * 【play.css 接口清单】（待实现，本文件末尾有完整列表）
 *   ID：    #map #units #movetargets #movetargets_click
 *           #combathexes #combathexes_click #overflow #focus
 *   Class：.unit .target .selectable .selected .moving
 *           .bevel_<code> .targetlines .hq_order 等
 * ============================================================ */

/* ---------- 1. 常量（CSS 未定稿前的默认值）---------- */
const unit_SIZE = 71
const FACE_SIZE  = 71       
const unit_BOX  = 75        // 71 + 2 上 + 2 下 / 2 左 + 2 右
const STACK_DX = 10, STACK_DY = 10
const STACK_DX_MID = 8, STACK_DY_MID = 8
const STACK_DX_TIGHT = 6, STACK_DY_TIGHT = 6
const STACK_MID_AT = 5
const STACK_TIGHT_AT = 8

let unit_host = null
const unit_elts = {}   // unit id → DOM 元素
const stacks = {}       // grid id → 该格元素数组

/* ---------- 单位池 ---------- */
const POOL_STACK_MAX = 15       // 单列（堆叠）上限
const POOL_DX = 5               // 折叠时每枚向右偏移
const POOL_DY = 5               // 折叠时每枚向上偏移
/* 列与列之间的空隙由 CSS .pool_body { gap } 控制 */

const pool_elts   = {}          // unit id → DOM 元素
const pool_stacks = {}          // colKey → 元素数组（保留给后续交互）

let pool_focus_key = null       // 当前展开的列 key；null = 全部折叠

/* merge_air 动态候选按钮登记（见 on_update） */
const merge_button_ids = new Set()

/* 服务端 view.units 若为数字数组（旧格式），与本地 data.units 合并成对象数组。
 * 服务端改完后，此函数自动跳过（检测到已是对象数组）。 */
function ensure_view_units() {
	if (!view) return
	if (!Array.isArray(view.units)) return
	if (view.units.length && typeof view.units[0] === "object")
		return                              // 已是对象数组 → 跳过
	/* 数字数组 → 与 data.units 按索引合并 */
	const local = data.units || []
	const n = Math.min(view.units.length, local.length)
	const merged = new Array(n)
	for (let i = 0; i < n; i++) {
		const u = Object.assign({}, local[i])       // 拷贝静态属性
		const state = view.units[i]
		/* 状态值 → grid：0 = 在池中；非 0 → 格号整数（与 map.js cells 键一致，不补零） */
		u.grid = (state === 0 || state == null)
			? null
			: String(state)
		merged[i] = u
	}
	view.units = merged
	console.log("[play.js] view.units 已本地合并：", merged.length)
}

/* ---------- 2. 地图切换 ---------- */
let current_map = null
let current_map_id = null

function on_init(scenario, options, static_view) {
	/* 剧本 → 地图 */
	current_map_id = (data.scenarios && data.scenarios[scenario]) || "europe"
	current_map = (data.maps || {})[current_map_id]
	if (!current_map)
		throw new Error("未知剧本：" + scenario)

	/* 把当前地图字段镜像到 data 顶层（兼容既有渲染代码） */
	data.cells      = current_map.cells || {}
	data.hex_w      = current_map.hex_w
	data.hex_h      = current_map.hex_h
	data.map_width  = current_map.map_width
	data.map_height = current_map.map_height

	/* 地图背景（随剧本切换；M0 仅 europe 有图） */
	const map_el = document.getElementById("map")
	if (map_el)
		map_el.style.backgroundImage =
			'url("' + (current_map.bg || "map.png") + '")'

	/* 格边图层（河流/海峡/不可通行） */
	render_hexsides()

	/* 地图盒子（MAP BOX）透明叠层 */
	render_mapboxes()

	if (map_el) {
	map_el.style.width  = data.map_width  + "px"
	map_el.style.height = data.map_height + "px"
	}

	unit_host = document.getElementById("units")
	if (!unit_host) {
		console.warn("[play.js] #units 不存在，动态创建并挂到 #map")
		const map_el2 = document.getElementById("map")
		unit_host = document.createElement("div")
		unit_host.id = "units"
		if (map_el2)
			map_el2.appendChild(unit_host)
	}

	/* 地图算子图面显示开关 */
	const pb = document.getElementById("unit_button")
	if (pb) {
		update_unit_display_button()
		pb.addEventListener("click", toggle_unit_display)
	}

	/* 空白处点击 → 收起堆叠 */
	if (map_el) {
		map_el.addEventListener("mousedown", evt => {
			if (evt.button === 0) blur_stack()
		})
		map_el.addEventListener("touchend", evt => {
			if (evt.changedTouches.length === 1) blur_stack()
		})
	}
	const pools_el = document.getElementById("unit_pools")
	if (pools_el) {
		pools_el.addEventListener("mousedown", evt => {
			/* 点击落在算子上 → on_mouse_unit 已 stopPropagation，不会到这 */
			if (pool_click_keep_open(evt.target)) return
			blur_pool()
		})
		pools_el.addEventListener("touchend", evt => {
			if (evt.changedTouches.length === 1) {
				if (pool_click_keep_open(evt.changedTouches[0].target)) return
				blur_pool()
			}
		})
	}

	/* 预加载素材 → 首帧渲染 */
	load_assets().then(() => {
		assets_ready = true
		if (typeof view !== "undefined" && view) {
			ensure_view_units()                // ← 加这一行
			render_units()
			update_move_targets()
			update_overflow()
			update_combat_hexes()
		}
	})

	/* #mapsvg 尺寸随剧本切换 */
	const svg = document.getElementById("mapsvg")
	if (svg) {
		svg.setAttribute("width",  data.map_width)
		svg.setAttribute("height", data.map_height)
	}
	
	// The shared client owns map fitting and gesture transforms.

}

/* ---------- 3. 数据访问 ---------- */
function cell_of(grid) {
	if (!grid)
		return null
	const c = data.cells[grid]
	if (c)
		return c
	return (data.panel_cells || window.panel_cells || {})[grid]
}
function host_of(grid) {
	if ((data.panel_cells && data.panel_cells[grid]) ||
		(window.panel_cells && window.panel_cells[grid]))
		return document.getElementById("production_panel") || unit_host
	return unit_host
}

/* ---------- 4. 阵营 ----------
 * 服务端 roles：'AX' / 'AW' / 'AS'（三个玩家侧）。
 * 战斗阵营：AX vs AL（AW 与 AS 同属同盟阵营，互为友军）。 */
const PLAYER_FACTION = {
	AX: "AX",
	AW: "AL",
	AS: "AL",
}
const SIDE_FACTION = {
	AX: "AX",
	AW: "AL",
	AS: "AL",
	NEUTRAL: "NEUTRAL",
}
function side_to_faction(side) {
	return SIDE_FACTION[side] || "NEUTRAL"
}
function turn_faction() {
	if (!view) return null
	return view.turn_faction || side_to_faction(view.turn_side)
}
function side_of(u) {
	const n = data.nations_by_code && data.nations_by_code[u.nation]
	return n ? n.side : "AX"
}
function faction_of(u) {
	return side_to_faction(side_of(u))
}
function my_faction() {
	return PLAYER_FACTION[my_side()] || null
}


/* bevel 外框：直接读国家表的 bevel（"ax"/"aw"/"as"/"neutral"），
 * 与 play.css 的 .bevel_ax / .bevel_aw / .bevel_as / .bevel_neutral 一一对应。
 * 国家阵营变化时只需服务端更新 nbc[code].side，bevel 由 side 派生。 */
function bevel_cls(nation) {
	const n = data.nations_by_code[nation]
	return n ? n.bevel : "neutral"
}

/* ---------- 5. 回合 / 阶段 ---------- */
const PHASE_LABELS = {
	mobilization_preview: "动员经济预览",
	mobilization_pool: "动员编成",
	setup:        "初始配置阶段",
	deploy:       "部署阶段",
	movement:     "移动阶段",
	combat:       "战斗阶段",
	post_combat:  "战后阶段",
	supply:       "补给阶段",
	construction: "建造阶段",
	redeployment: "重部署阶段",
}
function phase_label(p) { return PHASE_LABELS[p] || p }

/* ---------- 6. 素材 / 算子合成 ---------- */
const LAYER_DIR = {
	base:    "第1层-底色",
	type:    "第2层-兵种",
	scale:   "第3层-规模",
	special: "第4层-特殊身份",
	label:   "第5层-番号",
	level:   "第6层-兵力数值",
}
const TYPE_ASSET = {
	步兵: "步兵", 机械化: "机步", 山地: "山地步兵",
	骑兵: "骑兵", 要塞: "要塞", 装甲: "装甲",
	突击: "突击", 空降: "伞兵",
	卫戍: null, HQ: null, THQ: null, SHQ: null,
}

const assets = {}
let assets_ready = false
const face_cache = {}   // unit id → { cache_key: URL }

function load_assets() {
	const list = data.assets || []
	return Promise.all(list.map(a => new Promise(res => {
		const img = new Image()
		const done = () => {
			if (img.complete && img.naturalWidth > 0)
				assets[a.layer + "/" + a.file] = img
			res()
		}
		img.onload = done
		img.onerror = done
		img.src = "units/" + LAYER_DIR[a.layer] + "/" + a.file
	})))
}

/* A 类：多图层 canvas 合成 */
/* A 类：多图层合成（地面 A 类；空军走 make_face_air）
 * FACE_SIZE = 71，所有素材 71×71 */
function make_face(u, level, hidden) {
	/* ★ 分派：空军走独立画布 */
	if (u.unit_class === "air")
		return make_face_air(u, level, hidden)

	const canvas = document.createElement("canvas")
	canvas.width = canvas.height = FACE_SIZE
	const g = canvas.getContext("2d")
	const draw = (layer, file) => {
		const im = assets[layer + "/" + file]
		if (im && im.complete && im.naturalWidth > 0)
			g.drawImage(im, 0, 0, FACE_SIZE, FACE_SIZE)
	}
	const side = side_of(u)
	/* 隐藏面：只画底色 */
	if (hidden) {
		let base = side + "-" + u.nation + "底色.png"
		if (!assets["base/" + base])
			base = u.nation + "底色.png"
		draw("base", base)
		return canvas.toDataURL()
	}
	/* 完整面：底色 → 兵种 → 规模 → 特殊 → 番号 → 兵力 */
	let base = side + "-" + u.nation + "底色.png"
	if (!assets["base/" + base])
		base = u.nation + "底色.png"
	draw("base", base)

	const typeAsset = TYPE_ASSET[u.type]
	if (typeAsset) {
		let typeFile = typeAsset + "兵种.png"
		if (typeAsset === "机步" || typeAsset === "装甲") {
			const natFile = u.nation + typeAsset + "兵种.png"
			if (assets["type/" + natFile])
				typeFile = natFile
		}
		draw("type", typeFile)
	}
	if (u.scale && u.scale !== "无")
		draw("scale", u.scale + "规模.png")
	if (u.special && u.special !== "无" && u.special !== "和") {
		for (const sp of String(u.special).split(/[，,]/)) {
			const ident = sp.trim()
			if (ident)
				draw("special", ident + ".png")
		}
	}
	if (u.label && u.label !== "无") {
		let lname = "番号" + u.label + ".png"
		if (!assets["label/" + lname])
			lname = u.label + ".png"
		draw("label", lname)
	}
	draw("level", "兵力" + level + "-" + u.level_max + ".png")
	return canvas.toDataURL()
}

/* 空军面合成：counters/ 固定底图 71×71 + 数字面。
 * 底图按需懒加载（counter_img），未就绪时返回 null 由 get_face 兜底。
 * 第 9 轮显示规则：
 *   运输机（embedded）：底图自带战力/速度 → 直接返回原图，不合成文字；
 *   战略单位（strategic：strb/int/jet/jets/asw）：仅战力数字、下半区居中，无「-速度」；
 *   其余（AAF/NAS…）：「战力 - 速度」；
 *   文字颜色：德国白字黑描边，其他国家（除德国外）黑字白描边。 */
function make_face_air(u, level, hidden) {
	const file = u.fixed_face || ((u.base_face || (u.nation + "_" + u.type_code)) + ".png")
	const im = counter_img(file)
	if (!im)
		return null
	/* 运输机：数字已印刷在底图上 */
	if (u.embedded)
		return "counters/" + file

	const canvas = document.createElement("canvas")
	canvas.width = canvas.height = FACE_SIZE
	const g = canvas.getContext("2d")

	g.drawImage(im, 0, 0, FACE_SIZE, FACE_SIZE)

	/* 战力（+航程）文字；航程 = u.speed；战略单位不显示速度 */
	const atk = String(level != null ? level : (u.level || 1))
	const rng = String(u.speed != null && u.speed > 0 ? u.speed : "-")
	const text = u.strategic ? atk : atk + " - " + rng

	/* 字号/位置对齐地面算子的战力数字（B 类底图数字约 24px、偏下） */
	const fontSize = Math.round(FACE_SIZE * 0.34)
	g.font = "bold " + fontSize + "px Arial, Helvetica, sans-serif"
	g.textAlign = "center"
	g.textBaseline = "middle"

	/* 位置：战略单位 = 下半区正中（75%）；其余底图下方 78% 数字框区域 */
	const cx = FACE_SIZE / 2
	const cy = FACE_SIZE * (u.strategic ? 0.75 : 0.78)

	const white = u.nation === "de"
	g.lineWidth = Math.max(2, Math.round(fontSize * 0.15))
	g.strokeStyle = white ? "#000000" : "#ffffff"
	g.strokeText(text, cx, cy)
	g.fillStyle = white ? "#ffffff" : "#000000"
	g.fillText(text, cx, cy)

	return canvas.toDataURL()
}

/* 海军面规格（第 11 轮，纯函数便于 DOM 测试）：
 *   raw    → 只显底图（备用池展示条目、DD/CA 固定面小国）
 *   cf+top → 战力数字上半区中央（SUB/ASUB）
 *   cf+bottom → 战力数字下半区中央（ASW/CVE/NTR，同 StrB）
 *   code+bottom → 「DD3」「CA4」下半区（可变战列面） */
function naval_face_plan(u) {
	const cf = u.cf != null ? u.cf : u.level
	if (cf == null || u.embedded)
		return { mode: "raw" }
	if (u.nav_kind === "strategic")
		return { mode: "cf", pos: u.cf_pos || (naval_strat_top_family(u.type_code) ? "top" : "bottom"),
			text: String(cf) }
	if (u.nav_kind === "line")
		return { mode: "code", pos: "bottom",
			text: String(u.type_code || "").toUpperCase() + cf }
	return { mode: "cf", pos: "bottom", text: String(cf) }
}
function naval_strat_top_family(code) {
	return code === "sub" || code === "asub"
}
function naval_face_cached(u, f) {
	const plan = naval_face_plan(u)
	if (plan.mode === "raw")
		return "images/NAVAL/" + f
	const key = "n" + plan.text
	let fc = face_cache[u.id] || (face_cache[u.id] = {})
	if (fc[key])
		return fc[key]
	const made = make_face_naval(u, f, plan)
	if (made.indexOf("data:") === 0)
		fc[key] = made          /* 底图未就绪时返回原图不缓存（onload 重渲补面） */
	return made
}
function make_face_naval(u, f, plan) {
	const im = counter_img(f, "images/NAVAL/")
	if (!im)
		return "images/NAVAL/" + f
	const canvas = document.createElement("canvas")
	canvas.width = canvas.height = FACE_SIZE
	const g = canvas.getContext("2d")
	g.drawImage(im, 0, 0, FACE_SIZE, FACE_SIZE)
	const fontSize = Math.round(FACE_SIZE * 0.30)
	g.font = "bold " + fontSize + "px Arial, Helvetica, sans-serif"
	g.textAlign = "center"
	g.textBaseline = "middle"
	/* 上半区中央 25% / 下半区中央 75%（战略条同 StrB 75%） */
	const cy = FACE_SIZE * (plan.pos === "top" ? 0.25 : 0.75)
	const white = u.nation === "de"
	g.lineWidth = Math.max(2, Math.round(fontSize * 0.15))
	g.strokeStyle = white ? "#000000" : "#ffffff"
	g.strokeText(plan.text, FACE_SIZE / 2, cy)
	g.fillStyle = white ? "#ffffff" : "#000000"
	g.fillText(plan.text, FACE_SIZE / 2, cy)
	return canvas.toDataURL()
}

/* B 类损步面：固定算子图 + canvas 叠加当前步数角标（右下角红底白字）。
 * counter 原图按需懒加载；加载完成后 render_units() 重渲一次。
 * 图片未就绪期间先返回原图 URL（不阻塞渲染）。 */
const counter_cache = {}     // (prefix+file) → Image | "loading" | null(失败)
function counter_img(file, prefix) {
	prefix = prefix || "counters/"
	const key = prefix + file
	let im = counter_cache[key]
	if (im)
		return im instanceof Image ? (im.complete && im.naturalWidth ? im : null) : null
	counter_cache[key] = "loading"
	im = new Image()
	im.onload = () => {
		counter_cache[key] = im
		if (assets_ready)
			render_units()
	}
	im.onerror = () => { counter_cache[key] = null }
	im.src = prefix + file
	return null
}

function make_face_damaged(u) {
	const im = counter_img(u.fixed_face)
	if (!im)
		return null
	const canvas = document.createElement("canvas")
	canvas.width = canvas.height = FACE_SIZE
	const g = canvas.getContext("2d")
	g.drawImage(im, 0, 0, FACE_SIZE, FACE_SIZE)
	/* 角标：红圆 + 白色当前步数 */
	const r = Math.round(FACE_SIZE * 0.23)
	const cx = FACE_SIZE - r - 2
	const cy = FACE_SIZE - r - 2
	g.beginPath()
	g.arc(cx, cy, r, 0, Math.PI * 2)
	g.fillStyle = "#c01c28"
	g.fill()
	g.lineWidth = 2
	g.strokeStyle = "#ffffff"
	g.stroke()
	g.font = "bold " + Math.round(r * 1.4) + "px Arial, Helvetica, sans-serif"
	g.textAlign = "center"
	g.textBaseline = "middle"
	g.fillStyle = "#ffffff"
	g.fillText(String(u.level), cx, cy + 1)
	return canvas.toDataURL()
}

/* 取面（缓存）——支持两类单位：
 *   A 类（多图层合成）：空军 / 未来海军等，走 canvas 合成（FACE_SIZE = 71）
 *   B 类（固定面）：地面单位，counters/xxx.png；损步时 canvas 叠加步数角标
 * 缓存键含 speed（空军航程 / 地面移动力），避免不同 speed 复用同一面。 */
function get_face(u, level, hidden) {
	if (u.task_force) return "images/NAVAL/" + u.fixed_face
	/* 海军（第 11 轮）：A 类多图层两小类——
	 *   战略 SUB/ASUB 战力数字上半区中央、ASW/CVE/NTR 下半区中央（同 StrB）；
	 *   战列 DD/CA 「DD/CA+战力」下半区；底图已印战力数字（小国固定面）只显底图。
	 * 备用池展示条目无 cf → 原图。 */
	if (u.unit_class === "naval") {
		const f = u.file || u.fixed_face ||
			(u.nation + "_" + (u.type_code || u.code) + ".png")
		if (u.cf == null && u.level == null)
			return "images/NAVAL/" + f
		return naval_face_cached(u, f)
	}
	/* 空军基地设施（18.14）：静态底图 counters/xx_airb.png */
	if (u.unit_class === "facility")
		return "counters/" + (u.fixed_face || (u.nation + "_airb.png"))
	/* A 类（空军等可变战力算子）：固定底图 + 战力数字，任何战力都要合成面 */
	if (u.unit_class === "air") {
		const lv = level != null ? level : u.level
		const sp = u.speed != null ? u.speed : 0
		const key = "a" + lv + ":" + sp + (hidden ? ":h" : "")
		let fc = face_cache[u.id] || (face_cache[u.id] = {})
		if (fc[key])
			return fc[key]
		const img = make_face_air(u, lv, hidden)
		if (!img)
			return "counters/" + u.fixed_face   /* 底图未就绪：onload 会触发重渲 */
		fc[key] = img
		return img
	}
	/* B 类：固定面 */
	if (u.fixed_face) {
		const lv = level != null ? level : u.level
		const key = (lv < u.level_max ? "d" + lv : (hidden ? ":h" : ":n"))
		let fc = face_cache[u.id] || (face_cache[u.id] = {})
		if (fc[key])
			return fc[key]
		if (lv < u.level_max && !hidden) {
			/* 损步：合成角标面；counter 图未就绪时直接返回原图（不写缓存，
			 * 图片 onload 会触发重渲） */
			const dmg = make_face_damaged(u)
			if (dmg)
				fc[key] = dmg
			return dmg || "counters/" + u.fixed_face
		}
		if (hidden && u.fixed_face_hidden)
			fc[key] = "counters/" + u.fixed_face_hidden
		else if (hidden)
			fc[key] = "counters/通用隐藏.png"
		else
			fc[key] = "counters/" + u.fixed_face
		return fc[key]
	}
	/* A 类：多图层合成 */
	const lv = Math.max(u.level_min || 0, Math.min(u.level_max, level))
	const sp = u.speed != null ? u.speed : 0
	const key = lv + ":" + sp + (hidden ? ":h" : "")
	let fc = face_cache[u.id] || (face_cache[u.id] = {})
	if (!fc[key])
		fc[key] = make_face(u, lv, hidden)
	return fc[key]
}

function apply_face(el, u, hideFace = unit_view_state === 1) {
	el.className = "unit bevel_" + bevel_cls(u.nation) + (u.inverted ? " is_inverted" : "")
	/* 21.31/21.34：翻面舰艇本回合不能执行海军活动，算子角上标一个小记号。
	 * 悬停用服务端给的 `inverted_note`（为什么翻面、什么时候能解）。 */
	if (u.inverted) {
		const note = u.inverted_note || "已翻面：本回合不能执行海军活动（21.31/21.34）"
		if (!el.dataset.inverted) {
			el.dataset.inverted = "1"
			const mark = document.createElement("span")
			mark.className = "inverted_mark"
			mark.textContent = "翻"
			mark.title = note
			el.appendChild(mark)
		} else {
			for (const child of Array.from(el.children))
				if (child.className === "inverted_mark") child.title = note
		}
	} else if (el.dataset.inverted) {
		delete el.dataset.inverted
		for (const child of Array.from(el.children))
			if (child.className === "inverted_mark") {
				if (child.remove) child.remove()
				else el.removeChild(child)
			}
	}

	/* 隐藏图面时把算子整个隐去（保留位置和点击，便于原地操作）。 */
	if (hideFace) {
		el.style.backgroundImage = "none"
		el.style.backgroundSize = ""
		el.style.backgroundPosition = ""
		el.style.backgroundColor = ""
		el.style.opacity = "0"
		return
	}
	el.style.opacity = ""

	/* 正常：画真面（B 类无隐藏面） */
	el.style.backgroundImage =
		'url("' + get_face(u, u.level, false) + '")'
	el.style.backgroundSize = unit_SIZE + "px " + unit_SIZE + "px"
	el.style.backgroundPosition = "0 0"
	el.style.backgroundColor = ""
}

/* ---------- 7. 交互判定（本期：移动 + 战斗）---------- */
function my_side() {
    return player === "Solo" ? view?.turn_side : player
}
/* 只有本侧玩家能操作本单位（AW 与 AS 虽同属 AL 阵营，回合彼此独立） */
function is_my_side(side) {
    return side === my_side()
}
/* 移动阶段：可选中单位（本方地面/空军单位，仅本侧回合、移动阶段） */
function is_selectable(u) {
	if (player === "Observer" || !view)
		return false
	if (view.turn_side !== my_side())
		return false
	if (view.sel && view.sel !== u.id)
		return false
	if (faction_of(u) !== my_faction())
		return false
	if (side_of(u) !== my_side())
		return false
	if (!data.cells[u.grid])
		return false
	if (u.destroyed)
		return false
	if (view.phase === "redeployment") return !!view.actions?.select_redeploy?.includes(u.id)
	if (view.phase === "construction") return !!view.actions?.reselect_unit?.includes(u.id)
	if (u.unit_class !== "ground" && u.unit_class !== "air" && u.unit_class !== "naval")
		return false
	if (view.phase !== "movement")
		return false
	const acts = view.actions || {}
	const has = k => Array.isArray(acts[k]) && acts[k].includes(u.id)
	/* 22.12：拦截窗口里海军算子可点选为拦截舰/反拦截舰 */
	if (has("intercept_ship") || has("counter_ship"))
		return u.unit_class === "naval"
	/* 本回合池内部署的算子：同阶段可免移动费转位再选格 */
	if (has("reselect_unit"))
		return true
	if (u.unit_class === "air")
		return has("select_air")
	return has(u.unit_class === "naval" ? "select_naval" : "select_unit")
}

/* 移动阶段：当前选中单位（倾斜渲染） */
function is_moving_unit(u) {
	if (!view || view.sel !== u.id)
		return false
	return view.phase === "movement"
}

/* 战斗阶段：结算受损小节可点单位（控制权转防御方）
 * M0：服务端暂未产生 apply_loss 动作，本函数为 M1 交互承受损失的预留。 */
function is_loss_unit(u) {
	if (player === "Observer" || !view)
		return false
	if (view.phase !== "combat")
		return false
	if (view.combat_stage !== "settle")
		return false
	const act_faction = turn_faction()
	const def_loss_turn = view.resolve && view.resolve.loser === "def" &&
		my_faction() !== act_faction
	if (turn_faction() !== my_faction() && !def_loss_turn)
		return false
	if (faction_of(u) !== my_faction())
		return false
	const acts = view.actions || {}
	return !!(acts.apply_loss && acts.apply_loss.includes(u.id))
}

/* ---------- 8. 动作分发 ---------- */
/* 池算子可执行动作（服务端按阶段下发对应数组）；返回 verb 或 null */
function pool_action(u) {
	if (player === "Observer" || !view || !view.actions || !u)
		return null
	const acts = view.actions
	if (Array.isArray(acts.select_pool_unit) && acts.select_pool_unit.includes(u.id))
		return "select_pool_unit"
	if (Array.isArray(acts.select_air_pool) && acts.select_air_pool.includes(u.id))
		return "select_air_pool"
	if (Array.isArray(acts.rebuild_unit) && acts.rebuild_unit.includes(u.id))
		return "rebuild_unit"
	if (Array.isArray(acts.rebuild_air) && acts.rebuild_air.includes(u.id))
		return "rebuild_air"
	return null
}

/* 池算子点击：
 *   1) 该列未展开 → 先展开（不选中）
 *   2) 已展开 → 若可操作则发送对应动作，并收起 */
function on_pool_unit(evt, el) {
	const col_key = el.pool_column_key
	if (pool_focus_key !== col_key) {
		pool_focus_key = col_key
		render_pools()
		return
	}
	const verb = pool_action(el.u)
	if (verb) {
		// Costs are visible on the counter; rebuild is validated by the server
		// and can be undone. Native confirm dialogs block local browser testing.
		send_action(verb, el.u.id)
		pool_focus_key = null            // ★ 收起
		render_pools()
	}
}

/* 点空白处收起展开的池列（同区滚动区内的点击除外，见下） */
function blur_pool() {
	if (pool_focus_key !== null) {
		pool_focus_key = null
		render_pools()
	}
}

/* 展开列所在分区（.pb_body）内部的点击 → 保持展开：
 * 展开行超出分区宽度时会出现横向滚动条，若拖滚动条也收起，
 * 右侧算子就永远选不到。只有点击其他分区/区域才收起。 */
function pool_click_keep_open(target) {
	if (pool_focus_key === null || !target || !target.closest)
		return false
	const stk = pool_stacks[pool_focus_key]
	if (!stk || !stk.length || !stk[0].parentNode)
		return false
	const body = stk[0].parentNode.closest(".pb_body")
	return !!body && body.contains(target)
}

function on_mouse_unit(evt) {
	const is_touch = evt.type === "touchend"
	if (is_touch) {
		if (evt.changedTouches.length !== 1)
			return
		evt.preventDefault()
	} else if (evt.button !== 0) {
		return
	}
	evt.stopPropagation()
	const el = evt.currentTarget

	/* 海军 SW 盒算子（第 11 轮）：既非池也非格单位，点击暂不响应（M3 接管协同） */
	if (el.u && String(el.u.grid || "").slice(0, 4) === "BOX:")
		return

	/* 池单位分支（2026-10-10）：grid 不属于任何已知格 */
	if (el.u && !cell_of(el.u.grid)) {
		on_pool_unit(evt, el)
		return
	}

	const acts = (view && view.actions) || {}

	for (const verb of ["declare_battle", "resolve_battle", "advance", "redeploy", "patrol"]) {
		if (el.u && acts[verb]?.includes(el.u.grid)) {
			send_action(verb, el.u.grid)
			return
		}
	}

	/* 再点已选中算子 = 取消选中（转位→cancel / 移动→stop / 空军→stop_air），
	 * 避免重复 select 被服务端当无效动作 */
	if (view && el.u && view.sel === el.u.id) {
		if (Array.isArray(acts.cancel_setup))
			send_action("cancel_setup")
		else if (Array.isArray(acts.cancel_reselect))
			send_action("cancel_reselect")
		else if (acts.stop_naval)
			send_action("stop_naval")
		else if (Array.isArray(acts.stop_air))
			send_action("stop_air")
		else if (Array.isArray(acts.stop))
			send_action("stop")
		return
	}

	/* 初始配置环节：点场上本环节算子 = 转位选中（先展开堆叠；不经撤回池） */
	if (view && view.phase === "setup" && el.u &&
		Array.isArray(acts.setup_select) && acts.setup_select.includes(el.u.id)) {
		if (focus_stack(el.stk))
			send_action("setup_select", el.u.id)
		return
	}

	/* 目标格穿透：算子元素盖在目标格贴片上；选格态点其所在格 = 等同点贴片
	 * （基地算子尤其如此——它不是可动单位，但常占首都格） */
	if (view && el.u && view.sel && view.sel !== el.u.id) {
		const g = el.u.grid
		let v = null
		if (Array.isArray(acts.deploy) && acts.deploy.indexOf(g) >= 0)
			v = "deploy"
		else if (Array.isArray(acts.move) && acts.move.indexOf(g) >= 0)
			v = "move"
		else if (Array.isArray(acts.air_move) && acts.air_move.indexOf(g) >= 0)
			v = "air_move"
		if (Array.isArray(acts.naval_move) && acts.naval_move.includes(g)) v = "naval_move"
		if (v) {
			send_action(v, g)
			return
		}
	}

	/* 已有选中单位时，其他单位取消可交互；
	 * 例外：选中空军后点同格合并候选算子（下方 merge 分支）。 */
	if (view && view.sel && view.sel !== el.u.id &&
		!(view.actions && Array.isArray(view.actions.merge_air) &&
			el.u && view.actions.merge_air.includes(el.u.id)))
		return
	/* 多单位堆叠需先展开 */
	if (!focus_stack(el.stk) || !el.u)
		return
	/* 战斗阶段：承受损失（点击直接发送，非选中） */
	if (is_loss_unit(el.u))
		send_action("apply_loss", el.u.id)
	/* 22.12：拦截窗口选舰（拦截方 / 反拦截方） */
	else if (Array.isArray(acts.intercept_ship) && acts.intercept_ship.includes(el.u.id))
		send_action("intercept_ship", el.u.id)
	else if (Array.isArray(acts.counter_ship) && acts.counter_ship.includes(el.u.id))
		send_action("counter_ship", el.u.id)
	/* 移动阶段：选中单位（地面 select_unit / 空军 select_air / 本回合新部署 reselect_unit） */
	else if (is_selectable(el.u)) {
		let verb = el.u.unit_class === "air" ? "select_air" : "select_unit"
		if (el.u.unit_class === "naval") verb = "select_naval"
		if (view.phase === "redeployment") verb = "select_redeploy"
		if (Array.isArray(acts.reselect_unit) && acts.reselect_unit.includes(el.u.id))
			verb = "reselect_unit"
		send_action(verb, el.u.id)
	}
	/* 合并：已选空军时，点同格友军空军算子 = 合并（服务端校验候选） */
	else if (view && view.sel && view.sel !== el.u.id &&
		view.actions && Array.isArray(view.actions.merge_air) &&
		view.actions.merge_air.includes(el.u.id))
		send_action("merge_air", el.u.id)
	/* 其他阶段：留待后续补充 */
}

function bind_unit_click(el) {
	el.addEventListener("mousedown", on_mouse_unit)
	el.addEventListener("touchend", on_mouse_unit, { passive: false })
}

/* ---------- 9. 堆叠（沿用欧洲前线）---------- */
const NATION_LAYER = {
	/* AX 国家 */
	GE: 5, IT: 4, JP: 4, HU: 2, RO: 2, BU: 1, FI: 1,
	/* AL 国家（同一量纲 1~5，同侧比国籍、异侧由攻/防分层） */
	US: 5, UK: 5, FR: 3, SU: 5,
}
const TYPE_LAYER = {
	HQ: 13, THQ: 12, SHQ: 11, 要塞: 10, 空降: 9,
	装甲: 8, 机械化: 7, 骑兵: 6, 突击: 5,
	山地: 4, 陆战: 3, 步兵: 2, 卫戍: 1,
}
function label_layer(label) {
	if (!label || label === "无")
		return 0
	return /^\d+$/.test(label) ? 1 : 2
}
/* 本格交战信息：优先采用服务端下发 view.engagements[grid]。
 * 无下发时返回 null（不分层，仅按国籍/兵种/等级/番号排序）。 */
function engagement_order(elts) {
	const grid = elts.length && elts[0].u ? elts[0].u.grid : null
	if (grid && view && view.engagements && view.engagements[grid])
		return view.engagements[grid]
	return null
}
function compare_stack_units(a, b, eng) {
	const au = a.u, bu = b.u
	/* 0) 标记永远最上层，标记之间按 id 升序（小者上层） */
	const am = !!au.marker, bm = !!bu.marker
	if (am || bm) {
		if (am !== bm)
			return am ? 1 : -1
		const ai = parseInt(au.marker_id !== undefined ? au.marker_id : au.id, 10)
		const bi = parseInt(bu.marker_id !== undefined ? bu.marker_id : bu.id, 10)
		return bi - ai
	}
	/* 1) 交战格：原始攻方整体在守方之上 */
	if (eng) {
		const as = side_of(au), bs = side_of(bu)
		if (as !== bs) {
			if (as === eng.attacker)
				return 1
			if (bs === eng.attacker)
				return -1
		}
	}
	let d = (NATION_LAYER[au.nation] || 0) - (NATION_LAYER[bu.nation] || 0)
	if (d) return d
	d = (TYPE_LAYER[au.type] || 0) - (TYPE_LAYER[bu.type] || 0)
	if (d) return d
	d = (au.level_max || 0) - (bu.level_max || 0)
	if (d) return d
	d = label_layer(au.label) - label_layer(bu.label)
	if (d) return d
	if (label_layer(au.label) === 1 && label_layer(bu.label) === 1) {
		d = parseInt(au.label, 10) - parseInt(bu.label, 10)
		if (d) return -d
	}
	d = parseInt(au.id, 10) - parseInt(bu.id, 10)
	return -d
}

let stack_focus = null
let focus_box = null
const FOCUS_GAP = 6
const FOCUS_PAD = 10
const FOCUS_MINY = 40

function is_small_stack(stk) { return stk.length <= 1 }
function blur_stack() {
	stack_focus = null
	if (focus_box) { focus_box.remove(); focus_box = null }
	layout_all()
}
function focus_stack(stk) {
	if (stack_focus !== stk) {
		stack_focus = stk
		layout_all()
		return is_small_stack(stk)
	}
	return true
}
function layout_stack(stack, cx, cy) {
	if (!stack.length) return
	const n = stack.length
	const tight = n > STACK_TIGHT_AT
	const mid = !tight && n > STACK_MID_AT
	const dx = tight ? STACK_DX_TIGHT : (mid ? STACK_DX_MID : STACK_DX)
	const dy = tight ? STACK_DY_TIGHT : (mid ? STACK_DY_MID : STACK_DY)
	const dz = tight ? 1 : 3
	if (stack === stack_focus && is_small_stack(stack))
		stack_focus = null
	if (stack === stack_focus) {
		if (focus_box) { focus_box.remove(); focus_box = null }
		const step = unit_BOX + FOCUS_GAP
		let y = cy + unit_BOX / 2
		const h = (stack.length - 1) * step
		if (y - h < FOCUS_MINY)
			y = FOCUS_MINY + h
		let minx = cx - unit_BOX / 2, maxx = cx + unit_BOX / 2
		let miny = y - unit_BOX, maxy = y
		for (const elt of stack) {
			const ey = y - unit_BOX
			elt.style.left = Math.floor(cx - unit_BOX / 2) + "px"
			elt.style.top  = Math.floor(ey) + "px"
			elt.style.zIndex = 101
			miny = Math.min(miny, ey)
			maxy = Math.max(maxy, y)
			y -= step
		}
		focus_box = document.createElement("div")
		focus_box.id = "focus"
		stack[0].parentNode.appendChild(focus_box)
		focus_box.style.left   = (minx - FOCUS_PAD) + "px"
		focus_box.style.top    = (miny - FOCUS_PAD) + "px"
		focus_box.style.width  = (maxx - minx + FOCUS_PAD * 2) + "px"
		focus_box.style.height = (maxy - miny + FOCUS_PAD * 2) + "px"
		return
	}
	let z = 1
	let x = cx - unit_BOX / 2
	let y = cy - unit_BOX / 2
	for (const elt of stack) {
		elt.style.left = Math.floor(x) + "px"
		elt.style.top  = Math.floor(y) + "px"
		elt.style.zIndex = z
		z += dz; x += dx; y -= dy
	}
}
function layout_all() {
	if (focus_box) { focus_box.remove(); focus_box = null }
	for (const cell in stacks) {
		const c = cell_of(cell)
		if (!c) continue
		/* 地图格 x/y 即格心；面板格 x/y 为左上角 */
		const cx = c.w ? c.x + c.w / 2 : c.x
		const cy = c.h ? c.y + c.h / 2 : c.y
		layout_stack(stacks[cell], cx, cy)
	}
}

/* ---- 单位池渲染 ----
 * 未部署单位的 grid 为空；地图盒也属于已部署位置。
 * 组织：阵营侧 → 国籍 → 分块（每 15 枚一列）。
 * 列内布局：
 *   折叠：向右上偏移（每枚 +POOL_DX 右、-POOL_DY 上），顶层在右上角
 *   展开：水平并排（每枚 +unit_BOX），列宽随枚数增长
 * 点击折叠列 → 展开（pool_focus_key 记录）；点展开列中某枚 → 走选中流程 */
function set_country_pools_open(open) {
	const panel = document.getElementById("unit_pools")
	const button = document.getElementById("country_pools_button")
	if (!panel || !button) return
	panel.hidden = !open
	button.setAttribute("aria-expanded", String(open))
	button.textContent = open ? "返回地图" : "国家兵力"
	const map = document.querySelector("main")
	if (map) map.inert = open
}

function toggle_country_pools() {
	const panel = document.getElementById("unit_pools")
	if (panel) set_country_pools_open(panel.hidden)
}

const FORCE_POOL_CHARTS = {
	de: "GerESC.jpg", it: "ItalESC.jpg", uk: "BritESC.jpg", fr: "FraESC.jpg",
	ru: "Rus_ESC.jpg", us: "US_ESC.jpg", jp: "JapSC.jpg",
}
const POOL_FACTION_LABELS = { AX: "轴心", AW: "西盟", AS: "苏联", NEUTRAL: "中立" }
const FLEET_FACTOR_LABELS = {
	fastCapital: "快速主力舰", slowCapital: "慢速主力舰", cruiser: "巡洋舰",
	destroyer: "驱逐舰", fastCarrier: "快速航母",
}

// Align overlays with the supplied chart images, using percentages so they
// stay in place when the chart scales. Shipyard entries have no berth field.
const FORCE_POOL_SHEET_REGIONS = {
	de: { yard: [54, 31, 34, 12], setup: [40, 70, 48, 12], isolated: [11, 66, 27, 9], minor: [11, 75, 27, 8] },
	it: { yard: [12, 33, 75, 11], setup: [40, 68, 47, 24], isolated: [11, 66, 28, 12], minor: [11, 85, 28, 7] },
	uk: { yard: [54, 32, 34, 12], setup: [40, 65, 48, 19], isolated: [11, 57, 28, 18], minor: [11, 81, 28, 4] },
	fr: { yard: [12, 33, 75, 11], setup: [40, 69, 47, 20], isolated: [11, 66, 28, 12], minor: [11, 85, 28, 4.5] },
	ru: { yard: [12, 29, 75, 10], setup: [40, 68, 47, 15], isolated: [11, 64, 28, 10], minor: [11, 80, 28, 4] },
	us: { yard: [33, 33, 34, 11], setup: [40, 67, 47, 22], isolated: [11, 63, 28, 10], minor: [11, 79, 28, 10] },
	jp: { yard: [33, 33, 34, 11], setup: [40, 69, 47, 14], isolated: [11, 66, 28, 10], minor: [11, 81, 28, 4] },
}
const LIMITED_NAVAL_POOL_CODES = new Set(["sub", "asw"])

// [first season column %, top of the level-5 row %, regular row height %]
const SHIPYARD_GRIDS = {
	de: { Kiel: [60.6, 16.9, 5.45] },
	it: { Genoa: [18.2, 16.8, 5.47], Trieste: [60.6, 16.8, 5.47] },
	uk: { Glasgow: [60.6, 17, 5.41], Canada: [18.2, 17, 5.41, 2] },
	fr: { Lorient: [18.2, 16.8, 5.47], Marseille: [60.6, 16.8, 5.47] },
	ru: { Leningrad: [18.2, 17, 5.43], Sevastopol: [60.6, 17, 5.43] },
	us: { Atlantic: [39.3, 19.5, 5.41] },
	jp: { Tokyo: [39.3, 16.8, 5.41] },
}

/* 船坞图（27.72）：算子上点击的动词与鼠标提示。
 * 优先「续建」（1 建造点 + 3 BRP，下移一行，从 2 行下线即下水），
 * 其次 Launch 行的免费「下水」，最后是旧船厂表的 launch_naval。 */
function shipyard_counter_verb(ship) {
	if (ship.can_advance) return "advance_shipyard"
	if (ship.can_launch) return "launch_shipyard"
	if (view.actions?.launch_naval?.includes(ship.id)) return "launch_naval"
	return null
}

function shipyard_counter_label(ship, name) {
	if (!ship.chart)
		return name + " " + ship.cf + (ship.ready ? " · 可下水" : " · 在建（船厂表）")
	const row = ship.yard_row === "launch" ? "Launch 行" : ship.yard_row + " 行"
	const points = "建造点 " + ship.points_left + "/" + ship.yard_rate
	const hint = ship.can_advance ? " · 点击续建（1 点 + 3 BRP）"
		: ship.can_launch ? " · 点击下水（免费）"
		: ship.laid ? " · 本回合刚铺设，下回合起可续建"
		: ship.advanced ? " · 本回合已续建"
		: !ship.in_column ? " · 不在本季列"
		: " · 建造点或 BRP 不足"
	return name + " " + ship.cf + " · " + ship.season + " 列 " + row + " · " + points + hint
}

function shipyard_chart_slot(ship) {
	const docks = SHIPYARD_GRIDS[ship.nation] || {}
	const names = Object.keys(docks)
	const dock = ship.yard_port || (names.length === 1 ? names[0] : null)
	const grid = docks[dock]
	const season = TURN_SEASON_ROW[ship.launch_season]
	if (!grid || season === undefined) return null
	const [left, top, height, maxLevel = 5] = grid
	/* 船坞图条目带 yard_row（数字行或 "launch"）；旧船厂表条目只有 ready/yard_level。 */
	const level = ship.yard_row === "launch" ? "launch"
		: ship.yard_row != null ? ship.yard_row
		: ship.ready ? "launch" : (ship.yard_level || 2)
	if (level !== "launch" && (level > maxLevel || level < 2)) return null
	const row = level === "launch" ? maxLevel - 1 : maxLevel - level
	return { key: `${dock}:${ship.launch_season}:${level}`,
		left: left + 7.06 * season, top: top + height * row, width: 7.06, height }
}

function position_chart_cell(element, { left, top, width, height }) {
	Object.assign(element.style, { left: left + "%", top: top + "%", width: width + "%", height: height + "%" })
}

function render_force_pool_country_buttons(nations) {
	const nav = document.getElementById("force_pool_countries")
	const board = document.getElementById("force_pool_board")
	if (!nav || !board) return null
	const choices = nations.filter(([nation]) => Object.hasOwn(FORCE_POOL_CHARTS, nation))
	const selected = choices.some(([nation]) => nation === board.dataset.nation) ? board.dataset.nation : choices[0]?.[0]
	nav.replaceChildren()
	board.hidden = !selected
	if (!selected) {
		delete board.dataset.nation
		board.replaceChildren()
		return null
	}
	board.dataset.nation = selected
	for (const [nation] of choices) {
		const button = document.createElement("button")
		button.type = "button"
		button.dataset.nation = nation
		button.textContent = data.nations_by_code?.[nation]?.name || nation.toUpperCase()
		button.setAttribute("aria-pressed", String(nation === selected))
		button.addEventListener("click", () => {
			board.dataset.nation = nation
			render_pools()
		})
		nav.appendChild(button)
	}
	return selected
}

function fleet_factor_text(unit) {
	return Object.entries(unit.fleet_factors || {}).map(([type, count]) =>
		(FLEET_FACTOR_LABELS[type] || type) + " " + count).join("、")
}

/* TF 构成表：舰队编成只在这里显示（地图上只有 TF 算子）。 */
function fleet_composition_text(unit) {
	const ships = (unit.tf_ships || []).map(ship => ship.name + " " + ship.cf).join("、")
	const groups = []
	if (unit.tf_cruiser) groups.push("巡洋舰 " + unit.tf_cruiser)
	if (unit.tf_destroyer) groups.push("驱逐舰 " + unit.tf_destroyer)
	return [ships, groups.join("、")].filter(Boolean).join("、")
}

/* TF 构成算子：构成表与阵营构成图用同一批图像。
 *   具名舰 = 原印算子面（战力已印在面上）；CA/DD = 可变面 + 战力叠加。
 * 这些算子在图上只有「TF 所在格」这一处实体，所以点击 = 选中地图上的 TF 算子。 */
const FLEET_COUNTER_VERBS = ["setup_select", "select_naval", "select_redeploy", "reselect_unit", "select_unit"]
function fleet_counter_verb(unit) {
	const acts = view.actions || {}
	for (const verb of FLEET_COUNTER_VERBS)
		if (Array.isArray(acts[verb]) && acts[verb].includes(unit.id))
			return verb
	return null
}
function fleet_group_face(unit, code, strength) {
	const face = (data.naval_types || []).find(entry =>
		entry.nation === unit.nation && entry.type === code && entry.variable)
	if (!face)
		return null
	return get_face({ unit_class: "naval", id: unit.id + "-" + code, nation: unit.nation, file: face.file,
		nav_kind: face.nav_kind, cf_pos: face.cf_pos, level: strength }, strength, false)
}
function fleet_component_items(unit) {
	const out = []
	for (const ship of unit.tf_ships || [])
		out.push({ key: "s-" + ship.file, src: "images/NAVAL/" + ship.file, label: ship.name + " " + ship.cf })
	if (unit.tf_cruiser) {
		const src = fleet_group_face(unit, "ca", unit.tf_cruiser)
		if (src) out.push({ key: "ca", src, label: "巡洋舰 " + unit.tf_cruiser })
	}
	if (unit.tf_destroyer) {
		const src = fleet_group_face(unit, "dd", unit.tf_destroyer)
		if (src) out.push({ key: "dd", src, label: "驱逐舰 " + unit.tf_destroyer })
	}
	return out
}
/* TF 编成调整：具名舰与 CA/DD 战力都可拆分到新 TF，或转给同国另一支 TF
 *（同格随时；跨港在初设环节自由、换港阶段要源 TF 尚未用过本阶段活动）。
 * 面板只依据服务端给出的 split_ship/transfer_ship/split_factor/transfer_factor
 * 载荷，前端不重复判规则。 */
let shipyard_focus = null        // 船坞图里展开「其他选项」的格子 key
let ship_focus = null          // { fleet: <TF id>, key: "s-<file>" | "ca" | "dd" }
const is_ship_key = key => key.startsWith("s-")
function ship_split_payload(unit, ship) {
	return unit.id + ":" + ship.file
}
function ship_transfer_targets(unit, ship) {
	const list = (view.actions || {}).transfer_ship
	if (!Array.isArray(list))
		return []
	const out = []
	for (const payload of list) {
		const parts = payload.split(":")
		if (parts.length === 3 && parts[0] === unit.id && parts[1] !== unit.id && parts[2] === ship.file)
			out.push({ to: parts[1], payload })
	}
	return out
}
function factor_split_amounts(unit, factor) {
	const list = (view.actions || {}).split_factor
	if (!Array.isArray(list))
		return []
	const prefix = unit.id + ":" + factor + ":"
	const out = new Set()
	for (const payload of list)
		if (payload.startsWith(prefix))
			out.add(parseInt(payload.slice(prefix.length), 10))
	return [...out].filter(amount => amount > 0).sort((a, b) => b - a)
}
function factor_transfer_targets(unit, factor) {
	const list = (view.actions || {}).transfer_factor
	if (!Array.isArray(list))
		return []
	const byTarget = new Map()
	for (const payload of list) {
		const parts = payload.split(":")
		if (parts.length !== 4 || parts[0] !== unit.id || parts[2] !== factor)
			continue
		const amounts = byTarget.get(parts[1]) || []
		amounts.push(parseInt(parts[3], 10))
		byTarget.set(parts[1], amounts)
	}
	const out = []
	for (const [to, amounts] of byTarget)
		out.push({ to, amounts: amounts.sort((a, b) => b - a) })
	return out
}
function factor_can_reorg(unit, factor) {
	return factor_split_amounts(unit, factor).length > 0 || factor_transfer_targets(unit, factor).length > 0
}
function ship_can_reorg(unit, ship) {
	const acts = view.actions || {}
	return (Array.isArray(acts.split_ship) && acts.split_ship.includes(ship_split_payload(unit, ship))) ||
		ship_transfer_targets(unit, ship).length > 0
}
function fleet_label(id) {
	const target = (view.units || []).find(unit => unit.id === id)
	return target ? target.label : id
}
function cross_location(unit, id) {
	const target = (view.units || []).find(entry => entry.id === id)
	return !!target && target.grid !== unit.grid
}
function focus_component(unit, key) {
	ship_focus = ship_focus && ship_focus.fleet === unit.id && ship_focus.key === key ? null : { fleet: unit.id, key }
	render_pools()
}
/* 构成算子：在阵营 TF 构成图里，点构成算子 = 调整编成；点算子外的格子空白
 * 也打开这个 TF 的编成面板，只有格首那枚 TF 算子负责选中地图上的 TF。 */
function render_fleet_components(host, unit) {
	const verb = fleet_counter_verb(unit)
	for (const item of fleet_component_items(unit)) {
		const ship = is_ship_key(item.key) ? (unit.tf_ships || []).find(s => "s-" + s.file === item.key) : null
		const reorg = ship ? ship_can_reorg(unit, ship) : factor_can_reorg(unit, item.key)
		const clickable = reorg || !!verb
		const node = document.createElement(clickable ? "button" : "span")
		if (clickable)
			node.type = "button"
		node.className = "force_pool_counter tf_component"
		node.dataset.component = item.key
		const hint = reorg ? "（点击调整编成）" : (verb ? "（点击选中地图上的 TF）" : "")
		node.title = item.label + " · " + unit.label + hint
		const handle = evt => {
			if (evt && evt.stopPropagation) evt.stopPropagation()
			if (reorg) focus_component(unit, item.key)
			else send_action(verb, unit.id)
		}
		if (reorg && ship_focus && ship_focus.fleet === unit.id && ship_focus.key === item.key)
			node.classList.add("selected")
		if (clickable)
			node.addEventListener("click", handle)
		const img = document.createElement("img")
		img.src = item.src
		img.alt = item.label
		node.appendChild(img)
		host.appendChild(node)
	}
}

/* 点中具名舰/CA/DD 后的编成操作条：拆分为新 TF、转入同国其它 TF、取消。 */
function render_ship_actions(host, unit) {
	if (!ship_focus || ship_focus.fleet !== unit.id)
		return false
	const key = ship_focus.key
	const box = document.createElement("div")
	box.className = "tf_ship_actions"
	const label = document.createElement("span")
	label.className = "tf_ship_actions_label"
	box.appendChild(label)
	const button = (text, onClick) => {
		const node = document.createElement("button")
		node.type = "button"
		node.className = "tf_ship_action"
		node.textContent = text
		node.addEventListener("click", onClick)
		box.appendChild(node)
		return node
	}
	const amount_select = values => {
		const select = document.createElement("select")
		select.className = "tf_ship_amount"
		for (const value of values) {
			const option = document.createElement("option")
			option.value = String(value)
			option.textContent = String(value)
			select.appendChild(option)
		}
		if (values.length)
			select.value = String(values[0])
		box.appendChild(select)
		return select
	}
	if (is_ship_key(key)) {
		const ship = (unit.tf_ships || []).find(item => "s-" + item.file === key)
		if (!ship)
			return false
		label.textContent = `${ship.name} ${ship.cf} 战力：`
		const acts = view.actions || {}
		const split = ship_split_payload(unit, ship)
		if (Array.isArray(acts.split_ship) && acts.split_ship.includes(split))
			button("拆分为新 TF", () => { ship_focus = null; send_action("split_ship", split) })
		for (const target of ship_transfer_targets(unit, ship))
			button((cross_location(unit, target.to) ? "跨港转入 " : "转入 ") + fleet_label(target.to),
				() => { ship_focus = null; send_action("transfer_ship", target.payload) })
	} else {
		const factor = key
		const field = factor === "ca" ? "cruiser" : "destroyer"
		const strength = unit[factor === "ca" ? "tf_cruiser" : "tf_destroyer"]
		label.textContent = `${FLEET_FACTOR_LABELS[field] || factor} ${strength} 战力：`
		const splitAmounts = factor_split_amounts(unit, factor)
		if (splitAmounts.length) {
			const select = amount_select(splitAmounts)
			button("拆分为新 TF", () => {
				const value = unit.id + ":" + factor + ":" + select.value
				if (splitAmounts.indexOf(parseInt(select.value, 10)) < 0)
					return
				ship_focus = null
				send_action("split_factor", value)
			})
		}
		for (const target of factor_transfer_targets(unit, factor)) {
			const select = amount_select(target.amounts)
			button((cross_location(unit, target.to) ? "跨港转入 " : "转入 ") + fleet_label(target.to), () => {
				const value = unit.id + ":" + target.to + ":" + factor + ":" + select.value
				if (target.amounts.indexOf(parseInt(select.value, 10)) < 0)
					return
				ship_focus = null
				send_action("transfer_factor", value)
			})
		}
	}
	/* 图里只放构成算子；要找这支 TF 在地图哪儿，用面板里的这个按钮。 */
	const verb = fleet_counter_verb(unit)
	if (verb)
		button("选中地图上的 TF", () => { ship_focus = null; send_action(verb, unit.id) })
	button("取消", () => { ship_focus = null; render_pools() })
	host.appendChild(box)
	return true
}

const NAVAL_TRAY_CN = { dd: "驱逐舰", ca: "巡洋舰", sub: "潜艇", asub: "先进潜艇",
	asw: "反潜舰", cve: "护航航母", ntr: "运输船" }

/* 海军备用算子图册（27.7251）：兵力池表右边摆的就是「还没上板的舰算子」。
 * 具名舰每艘只有一枚（服务端已把在场/在图的剔掉），巡洋/驱逐/潜艇等是通用面，
 * 点算子直接下单：DD/CA/具名舰进船坞图（行与季节列由规则算），
 * SUB/ASW 等下单后在地图或 SW 盒子选落点。
 * 可用性完全取 view.actions.build_naval，不在前端重算合法性。 */
function render_build_tray(nation) {
	const tray = document.createElement("aside")
	tray.className = "build_tray"
	tray.dataset.nation = nation
	const title = document.createElement("h3")
	title.textContent = "海军备用算子图册"
	tray.appendChild(title)
	const note = document.createElement("p")
	note.className = "tray_note"
	note.textContent = "点算子上板：1 建造点 + 3 BRP。具名舰/巡洋舰/驱逐舰直接进船坞图；" +
		"潜艇、反潜、护航航母、运输船下单后在地图或 SW 盒子选落点。" +
		"在建舰的续建/下水请点船坞图上的算子。"
	tray.appendChild(note)
	const yards = (view.shipbuilding || []).filter(yard => yard.nation === nation)
	const yardLine = document.createElement("p")
	yardLine.className = "tray_yards"
	yardLine.textContent = yards.length
		? yards.map(yard => `${yard.port} ${yard.left}/${yard.rate} 点 · ${yard.used}/${yard.capacity} 位`).join(" ｜ ")
		: "本国暂无地图船坞港"
	tray.appendChild(yardLine)
	const offered = () => view.actions?.build_naval || []
	const building = view.phase === "construction" && view.turn_side === my_side()
	const block_reason = () => {
		if (!yards.length) return "本国暂无地图船坞港"
		if (!building) return "非本方建造阶段"
		if (!yards.some(yard => yard.left > 0)) return "建造点用完"
		if (!yards.some(yard => yard.left > 0 && yard.used < yard.capacity))
			return "船坞已满（" + yards.map(yard => `${yard.port} ${yard.used}/${yard.capacity}`).join("，") + "）"
		return "BRP 或国家建造限额不足"
	}
	const payload_for = (code, key) => {
		const hit = offered().find(arg => {
			const parts = String(arg).split(":")
			return parts[0] === nation && parts[1] === code && parts[2] === String(key)
		})
		return hit || ""
	}
	/* 一枚算子：图上那枚 counter face + 说明；点它 =
	 * 发送服务端已经给过的 build_naval 载荷。 */
	const counter_button = (code, key, label, face, hint) => {
		const button = document.createElement("button")
		button.type = "button"
		button.className = "tray_counter"
		button.dataset.code = code
		button.dataset.key = String(key)
		const img = document.createElement("img")
		img.className = "tray_face"
		img.src = face
		img.alt = label
		button.appendChild(img)
		const caption = document.createElement("span")
		caption.className = "tray_caption"
		caption.textContent = label
		button.appendChild(caption)
		button.addEventListener("click", () => {
			const payload = button.dataset.payload
			if (payload && !button.disabled) send_action("build_naval", payload)
		})
		button.refresh = () => {
			const payload = payload_for(code, key)
			button.dataset.payload = payload
			button.disabled = !payload
			const port = payload.split(":")[3]
			button.title = payload
				? `${label}：1 建造点 + 3 BRP → ${port || hint || "船坞图"}`
				: block_reason()
		}
		button.refresh()
		return button
	}
	const section = (kind, heading) => {
		const group = document.createElement("section")
		group.className = "tray_group"
		group.dataset.kind = kind
		const head = document.createElement("h4")
		head.textContent = heading
		group.appendChild(head)
		const sheet = document.createElement("div")
		sheet.className = "tray_sheet"
		group.appendChild(sheet)
		drawn++
		return { group, sheet }
	}
	let drawn = 0
	/* 1. 具名舰：备用图册里每艘一枚固定面（战力已印在算子上）。 */
	{
		const hulls = view.naval_reserve?.[nation] || []
		if (hulls.length) {
			const { group, sheet } = section("named", "具名舰")
			for (const hull of hulls) {
				sheet.appendChild(counter_button(hull.code, hull.name, hull.name,
					"images/NAVAL/" + hull.file))
			}
			tray.appendChild(group)
		}
	}
	/* 2. 通用舰种：战力可变，用 ± 调好后点算子。 */
	for (const type of (view.build || [])) {
		if (type.kind !== "naval" || type.nation !== nation || type.ship ||
			!(type.shipyard || type.producible))
			continue
		const step = type.cf_step || 1
		const max = Math.min(type.max || 10, 10)
		const min = Math.max(type.cf_min || 1, step)
		let chosen = min
		const { group, sheet } = section(type.code, NAVAL_TRAY_CN[type.code] || type.cn || type.code)
		const bar = document.createElement("div")
		bar.className = "tray_cfbar"
		const down = document.createElement("button")
		down.type = "button"
		down.className = "tray_step"
		down.textContent = "−"
		const value = document.createElement("span")
		value.className = "tray_cfval"
		const up = document.createElement("button")
		up.type = "button"
		up.className = "tray_step"
		up.textContent = "+"
		bar.appendChild(down)
		bar.appendChild(value)
		bar.appendChild(up)
		const draw = () => {
			value.textContent = String(chosen)
			down.disabled = chosen <= min
			up.disabled = chosen + step > max
			const unit = { ...type, unit_class: "naval", type_code: type.code, code: type.code,
				cf: chosen, level: chosen, id: "tray-" + nation + "-" + type.code }
			const button = counter_button(type.code, chosen,
				(NAVAL_TRAY_CN[type.code] || type.cn || type.code) + " " + chosen,
				get_face(unit, chosen, false),
				type.shipyard ? "进船坞图" : "下单后在地图/SW 盒选落点")
			sheet.replaceChildren(button)
		}
		down.addEventListener("click", () => {
			chosen = Math.max(min, chosen - step)
			draw()
		})
		up.addEventListener("click", () => {
			chosen = Math.min(max, chosen + step)
			draw()
		})
		draw()
		group.appendChild(bar)
		tray.appendChild(group)
	}
	if (!drawn) {
		note.textContent = "本国暂无可建造舰种。"
	}
	return tray
}

function render_force_pool_board(nation) {
	const board = document.getElementById("force_pool_board")
	const name = data.nations_by_code?.[nation]?.name || nation.toUpperCase()
	const file = "images/GLOBAL/" + FORCE_POOL_CHARTS[nation]
	const regions = FORCE_POOL_SHEET_REGIONS[nation]
	const acts = view.actions || {}
	const previous = board.children[1]?.children[0]?.children
	const expanded = new Set(Array.from(previous || []).flatMap(zone =>
		Array.from(zone.children[1]?.children || []).filter(item => item.open).map(item => item.dataset.stock)))
	const constructionOpen = board.children[2]?.open
	board.replaceChildren()
	board.hidden = false

	const bar = document.createElement("div")
	bar.className = "force_pool_board_bar"
	const heading = document.createElement("strong")
	heading.textContent = name + "兵力池"
	const deployedCount = (view.units || []).filter(unit => unit.nation === nation && unit.grid).length
	const deployed = document.createElement("span")
	deployed.textContent = "已部署 " + deployedCount + " 枚 · 见地图和地图盒"
	const original = document.createElement("a")
	original.href = file
	original.target = "_blank"
	original.rel = "noopener"
	original.textContent = "打开原图"
	bar.appendChild(heading)
	bar.appendChild(deployed)
	bar.appendChild(original)
	board.appendChild(bar)

	const stage = document.createElement("div")
	stage.className = "force_pool_stage"
	board.appendChild(stage)

	const sheet = document.createElement("div")
	sheet.className = "force_pool_sheet"
	const background = document.createElement("img")
	background.src = file
	background.alt = name + "兵力池图"
	sheet.appendChild(background)
	stage.appendChild(sheet)
	stage.appendChild(render_build_tray(nation))

	function zone(key, title, showLabel = false) {
		const box = document.createElement("section")
		box.className = "force_pool_zone"
		box.dataset.zone = key
		box.setAttribute("aria-label", title)
		const [left, top, width, height] = regions[key]
		position_chart_cell(box, { left, top, width, height })
		const label = document.createElement("h3")
		label.textContent = title
		label.hidden = !showLabel
		box.appendChild(label)
		const counters = document.createElement("div")
		counters.className = "force_pool_counters"
		box.appendChild(counters)
		sheet.appendChild(box)
		return counters
	}
	function place(target, unit, description, verb, visibleLabel = "") {
		const counter = document.createElement(verb ? "button" : "span")
		if (verb) {
			counter.type = "button"
			counter.addEventListener("click", () => send_action(verb, unit.id))
		}
		counter.className = "force_pool_counter"
		counter.dataset.unit = unit.id
		counter.title = description
		const image = document.createElement("img")
		image.src = get_face(unit, unit.level, false)
		image.alt = description
		counter.appendChild(image)
		if (visibleLabel) {
			const text = document.createElement("span")
			text.textContent = visibleLabel
			counter.appendChild(text)
		}
		target.appendChild(counter)
		return counter
	}

	/* 船坞图同一格可能有多艘（同港同季同行）：按「能动的在上」排，
	 * 画成一叠算子 + 右下角显示艘数，点最上面那枚。 */
	const yardGroups = new Map()
	let unassignedYard
	for (const ship of (view.shipyards || []).filter(ship => ship.nation === nation)) {
		const slot = shipyard_chart_slot(ship)
		const key = slot ? slot.key : "unassigned"
		if (!yardGroups.has(key)) yardGroups.set(key, { slot, ships: [] })
		yardGroups.get(key).ships.push(ship)
	}
	const yardOrder = (a, b) => {
		const ready = ship => (ship.can_advance || ship.can_launch) ? 1 : 0
		return (ready(a) - ready(b)) || ((b.cf || 0) - (a.cf || 0)) ||
			String(a.id).localeCompare(String(b.id))
	}
	for (const [key, group] of yardGroups) {
		let target
		if (group.slot) {
			const cell = document.createElement("div")
			cell.className = "chart_cell"
			cell.dataset.yardSlot = key
			position_chart_cell(cell, group.slot)
			if (group.ships.length > 1) {
				cell.className += " is_stack"
				cell.dataset.count = String(group.ships.length)
				const badge = document.createElement("span")
				badge.className = "chart_cell_count"
				badge.textContent = "×" + group.ships.length
				cell.appendChild(badge)
			}
			sheet.appendChild(cell)
			target = cell
		} else {
			unassignedYard ||= zone("yard", "未指定船坞的在建舰艇", true)
			target = unassignedYard
		}
		group.ships.sort(yardOrder)
		group.ships.forEach((ship, index) => {
			const def = (data.naval_types || []).find(type => type.file === ship.file)
			const name = ship.name || def?.ship || def?.cn || ship.code
			const label = shipyard_counter_label(ship, name)
			const unit = { ...ship, unit_class: "naval", type_code: ship.code, level: ship.cf }
			const counter = place(target, unit, label, shipyard_counter_verb(ship))
			if (group.ships.length > 1) {
				counter.style.zIndex = String(index + 1)
				counter.style.transform = `translate(${index * 7}%, ${index * 7}%)`
			}
		})
		/* 这一格的「其他选项」入口（加速/推迟/拆毁都在里面，含拒绝原因）。 */
		if (group.slot) {
			const more = document.createElement("button")
			more.type = "button"
			more.className = "chart_cell_more"
			more.textContent = "⋯"
			more.title = "这一格在建舰的其他选项（加速/推迟/拆毁）"
			more.dataset.yardSlot = key
			more.addEventListener("click", () => {
				const focusKey = nation + "|" + key
				shipyard_focus = shipyard_focus === focusKey ? null : focusKey
				render_pools()
			})
			target.appendChild(more)
		}
		if (shipyard_focus === nation + "|" + key) {
			stage.appendChild(render_shipyard_ops(key, group))
		}
	}

	return {
		allowed: zone("setup", "待建造算子"),
		isolated: zone("isolated", "断补消灭单位"),
		minor: zone("minor", "小国兵力池", nation === "de"),
		expanded, constructionOpen, place,
	}
}

/* 船坞图一格在建舰的其他选项（27.7272B 加速 / C 推迟 / E 拆毁）。
 * 按钮只下发服务端已给过的载荷；不可用时禁用并把服务端原因写在 title 里。 */
function render_shipyard_ops(key, group) {
	const box = document.createElement("section")
	box.className = "shipyard_ops"
	box.dataset.yardSlot = key
	const head = document.createElement("h4")
	const cells = String(key).split(":")
	head.textContent = `${cells[0]} · ${cells[1]} 列 · ${cells[2] === "launch" ? "Launch 行" : cells[2] + " 行"}`
	box.appendChild(head)
	const offered = verb => (view.actions?.[verb] || [])
	const paid = () => {
		const yard = (view.shipbuilding || []).find(entry => entry.port === cells[0])
		return yard ? ` · ${cells[0]} ${yard.left}/${yard.rate} 点` : ""
	}
	const row = ship => ship.yard_row === "launch" ? "Launch" : ship.yard_row + " 行"
	for (const ship of group.ships) {
		const def = (data.naval_types || []).find(type => type.file === ship.file)
		const name = ship.name || def?.ship || def?.cn || ship.code
		const line = document.createElement("div")
		line.className = "shipyard_ops_ship"
		line.dataset.unit = ship.id
		const title = document.createElement("strong")
		title.textContent = `${name} ${ship.cf} 战力 · ${ship.season} 列 ${row(ship)}${paid()}`
		title.title = shipyard_counter_label(ship, name)
		line.appendChild(title)
		const verbs = document.createElement("div")
		verbs.className = "shipyard_ops_verbs"
		const add = (verb, arg, label, enabled, reason) => {
			const button = document.createElement("button")
			button.type = "button"
			button.className = "shipyard_ops_verb"
			button.dataset.verb = verb
			button.dataset.arg = arg
			button.textContent = label
			button.disabled = !enabled
			button.title = enabled ? label : (reason || label)
			button.addEventListener("click", () => {
				if (!button.disabled) send_action(verb, arg)
			})
			verbs.appendChild(button)
			return button
		}
		add("advance_shipyard", ship.id, "续建（1 点 + 3 BRP）", ship.can_advance,
			ship.advance_reason || "本回合不能续建")
		add("accel_shipyard", ship.id, `加速一列（1 点 + ${ship.accel_brp || 6} BRP）`,
			ship.can_accel && offered("accel_shipyard").includes(ship.id),
			ship.accel_reason || "不能加速")
		add("accel_shipyard", ship.id + ":two", `加速两列（1 点 + ${ship.accel_two_brp || 9} BRP）`,
			ship.can_accel_two && offered("accel_shipyard").includes(ship.id + ":two"),
			ship.accel_two_reason || "不能加速两列")
		add("defer_shipyard", ship.id, "推迟一列（免费）",
			ship.can_defer && offered("defer_shipyard").includes(ship.id),
			ship.defer_reason || "不能推迟")
		add("scuttle_shipyard", ship.id, "拆毁",
			ship.can_scuttle && offered("scuttle_shipyard").includes(ship.id),
			ship.scuttle_reason || "不能拆毁")
		line.appendChild(verbs)
		box.appendChild(line)
	}
	const close = document.createElement("button")
	close.type = "button"
	close.className = "shipyard_ops_close"
	close.textContent = "关闭"
	close.addEventListener("click", () => {
		shipyard_focus = null
		render_pools()
	})
	box.appendChild(close)
	return box
}

function show_empty_pool(target, message) {
	if (target.children.length) return
	const status = document.createElement("p")
	status.className = "force_pool_empty"
	status.textContent = message
	target.appendChild(status)
}

function render_allowable_builds(chart, nation, units, scheduled, builds, fill_counters) {
	const aircraft = new Map()
	for (const unit of [...units, ...scheduled]) {
		if (unit.unit_class !== "air") continue
		if (!aircraft.has(unit.type_code)) aircraft.set(unit.type_code, [])
		aircraft.get(unit.type_code).push(unit)
	}
	for (const entry of builds) {
		if (!Number.isFinite(entry.cap) || entry.cap <= 0 || entry.unlimited || entry.tech)
			continue
		if (entry.kind === "air" && entry.producible && !aircraft.has(entry.code))
			aircraft.set(entry.code, [])
		if (entry.kind === "naval" && LIMITED_NAVAL_POOL_CODES.has(entry.code)) {
			const unit = { ...entry, id: "stock-" + nation + "-" + entry.code,
				unit_class: "naval", type_code: entry.code, cf: entry.cap, level: entry.cap }
			chart.place(chart.allowed, unit, entry.cn + " " + entry.cap, null, String(entry.cap))
		}
	}

	fill_counters(chart.allowed, nation, "wait", units.filter(unit => unit.unit_class !== "air"))
	for (const unit of scheduled) {
		if (unit.unit_class === "air") continue
		const verb = view.actions?.build_opening_ground?.includes(unit.id) ? "build_opening_ground" : null
		const label = unit.build_cost == null ? unit.label : unit.label + " · 建造需 " + unit.build_cost + " BRP"
		chart.place(chart.allowed, unit, label, verb)
	}

	const actualIds = new Set(units.map(unit => unit.id))
	for (const [code, group] of aircraft) {
		const entry = builds.find(item => item.kind === "air" && item.code === code)
		const actual = group.filter(unit => actualIds.has(unit.id))
		const poolStock = actual.reduce((sum, unit) => sum + (unit.destroyed ? 0 : unit.level), 0)
		const scheduledStock = group.reduce((sum, unit) => sum + (actualIds.has(unit.id) ? 0 : unit.level), 0)
		const buildStock = entry?.producible && !entry.tech && !entry.unlimited ? entry.cap || 0 : 0
		// Scheduled allowance can already be part of the remaining construction cap.
		const count = poolStock + Math.max(scheduledStock, buildStock)
		if (!count) {
			fill_counters(chart.allowed, nation, "rebuild-" + code, actual.filter(pool_action))
			continue
		}

		let target = chart.allowed
		if (actual.length) {
			const details = document.createElement("details")
			details.className = "force_pool_air_stock"
			details.dataset.stock = nation + ":" + code
			details.open = chart.expanded.has(details.dataset.stock)
			target = document.createElement("summary")
			details.appendChild(target)
			fill_counters(details, nation, "air-" + code, actual)
			chart.allowed.appendChild(details)
		}
		const sample = group[0]
		const def = data.air_types?.find(item => item.nation === nation && item.code === code)
		const unit = {
			...sample, id: "stock-" + nation + "-" + code, nation, unit_class: "air",
			type_code: code, level: count, fixed_face: sample?.fixed_face || entry?.file,
			speed: sample?.speed ?? entry?.speed, strategic: sample?.strategic ?? def?.strategic,
			embedded: sample?.embedded ?? def?.embedded,
		}
		const label = sample?.type || sample?.label || entry?.cn || code
		chart.place(target, unit, label + " " + count, null, String(count))
	}
}

function render_release_track() {
	const track = document.getElementById("pool_release_track")
	const host = document.getElementById("pool_release_cells")
	if (!track || !host) return
	host.replaceChildren()
	const dated = (view.pool_schedule || []).filter(unit => !unit.grid && Number.isInteger(unit.release_turn) &&
		unit.release_turn > 0 && unit.release_turn > (view.pool_turn ?? view.turn))
	const turns = [...new Set(dated.map(unit => unit.release_turn))].sort((a, b) => a - b)
	track.hidden = turns.length === 0
	for (const turn of turns) {
		const box = document.createElement("section")
		box.dataset.turn = String(turn)
		const heading = document.createElement("h3")
		const seasons = ["春", "夏", "秋", "冬"]
		heading.textContent = `${1939 + Math.floor((turn + 2) / 4)} 年${seasons[(turn + 2) % 4]}`
		box.appendChild(heading)
		for (const unit of dated.filter(entry => entry.release_turn === turn)) {
			const image = document.createElement("img")
			image.src = get_face(unit, unit.level, false)
			image.width = 34
			image.alt = unit.label
			image.title = (unit.source === "mobilization" ? "动员 · " : "") + unit.label
			box.appendChild(image)
		}
		host.appendChild(box)
	}
}

/* 构成图里的一个 TF 格：构成算子可点开编成面板；格子空白处 = 选中地图上的 TF。
 * 没有构成明细的 TF（舰队初设草案）保留 TF 算子 + 战力分项。 */
function build_fleet_cell(fleet) {
	const cell = document.createElement("div")
	cell.className = "chart_cell"
	cell.dataset.fleet = fleet.id
	cell.title = [fleet.label, fleet_factor_text(fleet), fleet_composition_text(fleet)]
		.filter(Boolean).join("｜")
	const verb = fleet_counter_verb(fleet)
	const reorg_key = fleet_component_items(fleet).map(item => item.key).find(key => {
		const ship = is_ship_key(key) ? (fleet.tf_ships || []).find(s => "s-" + s.file === key) : null
		return ship ? ship_can_reorg(fleet, ship) : factor_can_reorg(fleet, key)
	})
	/* 窗口内点格子就地开编成面板（免得点到算子外就误选中地图）；窗口外退化为选中地图 TF。
	 * 格子只放构成算子，选中地图 TF 走面板里的「选中地图上的 TF」按钮。 */
	if (verb && !reorg_key)
		cell.addEventListener("click", () => send_action(verb, fleet.id))
	if (reorg_key)
		cell.addEventListener("click", () => focus_component(fleet, reorg_key))
	if (fleet_component_items(fleet).length) {
		render_fleet_components(cell, fleet)
		return cell
	}
	const title = document.createElement(verb ? "button" : "span")
	title.className = "force_pool_counter tf_chart_marker"
	if (title.tagName === "BUTTON") {
		title.type = "button"
		title.addEventListener("click", evt => {
			if (evt && evt.stopPropagation) evt.stopPropagation()
			send_action(verb, fleet.id)
		})
	}
	const faceImage = document.createElement("img")
	faceImage.src = get_face(fleet, fleet.level, false)
	faceImage.alt = fleet.label
	title.appendChild(faceImage)
	cell.appendChild(title)
	for (const [type, strength] of Object.entries(fleet.fleet_factors || {})) {
		const counter = document.createElement("span")
		counter.className = "tf_factor_counter"
		counter.textContent = `${FLEET_FACTOR_LABELS[type] || type} ${strength}`
		const code = { cruiser: "ca", destroyer: "dd" }[type]
		const face = code && data.naval_types.find(entry => entry.nation === fleet.nation && entry.type === code && entry.variable)
		if (face) {
			const img = document.createElement("img")
			img.src = get_face({ unit_class: "naval", id: fleet.id + "-" + code, nation: fleet.nation,
				file: face.file, nav_kind: face.nav_kind, cf_pos: face.cf_pos, level: strength }, strength, false)
			img.alt = ""
			counter.appendChild(img)
		}
		cell.appendChild(counter)
	}
	return cell
}

function render_tf_status_sheets(fleets) {
	const host = document.getElementById("fleet_status_sheets")
	const displayed = new Set()
	if (!host) return displayed
	const hasExistingCharts = host.children.length > 0
	const expanded = new Set(Array.from(host.children).filter(section => section.open).map(section => section.dataset.chart))
	host.replaceChildren()
	for (const [side, title, file] of [["AX", "欧洲轴心构成图", "EAXN60.jpg"], ["AW", "西盟欧洲构成图", "WAEN60.jpg"]]) {
		const members = fleets.filter(unit => side_of(unit) === side)
		if (!members.length) continue
		const section = document.createElement("details")
		section.dataset.chart = side
		section.open = hasExistingCharts ? expanded.has(side) : side === view.turn_side
		const summary = document.createElement("summary")
		summary.textContent = title
		section.appendChild(summary)
		const sheet = document.createElement("div")
		sheet.className = "fleet_status_sheet"
		const image = document.createElement("img")
		image.src = "images/GLOBAL/" + file
		image.alt = title
		image.loading = "lazy"
		sheet.appendChild(image)
		const columns = side === "AX" ? [members.filter(unit => unit.nation === "de"), members.filter(unit => unit.nation === "it")] :
			[members.slice(0, 7), members.slice(7)]
		const placed = new Set()
		for (const [column, list] of columns.entries()) {
			for (const [row, fleet] of list.slice(0, side === "AX" ? 4 : 6 + (column === 0 ? 1 : 0)).entries()) {
				const cell = build_fleet_cell(fleet)
				position_chart_cell(cell, { left: 6 + column * 49, top: (side === "AX" ? 12 : 11.6) + row * (side === "AX" ? 13.2 : 13.1), width: 40, height: 9 })
				sheet.appendChild(cell)
				placed.add(fleet.id)
			}
		}
		section.appendChild(sheet)
		/* 构成图只有固定格数：拆出来的额外 TF 排在图下方，仍然带同一套编成操作。
		 * 这两块放在 .fleet_status_sheet 之外，避免撑高图板、让 % 定位的格子错位。 */
		const overflow = members.filter(fleet => !placed.has(fleet.id))
		if (overflow.length) {
			const box = document.createElement("div")
			box.className = "tf_chart_overflow"
			const heading = document.createElement("p")
			heading.className = "tf_chart_overflow_title"
			heading.textContent = "构成图外的 TF（新编成）"
			box.appendChild(heading)
			for (const fleet of overflow) {
				box.appendChild(build_fleet_cell(fleet))
				placed.add(fleet.id)
			}
			section.appendChild(box)
		}
		/* 编成操作条：焦点 TF 的拆分/转入面板就挂在构成图下面。 */
		const actions = document.createElement("div")
		actions.className = "tf_chart_actions"
		section.appendChild(actions)
		const focused = members.find(fleet => ship_focus && ship_focus.fleet === fleet.id)
		if (focused)
			render_ship_actions(actions, focused)
		host.appendChild(section)
		for (const fleet of members) displayed.add(fleet.id)
	}
	/* 苏联/中立没有印刷构成图：用同样的格子排一块「其它阵营」，不丢任何 TF。 */
	const rest = fleets.filter(unit => !displayed.has(unit.id))
	if (rest.length) {
		const section = document.createElement("details")
		section.dataset.chart = "OTHER"
		section.open = hasExistingCharts ? expanded.has("OTHER") : view.turn_side === "AS"
		const summary = document.createElement("summary")
		summary.textContent = "苏联/中立构成（无印刷图）"
		section.appendChild(summary)
		const box = document.createElement("div")
		box.className = "tf_chart_overflow"
		for (const fleet of rest) {
			box.appendChild(build_fleet_cell(fleet))
			displayed.add(fleet.id)
		}
		section.appendChild(box)
		const actions = document.createElement("div")
		actions.className = "tf_chart_actions"
		section.appendChild(actions)
		const focused = rest.find(fleet => ship_focus && ship_focus.fleet === fleet.id)
		if (focused)
			render_ship_actions(actions, focused)
		host.appendChild(section)
	}
	return displayed
}

/* TF 构成只剩构成图：具名舰/战力明细写在每格的提示（title）里，不再单独列表。 */
function render_fleet_composition() {
	const host = document.getElementById("fleet_status_sheets")
	if (!host) return
	const fleets = (view.units || []).filter(unit => unit.task_force)
	const shown = render_tf_status_sheets(fleets)
	if (!fleets.length) {
		ship_focus = null
		host.textContent = "本局暂无 TF"
		return
	}
	if (ship_focus && !shown.has(ship_focus.fleet))
		ship_focus = null
}

function render_minor_builds(builds, can_build) {
	const host = document.getElementById("minor_builds")
	if (!host) return
	const expanded = new Set(Array.from(host.children).filter(group => group.open).map(group => group.dataset.faction))
	host.replaceChildren()
	for (const [side, name] of Object.entries(POOL_FACTION_LABELS)) {
		const entries = builds.filter(t => !Object.hasOwn(FORCE_POOL_CHARTS, t.nation) &&
			(t.side || side_of(t)) === side)
		if (!entries.length) continue
		const group = document.createElement("details")
		group.className = "pool_big"
		group.dataset.faction = side
		group.open = expanded.has(side)
		const label = document.createElement("summary")
		label.textContent = name + "小国 · 待建造（" + entries.length + " 项）"
		group.appendChild(label)
		for (const entry of entries) render_build_row(group, entry, side, can_build)
		host.appendChild(group)
	}
	host.hidden = host.children.length === 0
}

function render_chart_construction(entries, faction, can_build, open) {
	if (!entries.length) return
	const details = document.createElement("details")
	details.className = "force_pool_construction pool_big"
	details.open = !!open
	const label = document.createElement("summary")
	label.textContent = "建造操作"
	details.appendChild(label)
	for (const entry of entries) render_build_row(details, entry, faction, can_build)
	document.getElementById("force_pool_board").appendChild(details)
}

function render_pools() {
	if (!view || !view.units) return

	/* 分桶：side|nation|zone → 单位数组
	 *   wait    兵力池（待部署 + 阵亡待重建，重建灰显）
	 *   starved 无补给消灭小区域（本回合重建双倍费用） */
	const buckets = {}
	const scheduled = (view.pool_schedule || []).filter(unit => !unit.grid)
	const scheduledIds = new Set(scheduled.filter(unit => unit.release_turn > (view.pool_turn ?? view.turn)).map(unit => unit.id))
	for (const u of view.units || []) {
		if (u.grid || (!u.destroyed && scheduledIds.has(u.id)))
			continue
		if (u.unit_class === "naval" && !LIMITED_NAVAL_POOL_CODES.has(u.type_code))
			continue
		const f = side_of(u)
		const zone = (u.destroyed && u.starved) ? "starved" : "wait"
		const key = f + "|" + u.nation + "|" + zone
		if (!buckets[key])
			buckets[key] = []
		buckets[key].push(u)
	}

	for (const key in buckets) {
		buckets[key].sort((a, b) => pool_order(a) - pool_order(b))
	}
	function pool_order(u) {
		/* 地面在前、空军在后；活算子在前、待重建在后 */
		return (u.unit_class === "air" ? 20000 : 0) +
			(u.destroyed ? 10000 : 0) + (u.entry || 0)
	}

	const seen = new Set()
	function fill_counters(body, nation, zone, units) {
		if (!units?.length) return
		const faction = side_of({ nation })
		const row = document.createElement("div")
		row.className = "pool_nation"
		body.appendChild(row)
		for (let i = 0; i < units.length; i += POOL_STACK_MAX) {
			const key = faction + "|" + nation + "|" + zone + "|" + (i / POOL_STACK_MAX)
			const column = document.createElement("div")
			column.className = "pool_column"
			column.dataset.faction = faction
			column.dataset.nation = nation
			column.dataset.key = key
			row.appendChild(column)
			layout_pool_column(column, units.slice(i, i + POOL_STACK_MAX), key, seen)
		}
	}
	const faction_order = ["AX", "AW", "AS", "NEUTRAL"]
	const country_pool = document.getElementById("country_pools")
	if (country_pool) {
		country_pool.replaceChildren()
		const builds = (view.build || []).filter(t => t.producible || t.shipyard)
		const construction = builds.filter(t => {
			const offered = view.actions?.[t.kind === "naval" ? "build_naval" : "build_air"] || []
			return offered.some(arg => arg.startsWith(t.nation + ":" + t.code + ":"))
		})
		const ships = view.shipyards || []
		const liveIds = new Set(view.units.map(unit => unit.id))
		const released = scheduled.filter(unit => unit.release_turn <= (view.pool_turn ?? view.turn) && !liveIds.has(unit.id) &&
			(unit.unit_class !== "naval" || LIMITED_NAVAL_POOL_CODES.has(unit.type_code)))
		const nations = new Map()
		for (const nation of Object.keys(view.national_brp || {}))
			nations.set(nation, side_of({ nation }))
		for (const entry of [...builds, ...ships, ...released])
			nations.set(entry.nation, entry.side || side_of(entry))
		for (const key of Object.keys(buckets)) {
			const [faction, nation] = key.split("|")
			nations.set(nation, faction)
		}
		const sorted = [...nations].sort(([a, sa], [b, sb]) =>
			faction_order.indexOf(sa) - faction_order.indexOf(sb) || a.localeCompare(b))
		const can_build = view.turn_side === my_side() &&
			["movement", "construction"].includes(view.phase)
		const chartNation = render_force_pool_country_buttons(sorted)
		const covered = new Set(sorted.filter(([nation]) => Object.hasOwn(FORCE_POOL_CHARTS, nation))
			.map(([, faction]) => faction))
		render_minor_builds(construction, can_build)
		for (const [nation, faction] of sorted) {
			const hasChart = Object.hasOwn(FORCE_POOL_CHARTS, nation)
			if (hasChart && nation !== chartNation) continue
			const wait = buckets[faction + "|" + nation + "|wait"] || []
			const isolated = buckets[faction + "|" + nation + "|starved"] || []
			const ship_list = ships.filter(ship => ship.nation === nation)
			if (hasChart) {
				const chart = render_force_pool_board(nation)
				render_allowable_builds(chart, nation, wait, released.filter(unit => unit.nation === nation),
					builds.filter(entry => entry.nation === nation), fill_counters)
				fill_counters(chart.isolated, nation, "starved", isolated)
				for (const [minor, side] of sorted) {
					if (side !== faction || Object.hasOwn(FORCE_POOL_CHARTS, minor)) continue
					render_allowable_builds({ ...chart, allowed: chart.minor }, minor,
						buckets[side + "|" + minor + "|wait"] || [], released.filter(unit => unit.nation === minor),
						builds.filter(entry => entry.nation === minor), fill_counters)
					fill_counters(chart.isolated, minor, "starved", buckets[side + "|" + minor + "|starved"])
				}
				const fallUnconfigured = view.turn === 0 && !scheduled.some(unit => unit.nation === nation && unit.release_turn === 0)
				show_empty_pool(chart.allowed, fallUnconfigured ? "本局暂无可建库存，1939 秋待建清单未录入。" : "暂无可建库存")
				show_empty_pool(chart.isolated, "暂无断补战损")
				show_empty_pool(chart.minor, "暂无小国库存")
				/* 海军建造已由右侧建造托盘接管（27.7251），这里只放空军/地面的数量输入。 */
				render_chart_construction(construction.filter(entry => entry.nation === nation && entry.kind !== "naval"),
					faction, can_build, chart.constructionOpen)
				continue
			}
			const inChart = covered.has(faction)
			if (!ship_list.length && (inChart || (!wait.length && !isolated.length))) continue
			const card = document.createElement("article")
			card.className = "country_pool pool_big"
			card.dataset.nation = nation
			card.dataset.faction = faction
			const heading = document.createElement("h2")
			heading.textContent = data.nations_by_code?.[nation]?.name || nation.toUpperCase()
			card.appendChild(heading)
			country_pool.appendChild(card)

			function section(title, role) {
				const heading = document.createElement("h3")
				heading.textContent = title
				const body = document.createElement("div")
				body.className = "pb_body " + role + "_body"
				body.dataset.pool = role
				card.appendChild(heading)
				card.appendChild(body)
				return body
			}
			if (ship_list.length) {
				const ship_body = section("Shipyard · 船厂", "shipyard")
				for (const ship of ship_list) render_shipyard_row(ship_body, ship)
			}
			if (!inChart && wait.length)
				fill_counters(section("Force Pool · 待部署／重建", "force"), nation, "wait", wait)
			if (!inChart && isolated.length)
				fill_counters(section("断补消灭单位", "isolated"), nation, "starved", isolated)
		}
	}

	render_fleet_composition()
	render_release_track()
	render_naval_pool(seen)

	for (const id in pool_elts) {
		if (!seen.has(id)) {
			pool_elts[id].remove()
			delete pool_elts[id]
		}
	}
}

function render_build_row(sec, t, faction, can_build) {
	const naval = t.kind === "naval"      /* 第 11 轮：海军建造行 */
	const shipyard = naval && t.shipyard /* 第 12 轮：DD/CA → 船厂表铺设 */
	const row = document.createElement("div")
	row.className = "shop_row"
	row.dataset.nation = t.nation
	const im = document.createElement("img")
	im.className = "shop_face"
	im.src = (naval ? "images/NAVAL/" : "counters/") + t.file
	im.alt = ""
	const nm = document.createElement("span")
	nm.className = "shop_name"
	nm.textContent = t.cn + "（" + t.nation + "）" + (t.tech ? "（需科研）" : "")
	const stat = document.createElement("span")
	stat.className = "build_stat"
	stat.textContent = naval
		? "在场 " + t.onmap + (shipyard ? "｜船厂表建造" : t.unlimited ? "｜备用无限" : "｜可造 " + t.cap) +
			"｜" + (view.ruleset === "a3r" && t.code === "strb" ? "3 BRP/2战力（奇数向上取整）" : t.cost_per_cf + " BRP/战力")
		: "场" + t.onmap + " 池" + t.inpool + " 孤" + t.isolated +
			"/总" + t.total + "｜可造 " + t.cap + "｜" + (t.points_per_cf || 3) + "点/战力"
	const inp = document.createElement("input")
	inp.type = "number"
	inp.min = String(t.cf_step || 1)
	inp.max = String(t.max || 1)
	inp.step = String(t.cf_step || 1)      /* CA 步长 2：只可偶数 */
	inp.value = String(shipyard ? (t.cf_step === 2 ? 2 : 1)
		: Math.min(5, t.max || 1))
	const usable = can_build && faction === view.turn_side &&
		(t.producible || t.shipyard) && !t.tech && (t.unlimited || t.cap >= 1)
	inp.disabled = !usable
	const cost = document.createElement("span")
	cost.className = "shop_cost"
	const btn = document.createElement("button")
	btn.className = "shop_buy"
	btn.textContent = shipyard ? "入船厂" : "制造"
	btn.disabled = !usable
	const upd = () => {
		const cf = Number(inp.value)
		const verb = naval ? "build_naval" : "build_air"
		const offered = view.actions?.[verb] || []
		btn.disabled = !usable || !offered.includes(t.nation + ":" + t.code + ":" + cf)
		const valid = Number.isInteger(cf) && cf >= 1 && cf <= t.max && cf % (t.cf_step || 1) === 0
		const balance = view.national_brp ? (view.national_brp[t.nation] ?? 0) : (view.brp?.[faction] ?? 0)
		const total = t.cost_by_cf?.[cf] ?? cf * t.cost_per_cf
		cost.textContent = valid ? total + " BRP · " +
			(total <= balance ? "购买后余 " + (balance - total) : "余额不足，差 " + (total - balance)) :
			"请选择有效战力数"
	}
	inp.addEventListener("input", upd)
	upd()
	btn.addEventListener("click", () => {
		const cf = parseInt(inp.value, 10)
		if (!btn.disabled && cf >= 1 && cf <= (t.max || 0))
			send_action(naval ? "build_naval" : "build_air",
				t.nation + ":" + t.code + ":" + cf)
	})
	row.appendChild(im)
	row.appendChild(nm)
	row.appendChild(stat)
	row.appendChild(inp)
	row.appendChild(cost)
	row.appendChild(btn)
	sec.appendChild(row)
}

function render_shipyard_row(ship_body, s) {
	const launch_ids = view.actions?.launch_naval || []
	const navdef = (data.naval_types || []).find(x => x.file === s.file)
	const row = document.createElement("div")
	row.className = "shop_row"
	row.dataset.shipyard = s.id
	const im = document.createElement("img")
	im.className = "shop_face"
	im.src = get_face({
		unit_class: "naval", id: s.id, nation: s.nation,
		type_code: s.code, level: s.cf, file: s.file,
		nav_kind: s.nav_kind, cf_pos: s.cf_pos, embedded: s.embedded,
	})
	im.alt = ""
	const nm = document.createElement("span")
	nm.className = "shop_name"
	nm.textContent = ((navdef && navdef.cn) || s.code) +
		"（" + s.nation + "）" + s.cf + " 战力"
	const st = document.createElement("span")
	st.className = "build_stat"
	st.textContent = shipyard_status_text(s)
	const actions = document.createElement("span")
	actions.className = "shop_actions"
	if (s.chart) {
		const advance = document.createElement("button")
		advance.className = "shop_buy"
		advance.dataset.verb = "advance_shipyard"
		advance.textContent = "续建"
		advance.disabled = !s.can_advance
		advance.addEventListener("click", () => send_action("advance_shipyard", s.id))
		const launch = document.createElement("button")
		launch.className = "shop_buy"
		launch.dataset.verb = "launch_shipyard"
		launch.textContent = "下水"
		launch.disabled = !s.can_launch
		launch.addEventListener("click", () => send_action("launch_shipyard", s.id))
		actions.append(advance, launch)
	} else {
		const btn = document.createElement("button")
		btn.className = "shop_buy"
		btn.dataset.verb = "launch_naval"
		btn.textContent = "下水"
		btn.disabled = !(view.turn_side === my_side() &&
			["movement", "construction"].includes(view.phase) && launch_ids.includes(s.id))
		btn.addEventListener("click", () => send_action("launch_naval", s.id))
		actions.appendChild(btn)
	}
	row.appendChild(im)
	row.appendChild(nm)
	row.appendChild(st)
	row.appendChild(actions)
	ship_body.appendChild(row)
}

/* 船坞表一行右侧状态：季节列 / 行 / 建造点 / 为什么不能操作。 */
function shipyard_status_text(s) {
	if (!s.chart)
		return "铺设回合 " + s.turn + "｜" +
			(s.ready ? "可下水（船厂港落位）" : "建造中（下回合起可下水）")
	const row = s.yard_row === "launch" ? "Launch" : s.yard_row + " 行"
	const when = s.can_advance ? "本季可续建"
		: s.can_launch ? "本季可下水（免费）"
		: s.advanced ? "本回合已续建"
		: !s.in_column ? "不在本季列（" + view.turn_season + "）"
		: s.points_left <= 0 ? "本季建造点已用完"
		: "BRP 或建造限额不足"
	return s.yard_port + "｜" + s.season + " 列 " + row + "｜建造点 " + s.points_left + "/" + s.yard_rate + "｜" + when
}

/* 海军备用池：数据 = units.js 的 naval_types（images/NAVAL 清单）。
 * 展示为底图原样（第 11 轮 A 类两小类的战力面在建造落图后由
 * make_face_naval 合成；池内条目无战力 → raw）。
 * 堆叠规则同待部署池（列 = 国籍+人型，点击展开/收起）；算子暂无任何动作，
 * 点击只负责展开，选中流程不会触发（pool_action 返回 null）。 */
function render_naval_pool(seen) {
	const body = document.getElementById("pb_naval_body")
	if (!body || typeof data === "undefined" || !data.naval_types)
		return
	body.textContent = ""
	const NAMES = {
		AX: "Axis Powers", AW: "Western Allies",
		AS: "Soviet Union", NEUTRAL: "Neutral",
	}
	const by_side = { AX: {}, AW: {}, AS: {}, NEUTRAL: {} }
	for (const t of data.naval_types) {
		const side = (data.nations_by_code[t.nation] || {}).side || "NEUTRAL"
		const g = by_side[side] || (by_side[side] = {})
		const key = t.nation + "|" + t.type + "|" + (t.variable ? "v" : "f")
		/* 注意：上一行若无分号、本行以 ( 开头会被 ASI 拼成一条语句
		 * （曾致 key 在自身初始化中被引用 → TDZ 崩溃），显式分号防护 */
		;(g[key] = g[key] || []).push(t)
	}
	for (const faction of ["AX", "AW", "AS", "NEUTRAL"]) {
		const groups = by_side[faction]
		const keys = Object.keys(groups).sort()
		if (!keys.length)
			continue
		const sec = document.createElement("div")
		sec.className = "pb_sec"
		sec.dataset.faction = faction
		const st = document.createElement("div")
		st.className = "pb_sec_title"
		st.textContent = NAMES[faction] + " 海军（备用）"
		sec.appendChild(st)
		let last_nation = null
		let row = null
		for (const key of keys) {
			const nation = key.split("|")[0]
			if (nation !== last_nation) {
				row = document.createElement("div")
				row.className = "pool_nation"
				row.dataset.faction = faction
				const tag = document.createElement("span")
				tag.className = "pool_nation_tag"
				tag.textContent = nation
				row.appendChild(tag)
				sec.appendChild(row)
				last_nation = nation
			}
			const units = groups[key].map(t => ({
				id: "NV_" + t.file,
				nation: t.nation,
				file: t.file,
				grid: null,
				unit_class: "naval",
				label: ((data.nations_by_code[t.nation] || {}).name || t.nation) +
					" " + t.type +
					(t.variable ? "（可变战力" +
						(t.producible ? "·可建造）" : "·待 M3）") :
						"　" + t.cf + " 战力" + (t.ship ? " · " + t.ship : "")),
			}))
			/* 同待部署池：每列最多 POOL_STACK_MAX 枚，超出分块 */
			for (let i = 0; i < units.length; i += POOL_STACK_MAX) {
				const chunk = units.slice(i, i + POOL_STACK_MAX)
				const col_key = "naval|" + key + "|" + (i / POOL_STACK_MAX)
				const col = document.createElement("div")
				col.className = "pool_column"
				col.dataset.faction = faction
				col.dataset.nation = nation
				col.dataset.key = col_key
				row.appendChild(col)
				layout_pool_column(col, chunk, col_key, seen)
			}
		}
		body.appendChild(sec)
	}
}

/* 渲染单列：折叠/展开布局 */
function layout_pool_column(col, units, col_key, seen) {
	const n = units.length
	const expanded = (pool_focus_key === col_key)
	/* 折叠：宽度 = unit_BOX + (n-1)*POOL_DX；高度同（右上偏移） */
	/* 展开：宽度 = n*unit_BOX；高度 = unit_BOX */
	const w = expanded ? n * unit_BOX : unit_BOX + (n - 1) * POOL_DX
	const h = expanded ? unit_BOX     : unit_BOX + (n - 1) * POOL_DY
	col.style.width  = w + "px"
	col.style.height = h + "px"

	const stk = []
	pool_stacks[col_key] = stk
	units.forEach((u, i) => {
		let el = pool_elts[u.id]
		if (!el) {
			el = document.createElement("div")
			pool_elts[u.id] = el
			bind_unit_click(el)
		}
		if (el.parentNode !== col)
			col.appendChild(el)
		apply_face(el, u, false)
		el.u = u
		el.pool_column_key = col_key
		el.stk = stk
		if (expanded) {
			/* 水平并排：第 i 枚向右 unit_BOX * i */
			el.style.left   = (i * unit_BOX) + "px"
			el.style.top    = "0px"
		} else {
			/* 折叠：第 i 枚（0 底）在左下；第 n-1 枚（顶层）在右上 */
			el.style.left   = (i * POOL_DX) + "px"
			el.style.top    = ((n - 1 - i) * POOL_DY) + "px"
		}
		el.style.zIndex = i + 1
		el.classList.toggle("selectable", is_pool_selectable(u))
		el.classList.toggle("selected", view.pool_sel === u.id)
		/* 阵亡待重建：灰显 + 费用提示 */
		el.classList.toggle("destroyed", !!u.destroyed)
		if (u.destroyed && u.rebuild_cost != null)
			el.title = "重建需 " + u.rebuild_cost + " BRP"
			+ (u.starved ? "（无补给消灭，双倍）" : "")
		else
			el.title = u.label || ""
		stk.push(el)
		seen.add(u.id)
	})
}

/* 池中可操作（部署/重建，地面/空军统合） */
function is_pool_selectable(u) {
	if (view && view.pool_sel && view.pool_sel !== u.id)
		return false
	return pool_action(u) !== null
}

/* ---------- 10. 渲染主入口 ---------- */
function render_units() {
	if (!unit_host || !view || !view.units) return
	const seen = new Set()
	const box_units = []               /* 第 11 轮：海军 SW 盒算子 [el, grid] */
	for (const cell in stacks)
		stacks[cell].length = 0

	for (const u of view.units || []) {
		/* 海军 SW 盒算子（第 11 轮）：grid = "BOX:<盒id>"，盒内自动排格 */
		if (String(u.grid || "").slice(0, 4) === "BOX:") {
			let el = unit_elts[u.id]
			if (!el) {
				el = document.createElement("div")
				unit_host.appendChild(el)
				bind_unit_click(el)
				unit_elts[u.id] = el
			} else if (el.parentNode !== unit_host) {
				unit_host.appendChild(el)
			}
			apply_face(el, u)
			el.u = u
			el.title = (u.label || u.id) + " · " + (u.restriction || "地图盒驻留；盒间调动尚未开放")
			box_units.push([ el, u.grid ])
			seen.add(u.id)
			continue
		}
		if (!cell_of(u.grid))                 // ← 池单位跳过
			continue
		let el = unit_elts[u.id]
		if (!el) {
			el = document.createElement("div")
			host_of(u.grid).appendChild(el)
			bind_unit_click(el)
			unit_elts[u.id] = el
		} else {
			const want = host_of(u.grid)
			if (el.parentNode !== want)
				want.appendChild(el)
		}
		apply_face(el, u)
		el.u = u
		el.dataset.mapUnit = u.id
		if (u.land_supply) el.dataset.landSupply = u.land_supply
		else delete el.dataset.landSupply
		if (view.control) el.title = (u.label || u.id) + " · 当前控制：" + (view.control[u.grid] || "无") + (u.restriction ? " · " + u.restriction : " · 中立国家未经宣战不可进入")
		el.classList.toggle("selectable",
			is_selectable(u) || is_loss_unit(u) || !!view.actions?.setup_select?.includes(u.id))
		el.classList.toggle("selected", view.sel === u.id)
		el.classList.toggle("moving", is_moving_unit(u))
		el.classList.toggle("moved",
			!!u.moved && view.phase === "movement")
		el.classList.toggle("disrupted", !!u.disrupted)

		if (!stacks[u.grid])
			stacks[u.grid] = []
		const stk = stacks[u.grid]
		el.stk = stk
		stk.push(el)
		seen.add(u.id)
	}

	for (const id in unit_elts) {
		if (!seen.has(id)) {
			unit_elts[id].remove()
			delete unit_elts[id]
		}
	}

	for (const cell in stacks) {
		const eng = engagement_order(stacks[cell])
		stacks[cell].sort((a, b) => compare_stack_units(a, b, eng))
	}
	layout_all()

	/* 盒内算子自动排格（第 11 轮）：步进 unit_BOX，行首避开局域标题 */
	{
		const step = unit_BOX + 4
		const idx = {};
		for (const pair of box_units) {
			const rect = box_abs_rect(pair[1].slice(4))
			if (!rect)
				continue
			const per = Math.max(1, Math.floor((rect[2] - 24) / step))
			const i = idx[pair[1]] || 0
			idx[pair[1]] = i + 1
			pair[0].style.left = Math.round(rect[0] + 12 + (i % per) * step) + "px"
			pair[0].style.top = Math.round(rect[1] + 42 + Math.floor(i / per) * step) + "px"
		}
	}

	/* 末尾追加：池渲染 */
	render_pools()
}

/* ---------- 11. 目标格 / 战斗格渲染 ---------- */
function target_edges(targets) {
	const w = data.hex_w
	const h = data.hex_h
	const vx = [ 0, w / 2, w / 2, 0, -w / 2, -w / 2 ]
	const vy = [ -h / 2, -h / 4, h / 4, h / 2, h / 4, -h / 4 ]
	const seen = new Set()
	const segs = []
	for (const id of targets) {
		const c = data.cells[id]
		if (!c) continue
		for (let i = 0; i < 6; i++) {
			const x1 = c.x + vx[i], y1 = c.y + vy[i]
			const x2 = c.x + vx[(i + 1) % 6], y2 = c.y + vy[(i + 1) % 6]
			const key = [ Math.round(x1), Math.round(y1), Math.round(x2), Math.round(y2) ]
				.sort((a, b) => a - b).join(",")
			if (seen.has(key)) continue
			seen.add(key)
			segs.push({ x1, y1, x2, y2 })
		}
	}
	return segs
}
function build_targetlines_svg(segs, inner_color = "#ffd700") {
	const NS = "http://www.w3.org/2000/svg"
	const svg = document.createElementNS(NS, "svg")
	svg.setAttribute("class", "targetlines")
	svg.setAttribute("width", data.map_width)
	svg.setAttribute("height", data.map_height)
	let d = ""
	for (const s of segs)
		d += "M" + s.x1.toFixed(1) + " " + s.y1.toFixed(1) +
			"L" + s.x2.toFixed(1) + " " + s.y2.toFixed(1)
	const mk = (stroke, width) => {
		const p = document.createElementNS(NS, "path")
		p.setAttribute("d", d)
		p.setAttribute("fill", "none")
		p.setAttribute("stroke", stroke)
		p.setAttribute("stroke-width", width)
		p.setAttribute("stroke-linecap", "round")
		p.setAttribute("stroke-linejoin", "round")
		return p
	}
	svg.appendChild(mk("#000000", 10))
	svg.appendChild(mk(inner_color, 6))
	return svg
}

/* 移动目标格：黄框边线（z=0）+ 透明点击层（z=60） */
/* ============================================================
 * 格边图层（hexside.js）：河流 / 海峡 / 不可通行
 * 画在 #mapsvg > #sides 组内；几何 = 两格中心连线的垂直平分线段，
 * 长度 = 正六边形边长（hex_h / 2）。仅静态示意，pointer-events 关。
 * ============================================================ */
function render_hexsides() {
	const g = document.getElementById("sides")
	if (!g) return
	g.textContent = ""
	if (typeof hexside_data === "undefined" || !data || !data.cells)
		return
	const NS = "http://www.w3.org/2000/svg"
	const half = (data.hex_h || 130.49) / 4     // 半边长 = hex_h/4
	const cats = {}
	for (const key in hexside_data) {
		const k = +key
		const a = k >> 12, b = k & 0xFFF
		const ca = data.cells[a], cb = data.cells[b]
		if (!ca || !cb)
			continue
		const dx = cb.x - ca.x, dy = cb.y - ca.y
		const len = Math.hypot(dx, dy)
		if (!len)
			continue
		const mx = (ca.x + cb.x) / 2, my = (ca.y + cb.y) / 2
		const ex = -dy / len * half, ey = dx / len * half
		const d0 = hexside_data[key]
		const cat = d0.pass === "impassable_land" ? "imp-land"
			: d0.pass === "impassable_sea" ? "imp-sea"
			: d0.pass === "impassable_sea_land" ? "imp-both"
			: d0.terrain === "river" ? "river"
			: d0.terrain === "strait" ? "strait" : "other"
		cats[cat] = (cats[cat] || "") +
			"M" + (mx - ex).toFixed(1) + " " + (my - ey).toFixed(1) +
			"L" + (mx + ex).toFixed(1) + " " + (my + ey).toFixed(1)
	}
	for (const cat in cats) {
		const p = document.createElementNS(NS, "path")
		p.setAttribute("d", cats[cat])
		p.setAttribute("class", "hx hx_" + cat)
		g.appendChild(p)
	}
}

/* ============================================================
 * 8c. 地图盒子（MAP BOX）：六角格上方的透明区域叠层，用于放置区域算子。
 * 数据在 map.js current_map.boxes（原始像素坐标 + 锚系，此处换算绝对矩形）。
 * 纯视觉层：pointer-events 关；M2+ 再按盒子做算子归属/放置校验。
 * ============================================================ */
let mapboxes_visible = true
const BOX_NS = "http://www.w3.org/2000/svg"

function box_svg(tag, attrs, parent) {
	const e = document.createElementNS(BOX_NS, tag)
	for (const k in attrs)
		e.setAttribute(k, attrs[k])
	if (parent)
		parent.appendChild(e)
	return e
}

/* 锚系换算：rel (x,y) → 绝对像素 [X,Y] */
function box_rel_to_abs(x, y, W, H, origin) {
	if (origin === "bl")
		return [ x, H - y ]
	if (origin === "br")
		return [ W - x, H - y ]
	if (origin === "tr")
		return [ W - x, y ]
	return [ x, y ]                 /* tl 缺省 */
}

function box_rect(g, x, y, w, h, stroke, width, dash) {
	box_svg("rect", {
		x: x, y: y, width: w, height: h, fill: "rgba(255,255,255,0.03)",
		stroke: stroke || "#ffd25a", "stroke-width": width || 2.6,
		"stroke-dasharray": dash || "none",
	}, g)
}

function box_text(g, x, y, txt, size, color, anchor) {
	const t = box_svg("text", {
		x: x, y: y, "font-size": size || 26, fill: color || "#ffe6a6",
		"text-anchor": anchor || "start", "font-weight": "bold",
		"paint-order": "stroke", stroke: "rgba(0,0,0,0.8)",
		"stroke-width": (size || 26) / 5,
	}, g)
	t.textContent = txt
	return t
}

/* 递归子分区：parts={axis,fr,kids}；叶子 {cn,tone} */
function box_parts(g, r, parts) {
	if (!parts)
		return
	if (!parts.axis || !parts.fr || !parts.kids) {
		if (parts.cn) {
			const tone = parts.tone === "ax" ? "#ff9a86"
				: parts.tone === "al" ? "#8ec8ff" : "#ffe6a6"
			box_text(g, r[0] + r[2] / 2, r[1] + (parts.label_offset ?? 30), parts.cn, 25, tone, "middle")
		}
		return
	}
	let acc = 0
	for (let i = 0; i < parts.fr.length; i++) {
		const a = acc
		acc += parts.fr[i]
		const f = parts.fr[i]
		let sub
		if (parts.axis === "x") {
			const x = r[0] + r[2] * a
			sub = [ x, r[1], r[2] * f, r[3] ]
			if (i > 0)
				box_svg("line", { x1: x, y1: r[1], x2: x, y2: r[1] + r[3],
					stroke: "#ffd25a", "stroke-width": 2, "stroke-dasharray": "10 7" }, g)
		} else {
			const y = r[1] + r[3] * a
			sub = [ r[0], y, r[2], r[3] * f ]
			if (i > 0)
				box_svg("line", { x1: r[0], y1: y, x2: r[0] + r[2], y2: y,
					stroke: "#ffd25a", "stroke-width": 2, "stroke-dasharray": "10 7" }, g)
		}
		box_parts(g, sub, parts.kids[i])
	}
}

/* 回合轨：col 列（列间 gap px）× row 行等分，逐格标 年+季 */
function box_turn_grid(g, r, grid) {
	const cols = grid.col_labels.length
	const rows = grid.row_labels.length
	const gap = grid.col_gap || 0
	const colw = (r[2] - gap * (cols - 1)) / cols
	const rowh = r[3] / rows
	for (let c = 0; c < cols; c++) {
		const x = r[0] + c * (colw + gap)
		for (let s = 0; s < rows; s++) {
			const y = r[1] + s * rowh
			box_rect(g, x, y, colw, rowh, "#ffd25a", 1.8)
			box_text(g, x + colw / 2, y + 30, grid.col_labels[c], 22, "#ffe6a6", "middle")
			box_text(g, x + colw / 2, y + 58, grid.row_labels[s], 20, "#c9d4e4", "middle")
		}
	}
}

function render_mapboxes() {
	const host = document.getElementById("mapsvg")
	if (!host || !current_map || !current_map.boxes)
		return
	let g = document.getElementById("mapboxes")
	if (g)
		g.textContent = ""
	else
		g = box_svg("g", { id: "mapboxes", "pointer-events": "none" }, host)
	const W = current_map.map_width
	const H = current_map.map_height
	for (const b of (current_map.boxes.list || [])) {
		const p1 = box_rel_to_abs(b.rect[0], b.rect[1], W, H, b.origin)
		const p2 = box_rel_to_abs(b.rect[2], b.rect[3], W, H, b.origin)
		const r = [ Math.min(p1[0], p2[0]), Math.min(p1[1], p2[1]),
			Math.abs(p2[0] - p1[0]), Math.abs(p2[1] - p1[1]) ]
		box_rect(g, r[0], r[1], r[2], r[3], "#ffd25a", 3)
		if (b.grid)
			box_turn_grid(g, r, b.grid)
		else if (b.parts)
			box_parts(g, r, b.parts)
		/* 盒名：普通盒左上内侧；回合轨放盒外上方（避免与年列文字打架） */
		if (b.cn) {
			if (b.grid)
				box_text(g, r[0] + 4, r[1] - 14, b.cn, 26, "#ffd25a")
			else
				box_text(g, r[0] + 8, r[1] + 34, b.cn, 26, "#ffd25a")
		}
	}
	g.style.display = mapboxes_visible ? "" : "none"
}

function toggle_mapboxes() {
	mapboxes_visible = !mapboxes_visible
	document.getElementById("mapboxes_button")?.setAttribute("aria-pressed", String(mapboxes_visible))
	const g = document.getElementById("mapboxes")
	if (g)
		g.style.display = mapboxes_visible ? "" : "none"
}

/* MAP BOX 绝对矩形（地图像素）：按 map.js 锚系换算（第 11 轮：海军 SW 盒落点） */
function box_abs_rect(box_id) {
	if (!current_map || !current_map.boxes)
		return null
	const spec = (current_map.boxes.list || []).find(b => b.id === box_id)
	if (!spec)
		return null
	const W = current_map.map_width
	const H = current_map.map_height
	const p1 = box_rel_to_abs(spec.rect[0], spec.rect[1], W, H, spec.origin)
	const p2 = box_rel_to_abs(spec.rect[2], spec.rect[3], W, H, spec.origin)
	return [ Math.min(p1[0], p2[0]), Math.min(p1[1], p2[1]),
		Math.abs(p2[0] - p1[0]), Math.abs(p2[1] - p1[1]) ]
}

/* ========== 回合标记（第 10 轮）：neu-turn.png（45×45）浮在回合盒子对应
 * 「年 × 季」格的偏左上区域，随 view.turn 移动。初设阶段 turn=0 = Fall 1939，
 * 与规则起点（1939 秋）一致，标记天然落在 1939 秋格。 ========== */
const TURN_SEASON_ROW = { Spring: 0, Summer: 1, Fall: 2, Winter: 3 }
const TURN_MARKER_PX = 45
let turn_marker_el = null

function turn_marker_cell(year = view?.turn_year, season = view?.turn_season) {
	if (!current_map || !current_map.boxes || !view)
		return null
	if (year == null || !season)
		return null
	const spec = (current_map.boxes.list || []).find(b => b.id === "turns")
	if (!spec || !spec.grid)
		return null
	const W = current_map.map_width
	const H = current_map.map_height
	const p1 = box_rel_to_abs(spec.rect[0], spec.rect[1], W, H, spec.origin)
	const p2 = box_rel_to_abs(spec.rect[2], spec.rect[3], W, H, spec.origin)
	const r = [ Math.min(p1[0], p2[0]), Math.min(p1[1], p2[1]),
		Math.abs(p2[0] - p1[0]), Math.abs(p2[1] - p1[1]) ]
	const grid = spec.grid
	const cols = grid.col_labels.length
	const gap = grid.col_gap || 0
	const colw = (r[2] - gap * (cols - 1)) / cols
	const rowh = r[3] / grid.row_labels.length
	const c = year - Number(grid.col_labels[0])
	const s = TURN_SEASON_ROW[season]
	if (!(c >= 0 && c < cols) || s == null)
		return null
	/* 偏左上：距格左上角 8px */
	return [ r[0] + c * (colw + gap) + 8, r[1] + s * rowh + 8 ]
}

/* 回合轨上的算子与地图算子同大（unit_BOX），点一下展开同一格里的整叠。 */
let turn_stacks = []
let turn_stack_focus = null
function layout_turn_stacks() {
	for (const entry of turn_stacks) {
		const expanded = entry.group === turn_stack_focus && entry.images.length > 1
		const step = unit_BOX + 4
		entry.images.forEach((image, index) => {
			if (expanded) {
				image.style.left = index * step + "px"
				image.style.top = "0px"
				image.style.zIndex = String(100 + index)
			} else {
				image.style.left = index * 3 + "px"
				image.style.top = index * 3 + "px"
				image.style.zIndex = String(index + 1)
			}
		})
		entry.group.style.width = (expanded ? entry.images.length * step : unit_BOX) + "px"
		entry.group.style.height = unit_BOX + "px"
		entry.group.style.zIndex = expanded ? "120" : "30"
		entry.group.style.boxShadow = expanded ? "0 0 0 2px #ffd45e" : ""
	}
}

function render_scheduled_counters() {
	const host = document.getElementById("scheduled_counters")
	if (!host) return
	host.replaceChildren()
	turn_stacks = []
	const groups = new Map()
	for (const unit of view.pool_schedule || []) {
		const turn = unit.release_turn
		if (unit.grid || !Number.isInteger(turn) || turn <= 0 || turn <= (view.pool_turn ?? view.turn)) continue
		if (!groups.has(turn)) groups.set(turn, [])
		groups.get(turn).push(unit)
	}
	for (const [turn, units] of groups) {
		const seasons = ["Spring", "Summer", "Fall", "Winter"]
		const position = turn_marker_cell(1939 + Math.floor((turn + 2) / 4), seasons[(turn + 2) % 4])
		if (!position) continue
		const group = document.createElement("div")
		group.className = "scheduled_turn_stack"
		group.style.left = position[0] + "px"
		group.style.top = position[1] + "px"
		group.title = units.map(unit => (unit.source === "mobilization" ? "动员 · " : "") + unit.label).join("、") + (units.length > 1 ? "（点击展开）" : "")
		const images = []
		for (const unit of units) {
			const image = document.createElement("img")
			image.src = get_face(unit, unit.level, false)
			image.alt = unit.label
			image.style.width = unit_SIZE + "px"
			image.style.height = unit_SIZE + "px"
			group.appendChild(image)
			images.push(image)
		}
		if (images.length > 1)
			group.addEventListener("click", () => {
				turn_stack_focus = turn_stack_focus === group ? null : group
				layout_turn_stacks()
			})
		turn_stacks.push({ group, images })
		host.appendChild(group)
	}
	if (turn_stack_focus && !turn_stacks.some(entry => entry.group === turn_stack_focus))
		turn_stack_focus = null
	layout_turn_stacks()
}

function render_turn_marker() {
	if (!unit_host)
		return
	const pos = turn_marker_cell()
	if (!pos) {
		if (turn_marker_el)
			turn_marker_el.style.display = "none"
		return
	}
	if (!turn_marker_el) {
		turn_marker_el = document.createElement("div")
		turn_marker_el.id = "turn_marker"
		turn_marker_el.style.position = "absolute"
		turn_marker_el.style.width = TURN_MARKER_PX + "px"
		turn_marker_el.style.height = TURN_MARKER_PX + "px"
		turn_marker_el.style.backgroundImage = 'url("images/GLOBAL/neu-turn.png")'
		turn_marker_el.style.backgroundSize = TURN_MARKER_PX + "px " + TURN_MARKER_PX + "px"
		turn_marker_el.style.backgroundRepeat = "no-repeat"
		turn_marker_el.style.pointerEvents = "none"
		turn_marker_el.style.zIndex = "2"
		unit_host.appendChild(turn_marker_el)
	}
	turn_marker_el.style.left = pos[0] + "px"
	turn_marker_el.style.top = pos[1] + "px"
	turn_marker_el.style.display = ""
}

function update_move_targets() {
	const host = document.getElementById("movetargets")
	const click_host = document.getElementById("movetargets_click")
	if (!host || !click_host) return
	host.textContent = ""
	click_host.textContent = ""

	if (!view || !view.actions) return

	/* 目标格来源：制造落格（第 10 轮）> 部署（池选或转位选中）> 地面移动 > 空军转场 */
	let targets = null
	let verb = null
	if (Array.isArray(view.actions.place_built)) {
		targets = view.actions.place_built
		verb = "place_built"
	} else if (Array.isArray(view.actions.deploy) && (view.pool_sel || view.sel)) {
		targets = view.actions.deploy
		verb = "deploy"
	} else if (view.sel && Array.isArray(view.actions.move)) {
		targets = view.actions.move
		verb = "move"
	} else if (view.sel && Array.isArray(view.actions.naval_move)) {
		targets = view.actions.naval_move
		verb = "naval_move"
	} else if (view.sel && Array.isArray(view.actions.patrol)) {
		targets = view.actions.patrol
		verb = "patrol"
	} else if (view.sel && Array.isArray(view.actions.air_move)) {
		targets = view.actions.air_move
		verb = "air_move"
	} else if (Array.isArray(view.actions.intercept_hex)) {
		targets = view.actions.intercept_hex
		verb = "intercept_hex"
	} else if (Array.isArray(view.actions.advance)) {
		targets = view.actions.advance
		verb = "advance"
	} else if (Array.isArray(view.actions.redeploy)) {
		targets = view.actions.redeploy
		verb = "redeploy"
	}
	if (!targets || !verb) return
	set_country_pools_open(false)

	/* 第 11 轮：海军建造落点可含 MAP BOX（"BOX:<盒id>"）——外框高亮 + 整块可点 */
	const box_targets = targets.filter(t => String(t).slice(0, 4) === "BOX:")
	const hex_targets = targets.filter(t => String(t).slice(0, 4) !== "BOX:")

	const segs = target_edges(hex_targets)
	if (segs.length)
		host.appendChild(build_targetlines_svg(segs))

	const cw = data.hex_w, ch = data.hex_h
	for (const hex of hex_targets) {
		const c = data.cells[hex]
		if (!c) continue
		const tile = document.createElement("div")
		tile.className = "target"
		tile.dataset.moveHex = hex
		tile.style.left = Math.floor(c.x - cw / 2) + "px"
		tile.style.top  = Math.floor(c.y - ch / 2) + "px"
		tile.style.width  = cw + "px"
		tile.style.height = ch + "px"
		tile.addEventListener("mousedown", evt => {
			if (evt.button !== 0) return
			evt.stopPropagation()
			send_action(verb, hex)
		})
		tile.addEventListener("touchend", evt => {
			if (evt.changedTouches.length !== 1) return
			evt.preventDefault()
			evt.stopPropagation()
			send_action(verb, hex)
		}, { passive: false })
		click_host.appendChild(tile)
	}

	/* BOX 目标（第 11 轮海军建造落点）：整块矩形外框高亮 + 透明点击层 */
	for (const bt of box_targets) {
		const rect = box_abs_rect(bt.slice(4))
		if (!rect)
			continue
		const bsvg = document.createElementNS("http://www.w3.org/2000/svg", "svg")
		bsvg.setAttribute("class", "targetlines")
		bsvg.setAttribute("width", data.map_width)
		bsvg.setAttribute("height", data.map_height)
		box_svg("rect", {
			x: rect[0], y: rect[1], width: rect[2], height: rect[3],
			fill: "rgba(255,210,90,0.12)", stroke: "#ffd25a", "stroke-width": 5,
		}, bsvg)
		host.appendChild(bsvg)
		const tile = document.createElement("div")
		tile.className = "target"
		tile.style.left = rect[0] + "px"
		tile.style.top = rect[1] + "px"
		tile.style.width = rect[2] + "px"
		tile.style.height = rect[3] + "px"
		tile.addEventListener("mousedown", evt => {
			if (evt.button !== 0) return
			evt.stopPropagation()
			send_action(verb, bt)
		})
		tile.addEventListener("touchend", evt => {
			if (evt.changedTouches.length !== 1) return
			evt.preventDefault()
			evt.stopPropagation()
			send_action(verb, bt)
		}, { passive: false })
		click_host.appendChild(tile)
	}
}

/* 超堆叠红框（选中单位时隐藏） */
function update_overflow() {
	const host = document.getElementById("overflow")
	if (!host) return
	host.textContent = ""
	if (!view || view.sel || !Array.isArray(view.overflow) || !view.overflow.length)
		return
	const segs = target_edges(view.overflow)
	if (segs.length)
		host.appendChild(build_targetlines_svg(segs, "#f00"))
}

/* 战斗格黄框（未结算）+ 蓝框（进行中）+ 透明点击层 */
function update_combat_hexes() {
	const host = document.getElementById("combathexes")
	const click_host = document.getElementById("combathexes_click")
	if (!host || !click_host) return
	host.textContent = ""
	click_host.textContent = ""
	if (!view || !Array.isArray(view.combat_hexes) || !view.combat_hexes.length)
		return
	const segs = target_edges(view.combat_hexes)
	if (segs.length)
		host.appendChild(build_targetlines_svg(segs))
	if (view.battle_hex) {
		const s2 = target_edges([ view.battle_hex ])
		if (s2.length)
			host.appendChild(build_targetlines_svg(s2, "#00ffff"))
	}
	const click_actions = [
		[ "declare_battle", view.actions && view.actions.declare_battle ],
		[ "resolve_battle", view.actions && view.actions.resolve_battle ],
	]
	const cw = data.hex_w, ch = data.hex_h
	for (const [ act, hexes ] of click_actions) {
		if (!Array.isArray(hexes)) continue
		for (const hex of hexes) {
			const c = data.cells[hex]
			if (!c) continue
			const tile = document.createElement("div")
			tile.className = "target"
			tile.style.left = Math.floor(c.x - cw / 2) + "px"
			tile.style.top  = Math.floor(c.y - ch / 2) + "px"
			tile.style.width  = cw + "px"
			tile.style.height = ch + "px"
			tile.addEventListener("mousedown", evt => {
				if (evt.button !== 0) return
				evt.stopPropagation()
				send_action(act, hex)
			})
			tile.addEventListener("touchend", evt => {
				if (evt.changedTouches.length !== 1) return
				evt.preventDefault()
				evt.stopPropagation()
				send_action(act, hex)
			}, { passive: false })
			click_host.appendChild(tile)
		}
	}
}

/* ============================================================
 * 生命周期：框架在每次 view 更新后调用 on_update
 * ------------------------------------------------------------
 * client.js 的 update_view() 会在 socket.onmessage 里调用本函数。
 * 职责：
 *   1. 重渲地图算子（含池）
 *   2. 更新所有图层（目标格 / 战斗格 / 超堆叠 / 指挥范围）
 *   3. 刷新按钮（完成单位移动 / 结束移动 / 确认战斗 / 撤回 等）
 * ============================================================ */
function render_control_layer() {
  const host = document.getElementById("control_markers")
  if (!host) return
  host.textContent = ""
  for (const [hex, nation] of Object.entries(view?.control_changes || {})) {
    const c = cell_of(hex)
    if (!c) continue
    const tag = document.createElement("span")
    tag.textContent = nation.toUpperCase()
    tag.style.cssText = "position:absolute;background:#fff;color:#111;border:2px solid #333;border-radius:3px;font:bold 16px sans-serif;padding:2px 5px"
    tag.style.left = (c.x - 20) + "px"
    tag.style.top = (c.y + 30) + "px"
    host.appendChild(tag)
  }
}

// Tie confirmation to the displayed server state. A new state invalidates
// the choice even when the next player is offered the same action.
function phase_action_button(action, label) {
	const mainId = action + "_button"
	const confirmId = action + "_inline_confirm"
	const cancelId = action + "_inline_cancel"
	function render() {
		const pending = phase_action_button.pending
		const armed = pending?.state === view && pending.action === action && !!view.actions?.[action]
		const main = document.getElementById(mainId)
		if (!main) return
		main.textContent = label
		main.hidden = armed || !view.actions || !(action in view.actions)
		document.getElementById(confirmId).hidden = !armed
		document.getElementById(cancelId).hidden = !armed
	}
	function finish(confirmed) {
		const pending = phase_action_button.pending
		if (pending?.state !== view || pending.action !== action || !view.actions?.[action]) return
		phase_action_button.pending = null
		if (confirmed) send_action(action)
		render()
		if (!confirmed) document.getElementById(mainId).focus?.()
	}
	action_button_imp(action, label, () => {
		if (!view.actions?.[action]) return
		phase_action_button.pending = { state: view, action }
		render()
		document.getElementById(cancelId).focus?.()
	})
	if (!document.getElementById(mainId)) return // Replay mode has no action buttons.
	for (const [id, confirmed] of [[confirmId, true], [cancelId, false]]) {
		let button = document.getElementById(id)
		if (!button) {
			button = document.createElement("button")
			button.id = id
			button.addEventListener("click", () => finish(confirmed))
			document.getElementById("actions").prepend(button)
		}
		button.textContent = confirmed ? "确认" + label : "取消"
	}
	render()
}

/* 22.45/22.421：海战面板——双方战斗群编号、快慢、状态、是否被发现与搜索骰。 */
function naval_round_button(verb, label) {
	const previous = document.getElementById("naval_" + verb)
	if (previous) previous.remove()
	const value = view.actions?.[verb]
	if (!Array.isArray(value)) return action_button(verb, label)
	const arg = value[0]
	action_button_with_argument(verb, arg, label)
	const button = document.getElementById(verb + "_" + arg + "_button")
	if (button) button.id = "naval_" + verb
}

function update_naval_combat_panel() {
	const el = document.getElementById("naval_combat_status")
	if (!el) return
	const C = view && view.naval_combat
	el.hidden = !C
	if (!C) return
	const sideText = side => (C.groups && C.groups[side] || []).map(g => {
		const tags = [g.fast ? "快" : "慢"]
		if (g.fastCarrier) tags.push("快航母")
		if (g.cargo) tags.push("载货")
		tags.push(g.status === "active" ? "active" : g.status === "distant" ? "distant" : "pending")
		if (g.found) tags.push("已发现")
		return "群" + g.num + "(" + g.factors + "战力·" + tags.join("·") + ")"
	}).join(" ")
	const dice = s => {
		const r = C.search && C.search[s]
		return r ? "／搜索 " + r.dice + " 骰：" + (r.rolls || []).join("、") +
			(r.hits && r.hits.length ? "→发现群" + r.hits.join("、") : "→无发现") : ""
	}
	const stageText = C.stage === "carrier_air" ? "航空分配" : C.stage === "carrier_counterair" ? "反空袭" : C.stage === "search" ? "搜索" : C.stage === "air" ? "空袭" :
		C.stage === "fleet" ? "舰队交战" : "本轮结束"
	el.textContent = "海战第 " + C.round + " 轮（" + stageText + "）：轴心 " + sideText("AX") + dice("AX") +
		"；西盟 " + sideText("AW") + dice("AW") + airDefenseText(C)
}

/* 23.42/23.415（P2-N10/N12）：空袭阶段显示双方防空等级、CAP 与出手方。 */
function airDefenseText(C) {
	if (!C || C.stage !== "air" || !C.air) return ""
	const d = C.air.defense || {}
	const cap = C.air.cap || {}
	const loss = C.air.losses || {}
	const land = C.air.landTargets || {}
	return "；空袭方 " + C.air.side + "，防空等级 轴心 " + (d.AX ?? 0) + " / 西盟 " + (d.AW ?? 0) +
		"，CAP 轴心 " + (cap.AX ?? 0) + " / 西盟 " + (cap.AW ?? 0) +
		"，空战损失 轴心 " + (loss.AX ?? 0) + " / 西盟 " + (loss.AW ?? 0) +
		(land.count ? "，本格陆基航空 " + land.count + " 单位（23.61C 目标）" : "")
}

/* 27.721（P2-N07）：受损舰修理与港内打捞面板——候选、「开始修理」「打捞」按钮。 */
function update_naval_repair_panel() {
	const el = document.getElementById("naval_repair_status")
	if (!el) return
	const damaged = (view && view.naval_damaged) || []
	const repairs = (view && view.naval_repairs) || []
	const wrecks = (view && view.naval_wrecks) || []
	const offered = verb => new Set((view && view.actions && view.actions[verb]) || [])
	const repairOffered = offered("naval_repair"), salvageOffered = offered("naval_salvage")
	el.hidden = !(damaged.length || repairs.length || wrecks.length)
	if (el.hidden) return
	el.replaceChildren()
	const title = (text) => {
		const p = document.createElement("p")
		p.className = "naval_repair_title"
		p.textContent = text
		el.appendChild(p)
	}
	if (damaged.length) {
		title("27.721 受损舰（本方建造阶段可开始修理）")
		for (const d of damaged) {
			const row = document.createElement("p")
			row.className = "naval_repair_row"
			row.textContent = d.ship + "（" + d.cf + " 战力，" + d.port + "，" + d.turns +
				" 回合" + (d.sb ? "，1 造船点" : "，不花造船点") + "）"
			const button = document.createElement("button")
			button.type = "button"
			button.textContent = "开始修理"
			button.disabled = !repairOffered.has(d.key)
			button.title = button.disabled ? (d.reason || "现在不能修理") : "27.721 开始修理"
			button.addEventListener("click", () => {
				if (!button.disabled) send_action("naval_repair", d.key)
			})
			row.appendChild(button)
			el.appendChild(row)
		}
	}
	if (repairs.length) {
		title("27.7261 待修盒（Waiting for Repair）")
		for (const r of repairs) {
			const row = document.createElement("p")
			row.className = "naval_repair_row"
			row.textContent = r.ship + "（" + r.port + "，剩余 " + r.remaining + " 回合）"
			el.appendChild(row)
		}
	}
	if (wrecks.length) {
		title("27.721 港内沉舰（1 造船点 + 3 BRP 打捞为受损）")
		for (const w of wrecks) {
			const row = document.createElement("p")
			row.className = "naval_repair_row"
			row.textContent = w.ship + "（" + w.cf + " 战力，" + w.port + "）"
			const button = document.createElement("button")
			button.type = "button"
			button.textContent = "打捞"
			button.disabled = !salvageOffered.has(w.id)
			button.title = button.disabled ? (w.reason || "现在不能打捞") : "27.721 打捞"
			button.addEventListener("click", () => {
				if (!button.disabled) send_action("naval_salvage", w.id)
			})
			row.appendChild(button)
			el.appendChild(row)
		}
	}
}

/* 23.44（P2-N08）：空袭按钮——按 view.actions.air_strike 的「目标群:类型:机数」逐条下发。 */
function naval_strike_panel(el, E, actions) {
	const title = { declare: "编组出击", defend: "防守接战", engage: "指定接战" }[E.step]
	const total = E.rows.reduce((sum, r) => sum + r.n, 0)
	function line(parent, text, cls) {
		const row = document.createElement("div")
		row.className = cls
		row.textContent = text
		parent.appendChild(row)
		return row
	}
	function button(parent, verb, arg, label) {
		const b = document.createElement("button")
		b.type = "button"
		b.className = verb
		b.dataset.arg = arg
		b.textContent = label
		b.addEventListener("click", () => send_action(verb, arg))
		parent.appendChild(b)
	}
	line(el, E.side + " · " + title + "　" + total + " / " + E.limit, "sortie_title")
	line(el, E.attacker + " → 群 " + E.target + (E.mode === "light" ? " 轻舰" : " 具名舰") +
		(E.fx ? " · 惊喜 " + E.fx.level + " 级，防守上限 −" + E.fx.lessCap : E.surprise ? " · 惊喜" : ""), "sortie_target")
	if (E.step === "declare" && E.limit > 8 && E.rows.some(r => r.code !== "nas"))
		line(el, "含陆基攻击 AAS 时最多 8 队。纯 NAS 编队可选至 " + E.limit + " 队。", "sortie_hint")
	if (E.step === "defend") line(el, "来袭 " + E.attack.reduce((n, r) => n + r.n, 0) +
		" 队。未选中队本轮保留，不再接战。", "sortie_hint")
	if (E.step === "engage") line(el, "须选满 " + E.limit + " 队。先调低已选数量，再换来源。", "sortie_hint")
	if (E.rows.length > 1) line(el, "同等条件下，排在前面的中队优先受损。", "sortie_hint")
	for (const [i, r] of E.rows.entries()) {
		const source = E.step === "defend" ? (r.ship ? "CAP" : "掩护") : (r.ship ? "舰载" : "陆基")
		const box = line(el, source + " · " + (r.ship || r.nation) + " " + r.id + "　" + r.n + "/" + r.max, "sortie_source")
		const options = line(box, "", "sortie_options")
		for (const arg of actions.naval_engage_set || []) {
			const [index, n] = arg.split(":").slice(-2)
			if (Number(index) === i) button(options, "naval_engage_set", arg, "选 " + n)
		}
		for (const arg of actions.naval_engage_first || [])
			if (Number(arg.split(":").pop()) === i) button(options, "naval_engage_first", arg, "排最前")
	}
	const footer = line(el, "", "sortie_footer")
	for (const arg of actions.naval_engage_confirm || [])
		button(footer, "naval_engage_confirm", arg, E.step === "declare" ? "确认出击" :
			E.step === "defend" ? total ? "确认拦截" : "全部保留" : "确认接战")
	for (const arg of actions.naval_engage_cancel || []) button(footer, "naval_engage_cancel", arg, "取消出击")
}

function naval_strike_report(el, r) {
	const report = document.createElement("details")
	report.className = "sortie_report"
	const title = document.createElement("summary")
	title.textContent = r.side + " 空袭群 " + r.num + " · " + r.sorties + " 出击 / " + r.flying + " 突防 / " + r.hits + " 命中"
	report.appendChild(title)
	function line(text) {
		const row = document.createElement("div")
		row.textContent = text
		report.appendChild(row)
	}
	const loss = u => u.elim + " 击落 " + u.abort + " 驱散"
	const c = r.combat
	if (r.surprise) line("惊喜骰 " + r.die + " → " + r.surprise.level + " 级")
	if (c) {
		line("接战 " + c.engaged + " 对 " + c.defenders + " · 骰 " + c.aDice + "/" + c.dDice +
			" · 国籍 " + c.aDrm + "/" + c.dDrm + (c.defDrm ? " · CAP −1/+1" : ""))
		line("攻方骰表损失 " + loss(c.attackerLosses) + "，实际接战 " + loss(c.first) + "，其余 " + loss(c.extra))
		line("防方骰表损失 " + loss(c.defenderLosses) + "，实际 " + c.applied.elim + " 击落，忽略驱散")
	} else line("无接战")
	for (const u of r.withheld) line("保留 " + u.id + " ×" + u.n)
	line(r.ad ? "防空 " + r.ad.level + " 级掷 " + r.ad.dice + "，表值 " + r.ad.raw.kill + "/" + r.ad.raw.abort +
		"，实际 " + loss(r.ad.applied) : "跳过防空")
	line(r.airDice ? "对舰骰 " + r.airDice + "，命中 " + r.hits : "未掷对舰骰")
	for (const [name, rows] of [["攻", r.attack], ["防", r.defense]]) for (const u of rows)
		line(name + " · " + (u.ship || u.nation) + " " + u.id + " ×" + u.committed +
			"（接战 " + (u.engaged ?? u.committed) + "）" + loss(u) + "，余 " + u.left)
	el.appendChild(report)
}

function update_naval_air_buttons() {
	const el = document.getElementById("naval_air_buttons")
	if (!el) return
	const C = view && view.naval_combat
	if (!C && view?.naval_strike_report) {
		el.hidden = false
		el.replaceChildren()
		naval_strike_report(el, view.naval_strike_report)
		return
	}
	const listed = (view && view.actions && view.actions.air_strike) || []
	const alloc = C && ["carrier_air", "carrier_counterair", "search"].includes(C.stage)
	el.hidden = !C || (C.stage !== "air" && !alloc)
	if (el.hidden) { el.replaceChildren(); return }
	el.replaceChildren()
	if (C.engagement) {
		naval_strike_panel(el, C.engagement, view.actions || {})
		return
	}
	if (C.strikeReport) naval_strike_report(el, C.strikeReport)
	const line = text => {
		const row = document.createElement("div")
		row.textContent = text
		el.appendChild(row)
	}
	for (const r of C.carrierResults || []) {
		line(r.side + " → " + (hex_name[r.hex] || r.hex) + " · 骰 " + r.aDice + "/" + r.dDice)
		for (const u of [...r.attackers, ...r.defenders])
			line((u.ship || u.nation) + " " + u.id + " ×" + u.committed + " · 击落 " + u.elim + " 驱散 " + u.abort + " 余 " + u.left)
	}
	if (alloc) {
		const actions = view.actions || {}
		const button = (verb, arg, label) => {
			const b = document.createElement("button")
			b.type = "button"
			b.className = verb
			b.dataset.arg = arg
			b.textContent = label
			b.addEventListener("click", () => send_action(verb, arg))
			el.appendChild(b)
		}
		const side = C.carrierSide
		const plan = C.carrierAir?.[side]
		if (plan) {
			line(side + " · CAP " + plan.cap + " · 待反空袭 " + plan.counterair)
			plan.rows.forEach((r, i) => {
				line("群 " + r.group + " · " + r.ship + " " + r.id + " · CAP " + r.cap +
					" 反空袭 " + r.counterair + " 可用 " + (r.cf - r.cap - r.counterair - r.aborted))
				for (const arg of actions.naval_carrier_assign || []) {
					const [, , , , index, kind, n] = arg.split(":")
					if (Number(index) === i) button("naval_carrier_assign", arg, (kind === "cap" ? "CAP " : "反空袭 ") + n)
				}
			})
		}
		for (const arg of actions.naval_carrier_confirm || []) button("naval_carrier_confirm", arg, "确认 " + side + " 分配")
		for (const arg of actions.naval_carrier_counterair_target || []) {
			const [, , , , hex, n] = arg.split(":")
			button("naval_carrier_counterair_target", arg, "反空袭 " + (hex_name[Number(hex)] || hex) + " ×" + n)
		}
		for (const arg of actions.naval_carrier_skip || []) button("naval_carrier_skip", arg, "放弃 " + side + " 剩余反空袭")
		for (const [i, o] of (C.searchOrders || []).entries()) {
			line(o.side + " · " + o.id + (o.cover ? " 掩护群 " + o.cover : " 搜索 " + o.current))
			for (const arg of actions.naval_carrier_order || []) {
				const [, , , , index, kind, n] = arg.split(":")
				if (Number(index) === i) button("naval_carrier_order", arg,
					kind === "clear" ? "取消" : (kind === "cover" ? "掩护群 " : "搜索 ×") + n)
			}
		}
		return
	}
	/* 23.154：舰载机逐舰审计——哪艘航母掉了几个中队、账本对不对。 */
	const audit = C.carrierAudit || C.air?.carrierAudit || null
	if (audit) {
		const rows = []
		for (const side of ["AX", "AW"]) {
			const a = audit[side]
			if (!a) continue
			const withheld = new Set((C.air?.capWithheld || C.capWithheld || []).map(String))
			for (const r of (a.rows || [])) {
				const warn = a.consistent ? "" : "⚠"
				/* 23.154：逐枚 NAS 明细——每枚算子的 id 与剩余战力，保留的标出来。 */
				const units = (r.units || []).map(u =>
					u.id + "×" + u.cf + (withheld.has(String(u.id)) ? "（保留）" : ""))
				rows.push(side + " " + r.ship + " " + r.available + "/" + r.cf +
					"（账本 " + r.ledger + "）" +
					(units.length ? "（NAS：" + units.join("、") + "）" : "") + warn)
			}
		}
		if (rows.length) {
			const box = document.createElement("div")
			box.className = "carrier_audit"
			box.textContent = "载机审计：" + rows.join("；")
			el.appendChild(box)
		}
		/* 23.154：逐枚 NAS chip——每枚可单独下令（搜索/掩护/拆出/合回）。 */
	const chipUnits = []
	for (const side of ["AX", "AW"]) {
		const a = (audit && audit[side]) || null
		if (!a) continue
		for (const r of (a.rows || []))
			for (const u of (r.units || []))
				if (!chipUnits.some(c => c.id === u.id)) chipUnits.push({ id: u.id, cf: u.cf })
	}
	if (chipUnits.length) {
		const box = document.createElement("div")
		box.className = "nas_chips"
		const label = document.createElement("span")
		label.textContent = "逐枚 NAS："
		box.appendChild(label)
		const canSearch = new Set((view.actions.air_search_unit || []).map(String))
		const canCover = new Set((view.actions.air_cover_unit || []).map(String))
		const canMerge = new Set((view.actions.air_merge_nas || []).map(String))
		for (const u of chipUnits) {
			const chip = document.createElement("span")
			chip.className = "nas_chip"
			chip.dataset.unit = u.id
			chip.textContent = u.id + "×" + u.cf
			if (canSearch.has(u.id)) {
				const b = document.createElement("button")
				b.type = "button"
				b.textContent = "搜索"
				b.addEventListener("click", () => send_action("air_search_unit", u.id))
				chip.appendChild(b)
			}
			if (canCover.has(u.id)) {
				const b = document.createElement("button")
				b.type = "button"
				b.textContent = "掩护"
				b.addEventListener("click", () => send_action("air_cover_unit", u.id))
				chip.appendChild(b)
			}
			if (canMerge.has(u.id)) {
				const b = document.createElement("button")
				b.type = "button"
				b.textContent = "合回"
				b.addEventListener("click", () => send_action("air_merge_nas", u.id))
				chip.appendChild(b)
			}
			box.appendChild(chip)
		}
		el.appendChild(box)
	}
	const rec = view.air_reconcile || C.air_reconcile
		if (rec && rec.ok) {
			const b2 = document.createElement("div")
			b2.className = "air_reconcile"
			b2.textContent = "兵力勾稽（" + rec.label + "）：" +
				(rec.balanced ? "平衡" : "不平衡 ⚠ " + rec.rows.filter(r => r.diff)
					.map(r => r.nation + " 陆基差 " + r.land.diff + "/舰载差 " + r.carrier.diff).join("、"))
			el.appendChild(b2)
		}
	}
	for (const arg of listed) {
		const [target, mode, nas, surprise] = String(arg).split("@")[0].split(":")
		const isSurprise = surprise === "surprise"
		const button = document.createElement("button")
		button.type = "button"
		button.className = "naval_air_strike" + (isSurprise ? " naval_air_surprise" : "")
		button.dataset.arg = String(arg)
		button.textContent = (isSurprise ? "惊喜空袭群" : "空袭群") + target + "（" + nas + " 机·" +
			(mode === "light" ? "打轻舰群" : "打具名舰") + "）"
		button.title = isSurprise ? "23.7413 惊喜空袭（本轮限一次，仅舰载机）" : "23.44 空袭"
		button.addEventListener("click", () => send_action("air_strike", String(arg)))
		el.appendChild(button)
	}
	/* 23.462B：追击撤离的舰队——用最初攻击其基地的陆基航空再打一次。 */
	for (const arg of (view.actions.chase_naval || [])) {
		const [id, n] = String(arg).split(":")
		const b = document.createElement("button")
		b.type = "button"
		b.className = "chase_naval"
		b.dataset.arg = String(arg)
		b.textContent = "追击 " + id + " ×" + n
		b.title = "23.462B 用最初攻击其基地的陆基航空继续打击撤离的舰队"
		b.addEventListener("click", () => send_action("chase_naval", String(arg)))
		el.appendChild(b)
	}
	/* 23.461/23.462：撤离按钮——被攻击的防守方航空/舰队可撤到合法目标。 */
	for (const arg of (view.actions.escape_air || [])) {
		const [id, hex] = String(arg).split(":")
		const b = document.createElement("button")
		b.type = "button"
		b.className = "escape_air"
		b.dataset.arg = String(arg)
		b.textContent = "撤离 " + id + " → " + (hex_name[Number(hex)] || hex)
		b.title = "23.461 受攻击的航空撤到射程内有容量的友方基地，撤离后翻面"
		b.addEventListener("click", () => send_action("escape_air", String(arg)))
		el.appendChild(b)
	}
	for (const arg of (view.actions.escape_naval || [])) {
		const [id, hex] = String(arg).split(":")
		const b = document.createElement("button")
		b.type = "button"
		b.className = "escape_naval"
		b.dataset.arg = String(arg)
		b.textContent = "舰队撤离 " + id + " → " + (hex_name[Number(hex)] || hex)
		b.title = "23.462 受空袭的舰队撤到敌方航空与巡逻舰艇射程外的友方港，按位移翻面"
		b.addEventListener("click", () => send_action("escape_naval", String(arg)))
		el.appendChild(b)
	}
	for (const id of (view.actions.air_split_aaf || [])) {
		const b = document.createElement("button")
		b.type = "button"
		b.className = "air_split_aaf"
		b.dataset.arg = String(id)
		b.textContent = "拆 " + id
		b.title = "23.131A 把该 AAF 拆成 3 枚 AAS（搜索/掩护/攻击各一）"
		b.addEventListener("click", () => send_action("air_split_aaf", String(id)))
		el.appendChild(b)
	}
	for (const key of (view.actions.air_merge_aas || [])) {
		const b = document.createElement("button")
		b.type = "button"
		b.className = "air_merge_aas"
		b.dataset.arg = String(key)
		b.textContent = "合 " + key
		b.title = "23.152D 把该组 AAS 合并回 AAF 并翻面"
		b.addEventListener("click", () => send_action("air_merge_aas", String(key)))
		el.appendChild(b)
	}
	for (const id of (view.actions.air_cover_unit || [])) {
		const b = document.createElement("button")
		b.type = "button"
		b.className = "air_cover_unit"
		b.dataset.arg = String(id)
		b.textContent = "掩护 " + id
		b.title = "23.415C 把该单位加入空中掩护（逐枚指定，可累加）"
		b.addEventListener("click", () => send_action("air_cover_unit", String(id)))
		el.appendChild(b)
	}
	if (view.actions.air_cover_clear) {
		const b = document.createElement("button")
		b.type = "button"
		b.className = "air_cover_clear"
		b.textContent = "取消掩护"
		b.title = "23.415C 清空掩护编组并复原翻面"
		b.addEventListener("click", () => send_action("air_cover_clear"))
		el.appendChild(b)
	}
	for (const n of (view.actions.air_search || [])) {
		const b = document.createElement("button")
		b.type = "button"
		b.className = "air_search"
		b.dataset.arg = String(n)
		b.textContent = "搜索 " + n
		b.title = "22.4422 分配 n 个搜索中队（搜索AAS/NAS/舰载 NAS），每中队 +1 搜索骰，最多 +3"
		b.addEventListener("click", () => send_action("air_search", String(n)))
		el.appendChild(b)
	}
	for (const n of (view.actions.air_cover || [])) {
		const b = document.createElement("button")
		b.type = "button"
		b.className = "air_cover"
		b.dataset.arg = String(n)
		b.textContent = "空中掩护 " + n
		b.title = "23.415C 用射程内陆基航空为港外舰队提供掩护（CAP 的 +1 会失去）"
		b.addEventListener("click", () => send_action("air_cover", String(n)))
		el.appendChild(b)
	}
	for (const m of (view.actions.cap_engage || [])) {
		const b = document.createElement("button")
		b.type = "button"
		b.className = "cap_engage"
		b.dataset.arg = String(m)
		b.textContent = "参战：" + ({ carrier: "舰载机", land: "陆基航空", mixed: "混编" })[m]
		b.title = "23.415B 攻击方选择参与 CAP 空战的机种"
		b.addEventListener("click", () => send_action("cap_engage", String(m)))
		el.appendChild(b)
	}
	for (const arg of (view.actions.port_split || [])) {
		const b = document.createElement("button")
		b.type = "button"
		b.className = "port_split"
		b.dataset.arg = String(arg)
		const label = String(arg) === "counterair" ? "港内：全反空袭"
			: String(arg) === "naval" ? "港内：全对舰"
			: String(arg).startsWith("mixed:") ? "港内：部分反空袭 " + String(arg).slice(6) : "港内：" + arg
		b.textContent = label
		b.title = "23.411 港内攻击分配"
		b.addEventListener("click", () => send_action("port_split", String(arg)))
		el.appendChild(b)
	}
	for (const n of (view.actions.port_counterair_limit || [])) {
		const b = document.createElement("button")
		b.type = "button"
		b.className = "port_counterair_limit"
		b.dataset.arg = String(n)
		b.textContent = "脱离 " + n
		b.title = "19.12B 防守方宣告港内反空袭只打 N 轮后脱离"
		b.addEventListener("click", () => send_action("port_counterair_limit", Number(n)))
		el.appendChild(b)
	}
	if (view.actions.port_counterair) {
		const b = document.createElement("button")
		b.type = "button"
		b.className = "port_counterair"
		b.textContent = "结算反空袭部分"
		b.title = "23.412 港内攻击的反空袭部分"
		b.addEventListener("click", () => send_action("port_counterair"))
		el.appendChild(b)
	}
	for (const n of (view.actions.cap_withhold || [])) {
		const b = document.createElement("button")
		b.type = "button"
		b.className = "cap_withhold"
		b.dataset.arg = String(n)
		b.textContent = "CAP 参战 " + n
		b.title = "23.415A 防守方保留部分 CAP（上限 8）"
		b.addEventListener("click", () => send_action("cap_withhold", n))
		el.appendChild(b)
	}
	if (view.actions.air_pass) {
		const pass = document.createElement("button")
		pass.type = "button"
		pass.className = "naval_air_pass"
		pass.textContent = "放弃空袭"
		const ticket = view.actions.air_pass[0]
		pass.addEventListener("click", () => send_action("air_pass", ticket))
		el.appendChild(pass)
	}
}

/* 18.52：反空袭面板——发起按钮 + 进行中的「继续/脱离」决策。 */
/* 23.51/18.521D：陆基港内空袭与空机场反空袭的按钮（按视图动作逐个下发）。 */
function update_air_mission_buttons() {
	const el = document.getElementById("air_mission_buttons")
	if (!el) return
	const acts = (view && view.actions) || {}
	const strikes = Array.isArray(acts.land_port_strike) ? acts.land_port_strike : []
	const denies = Array.isArray(acts.counterair_deny) ? acts.counterair_deny : []
	const splits = Array.isArray(acts.land_port_split) ? acts.land_port_split : []
	const landCa = Array.isArray(acts.land_port_counterair) ? acts.land_port_counterair : []
	const nextWave = Array.isArray(acts.land_port_next_wave) ? acts.land_port_next_wave : []
	const lpAll = view.land_port_attack
	const hasWaves = !!(lpAll && Array.isArray(lpAll.waves) && lpAll.waves.length)
	el.hidden = !(strikes.length || denies.length || splits.length || landCa.length || nextWave.length || hasWaves)
	el.replaceChildren()
	if (el.hidden) return
	/* 23.411：先选分配（全反空袭 / 全对舰 / 部分反空袭 N）。 */
	const decl = view.land_port_attack
	if (decl) {
		const line = document.createElement("div")
		line.className = "land_port_declared"
		line.textContent = "本次港内攻击：" + (decl.mode === "counterair" ? "全反空袭"
			: decl.mode === "naval" ? "全对舰" : ("部分反空袭（保留 " + decl.n + " 中队）")) +
			(decl.counterairDone ? "；反空袭已完成" : "") + (decl.navalDone ? "；对舰已完成" : "")
		el.appendChild(line)
	}
	for (const arg of splits) {
		const b = document.createElement("button")
		b.type = "button"
		b.className = "land_port_split"
		b.dataset.arg = String(arg)
		const [hex, alloc, n] = String(arg).split(":")
		b.textContent = "分配 " + (hex_name[Number(hex)] || hex) + "：" +
			(alloc === "counterair" ? "全反空袭" : alloc === "naval" ? "全对舰" : ("部分反空袭 " + n))
		b.title = "23.411 港内攻击分配"
		b.addEventListener("click", () => send_action("land_port_split", String(arg)))
		el.appendChild(b)
	}
	for (const arg of landCa) {
		const b = document.createElement("button")
		b.type = "button"
		b.className = "land_port_counterair"
		b.dataset.arg = String(arg)
		const p = String(arg).split(":")
		const hex = p.length >= 4 ? p[2] : p[0]
		const n = p.length >= 4 ? p[3] : p[1]
		b.textContent = "结算反空袭 " + (hex_name[Number(hex)] || hex) + " ×" + (n || "?")
		b.title = "23.411B/23.412 港内攻击的反空袭部分（单轮空战）"
		b.addEventListener("click", () => send_action("land_port_counterair", String(arg)))
		el.appendChild(b)
	}
	for (const arg of strikes) {
		const b = document.createElement("button")
		b.type = "button"
		b.className = "land_port_strike"
		b.dataset.arg = String(arg)
		const p = String(arg).split(":")
		const hex = p.length >= 4 ? p[2] : p[0]
		const n = p.length >= 4 ? p[3] : p[1]
		b.textContent = "港内空袭 " + (hex_name[Number(hex)] || hex) + " ×" + (n || "?")
		b.title = "23.51 陆基航空对港内舰队空袭（按投入中队数结算，23.53）"
		b.addEventListener("click", () => send_action("land_port_strike", String(arg)))
		el.appendChild(b)
	}
	for (const arg of (Array.isArray(acts.land_port_next_wave) ? acts.land_port_next_wave : [])) {
		const b = document.createElement("button")
		b.type = "button"
		b.className = "land_port_next_wave"
		b.dataset.arg = String(arg)
		b.textContent = "发起下一波 " + (hex_name[Number(String(arg).split(":").slice(-1)[0])] || String(arg))
		b.title = "23.54 用上一波存活、未翻面的航空再打一波（不掷骰、不扣战力）"
		b.addEventListener("click", () => send_action("land_port_next_wave", String(arg)))
		el.appendChild(b)
	}
	/* 23.51–23.54：本次港内攻击的逐波记录（role/参战名单/溢出/命中/防守）。 */
	const lp = view.land_port_attack
	if (lp && Array.isArray(lp.waves) && lp.waves.length) {
		const box = document.createElement("div")
		box.className = "land_port_waves"
		const head = document.createElement("div")
		head.className = "land_port_wave_head"
		head.textContent = "港内攻击分配：" + (lp.mode || "") + (lp.mode === "mixed" ? "（保留 " + lp.n + " 中队）" : "") +
			(lp.id ? "；攻击 " + lp.id : "") +
			(lp.pendingResult ? ("；待分配 击落 " + lp.pendingResult.elim + "/驱散 " + lp.pendingResult.abort) : "") +
			"；已 " + (lp.waves.at(-1)?.waveId || lp.waves.length) + " 波" + (lp.overflow ? ("；本波溢出 " + lp.overflow) : "")
		box.appendChild(head)
		for (const w of lp.waves) {
			const row = document.createElement("div")
			row.className = "land_port_wave"
			row.dataset.wave = String(w.waveId || w.wave)
			row.dataset.role = String(w.role)
			const units = (w.counterairUnits || w.navalUnits || []).join("/")
			row.textContent = "第 " + (w.waveId || w.wave) + " 波 " + (w.role === "counterair" ? "反空袭" : "对舰") +
				"：参战 " + units + (w.overflow ? "；溢出 " + w.overflow : "") +
				(w.squadrons != null ? ("；出击 " + w.squadrons + " 中队") : "") +
				(w.hits != null ? ("；命中 " + w.hits) : "") +
				(w.defense ? ("；防守 " + w.defense.sq + " 中队掷骰 击落 " + w.defense.kill + "/驱散 " + w.defense.abort) : "") +
				(w.defenderResult ? ("；防守结果 击落 " + w.defenderResult.elim + "/驱散 " + w.defenderResult.abort) : "") +
				(Array.isArray(w.overflowUnits) && w.overflowUnits.length ? ("；被扣 " + w.overflowUnits.join("/")) : "") +
				(w.noPenetration ? "；本波无突防" : "") +
				(Array.isArray(w.losses) && w.losses.length
					? ("；损失 " + w.losses.map(l => l.unit + "×" + l.n).join("/")) : "")
			for (const d of (w.counterairDetails || w.navalDetails || [])) {
				if (d.ready == null) continue
				row.textContent += " · " + d.id + " 投入 " + d.committed + " 击落 " + d.elim + " 驱散 " + d.abort + " 可用 " + d.ready
			}
			for (const d of w.defenderDetails || [])
				row.textContent += " · 防守 " + d.id + " 击落 " + d.elim + " 驱散 " + d.abort + " 可用 " + d.ready
			if (w.fleetDefense) row.textContent += " · 防空骰 " + w.fleetDefense.dice
			if (w.attackRoll) row.textContent += " · 对舰骰 " + w.attackRoll.dice
			box.appendChild(row)
		}
		el.appendChild(box)
	}
	for (const arg of denies) {
		const b = document.createElement("button")
		b.type = "button"
		b.className = "counterair_deny"
		b.dataset.arg = String(arg)
		b.textContent = "反空袭空机场 " + (hex_name[Number(arg)] || arg)
		b.title = "18.521D 反空袭空机场（拒绝其作为撤离避难所）"
		b.addEventListener("click", () => send_action("counterair_deny", String(arg)))
		el.appendChild(b)
	}
}

function update_counterair_buttons() {
	const el = document.getElementById("counterair_buttons")
	if (!el) return
	const A = (view && view.actions) || {}
	const listed = A.counterair || []
	const cont = !!A.counterair_continue
	const wd = !!A.counterair_withdraw
	el.hidden = !listed.length && !cont && !wd
	if (el.hidden) return
	el.replaceChildren()
	if (view.counterair) {
		const status = document.createElement("div")
		status.className = "counterair_status"
		status.textContent = "反空袭待决：格 " + view.counterair.hex + " 第 " + view.counterair.round +
			" 轮（攻击方剩 " + view.counterair.attLeft + "，防守方剩 " + view.counterair.defLeft +
			"），等待 " + view.counterair.deciderLabel + " 决定"
		el.appendChild(status)
		/* 18.52：逐轮战果（混编/部分驱散的明细）。 */
		const rounds = Array.isArray(view.counterair.rounds) ? view.counterair.rounds : []
		if (rounds.length) {
			const box = document.createElement("div")
			box.className = "counterair_rounds"
			for (const line of rounds.slice(-4)) {
				const row = document.createElement("div")
				row.className = "counterair_round"
				row.textContent = line
				box.appendChild(row)
			}
			el.appendChild(box)
		}
	}
	for (const arg of listed) {
		const p = String(arg).split(":")
		const hex = p.length >= 4 ? p[2] : p[0]
		const nas = p.length >= 4 ? p[3] : p[1]
		const button = document.createElement("button")
		button.type = "button"
		button.className = "counterair_strike"
		button.dataset.arg = String(arg)
		button.textContent = "反空袭格 " + hex + "（" + nas + " 中队）"
		button.title = "18.51 对机场反空袭（多轮决策）"
		button.addEventListener("click", () => send_action("counterair", String(arg)))
		el.appendChild(button)
	}
	if (cont) {
		const b = document.createElement("button")
		b.type = "button"
		b.className = "counterair_continue"
		b.textContent = "继续反空袭"
		b.title = "18.522 继续下一轮（或交对方决定）"
		b.addEventListener("click", () => send_action("counterair_continue"))
		el.appendChild(b)
	}
	for (const id of (A.counterair_reinforce || [])) {
		const b = document.createElement("button")
		b.type = "button"
		b.className = "counterair_reinforce"
		b.dataset.arg = String(id)
		b.textContent = "增援 " + id
		b.title = "18.522B 用未参战单位增援下一轮"
		b.addEventListener("click", () => send_action("counterair_reinforce", String(id)))
		el.appendChild(b)
	}
	if (wd) {
		const b = document.createElement("button")
		b.type = "button"
		b.className = "counterair_withdraw"
		b.textContent = "脱离反空袭"
		b.title = "18.522/18.523 脱离（防守方脱离则存活单位全部翻面）"
		b.addEventListener("click", () => send_action("counterair_withdraw"))
		el.appendChild(b)
	}
}

/* 空军勾稽：把上回合末自动对账的结果显示成一行（23.154）。 */
function update_air_audit_line() {
	const el = document.getElementById("air_audit_line")
	if (!el) return
	const a = view && view.air_audit
	if (!a) { el.hidden = true; el.textContent = ""; return }
	el.hidden = false
	if (a.balanced) {
		el.className = "air_audit_line ok"
		el.textContent = "空军勾稽（第 " + a.turn + " 回合末）：平衡"
		return
	}
	el.className = "air_audit_line bad"
	const rows = (a.rows || []).filter(r => r.land && r.carrier && (r.land.diff || r.carrier.diff))
	el.textContent = "⚠ 空军勾稽不平衡（第 " + a.turn + " 回合末）：" + rows.map(r =>
		r.nation + " 陆基差 " + r.land.diff + "／舰载差 " + r.carrier.diff).join("；")
}

function on_update() {
	if (phase_action_button.pending?.state !== view || !view.actions?.[phase_action_button.pending?.action])
		phase_action_button.pending = null
	ensure_view_units()                    // ← 加这一行
	
	/* 1. 算子层（含单位池） */
	if (assets_ready)
		render_units()

	/* 2. 图层 */
	update_move_targets()
	update_overflow()
	update_combat_hexes()
	render_turn_marker()
	render_scheduled_counters()
	render_control_layer()
	/* update_command_range() / render_control_layer() 本期未启用 */

	/* 3. 按钮（action_button 由 client.js 提供；未下发的键自动隐藏）
	 *    顺序：撤回最后创建 → 恒在最右（#actions row-reverse） */
	action_button("stop", "取消移动")                  // 选中单位时
	action_button("stop_naval", "取消换港")
	action_button("stop_air", "取消选择")               // 选中空军算子时
	action_button("end_movement", "结束移动，进入战斗")
	action_button("cancel_deploy", "取消部署")
	action_button("cancel_build", "取消制造落格")     // 第 10 轮：制造落格态退款退出
	action_button("cancel_setup", "取消选择目标")          // 初设选格中
	action_button("finish_setup", "完成初始配置")          // 初设阶段（超堆叠时服务端拒绝）
	action_button("begin_mobilization_test", "开始轴心回合，结算意大利动员")
	action_button("cancel_airbase", "取消放置基地")
	for (const [n, label] of Object.entries({ de: "德国", it: "意大利", uk: "英国", fr: "法国", ru: "苏联", us: "美国" }))
		action_button_with_argument("place_airbase", n, "放置" + label + "空军基地")
	for (let k = 0; k <= 5; k++)
		action_button_with_argument("allocate_transports", String(k), "运输船：大西洋 " + (15 + k) + " / 印度洋 " + (10 - k))
	for (let k = 0; k <= 5; k++)
		action_button_with_argument("redeploy_transports", String(k), "调配运输船：大西洋 " + (15 + k) + " / 印度洋 " + (10 - k))
	/* 空军拆分 / 合并：动词参数按钮（未下发的 noun 自动隐藏）。
	 * merge 候选是动态 id 列表：登记创建过的按钮，每帧全部刷新一次，
	 * 否则候选消失后旧按钮会残留可见。 */
	for (let k = 1; k <= 4; k++)
		action_button_with_argument("split_air", String(k), "拆出 " + k)
	if (view && view.actions && Array.isArray(view.actions.merge_air))
		for (const id of view.actions.merge_air)
			merge_button_ids.add(id)
	for (const id of merge_button_ids)
		action_button_with_argument("merge_air", id, "合并 " + id)
	action_button("skip_advance", "放弃本次推进")
	action_button("finish_air", "完成空军转场，进入换港")
	action_button("finish_naval", "完成换港，查补给并移动陆军")
	phase_action_button("end_combat", view.sequence ? "结束战斗，进入建造" : "结束本方回合")
	action_button("finish_construction", "完成建造，进入重部署")
	action_button("finish_ground_redeployment", "完成陆军重部署，进入海军重部署")
	action_button("finish_nr", "完成海军重部署，进入战略重部署")
	action_button("finish_sr", "完成战略重部署")
	action_button("plan_patrol", "选择巡逻海格")
	/* 22.1x 拦截窗口：选格/选舰在图上，确认与放弃按钮在这里（未下发自动隐藏） */
	action_button("intercept_roll", "掷拦截骰")
	action_button("intercept_pass", "放弃拦截")
	action_button("counter_roll", "掷反拦截骰")
	action_button("counter_pass", "放弃反拦截")
	action_button("intercept_continue", "结算拦截")
	/* 22.54/22.6 水面交战：逐轮搜索、交战、继续、撤出与结束 */
	naval_round_button("combat_search", view.naval_combat?.confirmSearch ? "确认搜索分配" : "掷搜索骰")
	naval_round_button("combat_round", "掷骰交战")
	naval_round_button("combat_continue", "再打一轮")
	naval_round_button("withdraw_ax", "轴心撤出")
	naval_round_button("withdraw_aw", "西盟撤出")
	naval_round_button("combat_finish", "结束海战")
	action_button("cancel_redeploy", "取消选择")
	phase_action_button("end_redeployment", "结束本方回合")
	action_button("confirm_loss", "确认承受损失")      // M1：交互承受损失
	action_button("undo", "撤回")                      // 最后创建 → 恒最右

	/* 4. 阵营面板（BRP / 石油占位显示） */
	update_role_panel()
	update_land_supply_summary()
	update_naval_combat_panel()
	update_naval_air_buttons()
	update_air_audit_line()
	update_counterair_buttons()
	update_air_mission_buttons()
	update_naval_repair_panel()

	/* 5. 补给 / 建造 / 重部署：占位（后续补）
	 * action_button("end_supply")
	 * action_button("finish_production")
	 * action_button("end_redeployment")
	 */
}

/* ---------- 阵营面板 / 油桶按钮（M0 占位实现） ---------- */
function update_war_plan() {
	const host = document.getElementById("war_plan")
	if (!host) return
	const v = view.war_plan
	const report = view.war_report
	host.hidden = !v && !report
	host.replaceChildren()
	if (host.hidden) return
	function add(parent,tag,text,cls) {
		const node = document.createElement(tag)
		if (text) node.textContent = text
		if (cls) node.className = cls
		parent.appendChild(node)
		return node
	}
	function button(parent,label,key,cls) {
		const option = v.ticket + ":" + key
		if (!view.actions?.war_order?.includes(option)) return
		const b = add(parent,"button",label,cls)
		b.type = "button"
		b.dataset.order = key
		b.onclick = () => send_action("war_order",option)
		return b
	}
	if (report) {
		const box = add(host,"details",null,"war_report")
		add(box,"summary","宣战记录与行动义务")
		for (const r of report.rows) {
			add(box,"strong",report.names[r.by] + " · " + r.cost + " BRP")
			for (const n of r.nations) add(box,"div",report.names[n] + " · " + (r.withdrawn ? "退让" :
				r.revoked.includes(n) ? "未履行，已撤销" : r.evidence[n] || (r.cost ? "本回合须进入或攻击" : "免行动义务")))
		}
	}
	if (!v) return
	const names = v.names
	if (v.step === "open") {
		button(host,v.seat === "AX" ? "宣战" : "盟军联合宣战","open","war_open")
		add(host,"small","首次行动前可用")
		return
	}
	add(host,"h3",v.seat + " · " + ({draft:"宣战计划",support:"德国表态",escalate:"苏联回应",deploy:"小国初设"})[v.step])
	if (v.step === "draft") {
		add(host,"p","有效美轴张力 " + v.usat + "　苏德张力 " + v.rgt)
		const nav = add(host,"nav")
		const selected = v.countries.find(c=>c.by === host.dataset.nation) || v.countries[0]
		for (const c of v.countries) {
			const count = c.choices.filter(r=>r.chosen).length
			const b = add(nav,"button",names[c.by] + (count ? " (" + count + ")" : ""))
			b.type = "button"
			b.dataset.nation = c.by
			b.setAttribute("aria-pressed", String(c === selected))
			b.onclick = () => { host.dataset.nation = c.by; update_war_plan() }
		}
		add(host,"p",names[selected.by] + " · 支付后 " + selected.balance + " BRP，赤字上限 " + selected.credit)
		const choices = add(host,"div",null,"war_choices")
		const blocked = add(host,"details")
		add(blocked,"summary","查看受限目标和原因")
		for (const r of selected.choices) {
			const label = r.label + " · " + r.cost
			if (r.disabled && !r.chosen) add(blocked,"div",r.label + " · " + r.disabled)
			else {
				const b = button(choices,(r.chosen ? "✓ " : "") + label,r.by + ":" + r.id)
				if (b) b.setAttribute("aria-pressed",String(r.chosen))
			}
		}
		const footer = add(host,"div",null,"war_controls")
		button(footer,"取消","cancel")
		button(footer,v.seat === "AW" ? "交由苏联确认" : "确认本方宣战","confirm","war_confirm")
	} else if (v.step === "deploy") {
		const p = v.piece
		add(host,"p",names[v.country] + (p ? " · 剩余 " + v.left + " 枚" : " · 部署完毕"))
		if (p) {
			add(host,"strong",p.face || p.code.toUpperCase() + " " + p.cf)
			add(host,"p","选择合法部署格。首枚地面单位须驻守首都。")
			const choices = add(host,"div",null,"war_choices")
			for (const cell of v.places) button(choices,cell.label,"place:" + cell.x)
		}
		const footer = add(host,"div",null,"war_controls")
		button(footer,"撤回部署","undo")
		button(footer,"无合法位置，移除","eliminate")
		button(footer,"完成部署","ready","war_confirm")
	} else {
		add(host,"p","苏联对" + names[v.target] + "宣战，已支付 10 BRP。")
		if (v.step === "support") {
			button(host,"德国支持","support")
			button(host,"不支持","decline")
		} else {
			add(host,"p","德国支持该国。退让时已付费用不退。")
			button(host,"再付 35 BRP 对德宣战","escalate")
			button(host,"退让","withdraw")
		}
	}
}

function update_year_plan() {
	const host = document.getElementById("year_plan")
	if (!host) return
	const y = view.year_start
	host.hidden = !y
	host.replaceChildren()
	const names = { de: "德国", it: "意大利", uk: "英国", fr: "法国", ru: "苏联", us: "美国" }
	function add(parent, tag, text) {
		const node = document.createElement(tag)
		node.textContent = text || ""
		parent.appendChild(node)
		return node
	}
	function regionChanges(parent, data) {
		for (const r of data.changes || []) {
			const box = add(parent, "section", r.label + " · 原收益 " + (names[r.previous] || "无") +
				"，现控制 " + (names[r.controller] || "无") + "，本年归 " + (names[r.recipient] || "无"))
			if (r.contested) add(box, "strong", "冬季争夺，待轴心春季战斗结束确认")
		}
		if (data.modifiers?.length) {
			const log = add(parent,"details")
			add(log, "summary", "张力明细 · " + data.modifiers.length + " 项")
			for (const r of data.modifiers)
				add(log,"div","第 " + (r.turn + 1) + " 回合 · " + r.key + "，苏德 " + r.rgt + "，美轴 " + r.usat)
		}
	}
	const record = document.getElementById("year_record")
	if (record) {
		const bills = view.year_records || []
		const regions = view.region_accounts
		record.hidden = !bills.length && !regions?.journal.length && !regions?.pending.length
		const body = document.getElementById("year_record_body")
		const selected = body.dataset?.year
		const filter = body.dataset?.seatFilter || ""
		body.replaceChildren()
		document.getElementById("year_record_title").textContent = bills.length ?
			bills.at(-1).year + " 年度账单与地区调账" : "地区调账"
		if (bills.length) {
			const bill = bills.find(b => String(b.year) === selected) || bills.at(-1)
			if (bills.length > 1) {
				const menu = add(add(body,"label","查阅年度"), "select")
				menu.id = "year_history"
				for (const b of bills) add(menu,"option",String(b.year)).selected = b === bill
				menu.onchange = () => { body.dataset.year = menu.value; update_year_plan() }
			}
			const seats = Object.keys(bill.orders)
			if (seats.length > 1) {
				const selector = add(add(body,"label","查阅分配"),"select")
				selector.id = "year_seat_filter"
				for (const key of ["", ...seats]) {
					const option = add(selector,"option",key || "全部席位")
					option.value = key
					option.selected = key === filter
				}
				selector.onchange = () => { body.dataset.seatFilter = selector.value; update_year_plan() }
			}
			regionChanges(body, bill)
			for (const [seat, orders] of Object.entries(bill.orders)) {
				if (seats.length > 1 && filter && filter !== seat) continue
				const box = add(body, "section")
				box.dataset.seat = seat
				add(box, "strong", seat + " · 秘密分配")
				for (const type of ["rp", "dp"]) {
					const items = Object.entries(orders).filter(([k]) => k.startsWith(type))
					add(box, "div", (type === "rp" ? "科研 " : "外交 ") +
						(items.map(([k, n]) => {
							const alias = bill.names?.[seat]?.[k.replace(/^dp_rp/, "rp")]
							return (bill.labels[k] || k) + " ×" + n + (alias ? "〔" + alias + "〕" : "")
						}).join("、") || "无"))
				}
			}
			for (const r of bill.rows) {
				const box = add(body, "section")
				add(box, "strong", names[r.n] + " · 年初 " + r.total + " BRP")
				add(box, "div", "基值 " + r.nextBase + "，地区净收入 " + r.income + "，赤字结转 " + r.carried)
				add(box, "div", "建造上限 " + r.limit + "，科研 " + r.rp + "，外交 " + r.dp)
			}
		}
		for (const item of regions?.pending || [])
			add(body,"section",item.label + " · " + (names[item.controller] || "无") + "控制，" +
				(item.previous ? "等待" + names[item.previous] + "夺回" : "待下次回合核对收入"))
		if (regions?.journal.length) {
			const box = add(body, "section")
			box.id = "area_journal"
			add(box, "strong", "地区调账 · 最近在前")
			for (const r of regions.journal.slice().reverse()) {
				add(box,"div","第 " + (r.turn + 1) + " 回合 " + names[r.nation] + " " +
					(r.delta > 0 ? "+" : "") + r.delta + " BRP · " +
					r.items.map(i => i.label + " " + i.cause + " " + i.amount).join("、"))
			}
		}
	}
	if (!y) return
	const actions = view.actions.year_order || []
	const cmd = key => y.ticket + ":" + key
	function select(parent, label, key, current, max) {
		const row = add(parent, "label", label)
		const menu = add(row, "select")
		menu.dataset.key = key
		for (let i = 0; i <= max; i++) {
			if (current !== i && !actions.includes(cmd(key + ":" + i))) continue
			const option = add(menu, "option", String(i))
			option.value = String(i)
			option.selected = current === i
		}
		menu.disabled = !max
		menu.onchange = () => send_action("year_order", cmd(key + ":" + menu.value))
	}
	const economy = y.step === "economy"
	add(host, "h3", y.year + " · " + y.s + (economy ? " 年度核算" : " 秘密分配"))
	if (y.issues.length) {
		add(host, "section", "待补齐 · " + y.issues.join("、"))
		return
	}
	if (economy) {
		add(host, "section", "冬末苏德张力 " + y.RGT + " · 美轴 " + y.actual + " 掷 " + y.die + " → " + y.USAT +
			"。增长用油每份支持 5 BRP，现有 " + y.oil + " 份" + (y.tracked ? "。" : "（初期免追踪）。"))
		regionChanges(host, y)
		if (y.tracked) add(host,"section","储油上限 " + y.cap + " 份，增长后剩余 " +
			(y.oil - y.rows.reduce((n,r) => n + r.used,0)) + " 份")
		for (const r of y.rows) {
			const box = add(host, "section")
			add(box, "strong", names[r.n] + "　年度 " + r.total + " · 建造上限 " + r.limit)
			add(box, "div", "冬末 " + r.balance + "，未建扣减 " + r.deduction + "，增长率 " + r.rate + "%")
			add(box, "div", "基值 " + r.base + " → " + r.nextBase + "，地区净收入 " + r.income)
			if (r.reduction || r.carried) add(box, "div", "赤字减基值 " + r.reduction + "，结转扣除 " + r.carried)
			if (r.raw > r.possible) add(box, "div", "征服收入限制增长 " + r.raw + " → " + r.possible)
			if (r.max) select(box, "增长 +" + r.growth + " · 用油份数", r.n, r.used, r.max)
			const details = add(box, "details")
			add(details, "summary", "明细 · 科研 " + r.rp + " / 外交 " + r.dp)
			add(details, "div", r.areas.map(a => a.label + " " + a.value).join("、") || "无地区收入")
			add(details, "div", "控制权外交修正 " + r.dpControl)
		}
	} else {
		add(host, "section", "首次投入的科研代号可在确认前更换。当前只记录投入，科研判定、外交结果和生产效果尚未启用。")
		for (const type of ["rp", "dp"]) {
			const box = add(host, "section")
			add(box, "strong", (type === "rp" ? "科研" : "外交") + " 剩余 " + y.remaining[type] + " / " + y.budget[type])
			add(box, "div", type === "rp" ? "每类上限 " + y.category : "每个目标上限 " + y.third)
			if (type === "dp") add(box,"div","转情报合计上限 " + y.third + "，与科研点共用单项上限。")
			for (const row of y.projects.filter(r => r.type === type)) {
				select(box, row.label + (row.alias ? "〔" + row.alias + "〕" : ""), row.key, row.n, row.max)
				if (actions.includes(cmd("rename:" + row.key))) {
					const b = add(box,"button","更换代号")
					b.type = "button"
					b.className = "year_rename"
					b.onclick = () => send_action("year_order",cmd("rename:" + row.key))
				}
			}
		}
	}
	const footer = add(host, "div")
	footer.className = "year_controls"
	for (const [key, text] of [["back","撤回编辑"],["reset","重置"],["suggest","补齐分配"],["confirm",economy ? "确认核算" : "确认分配"]]) {
		if (!actions.includes(cmd(key))) continue
		const b = add(footer, "button", text)
		b.type = "button"
		b.className = "year_" + key
		b.onclick = () => send_action("year_order", cmd(key))
	}
}

function update_mobilization_plan() {
	const el = document.getElementById("mobilization_plan")
	if (!el) return
	const plan = view.mobilization_plan
	el.hidden = !plan
	el.replaceChildren()
	if (!plan) return
	function append(parent, tag, text, cls) {
		const node = document.createElement(tag)
		if (cls) node.className = cls
		if (text) node.textContent = text
		parent.appendChild(node)
		return node
	}
	const nation = plan.nation === "it" ? "意大利" : "英国"
	append(el, "h3", nation + "动员　剩余 " + plan.remaining + " / " + plan.budget + " 点")
	append(el, "p", "本季须分完。到期后可建造，建造时支付 BRP。")
	const args = view.actions.mobilize_set || []
	for (const r of plan.rows) {
		const label = append(el, "label", "", "mobilization_row")
		const name = append(label, "span", r.label)
		const due = ["春", "夏", "秋", "冬"][(r.release_turn + 2) % 4]
		append(name, "small", r.price + " 点 × " + r.count + " · " +
			(1939 + Math.floor((r.release_turn + 2) / 4)) + due + "入池")
		const select = append(label, "select")
		select.dataset.key = r.key
		for (let n = 0; n <= r.max; n++) {
			const arg = plan.ticket + ":" + r.key + ":" + n
			if (n !== r.count && !args.includes(arg)) continue
			const option = append(select, "option", String(n))
			option.value = String(n)
			option.selected = n === r.count
		}
		select.disabled = !r.max
		select.addEventListener("change", () => send_action("mobilize_set", plan.ticket + ":" + r.key + ":" + select.value))
	}
	const footer = append(el, "div", "", "mobilization_submit")
	function control(label, verb, arg) {
		const b = append(footer, "button", label)
		b.type = "button"
		b.className = verb
		b.disabled = !arg
		if (arg) b.addEventListener("click", () => send_action(verb, arg))
	}
	control("重置", "mobilize_set", args.find(a => a.endsWith(":reset")))
	control("确认编成", "mobilize_confirm", view.actions.mobilize_confirm?.[0])
}

function update_role_panel() {
	if (!view) return
	update_war_plan()
	update_fleet_setup_panel()
  if (document.getElementById("year_plan")) update_year_plan()
  update_mobilization_plan()
  const mobilization = document.getElementById("mobilization_status")
  if (mobilization) {
    mobilization.hidden = !view.mobilization
    mobilization.textContent = (view.mobilization || []).map(m => {
      const status = !m.applied ? "待动员" : m.legacy ? "旧局仅结算经济" :
        m.orders ? "已编成 " + m.forcePool + " 点" : "待编成 " + m.forcePool + " 点"
      return (m.nation === "it" ? "意大利" : "英国") + " · " + status + "，余额 " + m.balance + " / 基值 " + m.base + " BRP"
    }).join("。")
  }
  const transport = document.getElementById("transport_status")
  if (transport) {
    transport.hidden = !view.transports
    const t = view.transports
    transport.textContent = t ? `西盟共同运输船池：大西洋 ${t.atlantic}，印度洋 ${t.indian}，未建造 ${t.unbuilt}，总池 ${t.total}。` +
      (t.turnStart ? `本回合开始：大西洋 ${t.turnStart.atlantic} / 印度洋 ${t.turnStart.indian}；调配后新位置下回合生效。` : "初设可分配其中 5 艘；默认全放大西洋。") +
      "海军重部署可调配富余运输船；运输任务、建造及短缺结算尚未接入。" : ""
  }
  const initiative = document.getElementById("initiative_status")
  if (initiative) {
    initiative.hidden = !view.initiative
    initiative.textContent = initiative_status_text(view)
  }
	const economy = document.getElementById("national_economy")
  if (economy) {
    economy.hidden = !view.national_brp
    const names = { de: "德国", it: "意大利", uk: "英国", fr: "法国", ru: "苏联", us: "美国" }
    economy.textContent = view.national_brp ? Object.entries(view.national_brp)
      .map(([n, balance]) => (names[n] || n) + " " + balance + " BRP" +
        (view.construction_remaining ? " / 可建造 " + view.construction_remaining[n] : "")).join(" · ") + "。" + view.economy_note : ""
    if (view.test_fixture) economy.textContent += " 测试：" + view.test_fixture.description + (view.test_fixture.target ? "。目标格 " + view.test_fixture.target + " 控制者：" + (view.control?.[view.test_fixture.target] || "未知") : "")
    if (view.minor_built) economy.textContent += " 波兰本季已重建：" + (view.minor_built.pl || 0) + "/2 战力（免费）。"
    if (view.transactions?.length) {
      const t = view.transactions[view.transactions.length - 1]
      economy.textContent += " 最近交易：" + (names[t.nation] || t.nation) + " " + (t.delta > 0 ? "+" : "") + t.delta + " BRP（" + t.reason + "）"
    }
  }
  const status = document.getElementById("turn_status")
	if (status) status.textContent = turn_status_text(view)
	const solo = document.getElementById("role_Solo")
	if (solo) solo.querySelector(".role_stat").textContent = "当前操作 " + view.turn_side
	for (const side of ["AX", "AW", "AS"]) {
		const el = document.getElementById(side + "_supply")
		if (el)
			el.textContent =
				(view.brp && view.brp[side] != null) ? view.brp[side] : "0"
	}
}

function update_fleet_setup_panel() {
	const panel = document.getElementById("fleet_setup_panel")
	if (!panel) return
	const list = document.getElementById("fleet_setup_list")
	const fleets = view.phase === "setup" ? (view.units || []).filter(unit => unit.task_force) : []
	list.replaceChildren()
	panel.hidden = fleets.length === 0
	const actions = view.actions || {}
	function button(label, verb, id) {
		const el = document.createElement("button")
		el.type = "button"
		el.textContent = label
		el.addEventListener("click", () => send_action(verb, id))
		return el
	}
	for (const fleet of fleets) {
		const row = document.createElement("li")
		if (actions.setup_select?.includes(fleet.id))
			row.appendChild(button(fleet.label, "setup_select", fleet.id))
		else
			row.textContent = fleet.label
		if (view.sel === fleet.id && actions.deploy?.length) {
			const ports = document.createElement("ul")
			for (const id of actions.deploy) {
				const port = document.createElement("li")
				port.appendChild(button("改驻 " + (hex_city_name[id] || hex_name[id] || id), "deploy", id))
				ports.appendChild(port)
			}
			row.appendChild(ports)
		}
		list.appendChild(row)
	}
}

function turn_status_text(v) {
	const phases = { setup: "初始配置", declaration: "宣战", mobilization: "动员编成", year_start: "年度结算", movement: "移动", combat: "战斗", deploy: "部署",
		construction: "单位建造", redeployment: "战术重部署", naval_redeployment: "海军重部署",
		strategic_redeployment: "陆军战略重部署", final_tr: "追加战术重部署",
		air: "空军转场", naval: "海军换港", ground: "陆军移动" }
  if (v.a3r_sr_sequence) {
    phases.naval_redeployment = "战略重部署：海军（规则待适配）"
    phases.strategic_redeployment = "战略重部署：陆军 / 空军"
  }
	if (v.phase === "game_over") return "对局结束"
	let text = [v.turn_name, v.turn_side, phases[v.segment || v.phase] || v.phase].join(" · ")
  if (v.allied_phases && ["AW", "AS"].includes(v.turn_side))
    text += v.turn_side === "AW" ? " · 盟军共享阶段 1/2（接下来苏联）" : " · 盟军共享阶段 2/2"
	if (v.phase === "combat") {
		if (v.sequence) return text + " · 下一阶段：单位建造"
		if (!v.next_turn) return text + " · 最后一方回合"
		const nextSeason = v.next_turn.turn !== v.turn ? "下一季 " : ""
		text += " · 结束后由" + nextSeason + v.next_turn.side + " 接手"
	}
	return text
}

function initiative_status_text(v) {
  if (!v.initiative) return ""
  const i = v.initiative
  const reason = { opening: "首季固定轴心先行", tie: "同分沿用上季", brp: "按剩余 BRP 判定" }[i.reason]
  return "本季先手：" + (i.first === "AX" ? "轴心" : "盟军") +
    "；季初轴心 " + i.axis + " / 盟军 " + i.allies + " BRP（" + reason + "）。" +
    "操作顺序：" + (v.allied_phases
      ? (i.first === "AX" ? "轴心 → 盟军（各阶段 AW → AS）" : "盟军（各阶段 AW → AS）→ 轴心")
      : (i.first === "AX" ? "AX → AW → AS" : "AW → AS → AX")) +
    "。宣战仍待实现；苏美仅在已记录对德参战后的季初计入。"
}

/* 图层仅表示陆路连通；海运补给未计入。 */
let supply_state = 0
function update_land_supply_summary() {
	const summary = document.getElementById("land_supply_summary")
	if (!summary) return
	summary.hidden = !supply_state
	if (!supply_state || !view) return
	const counts = { full: 0, partial: 0, none: 0, exempt: 0 }
	for (const u of view.units || [])
		if (u.land_supply) counts[u.land_supply]++
	summary.textContent = view.turn_side + " 陆军 · 陆路补给（未计海运）：全 " + counts.full +
		"，限 " + counts.partial + "，无 " + counts.none + "，免 " + counts.exempt
}

function toggle_supply() {
	supply_state = (supply_state + 1) % 2
	document.body.classList.toggle("show_supply", supply_state === 1)
	document.getElementById("supply_toggle")?.setAttribute("aria-pressed", String(!!supply_state))
	update_land_supply_summary()
}

/* ---------- 13. 日志 ---------- */
function log_side_of_line(s) {
	const m = String(s).match(/^([A-Z]{2})\s/)
	return m ? side_of({ nation: m[1] }) : null
}
function on_log(text, ix) {
	const p = document.createElement("div")
	let s = String(text)
	if (s.startsWith(">")) {
		p.classList.add("i")
		s = s.substring(1)
	}
	if (s.startsWith("#ax ")) {
		p.className = "h4 ax"
		s = s.substring(4)
	} else if (s.startsWith("#aw ")) {
		p.className = "h4 aw"
		s = s.substring(4)
	} else if (s.startsWith("#as ")) {
		p.className = "h4 as"
		s = s.substring(4)
	} else if (s.startsWith(".h1 ")) {
		p.className = "h1"
		s = s.substring(4)
	} else if (s.startsWith(".h2 ")) {
		p.className = "h2"
		s = s.substring(4)
	} else if (s.startsWith(".h3 ")) {
		p.className = "h3"
		s = s.substring(4)
	} else if (s.startsWith(".h4 ")) {
		p.className = "h4"
		s = s.substring(4)
	}
	p.textContent = s
	return p
}

/* ---------- 14. 地图算子图面开关 ---------- */
let unit_view_state = 0
function update_unit_display_button() {
	const button = document.getElementById("unit_button")
	if (!button) return
	button.textContent = unit_view_state ? "显示算子" : "隐藏算子"
	button.title = unit_view_state ? "恢复地图上的算子图面" : "暂时隐藏地图算子的图面"
}

function toggle_unit_display() {
	unit_view_state = (unit_view_state + 1) % 2
	document.body.classList.toggle("units_hidden", unit_view_state === 1)
	if (unit_view_state === 1)
		blur_stack()
	update_unit_display_button()
	render_units()
}

/* ============================================================
 * 【play.css 接口清单】— 待实现
 * ------------------------------------------------------------
 * #map           背景地图（width/height = data.map_width/map_height，
 *                background-image 由 on_init 设置）
 * #units        算子层（绝对定位覆盖 #map）
 * .unit         80×80 + border-width: 6px 5px 6px 5px（与 BEVEL_* 同步）
 *                background-size: 80px 80px
 * .unit.selectable  绿框轮廓（可选中/可点损失）
 * .unit.selected    浅蓝框轮廓（当前选中）
 * .unit.moving      向右倾斜（transform: rotate）
 * .unit.hex_marker  堆叠内标记（如战斗标记）
 * .unit .hq_order / .rail_loaded / .retreat / .out_of_supply
 *                覆盖图层（绝对定位，铺满面）
 * .bevel_<code>  按国家 bevel 色（如 bevel_ge / bevel_ru / bevel_ah…）
 * #movetargets   z=0（黄框边线 SVG 层，被算子遮盖）
 * #movetargets_click  z=60（透明点击层，位于算子之上）
 * .target        单个目标格透明点击块（不留 visual，仅接收事件）
 * #combathexes / #combathexes_click  同上（战斗格专用）
 * #overflow      超堆叠红框（z=0）
 * #focus         展开堆叠的黑底高亮外框（z=100）
 * .targetlines   SVG 描边 path 容器（pointer-events: none）
 * body.units_hidden：地图算子以灰色轮廓显示
 * #actions       按钮容器（row-reverse，撤回恒最右）
 * #log           日志（.h1 / .h3 / .h3.al / .h4 / .i）
 * ============================================================ */
