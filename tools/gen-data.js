/* ============================================================
 * gen-data.js — 从 hex.csv + unit.csv 生成：
 *   - data.js  （服务端：hex 数据 + 单位平行数组）
 *   - units.js （客户端：国家表 + 单位对象数组）
 * ------------------------------------------------------------
 * 运行：node tools/gen-data.js
 * 依赖：无（仅 Node 内置 fs / path）
 * ============================================================ */
"use strict"

const fs   = require("fs")
const path = require("path")

/* CSV 编码自动识别：UTF-8（含 BOM）或 GBK（Excel 另存为“CSV(逗号分隔)”
 * 常见产物）。UTF-8 解码出现替换符 U+FFFD 即判为 GBK，用 iconv-lite 解码。 */
function read_text_smart(file) {
	const buf = fs.readFileSync(file)
	if (buf[0] === 0xEF && buf[1] === 0xBB && buf[2] === 0xBF)
		return buf.toString("utf8")
	const utf = buf.toString("utf8")
	if (!utf.includes("\uFFFD"))
		return utf
	return require("iconv-lite").decode(buf, "gbk")
}

/* ---------- 路径配置 ---------- */
const PROJECT_ROOT = path.join(__dirname, "..")
const HEX_CSV      = path.join(PROJECT_ROOT, "hex.csv")
const UNIT_CSV     = path.join(PROJECT_ROOT, "unit.csv")
const OUTPUT_DATA  = path.join(PROJECT_ROOT, "data.js")
const OUTPUT_UNITS = path.join(PROJECT_ROOT, "units.js")

/* ---------- 简易 CSV 解析 ---------- */
function parse_csv(text) {
	if (text.charCodeAt(0) === 0xFEFF)
		text = text.slice(1)
	const rows = []
	let row = [], field = "", in_quote = false
	for (let i = 0; i < text.length; i++) {
		const ch = text[i]
		if (in_quote) {
			if (ch === '"') {
				if (text[i + 1] === '"') { field += '"'; i++ }
				else in_quote = false
			} else field += ch
		} else {
			if (ch === '"') in_quote = true
			else if (ch === ",") { row.push(field); field = "" }
			else if (ch === "\r") { /* skip */ }
			else if (ch === "\n") { row.push(field); rows.push(row); row = []; field = "" }
			else field += ch
		}
	}
	if (field.length || row.length) { row.push(field); rows.push(row) }
	return rows
}

/* ---------- 数值 / 字符串工具 ---------- */
function to_num(s) {
	if (s === "" || s === undefined || s === null) return null
	const n = Number(s)
	return Number.isFinite(n) ? n : null
}
function to_str(s) {
	if (s === "" || s === undefined || s === null) return null
	return String(s).trim() || null
}
function put(obj, id, val) {
	if (val !== null && val !== undefined && val !== "")
		obj[id] = val
}
function json_sparse(obj) {
	const keys = Object.keys(obj)
	if (keys.length === 0) return "{}"
	const parts = keys.map(k => `  ${JSON.stringify(k)}: ${JSON.stringify(obj[k])}`)
	return "{\n" + parts.join(",\n") + "\n}"
}

/* ============================================================
 * 一、读 hex.csv → hex 数据
 * ============================================================ */
console.log("[gen-data] 读入 hex.csv：", HEX_CSV)
if (!fs.existsSync(HEX_CSV)) {
	console.error("[gen-data] hex.csv 不存在")
	process.exit(1)
}
const hex_rows = parse_csv(read_text_smart(HEX_CSV))
const hex_header = hex_rows[0]

/* ---------- 列索引：直接用序号（避开中文列名匹配问题）----------
 * hex.csv 列顺序（0-based）：
 *   0  hex_id
 *   1  name
 *   2  exists
 *   3  地形
 *   4  陆地地形
 *   5  所属国家
 *   6  陆地部分所属战线
 *   7  海洋部分所属战线
 *   8  是否可登陆格
 *   9  地图格BRP
 *   10 工厂数量
 *   11 城市数量
 *   12 红色城市数量
 *   13 港口数量
 *   14 锚地数量
 *   15 是否首都
 *   16 主要城市名称
 *   17 无限补给源数量
 *   18 部分补给源数量
 *   19 小国补给源数量
 *   20 油田数量
 *   21 要塞等级
 *   22 海防等级
 *   23~ 格边（暂不用）
 */
const HC = {
	hex_id:       0,
	name:         1,
	exists:       2,
	terrain:      3,
	landform:     4,
	nation:       5,
	land_front:   6,
	sea_front:    7,
	invadable:    8,
	brp:          9,
	factory:      10,
	city:         11,
	red_city:     12,
	port:         13,
	anchorage:    14,
	capital:      15,
	city_name:    16,
	supply_inf:   17,
	supply_part:  18,
	supply_minor: 19,
	oil:          20,
	fort:         21,
	coastal_fort: 22,
}

