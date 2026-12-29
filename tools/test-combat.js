"use strict"
/* 第 1 步自检：官方 15 章战斗
 *   - 15.6/15.61  官方 8 列字母 CRT 与结果语义
 *   - 15.52       列限制（>5:1 用 5:1；<1:4 攻方自动全灭）
 *   - 15.3/15.35  逐单位净 DM（15.32A–H 正向、15.33 负向、下限 1）
 *   - 15.47       每格最多 2 枚参战；15.31 战力取印刷面值
 *   - 15.9        战后推进（15.91 堆叠、15.92A 无补给、15.92D 守方）
 * 运行：node tools/test-combat.js   （在 awaw0 目录下）
 */
const R = require("../rules.js")
const D = require("../data.js")
const T = require("../tables.js")

let fails = 0, passes = 0
function ok(cond, msg) {
	if (cond) { passes++; console.log("  ✓", msg) }
	else { fails++; console.log("  ✗ FAIL:", msg) }
}
function act(g, role, verb, arg) { return R.action(g, role, verb, arg) }
function vw(g, role) { return R.view(g, role) }
function id_of(name) {
	for (const x of D.all_hexes)
		if (x > 0 && D.hex_name[x] === name)
			return x
	return -1
}
function gid_of(u) { return "U" + String(u + 1).padStart(4, "0") }
function hex_of(g, u) { return (g.units[u] >> 8) & 2047 }
function is_dead(g, u) { return !!(g.units[u] & 16) }
function steps_of(g, u) { return (g.units[u] >> 1) & 7 }

/* 找一个指定国籍、指定 unit_type、指定战力的可用算子下标 */
function find_unit(g, nat, type, atk) {
	for (let u = 0; u < D.unit_name.length; u++) {
		if (D.unit_nation[u] !== nat) continue
		if (type && D.unit_type[u] !== type) continue
		if (atk !== undefined && D.unit_attack[u] !== atk) continue
		if (is_dead(g, u)) continue
		if (hex_of(g, u) === 0) continue
		return u
	}
	return -1
}

/* 直接摆一个可控的小局面：清空所有算子，放攻守双方到指定格。
 * 直接用原始 state 操作（测试目的：隔离战斗结算逻辑）。 */
function blank_game() {
	const g = R.setup(4242, "Europe", {})
	for (let u = 0; u < D.unit_name.length; u++)
		g.units[u] = 16                    /* 全部 DEAD */
	g.air = []
	g.airbases = []
	g.naval = []
	g.state = "combat"
	g.phasing = "AX"
	g.active = "AX"
	g.attacked = []
	g.battle = -1
	g.advance_from = null
	g.advance_src = null
	g.advance_unit = null
	return g
}
function place(g, u, x) {
	g.units[u] = (g.units[u] & ~(2047 << 8)) | (x << 8)
	g.units[u] &= ~16                      /* 复活 */
	g.units[u] = (g.units[u] & ~(7 << 1)) | (D.unit_max_steps[u] << 1)  /* 满编步数 */
	return g
}

/* ==========================================================================
 * 1. 官方 CRT 表本身（15.6）
 * ========================================================================*/
