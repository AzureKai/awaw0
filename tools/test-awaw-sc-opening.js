"use strict"

/* SC 卡开局（At start）验收：info/awaw-sc-opening-reference.md 的欧洲战役表
 * 逐项对应 awaw-opening.json v3 与默认剧本 AWAW Europe (Foundation) 的实际落位。
 *
 * 水面兵力只以 TF 算子出现在地图上：具名舰与 CA/DD 战力不入地图，只记在
 * opening_tf（视图 fleet_factors / tf_ships），即「国家兵力 → TF 构成」表。
 * 潜艇、反潜仍为独立算子。这里校验「数量、编成与入口」，不是规则完备性：
 * 海军建造限额、船坞下水时机（27.72）、YSS 仍未实现。 */

const assert = require("node:assert/strict")
const fs = require("node:fs"), path = require("node:path")
const R = require("../rules")
const D = require("../data")
const A = require("../awaw-foundation")
const opening = require("../awaw-opening.json")

const scenario = A.SCENARIOS[0]
const fresh = () => R.setup(1939, scenario, { solo: true })
const view = g => R.view(g, "Solo")
const act = (g, verb, arg) => R.action(g, "Solo", verb, arg)
const finished = g => {
  for (let step = 0; step < 4; step++) {
    assert.deepEqual(view(g).overflow, [], "初设超堆叠")
    g = act(g, "finish_setup")
  }
  return require("./mobilization-fixture")(g)
}
const hex = name => D.all_hexes.find(x => D.hex_port[x] && D.hex_city_name[x] === name)
const army = (g, nation) => {
  const out = []
  for (let u = 0; u < g.units.length; u++)
    if (D.unit_nation[u] === nation && g.gavail[u]) out.push(u)
  return out
}
const tally = units => {
  const out = {}
  for (const u of units) {
    if (D.unit_type[u] === "rep") continue
    const key = D.unit_type[u] + "-" + D.unit_attack[u]
    out[key] = (out[key] || 0) + 1
  }
  return out
}

/* ---------- 1. 数据文件本身 ---------- */
assert.equal(opening.version, 3)
const FACTORS = ["fastCapital", "slowCapital", "fastCarrier", "cruiser", "destroyer"]
for (const [nation, spec] of Object.entries(opening.nations)) {
  assert.equal(new Set(spec.ground).size, spec.ground.length, nation + " 地面算子重复")
  for (const id of spec.ground)
    assert.equal(D.unit_nation[D.unit_appearance.indexOf(id)], nation, nation + " 地面算子归属错误：" + id)
  for (const [box, ids] of Object.entries(spec.boxes || {}))
    for (const id of ids) assert.ok(spec.ground.includes(id), nation + " 盒驻留算子不在 At start：" + id + "@" + box)
  for (const y of spec.shipyards)
    if (y.file) assert.ok(D.naval_types.some(t => t.nation === nation && t.file === y.file), "未知在建舰：" + y.file)
  /* TF：舰名/舰种/因子类别，标称合计须等于实际编成合计 */
  const ids = new Set()
  const totals = {}
  for (const tf of spec.naval?.taskForces || []) {
    assert.ok(!ids.has(tf.id), "TF 编号重复：" + tf.id)
    ids.add(tf.id)
    const sums = {}
    for (const s of tf.ships || []) {
      const def = D.naval_types.find(t => t.nation === nation && t.file === s.file)
      assert.ok(def, "未知舰名：" + s.file)
      assert.ok(FACTORS.includes(s.factor), "TF 舰种分类无效：" + s.file)
      assert.equal(s.cf, def.cf, "TF 舰艇战力与数据表不一致：" + s.file)
      sums[s.factor] = (sums[s.factor] || 0) + def.cf
    }
    if (tf.cruiser) sums.cruiser = (sums.cruiser || 0) + tf.cruiser
    if (tf.destroyer) sums.destroyer = (sums.destroyer || 0) + tf.destroyer
    assert.deepEqual(tf.factors, sums, tf.id + " 标称构成与实际编成不符")
    assert.equal(tf.strength, Object.values(sums).reduce((a, b) => a + b, 0), tf.id + " 战力合计")
    for (const [k, v] of Object.entries(sums)) totals[k] = (totals[k] || 0) + v
    if (tf.port) assert.ok(hex(tf.port), tf.id + " 驻港不存在：" + tf.port)
    if (tf.box) assert.equal(tf.port, undefined, tf.id + " 不能同时在盒与港")
  }
  assert.deepEqual(totals, spec.naval_totals || {}, nation + " 舰队舰种合计与 SC 卡不符")
  for (const long of spec.builds.ground)
    assert.ok(!spec.ground.includes(long.id), "待建算子不得同时是 At start：" + long.id)
}