const all_hexes = []
const hex_exists = []
const hex_name = {}
const hex_terrain = {}
const hex_landform = {}
const hex_nation = {}
const hex_land_front = {}
const hex_sea_front = {}
const hex_invadable = {}
const hex_brp = {}
const hex_factory = {}
const hex_city = {}
const hex_red_city = {}
const hex_port = {}
const hex_anchorage = {}
const hex_capital = {}
const hex_city_name = {}
const hex_supply_inf = {}
const hex_supply_part = {}
const hex_supply_minor = {}
const hex_oil = {}
const hex_fort = {}
const hex_coastal_fort = {}

for (let i = 1; i < hex_rows.length; i++) {
	const r = hex_rows[i]
	if (!r || r.length === 0) continue
	const id_str = String(r[HC.hex_id] || "").trim()
	if (!id_str) continue
	const id = Number(id_str)
	if (!Number.isFinite(id)) continue

	all_hexes.push(id)
	hex_exists.push(to_num(r[HC.exists]) || 0)
	hex_name[id] = to_str(r[HC.name]) || ""

	const t = to_num(r[HC.terrain])
	if (t !== null) hex_terrain[id] = t
	const lf = to_num(r[HC.landform])
	if (lf !== null) hex_landform[id] = lf

	/* hex.csv 国籍已由人工统一为 de（2026-10-15）；此处保留兜底归一，
	 * 防旧数据/后续编辑再混入 ge。unit.csv 德国行仍用 ge，见下方另归一。 */
	let nat = to_str(r[HC.nation])
	if (nat === "ge") nat = "de"
	put(hex_nation, id, nat)
	put(hex_land_front,   id, to_num(r[HC.land_front]))
	put(hex_sea_front,    id, to_num(r[HC.sea_front]))
	put(hex_invadable,    id, to_num(r[HC.invadable]))
	put(hex_brp,          id, to_num(r[HC.brp]))
	put(hex_factory,      id, to_num(r[HC.factory]))
	put(hex_city,         id, to_num(r[HC.city]))
	put(hex_red_city,     id, to_num(r[HC.red_city]))
	put(hex_port,         id, to_num(r[HC.port]))
	put(hex_anchorage,    id, to_num(r[HC.anchorage]))
	put(hex_capital,      id, to_num(r[HC.capital]))
	put(hex_city_name,    id, to_str(r[HC.city_name]))
	put(hex_supply_inf,   id, to_num(r[HC.supply_inf]))
	put(hex_supply_part,  id, to_num(r[HC.supply_part]))
	put(hex_supply_minor, id, to_num(r[HC.supply_minor]))
	put(hex_oil,          id, to_num(r[HC.oil]))
	put(hex_fort,         id, to_num(r[HC.fort]))
	put(hex_coastal_fort, id, to_num(r[HC.coastal_fort]))
}
console.log("[gen-data] hex.csv 解析：", all_hexes.length, "格")

/* ============================================================
 * 二、读 unit.csv → 单位数据
 * ============================================================ */
console.log("[gen-data] 读入 unit.csv：", UNIT_CSV)
if (!fs.existsSync(UNIT_CSV)) {
	console.error("[gen-data] unit.csv 不存在")
	process.exit(1)
}
const unit_rows = parse_csv(read_text_smart(UNIT_CSV))
const unit_header = unit_rows[0]

const UC = {}
for (let i = 0; i < unit_header.length; i++)
	UC[unit_header[i]] = i

const need = ["序号", "名字", "国籍", "类别", "战力", "速度", "图片名称"]
for (const k of need) {
	if (UC[k] === undefined) {
		console.error("[gen-data] unit.csv 缺列：", k)
		process.exit(1)
	}
}
const UC_PARTISAN = UC["游击队可放置国家"]

// gen-data.js 的阵营划分
const AX_CODES = new Set(["de", "it", "li"])           // li 归 AX
const AS_CODES = new Set(["ru"])
const AW_CODES = new Set([
	// 主国
	"us", "uk", "fr", "pl",
	// 英联邦
	"za", "ca", "at", "in",
	// 英国殖民地（开局）
	"ps", "tj", "ab", "kw", "ir", "eg",
	// 法国殖民地（开局）
	"ag", "tn", "mo", "ls",
])
// 其余 → NEUTRAL

function initial_side_of(code) {
	if (AX_CODES.has(code)) return "AX"
	if (AS_CODES.has(code)) return "AS"
	if (AW_CODES.has(code)) return "AW"
	return "NEUTRAL"
}
function bevel_of(code) {
	// 殖民地的 bevel 用控制方色
	if (AX_CODES.has(code)) return "ax"
	if (AS_CODES.has(code)) return "as"
	if (AW_CODES.has(code)) return "aw"
	return "neutral"
}

