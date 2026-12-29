"use strict"
/* M1 功能自检：数据同步 / 格边 / RS08 初设环节（PL→AX→AW→AS，场上转位）/
 * 空军拆分合并转场 / 可建造上限 / 孤立算子区 / BRP 费用 / 断供转移 / 撤销 /
 * observer 隔离 / JSON 续局
 * 运行：node tools/test-m1.js   （在 awaw 目录下）
 */
const R = require("../rules.js")
const D = require("../data.js")
const H = require("../hexside.js")

let fails = 0
function ok(cond, msg) {
	if (cond)
		console.log("  ✓", msg)
	else {
		fails++
		console.log("  ✗ FAIL:", msg)
	}
}
function act(g, role, verb, arg) {
	return R.action(g, role, verb, arg)
}
function vw(g, role) {
	return R.view(g, role)
}
function air_alive_cf(g, code, nat) {
	return g.air.reduce((s, a) => s + (!a.dead && a.code === code && (!nat || a.nation === nat) ? a.cf : 0), 0)
}
function aaf_entry(v) {
	return v.build.find(t => t.code === "aaf" && t.nation === "de")
}
function id_of(name) {
	for (const x of D.all_hexes)
		if (x > 0 && D.hex_name[x] === name)
			return x
	return -1
}
function u_idx(id) {
	return parseInt(id.slice(1), 10) - 1
}
function gid_of(u) {
	return "U" + String(u + 1).padStart(4, "0")
}

/* ---------- 驻留点数模型（镜像服务端 18.11/18.14） ---------- */
function _ppcf(code, nation) {
	const exact = D.air_types.find(t => t.code === code && t.nation === nation)
	const fb = D.air_types.find(t => t.code === code)
	return ((exact || fb || {}).points_per_cf) || 3
}
function _air_cap(g, x) {
	if (D.hex_terrain[x] !== 2 && D.hex_terrain[x] !== 3)
		return 0
	let c = 0
	c += (D.hex_city[x] || 0) * 15
	if (D.hex_port[x] === 1) c += 15
	for (const b of (g.airbases || []))
		if (b.hex === x) c += 15
	return c
}
function _air_pts(g, x) {
	let p = 0
	for (const a of g.air)
		if (!a.dead && a.hex === x) p += a.cf * _ppcf(a.code, a.nation)
	return p
}
function hex_of_g(u) {
	return (g.units[u] >> 8 & 2047)
}
let g = null   /* 模块级棋局（各节共享）；hex_of_g 引用它 */

/* 环节内清超求解：把溢出格上的空军算子 setup_select → deploy 到能容纳的本国设施格。
 * keepId：指定算子不许搬走（保 A1 坐 Berlin 的示例语义）。 */
function solve_stage(gx, role, keepId) {
	let guard = 0
	while (guard++ < 400) {
		const v = vw(gx, role)
		if (!v.overflow.length)
			return gx
		const over = v.overflow
		let cands = gx.air.filter(a => !a.dead && over.includes(String(a.hex)))
		if (keepId)
			cands = cands.filter(a => a.id !== keepId)
		if (!cands.length)
			throw new Error("溢出但无可搬空军 role=" + role + " over=" + JSON.stringify(over))
		const a = cands.sort((m, n) => m.cf - n.cf)[0]
		gx = act(gx, role, "setup_select", a.id)
		const v2 = vw(gx, role)
		let moved = false
		for (const t of (v2.actions.deploy || [])) {
			const x = Number(t)
			if (_air_pts(gx, x) + a.cf * _ppcf(a.code, a.nation) <= _air_cap(gx, x)) {
				gx = act(gx, role, "deploy", t)
				moved = true
				break
			}
		}
		if (!moved) {
			gx = act(gx, role, "cancel_setup")
			throw new Error(a.id + " 无可行转位目标")
		}
	}
	throw new Error("solve_stage runaway")
}

/* 完整跑四环节初设 → 回合 0 移动阶段：
 * PL 直接完成（预置合法）；AX 清超但保 A1 留 Berlin（后续拆分/转场示例依赖）。 */
function run_setup() {
	let gx = R.setup(9876, "Europe", {})
	gx = act(gx, "AW", "finish_setup")            /* PL：华沙周边 2/格 + AAF2CF 无超 */
	gx = solve_stage(gx, "AX", "A1")
	gx = act(gx, "AX", "finish_setup")
	gx = solve_stage(gx, "AW")
	gx = act(gx, "AW", "finish_setup")
	gx = solve_stage(gx, "AS")
	gx = act(gx, "AS", "finish_setup")
	return { g: gx, v: vw(gx, "AX") }
}

/* 杀+重建若干本国 At St 地面 → 入池（RS08 预置后池本空，模拟增援到位链路） */
function pool_some_ground(gx, role, nat, count) {
	const out = []
	for (let u = 0; u < D.unit_name.length && out.length < count; u++) {
		if (D.unit_nation[u] !== nat || !gx.gavail[u])
			continue
		if ((gx.units[u] & 16) || (gx.units[u] >> 8 & 2047) === 0)
			continue
		gx.units[u] |= 16
		const id = gid_of(u)
		gx = act(gx, role, "rebuild_unit", id)
		if (!(gx.units[u] & 16) && (gx.units[u] >> 8 & 2047) === 0)
			out.push({ gu: u, gid: id })
	}
	return { g: gx, out }
}

console.log("== 0. 数据同步（hex.csv / hexside.js） ==")
{
	const mm32 = id_of("MM32")
	ok(mm32 === 1954, "MM32 id=1954（实际 " + mm32 + "）")
	ok(D.hex_terrain[mm32] === 3, "MM32 更正为陆地格 terrain=3")
	const f33 = id_of("F33"), g32 = id_of("G32")
	ok(f33 === 272 && g32 === 322, "F33=272 G32=322（实际 " + f33 + "/" + g32 + "）")
	ok(f33 < g32, "key 按 min|max 有序")
	const hs = H[String((272 << 12) | 322)]
	ok(!!hs && hs.terrain === "strait" && !hs.pass, "F33–G32 普通海峡边已录入 " + JSON.stringify(hs))
	ok(D.hex_terrain[f33] === 2 && D.hex_terrain[g32] === 2, "F33/G32 均为海岸格")
	let straits = 0
	for (const k in H) if (H[k].terrain === "strait") straits++
	ok(straits === 8, "海峡边总数 8（实际 " + straits + "）")
	for (const c of [ "aasa", "aass", "aasc", "airb" ])
		ok(D.air_types.find(t => t.code === c).producible === false, c + "（暂缓型）不入可建造池")
	ok(!D.air_types.some(t => t.code === "asw"), "ASW 已迁出空军清单（第 11 轮 → 海军战略单位）")
	ok(D.air_types.every(t => [ "aasa", "aass", "aasc", "airb" ].includes(t.code) || t.producible), "其余型仍入池（信息行，可造 0）")
}