/* ---------- 2. 默认剧本 At start：地面与补充兵 ---------- */
let g = fresh()
const doc = {
  de: { "tank-4": 4, "inf-3": 14, "inf-1": 1 },
  it: { "tank-2": 1, "inf-3": 1, "inf-2": 2, "inf-1": 5 },
  fr: { "tank-3": 1, "inf-2": 14, "inf-1": 3 },
  uk: { "tank-2": 2, "mech-3": 2 },
  ru: { "tank-3": 4, "inf-3": 4, "inf-2": 5, "inf-1": 11 },
  pl: { "inf-1": 7, "inf-2": 3 },
  us: { "mech-3": 2 },
  ca: { "mech-3": 1 },
  za: { "mech-3": 1, "inf-1": 3 },
  at: { "inf-1": 1 },
  in: { "inf-2": 1, "inf-1": 1 },
}
for (const [nation, want] of Object.entries(doc))
  assert.deepEqual(tally(army(g, nation)), want, nation + " At start 地面编成")

const replacements = { de: 8, it: 6, fr: 4, uk: 6, ru: 0, pl: 0, us: 6 }
for (const [nation, want] of Object.entries(replacements)) {
  const count = army(g, nation).filter(u => D.unit_type[u] === "rep").length
  assert.equal(count, want, nation + " 补充兵")
}

/* 地图外国家全部走地图盒；地图上只有本国国土内的部队 */
const onMap = nation => army(g, nation).filter(u => !g.ground_boxes?.[u]).length
assert.deepEqual(
  { de: onMap("de"), it: onMap("it"), fr: onMap("fr"), uk: onMap("uk"), ru: onMap("ru"), pl: onMap("pl") },
  { de: 27, it: 12, fr: 22, uk: 10, ru: 21, pl: 10 },
  "地图上 At start 地面枚数（含补充兵，不含驻盒）")
assert.equal(onMap("us") + onMap("ca") + onMap("za") + onMap("at") + onMap("in"), 0, "地图外国家不落地图")

/* ---------- 3. 盒驻留（埃塞俄比亚 / 乌拉尔 / 南非 / 印度洋 / 大西洋美国盒） ---------- */
const boxes = {}
for (const [u, box] of Object.entries(g.ground_boxes || {})) (boxes[box] ||= []).push(D.unit_appearance[Number(u)])
assert.deepEqual(boxes.eth, ["it_1x3_1", "it_1x3_14", "it_1x3_15"], "意大利 3 枚 1-3 驻埃塞俄比亚")
assert.deepEqual(boxes.ural.sort(), ["ru_3o5_14Mech", "ru_3x3_13", "ru_3x3_18"], "苏联 1 装甲 + 2 步兵驻乌拉尔")
assert.deepEqual(boxes.sa.sort(), ["za_1x3_11EAf", "za_1x3_81WAf", "za_1x3_82WAf", "za_3x4_1SAf"], "南非部队驻南非盒")
assert.deepEqual(boxes.ind_sw.sort(), ["at_1x3_2NZ", "in_1x3_5Ind", "in_2x3_1Ind"], "澳/印部队驻印度洋 SW 盒")
assert.deepEqual(boxes.atl_sw, ["ca_3x4_1Can"], "加拿大部队驻大西洋 SW 盒")
assert.equal(boxes.us_atl.length, 8, "美国 2 枚 3-4 + 6 枚补充兵驻大西洋美国盒")

/* ---------- 4. 空军 ---------- */
const airCf = (nation, code, box) => g.air
  .filter(a => a.nation === nation && a.code === code && (box === undefined ? !a.box : a.box === box))
  .reduce((sum, a) => sum + a.cf, 0)