/* ---------- 国家中文名 ---------- */
const NATION_NAMES = {
	ru: "苏联", de: "德国", us: "美国", uk: "英国", it: "意大利",
	fr: "法国", pl: "波兰", es: "西班牙", ro: "罗马尼亚", tr: "土耳其",
	hu: "匈牙利", yu: "南斯拉夫", gr: "希腊", fi: "芬兰", sy: "瑞典",
	ua: "乌克兰", be: "比利时", bg: "保加利亚", no: "挪威", nl: "荷兰",
	za: "南非", ca: "加拿大", at: "澳新", in: "印度",
	// 殖民地
	li: "利比亚",
	ps: "巴勒斯坦", tj: "外约旦", ab: "阿拉伯", kw: "科威特",
	ir: "伊拉克", eg: "埃及",
	ag: "阿尔及利亚", tn: "突尼斯", mo: "摩洛哥", ls: "叙利亚",
	// 其他
	ie: "爱尔兰", pt: "葡萄牙", dm: "丹麦", bs: "波罗的海", lb: "卢森堡", pe: "波斯",
}

const nations_by_code = {}
for (let r = 1; r < unit_rows.length; r++) {
	const code = String(unit_rows[r][UC["国籍"]] || "").trim()
	if (!code || nations_by_code[code]) continue
	nations_by_code[code] = {
		side:  initial_side_of(code),
		bevel: bevel_of(code),
		name:  NATION_NAMES[code] || code,
	}
}
/* 补全未在单位表出现的国家 */
for (const code in NATION_NAMES) {
	if (!nations_by_code[code]) {
		nations_by_code[code] = {
			side:  initial_side_of(code),
			bevel: bevel_of(code),
			name:  NATION_NAMES[code],
		}
	}
}

/* ---------- 兵种代码 → 中文 ---------- */
const TYPE_NAME = {
	inf:  "步兵",
	tank: "装甲",
	mech: "机械化步兵",
	sp:   "空降兵",
	par:  "游击队",
	rep:  "动员兵",
	mc:   "海军陆战队",
	aaf:  "陆航", 
	aasa:  "攻击AAS", 
	aass:  "搜索AAS", 
	aasc:  "掩护AAS", 
	nas:  "海航", 
	jet:  "早期战斗机", 
	jets:  "战斗机", 
	int1:  "截击机",
    strb:  "战略轰炸机", 	
	strbp: "战略轰炸机B",
	atr:  "运输机", 
	airt: "运输机",
	airb:  "空军基地", //无战力，可复制
	int:  "截击机",
	jets1: "战斗机I",
	jets2: "战斗机II",
	jets3: "战斗机III",
}
/* 海航族（NAS）：官方 18.11 按 3 单位 = 1 战力容量折算 → 1 点/战力。
 * ASW（第 9 轮更正为反潜战舰、第 11 轮迁出空军清单）：属海军战略单位，
 * 见下方 naval_types 分类，不再作为空军人型。 */
const NAIR_CODES = new Set(["nas"])
function air_cost(code) {
	return NAIR_CODES.has(code) ? 1 : 3   // 27.11：每战力的 BRP
}
/* 第 11 轮迁出空军清单的人型（海军图集接管） */
const NAVAL_MOVED_CODES = new Set(["asw"])
/* 运输机（第 9 轮）：每枚只承载 1 战力（cf_max=1 → 不合并/不拆分）；
 * 底图自带战力与速度数字，客户端不再合成文字面；每建造 1 战力 = 新算子。 */
const TRANSPORT_CODES = new Set(["atr", "airt"])
/* 战略空军单位（第 9 轮）：战略轰炸机 / 截击机 / 早期战斗机 / 战斗机
 * —— 显示仅战力数字、下半区居中，不带「-速度」。 */
const STRATEGIC_CODES = new Set(["strb", "strbp", "int", "int1", "jet", "jets",
	"jets1", "jets2", "jets3"])
/* 型展示/模型属性（cf_max / strategic / embedded） */
function air_model(code) {
	return {
		cf_max:    TRANSPORT_CODES.has(code) ? 1 : 5,
		strategic: STRATEGIC_CODES.has(code) ? 1 : 0,
		embedded:  TRANSPORT_CODES.has(code) ? 1 : 0,
	}
}
function class_of(code) {
	if (code === "rep") return "replacement"
	if (code === "par") return "partisan"
	if (code === "aaf") return "air"        // ★ 空军
	return "ground"
}