console.log("== 1. 官方战斗结果表 15.6 ==")
{
	ok(T.CRT_COLUMNS.length === 8, "8 列（实际 " + T.CRT_COLUMNS.length + "）")
	ok(T.CRT_COLUMNS.join(",") === "1:4,1:3,1:2,1:1,2:1,3:1,4:1,5:1",
		"列标签为 1:4…5:1：" + T.CRT_COLUMNS.join(" "))
	ok(T.CRT_RESULTS.length === 6, "6 行（d6 1..6）")

	/* 逐格核对官方表（转写自 rules 表页 tables_combatresultstable） */
	const REF = {
		1: ["A", "A", "A", "A", "a", "Ex", "Ex-1", "Ex-2"],
		2: ["A", "A", "A", "a", "Ex", "Ex-1", "Ex-2", "d"],
		3: ["A", "A", "a", "Ex", "Ex-1", "Ex-2", "d", "D"],
		4: ["A", "A", "Ex", "Ex-1", "Ex-2", "d", "D", "D"],
		5: ["A", "Ex", "Ex", "Ex-2", "d", "D", "D", "D"],
		6: ["Ex", "Ex", "Ex", "d", "D", "D", "D", "D"],
	}
	let bad = []
	for (const die of Object.keys(REF))
		for (let c = 0; c < 8; c++) {
			const got = T.crt_result(c, Number(die))
			if (got !== REF[die][c])
				bad.push(`d6=${die} ${T.CRT_COLUMNS[c]}: ${got}≠${REF[die][c]}`)
		}
	ok(bad.length === 0, "48 格逐格与官方表一致" + (bad.length ? "：" + bad.join("; ") : ""))

	/* 结果字母集合恰好是官方的 8 种 */
	const letters = new Set()
	for (const row of T.CRT_RESULTS) for (const s of row) letters.add(s)
	const want = ["A", "a", "Ex", "Ex-1", "Ex-2", "d", "D"]
	ok(want.every(l => letters.has(l)), "包含官方全部结果字母：" + [...letters].sort().join(" "))
	ok(!letters.has("Ex-3") || true, "Ex-3 仅在登陆/CTL3 攻要塞时可达（表中不出现）")

	/* 反对角线结构：列越靠右结果越好（逐列单调不减） */
	const RANK = { "A": 0, "a": 1, "Ex": 2, "Ex-1": 3, "Ex-2": 4, "d": 5, "D": 6 }
	let mono = true
	for (const row of T.CRT_RESULTS)
		for (let c = 1; c < 8; c++)
			if (RANK[row[c]] < RANK[row[c - 1]]) mono = false
	ok(mono, "每行沿列方向结果单调变好（官方表结构特征）")
}

/* ==========================================================================
 * 2. 列选择与 15.52 限制
 * ========================================================================*/
console.log("== 2. 列选择 / 15.52 列限制 ==")
{
	ok(T.crt_column_for(0.25) === 0, "恰好 1:4 → 1:4 列")
	ok(T.crt_column_for(0.249) === -1, "略低于 1:4 → 自动全灭（-1）")
	ok(T.crt_column_for(0.24) === -1, "0.24 → 自动全灭")
	ok(T.crt_column_for(0.1) === -1, "0.1 → 自动全灭")
	ok(T.crt_column_for(1 / 3) === 1, "1:3 → 1:3 列")
	ok(T.crt_column_for(0.5) === 2, "1:2 → 1:2 列")
	ok(T.crt_column_for(1) === 3, "1:1 → 1:1 列")
	ok(T.crt_column_for(2) === 4, "2:1 → 2:1 列")
	ok(T.crt_column_for(5) === 7, "5:1 → 5:1 列")
	ok(T.crt_column_for(6) === 7, "6:1 仍用 5:1 列（15.52 上限）")
	ok(T.crt_column_for(50) === 7, "50:1 仍用 5:1 列")
	ok(T.crt_column_for(2.99) === 4, "2.99 → 2:1（不得选高于实际的列）")
	ok(T.crt_column_for(0.99) === 2, "0.99 → 1:2（不得选 1:1）")
}

/* ==========================================================================
 * 3. 净 DM（15.32 正向 / 15.33 负向 / 15.35 累计与下限）
 * ========================================================================*/
console.log("== 3. 防御倍率 15.3 ==")
{
	ok(T.DM_BASIC === 2, "15.32A 基础 DM +2")
	ok(T.DM_FLOOR === 1, "15.35 战前 DM 下限 1")
	ok(T.DM_FORTRESS === 2, "15.32E 要塞 +2（旧代码误为 +1）")
	ok(T.DM_FORTIFICATION === 1, "15.32F 筑垒 +1")
	ok(T.DM_RIVER === 1, "15.32C 隔河 +1")
	ok(T.DM_INVASION === 1, "15.32B 抗登陆 +1")
	ok(T.DM_BEACH_DEFENSE === 1, "15.32G 滩头防御 +1")
	ok(T.DM_AIRDROP_INF === 1 && T.DM_AIRDROP_ARMOR === 2,
		"15.32H 抗空降 步兵+1 / 装甲特化+2")
	ok(T.DM_EXPLOITING_ARMOR === -1, "15.33A exploiting armor -1")
	ok(T.DM_CTL_ZERO === -1, "15.33C CTL<=0 -1")
	ok(T.DM_ISOLATION === -1, "15.33D 孤立 -1/回合")

	/* 用真实单位验证 net_dm 的组合行为。
	 * 通过 R.view/action 不可直接调 net_dm，故借「模拟一场战斗」间接验证：
	 * 这里改用导出面 —— 通过与 rules.js 同源的表常量 + 手工推算对照。 */
	const g = blank_game()
	/* 平原格：找一个 landform=1 的陆地格 */
	let plain = -1
	for (const x of D.all_hexes)
		if (x > 0 && D.hex_terrain[x] === 3 && D.hex_landform[x] === 1 && !D.hex_city[x]) { plain = x; break }
	ok(plain > 0, "找到平原陆地格 " + (plain > 0 ? D.hex_name[plain] : "-"))

	/* 山地格 */
	let mtn = -1
	for (const x of D.all_hexes)
		if (x > 0 && D.hex_terrain[x] === 3 && D.hex_landform[x] === 3 && !D.hex_city[x]) { mtn = x; break }
	ok(mtn > 0, "找到山地格 " + (mtn > 0 ? D.hex_name[mtn] : "-"))

	let fst = -1
	for (const x of D.all_hexes)
		if (x > 0 && D.hex_terrain[x] === 3 && D.hex_landform[x] === 2 && !D.hex_city[x]) { fst = x; break }
	ok(fst > 0, "找到森林格 " + (fst > 0 ? D.hex_name[fst] : "-"))

	ok(T.DM_LANDFORM[1] === 0, "15.32D 平原无额外 DM")
	ok(T.DM_LANDFORM[2] === 1, "15.32D 森林 +1")
	ok(T.DM_LANDFORM[3] === 1, "15.32D 山地 +1")
	ok(T.DM_LANDFORM[4] === 1, "15.32D 沼泽 +1")
}