assert.deepEqual({
  de: [airCf("de", "aaf"), airCf("de", "atr")],
  it: [airCf("it", "aaf"), airCf("it", "nas")],
  uk: [airCf("uk", "aaf"), airCf("uk", "nas")],
  fr: [airCf("fr", "aaf")],
  pl: [airCf("pl", "aaf")],
}, { de: [20, 1], it: [5, 1], uk: [8, 11], fr: [5], pl: [2] }, "At start 空军战力")
assert.equal(airCf("uk", "strb", "atl_sw"), 1, "英国战略轰炸机在大西洋 SW 盒")
assert.equal(airCf("ru", "aaf"), 10, "苏联地图上 10 战力陆航")
assert.equal(airCf("ru", "aaf", "ural"), 1, "苏联 1 战力陆航在乌拉尔盒")
assert.equal(airCf("us", "strb", "us_atl") + airCf("us", "strb"), 0, "美国暂无战略轰炸机算子（数据缺口，见 gaps）")
assert.ok(opening.gaps.some(gap => /us strb/.test(gap)) && opening.gaps.some(gap => /us ASW/.test(gap)),
  "数据缺口在数据文件里明示")
/* 空军落位必须容量合法（否则初设无法完成） */
const airPts = {}
for (const a of g.air)
  if (!a.box) airPts[a.hex] = (airPts[a.hex] || 0) + a.cf * (D.air_types.find(t => t.code === a.code && t.nation === a.nation)?.points_per_cf || 3)
for (const [x, pts] of Object.entries(airPts)) {
  const cap = (D.hex_city[Number(x)] || 0) * 15 + (D.hex_port[Number(x)] === 1 ? 15 : 0) +
    g.airbases.filter(b => b.hex === Number(x)).length * 15
  assert.ok(pts <= cap, `空军超容量：${D.hex_name[Number(x)]} ${pts}/${cap}`)
}
assert.equal(g.airbases.length, 6, "空军基地表：de2 + it/uk/fr/ru 各 1")
const berlin = D.all_hexes.find(x => D.hex_city_name[x] === "Berlin")
assert.ok(g.airbases.filter(b => b.nation === "de").every(b => b.hex !== berlin), "德军基地不在柏林格")

/* ---------- 5. 起始舰队：只有 TF 算子 + 独立潜艇/反潜 ---------- */
let v = view(g)
const navies = {}
for (const n of g.naval) (navies[n.nation] ||= []).push(n)
const fleet = id => g.naval.find(n => n.opening_tf?.id === id)
const fleetsOf = nation => g.naval.filter(n => n.opening_tf && n.nation === nation)
const navalCf = nation => (navies[nation] || []).filter(n => !n.opening_transport).reduce((s, n) => s + n.cf, 0)

assert.equal(g.naval.filter(n => n.opening_tf).length, 14, "At start 14 支 TF（德1 意2 法2 英5 苏2 美2）")
assert.deepEqual([fleet("DE-HOME").id, fleet("GB-HOME").id, fleet("SU-BALTIC").id, fleet("US-1").id].length, 4)
assert.deepEqual({
  de: [navalCf("de"), fleetsOf("de").length],
  it: [navalCf("it"), fleetsOf("it").length],
  fr: [navalCf("fr"), fleetsOf("fr").length],
  uk: [navalCf("uk"), fleetsOf("uk").length],
  ru: [navalCf("ru"), fleetsOf("ru").length],
  us: [navalCf("us"), fleetsOf("us").length],
}, {
  de: [23, 1], it: [34, 2], fr: [34, 2], uk: [109, 5], ru: [18, 2], us: [38, 2],
}, "At start 海军战力合计（含潜艇/反潜，不含运输船）")

/* 地图上不再有具名舰 / CA / DD / 航母算子；只有 TF 与潜艇、反潜 */
const surfaceCodes = ["bb", "bc", "pb", "cv", "ca", "dd", "cve"]
for (const n of g.naval)
  assert.ok(!surfaceCodes.includes(n.code), "水面舰艇必须收进 TF：" + n.code + " " + n.nation)
assert.ok(!("file" in fleet("GB-HOME")), "TF 算子不绑单舰图面")
for (const n of g.naval.filter(n => n.code === "sub" || n.code === "asw"))
  assert.ok(!n.opening_tf, "潜艇/反潜不是 TF 编成")