console.log("== 0b. 海军备用清单（images/NAVAL → naval_types） ==")
{
	const imageFiles = require("node:fs").readdirSync(require("node:path").join(__dirname, "../images/NAVAL"))
		.filter(file => /^(?!xx_)[a-z]{2}_[a-z]{2,4}(?:\d+(?:_.+)?)?\.png$/.test(file)).sort()
	ok(JSON.stringify(D.naval_types.map(t => t.file).sort()) === JSON.stringify(imageFiles),
		"海军清单与棋子图片逐项一致（" + imageFiles.length + "）")
	/* 第 11 轮：A 类两小类分类标注 */
	const nST = D.naval_types.filter(t => t.nav_kind === "strategic")
	const nLN = D.naval_types.filter(t => t.nav_kind === "line")
	ok(nST.every(t => ["sub", "asub", "asw", "cve", "ntr"].includes(t.type)) &&
		nST.filter(t => t.type === "sub" || t.type === "asub").every(t => t.cf_pos === "top") &&
		nST.filter(t => ["asw", "cve", "ntr"].includes(t.type)).every(t => t.cf_pos === "bottom"),
		"战略海军 5 型：sub/asub 顶显、asw/cve/ntr 底显（共 " + nST.length + " 条）")
	ok(nLN.every(t => (t.type === "dd" || t.type === "ca") && t.cf_pos === "bottom" &&
		!t.producible),
		"战列 DD/CA：底显、不走直落格建造（producible 0，第 12 轮经船厂表）（共 " +
			nLN.length + " 条）")
	ok(D.naval_types.filter(t => t.shipyard).length === 14,
		"船厂表型 14 款（at/de/fr/it/ru/uk/us × dd/ca；实际 " +
			D.naval_types.filter(t => t.shipyard).length + "）")
	ok(D.naval_types.filter(t => t.type === "ca").every(t => t.cf_step === 2),
		"CA 战力步长 2（只可 2 的倍数）")
	ok(D.naval_types.filter(t => ["dd", "ca"].includes(t.type) && !t.variable)
		.every(t => t.embedded === 1), "DD/CA 固定面（底图印战力）→ embedded 原图")
	ok(D.naval_types.filter(t => t.type === "dd" && t.variable)
		.every(t => t.embedded === 0 && t.nav_kind === "line"),
		"DD/CA 可变面 → 合成「DD/CA+战力」文字面")
	ok(D.naval_types.filter(t => t.producible).length === 9 &&
		D.naval_types.filter(t => t.producible).every(t => t.nav_kind === "strategic"),
		"可建造海军恰为战略型 9 款（实际 " + D.naval_types.filter(t => t.producible).length + "）")
	ok(D.naval_types.every(t => /^[a-z]{2}$/.test(t.nation) && t.nation !== "xx"), "国籍均为 2 字母且无 xx 备用")
	const bismarck = D.naval_types.find(t => t.file === "de_bb4_Bismarck.png")
	ok(!!bismarck && bismarck.type === "bb" && bismarck.cf === 4 &&
		bismarck.ship === "Bismarck" && bismarck.variable === 0, "固定面解析：de_bb4_Bismarck（bb 4 战力）")
	const vca = D.naval_types.find(t => t.file === "de_ca.png")
	ok(!!vca && vca.variable === 1 && vca.cf === null, "可变面解析：de_ca（无战力数字）")
	const tf = D.naval_types.find(t => t.file === "uk_tf12.png")
	ok(!!tf && tf.type === "tf" && tf.cf === 12, "多位数字尾缀：uk_tf12 → 12")
	const asub = D.naval_types.find(t => t.file === "de_asub.png")
	ok(!!asub && asub.type === "asub", "4 字母人型：de_asub")
	const files = new Set(D.naval_types.map(t => t.file))
	ok(files.size === D.naval_types.length, "文件名无重复")
}

console.log("== 1. RS08 开局预置 ==")
{
	const g0 = R.setup(9876, "Europe", {})
	ok(g0.air.length === 18, "RS08 空军总数 18（第9轮起德国无截击机；实际 " + g0.air.length + "）")
	const deAaf = g0.air.filter(a => a.nation === "de" && a.code === "aaf")
	ok(deAaf.length === 4 && deAaf.every(a => a.cf === 5 && a.hex === 576),
		"德 AAF 4×5 战力预置 Berlin(576)=A1..A4")
	ok(g0.air[0].id === "A1" && g0.air[17].id === "A18" && g0.air[17].nation === "pl",
		"A# 编号 de 最前、pl 最后（" + g0.air[0].id + ".." + g0.air[17].id + "）")
	ok(g0.airbases.length === 6, "空军基地设施 6 座（de2+it/uk/fr/ru 各1，实际 " + g0.airbases.length + "）")
	ok(g0.airbases.filter(b => b.nation === "de").every(b => b.hex !== 576), "德 2 座在柏林周边非柏林格")
	ok(g0.air.find(a => a.nation === "pl").hex === 631, "波兰 AAF 预置 Warsaw(631)")
	ok(vw(g0, "AX").turn_year === 1939 && vw(g0, "AX").turn_season === "Fall",
		"回合标记字段：turn_year/season = 1939 Fall（neu-turn 初落 1939 秋格）")
	/* ---- 第 9 轮：Vlasov 归类 / 德无初设截击机 / 运输机与战略单位模型 ---- */
	ok(!g0.air.some(a => a.nation === "de" && (a.code === "int" || a.code === "int1")),
		"德初设无截击机（用户更正）")
	const deAtr0 = g0.air.find(a => a.nation === "de" && a.code === "atr")
	ok(!!deAtr0 && deAtr0.id === "A5" && deAtr0.cf === 1 && deAtr0.hex === 576,
		"德运输机 A5·1 战力预置柏林")
	let vLk = 0, vMap = 0
	for (let u = 0; u < D.unit_name.length; u++)
		if (D.unit_vlasov[u]) {
			if (g0.gavail[u]) vLk++
			if ((g0.units[u] >> 8 & 2047) > 0) vMap++
		}
	ok(D.unit_vlasov.reduce((s, v) => s + v, 0) === 20 && vLk === 0 && vMap === 0,
		"Vlasov 20 枚单独一类：永不解锁、不上场（" + vLk + "/" + vMap + "）")
	const ukAafT = D.air_types.find(t => t.nation === "uk" && t.code === "aaf")
	const ukNasT = D.air_types.find(t => t.nation === "uk" && t.code === "nas")
	ok(ukAafT.speed === 4 && ukNasT.speed === 3, "其他国家 AAF 4 速 / NAS 3 速")
	const aswT = D.naval_types.find(t => t.type === "asw")
	ok(!!aswT && aswT.nation === "uk" && aswT.nav_kind === "strategic" &&
		aswT.cf_pos === "bottom" && aswT.producible === 1,
		"ASW：第 11 轮迁为海军战略单位（下半区战力、可建造，仅落 SW 盒子）")
	const atrT = D.air_types.find(t => t.nation === "de" && t.code === "atr")
	ok(atrT.cf_max === 1 && atrT.embedded === 1, "运输机 cf_max=1 · 底图自带数字面")
	const v9 = vw(g0, "AW")
	const a5v = v9.units.find(x => x.id === "A5")
	ok(!!a5v && a5v.level_max === 1 && a5v.embedded === 1 && a5v.strategic === 0,
		"view A5：运输机标记下发（embedded / 上限 1）")
	const s9v = v9.units.find(x => x.type_code === "strb")
	ok(!!s9v && s9v.strategic === 1, "view：英战略轰炸机 strategic 标记")
	ok(!v9.units.some(x => /Vlasov/.test(String(x.label))), "兵力池视图无 Vlasov 算子")
	ok(g0.brp.AX === 150, "AX 初始 BRP=150（占位）")
	ok(g0.setup_step === 0 && g0.active === "AW" && !("setup_left" in g0),
		"环节0=AW(波兰代布)，旧 setup_left 字段移除")
	let avail = 0
	for (let u = 0; u < D.unit_name.length; u++)
		if (g0.gavail[u]) avail++
	ok(avail === 84, "gavail=At St 地面总 84（de19 it9 uk4 fr18 ru24 pl10，实际 " + avail + "）")
	const want = { de: 19, it: 9, uk: 4, fr: 18, ru: 24, pl: 10 }
	for (const nat in want) {
		let n = 0
		for (let u = 0; u < D.unit_name.length; u++)
			if (D.unit_nation[u] === nat && g0.gavail[u] && (g0.units[u] >> 8 & 2047) > 0)
				n++
		ok(n === want[nat], nat + " At St 地面 " + want[nat] + " 枚已上场（" + n + "）")
	}
	const vfa = vw(g0, "AW")
	ok(vfa.units.some(u => u.unit_class === "facility"), "view 含 facility 条目（基地算子）")
}