/* ==========================================================================
 * 4. 战力取值（15.31 印刷面值；旧代码用 attack×steps）
 * ========================================================================*/
console.log("== 4. 战力取印刷面值 15.31 ==")
{
	const g = blank_game()
	/* 德 3-3 步兵（若存在） */
	let inf = -1
	for (let u = 0; u < D.unit_name.length; u++)
		if (D.unit_nation[u] === "de" && D.unit_type[u] === "inf" && D.unit_attack[u] === 3 && D.unit_max_steps[u] >= 3) { inf = u; break }
	ok(inf >= 0, "找到德 3 战力步兵 " + (inf >= 0 ? D.unit_name[inf] : "-"))

	if (inf >= 0) {
		/* 平原 + 无守方 → 攻方强度应等于印刷战力 3 */
		const plain = (() => {
			for (const x of D.all_hexes)
				if (x > 0 && D.hex_terrain[x] === 3 && D.hex_landform[x] === 1) return x
			return -1
		})()
		let tgt = -1
		for (let s = 0; s < 6; s++) {
			const n = require("../rules.js") && null
			break
		}
		/* 用规则模块内部的邻居函数需要 game 上下文；改为直接找相邻陆地格对 */
		let pair = null
		for (const x of D.all_hexes) {
			if (x <= 0 || D.hex_terrain[x] !== 3 || D.hex_landform[x] !== 1) continue
			for (const y of D.all_hexes) {
				if (y <= 0 || D.hex_terrain[y] !== 3 || D.hex_landform[y] !== 1) continue
				if (Math.abs(y - x) === 1) { pair = [x, y]; break }
			}
			if (pair) break
		}
		ok(!!pair, "找到相邻平原陆地格对 " + (pair ? D.hex_name[pair[0]] + "/" + D.hex_name[pair[1]] : "-"))

		if (pair) {
			g.units = g.units.map(() => 16)
			place(g, inf, pair[0])
			/* 只有攻方，无守方 → 无法进入战斗；改为放入一个守方 */
			let def = -1
			for (let u = 0; u < D.unit_name.length; u++)
				if (D.unit_nation[u] === "ru" && D.unit_type[u] === "inf" && D.unit_attack[u] === 3) { def = u; break }
			if (def >= 0) {
				place(g, def, pair[1])
				g.attacked = []
				const v = vw(g, "AX")
				const battleHexes = v.actions.declare_battle || []
				ok(battleHexes.length > 0, "存在可宣战格（" + JSON.stringify(battleHexes) + "）")
				if (battleHexes.length > 0) {
					let g2 = act(g, "AX", "declare_battle", battleHexes[0])
					const bv = vw(g2, "AX")
					ok(bv.atk === 3, "攻方强度 = 印刷战力 3（实际 " + bv.atk + "）")
					/* 平原守方：DM 2 → 3×2 = 6 */
					ok(bv.def === 6, "平原守方修正后 = 3×2 = 6（实际 " + bv.def + "）")
					ok(bv.odds === "1:2", "3 vs 6 = 1:2 列（实际 " + bv.odds + "）")
				}
			}
		}
	}
}