assert.deepEqual({
  de: navies.de.filter(n => n.code === "sub").length,
  it: navies.it.filter(n => n.code === "sub").length,
  uk: navies.uk.filter(n => n.code === "sub").length,
  uk_asw: navies.uk.filter(n => n.code === "asw").length,
}, { de: 1, it: 1, uk: 1, uk_asw: 1 }, "潜艇/反潜为独立算子")
assert.equal(navies.uk.filter(n => n.code === "asw")[0].box, "atl_sw", "英国 ASW 在大西洋 SW 盒")

/* TF 构成（「国家兵力 → TF 构成」表的数据源） */
const composition = id => {
  const tf = fleet(id).opening_tf
  const ships = {}
  for (const s of tf.ships) ships[s.file] = s.cf
  return { factors: tf.factors, ships, cruiser: tf.cruiser, destroyer: tf.destroyer }
}
const german = composition("DE-HOME")
assert.deepEqual(german.factors, { fastCapital: 6, slowCapital: 6, cruiser: 4, destroyer: 6 }, "德国 TF 战力构成")
assert.equal(Object.keys(german.ships).length, 5, "德国 TF 具名舰 5 艘")
assert.equal(german.ships["de_bc3_Geneisenau.png"], 3)
assert.equal(german.cruiser, 4)
assert.equal(german.destroyer, 6)
assert.deepEqual(composition("GB-HOME").factors, { slowCapital: 8, fastCapital: 9, fastCarrier: 8 }, "英国本土舰队含 4 艘 CVL")
assert.equal(Object.keys(composition("GB-ROSYTH").ships).length, 5)
assert.equal(composition("GB-MED").cruiser, 8, "地中海舰队为纯巡洋舰/驱逐舰编组")
assert.deepEqual(composition("SU-BLACK").factors, { slowCapital: 2, cruiser: 3, destroyer: 3 })

/* 具名舰：doc 舰名 → 数据文件实际舰名，只出现在 TF 构成表 */
const namedShips = Object.values(opening.nations)
  .flatMap(spec => (spec.naval?.taskForces || []).flatMap(tf => tf.ships || []))
assert.equal(namedShips.length, 5 + 4 + 5 + 19 + 3 + 6, "SC 卡具名舰总数（de5 it4 fr5 uk19 ru3 us6）")
for (const nation of ["de", "it", "fr", "uk", "ru", "us"]) {
  const spec = opening.nations[nation]
  for (const tf of spec.naval.taskForces)
    for (const s of tf.ships)
      assert.ok(fs.existsSync(path.join(__dirname, "..", "images", "NAVAL", s.file)), "缺少舰船图面：" + s.file)
}

/* 视图：TF 算子的图面、战力、构成字段 */
const counters = v.units.filter(u => u.task_force)
assert.equal(counters.length, 14, "视图中 14 枚 TF 算子")
assert.equal(new Set(counters.map(u => u.id)).size, 14, "TF 算子编号唯一")
for (const u of counters) {
  assert.ok(/^(de|it|fr|uk|ru|us)_tf[1-9]\.png$/.test(u.fixed_face), u.nation + " TF 图面：" + u.fixed_face)
  assert.ok(fs.existsSync(path.join(__dirname, "..", "images", "NAVAL", u.fixed_face)), "缺少 TF 图面：" + u.fixed_face)
  assert.equal(u.level, Object.values(u.fleet_factors).reduce((a, b) => a + b, 0), u.label + " 战力=构成合计")
  assert.ok(Array.isArray(u.tf_ships) && u.fleet_factors, u.label + " 携带构成明细")
}
const hood = counters.find(u => (u.tf_ships || []).some(s => /Hood/.test(s.name)))
assert.match(hood.label, /本土舰队/, "Hood 编入本土舰队 TF，而不是单独算子")
assert.ok(!v.units.some(u => u.label === "Hood 3"), "地图上不出现单舰算子")

/* 港口容量（NAVAL_PORT_CAP=50）；US 舰队在盒内不计港口 */
const portLoad = {}
for (const n of g.naval) if (!n.box) portLoad[n.hex] = (portLoad[n.hex] || 0) + n.cf
for (const [x, cf] of Object.entries(portLoad))
  assert.ok(cf <= 50, `起始舰队超过港口容量：${D.hex_name[Number(x)]} ${cf}`)