/* ---------- 空军人型（unit.csv 序号 a 系列行）----------
 * a 行是「人型定义」而非具体算子：一型一行、基础战力 1、可生产输入战力数。
 * 不进入地面平行数组（保持 U0001..U0531 编号稳定）。
 * 注：unit.csv 德国用 ge，统一规范为 de（与算子图片 de_*.png 一致）。 */
const AIR_CODES = new Set([
	"aaf", "aasa", "aass", "aasc", "nas", "jet", "jets", "int1",
	"strb", "atr", "airb",
	/* 他国图片扫描用（unit.csv 暂无对应行） */
	"int", "airt", "strbp", "jets1", "jets2", "jets3",
])
const air_types = []

/* 暂不接入可建造池的人型（后续里程碑制作）：空军基地算子 18.14、
 * 搜索/攻击/掩护 AAS（对空任务与舰载协同属 M3 空中任务范畴）。
 * ASW 第 11 轮已迁出空军 → 海军战略单位清单（naval_types）。 */
const DEFERRED_TYPES = new Set(["airb", "aasa", "aass", "aasc"])

/* ---------- 生成平行数组（服务端 data.js）---------- */
const unit_name = []
const unit_nation = []
const unit_type = []
const unit_class = []
const unit_attack = []
const unit_speed = []
const unit_max_steps = []
const unit_elite = []
const unit_appearance = []
const unit_partisan = []
const unit_vlasov = []     /* 弗拉索夫部（第 9 轮）：单独一类，特殊规则才出场 */

/* ---------- 生成对象数组（客户端 units.js）---------- */
const units = []
let idx = 0

for (let r = 1; r < unit_rows.length; r++) {
	const row = unit_rows[r]
	if (!row || row.length === 0) continue

	const seq      = Number(row[UC["序号"]])
	const name     = String(row[UC["名字"]] || "").trim()
	let   nation   = String(row[UC["国籍"]] || "").trim()
	const cls      = String(row[UC["类别"]] || "").trim()
	const strength = Number(row[UC["战力"]])
	const speed    = Number(row[UC["速度"]])
	let   image    = String(row[UC["图片名称"]] || "").trim()
	const partisan = UC_PARTISAN !== undefined
		? String(row[UC_PARTISAN] || "").trim()
		: ""

	if (!nation || !image) continue
	if (!/\.[a-z0-9]+$/i.test(image)) image += ".png"
	if (nation === "ge") nation = "de"     /* 德国：ge → de 统一 */

/* a 系列人型行 → air_types，不进地面数组 */
	if (AIR_CODES.has(cls)) {
		/* 剧本战力总值（可建造上限的池源）：德国陆航开局 20 战力。
		 * 其余型开局 0（M2 科研+生产解锁后才增加总值）。
		 * TODO M1b：改由剧本部署表统一提供。 */
		const POOL_TOTAL = { aaf: 20 }
		air_types.push({
			code:        cls,
			cn:          TYPE_NAME[cls] || cls,
			nation:      nation,
			file:        image,
			base:        Number.isFinite(strength) ? strength : 0,
			...air_model(cls),          /* cf_max：运输机=1 其余=5（对齐 rules.js） */
			speed:       Number.isFinite(speed) ? speed : 0,
			cost_per_cf: air_cost(cls),
			/* 每战力堆叠点（官方 18.11）：AAF/AAS 类 1 战力=3 点；
			 * NAS 按 3 个 NAS = 1 战力容量折算 → 1 点/战力。 */
			points_per_cf: NAIR_CODES.has(cls) ? 1 : 3,
			producible:  !DEFERRED_TYPES.has(cls), /* 基地/搜索·攻击·掩护AAS 暂不入可建造池 */
			pool_total:  POOL_TOTAL[cls] || 0,    /* 剧本总战力 = 地图 + 池中 + 可建造上限 */
			tech:        null,                    /* TODO M2：科研点解锁 */
		})
		continue
	}

	/* 平行数组 */
	unit_name.push(name)
	unit_nation.push(nation)
	unit_type.push(cls)
	unit_class.push(cls === "rep" || cls === "par" ? 0 : 1)
	unit_attack.push(strength)
	unit_speed.push(speed)
	unit_max_steps.push(speed)
	unit_elite.push(0)
	unit_appearance.push(image.replace(/\.png$/, ""))
	unit_partisan.push(partisan)
	/* 名称含 Vlasov 的德国步兵 = 弗拉索夫部：单独一类（特殊规则出场，M2+）；
	 * 初设/解锁选筹（rules.js ob_pick_ground）自动跳过，由同族后位算子顶替。 */
	const is_vlasov = /vlasov/i.test(name)
	unit_vlasov.push(is_vlasov ? 1 : 0)

	/* 对象数组（客户端） */
	/* A 类（多图层合成）判定：目前仅空军；未来可扩展海军/潜艇等
	 * A 类单位不用 fixed_face，改用 base_face（底图名，不含 .png） */
	const is_a_class = (cls === "aaf")

	const unit_obj = {
		id:         "U" + String(++idx).padStart(4, "0"),
		nation,
		type:       TYPE_NAME[cls] || cls,
		type_code:  cls,
		label:      name,
		level:      strength,
		level_max:  strength,
		level_min:  is_a_class ? 1 : 0,
		speed,
		grid:       null,
		entry:      seq,
		unit_class: class_of(cls),
		fixed_face: is_a_class ? null : image,       // ★ A 类不用 fixed_face
		partisan_country: partisan || null,
		vlasov:       is_vlasov || null,             // ★ 弗拉索夫部标记
	}
	if (is_a_class) {
		/* A 类底图名（不含扩展名）；运行时 play.js 会拼 ".png" */
		unit_obj.base_face = image.replace(/\.png$/, "")
	}
	units.push(unit_obj)
}