console.log("== 2. 初设环节流程（PL→AX→AW→AS，场上转位不经池） ==")
{
	g = R.setup(9876, "Europe", {})
	ok(g.state === "setup", "开局 state=setup（先于正式回合）")
	let v = vw(g, "AW")
	ok(v.phase === "setup", "view.phase=setup")
	ok(v.setup_stage && v.setup_stage.index === 0 && v.setup_stage.actor === "AW", "环节0=AW(波兰)")
	ok(!vw(g, "AX").actions, "非行动角色（AX@PL环节）无 actions")
	g = act(g, "AX", "finish_setup")
	ok(g.setup_step === 0 && g.active === "AW", "AX 越权 finish 被守卫吞掉")

	/* PL 环节：预置即合法；点场上算子 = 转位选中 */
	v = vw(g, "AW")
	ok(v.overflow.length === 0, "波兰预置无红框（华沙周边 2/格 + AAF 2CF=6 点≤15）")
	const plAid = g.air.find(a => a.nation === "pl").id
	ok(v.actions.setup_select.includes(plAid), "波兰空军可 setup_select（场上点选）")
	g = act(g, "AW", "setup_select", plAid)
	v = vw(g, "AW")
	ok(g.state === "setup_destination" && v.sel === plAid && v.pool_sel === null,
		"转位选中 → setup_destination（view.sel 回显，不经池）")
	ok(v.actions.deploy.includes("631") || v.actions.deploy.length > 0, "波兰空军转位目标=本国设施格")
	g = act(g, "AW", "cancel_setup")
	ok(g.state === "setup" && vw(g, "AW").sel === null, "cancel_setup 回环节首并清 sel")
	g = act(g, "AW", "finish_setup")
	ok(g.setup_step === 1 && g.active === "AX" && g.state === "setup", "PL 完成 → AX 环节(德/意)")

	/* AX 环节：柏林 66 点 > 15 → 拒绝完成 → 转位清超 */
	v = vw(g, "AX")
	ok(v.overflow.includes("576"), "Berlin 超容量红框")
	g = act(g, "AX", "finish_setup")
	ok(g.setup_step === 1, "超堆叠 → 完成被拒")
	ok(vw(g, "AX").flash.includes("超堆叠"), "拒绝带 flash 提示")
	g = act(g, "AX", "setup_select", "A1")
	v = vw(g, "AX")
	const de_fac = D.all_hexes.filter(x => x > 0 && (D.hex_terrain[x] === 2 || D.hex_terrain[x] === 3) &&
		(D.hex_city[x] > 0 || D.hex_port[x] === 1) && D.hex_nation[x] === "de").length
	ok(v.actions.deploy.length === de_fac - 1,
		"德空军转位目标=本国设施格去当前（" + (de_fac - 1) + "）")
	g = act(g, "AX", "deploy", "1230")
	ok(g.air.find(a => a.id === "A1").hex === 576, "外国格（Rome 1230）目标被拒")
	g = act(g, "AX", "deploy", "576")
	ok(g.state === "setup_destination", "当前格目标被拒（原地转位无意义）")
	const t1 = v.actions.deploy.find(x => _air_cap(g, Number(x)) >= 15)
	g = act(g, "AX", "deploy", t1)
	ok(g.air.find(a => a.id === "A1").hex === Number(t1), "A1 转位于 " + D.hex_name[Number(t1)])
	ok(g.state === "setup", "转位完成自动回环节首（可连续操作）")
	g = act(g, "AX", "undo")
	ok(g.air.find(a => a.id === "A1").hex === 576, "undo 恢复转位前位置")
	g = act(g, "AX", "cancel_setup")
	ok(g.state === "setup", "undo 后清选回环节首")

	/* 基地设施转位（18.14 柏林周边可调） */
	const b0 = g.airbases.find(b => b.nation === "de")
	g = act(g, "AX", "setup_select", b0.id)
	v = vw(g, "AX")
	ok(v.sel === b0.id && v.actions.deploy.length > 0, "基地 " + b0.id + " 可转位（本国地面格）")
	const bt = v.actions.deploy.find(x => Number(x) !== b0.hex)
	g = act(g, "AX", "deploy", bt)
	ok(g.airbases.find(b => b.id === b0.id).hex === Number(bt), "基地转位于 " + D.hex_name[Number(bt)])
	ok(g.state === "setup", "基地转位后回环节首")

	/* 地面转位 + 目标域（本国含殖民地、不含他国） */
	const deG = []
	for (let u = 0; u < D.unit_name.length; u++)
		if (D.unit_nation[u] === "de" && g.gavail[u] && (g.units[u] >> 8 & 2047) > 0)
			deG.push(u)
	ok(deG.length === 19, "de At St 地面 19 枚全在场")
	const gid = gid_of(deG[0])
	const srcHex = g.units[deG[0]] >> 8 & 2047
	g = act(g, "AX", "setup_select", gid)
	v = vw(g, "AX")
	ok(v.actions.deploy.map(Number).includes(id_of("N30")), "德地面目标含 N30 Dresden（ge→de）")
	ok(!v.actions.deploy.includes(String(id_of("II17"))), "德地面目标不含 II17 Tripoli（意属）")
	const coasts = v.actions.deploy.map(Number).filter(x => D.hex_terrain[x] === 2)
	ok(coasts.length > 0, "目标含本国海岸格 " + coasts.length + " 个")
	g = act(g, "AX", "deploy", String(coasts[0]))
	ok((g.units[deG[0]] >> 8 & 2047) === coasts[0], "地面转位入海岸格 " + D.hex_name[coasts[0]])
	ok(vw(g, "AX").units.find(u => u.id === gid).moved === false, "初设转位不耗移动（回合 1 仍可动）")

	/* 第 3 枚同格：转位允许过程超堆叠 → 红框 → 搬回清超 */
	let y = -1
	for (const x of D.all_hexes) {
		if (x <= 0 || D.hex_nation[x] !== "de" || D.hex_terrain[x] === 1)
			continue
		let n = 0
		for (let u = 0; u < D.unit_name.length; u++)
			if (D.unit_nation[u] === "de" && g.gavail[u] && (g.units[u] >> 8 & 2047) === x)
				n++
		if (n === 2) { y = x; break }
	}
	ok(y > 0, "找到 2 枚预置地面的德格：" + D.hex_name[y])
	const u3 = deG.filter(u => (g.units[u] >> 8 & 2047) > 0 && (g.units[u] >> 8 & 2047) !== y)[0]
	const src3 = g.units[u3] >> 8 & 2047
	g = act(g, "AX", "setup_select", gid_of(u3))
	g = act(g, "AX", "deploy", String(y))
	ok((g.units[u3] >> 8 & 2047) === y, "第 3 枚转位同格（地面 3 > 2）")
	v = vw(g, "AX")
	ok(v.overflow.includes(String(y)), "同格 3 枚 → 红框（转位即可调整）")
	g = act(g, "AX", "finish_setup")
	ok(g.setup_step === 1, "地面超堆叠 → 完成被拒")
	g = act(g, "AX", "setup_select", gid_of(u3))
	g = act(g, "AX", "deploy", String(src3))
	ok(!vw(g, "AX").overflow.includes(String(y)), "搬回原格后清超（一次转位到位，无需撤池）")

	/* 意地面 → 殖民地利比亚 */
	let itU = -1
	for (let u = 0; u < D.unit_name.length; u++)
		if (D.unit_nation[u] === "it" && g.gavail[u] && (g.units[u] >> 8 & 2047) > 0) { itU = u; break }
	ok(itU >= 0, "意 At St 地面在场（9 枚）")
	g = act(g, "AX", "setup_select", gid_of(itU))
	v = vw(g, "AX")
	ok(v.actions.deploy.map(Number).includes(id_of("II17")), "意大利目标含殖民地利比亚 II17 Tripoli")
	g = act(g, "AX", "deploy", String(id_of("II17")))
	ok(vw(g, "AX").units.find(u => u.id === gid_of(itU)).grid === String(id_of("II17")), "意算子转位入殖民地并保持在格")

	g = solve_stage(g, "AX")
	ok(vw(g, "AX").overflow.length === 0, "AX 环节清超完成")
	g = act(g, "AX", "finish_setup")
	ok(g.setup_step === 2 && g.active === "AW" && g.state === "setup", "AX 完成 → AW 环节(英/法)")

	/* AW 环节：殖民地目标域 FR→algiers、UK→海法 */
	let frU = -1
	for (let u = 0; u < D.unit_name.length; u++)
		if (D.unit_nation[u] === "fr" && g.gavail[u] && (g.units[u] >> 8 & 2047) > 0) { frU = u; break }
	g = act(g, "AW", "setup_select", gid_of(frU))
	v = vw(g, "AW")
	ok(v.actions.deploy.map(Number).includes(id_of("CC12")), "法国目标含 CC12 algiers（殖民地）")
	g = act(g, "AW", "deploy", String(id_of("CC12")))
	let ukU = -1
	for (let u = 0; u < D.unit_name.length; u++)
		if (D.unit_nation[u] === "uk" && g.gavail[u] && (g.units[u] >> 8 & 2047) > 0) { ukU = u; break }
	g = act(g, "AW", "setup_select", gid_of(ukU))
	v = vw(g, "AW")
	ok(v.actions.deploy.map(Number).includes(id_of("JJ34")), "英国目标含 JJ34 海法（巴勒斯坦）")
	g = act(g, "AW", "deploy", String(id_of("JJ34")))
	ok(vw(g, "AW").units.find(u => u.id === gid_of(ukU)).grid === String(id_of("JJ34")), "英国算子转位巴勒斯坦")
	/* 越环节：AW 不可选苏联算子 */
	const ruId = (() => {
		for (let u = 0; u < D.unit_name.length; u++)
			if (D.unit_nation[u] === "ru" && g.gavail[u] && (g.units[u] >> 8 & 2047) > 0)
				return gid_of(u)
		return null
	})()
	g = act(g, "AW", "setup_select", ruId)
	ok(g.state === "setup", "越环节 setup_select 被吞（状态不动）")
	g = solve_stage(g, "AW")
	g = act(g, "AW", "finish_setup")
	ok(g.setup_step === 3 && g.active === "AS", "AW 完成 → AS 环节(苏联)")

	g = solve_stage(g, "AS")
	g = act(g, "AS", "finish_setup")
	v = vw(g, "AX")
	ok(g.turn === 0 && g.active === "AX" && g.state === "move" && v.phase === "movement" &&
		v.setup_stage === null, "四环节完成 → 正式回合 0 AX 移动")
	ok(!v.actions.setup_select, "正式回合不再有 setup_select")
}

