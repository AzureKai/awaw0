"use strict"
/* 第 2 步自检（范围：**纯陆军移动**，官方 13.4 / 13.41–13.47）
 *
 * 已覆盖：
 *   13.41B/C 地形耗费（平原 1、森林/山地/沼泽 +1）
 *   13.41A   无补给单位不得移动
 *   13.411   有补给单位总能走至少一格（不含 overrun）
 *   13.42    MP 不可转移、不可跨回合累积
 *   13.43    格边阻断（纯海洋格）
 *   13.46    不得进入敌占据格
 *   13.4D    装甲 ZOC（欧洲 +2，离开或 ZOC 间移动；进入不收费；机械化不产生 ZOC）
 *   12.22A   移动途中不受堆叠限制，结束时才校验
 *
 * 范围外（本阶段未启用，见 tables.js OVERRUN_ENABLED）：
 *   13.4E / 13.5 Overrun、13.53 空军支援、13.531 失败 overrun 联动——属「陆军与空军互动」
 *
 * 运行：node tools/test-move.js   （在 awaw0 目录下）
 */
const R = require("../rules.js")
const D = require("../data.js")
const T = require("../tables.js")

const t = R._t                     /* 规则内部函数的测试钩子 */
let fails = 0

function ok(cond, msg) {
	if (cond)
		console.log("  ✓", msg)
	else {
		fails++
		console.log("  ✗ FAIL:", msg)
	}
}
function eq(a, b, msg) {
	ok(a === b, msg + "  (got " + JSON.stringify(a) + ", want " + JSON.stringify(b) + ")")
}

/* ---------- 棋局与单位操作 ---------- */
const DEAD = 16
function fresh() {
	const g = R.setup(2024, "Europe", {})
	for (let u = 0; u < D.unit_name.length; u++)
		g.units[u] = DEAD              /* 全部下架，逐个上场 */
	g.air = []
	g.airbases = []
	g.naval = []
	g.state = "move"
	g.active = "AX"
	g.phasing = "AX"
	g.moved = []
	g.mp = {}
	g.overran = []
	g.selected = -1
	g.undo = []
	g.overrun_failed = []
	g.overrun_failed_hexes = []
	return g
}
function put(g, u, x) {
	g.units[u] = (x << 8) | (D.unit_max_steps[u] << 1)
}
function hexof(g, u) {
	return (g.units[u] & (2047 << 8)) >> 8
}
function alive(g, u) {
	return (g.units[u] & DEAD) === 0
}
function find_u(pred) {
	for (let u = 0; u < D.unit_name.length; u++)
		if (pred(u))
			return u
	return -1
}
function is_plain(x) {
	return D.hex_landform[x] === 1 && D.hex_terrain[x] === 3
}
function is_rough(x) {
	return (D.hex_landform[x] === 2 || D.hex_landform[x] === 3 ||
		D.hex_landform[x] === 4) && D.hex_terrain[x] === 3
}
function adj_pair(pa, pb) {
	for (const x of D.all_hexes) {
		if (x <= 0 || !pa(x))
			continue
		for (let d = 0; d < 6; d++) {
			const n = t.getNeighbor(x, d)
			if (n > 0 && pb(n))
				return { from: x, to: n }
		}
	}
	return null
}

/* 常用单位 */
const U = {
	armor: find_u(u => D.unit_nation[u] === "de" && D.unit_type[u] === "tank"),
	inf: find_u(u => D.unit_nation[u] === "de" && D.unit_type[u] === "inf"),
	slow: find_u(u => D.unit_nation[u] === "de" && D.unit_speed[u] === 1),
	foeArmor: find_u(u => D.unit_nation[u] === "ru" && D.unit_type[u] === "tank"),
	foeMech: find_u(u => D.unit_nation[u] === "ru" && D.unit_type[u] === "mech"),
	foeInf: find_u(u => D.unit_nation[u] === "ru" && D.unit_class[u] === 1 &&
		D.unit_attack[u] === 1),
}

/* ============================================================
 * §1  13.41B/C 地形耗费
 * ============================================================ */