console.log("[gen-data] unit.csv 解析：", units.length, "个单位")

/* ---------- 他国空军底图：images/AIR/<国籍_人型>.png → air_types ----------
 * unit.csv 目前只有德国 a 系列行；其余国家（含中立）由底图生成「信息行」
 * （pool_total 0，暂无剧本战力，M2 剧本表接入后可部署）。
 * xx 国籍为备用底图（给未单独制作 AAS/运输机的国家适配用），暂缓不制作。
 * 底图同步复制到 counters/（与德国算子同目录，建造行与 counter_img 共用）。 */
const AIR_IMG_DIR = path.join(__dirname, "..", "images", "AIR")
const COUNTER_DIR = path.join(__dirname, "..", "counters")
{
	const seen_key = new Set(air_types.map(t => t.nation + "|" + t.code))
	let added = 0
	for (const f of fs.readdirSync(AIR_IMG_DIR).sort()) {
		const m = f.match(/^([a-z]{2})_([a-z0-9]+)\.png$/)
		if (!m)
			continue
		const [, nat, code] = m
		if (nat === "xx" || code === "blank")
			continue
		/* 第 11 轮：ASW 迁为海军战略单位（uk_asw.png 并入 images/NAVAL 清单），
		 * AIR 目录残片仅作底图留存，不再生成空军人型 */
		if (NAVAL_MOVED_CODES.has(code))
			continue
		if (seen_key.has(nat + "|" + code))
			continue
		seen_key.add(nat + "|" + code)
		/* 速度（第 9 轮·欧洲剧本）：除德国外 AAF 一律 4 速、NAS 一律 3 速；
		 * 其余型暂 0（战略型/运输机显示不带速度，不受影响）。 */
		air_types.push({
			code,
			cn:          TYPE_NAME[code] || code,
			nation:      nat,
			file:        f,
			base:        1,
			...air_model(code),
			speed:       code === "aaf" ? 4 : code === "nas" ? 3 : 0,
			cost_per_cf: air_cost(code),
			points_per_cf: NAIR_CODES.has(code) ? 1 : 3,
			producible:  !DEFERRED_TYPES.has(code),
			pool_total:  0,
			tech:        null,
		})
		const dst = path.join(COUNTER_DIR, f)
		if (!fs.existsSync(dst))
			fs.copyFileSync(path.join(AIR_IMG_DIR, f), dst)
		added++
	}
	console.log("[gen-data] 他国空军型新增：", added, "（底图已复制到 counters/）")
}

/* ---------- RS08-EuroForces.pdf「At St」行 → 剧本初设表 rs08_setup ----------
 * 语义（已用本表 unit.csv 计数锚定）：
 *   军栏 [n] = 算子「枚数」；空军栏 [f] = 战力「值」累计。
 *   表头 n[f] 型单元格 = 增 n 枚 → 累计 f（军栏累计枚数 / 空栏累计战力）。
 * ground 键 = 图片族名（RS08 列名 X-Y 转族名：Y≥5 → X o Y，否则 X x Y；
 *   1m3/1n3 照抄）。air 项 = [人型, 战力]；人型按 air_types 实际 code 解析
 *   （德国 Int 行 code 为 int1，Air T 为 atr）。
 * 暂缓（TODO）：NAT 栏（无算子美术）、英 Tr 运输船（unit.csv 无行）、
 *   海军 Subs/SBP/ASW 列（M3 接入）。
 * bases=空军基地初设枚数（RS08 各表头 Airbases 总数：de4/it2/fr2/uk3/ru3，
 *   初设仅放置：德国 2 枚柏林周围邻格（base_spread），其余 1 枚首都格）。 */