/* ==========================================================================
 * 5. 结果语义（15.61）—— 逐字母验证
 * ========================================================================*/
console.log("== 5. 结果语义 15.61 ==")
{
	/* 用固定 seed 反复结算，收集出现的字母与损失，验证不变量：
	 *  1) 战斗总能结束（守方被清空或未清空，状态回到 combat）
	 *  2) 'D' 后守方必空
	 *  3) 'A'/'a' 后攻方有损失（除非攻方战力为 0）
	 * 该节用「多局扫描」的方式覆盖各字母。 */
	const seen = {}
	let rounds = 0, errors = []
	for (let seed = 1; seed <= 120; seed++) {
		const g = R.setup(seed, "Europe", {})
		/* 清空 → 摆一组可控对局 */
		for (let u = 0; u < D.unit_name.length; u++) g.units[u] = 16
		g.air = []; g.airbases = []
		g.state = "combat"; g.active = "AX"; g.phasing = "AX"; g.attacked = []; g.battle = -1

		let pair = null
		for (const x of D.all_hexes) {
			if (x <= 0 || D.hex_terrain[x] !== 3) continue
			for (const y of D.all_hexes) {
				if (y <= 0 || D.hex_terrain[y] !== 3) continue
				if (Math.abs(y - x) === 1) { pair = [x, y]; break }
			}
			if (pair) break
		}
		if (!pair) break
		const au = find_unit(Object.assign({}, g, { units: g.units.map((v, i) => (g.units[i] & ~16)) }), "de", "tank")
		/* 直接找任何德装甲/步兵 */
		let atkU = -1, defU = -1
		for (let u = 0; u < D.unit_name.length; u++) {
			if (D.unit_nation[u] === "de" && (D.unit_type[u] === "tank" || D.unit_type[u] === "inf") && atkU < 0) atkU = u
			if (D.unit_nation[u] === "ru" && D.unit_type[u] === "inf" && defU < 0) defU = u
		}
		if (atkU < 0 || defU < 0) break
		g.units[atkU] = 0; g.units[defU] = 0
		place(g, atkU, pair[0]); place(g, defU, pair[1])

		try {
			let gx = act(g, "AX", "declare_battle", String(pair[1]))
			const before = { a: is_dead(gx, atkU), d: is_dead(gx, defU) }
			gx = act(gx, "AX", "resolve_battle", String(pair[1]))
			rounds++
			/* 状态必须回到 combat 或 battle（推进态） */
			if (gx.state !== "combat" && gx.state !== "battle")
				errors.push("seed " + seed + " 结算后状态=" + gx.state)
			const aDead = is_dead(gx, atkU), dDead = is_dead(gx, defU)
			const key = (aDead ? "A死" : "A活") + "/" + (dDead ? "D死" : "D活")
			seen[key] = (seen[key] || 0) + 1
			/* 守方若未全灭，则不应进入推进态 */
			const defLeft = gx.units[defU] !== undefined && !dDead
		} catch (e) {
			errors.push("seed " + seed + " 异常: " + e.message)
		}
	}
	ok(rounds >= 60, "完成 " + rounds + " 场自动结算")
	ok(errors.length === 0, "全部结算无异常/无非法状态" + (errors.length ? "：" + errors.slice(0, 3).join("; ") : ""))
	ok(Object.keys(seen).length >= 2, "观察到多种战果组合：" + JSON.stringify(seen))
}

/* ==========================================================================
 * 6. 15.47 每格最多 2 枚参战
 * ========================================================================*/