console.log("== 3. 空军拆分（回合 0）+ 双点容错 ==")
let rs = run_setup()
g = rs.g
let v = rs.v
ok(v.overflow.length === 0, "初设后无超堆叠（实际 " + JSON.stringify(v.overflow) + "）")
g = act(g, "AX", "select_air", "A1")
ok(g.state === "air_destination", "进入 air_destination")
v = vw(g, "AX")
ok(Array.isArray(v.actions.split_air) && v.actions.split_air.includes("3"), "split_air 提供 3")
ok(v.sel === "A1", "view.sel = A1")
g = act(g, "AX", "select_air", "A1")
ok(g.state === "air_destination" && g.air_sel >= 0, "重复 select 同 id → 无操作不抛")
g = act(g, "AX", "select_pool_unit", "U0001")
ok(g.state === "air_destination", "目标态误点池算子被吞（客户端此时应发 stop）")
g = act(g, "AX", "split_air", "3")
ok(g.air.find(a => a.id === "A1").cf === 2, "A1 剩 2 战力")
const A5 = g.air[g.air.length - 1]
ok(A5.cf === 3 && A5.hex === 576, "新算子 " + A5.id + " 3 战力同格")
ok(air_alive_cf(g, "aaf", "de") === 20, "德总战力守恒 20")
v = vw(g, "AX")
ok(v.actions.merge_air && v.actions.merge_air.includes(A5.id), "合并候选只列未满算子")

console.log("== 4. 合并 / 拆分链 ==")
g = act(g, "AX", "merge_air", A5.id)
ok(g.air.find(a => a.id === "A1").cf === 5, "A1 回到 5")
ok(g.air.length === 18, "多余算子被吸收（数量回 18）")
ok(air_alive_cf(g, "aaf", "de") === 20, "德总战力守恒 20")
ok(vw(g, "AX").actions.split_air.includes("1"), "拆分菜单随战力刷新")
g = act(g, "AX", "split_air", "1")
g = act(g, "AX", "merge_air", g.air[g.air.length - 1].id)
ok(air_alive_cf(g, "aaf", "de") === 20 && g.air.length === 18, "来回拆分/合并无损")
g = act(g, "AX", "stop_air")
ok(g.state === "move", "stop_air 返回移动阶段")

console.log("== 4b. 运输机模型（第 9 轮：1 战力/枚、不拆不合、建造 N 战力 = N 枚） ==")
g = act(g, "AX", "select_air", "A5")
v = vw(g, "AX")
ok(g.state === "air_destination", "运输机 A5 可点选")
ok(!v.actions.split_air, "运输机无拆分动作")
ok(!v.actions.merge_air || v.actions.merge_air.length === 0, "运输机无合并候选（cf_max=1）")
g = act(g, "AX", "stop_air")
{
	const i9 = g.air.findIndex(a => a.nation === "de" && a.code === "atr")
	const saved = g.air.splice(i9, 1)[0]      /* 模拟损失 1 战力 → 上限回补 */
	const dtr = D.air_types.find(t => t.nation === "de" && t.code === "atr")
	dtr.pool_total = 5                         /* 放宽总值验证逐枚生成，测后还原 */
	g = act(g, "AX", "build_air", "de:atr:3")
	ok(g.state === "build_place" && g.build_pending && g.build_pending.cf === 3,
		"第 10 轮：建造运输机进入落格待选（不再先入池）")
	v = vw(g, "AX")
	const px1 = v.actions.place_built.map(Number).find(x => _air_cap(g, x) >= 15)
	ok(!!px1, "运输机落格候选含容量≥15 设施格")
	g = act(g, "AX", "place_built", String(px1))
	ok(!g.build_pending && g.state === "move", "运输机落格完成")
	const tr3 = g.air.filter(a => a.code === "atr" && a.nation === "de")
	ok(tr3.length === 3 && tr3.every(a => a.cf === 1 && a.hex === px1 && a.placed === 1),
		"建造 3 战力运输机 → 直接在点选格生成 3 枚 1 战力新算子（实际 " + tr3.length + "）")
	for (const c of tr3)
		g.air.splice(g.air.indexOf(c), 1)      /* 清理：还原现场 */
	dtr.pool_total = 1
	g.air.push(saved)
	ok(g.air.length === 18, "现场还原（空军人型数回 18）")
}