const RS08_SETUP = {
	stages: [
		{ actor: "AW", label: "波兰（由 AW 代布）", scope: ["pl"] },
		{ actor: "AX", label: "轴心国（德/意）", scope: ["de", "it"] },
		{ actor: "AW", label: "西盟（英/法）", scope: ["uk", "fr"] },
		{ actor: "AS", label: "苏联", scope: ["ru"] },
	],
	alias: { po: "pl" }, /* hex.csv 波兰国籍 po ↔ 算子/空军图 pl */
	nations: {
		/* 键序 = 预置实例化序（A# 编号）：de 最前保住 A1-A4=德 AAF 语义 */
		de: { capital: "Berlin", bases: 2, base_spread: true,
			air: [["aaf", 20], ["airt", 1]],   /* 无 1 战力截击机（用户更正 2026-10-16） */
			ground: { "4o6": 4, "1x3": 1, "3x3": 14 } },
		it: { capital: "Rome", bases: 1,
			air: [["aaf", 5], ["nas", 1]],
			ground: { "2o5": 1, "1x3": 5, "2x3": 2, "3x3": 1 } },
		uk: { capital: "London", bases: 1,
			air: [["nas", 11], ["aaf", 8], ["strb", 1]],
			ground: { "2o5": 2, "3x4": 2 } },
		fr: { capital: "Paris", bases: 1,
			air: [["aaf", 5]],
			ground: { "3o5": 1, "1x3": 3, "2x3": 14 } },
		ru: { capital: "Moscow", bases: 1,
			air: [["aaf", 11]],
			ground: { "3o5": 4, "1x3": 11, "2x3": 5, "3x3": 4 } },
		pl: { capital: "Warsaw", bases: 0,
			air: [["aaf", 2]],
			ground: { "1x3": 7, "2x3": 3 } },
	},
}

/* 逻辑人型名 → air_types 实际 code 的候选（de：int→int1、airt→atr） */
const AIR_LOGICAL_ALIAS = {
	int: ["int", "int1"],
	airt: ["airt", "atr"],
	aaf: ["aaf"], nas: ["nas"], strb: ["strb"],
}

/* 解析 + 覆盖 pool_total（At St 战力值 = 剧本总值；增援/生产扩池归 M2b） */
{
	const resolved = {}
	for (const nat of Object.keys(RS08_SETUP.nations)) {
		const tbl = RS08_SETUP.nations[nat]
		resolved[nat] = { capital: tbl.capital, bases: tbl.bases,
			base_spread: !!tbl.base_spread, air: [], ground: tbl.ground }
		for (const [logic, cf] of tbl.air) {
			const cands = AIR_LOGICAL_ALIAS[logic] || [logic]
			let hit = null
			for (const c of cands) {
				hit = air_types.find(t => t.nation === nat && t.code === c)
				if (hit)
					break
			}
			if (!hit) {
				console.warn("[gen-data] RS08 空军型缺底图/人型，跳过：", nat, logic)
				continue
			}
			hit.pool_total = cf
			hit.producible = true    /* 剧本国开局人型入可建造池（孤立重建回补用） */
			resolved[nat].air.push({ code: hit.code, cf })
		}
	}
	RS08_SETUP.nations = resolved
}

/* ============================================================
 * 海军底图清单：images/NAVAL → naval_types（备用池 + 第 11 轮建造接入）
 * 命名两类：
 *   国籍_类型(2~4字母)战力(数字)[_舰名].png → 固定战力算子（参考地面：底图即算子）
 *   国籍_类型(2~4字母).png               → 可变战力算子（A 类多图层合成面）
 *
 * ---------- 海军 A 类两小类（第 11 轮，用户分类更正） ----------
 * 战略单位（战力显示类似空军战略单位，单数字居中）：
 *   ASUB / SUB  → 战力数字在算子上半区中央；建造落点 = 阵营国家本土港口格
 *                 或 大西洋SW盒子
 *   ASW / CVE / NTR → 战力数字在下半区中央（同战略轰炸机）；建造落点 =
 *                 只可落 大西洋SW盒子 或 印度洋SW盒子
 * 战列类 DD / CA → 显示「DD/CA + 战力值(1-10)」于下半区；CA 战力只能 2 的倍数
 *                 （cf_step=2）；底图已印战力数字的固定面（小国 dd1/ca2）
 *                 只显示底图（embedded）。
 * DD/CA 建造落点规则未定（M3 船厂表接入），当前 producible=false。 */