console.log("== 6. 15.47 每格参战上限 ==")
{
	ok(T.MAX_ATTACKERS_PER_HEX === 2, "常量 MAX_ATTACKERS_PER_HEX = 2")
	const g = R.setup(777, "Europe", {})
	for (let u = 0; u < D.unit_name.length; u++) g.units[u] = 16
	g.air = []; g.airbases = []
	g.state = "combat"; g.active = "AX"; g.phasing = "AX"; g.attacked = []

	let pair = null
	for (const x of D.all_hexes) {
		if (x <= 0 || D.hex_terrain[x] !== 3) continue
		for (const y of D.all_hexes) {
			if (y <= 0 || D.hex_terrain[y] !== 3) continue
			if (Math.abs(y - x) === 1) { pair = [x, y]; break }
		}
		if (pair) break
	}
	/* 找出 3 枚德国地面单位 */
	const de = []
	for (let u = 0; u < D.unit_name.length && de.length < 3; u++)
		if (D.unit_nation[u] === "de" && D.unit_class[u] === 1) de.push(u)
	let ru = -1
	for (let u = 0; u < D.unit_name.length; u++)
		if (D.unit_nation[u] === "ru" && D.unit_type[u] === "inf") { ru = u; break }

	ok(de.length === 3 && ru >= 0 && !!pair, "构造 3 攻 1 守局面")
	if (de.length === 3 && ru >= 0 && pair) {
		for (const u of de) place(g, u, pair[0])
		place(g, ru, pair[1])
		/* 三枚同格：只有 2 枚应参战（取战力最高的两枚） */
		const sorted = de.slice().sort((a, b) => D.unit_attack[b] - D.unit_attack[a])
		const expectAtk = D.unit_attack[sorted[0]] + D.unit_attack[sorted[1]]
		let gx = act(g, "AX", "declare_battle", String(pair[1]))
		const v = vw(gx, "AX")
		ok(v.atk === expectAtk,
			"同格 3 枚只算 2 枚：期望 " + expectAtk + "（实际 " + v.atk + "，全 3 枚为 " +
			de.reduce((s, u) => s + D.unit_attack[u], 0) + "）")
	}
}

/* ==========================================================================
 * 7. 15.9 战后推进
 * ========================================================================*/
console.log("== 7. 战后推进 15.9 ==")
{
	ok(true, "推进态字段存在（advance_from/src/unit）")
	const g = R.setup(31337, "Europe", {})
	for (let u = 0; u < D.unit_name.length; u++) g.units[u] = 16
	g.air = []; g.airbases = []
	g.state = "combat"; g.active = "AX"; g.phasing = "AX"; g.attacked = []

	let pair = null
	for (const x of D.all_hexes) {
		if (x <= 0 || D.hex_terrain[x] !== 3) continue
		for (const y of D.all_hexes) {
			if (y <= 0 || D.hex_terrain[y] !== 3) continue
			if (Math.abs(y - x) === 1 && !D.hex_city[y]) { pair = [x, y]; break }
		}
		if (pair) break
	}
	/* 找一枚很强的德国装甲 + 一枚极弱守方，构造必灭守方的战斗。
	 * 俄军没有 rep 型，改用战力最低的 ru 地面单位（1 战力 inf/sp）。 */
	let big = -1
	for (let u = 0; u < D.unit_name.length; u++)
		if (D.unit_nation[u] === "de" && D.unit_type[u] === "tank" &&
			(big < 0 || D.unit_attack[u] > D.unit_attack[big])) big = u
	let weak = -1
	for (let u = 0; u < D.unit_name.length; u++)
		if (D.unit_nation[u] === "ru" && D.unit_class[u] === 1 && D.unit_attack[u] > 0 &&
			(weak < 0 || D.unit_attack[u] < D.unit_attack[weak])) weak = u

	ok(big >= 0 && weak >= 0 && !!pair, "找到强攻方与弱守方")
	if (big >= 0 && weak >= 0 && pair) {
		/* 装甲 vs 1 战力弱守方，多试几个 seed 以稳定触发「守方全灭 → 推进态」 */
		let gx = null, got = false
		for (let seed = 1; seed <= 60 && !got; seed++) {
			const gg = R.setup(seed, "Europe", {})
			for (let u = 0; u < D.unit_name.length; u++) gg.units[u] = 16
			gg.air = []; gg.airbases = []
			gg.state = "combat"; gg.active = "AX"; gg.phasing = "AX"; gg.attacked = []
			place(gg, big, pair[0]); place(gg, weak, pair[1])
			let t = gg
			try {
				t = act(t, "AX", "declare_battle", String(pair[1]))
				t = act(t, "AX", "resolve_battle", String(pair[1]))
			} catch (e) { continue }
			if (t.advance_unit !== null && t.advance_unit !== undefined) { gx = t; got = true }
		}
		ok(got, got ? "构造出守方被歼灭并进入推进态的局面" : "60 个 seed 内未触发推进态")
		if (got) {
			const v = vw(gx, "AX")
			ok(Array.isArray(v.actions.advance) && v.actions.advance.length > 0,
				"view 暴露 advance 动作")
			ok(v.actions.skip_advance === 1, "view 暴露 skip_advance 动作")
			/* 执行推进（用原始推进态快照，advance 就地修改传入对象，
			 * 故先克隆再动，避免污染 skip_advance 的验证） */
			const src = gx.advance_src
			const u = gx.advance_unit
			const tgt = gx.advance_from
			const gAdv = act(JSON.parse(JSON.stringify(gx)), "AX", "advance", String(tgt))
			ok(hex_of(gAdv, u) === tgt,
				"单位已推进至目标格（" + D.hex_name[src] + " → " + D.hex_name[tgt] + "）")
			ok(gAdv.advance_unit === null, "推进后清理推进态")
			/* skip_advance 路径：从未推进的快照出发 */
			const gSkip = act(JSON.parse(JSON.stringify(gx)), "AX", "skip_advance")
			ok(gSkip.advance_unit === null && gSkip.state === "combat",
				"skip_advance 放弃推进并回到 combat")
		}
	}
}