console.log("== 4c. 海军 A 类建造与落点（第 11 轮：本土港口格 / SW 盒子） ==")
{
	const bAX = g.brp.AX
	g = act(g, "AX", "build_naval", "de:sub:3")
	ok(g.state === "build_place" && g.build_pending &&
		g.build_pending.kind === "naval" && g.build_pending.cf === 3 &&
		g.brp.AX === bAX - 9, "德建造 SUB 3 战力（3 BRP/战力，扣 9）")
	v = vw(g, "AX")
	const tb = v.actions.place_built
	ok(tb.indexOf("BOX:atl_sw") >= 0 && tb.indexOf("BOX:ind_sw") < 0,
		"潜艇落点 = 本土港口格 + 大西洋SW盒（不含印度洋）")
	const portIds = tb.filter(x => String(x).slice(0, 4) !== "BOX:")
	ok(portIds.length > 0 && portIds.every(x => D.hex_port[Number(x)] >= 1),
		"港口候选均为港口格（port≥1 含 Kiel 大港；" + portIds.length + " 个）")
	g = act(g, "AX", "place_built", "BOX:atl_sw")
	const n1 = g.naval[g.naval.length - 1]
	ok(g.state === "move" && !g.build_pending && n1.id[0] === "N" &&
		n1.cf === 3 && n1.box === "atl_sw" && n1.hex === 0,
		"SUB 落大西洋SW盒 → game.naval 实体 " + n1.id)
	v = vw(g, "AX")
	const nu = v.units.find(u => u.id === n1.id)
	ok(nu && nu.unit_class === "naval" && nu.grid === "BOX:atl_sw" &&
		nu.nav_kind === "strategic" && nu.cf_pos === "top" && nu.level === 3,
		"view 海军条目：grid=BOX:atl_sw、上半区战力标记下发")
	/* 反潜艇同潜艇族落点；取消退款 */
	g = act(g, "AX", "build_naval", "de:asub:5")
	v = vw(g, "AX")
	ok(v.actions.place_built.indexOf("BOX:atl_sw") >= 0 &&
		v.actions.place_built.some(x => String(x).slice(0, 4) !== "BOX:"),
		"ASUB 与 SUB 同落点族（港口 + 大西洋SW盒）")
	const b2 = g.brp.AX
	g = act(g, "AX", "cancel_build")
	ok(g.build_pending === null && g.brp.AX === b2 + 15, "取消海军制造全额退款")
	/* 越界与不可造类型 */
	g = act(g, "AX", "build_naval", "de:sub:11")
	ok(g.state === "move" && !g.build_pending, "战力 1-10 上限拒绝（11 被拒）")
	g = act(g, "AX", "build_naval", "de:dd:4")
	ok(g.state === "move" && !g.build_pending && g.shipyards.length === 1 &&
		g.shipyards[0].nation === "de" && g.shipyards[0].code === "dd" &&
		g.shipyards[0].cf === 4 && g.shipyards[0].turn === 0,
		"DD 4 战力走船厂表铺设（不直落、无 pending；第 12 轮）")
	g = act(g, "AX", "build_naval", "uk:sub:2")
	ok(g.state === "move" && !g.build_pending, "非行动侧国籍拒绝（AX 造 uk 潜艇）")
	/* ASW：只可两 SW 盒（AW 侧验证） */
	const saved_active = g.active
	g.active = "AW"
	g = act(g, "AW", "build_naval", "uk:asw:4")
	ok(g.state === "build_place" && g.build_pending.code === "asw", "AW 建 ASW 4 战力")
	v = vw(g, "AW")
	const tb2 = v.actions.place_built
	ok(tb2.length === 2 && tb2.indexOf("BOX:atl_sw") >= 0 &&
		tb2.indexOf("BOX:ind_sw") >= 0, "ASW/CVE/NTR 仅两大 SW 盒子（" + tb2.join(",") + "）")
	g = act(g, "AW", "place_built", "BOX:ind_sw")
	const n2 = g.naval[g.naval.length - 1]
	ok(n2.box === "ind_sw" && n2.cf === 4 && n2.nation === "uk",
		"ASW 落印度洋SW盒（" + n2.id + "）")
	v = vw(g, "AW")
	const nu2 = v.units.find(u => u.id === n2.id)
	ok(nu2 && nu2.cf_pos === "bottom" && nu2.embedded === 0,
		"ASW 面规格：下半区战力（同 StrB）")
	g.active = saved_active
	/* 潜艇落港口格 + 非法落点回退 */
	g = act(g, "AX", "build_naval", "it:sub:2")
	v = vw(g, "AX")
	const it_port = v.actions.place_built.filter(x => String(x).slice(0, 4) !== "BOX:")[0]
	g = act(g, "AX", "place_built", it_port)
	const n3 = g.naval[g.naval.length - 1]
	ok(n3.hex === Number(it_port) && n3.box === null &&
		D.hex_nation[n3.hex] && D.hex_port[n3.hex] === 1,
		"潜艇落阵营本土港口格（" + n3.hex + "，国籍 " + D.hex_nation[n3.hex] + "）")
	v = vw(g, "AX")
	ok(v.units.find(u => u.id === n3.id).grid === String(it_port),
		"港口海军 grid = 普通 hex id（走格渲染）")
	g = act(g, "AX", "build_naval", "de:sub:1")
	g = act(g, "AX", "place_built", "BOX:ind_sw")
	ok(!!g.build_pending && /不合法/.test(g.flash), "潜艇不可落印度洋SW盒（拒绝并保留待落）")
	g = act(g, "AX", "cancel_build")
	ok(!g.build_pending && g.naval.length === 3, "现场：海军在场 3 实体")
}

console.log("== 4d. 船厂表下水 + 船厂港（27.712）+ 港口 50 战力上限（第 12 轮） ==")
{
	const turn0 = g.turn
	ok(g.shipyards.some(s => s.id === "S1" && s.code === "dd"), "船厂表含 §4c 铺设的 S1（de DD4）")
	v = vw(g, "AX")
	ok(!(v.actions.launch_naval || []).includes("S1"), "铺设同回合不提供下水动作（门控）")
	g = act(g, "AX", "launch_naval", "S1")
	ok(g.state === "move" && /建造中/.test(g.flash || ""), "未到回合下水被拒（flash）")
	g.turn = turn0 + 1
	v = vw(g, "AX")
	ok((v.actions.launch_naval || []).includes("S1"), "下一玩家回合提供下水")
	/* CA 奇偶（第 11 轮 cf_step 规则在此生效） */
	g = act(g, "AX", "build_naval", "de:ca:3")
	ok(!g.shipyards.some(s => s.code === "ca") && /2 的倍数/.test(g.flash || ""),
		"CA 3 战力（奇数）拒绝")
	g = act(g, "AX", "build_naval", "de:ca:2")
	ok(g.shipyards.some(s => s.code === "ca" && s.cf === 2), "CA 2 战力铺设成功")
	/* 下水 → 只落船厂港（锚记 + 本土港，无 SW 盒） */
	g = act(g, "AX", "launch_naval", "S1")
	ok(g.state === "build_place" && g.build_pending.kind === "naval_launch" &&
		g.build_pending.shipyard === "S1" && g.build_pending.cost === 0,
		"下水进入落格态（铺设已付费，cost=0）")
	v = vw(g, "AX")
	const lt = v.actions.place_built
	ok(lt.length > 0 && lt.every(x => D.hex_anchorage[Number(x)] === 1) &&
		lt.includes("473") && lt.every(x => String(x).slice(0, 4) !== "BOX:"),
		"下水落点 = 带锚记本土船厂港（含 Kiel 473），无 SW 盒（" + lt.join(",") + "）")
	const b1 = g.brp.AX
	g = act(g, "AX", "cancel_build")
	ok(g.shipyards.some(s => s.id === "S1") && g.brp.AX === b1 && !g.build_pending,
		"取消下水：算子退回船厂表、铺设费不退")
	const nBefore = g.naval.length
	const p_launch = lt.includes("1026") ? "1026" : lt[0]
	g = act(g, "AX", "launch_naval", "S1")
	g = act(g, "AX", "place_built", p_launch)
	const launched = g.naval[g.naval.length - 1]
	ok(g.naval.length === nBefore + 1 && launched.code === "dd" && launched.cf === 4 &&
		launched.hex === Number(p_launch) && !g.shipyards.some(s => s.id === "S1"),
		"DD 下水落船厂港成实体 " + launched.id + "（格 " + launched.hex + "）")
	v = vw(g, "AX")
	ok(v.units.find(u => u.id === launched.id).grid === String(launched.hex),
		"下水实体 grid = 港口 hex id（与地面/空军同格渲染，互不占用）")
	/* 港口 50 战力上限：把 P 港补到 48 → sub:3 排除、sub:2 恰好容下 */
	const P = launched.hex
	let cur = 0
	for (const n of g.naval)
		if (!n.box && n.hex === P) cur += n.cf
	g.naval.push({ id: "NF", nation: "de", code: "sub", cf: 48 - cur, hex: P, box: null })
	g = act(g, "AX", "build_naval", "de:sub:3")
	v = vw(g, "AX")
	ok(!v.actions.place_built.includes(String(P)), "港口 " + P + " 已满 48/50：+3 超上限被排除")
	g = act(g, "AX", "place_built", "BOX:atl_sw")
	const sub_ok = g.naval[g.naval.length - 1]
	ok(sub_ok.code === "sub" && sub_ok.box === "atl_sw", "（改落盒子完成，pending 清空）")
	g = act(g, "AX", "build_naval", "it:sub:2")
	v = vw(g, "AX")
	ok(v.actions.place_built.includes(String(P)), "+2 恰满 50/50 → 该港保留候选")
	g = act(g, "AX", "cancel_build")
	/* 超限红框：注入 +3 → 51/50 → overflow 含该港 */
	g.naval.push({ id: "NG", nation: "de", code: "sub", cf: 3, hex: P, box: null })
	v = vw(g, "AX")
	ok(v.overflow.includes(String(P)), "51/50 超限 → 红框（view.overflow）含港口 " + P)
	for (let k = 0; k < 3; k++)
		g.naval.pop()                     /* 清 NF/NG/盒子 sub：还原 */
	g.naval.push(sub_ok)
	/* view.shipyards 下发字段（S2=ca 尚门控中） */
	v = vw(g, "AX")
	const sv = v.shipyards.find(s => s.code === "ca")
	ok(!!sv && sv.nav_kind === "line" && sv.cf_pos === "bottom" && sv.ready === false &&
		sv.side === "AX", "view.shipyards：S2 门控中 + 面规格字段下发")
	g.turn = turn0                          /* 复原时间轴（后续小节按回合 0 假设） */
}