const NAVAL_STRAT_TOP = new Set(["sub", "asub"])
const NAVAL_STRAT_BOTTOM = new Set(["asw", "cve", "ntr"])
const NAVAL_LINE = new Set(["dd", "ca"])
const NAVAL_CN = {
	sub: "潜艇", asub: "反潜艇", asw: "反潜战舰", cve: "护航航母", ntr: "运输船",
	dd: "驱逐舰", ca: "巡洋舰",
}
const naval_types = []
{
	/* 第 11 轮：ASW 反潜战舰迁出空军图集 → 并入海军清单（uk_asw.png 复制） */
	const asw_src = path.join(__dirname, "..", "images", "AIR", "uk_asw.png")
	const asw_dst = path.join(__dirname, "..", "images", "NAVAL", "uk_asw.png")
	if (fs.existsSync(asw_src) && !fs.existsSync(asw_dst))
		fs.copyFileSync(asw_src, asw_dst)
	const NAV_DIR = path.join(__dirname, "..", "images", "NAVAL")
	for (const f of fs.readdirSync(NAV_DIR).sort()) {
		if (!/\.png$/i.test(f))
			continue
		const nat = f.match(/^([a-z]{2})_/)
		if (!nat || nat[1] === "xx")
			continue
		let m = f.match(/^([a-z]{2})_([a-z]{2,4})\.png$/)
		if (m) {
			naval_types.push({ file: f, nation: m[1], type: m[2],
				cf: null, ship: null, variable: 1 })
			continue
		}
		m = f.match(/^([a-z]{2})_([a-z]{2,4})(\d+)(?:_(.+))?\.png$/)
		if (m) {
			naval_types.push({ file: f, nation: m[1], type: m[2],
				cf: Number(m[3]), ship: m[4] || null, variable: 0 })
			continue
		}
		console.warn("[gen-data] 跳过未识别的海军命名：", f)
	}
	/* 分类标注：nav_kind / cf_pos / embedded / producible / 建造参数 */
	for (const t of naval_types) {
		if (NAVAL_STRAT_TOP.has(t.type)) {
			t.nav_kind = "strategic"; t.cf_pos = "top"
		} else if (NAVAL_STRAT_BOTTOM.has(t.type)) {
			t.nav_kind = "strategic"; t.cf_pos = "bottom"
		} else if (NAVAL_LINE.has(t.type)) {
			t.nav_kind = "line"; t.cf_pos = "bottom"
		} else {
			t.nav_kind = null; t.cf_pos = null
		}
		/* 底图已印战力数字（DD/CA 小国固定面）→ 只显底图 */
		t.embedded = (t.nav_kind === "line" && !t.variable) ? 1 : 0
		t.cn = NAVAL_CN[t.type] || t.type
		/* 战略 5 型可建造（交战国本土侧），直落格；
		 * DD/CA 第 12 轮改走船厂表两段式（27.712）→ shipyard 标记，
		 * producible 仍 0（不走直落格动词，build_naval 由 shipyard 分支接管）。 */
		t.producible = (t.nav_kind === "strategic" &&
			initial_side_of(t.nation) !== "NEUTRAL") ? 1 : 0
		t.shipyard = (t.nav_kind === "line" &&
			initial_side_of(t.nation) !== "NEUTRAL") ? 1 : 0
		t.cost_per_cf = 3                 /* 27.72：每战力总造价 */
		t.cf_min = 1
		t.cf_max = t.nav_kind ? 10 : (t.cf || 0)   /* 战力值 1-10（用户规则） */
		t.cf_step = t.type === "ca" ? 2 : 1         /* CA 只可 2 的倍数 */
	}
	console.log("[gen-data] 海军算子清单：", naval_types.length, "条（战略可建造",
		naval_types.filter(t => t.producible).length, "型）")
}

/* ============================================================
 * 三、输出 data.js（服务端）
 * ============================================================ */