assert.equal(portLoad[hex("Scapa Flow")], 25, "本土舰队 25 战力驻 Scapa Flow")
assert.ok((portLoad[hex("Leningrad")] || 0) >= 6 && (portLoad[hex("Sevastopol")] || 0) >= 6, "列宁格勒/塞瓦斯托波尔各 ≥6")
assert.equal(navies.us.filter(n => n.opening_tf).every(n => n.box === "us_atl" && n.hex === 0), true, "美国 TF 在大西洋美国盒")
/* 运输船池保持独立（awaw-transports 已建 25），不重复计入 SC 舰队 */
assert.equal(g.naval.filter(n => n.opening_transport).reduce((s, n) => s + n.cf, 0), 25, "西盟运输船 25 不并入 SC 舰队")
assert.equal(new Set(g.naval.map(n => n.id)).size, g.naval.length, "海军算子编号唯一")

/* TF 可在初设中改驻港（沿用既有 setup_select/deploy 路径） */
const germanId = fleet("DE-HOME").id
assert.ok(!(view(g).actions.setup_select || []).includes(germanId), "波兰环节不提供德国 TF 转位")
const deStage = act(g, "finish_setup")
assert.ok((view(deStage).actions.setup_select || []).includes(germanId), "轴心环节可选中 SC 卡 TF 调整驻港")
const selected = act(deStage, "setup_select", germanId)
const targets = (view(selected).actions.deploy || []).map(Number)
assert.ok(targets.includes(hex("Kiel")), "德国 TF 可改驻 Kiel")
assert.ok(targets.every(x => D.hex_port[x] && g.control[x] === undefined), "改驻目标只含本国港口格")
assert.ok(!targets.includes(hex("Brest")), "不能改驻他国港口")

/* ---------- 6. 船坞表 ---------- */
v = view(g)
assert.equal(v.shipyards.length, 19, "船坞表 19 艘在建（de4 it4 fr4 uk7）")
assert.ok(v.shipyards.every(s => s.opening && !s.ready), "开局在建舰不进入下水门控")
const yard = (nation, port, season, level) =>
  v.shipyards.find(s => s.nation === nation && s.yard_port === port && s.launch_season === season && s.yard_level === level)
assert.equal(yard("de", "Kiel", "Winter", 3).name, "Bismarck", "Kiel 冬 3 = Bismarck")
assert.equal(yard("de", "Kiel", "Winter", 4).name, "Tirpitz", "Kiel 冬 4 = Tirpitz")
assert.equal(yard("de", "Kiel", "Summer", 2).name, "Graf Zeppelin", "Kiel 夏 2 = Graf Zeppelin（CVL）")
assert.equal(yard("de", "Kiel", "Fall", 2).code, "ca", "Kiel 秋 2 = CA（船坞内按 2 战力计）")
assert.equal(yard("it", "Genoa", "Spring", 2).name, "Littorio")
assert.equal(yard("it", "Trieste", "Summer", 4).name, "Roma")
assert.equal(yard("fr", "Lorient", "Fall", 3).name, "Jean Bart")
assert.equal(yard("fr", "Marseille", "Summer", 2).name, "Richelieu")
assert.equal(yard("uk", "Glasgow", "Spring", 3).name, "Prince of Wales")
assert.equal(yard("uk", "Glasgow", "Winter", 3).name, "King George V")
assert.equal(yard("uk", "Glasgow", "Fall", 4).name, "Duke of York")
assert.equal(v.shipyards.filter(s => s.nation === "ru" || s.nation === "us").length, 0, "苏/美开局船坞为空")