console.log("== 5. 空军转场（须为有驻留容量的设施格） ==")
const ppcf = (code, nation) => _ppcf(code, nation)
const cap_of = hx => _air_cap(g, Number(hx))
const air_pts = hx => _air_pts(g, Number(hx))
g = act(g, "AX", "select_air", "A1")
v = vw(g, "AX")
ok(v.actions.air_move.every(x => cap_of(x) > 0), "转场目标均为设施格（城/港/基地，容量>0）")
ok(v.actions.air_move.every(x => air_pts(x) + 15 <= cap_of(x)), "容量不足的设施格不出现在转场候选")
ok(v.actions.air_move.length >= 1, "Berlin 至少有 1 个可转场设施格（实际 " + v.actions.air_move.length + "）")
const dest = v.actions.air_move[0]
g = act(g, "AX", "air_move", dest)
ok(g.air.find(a => a.id === "A1").hex === parseInt(dest, 10), "A1 转场到 " + dest)
ok(g.air.find(a => a.id === "A1").moved === 1, "标记 moved")
g = act(g, "AX", "select_air", "A1")
ok(g.state === "move" && g.air_sel === -1, "moved 后不可再选中")

console.log("== 5b. 驻留容量模型（18.11/18.12：按型点数 / 同格设施叠加） ==")
{
	const tunis = id_of("DD17"), oslo = id_of("C35")
	ok(cap_of(tunis) === 30, "Tunis 城+港 → 容量 30（数值=设施数×15）")
	ok(cap_of(oslo) === 15, "Oslo 首都带港标记 → 容量 15（首都本身不是设施）")
	ok(ppcf("nas") === 1, "NAS 每战力 1 点（官方 3 NAS=1 战力容量）")
	ok(ppcf("aaf") === 3, "AAF 每战力 3 点")
	ok(!D.air_types.some(t => t.code === "asw"), "ASW 不再占空军容量模型（第 11 轮迁海军战略单位）")
	ok(ppcf("aaf", "ru") === 3, "苏联陆航（多国籍扫描条目）→ 3 点/战力")
	ok(D.air_types.every(t => t.nation !== "xx"), "xx 备用底图暂缓，不生成人型")
	ok(D.air_types.filter(t => t.nation === "de").length === 11,
		"德国人型仍来自 unit.csv（11 型）")
	ok(D.air_types.length >= 60, "他国空军型已入表（共 " + D.air_types.length + " 型）")
	const mk = (id, code, cf, hex) => ({ id, code, nation: "it", cf, hex, moved: 0, dead: 0, starved: 0 })
	const snap = g.air
	const inj = (...extra) => { g.air = snap.concat(extra); return vw(g, "AX").overflow }
	ok(!inj(mk("A91", "aaf", 5, tunis)).includes(String(tunis)), "Tunis 注入 AAF 5战力(15点) ≤30 → 不红框")
	ok(!inj(mk("A91", "aaf", 5, tunis), mk("A92", "aaf", 5, tunis)).includes(String(tunis)), "Tunis 两枚 5战力(30点) =30 → 恰好不红框")
	ok(inj(mk("A91", "aaf", 5, tunis), mk("A92", "aaf", 5, tunis), mk("A93", "aaf", 1, tunis)).includes(String(tunis)), "Tunis 33点 >30 → 红框")
	ok(!inj(mk("A94", "nas", 5, oslo), mk("A95", "nas", 5, oslo), mk("A96", "nas", 5, oslo)).includes(String(oslo)), "Oslo 3×NAS 5战力=15点 ≤15 → 不红框（NAS 非 3点/战力）")
	ok(inj(mk("A94", "nas", 5, oslo), mk("A95", "nas", 5, oslo), mk("A96", "nas", 5, oslo), mk("A97", "nas", 5, oslo)).includes(String(oslo)), "Oslo 4×NAS=20点 >15 → 红框")
	g.air = snap
	ok(vw(g, "AX").overflow.length === 0, "注入实例移除后恢复无超堆叠")
}

console.log("== 5c. 基地设施加容量 + moved 空军不可转位 ==")
{
	/* RS08 预置的 A2..A4 已在各自设施格；找一枚本回合动过的（moved）与格容量>0 的基地格 */
	const base = g.airbases.find(b => b.hex > 0)
	ok(_air_cap(g, base.hex) >= 15, "基地所在格容量 " + _air_cap(g, base.hex) + "（含基地 +15）")
	const aMoved = g.air.find(a => a.moved && !a.dead)
	ok(!!aMoved, "存在 moved 空军（A1 转场后）")
	g = act(g, "AX", "reselect_unit", aMoved.id)
	ok(g.state !== "place_destination", "moved 非池内部署算子不可转位（placed 未置位）")
}

console.log("== 6. 可建造上限（制造 / 孤立区 / 生产语义分离） ==")
{
	v = vw(g, "AX")
	const e = aaf_entry(v)
	ok(e.total === 20 && e.onmap + e.inpool + e.isolated + e.cap === 20, "不变式 场+池+孤+上限=20（" + JSON.stringify([ e.onmap, e.inpool, e.isolated, e.cap ]) + "）")
	ok(e.cap === 0 && !(v.actions.build_air || []).length, "全量在场 → 可造 0，build_air 不提供")
	const n0 = g.air.length, b0 = g.brp.AX
	g = act(g, "AX", "build_air", "de:aaf:3")
	ok(g.air.length === n0 && g.brp.AX === b0, "超上限制造被拒（无副作用）")

	// 无补给消灭注入（模拟断供系统 eliminate_air(a, 1)）
	const a4 = g.air.find(x => x.id === "A4")
	a4.hex = 0; a4.dead = 1; a4.starved = 1
	v = vw(g, "AX")
	const e2 = aaf_entry(v)
	ok(e2.isolated === 5 && e2.cap === 0, "孤立区暂存 5 战力，不释放上限")
	ok((v.actions.rebuild_air || []).includes("A4"), "孤立区算子可重建")
	ok(v.units.find(u => u.id === "A4").starved === true, "view 条目 starved=true（客户端入孤立区渲染）")
	const brp0 = g.brp.AX
	g = act(g, "AX", "rebuild_air", "A4")
	ok(g.brp.AX === brp0 - 30, "同回合孤立区重建双倍费 30 BRP")
	ok(aaf_entry(vw(g, "AX")).inpool === 5, "重建后入兵力池（待部署）")

	// 再次断供 → 过 AX 下一玩家回合自动释放回上限
	a4.hex = 0; a4.dead = 1; a4.starved = 1
	g = act(g, "AX", "end_movement"); g = act(g, "AX", "end_combat")
	g = act(g, "AW", "end_movement"); g = act(g, "AW", "end_combat")
	g = act(g, "AS", "end_movement"); g = act(g, "AS", "end_combat")
	v = vw(g, "AX")
	ok(!g.air.includes(a4), "过回合：孤立区空军实例移除（战力释放）")
	const e3 = aaf_entry(v)
	ok(e3.isolated === 0 && e3.cap === 5, "上限 +5（可建造）")

	const brp1 = g.brp.AX
	g = act(g, "AX", "build_air", "de:aaf:5")
	ok(g.brp.AX === brp1 - 15, "制造 5 战力扣 15 BRP")
	ok(g.state === "build_place" && g.build_pending && g.build_pending.cf === 5 &&
		g.build_pending.cost === 15, "第 10 轮：制造不再入池，进入待落格态")
	v = vw(g, "AX")
	ok(Array.isArray(v.actions.place_built) && v.actions.place_built.length > 0, "place_built 合法格清单下发")
	ok(v.actions.cancel_build === 1, "cancel_build 下发（无参动作 =1）")
	const room5 = v.actions.place_built.map(Number).find(x => _air_pts(g, x) + 15 <= _air_cap(g, x))
	ok(!!room5, "存在余量 ≥5 战力的合法落格（城/港/基地容量充足）")
	const brp2 = g.brp.AX
	g.state = 'move'                     /* 模拟异常残留：pending 未清而状态回移动（如跨回合） */
	g = act(g, "AX", "build_air", "de:aaf:2")
	ok(g.brp.AX === brp2 && g.build_pending.cf === 5 && /未落格/.test(g.flash),
		"残留待落格时二次制造被拒（无副作用）")
	g.state = 'build_place'
	g = act(g, "AX", "place_built", String(room5))
	ok(!g.build_pending && g.state === "move", "落格完成退出选格态")
	const nb = g.air.find(a => a.hex === room5 && a.code === "aaf" && a.nation === "de" &&
		a.cf === 5 && a.placed === 1)
	ok(!!nb, "算子直接在地图格生成（placed 置位，可同阶段转位）")
	v = vw(g, "AX")
	ok(aaf_entry(v).onmap === 20 && aaf_entry(v).inpool === 0 && aaf_entry(v).cap === 0,
		"制造直落地图：池仍空、上限清零")

	// 正常消灭（有补给）→ 战力即时回上限（模拟 eliminate_air(a, 0)：移除实例）
	const poolA = nb
	g.air.splice(g.air.indexOf(poolA), 1)
	v = vw(g, "AX")
	ok(aaf_entry(v).cap === poolA.cf, "有补给消灭 → 上限 +" + poolA.cf)
	const brc = g.brp.AX
	g = act(g, "AX", "build_air", "de:aaf:5")
	g = act(g, "AX", "cancel_build")
	ok(g.brp.AX === brc && !g.build_pending && g.state === "move", "取消制造落格全额退 BRP")
	const n1 = g.air.length, b1 = g.brp.AX
	g = act(g, "AX", "build_air", "de:aaf:99")
	ok(g.air.length === n1 && g.brp.AX === b1, "超单次输入上限被拒")
}