const data_out = `// DON'T EDIT - AUTOGENERATED
// 生成脚本：tools/gen-data.js
// 生成时间：${new Date().toISOString()}

/* ============================================================
 * 地图格数据（来源：hex.csv）
 * ============================================================ */

const all_hexes = ${JSON.stringify(all_hexes)}
const hex_exists = ${JSON.stringify(hex_exists)}
const hex_name = ${JSON.stringify(hex_name)}

/* 地形：1=海洋 2=海岸 3=陆地 */
const hex_terrain = ${json_sparse(hex_terrain)}

/* 陆地地形：1=平原 2=森林 3=山地 4=沼泽 */
const hex_landform = ${json_sparse(hex_landform)}

/* 所属国家 */
const hex_nation = ${json_sparse(hex_nation)}

/* 陆地部分所属战线：1=西线 2=东线 3=地中海战线 */
const hex_land_front = ${json_sparse(hex_land_front)}

/* 海洋部分所属战线 */
const hex_sea_front = ${json_sparse(hex_sea_front)}

/* 可登陆格 */
const hex_invadable = ${json_sparse(hex_invadable)}

/* BRP / 工厂 / 城市 / 港口等 */
const hex_brp = ${json_sparse(hex_brp)}
const hex_factory = ${json_sparse(hex_factory)}
const hex_city = ${json_sparse(hex_city)}
const hex_red_city = ${json_sparse(hex_red_city)}
const hex_port = ${json_sparse(hex_port)}
const hex_anchorage = ${json_sparse(hex_anchorage)}
const hex_capital = ${json_sparse(hex_capital)}
const hex_city_name = ${json_sparse(hex_city_name)}
const hex_supply_inf = ${json_sparse(hex_supply_inf)}
const hex_supply_part = ${json_sparse(hex_supply_part)}
const hex_supply_minor = ${json_sparse(hex_supply_minor)}
const hex_oil = ${json_sparse(hex_oil)}
const hex_fort = ${json_sparse(hex_fort)}
const hex_coastal_fort = ${json_sparse(hex_coastal_fort)}

/* ============================================================
 * 单位数据（来源：unit.csv，平行数组，服务端使用）
 * ============================================================ */

const unit_name = ${JSON.stringify(unit_name)}
const unit_nation = ${JSON.stringify(unit_nation)}
const unit_type = ${JSON.stringify(unit_type)}
const unit_class = ${JSON.stringify(unit_class)}
const unit_attack = ${JSON.stringify(unit_attack)}
const unit_speed = ${JSON.stringify(unit_speed)}
const unit_max_steps = ${JSON.stringify(unit_max_steps)}
const unit_elite = ${JSON.stringify(unit_elite)}
const unit_appearance = ${JSON.stringify(unit_appearance)}
const unit_partisan = ${JSON.stringify(unit_partisan)}
const unit_vlasov = ${JSON.stringify(unit_vlasov)}

/* ============================================================
 * 空军人型（来源：unit.csv a 系列行，可变战力算子）
 * ============================================================ */

const air_types = ${JSON.stringify(air_types)}

/* ============================================================
 * 海军算子清单（images/NAVAL，备用算子池展示；M3 接入游戏）
 * ============================================================ */

const naval_types = ${JSON.stringify(naval_types)}

/* ============================================================
 * RS08 剧本初设表（Europe 战役 At St；见 tools/gen-data.js 注释）
 * ============================================================ */

const rs08_setup = ${JSON.stringify(RS08_SETUP, null, 1)}

if (typeof module !== 'undefined')
	module.exports = {
		all_hexes, hex_exists, hex_name,
		hex_terrain, hex_landform, hex_nation,
		hex_land_front, hex_sea_front, hex_invadable,
		hex_brp, hex_factory, hex_city, hex_red_city,
		hex_port, hex_anchorage, hex_capital, hex_city_name,
		hex_supply_inf, hex_supply_part, hex_supply_minor,
		hex_oil, hex_fort, hex_coastal_fort,
		unit_name, unit_nation, unit_type, unit_class, unit_attack,
		unit_speed, unit_max_steps, unit_elite, unit_appearance, unit_partisan,
		unit_vlasov,
		air_types, naval_types, rs08_setup,
	}
`

fs.writeFileSync(OUTPUT_DATA, data_out, "utf8")
console.log("[gen-data] data.js 已生成：", OUTPUT_DATA)

/* ============================================================
 * 四、输出 units.js（客户端）
 * ============================================================ */
/* ---------- 收集 A 类底图（供客户端预加载）---------- */
const a_class_bases = []
const seen_base = new Set()
for (const u of units) {
	if (u.base_face && !seen_base.has(u.base_face)) {
		seen_base.add(u.base_face)
		a_class_bases.push({ layer: "base", file: u.base_face + ".png" })
	}
}

const units_out = `/* A World At War — 单位数据（自动生成，勿手改）
 * 来源：unit.csv
 * 生成时间：${new Date().toISOString()}
 * 单位总数：${units.length}
 */
"use strict"

;(function () {
	const w = window
	w.data = w.data || {}

	/* 国家表（${Object.keys(nations_by_code).length} 国） */
	w.data.nations_by_code = ${JSON.stringify(nations_by_code, null, 2)}

	/* 单位表（${units.length} 条） */
	w.data.units = ${JSON.stringify(units, null, 2)}

	/* 空军人型表（可变战力算子定义，unit.csv a 系列 + 他国底图扫描） */
	w.data.air_types = ${JSON.stringify(air_types, null, 2)}

	/* 海军算子清单（备用算子池展示，M3 接入游戏） */
	w.data.naval_types = ${JSON.stringify(naval_types, null, 2)}

	/* 素材清单：A 类底图需预加载；B 类无需 */
	w.data.assets = ${JSON.stringify(a_class_bases, null, 2)}
})()
`

fs.writeFileSync(OUTPUT_UNITS, units_out, "utf8")
console.log("[gen-data] units.js 已生成：", OUTPUT_UNITS)

console.log("[gen-data] 全部完成")