/* ---------- 7. 1939 秋建造池与回合轨 ---------- */
const schedule = v.pool_schedule || []
const groundPool = schedule.filter(unit => unit.unit_class === "ground")
const perNation = (list, nation) => list.filter(unit => unit.nation === nation).length
assert.deepEqual({
  de: [perNation(groundPool.filter(u => u.release_turn === 0), "de"), perNation(groundPool, "de")],
  it: [perNation(groundPool.filter(u => u.release_turn === 0), "it"), perNation(groundPool, "it")],
  fr: [perNation(groundPool.filter(u => u.release_turn === 0), "fr"), perNation(groundPool, "fr")],
  ru: [perNation(groundPool.filter(u => u.release_turn === 0), "ru"), perNation(groundPool, "ru")],
  uk: [perNation(groundPool.filter(u => u.release_turn === 0), "uk"), perNation(groundPool, "uk")],
  ca: [perNation(groundPool.filter(u => u.release_turn === 0), "ca"), perNation(groundPool, "ca")],
}, { de: [20, 29], it: [5, 5], fr: [6, 6], ru: [17, 17], uk: [0, 0], ca: [0, 2] },
  "1939 秋建造池 / 回合轨地面枚数（英联邦 1940 秋、1941 春各 1）")
assert.deepEqual(
  schedule.filter(u => u.unit_class === "ground" && u.release_turn > 0).map(u => u.release_turn).sort((a, b) => a - b),
  [...Array(9).fill(1), 4, 6].sort((a, b) => a - b),
  "后续地面：德 1939 冬 9 枚；加/澳 1940 秋与 1941 春")
const airCap = (nation, code, game = g) => view(game).build.find(item => item.nation === nation && item.code === code)?.cap
assert.deepEqual({
  de_aaf: airCap("de", "aaf"), uk_aaf: airCap("uk", "aaf"), uk_nas: airCap("uk", "nas"),
  ru_aaf: airCap("ru", "aaf"), fr_aaf: airCap("fr", "aaf"), us_aaf: airCap("us", "aaf"), us_nas: airCap("us", "nas"),
}, { de_aaf: 10, uk_aaf: 5, uk_nas: 1, ru_aaf: 5, fr_aaf: 0, us_aaf: 0, us_nas: 0 },
  "1939 秋空军增建上限（德陆航 10、英陆航 5 海航 1、苏陆航 5）")
const spring = structuredClone(g)
spring.turn = 2
assert.equal(airCap("uk", "aaf", spring), 10, "1940 春英国再 +5 陆航")
assert.equal(airCap("uk", "nas", spring), 2, "1940 春英国再 +1 海航")
assert.equal(airCap("us", "aaf", spring), 2, "1940 春美国 +2 陆航")
assert.equal(airCap("us", "nas", spring), 8, "1940 春美国 +8 海航")
assert.equal(airCap("de", "aaf", spring), 10, "德国后续无陆航增额")

/* 建造入口：秋季地面可在建造阶段买，后续条目锁定 */
let play = finished(fresh())
for (const verb of ["finish_air", "finish_naval", "end_movement", "end_combat"]) play = act(play, verb)
assert.equal(play.segment, "construction")
const offers = view(play).actions.build_opening_ground || []
const fallDe = groundPool.filter(u => u.nation === "de" && u.release_turn === 0)
assert.equal(fallDe.length, 20)
for (const unit of fallDe) assert.ok(offers.includes(unit.id), "秋季德国待建地面应可买：" + unit.label)
for (const unit of groundPool.filter(u => u.release_turn > 0 && u.nation === "de"))
  assert.ok(!offers.includes(unit.id), "后续回合条目不应现在可买：" + unit.label)
const funds = play.national_brp.de
const buy = fallDe[0]
play = act(play, "build_opening_ground", buy.id)
assert.equal(play.national_brp.de, funds - buy.build_cost, "建造成本从本国 BRP 扣除")
assert.ok(!view(play).pool_schedule.some(unit => unit.id === buy.id), "买入后离开待建清单")
assert.ok(view(play).actions.select_pool_unit.includes(buy.id), "买入后可在移动阶段部署")

/* ---------- 8. 旧剧本不受影响 ---------- */
for (const legacy of ["Europe", "A3R Europe (Prototype)", "A3R SR Test"]) {
  const old = R.setup(1939, legacy, { solo: true })
  assert.equal(view(old).shipyards.length, 0, legacy + " 不加载 SC 船坞表")
  assert.ok(!(old.naval || []).some(n => n.opening_tf), legacy + " 不加载 SC 舰队")
  assert.equal(view(old).pool_schedule, undefined, legacy + " 不加载 SC 建造池")
}

console.log("AWAW SC opening: At-start ground/replacements/air/boxes, TF-only fleets with composition, shipyard table, Fall-1939 build pool, turn track and legacy isolation")