console.log("\n§1  13.41B/C 地形耗费")
{
	eq(T.MP_CLEAR, 1, "13.41B 进入平原 = 1 MP")
	eq(T.MP_ROUGH_EXTRA, 1, "13.41C 崎岖额外 +1 MP")

	const plain = D.all_hexes.find(x => x > 0 && is_plain(x))
	const rough = D.all_hexes.find(x => x > 0 && is_rough(x))
	ok(!!plain, "数据中存在平原格")
	ok(!!rough, "数据中存在森林/山地/沼泽格")
	eq(t.hex_move_cost(plain), 1, "平原格耗费 = 1")
	eq(t.hex_move_cost(rough), 2, "崎岖格耗费 = 2（1 + 1）")

	/* 数据分布：确认三类崎岖地形都真实存在（避免规则分支空跑） */
	let n2 = 0, n3 = 0, n4 = 0
	for (const x of D.all_hexes) {
		if (x <= 0) continue
		if (D.hex_landform[x] === 2) n2++
		if (D.hex_landform[x] === 3) n3++
		if (D.hex_landform[x] === 4) n4++
	}
	ok(n2 > 0 && n3 > 0 && n4 > 0,
		"森林 " + n2 + " / 山地 " + n3 + " / 沼泽 " + n4 + " 均有数据")
}

/* ============================================================
 * §2  13.41B/C 实际移动扣费
 * ============================================================ */
console.log("\n§2  13.41B/C 移动扣费实测")
{
	const a = U.armor
	ok(a >= 0, "找到德国装甲单位")
	const mf = D.unit_speed[a]
	ok(mf > 1, "装甲移动因子 = " + mf)

	/* 平原 → 平原：扣 1 */
	const pp = adj_pair(is_plain, is_plain)
	ok(!!pp, "找到相邻的平原-平原格对")
	if (pp) {
		const g = fresh()
		put(g, a, pp.from)
		g.selected = a
		g.state = "move_destination"
		const g2 = R.action(g, "AX", "move", t.hex_to_id(pp.to))
		eq(hexof(g2, a), pp.to, "单位已进入目标格")
		eq(g2.mp[String(a)], mf - 1, "进平原扣 1 MP  (13.41B)")
	}

	/* 至崎岖：扣 2（两方向各验一次，避免只测到单侧） */
	for (const dir of ["plain→rough", "rough→plain"]) {
		const pr = dir === "plain→rough" ? adj_pair(is_plain, is_rough)
			: adj_pair(is_rough, is_plain)
		ok(!!pr, "找到相邻格对 " + dir)
		if (!pr) continue
		const g = fresh()
		put(g, a, pr.from)
		g.selected = a
		g.state = "move_destination"
		const g2 = R.action(g, "AX", "move", t.hex_to_id(pr.to))
		/* 13.4C 只按**进入**格的地形计费 */
		const want = is_rough(pr.to) ? mf - 2 : mf - 1
		eq(g2.mp[String(a)], want, dir + " 扣费正确")
	}
}

/* ============================================================
 * §3  13.41A 无补给不得移动
 * ============================================================ */
console.log("\n§3  13.41A 无补给单位不得移动")
{
	const a = U.armor
	const pp = adj_pair(is_plain, is_plain)
	if (a >= 0 && pp) {
		const g = fresh()
		put(g, a, pp.from)
		g.units[a] |= 32                 /* UNIT_STARVED_MASK：无补给 */
		g.selected = a
		g.state = "move_destination"
		const g2 = R.action(g, "AX", "move", t.hex_to_id(pp.to))
		eq(hexof(g2, a), pp.from, "无补给单位移动被拒，仍在原格  (13.41A)")
	} else ok(false, "缺单位或格")
}

/* ============================================================
 * §4  13.411 有补给总能走一格
 * ============================================================ */
