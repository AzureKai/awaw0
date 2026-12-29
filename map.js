/* 欧洲剧本网格（2026-10-14 依 hex.csv 行名与 hexside.js 格边数据修正奇偶）
 * 六角格 114.84 × 130.49（尖顶朝上 pointy-top），
 * 偶数行 51 列 / 奇数行 50 列（奇数行右移半格），共 40 行 2020 格。
 * 行首 id 由 rowWidth 前缀和决定（row0 起 0，row1 起 51……）。
 * 锚点：左灰边 34、上灰边 55 → 第 0 行第 0 列格心 (91.5, 120)。
 * 其他剧本先占位。 */
"use strict"

;(function () {
	const w = window
	w.data = w.data || {}
	w.data.scenarios = w.data.scenarios || {}
	w.data.maps = w.data.maps || {}

	/* 剧本 → 地图 id */
	w.data.scenarios["欧洲剧本"] = "europe"
	w.data.scenarios["亚洲剧本"] = "asia"
	w.data.scenarios["北非剧本"] = "africa"
	w.data.scenarios["巴巴罗萨"] = "barbarossa"

	/* 服务端 exports.scenarios 英文名映射（rules.js 下发 "Europe" 等） */
	w.data.scenarios["Europe"] = "europe"
	w.data.scenarios["AWAW Europe (Foundation)"] = "europe"
	w.data.scenarios["AWAW Economy & Control Test"] = "europe"
	w.data.scenarios["AWAW Poland Rebuild Test"] = "europe"
	w.data.scenarios["A3R SR Test"] = "europe"
	w.data.scenarios["A3R Europe (Prototype)"] = "europe"
	w.data.scenarios["Barbarossa"] = "barbarossa"
	w.data.scenarios["North Africa"] = "africa"
	w.data.scenarios["Pacific"] = "asia"

	const HEX_W = 114.84       // 原 115 → 114.84
	const HEX_H = 130.49       // 原 130 → 130.49
	const ROW_STEP = HEX_H * 3 / 4      // = 97.8675
	const ORIGIN_X = 91.5
	const ORIGIN_Y = 120
	const ROWS = 40
	const COLS_EVEN = 51
	const COLS_ODD  = 50

	function build_cells() {
		const cells = {}
		let hid = 0
		for (let r = 0; r < ROWS; r++) {
			const is_odd = (r & 1) === 1
			const cols = is_odd ? COLS_ODD : COLS_EVEN
			const off_x = is_odd ? HEX_W / 2 : 0
			for (let c = 0; c < cols; c++) {
			cells[String(hid)] = {
				x: ORIGIN_X + off_x + c * HEX_W,
				y: ORIGIN_Y + r * ROW_STEP,
			}
			hid++
			}
		}
		return cells
		}
		
	w.data.maps.europe = {
		name: "欧洲剧本",
		hex_w: HEX_W,
		hex_h: HEX_H,
		map_width: 5956,
		map_height: 4042,
		bg: "map.png",
		origin: { x: ORIGIN_X, y: ORIGIN_Y },
		rows: ROWS,
		cols_even: COLS_EVEN,
		cols_odd: COLS_ODD,
		cells: build_cells(),
	}

	/* ---------- 地图盒子（MAP BOX）：六角格上方的透明叠放区域 ----------
	 * 坐标 = 原 map.png 像素（5956×4042），rect 存任意对角两点 [x1,y1,x2,y2]，
	 * 按 origin 锚系换算：
	 *   tl (0,0)在左上，x向右、y向下 · bl 左下，x右、y上
	 *   br 右下，x向左增、y向上增   · tr 右上，x向左增、y向下增
	 * parts：内部递归分区（axis "x"=竖切左右 / "y"=横切上下；fr=占比；kids=子块）
	 * grid ：回合轨特殊形（col_labels/row_labels/col_gap px，行间等分） */
	w.data.maps.europe.boxes = {
		list: [
			{ id:"us_atl",  cn:"大西洋美国盒子", origin:"tl", rect:[50,77,525,525] },
			{ id:"murmansk", cn:"摩尔曼斯克盒子", origin:"tl", rect:[542,79,763,337],
			  parts:{ axis:"x", fr:[0.5,0.5], kids:[
				{ cn:"AL 放置区", tone:"al" },
				{ cn:"AX 放置区", tone:"ax" } ] } },
			{ id:"atl_sw",  cn:"大西洋SW盒子", origin:"tl", rect:[50,572,525,1045],
			  // Printed dividers on map.png are at y=930 and x=286.
			  parts:{ axis:"y", fr:[358/473,115/473], kids:[
				{ cn:"西线区" },
				{ axis:"x", fr:[236/475,239/475], kids:[
					{ cn:"地中海战线区", label_offset:56 },
					{ cn:"东线区", label_offset:56 } ] } ] } },
			{ id:"turns",   cn:"回合盒子", origin:"bl", rect:[65,50,1435,860],
			  grid:{ col_labels:[ "1939", "1940", "1941", "1942", "1943", "1944", "1945", "1946" ],
					row_labels:[ "春", "夏", "秋", "冬" ], col_gap:15 } },
			{ id:"sa",      cn:"南非盒子", origin:"br", rect:[65,45,395,195] },
			{ id:"eth",     cn:"埃塞俄比亚盒子", origin:"br", rect:[65,208,395,355] },
			{ id:"ind_sw",  cn:"印度洋SW盒子", origin:"br", rect:[65,375,395,525] },
			{ id:"ural",    cn:"乌拉尔盒子", origin:"tr", rect:[505,330,65,70] },
		],
	}

	/* 三张占位图：参数待定，cells 空 */
	w.data.maps.asia       = { name: "亚洲剧本", hex_w: 0, hex_h: 0, map_width: 0, map_height: 0, bg: "Map-Asia.webp",       cells: {} }
	w.data.maps.africa     = { name: "北非剧本", hex_w: 0, hex_h: 0, map_width: 0, map_height: 0, bg: "Map-Africa.webp",     cells: {} }
	w.data.maps.barbarossa = { name: "巴巴罗萨", hex_w: 0, hex_h: 0, map_width: 0, map_height: 0, bg: "Map-Barbarossa.webp", cells: {} }
})()