console.log("== 6b. 制造超堆叠拆分 + 重建池部署 → 同阶段转位（place_destination） ==")
{
	/* ① 超堆叠临时允许：注入占满格造容量吃紧，3 战力整拆单独超堆算子
	 * ② 重建路径仍走池内部署（select_air_pool → deploy）
	 * ③ 同阶段免费转位（place_destination） */
	g = act(g, "AX", "build_air", "de:aaf:3")   /* §6 释放上限 5，造 3 */
	ok(!!g.build_pending && g.build_pending.cf === 3, "制造 3 战力待落格")
	v = vw(g, "AX")
	const fullx = v.actions.place_built.map(Number).find(x => _air_cap(g, x) >= 15)
	ok(!!fullx, "落格候选含容量 ≥15 设施格")
	const filler = { id: "A9900", code: "aaf", nation: "de", cf: _air_cap(g, fullx) / 3,
		hex: fullx, moved: 0, placed: 0, dead: 0, starved: 0 }
	g.air.push(filler)                           /* 占满该格容量（模拟既有驻留） */
	const n_before = g.air.length
	g = act(g, "AX", "place_built", String(fullx))
	ok(g.air.length === n_before + 1, "超堆叠战力拆分成单独一个算子（不并入满格）")
	const ov1 = g.air[n_before]
	ok(ov1.cf === 3 && ov1.hex === fullx && ov1.placed === 1, "超堆叠单枚落格（placed 可转位）")
	ok(/超堆叠/.test(g.flash), "超堆叠触发 flash 提示玩家调整")
	v = vw(g, "AX")
	ok(v.overflow.map(Number).includes(fullx), "超堆叠格红框（view.overflow）")
	g = act(g, "AX", "reselect_unit", ov1.id)
	ok(g.state === "place_destination", "超堆叠算子同阶段可转位（reselect）")
	v = vw(g, "AX")
	const dest = v.actions.deploy.map(Number).find(x => x !== fullx &&
		_air_pts(g, x) + 9 <= _air_cap(g, x))
	ok(!!dest, "转位候选含容量校验（满格被排除）")
	g = act(g, "AX", "deploy", String(dest))
	ok(ov1.hex === dest && !vw(g, "AX").overflow.map(Number).includes(fullx),
		"超堆叠转位即时消解（原格红框清除）")
	const fi = g.air.indexOf(filler)
	if (fi >= 0)
		g.air.splice(fi, 1)                      /* 清理占位，还原现场 */

	/* ② 重建空军仍由池部署 */
	const victim = g.air.find(a => !a.dead && a.code === "aaf" && a.nation === "de" &&
		a.cf === 5 && a.hex > 0)
	ok(!!victim, "找一枚 5 战力在场算子作重建对象")
	victim.hex = 0; victim.dead = 1; victim.starved = 0
	g = act(g, "AX", "rebuild_air", victim.id)
	ok(victim.dead === 0 && victim.hex === 0, "重建后入兵力池（待部署）")
	g = act(g, "AX", "select_air_pool", victim.id)
	ok(g.state === "deploy", "池空军选中 → deploy")
	v = vw(g, "AX")
	const need = victim.cf * _ppcf(victim.code, victim.nation)
	const at = v.actions.deploy.map(Number).find(x => _air_pts(g, x) + need <= _air_cap(g, x))
	ok(!!at, "有容量足的部署格")
	g = act(g, "AX", "deploy", String(at))
	ok(victim.hex === at && victim.moved === 1 && victim.placed === 1,
		"部署完成：moved+placed 同置（转位不耗移动）")
	v = vw(g, "AX")
	ok((v.actions.reselect_unit || []).includes(victim.id), "本回合部署空军出现在 reselect 列表")

	/* ③ 同阶段免费转位 */
	g = act(g, "AX", "reselect_unit", victim.id)
	ok(g.state === "place_destination" && vw(g, "AX").sel === victim.id, "转位选中 → place_destination")
	v = vw(g, "AX")
	const t2 = v.actions.deploy.map(Number).find(x => x !== victim.hex &&
		_air_pts(g, x) + need <= _air_cap(g, x))
	ok(!!t2, "转位候选含容量校验（不含超容量格）")
	g = act(g, "AX", "deploy", String(t2))
	ok(victim.hex === t2 && victim.moved === 1 && victim.placed === 1,
		"同阶段免费再布（不撤池，moved 保持）")
	g = act(g, "AX", "reselect_unit", victim.id)
	g = act(g, "AX", "cancel_reselect")
	ok(g.state === "move", "cancel_reselect 回移动阶段")
}