console.log("\n§4  13.411 有补给单位总能走至少一格")
{
	eq(T.MP_ALWAYS_ONE_HEX, true, "13.411 开关已启用")

	/* speed=1 的单位从平原进崎岖：需 2 MP > 1 MP，但 13.411 应放行 */
	const s = U.slow
	const pr = adj_pair(is_plain, is_rough)
	ok(s >= 0 && !!pr, "找到 speed=1 的德国单位与平原-崎岖相邻格")
	if (s >= 0 && pr) {
		eq(D.unit_speed[s], 1, "该单位移动因子 = 1")
		const g = fresh()
		put(g, s, pr.from)
		g.selected = s
		g.state = "move_destination"
		const g2 = R.action(g, "AX", "move", t.hex_to_id(pr.to))
		eq(hexof(g2, s), pr.to, "MP 不足（1 < 2）仍能走一格  (13.411)")
		eq(g2.mp[String(s)], 0, "该次移动把剩余 MP 清零")
	}

	/* 13.411 只在**首步**生效：走过一格后再无 MP 则不得继续 */
	if (s >= 0) {
		const chain = []
		let cur = D.all_hexes.find(x => x > 0 && is_plain(x))
		for (let i = 0; i < 3 && cur > 0; i++) {
			let nx = -1
			for (let d = 0; d < 6; d++) {
				const n = t.getNeighbor(cur, d)
				if (n > 0 && is_plain(n) && chain.indexOf(n) < 0) { nx = n; break }
			}
			if (nx < 0) break
			chain.push(cur)
			cur = nx
		}
		if (chain.length >= 2) {
			const g = fresh()
			put(g, s, chain[0])
			g.selected = s
			g.state = "move_destination"
			const g2 = R.action(g, "AX", "move", t.hex_to_id(chain[1]))
			eq(g2.mp[String(s)], 0, "走一格后 MP = 0（speed=1 单位）")
			/* 再走一格应被拒（非首步，13.411 不再兜底） */
			ok(!t.can_move_to(s, chain[0]).ok, "首步之后，移动力耗尽无法原路返回")
		}
	}
}

/* ============================================================
 * §5  13.42 MP 不可转移 / 不可累积
 * ============================================================ */
console.log("\n§5  13.42 移动力不可转移或累积")
{
	const a = U.armor, b = U.inf
	ok(a >= 0 && b >= 0 && a !== b, "找到两枚不同的德国单位")
	const g = fresh()
	g.mp = {}
	t.set_unit_mp_left(a, 0)
	t.set_unit_mp_left(b, 3)
	eq(t.unit_mp_left(a), 0, "单位 A 的剩余 MP 独立记录为 0")
	eq(t.unit_mp_left(b), 3, "单位 B 的剩余 MP 独立记录为 3")
	eq(t.unit_mp_left(a), 0, "B 的 MP 不会流向 A  (13.42)")

	/* 初始值 = 移动因子；mp_reset 清空（不跨回合累积） */
	const g2 = fresh()
	g2.mp = {}
	eq(t.unit_mp_left(a), t.unit_move_factor(a), "未移动时剩余 MP = 移动因子")
	t.mp_reset()
	eq(Object.keys(g2.mp).length, 0, "mp_reset() 清空记录（不跨回合累积）")
}

/* ============================================================
 * §6  13.46 不得进入敌占据格
 * ============================================================ */
console.log("\n§6  13.46 不得进入敌占据格")
{
	const pp = adj_pair(is_plain, is_plain)
	const mine = U.armor, foe = U.foeInf
	ok(!!pp && mine >= 0 && foe >= 0, "找到相邻平原格与双方单位")
	if (pp && mine >= 0 && foe >= 0) {
		const g = fresh()
		put(g, mine, pp.from)
		put(g, foe, pp.to)
		g.selected = mine
		g.state = "move_destination"
		const g2 = R.action(g, "AX", "move", t.hex_to_id(pp.to))
		eq(hexof(g2, mine), pp.from, "进入敌占据格被拒  (13.46)")
		ok(alive(g2, foe), "守军未受任何损失")
	}
}

/* ============================================================
 * §7  13.4D 装甲 ZOC
 * ============================================================ */