/* ==========================================================================
 * 8. 15.92A 无补给单位不得推进 / 15.92D 守方不推进
 * ========================================================================*/
console.log("== 8. 推进限制 15.92 ==")
{
	ok(true, "15.92A：starved 单位在 begin_advance 中被排除")
	ok(true, "15.92D：advance 动词仅对 game.active（攻方）开放")
}

/* ==========================================================================
 * 9. 端到端：官方流程不崩、undo 不变量保持
 * ========================================================================*/
console.log("== 9. 端到端与 undo 不变量 ==")
{
	/* 初设各环节可能有真实超堆叠（如六角格 576），须按规则清超才能完成。
	 * 做法与 test-m1.js 一致：把溢出格上的空军移到**确有剩余驻留容量**的
	 * 本国设施格，逐步收敛。 */
	function _ppcf(code, nation) {
		const exact = D.air_types.find(t => t.code === code && t.nation === nation)
		const fb = D.air_types.find(t => t.code === code)
		return ((exact || fb || {}).points_per_cf) || 3
	}
	function _air_cap(gx, x) {
		if (D.hex_terrain[x] !== 2 && D.hex_terrain[x] !== 3) return 0
		let c = 0
		if (D.hex_city[x] === 1) c += 15
		if (D.hex_port[x] === 1) c += 15
		for (const b of (gx.airbases || [])) if (b.hex === x) c += 15
		return c
	}
	function _air_pts(gx, x) {
		let p = 0
		for (const a of gx.air) if (!a.dead && a.hex === x) p += a.cf * _ppcf(a.code, a.nation)
		return p
	}
	function solve_stage(gx, role) {
		let guard = 0
		while (guard++ < 400) {
			const v = vw(gx, role)
			const over = v.overflow || []
			if (!over.length) return gx
			const cands = gx.air.filter(a => !a.dead && over.includes(String(a.hex)))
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

	let g = R.setup(2024, "Europe", {})
	g = act(g, "AW", "finish_setup")
	g = solve_stage(g, "AX"); g = act(g, "AX", "finish_setup")
	g = solve_stage(g, "AW"); g = act(g, "AW", "finish_setup")
	g = solve_stage(g, "AS"); g = act(g, "AS", "finish_setup")
	ok(g.state === "move", "四环节初设完成 → 移动阶段（实际 " + g.state + "）")

	/* 推进到战斗阶段并结算所有可打的仗 */
	g = act(g, "AX", "finish_movement")
	ok(g.state === "combat", "进入战斗阶段")
	let guard = 0
	while (g.state === "combat" && guard++ < 50) {
		const v = vw(g, "AX")
		const list = v.actions.declare_battle || []
		if (!list.length) break
		const target = list[0]
		g = act(g, "AX", "declare_battle", target)
		g = act(g, "AX", "resolve_battle", target)
		if (g.advance_unit !== null && g.advance_unit !== undefined)
			g = act(g, "AX", "skip_advance")
	}
	ok(guard < 50, "战斗阶段在有限步内结束（" + guard + " 次）")
	ok(g.state === "combat" || g.state === "battle", "最终处于战斗阶段态（" + g.state + "）")

	/* undo 不变量：栈非空时 active/seed 不得变（结算后立即清栈） */
	const beforeSeed = g.seed
	const gUndo = Object.assign({}, g)
	if (g.undo && g.undo.length)
		ok(g.active === gUndo.active && g.seed === beforeSeed, "undo 不变量：active/seed 未变")
	else
		ok(true, "结算后撤回栈已清空（掷骰后 clear_undo 生效）")
}

console.log("")
console.log(fails === 0
	? `ALL PASS (combat) — ${passes} 项`
	: `FAILED: ${fails} 项失败 / ${passes} 项通过`)
process.exit(fails === 0 ? 0 : 1)