console.log("== 7. 地面移动含海岸 + impassable 格边阻挡 + 双点 ==")
{
	rs = run_setup()
	g = rs.g
	/* RS08 全部预置：杀+重建地面算子模拟增援入池 */
	let r7 = pool_some_ground(g, "AX", "de", 2)
	g = r7.g
	ok(r7.out.length === 2, "杀+重建 2 枚德地面入池（非 At St 仍锁定）")
	const first_g = r7.out[0].gid
	g = act(g, "AX", "select_pool_unit", first_g)
	v = vw(g, "AX")
	const gu = r7.out[0].gu
	let pair = null
	for (const k of Object.keys(H)) {
		const a = k >> 12, b = k & 0xFFF
		if (H[k].pass === "impassable_land" && D.hex_terrain[a] === 3 && D.hex_terrain[b] === 3) {
			pair = [ a, b ]
			break
		}
	}
	ok(!!pair, "找到陆-陆 impassable_land 边 " + JSON.stringify(pair))
	g = act(g, "AX", "deploy", String(pair[0]))
	ok(g.units[gu] >> 8 === pair[0], "地面单位部署到 " + pair[0])
	ok(g.placed[first_g] === 1, "池部署置 placed 标记")
	g = act(g, "AX", "end_movement"); g = act(g, "AX", "end_combat")
	g = act(g, "AW", "end_movement"); g = act(g, "AW", "end_combat")
	g = act(g, "AS", "end_movement"); g = act(g, "AS", "end_combat")
	ok(!Object.keys(g.placed || {}).length, "跨回合 placed 清空（转位仅限部署回合）")
	g = act(g, "AX", "select_unit", first_g)
	ok(g.state === "move_destination", "新一轮：选中已部署地面单位")
	v = vw(g, "AX")
	ok(!v.actions.move || !v.actions.move.includes(String(pair[1])), "impassable 边不在移动目标（" + first_g + "→" + pair[1] + "）")
	const old_hex = g.units[gu] >> 8
	g = act(g, "AX", "move", String(pair[1]))
	ok((g.units[gu] >> 8) === old_hex, "绕过 UI 直接 move 也被拒绝")
	{
		const moves = (v.actions.move || []).map(Number)
		ok(moves.length > 0 && moves.every(h => D.hex_terrain[h] === 2 || D.hex_terrain[h] === 3), "全部移动目标为陆格或海岸格（海洋排除）")
	}
	g = act(g, "AX", "select_unit", first_g)
	ok(g.state === "move_destination" && g.selected === gu, "双击同地面单位 → 无操作不抛")
	g = act(g, "AX", "stop")
	ok(g.state === "move" && g.selected === -1, "stop 取消选中")
	/* 第二枚：移动阶段池部署海岸格 + 同阶段转位 */
	const gid2 = r7.out[1].gid
	g = act(g, "AX", "select_pool_unit", gid2); v = vw(g, "AX")
	ok(g.state === "deploy", "移动阶段池中再选一单位 → deploy")
	const ctarget = v.actions.deploy.map(Number).find(x => D.hex_terrain[x] === 2)
	if (ctarget !== undefined) {
		g = act(g, "AX", "deploy", String(ctarget))
		ok(vw(g, "AX").units.find(u => u.id === gid2).grid === String(ctarget), "移动阶段池部署亦可入海岸格")
		const gu2 = r7.out[1].gu
		g = act(g, "AX", "reselect_unit", gid2)
		ok(g.state === "place_destination", "部署后同阶段转位（地面）")
		v = vw(g, "AX")
		const back = v.actions.deploy.map(Number).find(x =>
			x !== (g.units[gu2] >> 8 & 2047) && D.hex_terrain[x] === 3)
		ok(!!back, "转位有陆格目标（堆叠<2 过滤）")
		g = act(g, "AX", "deploy", String(back))
		ok((g.units[gu2] >> 8 & 2047) === back, "地面同阶段换格完成")
	} else {
		ok(true, "（无海岸部署目标，跳过）")
		g = act(g, "AX", "cancel_deploy")
	}
}

console.log("== 8. 地面阵亡 → 重建 → 撤销 ==")
{
	v = vw(g, "AX")
	let r8 = pool_some_ground(g, "AX", "de", 2)
	g = r8.g
	ok(r8.out.length === 2, "再杀+重建 2 枚德地面入池")
	const first_g = r8.out[0].gid
	g = act(g, "AX", "select_pool_unit", first_g)
	v = vw(g, "AX")
	const gu = r8.out[0].gu
	g = act(g, "AX", "deploy", v.actions.deploy[0])       /* 池部署全图合法：取首个 */
	const gid = r8.out[0].gid
	g.units[gu] |= 16 | 32                                /* DEAD + STARVED（保留 hex 位） */
	v = vw(g, "AX")
	const deadEntry = v.units.find(u => u.id === gid)
	ok(deadEntry && deadEntry.destroyed && deadEntry.starved, "阵亡+断供条目进 view（grid null）")
	ok(deadEntry.rebuild_cost >= 2, "断供重建费用 " + deadEntry.rebuild_cost)
	ok(v.actions.rebuild_unit.includes(gid), "rebuild_unit 提供")
	const c2 = deadEntry.rebuild_cost / 2
	g = act(g, "AX", "end_movement"); g = act(g, "AX", "end_combat")
	g = act(g, "AW", "end_movement"); g = act(g, "AW", "end_combat")
	g = act(g, "AS", "end_movement"); g = act(g, "AS", "end_combat")
	ok((g.units[gu] & 32) === 0, "过回合后 starved 标志清除（转普通兵力池）")
	v = vw(g, "AX")
	ok(v.units.find(u => u.id === gid).rebuild_cost === c2, "重建费用恢复常规（" + deadEntry.rebuild_cost + "→" + c2 + "）")
	const brp0 = g.brp.AX
	g = act(g, "AX", "rebuild_unit", gid)
	ok(g.brp.AX === brp0 - c2, "重建扣 " + c2 + " BRP")
	ok(!(g.units[gu] & 16), "已复活（池中待部署）")
	v = vw(g, "AX")
	ok(v.actions.undo !== undefined, "有 undo")
	const brp1 = g.brp.AX
	g = act(g, "AX", "undo")
	ok(g.brp.AX === brp1 + c2, "undo 回滚重建与 BRP")
	ok(!!(g.units[gu] & 16), "undo 后单位回到阵亡态")
	g = act(g, "AX", "rebuild_unit", gid)
	const other = r8.out[1].gid
	g = act(g, "AX", "select_pool_unit", gid)
	v = vw(g, "AX")
	ok(g.state === "deploy", "部署选择态")
	g = act(g, "AX", "select_pool_unit", other)
	ok(g.state === "deploy" && g.pool_sel === u_idx(other), "目标态换选不抛")
	g = act(g, "AX", "cancel_deploy")
	ok(g.state === "move", "cancel_deploy 回移动")
}

console.log("== 9. observer 隔离 / 建造面板全员可见 ==")
{
	const vo = vw(g, "Observer")
	ok(!vo.actions, "Observer 无 actions")
	ok(Array.isArray(vo.build) && vo.build.length > 0, "Observer 可看 build（全员统计）")
	ok(aaf_entry(vo).side === "AX", "build 条目带 side（分侧渲染）")
	ok(Array.isArray(vo.overflow), "overflow 对所有观察者下发")
	const va = vw(g, "AW")
	const NAVCLS = [ "sub", "asub", "asw", "cve", "ntr", "dd", "ca" ]
	const n_types = (D.air_types || []).length +
		D.naval_types.filter(t => NAVCLS.indexOf(t.type) >= 0).length
	ok(va.build.length === n_types && va.build.some(t => t.side === "AX"),
		"build 全量下发（空 " + D.air_types.length + " + 海军 A 类 " +
			(n_types - D.air_types.length) + " = " + n_types + " 行）")
	ok(va.build.every(t => t.kind === "air" || t.kind === "naval"),
		"build 条目均带 kind 标记（第 11 轮海空分流）")
	const nb = va.build.filter(t => t.kind === "naval")
	ok(nb.some(t => t.producible && t.code === "sub" && t.unlimited === 1) &&
		nb.filter(t => t.code === "dd" || t.code === "ca").every(t => !t.producible) &&
		nb.filter(t => t.shipyard).length === 14,
		"海军建造行：战略型直落可造；DD/CA 走船厂表行（shipyard 标记 14 款）")
	ok(!va.actions || !va.actions.build_air, "非行动侧无 build_air")
	ok(va.phase === "movement", "AW 视角看 AX 回合：phase 正确")
}

console.log("== 10. JSON 续局（序列化往返） ==")
{
	const snap = JSON.parse(JSON.stringify(g))
	const v2 = vw(snap, "AX")
	ok(v2.phase === "movement" && v2.turn === g.turn, "反序列化状态可续局 view")
	const uid = v2.actions.select_pool_unit[0]
	act(snap, "AX", "select_pool_unit", uid)
	ok(snap.state === "deploy", "续局后 select 正常")
	act(snap, "AX", "cancel_deploy")
	ok(snap.state === "move", "续局动作链安全")
	ok(v2.build.some(t => t.code === "aaf"), "续局 view 带 build")
}

console.log(fails === 0 ? "\nALL PASS" : "\nFAILURES: " + fails)
process.exit(fails === 0 ? 0 : 1)