console.log("\n§7  13.4D 装甲 ZOC（欧洲 +2）")
{
	eq(T.MP_ZOC_EUROPE, 2, "欧洲 ZOC 额外耗费 = 2")

	/* 构造 X-A-B：三格皆平原，A 邻 X，B 邻 A 但不邻 X */
	let tri = null
	for (const x of D.all_hexes) {
		if (x <= 0 || !is_plain(x)) continue
		for (let d = 0; d < 6 && !tri; d++) {
			const a = t.getNeighbor(x, d)
			if (a <= 0 || !is_plain(a)) continue
			for (let e = 0; e < 6 && !tri; e++) {
				const b = t.getNeighbor(a, e)
				if (b <= 0 || b === x || !is_plain(b)) continue
				let adjX = false
				for (let f = 0; f < 6; f++)
					if (t.getNeighbor(b, f) === x) adjX = true
				if (!adjX) tri = { x: x, a: a, b: b }
			}
		}
		if (tri) break
	}
	ok(!!tri, "找到平原三元组 X-A-B（A 在 X 的 ZOC 内，B 不在）")

	if (tri && U.foeArmor >= 0 && U.armor >= 0) {
		const g = fresh()
		put(g, U.foeArmor, tri.x)
		put(g, U.armor, tri.a)
		ok(t.in_enemy_armor_zoc(tri.a, "AX"), "A 处于敌装甲 ZOC")
		ok(!t.in_enemy_armor_zoc(tri.b, "AX"), "B 不在敌装甲 ZOC")

		eq(t.move_cost_into(U.armor, tri.a, tri.b), 3,
			"离开 ZOC 格：1（平原）+ 2（ZOC）= 3  (13.4D)")
		eq(t.move_cost_into(U.armor, tri.b, tri.a), 1,
			"**进入** ZOC 格不额外收费 = 1  (13.4D)")

		/* 走 action 路径，确认 UI 层一致 */
		const g2 = fresh()
		put(g2, U.foeArmor, tri.x)
		put(g2, U.armor, tri.a)
		g2.selected = U.armor
		g2.state = "move_destination"
		const mf = D.unit_speed[U.armor]
		const g3 = R.action(g2, "AX", "move", t.hex_to_id(tri.b))
		eq(g3.mp[String(U.armor)], mf - 3, "移动后扣 3 MP（与 move_cost_into 一致）")

		/* 机械化步兵不产生 ZOC */
		if (U.foeMech >= 0) {
			const g4 = fresh()
			put(g4, U.foeMech, tri.x)
			put(g4, U.armor, tri.a)
			ok(!t.in_enemy_armor_zoc(tri.a, "AX"),
				"机械化步兵**不**产生 ZOC  (13.4D)")
			eq(t.move_cost_into(U.armor, tri.a, tri.b), 1,
				"无 ZOC 时离开该格只付 1")
		}

		/* 敌方非装甲地面单位也不产生 ZOC */
		if (U.foeInf >= 0) {
			const g5 = fresh()
			put(g5, U.foeInf, tri.x)
			ok(!t.in_enemy_armor_zoc(tri.a, "AX"),
				"敌方步兵**不**产生 ZOC（ZOC 仅装甲）  (13.4D)")
		}
	}
}

/* ============================================================
 * §8  13.43 格边阻断
 * ============================================================ */
console.log("\n§8  13.43 地面单位不得进入纯海洋格")
{
	const a = U.armor
	let pair = null
	for (const x of D.all_hexes) {
		if (x <= 0 || D.hex_terrain[x] !== 2) continue
		for (let d = 0; d < 6; d++) {
			const n = t.getNeighbor(x, d)
			if (n > 0 && D.hex_terrain[n] === 1) { pair = { land: x, sea: n }; break }
		}
		if (pair) break
	}
	ok(!!pair, "找到陆-海相邻格对")
	if (pair && a >= 0) {
		const g = fresh()
		put(g, a, pair.land)
		g.selected = a
		g.state = "move_destination"
		const g2 = R.action(g, "AX", "move", t.hex_to_id(pair.sea))
		eq(hexof(g2, a), pair.land, "地面单位不得进入纯海洋格  (13.43A)")
	}
}

/* ============================================================
 * §9  12.22A 移动途中不受堆叠限制
 * ============================================================ */
console.log("\n§9  12.22A 移动途中堆叠")
{
	eq(T.STACKING_APPLIES_WHILE_MOVING, false, "移动途中不校验堆叠")

	const pp = adj_pair(is_plain, is_plain)
	const stack = []
	for (let u = 0; u < D.unit_name.length && stack.length < 6; u++)
		if (D.unit_nation[u] === "de" && D.unit_class[u] === 1)
			stack.push(u)
	ok(stack.length >= 6, "取到 6 枚德国地面单位用于堆叠测试")
	if (pp && stack.length >= 6) {
		const g = fresh()
		for (const u of stack) put(g, u, pp.to)     /* 全部堆在 to 格 */
		const mover = stack[0]
		put(g, mover, pp.from)
		g.selected = mover
		g.state = "move_destination"
		const g2 = R.action(g, "AX", "move", t.hex_to_id(pp.to))
		eq(hexof(g2, mover), pp.to, "允许**移动进入**超堆格（途中不受限）  (12.22A)")
		/* 结束移动时应被拒（不得停在超堆格） */
		const before = g2.selected
		const g3 = R.action(g2, "AX", "stop")
		ok(g3.selected === before,
			"stop() 在超堆格被拒，单位仍处于选中状态  (12.22A)")
	}
}

/* ============================================================
 * §10  邻接与坐标自洽
 * ============================================================ */
console.log("\n逐格移动：棋盘提示、动作与撤回")
{
	const pp = adj_pair(is_plain, is_plain)
	let g = fresh()
	const mover = U.armor
	put(g, mover, pp.from)
	put(g, U.inf, pp.to)
	g.selected = mover
	g.state = "move_destination"
	const target = t.hex_to_id(pp.to)
	const initial = R.view(g, "AX")
	ok(initial.actions.move.includes(target), "单个友军所在格可选")
	ok(initial.prompt.includes("剩余移动力 " + D.unit_speed[mover]), "提示显示当前移动力")
	const far = D.all_hexes.find(x => is_plain(x) && Math.abs(x - pp.from) > 100)
	R.action(g, "AX", "move", t.hex_to_id(far))
	eq(hexof(g, mover), pp.from, "直接提交远格也不能跳格")
	R.action(g, "AX", "move", target)
	eq(hexof(g, mover), pp.to, "可进入高亮的友军格")
	g = R.action(g, "AX", "undo")
	eq(hexof(g, mover), pp.from, "撤回恢复原格")
	eq(R.view(g, "AX").mp_left, initial.mp_left, "撤回恢复移动力")
	const third = find_u(u => u !== mover && u !== U.inf && D.unit_nation[u] === "de")
	put(g, third, pp.to)
	g.mp[mover] = 1
	const last = R.view(g, "AX")
	ok(!(last.actions.move || []).includes(target), "最后一点移动力不能停在满堆格")
	R.action(g, "AX", "move", target)
	eq(hexof(g, mover), pp.from, "执行入口同样拒绝超堆终点")
}

console.log("\n§10  邻接与坐标系统自洽")
{
	let checked = 0, asym = 0
	for (const x of D.all_hexes) {
		if (x <= 0) continue
		for (let d = 0; d < 6; d++) {
			const n = t.getNeighbor(x, d)
			if (n <= 0) continue
			checked++
			let back = false
			for (let e = 0; e < 6; e++)
				if (t.getNeighbor(n, e) === x) back = true
			if (!back) asym++
		}
	}
	ok(checked > 10000, "检查了 " + checked + " 条邻接关系")
	eq(asym, 0, "邻接关系完全对称（无单向边）")

	eq(t.parse_hex_id(t.hex_to_id(45)), 45, "hex_to_id / parse_hex_id 往返一致")
	eq(t.hex_move_cost(45), 1, "hex 45 为平原（耗费 1）")
}

/* ============================================================
 * 汇总
 * ============================================================ */
console.log("\n" + "=".repeat(56))
if (fails === 0)
	console.log("test-move：全部通过 ✓  （纯陆军移动 13.4）")
else
	console.log("test-move：失败 " + fails + " 项 ✗")
process.exit(fails === 0 ? 0 : 1)
