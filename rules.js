"use strict"

const profiles = require("./rulesets")
const srLedger = require("./sr-ledger")
const awaw = require("./awaw-foundation")
const awawOpening = require("./awaw-opening.json")
const awawDeployment = require("./awaw-deployment")
const awawTransports = require("./awaw-transports")
const { prepareOpening } = require("./tools/prepare-naval-opening")
const navalOpeningDraft = require("./naval-opening-draft.json")
// Printed counter numbers are display labels, independent of fleet IDs and strength.
const OPENING_TF_FACE_NUMBER = {
  "GB-WEST": 2, "GB-MED": 3, "FR-MED": 2, "SU-BLACK": 2,
}
/* 地图盒显示名（客户端 grid 为 "BOX:<id>"） */
const BOX_CN = {
  eth: "埃塞俄比亚盒", ural: "乌拉尔盒", sa: "南非盒", ind_sw: "印度洋 SW 盒",
  atl_sw: "大西洋 SW 盒", us_atl: "大西洋美国盒",
}
const awawMobilization = require("./awaw-mobilization")
const declarations = require("./awaw-declarations")
const annual = require("./awaw-year-start")
const annualEvents = require("./awaw-year-events")
const annualRegions = require("./awaw-regions")
function deployment_rules() { return foundation() && game.awaw_deployment === 1 }
function construction_rules() { return foundation() && game.awaw_construction === 1 }
function political_nation(n) {
  return game?.foreign ? declarations.country(national_payer(n)) : national_payer(n)
}
function national_payer(n) {
  if (deployment_rules() && ["sy", "lb", "ls"].includes(n)) return n === "ls" ? "fr" : n
  return awaw.payer(n)
}
function foundation() { return game?.awaw_version === awaw.VERSION }
function is_a3r() { return game.ruleset === "a3r" }
function build_cost(t, cf) {
  if (foundation()) return awaw.cost(t.code || t.type, cf)
  return is_a3r() ? profiles.a3rCost(t.code || t.type, cf, t.cost_per_cf) : cf * t.cost_per_cf
}
function brp_balance(nation) {
  if (foundation()) nation = national_payer(nation)
  return game.national_brp ? (game.national_brp[nation] || 0) : (game.brp[acting_side()] || 0)
}
function change_brp(nation, delta, reason = "construction") {
  if (foundation()) {
    nation = national_payer(nation)
    if (!(nation in game.national_brp)) throw new Error("No national payer: " + nation)
    if (reason === "construction") game.construction_spent[nation] = (game.construction_spent[nation] || 0) - delta
    game.transactions.push({ id: ++game.transaction_seq, turn: game.turn, nation, delta, reason })
  }
  if (game.national_brp) game.national_brp[nation] = (game.national_brp[nation] || 0) + delta
  else game.brp[acting_side()] += delta
}
function can_pay(nation, amount) {
  if (brp_balance(nation) < amount) return false
  return !foundation() || amount <= construction_remaining(nation)
}
function construction_remaining(nation) {
  nation = national_payer(nation)
  return Math.max(0, awaw.limit(game, nation) - (game.construction_spent[nation] || 0))
}
function sr_remaining(nation) {
  return Math.max(0, profiles.a3rSrCapacity(nation, game.national_brp_base) - (game.sr_used?.[nation] || 0))
}

const AX = 'AX'
const AW = 'AW'
const AS = 'AS'
const NEUTRAL = 'NEUTRAL'   // ★ 新增

const AX_NATIONS = ['de', 'it', 'li', 'jp']
const AS_NATIONS = ['ru']
const AW_NATIONS = [
	// 主国
	'us', 'uk', 'fr', 'pl',
	// 英联邦
	'za', 'ca', 'at', 'in',
	// 英国殖民地（开局）
	'ps', 'tj', 'ab', 'kw', 'ir', 'eg',
	// 法国殖民地（开局）
	'ag', 'tn', 'mo', 'ls',
]
const NEUTRAL_NATIONS = [
	'hu', 'ro', 'bg', 'fi', 'es', 'tr', 'ua', 'sy',
	'be', 'nl', 'no', 'gr', 'yu',
	'ie', 'pt', 'dm', 'bs', 'lb', 'pe',
]
/* 玩家回合阶段规划（对齐官方玩家回合 SOP；M0 仅启用 deploy/movement/combat，
 * 其余为后续里程碑占位） */
const PHASES = {
	DEPLOY:       'deploy',
	DIPLOMATIC:   'diplomatic',
	OIL_BRP:      'oil_brp',
	DECLARATION:  'declaration',
	VOLUNTARY:    'voluntary_elimination',
	MOVEMENT:     'movement',
	COMBAT:       'combat',
	POST_COMBAT:  'post_combat',
	CONSTRUCTION: 'construction',
	REDEPLOYMENT: 'redeployment',
	CLEANUP:      'cleanup',
}

/* ---------- 阵营模型（两大阵营 vs 三个玩家侧） ----------
 * 玩家侧（roles / game.active）：AX / AW / AS，每游戏回合三个玩家回合依次行动。
 * 战斗阵营（敌我判定）：AX vs AL（AW 与 AS 同属同盟阵营 AL，互为友军）。 */
const FACTION_AX = 'AX'
const FACTION_AL = 'AL'
const SIDE_TO_FACTION = { AX: 'AX', AW: 'AL', AS: 'AL', NEUTRAL: 'NEUTRAL' }

function faction_of_side(side) {
	return SIDE_TO_FACTION[side] || 'NEUTRAL'
}
function unit_faction(u) {
  if (foundation() && !game.diplomacy.belligerents.includes(political_nation(unit_nation[u]))) return NEUTRAL
	return faction_of_side(unit_side(u))
}
function active_faction() {
	return faction_of_side(acting_side())
}
function enemy_faction(faction) {
	if (faction === FACTION_AX) return FACTION_AL
	if (faction === FACTION_AL) return FACTION_AX
	return FACTION_AX
}

/* 单位所属阵营侧码。开局由国籍决定；战时可通过政治规则改变。
 * 简化：当前恒按 NATIONS 表判定，未来可改为读 game.politics 动态值。 */
function side_of_nation(n) {
  const minor = game?.foreign?.minors[declarations.country(n)]
  if (minor) return minor.seat
  if (AX_NATIONS.includes(n)) return AX
  if (AS_NATIONS.includes(n)) return AS
  if (AW_NATIONS.includes(n)) return AW
  return "NEUTRAL"
}

function unit_side(u) {
  return side_of_nation(unit_nation[u])
}

// 回合体系
const SEASONS = ['Spring', 'Summer', 'Fall', 'Winter']
const TURNS = []
for (let year = 1939; year <= 1946; year++) {
  for (const season of SEASONS) {
    if (year === 1939 && (season === 'Spring' || season === 'Summer')) continue
    TURNS.push({ year, season })
  }
}
const TURN_COUNT = TURNS.length

function turnName(index) {
  const t = TURNS[index]
  return t.season + " " + t.year
}

// 地图参数
const MAP_H = 40
const TOTAL_HEXES = 2020

/* 偶数行 51 格、奇数行 50 格（奇数行右移半格）。
 * 2026-10-14 依据 hex.csv 行名（A 行 = id 0..50 共 51 格）与 hexside.js
 * 全部 585 条格边邻接校验修正奇偶——此前与 map.js 一同写反。 */
function rowWidth(rowIdx) {
  return rowIdx % 2 === 0 ? 51 : 50
}

function rowStartCol(rowIdx) {
  return 16 - Math.floor(rowIdx / 2)
}

const rowStartHex = []
let acc = 0
for (let r = 0; r < MAP_H; r++) {
  rowStartHex.push(acc)
  acc += rowWidth(r)
}

/* hex_id → { row, col }（hex_id 为线性行号，行首偏移查 rowStartHex） */
function fromHexId(hex_id) {
  let lo = 0, hi = MAP_H - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (rowStartHex[mid] <= hex_id) lo = mid
    else hi = mid - 1
  }
  return { row: lo, col: hex_id - rowStartHex[lo] }
}

function getNeighbor(hex_id, dir) {
  const { row, col } = fromHexId(hex_id)
  let nr = row, nc = col

  /* odd-r offset：奇数行右移半格。
   * 方向：0=东 1=西 2=东南 3=西南 4=东北 5=西北 */
  const odd = row & 1
  switch (dir) {
    case 0: nc = col + 1; break
    case 1: nc = col - 1; break
    case 2: nr = row + 1; nc = col + (odd ? 1 : 0); break
    case 3: nr = row + 1; nc = col + (odd ? 0 : -1); break
    case 4: nr = row - 1; nc = col + (odd ? 1 : 0); break
    case 5: nr = row - 1; nc = col + (odd ? 0 : -1); break
  }

  if (nr < 0 || nr >= MAP_H) return -1
  if (nc < 0 || nc >= rowWidth(nr)) return -1
  return rowStartHex[nr] + nc
}

function is_map_hex(x) {
  return x >= 0 && x < TOTAL_HEXES && hex_exists[x] === 1
}

// ============================================================
// 状态
// ============================================================

var states = {}
var game = null
var view = null

const {
  all_hexes, hex_exists, hex_name, hex_landform, hex_fort,
  hex_terrain, hex_city_name, hex_nation, hex_port, hex_city, hex_capital, hex_sea_front,
  hex_anchorage, hex_red_city, hex_factory, hex_brp, hex_supply_inf, hex_supply_part, hex_supply_minor,
  unit_name, unit_nation, unit_type, unit_class, unit_attack,
  unit_speed, unit_max_steps, unit_elite, unit_appearance, unit_partisan,
  unit_vlasov,
  air_types, naval_types, rs08_setup,
} = require("./data.js")

/* 官方规则表（15.6 CRT / 15.32–15.35 DM / 15.4 攻击机制 / 13.4 移动）。
 * 数值全部逐条对照本地官方规则，出处见 tables.js 顶部注释。 */
const T = require("./tables.js")

/* 格边数据（hexside.js，标注工具导出）：key = (小 hex << 12) | 大 hex
 * 字段：pass = impassable_land / impassable_sea / impassable_sea_land；
 *       terrain = river / strait */
const hexside_data = require("./hexside.js")

/* air_types 由 tools/gen-data.js 解析 unit.csv 的 a 系列行生成；
 * 数据文件重新生成之前容忍为空（可生产池显示为空）。 */
const AIR_TYPES = air_types || []

/* ---------- 格边查询 ---------- */
function hexside_key(a, b) {
  return a < b ? ((a << 12) | b) : ((b << 12) | a)
}

function hexside_of(a, b) {
  return hexside_data[hexside_key(a, b)] || null
}

/* 陆格：hex_terrain 3=陆地（1=海洋 2=海岸）。
 * 海岸格特殊：既视为陆地格也视为海洋格（AWAW TEC）——
 * 地面与空军都可进入/部署于海岸格（纯海洋不可）；
 * 海军（未来）认海岸+海洋。is_ground_hex = 地面可站（2 或 3）。 */
function is_land_hex(x) {
  return hex_terrain[x] === 3
}
function is_ground_hex(x) {
  const t = hex_terrain[x]
  return t === 2 || t === 3
}
/* 机场依托判定已并入 hex_air_capacity（见空军算子辅助区）：
 * 每个城市/港口格提供 15 点驻留容量，其余格与纯海洋格容量 0。 */

/* 地面通行：格边被标注任何 impassable 即阻挡（陆格间实际只会出现
 * impassable_land / impassable_sea_land；数据若混标则一律阻挡，保守处理）。
 * river / strait 暂不阻挡：河流参战 DM 修正与海峡通洋归 M1 后续。 */
function land_edge_blocked(a, b) {
  const h = hexside_of(a, b)
  return !!(h && h.pass && h.pass.indexOf("impassable") === 0)
}

const unit_count = unit_name.length

// 单位状态位
// 布局：bit0  disrupted | bit1-3 损失步数(0-7) | bit4 阵亡 | bit8+ 格号(0=池中)
const UNIT_HEX_SHIFT = 8
const UNIT_HEX_MASK = 2047 << UNIT_HEX_SHIFT
const UNIT_DISRUPTED_MASK = 1
const UNIT_STEPS_SHIFT = 1
const UNIT_STEPS_MASK = 7 << UNIT_STEPS_SHIFT
const UNIT_DEAD_MASK = 16
const UNIT_STARVED_MASK = 32   /* bit5：因无补给而被消灭（同回合重建双倍费用，
                                * 过了该侧下一玩家回合自动转回普通兵力池） */

function unit_hex(u) {
  return (game.units[u] & UNIT_HEX_MASK) >> UNIT_HEX_SHIFT
}

function set_unit_hex(u, x) {
  if (game.foreign?.before && unit_hex(u) && x > 0 && !unit_partisan[u] &&
      ["ground","combat"].includes(game.segment))
    declarations.note(game,political_nation(unit_nation[u]),controller_of(x),setup_nation_of(x),"入境")
  if (x > 0 && game.ground_boxes) delete game.ground_boxes[u]
  game.units[u] = (game.units[u] & ~UNIT_HEX_MASK) | (x << UNIT_HEX_SHIFT)
  if (foundation() && game.setup_step >= RS08_STAGES.length && x > 0 && !unit_partisan[u]) occupy_hex(x, national_payer(unit_nation[u]))
  invalidate_unit_index()
}

function is_unit_disrupted(u) {
  return (game.units[u] & UNIT_DISRUPTED_MASK) === UNIT_DISRUPTED_MASK
}

function set_unit_disrupted(u) {
  game.units[u] |= UNIT_DISRUPTED_MASK
}

function clear_unit_disrupted(u) {
  game.units[u] &= ~UNIT_DISRUPTED_MASK
}

function is_unit_dead(u) {
  return (game.units[u] & UNIT_DEAD_MASK) === UNIT_DEAD_MASK
}

function unit_lost_steps(u) {
  return (game.units[u] & UNIT_STEPS_MASK) >> UNIT_STEPS_SHIFT
}

function set_unit_lost_steps(u, n) {
  game.units[u] = (game.units[u] & ~UNIT_STEPS_MASK) | (n << UNIT_STEPS_SHIFT)
}

function unit_steps(u) {
  return unit_max_steps[u] - unit_lost_steps(u)
}

function is_unit_moved(u) {
  return set_has(game.moved, u)
}

function set_unit_moved(u) {
  set_add(game.moved, u)
}

function is_unit_starved(u) {
  return (game.units[u] & UNIT_STARVED_MASK) === UNIT_STARVED_MASK
}

/* starved=true：无补给消灭 → 兵力池小区域（本回合重建双倍费用，
 * 该侧下一玩家回合开始自动转回普通池）。当前无补给系统，
 * 战斗消灭一律正常入池；supply 接入后由消灭处传入。 */
function eliminate_unit(u, starved) {
  game.units[u] = 0
  game.units[u] |= UNIT_DEAD_MASK   // 阵亡：留在兵力池等待重建，不进场
  if (starved)
    game.units[u] |= UNIT_STARVED_MASK
  invalidate_unit_index()
}

function rebuild_cost(u) {
  if (construction_rules() && unit_nation[u] === "pl") return 0
  /* TODO M2：按官方 24 章生产/重建费用表。
   * 占位：战力 × 满编步数 ÷ 2，最低 1 BRP；断供双倍。 */
  let c = is_a3r() ? profiles.a3rCost(unit_partisan[u] ? "partisan" : unit_type[u], unit_attack[u], 3) : Math.max(1, Math.round(unit_attack[u] * unit_max_steps[u] / 2))
  if (foundation()) c = awaw.cost(unit_partisan[u] ? "partisan" : unit_type[u], unit_attack[u])
  if (is_unit_starved(u))
    c *= 2
  return c
}

function reduce_unit(u) {
  let s = unit_steps(u)
  if (s <= 1) {
    eliminate_unit(u)
    return true
  }
  set_unit_lost_steps(u, unit_lost_steps(u) + 1)
  return false
}

/* ---------- 格→单位索引（性能） ----------
 * 每次状态变更（set_unit_hex / eliminate_unit / 存档恢复）都会作废旧索引。 */
let _unit_index = null
function unit_index() {
  if (_unit_index)
    return _unit_index
  const idx = new Map()
  for (let u = 0; u < unit_count; u++) {
    if (is_unit_dead(u))
      continue
    const h = unit_hex(u)
    if (h < 1 || !is_map_hex(h))
      continue
    let a = idx.get(h)
    if (!a)
      idx.set(h, a = [])
    a.push(u)
  }
  _unit_index = idx
  return idx
}
function invalidate_unit_index() {
  _unit_index = null
}
function units_in_hex(x) {
  const a = unit_index().get(x)
  return a ? a : []
}

// ============================================================
// 单位 / 格 id 转换
// ============================================================

function unit_id(u) {
  return "U" + String(u + 1).padStart(4, "0")
}

function parse_unit_id(id) {
  const m = String(id).match(/^U(\d+)$/)
  if (!m) return -1
  const u = parseInt(m[1], 10) - 1
  if (u < 0 || u >= unit_count) return -1
  return u
}

function hex_to_id(h) {
  if (h < 0 || h >= TOTAL_HEXES) return null
  return String(h)
}

function parse_hex_id(id) {
  const h = parseInt(id, 10)
  if (h < 0 || h >= TOTAL_HEXES) return -1
  return h
}

// ============================================================
// 可变战力算子（A 类：空军，未来海军复用同一套拆分/合并机制）
// ============================================================
/* game.air 实例：{ id, code, nation, cf, hex, moved, dead, starved }
 *   hex=0 → 兵力池；dead=1 → 等待重建；starved=1 → 无补给消灭（双倍费用区）。
 * 拆分/合并保持总战力守恒；单算子上限默认 AIR_CF_CAP，按人型可覆盖
 *   （air_cf_cap()：运输机 cf_max=1 → 每枚 1 战力、不可合并，建造 N 战力=N 枚）。 */
const AIR_CF_CAP = 5
const AIR_PRODUCE_MAX = 20       /* 单次制造输入上限 */

/* 国籍感知：多国有同人型（uk_nas / de_nas…），优先精确 (code,nation)，
 * 回退首同码（日志/点数回退用）。build_air 不走回退（严格匹配）。 */
function air_def(code, nation) {
  let fb = null
  for (const t of AIR_TYPES)
    if (t.code === code) {
      if (!nation || t.nation === nation)
        return t
      if (!fb) fb = t
    }
  return fb
}

function find_air(id) {
  for (let i = 0; i < game.air.length; i++)
    if (game.air[i].id === id)
      return i
  return -1
}

/* 单枚上限按人型：运输机 cf_max=1（每枚 1 战力、不可合并，建造 N 战力=N 枚）；
 * 其余 = AIR_CF_CAP。数据缺字段时回退全局值。 */
function air_cf_cap(code, nation) {
  const d = air_def(code, nation)
  return (d && d.cf_max) || AIR_CF_CAP
}

function air_faction(a) {
  return faction_of_side(side_of_nation(a.nation))
}

/* 新建算子：cf_total 自动拆成不超过上限的一枚枚算子，返回实例数组。
 * id 用 game.air_seq 永久递增（合并会 splice 数组，长度法会撞号）。 */
function make_air_counters(code, nation, cf_total, hex) {
  const out = []
  const cap = air_cf_cap(code, nation)
  let remaining = cf_total
  while (remaining > 0) {
    const cf = Math.min(cap, remaining)
    remaining -= cf
    out.push({
      id:      "A" + (++game.air_seq),
      code:    code,
      nation:  nation,
      cf:      cf,
      hex:     hex,
      moved:   0,
      dead:    0,
      starved: 0,
    })
  }
  return out
}

function air_on_map(a) {
  return !a.dead && a.hex >= 1 && is_map_hex(a.hex)
}

/* 可入池重建的费用：战力 × 单价（断供双倍） */
function air_rebuild_cost(a) {
  let c = build_cost(air_def(a.code, a.nation) || { code: a.code, cost_per_cf: 3 }, a.cf)
  if (a.starved)
    c *= 2
  return c
}

// ------------------------------------------------------------
// 国土可用地格（静态数据预计算）
//   NATION_GROUND_HEXES：该方可站格 = 国土 + 所属殖民地（陆地 + 海岸）。
//   NATION_AIR_HEXES：   上述格中空军设施格（驻留容量 > 0）。
//   TODO M2：控制权重接入后细化。
// ------------------------------------------------------------
/* 空军堆叠点与驻留容量（官方 18.11/18.12）：
 *   每战力点数按人型：AAF/AAS 类 3 点/战力；NAS 按 3 单位=1 战力容量折算
 *   1 点/战力（data.js air_types.points_per_cf）。
 *   每个城市/港口（含空军基地/人工港，M2 接入）提供 5 战力容量 = 15 点；
 *   同格多设施叠加（突尼斯城+港 = 30 点）。首都本身不是设施——现行数据
 *   中每个首都都带城或港标记，故无需额外加量。
 * 空军基地库存放置已接入；太平洋丛林/单格岛容量例外仍待实现。 */
const AIR_POINT_PER_CF = 3       /* 缺省每战力点数（数据未提供时） */
const AIR_BASE_POINTS = 15       /* 每个城市/港口/机场提供的驻留点 */

function air_ppcf(code, nation) {
  const d = air_def(code, nation)
  return (d && d.points_per_cf) || AIR_POINT_PER_CF
}

/* 格驻留容量（0 = 空军不可在此驻留）；仅陆/海岸格可驻空军。
 * 空军基地算子（18.14）每座再提供 15 点。 */
function airbases_in_hex(x) {
  if (!game || !game.airbases)
    return 0
  let n = 0
  for (const b of game.airbases)
    if (b.hex === x)
      n++
  return n
}

function hex_air_capacity(x, nation) {
  if (!is_ground_hex(x))
    return 0
  let c = 0
  c += (hex_city[x] || 0) * AIR_BASE_POINTS
  if (hex_port[x] === 1)
    c += AIR_BASE_POINTS
  for (const b of game?.airbases || [])
    if (b.hex === x && (!nation || b.placement_phase !== airbase_phase_key() ||
        b.nation === nation || (b.nation === "uk" && ["at", "in", "ff"].includes(nation)))) c += AIR_BASE_POINTS
  return c
}

const AIRBASE_STOCK = { de: 4, it: 2, uk: 3, fr: 2, ru: 3, us: 3 }
function airbase_phase_key() {
  const state = game.airbase_pending?.state || game.state
  const phase = game.segment === "construction" ? "construction" :
    (PHASE_OF_STATE[state] === "movement" ? "movement" : "redeployment")
  return `${game.turn}:${faction_of_side(acting_side())}:${phase}`
}
function airbase_remaining(nation) {
  const used = game.airbase_placements?.[nation]
  const quota = ["de", "us"].includes(nation) || (nation === "ru" && TURNS[game.turn].year >= 1943) ? 2 : 1
  return Math.max(0, Math.min((AIRBASE_STOCK[nation] || 0) - game.airbases.filter(b => b.nation === nation).length,
    quota - (used?.turn === game.turn ? used.count : 0)))
}
function airbase_placement_open() {
  return foundation() && ((game.state === "move" && ["air", "naval", "ground", "construction"].includes(game.segment)) ||
    ["redeployment", "naval_redeployment", "strategic_redeployment", "final_tr"].includes(game.state)) &&
    !game.naval_sel && !(game.air_sel >= 0) && !(game.selected >= 0)
}
function airbase_targets(nation) {
  if (side_of_nation(nation) !== acting_side() || airbase_remaining(nation) <= 0 ||
      (nation === "us" && !awaw.atWar(game.diplomacy, "us", "de"))) return []
  const supply = trace_land_supply(acting_side(), nation)
  return all_hexes.filter(x => is_ground_hex(x) && supply[x] === 2 && friendly_control(nation, x) &&
    (side_of_nation(controller_of(x)) === AS) === (side_of_nation(nation) === AS) &&
    !has_enemy_unit(x, faction_of_side(acting_side())) && !airbases_in_hex(x) &&
    // Movement in a newly controlled minor hex cannot use a fresh supply trace.
    !(game.segment !== "construction" && (game.airbase_pending?.state || game.state) === "move" &&
      !AIRBASE_STOCK[setup_nation_of(x)] && game.construction_control?.[x] !== controller_of(x)))
    .map(hex_to_id)
}

states.airbase_destination = {
  inactive: "airbase placement",
  prompt() {
    const n = game.airbase_pending.nation
    view.prompt = `${n} 放置空军基地：本回合可放 ${airbase_remaining(n)} 座；选择完整补给的友方格，每格最多一座。`
    view.sel = "new-airbase"
    for (const x of airbase_targets(n)) gen_action("deploy", x)
    gen_action("cancel_airbase")
  },
  deploy(id) {
    const p = game.airbase_pending
    if (!airbase_targets(p.nation).includes(id)) return
    push_undo()
    game.airbases.push({ id: "B" + (++game.airbase_seq), nation: p.nation, hex: Number(id), placement_phase: airbase_phase_key() })
    const previous = game.airbase_placements?.[p.nation]
    game.airbase_placements ||= {}
    game.airbase_placements[p.nation] = { turn: game.turn, count: (previous?.turn === game.turn ? previous.count : 0) + 1 }
    log(`${p.nation} 在 ${hex_name[Number(id)]} 放置空军基地。`)
    this.cancel_airbase()
  },
  cancel_airbase() { game.state = game.airbase_pending.state; game.airbase_pending = null },
}

/* 殖民地 → 宗主国归属（仅用于初设部署目标：所属殖民地亦可放置）。
 * 依 hex.csv 国籍列：li=利比亚（意）；ag/tn/mo/sy/lb=法属北非与黎凡特；
 * eg/ps=英属埃及与巴勒斯坦。TODO M2：按官方剧本部署表精调（如托管地
 * 归属、维希法国设定），并接入「控制权重」后用于增援/补给判定。 */
const COLONY_OWNER = {
  li: "it",
  ag: "fr", tn: "fr", mo: "fr", sy: "fr", lb: "fr",
  eg: "uk", ps: "uk",
}

/* 国籍别名：hex.csv 波兰用 po，算子/空军图用 pl（RS08 表 alias 字段） */
const NATION_ALIAS = (rs08_setup && rs08_setup.alias) || {}

function setup_nation_of(x) {
  if (deployment_rules()) return awawDeployment.owner(hex_nation[x])
  const n = hex_nation[x]
  if (!n)
    return n
  const a = NATION_ALIAS[n] || n
  return COLONY_OWNER[a] || a
}

// Static geography is never overwritten. §29.21–24: occupation persists;
// friendly transit does not transfer control, liberation restores the home power.
function controller_of(x) { return foundation() ? game.control[x] || setup_nation_of(x) : setup_nation_of(x) }
function friendly_control(nation, x) {
  return !foundation() || awaw.friendly(game.diplomacy, political_nation(nation), game.foreign ? declarations.country(controller_of(x)) : controller_of(x))
}
function may_enter(nation, x) {
  if (!foundation()) return true
  nation = political_nation(nation)
  const owner = game.foreign ? declarations.country(controller_of(x)) : controller_of(x)
  return friendly_control(nation, x) || awaw.atWar(game.diplomacy, nation, owner)
}
function occupy_hex(x, nation) {
  nation = game.foreign ? declarations.country(nation) : nation
  const previous = controller_of(x)
  if (!may_enter(nation, x) || friendly_control(nation, x)) return
  const home = game.foreign ? declarations.country(setup_nation_of(x)) : setup_nation_of(x)
  game.control[x] = awaw.friendly(game.diplomacy, nation, home) ? home : nation
  game.control_events.push({ turn: game.turn, hex: x, from: previous, to: game.control[x] })
  annualEvents.check(game, "occupy", awaw.side(nation) === AX ? [hex_nation[x]] : [])
}

function ground_region_allowed(u, x) {
  return !deployment_rules() || awawDeployment.groundAllowed(unit_appearance[u], unit_nation[u], hex_nation[x])
}

// §27.42–46: own home territory, full national supply, no hostile armor ZoC,
// and control at the beginning of this ALLIANCE turn (not the seat handoff).
function construction_sites(nation) {
  const supply = trace_land_supply(side_of_nation(nation), nation)
  return all_hexes.filter(x => is_ground_hex(x) &&
    (NATION_ALIAS[hex_nation[x]] || hex_nation[x]) === nation &&
    controller_of(x) === nation && game.construction_control?.[x] === nation &&
    supply[x] === 2 && !has_enemy_unit(x, faction_of_side(side_of_nation(nation))) &&
    !Array.from({ length: 6 }, (_, d) => getNeighbor(x, d)).some(y => units_in_hex(y).some(u =>
      is_armor(u) && awaw.atWar(game.diplomacy, nation, national_payer(unit_nation[u])))))
}

function polish_rebuild_targets(u) {
  if (!construction_rules() || unit_nation[u] !== "pl" || unit_type[u] !== "inf" ||
      !is_unit_dead(u) || !game.gavail[u] ||
      unit_attack[u] + (game.minor_built?.pl || 0) > 2) return []
  const warsaw = NATION_CAP_HEX.pl
  if (controller_of(warsaw) !== "pl" || has_enemy_unit(warsaw, FACTION_AL)) return []
  return construction_sites("pl").filter(x => hex_stack_count(x) < STACK_LIMIT).map(hex_to_id)
}

function opening_errors() {
  if (!deployment_rules()) return []
  const errors = []
  if (setup_in_scope("uk") && !awawTransports.valid(game)) errors.push("西盟运输船初设数量或分配不合法")
  for (const [id, spec] of Object.entries(awawDeployment.garrisons)) {
    const u = unit_appearance.indexOf(id)
    if (setup_in_scope("fr") && (!game.gavail[u] || is_unit_dead(u) || !spec.region.includes(hex_nation[unit_hex(u)]))) errors.push(spec.label + "未正确部署")
  }
  if (setup_in_scope("it") && awawDeployment.ethiopia.some(id => game.ground_boxes[unit_appearance.indexOf(id)] !== "eth")) errors.push("三枚意大利 1-3 必须驻埃塞俄比亚")
  for (const [box, ids] of Object.entries(awawOpening.nations.ru?.boxes || {}))
    if (setup_in_scope("ru") && ids.some(id => game.ground_boxes[unit_appearance.indexOf(id)] !== box)) errors.push("苏联乌拉尔兵力必须在乌拉尔盒")
  if (setup_in_scope("uk") && !game.air.some(a => a.nation === "uk" && a.code === "strb" && a.cf === 1 && a.box === "atl_sw")) errors.push("英国战略轰炸机必须位于大西洋 SW 盒")
  return errors
}

const NATION_GROUND_HEXES = {}
const NATION_AIR_HEXES = {}
function national_ground_hexes(n) {
  return deployment_rules() ? all_hexes.filter(x => x > 0 && is_ground_hex(x) && setup_nation_of(x) === n) : NATION_GROUND_HEXES[n] || []
}
function national_air_hexes(n) {
  return deployment_rules() ? national_ground_hexes(n).filter(x => hex_air_capacity(x) > 0) : NATION_AIR_HEXES[n] || []
}
for (const x of all_hexes) {
  if (x < 1 || !is_map_hex(x))
    continue
  const n = setup_nation_of(x)
  if (!n)
    continue
  if (is_ground_hex(x))
    (NATION_GROUND_HEXES[n] = NATION_GROUND_HEXES[n] || []).push(x)
  if (hex_air_capacity(x) > 0)          /* 已含陆/海岸判定（容量>0 才设施格） */
    (NATION_AIR_HEXES[n] = NATION_AIR_HEXES[n] || []).push(x)
}

// ------------------------------------------------------------
// RS08 剧本初设（静态辅助）：首都格、首都序 BFS、算子族名与 OB 选筹
// ------------------------------------------------------------
const RS08_NATIONS = (rs08_setup && rs08_setup.nations) || {}
const RS08_STAGES = (rs08_setup && rs08_setup.stages) || []

/* 首都格：hex_capital=1 且城名匹配；每国一次扫描缓存 */
const NATION_CAP_HEX = {}
for (const n in RS08_NATIONS) {
  let found = -1
  for (const x of all_hexes)
    if (x > 0 && is_map_hex(x) && hex_capital[x] === 1 &&
        hex_city_name[x] === RS08_NATIONS[n].capital) { found = x; break }
  NATION_CAP_HEX[n] = found
}

/* 本国陆格按「首都 → 邻格」BFS 排序（初设预置铺开用；缓存） */
const NATION_BFS_HEXES = {}
function nation_bfs_hexes(n) {
  const key = n + (deployment_rules() ? ":deployment1" : "")
  if (NATION_BFS_HEXES[key])
    return NATION_BFS_HEXES[key]
  const own = national_ground_hexes(n)
  const own_set = {}
  for (const x of own) own_set[x] = 1
  const out = [], seen = {}
  const cap = NATION_CAP_HEX[n]
  if (cap >= 0) { out.push(cap); seen[cap] = 1 }
  for (let qi = 0; qi < out.length; qi++)
    for (let d = 0; d < 6; d++) {
      const y = getNeighbor(out[qi], d)
      if (y >= 1 && is_map_hex(y) && own_set[y] && !seen[y]) { seen[y] = 1; out.push(y) }
    }
  for (const x of own)          /* BFS 不达的本国格（隔断/岛屿）兜底追加 */
    if (!seen[x]) { seen[x] = 1; out.push(x) }
  NATION_BFS_HEXES[key] = out
  return out
}

/* 图片族名：de_3x3_1 → 3x3（RS08 ground 列键即族名） */
function unit_family(u) {
  const p = String(unit_appearance[u] || "").split("_")
  return p.length > 1 ? p[1] : ""
}

/* At St 选筹：各族按 unit.csv 顺序取前 N 枚（TODO M2b：RS08 细表指定番号）
 * 返回单位下标数组；某族存量不足则少取并记日志。
 * Vlasov 部（弗拉索夫，特殊规则才出场）跳过 → 步兵需求由同族后位算子顶替。 */
function ob_pick_ground(nation, log_fn) {
  if (foundation()) return awawOpening.nations[nation].ground.map(id => {
    const u = unit_appearance.indexOf(id)
    if (u < 0 || unit_nation[u] !== nation) throw new Error("Invalid opening counter: " + id)
    return u
  })
  const tbl = (RS08_NATIONS[nation] || {}).ground || {}
  const picked = []
  for (const fam in tbl) {
    let need = tbl[fam]
    for (let u = 0; u < unit_count && need > 0; u++)
      if (unit_nation[u] === nation && unit_family(u) === fam &&
          !(unit_vlasov && unit_vlasov[u])) {
        picked.push(u)
        need--
      }
    if (need > 0)
      log_fn(`注意：${nation} 族 ${fam} 存量不足，缺 ${need} 枚。`)
  }
  return picked
}

// ------------------------------------------------------------
// SC 卡开局（At start）：awaw-opening.json v2
//   逐项转写 info/awaw-sc-opening-reference.md 的欧洲战役卡：地面/补充兵/
//   空军/空军基地/海军/船坞，以及地图盒驻留（埃塞俄比亚、乌拉尔、南非、
//   印度洋 SW、大西洋美国盒）。
//   只用于 foundation() 剧本（AWAW Europe 系列）；旧 Europe 与 A3R 仍走
//   上面的 RS08 近似预置，避免改动旧剧本行为。
// ------------------------------------------------------------
const SC_NATION_ORDER = ["de", "it", "uk", "fr", "ru", "pl", "us", "ca", "za", "at", "in"]

function sc_spec(nation) {
  return awawOpening.version >= 2 ? awawOpening.nations[nation] || null : null
}
function sc_unit(id, nation) {
  const u = unit_appearance.indexOf(id)
  if (u < 0 || unit_nation[u] !== nation)
    throw new Error("Invalid SC opening counter: " + id)
  return u
}
function sc_box_units(nation) {
  const boxes = new Map()
  const spec = sc_spec(nation)
  for (const [box, ids] of Object.entries(spec?.boxes || {}))
    for (const id of ids) boxes.set(id, box)
  return boxes
}
/* 地面 + 补充兵：本国格按首都 BFS 每格 2 枚；盒驻留不进地图（hex 0 + ground_boxes）。
 * 没有地图国土的国家（美/加/南非/澳/印）全部走盒。 */
function sc_place_ground(nation) {
  const spec = sc_spec(nation)
  if (!spec) return { map: 0, boxed: 0, replacements: 0 }
  const boxes = sc_box_units(nation)
  const cap = NATION_CAP_HEX[nation]
  const hexes = cap >= 0 ? nation_bfs_hexes(nation) : []
  let hi = 0, used = 0, map = 0, boxed = 0
  const place = (u, box) => {
    game.gavail[u] = 1
    if (box || !hexes.length) {
      set_unit_hex(u, 0)
      if (box) game.ground_boxes[u] = box
      boxed++
      return
    }
    if (used >= STACK_LIMIT) { hi++; used = 0 }
    set_unit_hex(u, hexes[Math.min(hi, hexes.length - 1)])
    map++
    used++
  }
  for (const id of spec.ground) place(sc_unit(id, nation), boxes.get(id) || null)
  let replacements = 0
  for (let u = 0; u < unit_count && replacements < (spec.replacements || 0); u++)
    if (unit_nation[u] === nation && unit_type[u] === "rep" && !unit_vlasov[u]) {
      place(u, spec.replacement_box || null)
      replacements++
    }
  return { map, boxed, replacements }
}
/* 空军：先按格驻留容量铺开（首都优先，再首都 BFS）；盒驻留的直入盒。 */
function sc_air_hex(nation, points) {
  const cap = NATION_CAP_HEX[nation]
  const order = cap >= 0 ? [cap, ...nation_bfs_hexes(nation)] : national_air_hexes(nation)
  for (const x of order)
    if (is_ground_hex(x) && hex_air_capacity(x) > 0 &&
        air_points_in_hex(x) + points <= hex_air_capacity(x)) return x
  return undefined
}
function sc_place_air(nation) {
  const spec = sc_spec(nation)
  if (!spec) return 0
  let n = 0
  for (const e of spec.air || [])
    for (const a of make_air_counters(e.code, nation, e.cf, 0)) {
      const x = sc_air_hex(nation, a.cf * air_ppcf(a.code, nation))
      if (x === undefined)
        throw new Error("SC opening air capacity missing: " + nation + " " + e.code)
      a.hex = x
      game.air.push(a)
      n++
    }
  for (const e of spec.air_boxes || [])
    for (const a of make_air_counters(e.code, nation, e.cf, 0)) {
      a.box = e.box
      game.air.push(a)
      n++
    }
  return n
}
function sc_place_bases(nation) {
  const spec = sc_spec(nation)
  const cap = NATION_CAP_HEX[nation]
  const hexes = cap >= 0 ? nation_bfs_hexes(nation) : []
  let n = 0
  for (let i = 0; i < (spec?.bases || 0); i++) {
    const x = spec.base_spread ? hexes[i + 1] : cap
    if (x == null || x < 0) break
    game.airbases.push({ id: "B" + (++game.airbase_seq), nation, hex: x })
    n++
  }
  return n
}
function sc_port_hex(name) {
  const x = all_hexes.find(x => hex_port[x] && hex_city_name[x] === name)
  if (x === undefined) throw new Error("Unknown SC opening port: " + name)
  return x
}
/* 海军：起始水面兵力落为 TF 算子——具名舰与 CA/DD 战力只作为 TF 构成记录
 * （opening_tf.ships / factors，客户端「TF 构成」表显示），不再单独上地图。
 * 潜艇、反潜不是 TF 编成，仍为独立算子（naval.units）。
 * SC 卡未印 TF 番号与编成：编组按港口与舰种整理，舰种合计须等于 naval_totals。 */
const SC_TF_FACTORS = ["fastCapital", "slowCapital", "fastCarrier", "cruiser", "destroyer"]
function sc_tf_ships(nation, tf) {
  return (tf.ships || []).map(s => {
    const def = naval_types.find(t => t.nation === nation && t.file === s.file)
    if (!def) throw new Error("Invalid SC opening TF ship: " + s.file)
    if (SC_TF_FACTORS.indexOf(s.factor) < 0)
      throw new Error("Missing SC TF factor class: " + s.file)
    return { file: def.file, name: def.ship, code: def.type, cf: def.cf, factor: s.factor }
  })
}
function sc_tf_factors(nation, tf) {
  const factors = {}
  for (const s of sc_tf_ships(nation, tf))
    factors[s.factor] = (factors[s.factor] || 0) + s.cf
  if (tf.cruiser) factors.cruiser = (factors.cruiser || 0) + tf.cruiser
  if (tf.destroyer) factors.destroyer = (factors.destroyer || 0) + tf.destroyer
  return factors
}
function sc_place_task_forces(nation) {
  const naval = sc_spec(nation)?.naval
  if (!naval) return { tfs: 0, units: 0 }
  const ports = all_hexes.filter(x => hex_port[x] && controller_of(x) === nation)
  const totals = {}
  let tfs = 0, units = 0
  for (const tf of game.opening_fleet_draft ? [] : naval.taskForces || []) {
    const factors = sc_tf_factors(nation, tf)
    const strength = Object.values(factors).reduce((a, b) => a + b, 0)
    for (const [k, v] of Object.entries(tf.factors || {}))
      if ((factors[k] || 0) !== v) throw new Error(`SC TF factor mismatch: ${tf.id} ${k}`)
    if (tf.strength != null && tf.strength !== strength)
      throw new Error(`SC TF strength mismatch: ${tf.id}`)
    for (const [k, v] of Object.entries(factors)) totals[k] = (totals[k] || 0) + v
    const hex = tf.box ? 0 : sc_port_hex(tf.port)
    if (tf.box && typeof tf.box !== "string") throw new Error("Invalid SC TF box: " + tf.box)
    if (!tf.box && naval_cf_in_hex(hex) + strength > NAVAL_PORT_CAP)
      throw new Error("SC TF over port capacity: " + tf.id)
    game.naval.push({
      id: "N" + (++game.naval_seq), nation, code: "tf", cf: strength,
      hex, box: tf.box || null, moved: 0,
      opening_tf: { id: tf.id, face: tf.face, name: tf.name, factors, ports,
        ships: sc_tf_ships(nation, tf), cruiser: tf.cruiser || 0, destroyer: tf.destroyer || 0 },
    })
    tfs++
  }
  for (const u of naval.units || []) {
    const def = naval_def(u.code, nation)
    const cf = u.cf || 1
    if (def?.cf_max && cf > def.cf_max) throw new Error("SC opening unit cf too large: " + u.code)
    const hex = u.port ? sc_port_hex(u.port) : 0
    if (!u.box && hex && naval_cf_in_hex(hex) + cf > NAVAL_PORT_CAP)
      throw new Error("SC opening unit over port capacity: " + u.code)
    game.naval.push({ id: "N" + (++game.naval_seq), nation, code: u.code, cf,
      hex, box: u.box || null, moved: 0, opening: 1 })
    units++
  }
  if (!game.opening_fleet_draft) {
    for (const [k, v] of Object.entries(sc_spec(nation).naval_totals || {}))
      if ((totals[k] || 0) !== v) throw new Error(`SC naval total mismatch: ${nation} ${k}`)
    /* 苏联：列宁格勒与黑海各至少 6 海军战力（SC 卡部署限制）。 */
    if (nation === "ru")
      for (const port of ["Leningrad", "Sevastopol"]) {
        const hex = sc_port_hex(port)
        if (naval_cf_in_hex(hex) < 6) throw new Error("Soviet fleet below 6 factors at " + port)
      }
  }
  return { tfs, units }
}
/* 船坞表：按 SC 卡「船坞／季节列／等级行」坐标落位；推进与下水见 27.72（本包实现）。 */
function sc_place_shipyards(nation) {
  let n = 0
  for (const y of sc_spec(nation)?.shipyards || []) {
    const def = y.file ? naval_types.find(t => t.nation === nation && t.file === y.file) : null
    if (y.file && !def) throw new Error("Invalid SC opening shipyard ship: " + y.file)
    game.shipyards.push({
      id: "S" + (++game.shipyard_seq), nation,
      code: def ? def.type : y.code, cf: def ? def.cf : y.cf,
      file: def ? def.file : undefined, name: y.name, turn: 0, opening: 1,
      yard_port: y.yard, yard_level: y.level, launch_season: y.season,
      row: y.level, season: y.season,
    })
    n++
  }
  return n
}
/* 1939 秋建造池 + 回合轨：地面算子按 id 入 pool 并标注 release_turn；
 * 空军按战力入池（抬高该型可建造上限 = 剧本总值 + 本季入池战力）。
 * 地面池条目在建造阶段花 BRP「建造」（build_opening_ground），入池后由
 * 下一移动阶段部署；release_turn 未到的条目不开放。 */
function sc_build_pool(nation) {
  const spec = sc_spec(nation)
  const ground = [], air = []
  for (const e of spec?.builds?.ground || []) {
    const u = unit_appearance.indexOf(e.id)
    if (u < 0) throw new Error("Invalid SC build counter: " + e.id)
    if (unit_nation[u] !== nation && awaw.payer(unit_nation[u]) !== nation)
      throw new Error("SC build counter belongs to another power: " + e.id)
    if (game.gavail[u] || unit_hex(u) !== 0 || is_unit_dead(u))
      throw new Error("SC build counter already in play: " + e.id)
    ground.push({ unit: u, release_turn: e.release_turn || 0 })
  }
  for (const e of spec?.builds?.air || []) {
    if (!air_def(e.code, nation)) throw new Error("Invalid SC build air type: " + e.code)
    if (!(e.cf > 0)) throw new Error("Invalid SC build air strength: " + e.code)
    air.push({ nation, code: e.code, cf: e.cf, release_turn: e.release_turn || 0 })
  }
  return { ground, air }
}
function apply_sc_opening() {
  const inventory = { ground: [], air: [] }
  let pools = 0
  for (const nation of SC_NATION_ORDER) {
    const spec = sc_spec(nation)
    if (!spec) continue
    const ground = sc_place_ground(nation)
    sc_place_bases(nation)
    const air = sc_place_air(nation)
    const navy = sc_place_task_forces(nation)
    const yards = sc_place_shipyards(nation)
    const pool = sc_build_pool(nation)
    inventory.ground.push(...pool.ground)
    inventory.air.push(...pool.air)
    if (pool.ground.length || pool.air.length) pools++
    if (ground.map || ground.boxed || ground.replacements || air || navy.tfs || navy.units || yards)
      log(`${nation} SC 开局：地面 ${ground.map} 枚在场、${ground.boxed} 枚驻盒、补充兵 ${ground.replacements} 枚；空军 ${air} 枚；` +
        `舰队 TF ${navy.tfs} 支 + 独立舰艇 ${navy.units} 艘；船坞在建 ${yards} 艘。`)
  }
  if (inventory.ground.length || inventory.air.length) {
    game.opening_inventory = inventory
    const fall = inventory.ground.filter(e => e.release_turn === 0).length
    const later = inventory.ground.length - fall
    log(`SC 1939 秋建造池：地面 ${fall} 枚 + 空军 ${inventory.air.filter(e => e.release_turn === 0).length} 项；` +
      `回合轨后续地面 ${later} 枚、空军 ${inventory.air.filter(e => e.release_turn > 0).length} 项（${pools} 国）。`)
  }
}

// ------------------------------------------------------------
// 可建造上限（AWAW 语义：「制造」消耗上限，「生产」扩大总值——后者归 M2）
//   不变式：同类人型 在场战力 + 池中战力 + 孤立区战力 + 可建造上限
//         = 剧本总值 pool_total（未通过生产扩大前恒定）。
//   地图每消灭 1 战力 → 上限自动 +1（正常消灭移除实例即回上限；
//   无补给消灭先进孤立区，过了该侧下一玩家回合才释放）。
// ------------------------------------------------------------
function air_cf_stats(code, nation) {
  let onmap = 0, inpool = 0, isolated = 0
  for (const a of game.air) {
    if (a.code !== code || a.nation !== nation)
      continue
    if (a.dead) {
      if (a.starved)
        isolated += a.cf            /* 孤立区：占住战力，不放行上限 */
    } else if (air_on_map(a))
      onmap += a.cf
    else
      inpool += a.cf
  }
  return { onmap, inpool, isolated }
}

function inventory_turn() {
  return game.annual?.pending?.snap.turn ?? game.turn
}

function air_pool_total(def) {
  let total = def.pool_total || 0
  for (const entry of game.opening_inventory?.air || [])
    if (entry.release_turn <= inventory_turn() && entry.nation === def.nation && entry.code === def.code)
      total += entry.cf
  return total
}

function air_build_cap(def, s = air_cf_stats(def.code, def.nation)) {
  return Math.max(0, air_pool_total(def) - s.onmap - s.inpool - s.isolated)
}

function setup_inventory_test() {
  const ground = [
    { face: "de_4o6_39", release_turn: 0 },
    { face: "de_1x3_33", release_turn: 1 },
  ].map(({ face, release_turn }) => {
    const unit = unit_appearance.indexOf(face)
    if (unit < 0 || game.gavail[unit]) throw new Error("Unavailable inventory test counter: " + face)
    return { unit, release_turn }
  })
  game.opening_inventory = {
    ground,
    air: [
      { nation: "de", code: "aaf", cf: 2, release_turn: 0 },
      { nation: "de", code: "aaf", cf: 1, release_turn: 1 },
    ],
  }
  game.shipyards.push({
    id: "S" + (++game.shipyard_seq), nation: "de", code: "dd", cf: 3, turn: 0,
    yard_port: "Kiel", yard_level: 2, launch_season: "Winter",
  })
  log("已载入初设库存测试：德军秋冬待建地空库存及 Kiel 在建驱逐舰。")
}

function air_points_in_hex(x) {
  let pts = 0
  for (const a of game.air)
    if (!a.dead && a.hex === x)
      pts += a.cf * air_ppcf(a.code, a.nation)
  return pts
}

/* ---------- 海军 A 类（第 11 轮）：战略 SUB/ASUB/ASW/CVE/NTR 与战列 DD/CA。
 * 建造落点规则（用户第 11 轮）：
 *   SUB / ASUB → 阵营国家本土港口格（不含殖民地格）或 大西洋SW盒子（atl_sw）
 *   ASW / CVE / NTR → 仅 大西洋SW盒子（atl_sw）或 印度洋SW盒子（ind_sw）
 * 盒子落点用伪格 id "BOX:<map.js 盒 id>"；实体存 game.naval，无堆叠容量概念
 * （海军协同/吨位/船厂 M3 接入，DD/CA 建造同）。 ---------- */
const NAVAL_PRODUCE_MAX = 10
const NAVAL_BUILD_CODES = ["sub", "asub", "asw", "cve", "ntr", "dd", "ca"]
const NAVAL_BOXES = ["atl_sw", "ind_sw"]
const NAVAL_BOX_CN = { atl_sw: "大西洋SW盒子", ind_sw: "印度洋SW盒子" }
/* 第 12 轮：港口海军堆叠上限 50 战力（只计海军，与地面/空军自由混堆）。
 * 船厂下水门控：铺设后的「下一玩家回合起」可下水；
 * 官方 27.721 各吨位建造时长/船厂点数待 M2b 经济接入后精化。 */
const NAVAL_PORT_CAP = 50
const NAVAL_LAUNCH_DELAY = 1

function naval_def(code, nation) {
  return naval_types.find(t => t.type === code && t.nation === nation) ||
    naval_types.find(t => t.type === code) || null
}
function naval_counter_def(ship) {
  return (ship.file && naval_types.find(t => t.file === ship.file && t.nation === ship.nation && t.type === ship.code)) ||
    naval_def(ship.code, ship.nation)
}
function naval_strat_top(code) {          /* 潜艇族：战力数字上半区 */
  return code === "sub" || code === "asub"
}
/* 某格的在场海军战力合计（格子；SW 盒实体不计） */
function naval_cf_in_hex(x) {
  let cf = 0
  for (const n of (game.naval || []))
    if (!n.box && n.hex === x)
      cf += n.cf
  return cf
}
function naval_launch_ready(s) {          /* 船厂表下水门控：铺设后满 NAVAL_LAUNCH_DELAY 个玩家回合 */
  if (s.opening)
    return false      /* SC 卡开局在建舰走船坞图（27.72），不按铺设回合判 */
  return game.turn >= s.turn + NAVAL_LAUNCH_DELAY
}

/* ============================================================
 * 海军建造图（27.72–27.73）：季节列 × 等级行
 * ============================================================
 * 27.724A：每座船坞每回合可花「建造点」= 建造率；容量 = 2×建造率
 *   （美国盒 1/10 例外）。数值取自 SC 卡（info/awaw-sc-opening-reference.md
 *   「船坞开局建造率／容量」）。
 * 27.7272A：续建 = 花 1 建造点 + 3 BRP，在同一季节列下移一行；
 * 27.7272D：从「2」行移到「Launch」行即当场上板（在船厂港落位）。
 * 只有「本回合季节列」里的舰艇可以推进；同一舰艇一回合只推进一次。
 * 27.7251（P2-N03）：新舰下单 = 1 建造点 + 3 BRP，按舰种落到对应行与季节列。
 * 27.7272B 加速（+3/+6 BRP，下一行 + 一列/两列）、C 推迟（同列右移一列）、
 * E 拆毁（直接消除腾位）见下方 accel/defer/scuttle 三个动作（P2-N04）。 */
const SHIPYARD_PORT_RATES = {
  Kiel: [2, 4], Genoa: [1, 2], Trieste: [1, 2],
  Lorient: [1, 2], Marseille: [1, 2], Marseilles: [1, 2],
  Glasgow: [4, 8], Canada: [1, 2], Australia: [1, 2],
  Leningrad: [1, 2], Sevastopol: [1, 2], Tokyo: [3, 6],
  Atlantic: [1, 10], Pacific: [1, 10],
}
const SHIPYARD_LAUNCH_ROW = "launch"
const SHIPYARD_ADVANCE_COST = 3           /* 27.72：每点建造点 + 3 BRP */

function shipyard_rates(port) {
  const hit = SHIPYARD_PORT_RATES[port]
  return hit ? { rate: hit[0], capacity: hit[1] } : { rate: 1, capacity: 2 }
}
function shipyard_points_spent(port) {
  const spent = game.shipyard_spent
  if (!spent || spent.turn !== game.turn) return 0
  return (spent.ports && spent.ports[port]) || 0
}
function shipyard_spend_point(port) {
  if (!game.shipyard_spent || game.shipyard_spent.turn !== game.turn)
    game.shipyard_spent = { turn: game.turn, ports: {} }
  const ports = game.shipyard_spent.ports
  ports[port] = (ports[port] || 0) + 1
}
function shipyard_points_left(ship) {
  return Math.max(0, shipyard_rates(ship.yard_port).rate - shipyard_points_spent(ship.yard_port))
}
function shipyard_chart_used(port, ignore_id) {
  return (game.shipyards || []).filter(s => s.id !== ignore_id && s.yard_port === port).length
}
/* 舰艇在等级行的位置：数字 5..2（5 = 刚铺设），或 "launch"（下水行）。 */
function shipyard_ship_row(ship) {
  if (ship.row === SHIPYARD_LAUNCH_ROW) return SHIPYARD_LAUNCH_ROW
  const row = Number.isInteger(ship.row) ? ship.row : ship.yard_level
  return Number.isInteger(row) ? row : 2
}
function shipyard_ship_season(ship) {
  return ship.season || ship.launch_season
}
function shipyard_advanced(ship) {
  return ship.advanced_turn === game.turn
}
/* 27.7272：当回合刚铺设的舰不能在同回合继续建造（付费两次等于跳行）。 */
function shipyard_laid_this_turn(ship) {
  return ship && ship.laid_turn != null && ship.laid_turn === game.turn
}
/* 操作窗口：本方建造阶段（本侧行动）。加速/推迟的额外限制不在本包。 */
function shipyard_chart_open(ship) {
  if (!foundation() || !ship) return false
  /* 只有带船坞图坐标（开局在建舰，或未来显式给出 row 的新舰）走这张图；
   * 旧的「铺设回合 + 1」船厂表条目仍用 launch_naval。 */
  if (!ship.opening && ship.row == null) return false
  if (game.state !== "move" || game.segment !== "construction") return false
  return side_of_nation(ship.nation) === acting_side()
}
function shipyard_in_column(ship) {
  return shipyard_ship_season(ship) === TURNS[game.turn]?.season
}
function shipyard_can_advance(ship) {
  if (!shipyard_chart_open(ship)) return false
  if (shipyard_ship_row(ship) === SHIPYARD_LAUNCH_ROW) return false
  if (!shipyard_in_column(ship) || shipyard_advanced(ship)) return false
  if (shipyard_laid_this_turn(ship)) return false
  if (shipyard_points_left(ship) <= 0) return false
  return can_pay(ship.nation, SHIPYARD_ADVANCE_COST)
}
function shipyard_can_launch(ship) {
  if (!shipyard_chart_open(ship)) return false
  if (shipyard_laid_this_turn(ship)) return false
  return shipyard_ship_row(ship) === SHIPYARD_LAUNCH_ROW && shipyard_in_column(ship)
}
/* 给玩家看的拒绝原因（服务端同一套判定，避免前端自己猜）。 */
function shipyard_advance_block_reason(ship) {
  if (!ship) return "找不到这艘在建舰。"
  if (!foundation()) return "本规则集未启用海军建造图。"
  if (side_of_nation(ship.nation) !== acting_side()) return "不是本方在建舰。"
  if (game.state !== "move" || game.segment !== "construction") return "只有本方建造阶段才能续建。"
  if (shipyard_ship_row(ship) === SHIPYARD_LAUNCH_ROW) return "已在 Launch 行，改用「下水」。"
  if (!shipyard_in_column(ship))
    return `${ship.id} 在 ${shipyard_ship_season(ship)} 列，本回合是 ${TURNS[game.turn]?.season} 列，不能续建。`
  if (shipyard_advanced(ship)) return "本回合这艘舰已经续建过一次。"
  if (shipyard_laid_this_turn(ship)) return "本回合刚铺设的舰艇不能继续建造（下一回合再续建）。"
  if (shipyard_points_left(ship) <= 0)
    return `${ship.yard_port} 本回合建造点已用完（建造率 ${shipyard_rates(ship.yard_port).rate} 点）。`
  return `BRP 或建造限额不足（续建需 ${SHIPYARD_ADVANCE_COST} BRP）。`
}
function shipyard_launch_block_reason(ship) {
  if (!ship) return "找不到这艘在建舰。"
  if (!foundation()) return "本规则集未启用海军建造图。"
  if (side_of_nation(ship.nation) !== acting_side()) return "不是本方在建舰。"
  if (game.state !== "move" || game.segment !== "construction") return "只有本方建造阶段才能下水。"
  if (shipyard_ship_row(ship) !== SHIPYARD_LAUNCH_ROW) return `${ship.id} 还没到 Launch 行。`
  if (shipyard_laid_this_turn(ship)) return "本回合刚铺设的舰艇不能当回合下水。"
  if (!shipyard_in_column(ship))
    return `${ship.id} 的 Launch 行在 ${shipyard_ship_season(ship)} 列。`
  return "现在还不能下水。"
}
/* ---------- 27.7272B 加速 / 27.7272C 推迟 / 27.7272E 拆毁 ----------
 * 加速：额外 3 BRP（合计 6）连走一格「下一行 + 左一列」；额外 6 BRP（合计 9）走
 * 「下一行 + 两列」（knight's move，四季循环里等价于两列前）。只在 5/4/3 行、
 * 3 战力以上、当回合列内、且不是刚铺设进图的那一回合。推迟：同列右移一列、不花钱。
 * 拆毁：直接消除，腾出船坞位。两者窗口都收在本方建造阶段。 */
const SHIPYARD_ACCEL_BRP = 6
const SHIPYARD_ACCEL_BRP_TWO = 9
/* 剧本里开战年（1939）——英国 27.7272B 的「开战年」限制用。 */
function shipyard_war_year() {
  return TURNS[0]?.year || 1939
}
function shipyard_at_war(a, b) {
  return !!game.diplomacy && awaw.atWar(game.diplomacy, a, b)
}
/* 加速/推迟/拆毁的国家级限制（27.7272B/C/E）。返回原因字符串或 null。 */
function shipyard_option_nation_reason(nation) {
  if (nation === "it" &&
      !shipyard_at_war("it", "uk") && !shipyard_at_war("it", "fr"))
    return "意大利在对西方盟国宣战前不能加速/推迟/拆毁海军建造。"
  if (nation === "jp" || nation === "us")
    return "日本/美国的加速与推迟需要 USJT≥40 或对美/对日战争（USJT 尚未接入）。"
  return null
}
function shipyard_defer_nation_reason(nation) {
  const general = shipyard_option_nation_reason(nation)
  if (general) return general
  if (nation === "fr" &&
      !shipyard_at_war("it", "uk") && !shipyard_at_war("it", "fr"))
    return "法国推迟建造需要触发条件（意对英/法宣战、西线首次全攻等，尚未接入）。"
  return null
}
function shipyard_accel_nation_reason(nation) {
  const general = shipyard_option_nation_reason(nation)
  if (general) return general
  if (nation !== "uk") return null
  const year = TURNS[game.turn]?.year || shipyard_war_year()
  if (year !== shipyard_war_year()) return "英国只在开战当年（1939）可以加速。"
  const log = game.shipyard_accel
  if (!log || log.turn !== game.turn || !(log.nations || []).includes("de"))
    return "英国在开战当年只有德国先加速后才能加速。"
  return null
}
function shipyard_option_window_reason(ship, label) {
  if (!ship) return "找不到这艘在建舰。"
  if (!foundation()) return "本规则集未启用海军建造图。"
  if (side_of_nation(ship.nation) !== acting_side()) return "不是本方在建舰。"
  if (game.state !== "move" || game.segment !== "construction")
    return `只有本方建造阶段才能${label}。`
  return null
}
function shipyard_accel_block_reason(ship, two) {
  const window = shipyard_option_window_reason(ship, "加速")
  if (window) return window
  const row = shipyard_ship_row(ship)
  if (row === SHIPYARD_LAUNCH_ROW) return "已在 Launch 行，改用「下水」。"
  if (row <= 2) return "只有 5/4/3 行的舰艇可以加速。"
  if ((ship.cf || 0) < 3) return "1-2 战力舰艇不能加速。"
  if (!shipyard_in_column(ship))
    return `${ship.id} 在 ${shipyard_ship_season(ship)} 列，本回合不能加速。`
  if (shipyard_laid_this_turn(ship)) return "刚铺设进船坞图的当回合不能加速。"
  if (shipyard_advanced(ship)) return "本回合这艘舰已经动过一次。"
  const nation = shipyard_accel_nation_reason(ship.nation)
  if (nation) return nation
  if (shipyard_points_left(ship) <= 0)
    return `${ship.yard_port} 本回合建造点已用完（建造率 ${shipyard_rates(ship.yard_port).rate} 点）。`
  const cost = two ? SHIPYARD_ACCEL_BRP_TWO : SHIPYARD_ACCEL_BRP
  if (!can_pay(ship.nation, cost))
    return `BRP 或建造限额不足（加速需 ${cost} BRP，含正常续建 3 BRP）。`
  return null
}
function shipyard_defer_block_reason(ship) {
  const window = shipyard_option_window_reason(ship, "推迟")
  if (window) return window
  if (!shipyard_in_column(ship))
    return `${ship.id} 在 ${shipyard_ship_season(ship)} 列，本方只能推迟当回合列内的舰艇。`
  if (shipyard_laid_this_turn(ship)) return "刚铺设进船坞图的当回合不能推迟。"
  if (shipyard_advanced(ship)) return "本回合这艘舰已经动过一次。"
  return shipyard_defer_nation_reason(ship.nation)
}
function shipyard_scuttle_block_reason(ship) {
  const window = shipyard_option_window_reason(ship, "拆毁")
  if (window) return window
  if (ship.nation === "fr") return "法国永不拆毁在建舰（27.7272E 例外）。"
  return shipyard_defer_nation_reason(ship.nation)
}
function shipyard_can_accel(ship, two) {
  return shipyard_accel_block_reason(ship, two) === null
}
function shipyard_can_defer(ship) {
  return shipyard_defer_block_reason(ship) === null
}
function shipyard_can_scuttle(ship) {
  return shipyard_scuttle_block_reason(ship) === null
}
function shipyard_port_hex(port) {
  if (!port) return -1
  const x = all_hexes.find(x => hex_port[x] && hex_city_name[x] === port)
  return x === undefined ? -1 : x
}
/* 某国的船坞港（只算地图上真有港口格、且国籍属该国的）。 */
function shipyard_ports_of(nation) {
  const payer = national_payer(nation)
  return shipyard_ports_of_all().filter(port => {
    const x = shipyard_port_hex(port)
    return national_payer(hex_nation[x] || "") === payer
  })
}
function shipyard_ports_of_all() {
  return Object.keys(SHIPYARD_PORT_RATES).filter(port => shipyard_port_hex(port) >= 0)
}
/* 找一个还有建造点的船坞港（SUB/ASW/运输船这类不入图的舰种用：
 * 27.7251 的船坞容量只约束「船坞图上的舰」，直落型只吃建造点）。 */
function shipyard_pick_port(nation) {
  for (const port of shipyard_ports_of(nation))
    if (shipyard_points_left({ yard_port: port }) > 0)
      return port
  return null
}
/* 找一个还能再放一艘进图的船坞港（点位未满 + 图板容量未满）。 */
function shipyard_pick_chart_port(nation) {
  for (const port of shipyard_ports_of(nation)) {
    if (shipyard_points_left({ yard_port: port }) <= 0) continue
    const { capacity } = shipyard_rates(port)
    if (shipyard_chart_used(port) < capacity) return port
  }
  return null
}
/* 具名舰：每艘在数据里只有一枚算子（naval_types 里带 ship 名、不可变面）。 */
function naval_hulls_of(nation) {
  return naval_types.filter(t => t.nation === nation && t.ship && !t.variable)
}
/* 该具名舰是否已在场（TF 编成里、独立舰、或船坞图上/已下水）。 */
function naval_hull_in_play(nation, file) {
  if (!file) return false
  for (const n of (game.naval || [])) {
    if (n.nation !== nation) continue
    if (n.file === file) return true
    if (n.opening_tf && (n.opening_tf.ships || []).some(s => s.file === file)) return true
  }
  return (game.shipyards || []).some(s => s.nation === nation && s.file === file)
}
/* 备用算子图册：该国还有哪些具名舰可以铺设（已在场的不再出现）。 */
function naval_reserve_of(nation) {
  return naval_hulls_of(nation)
    .filter(t => !naval_hull_in_play(nation, t.file))
    .map(t => ({ nation: t.nation, code: t.type, cf: t.cf, name: t.ship,
      file: t.file, cn: t.cn, side: side_of_nation(t.nation) }))
}
function season_shift(base, k) {
  const i = SEASONS.indexOf(base)
  return i < 0 ? base : SEASONS[(i + k) % SEASONS.length]
}
/* 27.7251：新舰入图的行与季节列。
 *   具名舰（3/4/5 战力）→ 吨位行、本季列；
 *   巡洋舰 → 「2」行、本回合之后两列；
 *   驱逐舰/CVE → Launch 行、本回合之后一列（次回合免费自动下水）。 */
function shipyard_new_slot(code, cf) {
  const season = TURNS[game.turn]?.season
  if (code === "dd" || code === "cve")
    return { row: SHIPYARD_LAUNCH_ROW, season: season_shift(season, 1) }
  if (code === "ca")
    return { row: 2, season: season_shift(season, 2) }
  return { row: Math.min(5, Math.max(2, cf || 3)), season }
}
function shipyard_build_block_reason(nation, code, cf, port) {
  if (!foundation()) return "本规则集不走船坞图建造。"
  if (game.state !== "move" || game.segment !== "construction") return "只有本方建造阶段才能下单建造。"
  if (side_of_nation(nation) !== acting_side()) return "不是本方国家。"
  if (shipyard_ports_of(nation).indexOf(port) < 0) return port + " 不是 " + nation + " 的船坞港。"
  const { capacity } = shipyard_rates(port)
  if (shipyard_chart_used(port) >= capacity)
    return `${port} 船坞已满（${shipyard_chart_used(port)}/${capacity}），先让在造舰下水或拆毁。`
  if (shipyard_points_left({ yard_port: port }) <= 0)
    return `${port} 本回合建造点已用完（建造率 ${shipyard_rates(port).rate}）。`
  if (!can_pay(nation, SHIPYARD_ADVANCE_COST)) return "BRP 或国家建造限额不足（下单需 3 BRP）。"
  return null
}
/* 27.7251：下单 = 1 建造点 + 3 BRP，按舰种落到对应行与季节列。
 * def 可传具名舰的 nav_def（带 ship/file）；不传则按舰种取通用定义。 */
function shipyard_lay_down(nation, code, cf, port, def) {
  const slot = shipyard_new_slot(code, cf)
  const source = def || naval_def(code, nation)
  const entry = {
    id: "S" + (++game.shipyard_seq), nation, code, cf, turn: game.turn,
    yard_port: port, yard_level: slot.row === SHIPYARD_LAUNCH_ROW ? 2 : slot.row,
    launch_season: slot.season, row: slot.row, season: slot.season,
    laid_turn: game.turn,
    name: source?.ship, file: source?.file,
  }
  game.shipyards.push(entry)
  return entry
}
/* 27.7272D：下水 = 船坞表条目换成船厂港的海军算子（同一枚舰面/舰名）。 */
function shipyard_launch_ship(ship) {
  const def = naval_counter_def(ship)
  const nv = { id: "N" + (++game.naval_seq), nation: ship.nation, code: ship.code,
    cf: ship.cf, hex: 0, box: null }
  if (ship.file && def && def.file === ship.file) nv.file = ship.file
  const x = shipyard_port_hex(ship.yard_port)
  if (x >= 0) nv.hex = x
  naval_mark_inverted(nv)
  game.naval.push(nv)
  const i = game.shipyards.indexOf(ship)
  if (i >= 0) game.shipyards.splice(i, 1)
  return nv
}

/* 阵营本土港口格：hex 为港口（port≥1：含 Kiel/Southampton 等大港级 2）
 * + 国籍属该侧本土国家（殖民地格经 COLONY_OWNER 判别排除）+ 格内无敌军地面单位。 */
function naval_home_ports(side) {
  const out = []
  const faction = faction_of_side(side)
  for (const x of all_hexes) {
    if (x < 1 || !is_map_hex(x) || !is_ground_hex(x) || !hex_port[x])
      continue
    const n = hex_nation[x]
    if (!n)
      continue
    const a = NATION_ALIAS[n] || n
    if (COLONY_OWNER[a] || side_of_nation(a) !== side)
      continue
    if (foundation() && !friendly_control(a, x)) continue
    if (has_enemy_unit(x, faction))
      continue
    out.push(x)
  }
  return out
}

/* 建造落点清单（place_built 动词参数：格 id 或 BOX:<盒id>）。
 * 第 12 轮：落港口受 50 战力海军上限约束（装不下则该港不出候选）；
 * 下水（naval_launch）只落船厂港 = 本土港 + 锚记（27.712：带锚符号的港口）。 */
function naval_targets(p) {
  if (foundation()) return naval_home_ports(acting_side()).filter(x =>
    setup_nation_of(x) === national_payer(p.nation) && friendly_control(p.nation, x) &&
    naval_cf_in_hex(x) + p.cf <= NAVAL_PORT_CAP &&
    (p.kind !== "naval_launch" || (hex_anchorage[x] === 1 &&
      (!p.yard_port || hex_city_name[x] === p.yard_port)))).map(hex_to_id)
  if (p.kind === "naval_launch")
    return naval_home_ports(acting_side())
      .filter(x => hex_anchorage[x] === 1 &&
        (!p.yard_port || hex_city_name[x] === p.yard_port) &&
        naval_cf_in_hex(x) + p.cf <= NAVAL_PORT_CAP)
      .map(hex_to_id)
  if (naval_strat_top(p.code))
    return naval_home_ports(acting_side())
      .filter(x => naval_cf_in_hex(x) + p.cf <= NAVAL_PORT_CAP)
      .map(hex_to_id).concat(["BOX:atl_sw"])
  return ["BOX:atl_sw", "BOX:ind_sw"]
}

/* 超堆叠格列表（地面 > STACK_LIMIT 单位；或空军点数 > 该格驻留容量）
 * → 字符串 hex id 数组（客户端红框；初设“完成”按钮据此把关）。
 * nations=null 全图；否则仅检查含这些国家实体（地面/空军/基地）的格——
 * 初设按环节把关：本国格与他国格不重叠，已过环节由各自完成时保证。 */
function overflow_hexes(nations) {
  const inSet = n => !nations || nations.indexOf(n) >= 0
  const touched = {}
  for_each_unit_on_map(u => {
    if (inSet(unit_nation[u]))
      touched[unit_hex(u)] = 1
  })
  for (const a of game.air)
    if (!a.dead && air_on_map(a) && inSet(a.nation))
      touched[a.hex] = 1
  for (const b of (game.airbases || []))
    if (inSet(b.nation))
      touched[b.hex] = 1
  for (const n of (game.naval || []))
    if (!n.box && inSet(n.nation))
      touched[n.hex] = 1
  const out = []
  for (const key in touched) {
    const x = Number(key)
    if (hex_stack_count(x) > STACK_LIMIT || air_points_in_hex(x) > hex_air_capacity(x) ||
      (hex_port[x] && naval_cf_in_hex(x) > NAVAL_PORT_CAP))
      out.push(hex_to_id(x))
  }
  return out
}

/* 当前初设环节的国家范围（不在初设期返回 null=全图） */
function setup_scope() {
  const st = RS08_STAGES[game.setup_step]
  return (game.setup_step != null && st) ? st.scope : null
}

/* 空军消灭入口（战斗/断供系统 M2 接入后调用）：
 *   starved=0（有补给）→ 移除实例，战力即时回到可建造上限；
 *   starved=1（无补给）→ 保留 dead 记录进“孤立算子区”：
 *     同回合制造双倍费用，过了该侧下一玩家回合自动释放回上限。 */
function eliminate_air(a, starved) {
  const i = game.air.indexOf(a)
  if (i < 0)
    return
  if (starved) {
    a.hex = 0
    a.dead = 1
    a.starved = 1
  } else {
    game.air.splice(i, 1)
    if (game.air_sel === i)
      game.air_sel = -1
    else if (game.air_sel > i)
      game.air_sel--
  }
}

// 30.262 欧洲非首都目标。地图仅为部分城市填写了 hex_supply_part。
const LIMITED_OBJECTIVES = new Set(["Breslau", "Cologne", "Essen", "Leipzig", "Genoa",
  "Milan", "Birmingham", "Manchester", "Lyon", "Marseille"])

// 陆路查询使用地图国籍和当前驻军近似控制权。海运和地图盒在后续接入。
function trace_land_supply(side, nation = null) {
  const faction = faction_of_side(side)
  const level = new Uint8Array(TOTAL_HEXES)
  const controlled = new Set()
  const zoc = new Map()
  const source = new Map()
  const queues = [[], [], []]
  for (const x of all_hexes) {
    if (x < 1 || !is_ground_hex(x)) continue
    if (construction_rules() && nation && !friendly_control(nation, x)) continue
    const garrison = units_in_hex(x)
    if (has_enemy_unit(x, faction)) continue
    const home = side_of_nation(controller_of(x))
    if (faction_of_side(home) !== faction &&
        (foundation() || !garrison.some(u => unit_faction(u) === faction && !unit_partisan[u]))) continue
    controlled.add(x)
    if (home !== side) continue
    if (foundation() && controller_of(x) !== setup_nation_of(x)) continue
    const full = hex_supply_inf[x] || (side === AS && hex_nation[x] === 'ru' && hex_capital[x]) ||
      (construction_rules() && nation === "pl" && setup_nation_of(x) === "pl" && hex_city_name[x] === "Warsaw")
    const limited = hex_supply_part[x] || hex_supply_minor[x] || LIMITED_OBJECTIVES.has(hex_city_name[x])
    const strength = full ? 2 : limited ? 1 : 0
    if (strength) {
      source.set(x, strength)
      queues[strength].push(x)
      level[x] = strength
    }
  }
  function enemy_armor(x) {
    if (!zoc.has(x)) {
      const armor = []
      if (!hex_fort[x]) {
        for (let d = 0; d < 6; d++) {
          for (const u of units_in_hex(getNeighbor(x, d)))
            if (unit_faction(u) === enemy_faction(faction) && is_armor(u)) armor.push(u)
        }
      }
      zoc.set(x, armor)
    }
    return zoc.get(x)
  }
  for (const strength of [2, 1]) {
    const queue = queues[strength]
    for (let i = 0; i < queue.length; i++) {
      const from = queue[i]
      const covering = enemy_armor(from)
      // 受控区可以是路径终点；只有该等级的补给源自身可以从受控区出发。
      if (covering.length && source.get(from) !== strength) continue
      for (let d = 0; d < 6; d++) {
        const to = getNeighbor(from, d)
        if (!controlled.has(to) || level[to] >= strength || land_edge_blocked(from, to)) continue
        if (covering.length && enemy_armor(to).some(u => covering.includes(u))) continue
        level[to] = strength
        queue.push(to)
      }
    }
  }
  return level
}

function build_view_units(current) {
  const side = acting_side()
  const land = [AX, AW, AS].includes(side) ? trace_land_supply(side) : null
  const out = []
  for (let u = 0; u < unit_count; u++) {
    const dead = is_unit_dead(u)
    const h = unit_hex(u)
    if (h === 0 && !dead && game.gavail && !game.gavail[u])
      continue   /* 剧本未解锁的地面算子（增援/生产未到位）不进兵力池视图 */
    out.push({
      id:         unit_id(u),
      nation:     unit_nation[u],
      type:       unit_type[u],
      label:      unit_name[u],
      level:      unit_steps(u),          // 当前步数（损步角标数据源）
      level_max:  unit_max_steps[u],      // 最大步数
      attack:     unit_attack[u],         // 战力（算子面 x 步数）
      level_min:  0,
      speed:      unit_speed[u],
      disrupted:  is_unit_disrupted(u),
      moved:      set_has(game.moved, u),
      entry:      u + 1,
      unit_class: unit_class[u] === 1 ? "ground" : "replacement",
      fixed_face: unit_appearance[u] + ".png",
      grid:       !dead && game.ground_boxes?.[u] ? "BOX:" + game.ground_boxes[u] : (!dead && h >= 1 && is_map_hex(h)) ? hex_to_id(h) : null,
      hidden:     false,                 // ★ AWAW：B 类单位永不隐藏
      destroyed:  dead,                  // ★ 阵亡：留在兵力池等待花 BRP 重建
      starved:    dead && is_unit_starved(u),   // ★ 无补给消灭小区
      land_supply: land && !dead && h > 0 && unit_side(u) === side
        ? (unit_partisan[u] ? "exempt" : ["none", "partial", "full"][construction_rules() && unit_nation[u] === "pl" ? trace_land_supply(side, "pl")[h] : land[h]]) : null,
      restriction: deployment_rules() ? (game.ground_boxes?.[u] === "eth" ? "埃塞俄比亚驻军；盒间调动尚未开放" : awawDeployment.garrisons[unit_appearance[u]]?.label || (unit_nation[u] === "pl" ? "波兰部队不得离开本国" : null)) : null,
      rebuild_cost: dead ? rebuild_cost(u) : 0,
    })
  }
  /* A 类可变战力算子（当前：德国空军）。战力=cf，合并/拆分/重建在服务端。 */
  for (const a of game.air) {
    const def = air_def(a.code, a.nation)
    out.push({
      id:         a.id,
      nation:     a.nation,
      type:       def ? def.cn : a.code,
      type_code:  a.code,
      label:      (def ? def.cn : a.code) + " " + a.cf,
      level:      a.cf,                 // 当前战力
      level_max:  air_cf_cap(a.code, a.nation),  // 合并上限（运输机=1）
      level_min:  1,
      attack:     a.cf,
      speed:      def ? def.speed : 0,
      disrupted:  false,
      moved:      !!a.moved,
      entry:      parseInt(a.id.substring(1), 10),
      unit_class: "air",
      fixed_face: def ? def.file : (a.nation + "_" + a.code + ".png"),
      /* 展示类标记（第 9 轮）：strategic=只显战力；embedded=底图自带数字 */
      strategic:    def ? def.strategic || 0 : 0,
      embedded:     def ? def.embedded || 0 : 0,
      grid:       !a.dead && a.box ? "BOX:" + a.box : air_on_map(a) ? hex_to_id(a.hex) : null,
      hidden:     false,
      destroyed:  !!a.dead,
      starved:    !!(a.dead && a.starved),
      rebuild_cost: a.dead ? air_rebuild_cost(a) : 0,
    })
  }
  /* 海军 A 类实体（第 11 轮）：grid = 港口 hex id 或 "BOX:<盒id>"；
   * nav_kind/cf_pos/embedded 驱动客户端面合成（战力上半/下半居中、DD/CA+数字、原图）。 */
  for (const n of (game.naval || [])) {
    const def = n.opening_tf ? null : naval_counter_def(n)
    out.push({
      id:         n.id,
      nation:     n.nation,
      type:       n.opening_tf ? "舰队" : (def ? def.cn : n.code),
      type_code:  n.code,
      label:      (n.opening_tf?.name || def?.ship || def?.cn || n.code) + " " + n.cf +
        (n.opening_tf ? " · " + (n.box ? (BOX_CN[n.box] || n.box) : (hex_city_name[n.hex] || hex_name[n.hex])) : ""),
      task_force: n.opening_tf ? true : undefined,
      fleet_factors: n.opening_tf ? { ...n.opening_tf.factors } : undefined,
      tf_ships: n.opening_tf ? n.opening_tf.ships || [] : undefined,
      tf_cruiser: n.opening_tf ? n.opening_tf.cruiser || 0 : undefined,
      tf_destroyer: n.opening_tf ? n.opening_tf.destroyer || 0 : undefined,
      level:      n.cf,
      level_max:  n.opening_tf ? n.cf : (def?.cf_max || NAVAL_PRODUCE_MAX),
      level_min:  1,
      attack:     n.cf,
      speed:      0,
      disrupted:  false,
      moved:      !!n.moved,
      entry:      parseInt(String(n.id).substring(1), 10),
      unit_class: "naval",
      fixed_face: n.opening_tf ? `${n.nation}_tf${n.opening_tf.face || OPENING_TF_FACE_NUMBER[n.opening_tf.id] || 1}.png` :
        (def?.file || (n.nation + "_" + n.code + ".png")),
      nav_kind:   def ? def.nav_kind : null,
      cf_pos:     def ? def.cf_pos : null,
      embedded:   def ? def.embedded || 0 : 0,
      /* 21.31/21.34：翻面状态（新造舰当回合不能用，本回合的换港也不可选）。 */
      inverted:   !!n.inverted,
      inverted_note: naval_inversion_note(n) || undefined,
      grid:       n.box ? "BOX:" + n.box : hex_to_id(n.patrol_hex ?? n.hex),
      hidden:     false,
      destroyed:  false,
      starved:    false,
      rebuild_cost: 0,
    })
  }
  /* 空军基地算子（18.14）：设施实体，不参与堆叠计数与战斗，只提供驻留容量 */
  for (const b of (game.airbases || [])) {
    const d = air_def('airb', b.nation)
    out.push({
      id:         b.id,
      nation:     b.nation,
      type:       '空军基地',
      type_code:  'airb',
      label:      '空军基地',
      level:      0,
      level_max:  0,
      level_min:  0,
      attack:     0,
      speed:      0,
      disrupted:  false,
      moved:      false,
      entry:      parseInt(b.id.substring(1), 10),
      unit_class: 'facility',
      fixed_face: d ? d.file : (b.nation + "_airb.png"),
      grid:       is_map_hex(b.hex) ? hex_to_id(b.hex) : null,
      hidden:     false,
      destroyed:  false,
      starved:    false,
      rebuild_cost: 0,
    })
  }
  return out
}

function log_land_supply(checkpoint) {
  const side = acting_side()
  const reach = trace_land_supply(side)
  const counts = [0, 0, 0]
  for_each_unit_on_map(u => {
    if (unit_side(u) === side && !unit_partisan[u]) counts[reach[unit_hex(u)]]++
  })
  log(`${side} ${checkpoint}陆路补给：完整 ${counts[2]}，有限 ${counts[1]}，无陆路 ${counts[0]}（未计海运）。`)
}

const PHASE_OF_STATE = {
    'declaration':      'declaration',
    'setup':            'setup',
    'setup_destination': 'setup',
    'minor_rebuild_place': 'construction',
    'deploy':           'deploy',
	'move':             'movement',
    'move_destination': 'movement',
    'place_destination': 'movement',
    'build_place':        'movement',
    'naval_destination': 'movement',
    'patrol_destination': 'movement',
    'air_destination':  'movement',
    'combat':           'combat',
    'battle':           'combat',
    'exploit':          'combat',
    'attrition':        'combat',
    'post_combat':      'post_combat',
    'construction':     'construction',
    'redeployment':     'redeployment',
    'game_over':        'game_over',
}

// ============================================================
// 迭代器
// ============================================================

function for_each_unit_on_map(fn) {
  for (let u = 0; u < unit_count; u++)
    if (is_map_hex(unit_hex(u)))
      fn(u)
}

/* 以下 *_in_hex / has_* 的参数均为“阵营”（AX/AL），不是玩家侧。
 * 中立单位不参与战斗判定。均走格索引，O(堆叠数)。 */
function for_each_friendly_unit_in_hex(x, faction, fn) {
  for (const u of units_in_hex(x))
    if (unit_faction(u) === faction)
      fn(u)
}

function for_each_enemy_unit_in_hex(x, faction, fn) {
  for (const u of units_in_hex(x)) {
    const f = unit_faction(u)
    if (f !== faction && f !== 'NEUTRAL')
      fn(u)
  }
}

function has_friendly_unit(x, faction) {
  for (const u of units_in_hex(x))
    if (unit_faction(u) === faction)
      return true
  return false
}

function has_enemy_unit(x, faction) {
  for (const u of units_in_hex(x)) {
    const f = unit_faction(u)
    if (f !== faction && f !== 'NEUTRAL')
      return true
  }
  return false
}

// ============================================================
// 战斗辅助
// ============================================================

/* ---------- 单位类别（供 13.51 overrun、13.4D ZOC、15.33 DM 判定） ----------
 * unit_class（unit.csv）：1 = 常规地面（步兵/装甲/机械化），0 = 特化/补充兵。
 * unit_type：inf 步兵 / mech 机械化 / tank 装甲 / sp 特化 / par 空降 /
 *            rep 补充兵 / mc 突击·陆战·Chindit。 */

/* 装甲或机械化步兵：13.51 overrun 与 13.4D ZOC 的主体 */
function is_armor_or_mech(u) {
  const t = unit_type[u]
  return t === "tank" || t === "mech"
}

/* 装甲（13.52：overrun 至少一枚须为装甲） */
function is_armor(u) {
  return unit_type[u] === "tank"
}

/* 特化单位（15.33A/15.32H：空降/陆战/突击/Chindit） */
function is_specialized(u) {
  const t = unit_type[u]
  return t === "par" || t === "mc" || t === "sp"
}

/* 15.33A/C 适用对象：步兵 / 补充兵 / 游击队 */
function is_infantry_like(u) {
  const t = unit_type[u]
  return t === "inf" || t === "rep"
}

function is_partisan(u) {
  return unit_class[u] === 2 || unit_partisan[u] === 1
}

/* 官方 15.31：攻方强度 = 印刷战力（不乘步数）。
 * 15.41：守方同格单位战力合计后一并计算。
 * 减员（lost_steps）在 AWAW 中不是地面战斗机制——单位整枚按面值作战，
 * 故此前 `unit_attack[u] * unit_steps(u)` 的「半战力单位」已移除。 */
function unit_combat_strength(u) {
  if (is_unit_dead(u))
    return 0
  if (!is_map_hex(unit_hex(u)) && unit_hex(u) !== 0)
    return 0
  return unit_attack[u] || 0
}

function hex_combat_strength(x, faction) {
  let n = 0
  for_each_friendly_unit_in_hex(x, faction, u => {
    n += unit_combat_strength(u)
  })
  return n
}

// ============================================================
// 地面移动（官方 13.4 / 13.41–13.47）
// ============================================================

/* 13.4F：调遣/机动（moved）与剩余移动力的存放。
 * 每个单位在移动阶段有一个「本回合剩余 MP」；用 game.mp[u] 记录，
 * 回合开始重置。13.42：MP 不可转移、不可跨回合累积。 */
function mp_reset() {
  game.mp = {}
}
function unit_mp_left(u) {
  if (!game.mp)
    mp_reset()
  const k = String(u)
  if (!(k in game.mp))
    game.mp[k] = unit_move_factor(u)
  return game.mp[k]
}
function set_unit_mp_left(u, v) {
  if (!game.mp)
    mp_reset()
  game.mp[String(u)] = v
}

/* 13.41：移动力上限 = 单位的移动因子（unit_speed）。
 * 13.4F：半补给（partially supplied）的装甲/机械化降至 3（欧洲）/2（太平洋）。
 * 33.61C 陆军石油效果会剥夺装甲的机械化成分（M2b 接入）。 */
function unit_move_factor(u) {
  let mf = unit_speed[u] || 1
  if (is_armor_or_mech(u) && is_unit_starved(u))
    mf = Math.min(mf, T.MP_PARTIAL_SUPPLY_MECH_EU)
  return mf
}

/* 13.4B/C：进入某格的移动力消耗（不含 ZOC 与 overrun 的额外耗费） */
function hex_move_cost(to) {
  let c = T.MP_CLEAR
  const lf = hex_landform[to]
  if (lf === 2 || lf === 3 || lf === 4)   /* 森林 / 山地 / 沼泽 */
    c += T.MP_ROUGH_EXTRA
  return c
}

/* 13.4D：某格是否处于敌对装甲的 ZOC。
 * ZOC 只由装甲单位产生（机械化步兵**不**产生 ZOC），且只覆盖相邻格。 */
function in_enemy_armor_zoc(x, faction) {
  for (let d = 0; d < 6; d++) {
    const n = getNeighbor(x, d)
    if (n < 0 || !is_map_hex(n))
      continue
    /* 13.4D：ZOC 不受格边阻挡影响（有 ZOC 即有额外耗费） */
    let found = false
    for_each_friendly_unit_in_hex(n, enemy_faction(faction), u => {
      if (is_armor(u) && !is_unit_dead(u))
        found = true
    })
    if (found)
      return true
  }
  return false
}

/* 13.4D：从 from 走到 to 的 ZOC 额外耗费。
 * 官方原文触发条件有两个，任一满足即 +2（欧洲）/+1（太平洋）：
 *   (a) leave a hex in the ZoC of a hostile armor unit        —— 离开 ZOC 格
 *   (b) or to move from one such hex to another               —— 在两个 ZOC 格之间移动
 * 注意「进入 ZOC 无额外耗费」：(b) 要求 **from 与 to 都在 ZOC 内**，
 * 只进入一个 ZOC 格（from 不在 ZOC）不收费。
 * 两个条件同时满足时**只收一次**（规则给的是单一 +2，不是叠加）。
 * 注意：参数 faction 是**阵营**（AX/AL），不是侧码（AX/AW/AS）——见 unit_faction()。 */
function zoc_move_cost(from, to, faction) {
  if (!in_enemy_armor_zoc(from, faction))
    return 0                       /* from 不在 ZOC：不论 to 如何，都不触发 (a)/(b) */
  return T.MP_ZOC_EUROPE
}

/* 进入某格的总耗费（13.4B/C + 13.4D） */
function move_cost_into(u, from, to) {
  return hex_move_cost(to) + zoc_move_cost(from, to, unit_faction(u))
}

/* 13.56：已经发生过 overrun 的格，其他单位进入时**不再付** 13.4E 的额外耗费。
 * （该额外耗费只在「执行 overrun」时对发起方收取。） */
function was_overrun(x) {
  return (game.overran || []).indexOf(hex_to_id(x)) >= 0
}

/* 13.531：失败的 overrun —— 该格本移动阶段不得再次尝试，
 * 且失败单位被记录（其在随后战斗阶段必须正常进攻）。 */
function overrun_blocked(x) {
  return (game.overrun_failed_hexes || []).indexOf(hex_to_id(x)) >= 0
}
function mark_overrun_failed(x, units) {
  game.overrun_failed_hexes = game.overrun_failed_hexes || []
  if (overrun_blocked(x) === false)
    game.overrun_failed_hexes.push(hex_to_id(x))
  game.overrun_failed = game.overrun_failed || []
  for (const u of (units || []))
    if (!game.overrun_failed.some(o => o.unit === u))
      game.overrun_failed.push({ unit: u, hex: hex_to_id(x) })
}

/* 13.4/13.42/13.46/13.47 的合法性判定 + 移动力是否足够。
 * 返回 { ok, cost, reason }。 */
function can_move_to(u, to, opts) {
  opts = opts || {}
  const from = unit_hex(u)
  /* 注意：此处必须是**阵营**（AX/AL），has_enemy_unit/unit_faction 用阵营比较；
   * 早前误传 unit_side() 的侧码（AW/AS）会导致 enemy_faction 落回 AX，
   * 使德军把自己的阵营当作敌方 → 13.46 敌占据格判定失效。 */
  const faction = unit_faction(u)

  if (!is_map_hex(to) || !is_ground_hex(to))
    return { ok: false, reason: "not_ground" }
  if (!may_enter(unit_nation[u], to)) return { ok: false, reason: "neutral_or_no_access" }
  if (!ground_region_allowed(u, to)) return { ok: false, reason: "national_deployment_restriction" }
  let adjacent = false
  for (let dir = 0; dir < 6; dir++)
    if (getNeighbor(from, dir) === to) adjacent = true
  if (!adjacent) return { ok: false, reason: "not_adjacent" }
  if (land_edge_blocked(from, to))
    return { ok: false, reason: "hexside_blocked" }      /* 13.43 */
  /* 13.46：不得进入敌方占据格（overrun 例外，由 overrun 分支单独处理） */
  if (has_enemy_unit(to, faction) && !opts.overrun)
    return { ok: false, reason: "occupied" }
  /* 13.41A：无补给单位不得移动 */
  if (is_unit_starved(u))
    return { ok: false, reason: "unsupplied" }

  const cost = move_cost_into(u, from, to) + (opts.overrun ? T.MP_OVERRUN_EXTRA : 0)
  const left = unit_mp_left(u)
  if (!opts.overrun && cost >= left && hex_stack_count(to) >= STACK_LIMIT)
    return { ok: false, reason: "overstack_at_end" }
  if (cost > left) {
    /* 13.411：有补给单位总能走至少一格（无视地形/ZOC/天气/石油），
     * 但不适用于 overrun，也不允许进入不合法格。
     * 判据是「本阶段尚未移动过」——而非「剩余 MP 恰好等于满值」：
     * 后者在单位走过一格后又恰好剩余满值时会误判。 */
    const firstStep = !is_unit_moved(u) && !(game.overrun_failed || []).some(o => o.unit === u)
    if (T.MP_ALWAYS_ONE_HEX && firstStep && !opts.overrun && !opts.via)
      return { ok: true, cost: left, reason: "always_one_hex" }
    return { ok: false, reason: "no_mp", cost: cost, left: left }
  }
  return { ok: true, cost: cost }
}

/* 12.22A：移动途中不受堆叠限制；只有**停下**时才检查。
 * 因此中途格不校验堆叠，终点在结束移动时校验。 */
function stacking_ok_while_moving(to) {
  if (!T.STACKING_APPLIES_WHILE_MOVING)
    return true
  return hex_stack_count(to) < STACK_LIMIT
}

/* 13.52：两枚装甲/机械化可以**从不同格**合力 overrun（13.521）。
 * 这里返回当前选中单位可与之配对的候选第二枚（同阵营、装甲/机械化、
 * 与该格相邻、且仍有 MP 支付 overrun 额外耗费）。 */
function overrun_partners(u, to) {
  const out = []
  if (!is_armor_or_mech(u))
    return out
  const faction = unit_faction(u)
  for (let d = 0; d < 6; d++) {
    const n = getNeighbor(to, d)
    if (n < 0 || !is_map_hex(n))
      continue
    for_each_friendly_unit_in_hex(n, faction, v => {
      if (v === u || is_unit_dead(v))
        return
      if (!is_armor_or_mech(v))
        return
      const cost = move_cost_into(v, unit_hex(v), to) + T.MP_OVERRUN_EXTRA
      if (cost > unit_mp_left(v))
        return
      out.push({ hex: n, unit: v })
    })
  }
  /* 同格内的另一枚也算（13.521 允许同格出发） */
  for_each_friendly_unit_in_hex(unit_hex(u), faction, v => {
    if (v === u || is_unit_dead(v) || !is_armor_or_mech(v))
      return
    const cost = move_cost_into(v, unit_hex(v), to) + T.MP_OVERRUN_EXTRA
    if (cost > unit_mp_left(v))
      return
    if (!out.some(o => o.unit === v))
      out.push({ hex: unit_hex(v), unit: v })
  })
  return out
}

// ============================================================
// Overrun（官方 13.5）
// ============================================================

/* 13.51/13.52：能否以 u 为「第二枚」对 to 发动 overrun。
 *  - 只能由装甲/机械化执行
 *  - 最多两枚，且至少一枚是装甲
 *  - 两枚都必须具备可用的机械化成分
 *  - 战力比须 ≥ 6:1
 *  - 每枚额外 1 MP
 * 返回 { ok, reason, odds, defenders } */
function overrun_check(hexes_to_units, to) {
  const units = []
  for (const list of hexes_to_units)
    for (const u of list)
      if (!is_unit_dead(u) && unit_hex(u) >= 0)
        units.push(u)

  if (units.length === 0 || units.length > T.OVERRUN_MAX_UNITS)
    return { ok: false, reason: "too_many" }
  /* 13.531：本移动阶段该格已经历一次失败 overrun → 禁止第二次尝试 */
  if (overrun_blocked(to))
    return { ok: false, reason: "already_failed" }
  if (!units.every(is_armor_or_mech))
    return { ok: false, reason: "not_mech" }
  if (!units.some(is_armor))
    return { ok: false, reason: "no_armor" }

  const faction = unit_faction(units[0])
  const foe = enemy_faction(faction)
  const atk = units.reduce((s, u) => s + unit_combat_strength(u), 0)
  const ctx = build_dm_context(to, units.map(u => ({ hex: unit_hex(u) })), {})
  const def = defender_strength(to, foe, ctx)
  if (def <= 0)
    return { ok: false, reason: "no_defender" }
  const odds = atk / def
  if (odds + 1e-9 < T.OVERRUN_MIN_ODDS)
    return { ok: false, reason: "odds", odds: odds, need: T.OVERRUN_MIN_ODDS }

  /* 13.52：每枚须有足够 MP（含 +1 overrun 额外耗费） */
  for (const u of units) {
    const cost = move_cost_into(u, unit_hex(u), to) + T.MP_OVERRUN_EXTRA
    if (cost > unit_mp_left(u))
      return { ok: false, reason: "no_mp", unit: u, cost: cost, left: unit_mp_left(u) }
  }
  return { ok: true, odds: odds, units: units, atk: atk, def: def }
}

// ============================================================
// 回合流程
// ============================================================

function acting_side() {
  return game.active === 'Solo' ? game.phasing : game.active
}

function set_active_player(side) {
  game.active = game.solo ? 'Solo' : side
}

function settle_regions(phase) {
  if (!game.annual?.regions) return
  const ground = []
  for (let u = 0; u < unit_count; u++) {
    if (awaw.side(unit_nation[u]) === AX && unit_hex(u) > 0 && !is_unit_dead(u))
      ground.push(hex_nation[unit_hex(u)])
  }
  annualEvents.check(game, phase, ground)
  for (const r of annualRegions.settle(game, TURNS[game.turn].season, phase, change_brp))
    log(r.nation + " 地区调账 " + r.delta + " BRP · " + r.items.map(e => e.label + " " + e.cause).join("、"))
}

function goto_turn_start() {
    set_active_player(game.phasing)
    declarations.start(game)
    annual.start(game, roll_die)
    settle_regions("start")
    naval_repairs_sweep()                    /* 27.721：新回合结算到期的修理 */
    if (game.phasing === AW) awawTransports.beginTurn(game)
    for (const nation of awawMobilization.due(game, game.phasing)) {
      const spec = awawMobilization.specs[nation]
      game.national_brp_base[nation] += spec.brp
      change_brp(nation, spec.brp, "mobilization")
      game.awaw_mobilization.events[nation] = { turn: game.turn, baseAdded: spec.brp,
        transaction: game.transaction_seq }
      awawMobilization.begin(game, nation)
      log(`${nation} 1939 秋动员，余额与基值各增加 ${spec.brp} BRP。`)
    }
    if (construction_rules()) {
      game.construction_control = Object.fromEntries(all_hexes.filter(is_ground_hex).map(x => [x, controller_of(x)]))
      if (game.phasing === AW) game.minor_built = {}
    }
    if (foundation()) {
      for (const n of Object.keys(game.national_brp))
        if (side_of_nation(n) === game.phasing || (game.phasing === AW && side_of_nation(n) === AS)) game.construction_spent[n] = 0
    }
    if (game.a3r_naval_sr) {
      if (game.sr_ledger) game.sr_ledger = {}
      game.air_sr_done = []
      game.air_sr_groups = {}
      game.naval_sr_groups = {}
      for (const n of ["de", "it", "fr", "ru", "uk", "us"])
        if (side_of_nation(n) === game.phasing) game.sr_used[n] = 0
    }
    if (game.allied_phases && game.phasing === AW) {
      game.allied_context = { AW: {}, AS: {} }
      for (const key of ALLIED_CONTEXT_KEYS) game[key] = key === "post_combat_supply" ? null : []
      for (const n of ["uk", "fr", "ru", "us"]) game.sr_used[n] = 0
    }
    log_h1(turnName(game.turn) + " — " + acting_side())
    game.moved = []
    game.fired = []
    game.attacked = []
    /* 13.42：移动力不可跨回合累积 → 每玩家回合重置 */
    mp_reset()
    game.overran = []
    game.overrun_failed = []          /* 13.531 */
    game.overrun_failed_hexes = []    /* 13.531 */
    game.undo = []        // 撤回不跨玩家回合
    game.selected = -1
    game.pool_sel = -1
    game.air_sel = -1
    /* 断供小区转普通兵力池：到了该侧的下一个玩家回合，
     * 这些算子重建不再需要双倍费用。 */
    let flushed = 0
    for (let u = 0; u < unit_count; u++)
      if ((unit_side(u) === game.phasing || (game.allied_phases && game.phasing === AW && unit_side(u) === AS)) && is_unit_dead(u) && is_unit_starved(u)) {
        game.units[u] &= ~UNIT_STARVED_MASK
        flushed++
      }
    /* 孤立算子区 → 释放：空军无补给消灭满一轮后移除实例，
     * 战力自动回可建造上限（AWAW：孤立区只是暂存，不占上限）。 */
    for (let i = game.air.length - 1; i >= 0; i--)
      if ((side_of_nation(game.air[i].nation) === game.phasing || (game.allied_phases && game.phasing === AW && side_of_nation(game.air[i].nation) === AS)) && game.air[i].dead && game.air[i].starved) {
        game.air.splice(i, 1)
        flushed++
      }
    if (flushed > 0)
      log(`${flushed} 个无补给消灭的算子转出孤立区（地面恢复常规重建费，空军战力释放回可建造上限）。`)
    for (const n of game.naval || []) n.moved = 0
    game.naval_sel = null
    /* 21.71/21.72B：本方玩家回合开始时解翻面（新造舰按 21.72C/27.82B 的时点）。 */
    naval_uninvert_turn()
    /* 空军重置移动标记 */
    for (const a of game.air)
      a.moved = 0
    /* 部署转位标记过期：上一回合从池部署的算子，本回合起走正常移动规则 */
    game.placed = {}
    for (const a of game.air)
      a.placed = 0
    /* TODO: 外交 → 石油/BRP → 宣战 → 自愿消灭（M1+ 占位阶段补齐） */
    if (game.awaw_mobilization?.pending) {
      game.state = "mobilization_pool"
      game.segment = "mobilization"
      return
    }
    goto_move_phase()
}

/* ---------- 初设环节驱动（RS08 顺序：波兰(AW代布)→轴心→西盟→苏联） ----------
 * 初设整体先于正式回合：各环节清撤回栈，完成后进入下一环节；
 * 全部完成后 turn 0 以正常移动阶段开始（AX 先行）。 */
function setup_stage_begin() {
  const st = RS08_STAGES[game.setup_step]
  set_active_player(st.actor)
  game.phasing = st.actor
  game.undo = []
  game.selected = -1
  game.pool_sel = -1
  game.air_sel = -1
  game.place_sel = null
  game.state = 'setup'
  log_h1(`初始配置 ${game.setup_step + 1}/${RS08_STAGES.length}：${st.label} — 由 ${st.actor} 玩家布置`)
}

function setup_stage_advance() {
  game.setup_step++
  if (game.setup_step < RS08_STAGES.length) {
    setup_stage_begin()
    return
  }
  game.phasing = AX
  goto_turn_start()
}

function goto_move_phase() {
  game.state = 'move'
  if (game.sequence) {
    game.segment = "air"
    if (foundation()) log(game.annual?.regions
      ? "年度分配、地区收益和增长用油已启用。科研判定、外交掷骰和石油运输仍待接入。"
      : "基础流程：研究、外交、宣战和石油尚未接入，保留当前国家状态。")
    else {
      if (game.phasing === AX) log("本季研究：基础剧本无研究分配。")
      log("外交、宣战：基础剧本沿用当前阵营关系。")
    }
  }
  else log_land_supply("移动开始时")
}

function goto_combat_phase() {
  if (allied_stage_handoff()) return
  push_undo()
  game.selected = -1
  game.air_sel = -1
  game.place_sel = null
  game.attacked = []
  game.state = 'combat'
  log_h3(acting_side() + " 完成移动，进入战斗阶段。")
}

// Shared Allied stages, serialized AW then AS for the existing three-seat UI.
// Unit movement/combat history is shared; logistics snapshots belong to a seat.
const ALLIED_CONTEXT_KEYS = ["post_combat_supply", "relay_ports", "redeployed", "nr_done", "sr_units"]
function allied_stage_handoff(final = false) {
  if (!game.allied_phases || ![AW, AS].includes(game.phasing)) return false
  game.allied_context ||= { AW: {}, AS: {} }
  const from = game.phasing
  for (const key of ALLIED_CONTEXT_KEYS) game.allied_context[from][key] = game[key]
  if (from === AS && final) return false
  const to = from === AW ? AS : AW
  game.phasing = to
  set_active_player(to)
  for (const key of ALLIED_CONTEXT_KEYS)
    game[key] = game.allied_context[to][key] ?? (key === "post_combat_supply" ? null : [])
  if (game.state === "combat" && from === AS) {
    // Both sides have now finished combat: freeze supply from the final map.
    for (const side of [AW, AS]) game.allied_context[side].post_combat_supply = Array.from(trace_land_supply(side))
    game.post_combat_supply = game.allied_context[AW].post_combat_supply
  }
  game.selected = -1
  game.air_sel = -1
  game.naval_sel = null
  game.pool_sel = -1
  game.place_sel = null
  clear_undo()
  log_h3(from === AW ? "盟军共享阶段：交由苏联完成本阶段" : "盟军双方完成本阶段")
  return from === AW
}

function next_player_turn() {
  if (game.initiative) {
    const order = game.allied_phases
      ? (game.initiative.first === "AX" ? [AX, AW] : [AW, AX])
      : (game.initiative.first === "AX" ? [AX, AW, AS] : [AW, AS, AX])
    const position = order.indexOf(game.allied_phases && game.phasing === AS ? AW : game.phasing)
    if (position < order.length - 1) return { side: order[position + 1], turn: game.turn }
    if (game.turn + 1 >= TURN_COUNT) return null
    const next = profiles.a3rInitiative(game.national_brp, game.war_entry,
      game.turn + 1, game.initiative.first)
    return { side: next.first === "AX" ? AX : AW, turn: game.turn + 1 }
  }
  if (game.phasing === AX) return { side: AW, turn: game.turn }
  if (game.phasing === AW && !foundation()) return { side: AS, turn: game.turn }
  if (game.turn + 1 >= TURN_COUNT) return null
  return { side: AX, turn: game.turn + 1 }
}

/* ============================================================
 * 23.131–23.134 / 23.144 AAF ↔ AAS 转换
 * ============================================================
 * 23.132：每枚 AAF 拆成一枚搜索 AAS、一枚掩护 AAS、一枚攻击 AAS（各一枚）。
 * 本引擎的 AAF 战力可在 1..5 之间（合并/拆分所致），因此按 23.132 的比例分配：
 * 先给每种类型 floor(cf/3)，余数依次给 攻击 > 搜索 > 掩护；这是对 3 战力 AAF 的精确实现，
 * 对非 3 战力 AAF 的近似（文档已写明，不假装是规则原文）。
 * 23.144：合并回 AAF 时继承翻面状态（任一 AAS 翻面 → AAF 翻面）。 */
const AAS_TYPES = ["aasa", "aass", "aasc"]     /* 攻击 / 搜索 / 掩护 */
/* 23.11 A–F：各活动允许的机种（逐条转写，未做插值）。 */
const AIR_ROLE_TABLE = {
  spot:            ["aass", "nas"],                    /* A 协助海军拦截 */
  search:          ["aass", "nas"],                    /* B 搜索 */
  cap:             ["nas"],                            /* C 战斗空中巡逻（须舰载） */
  cover:           ["aasc", "nas"],                    /* D 空中掩护 */
  strike_at_sea:   ["aasa", "nas", "kami"],            /* E 对海上舰艇 */
  strike_in_port:  ["aaf", "aasa", "aass", "aasc", "nas", "kami"],  /* F 对港内舰艇：AAF 与 NAS */
}
function air_role_allows(activity, code, opts) {
  const list = AIR_ROLE_TABLE[activity]
  if (!list) return false
  if (!list.includes(String(code))) return false
  if (activity === "cap" && opts && opts.carrierBased === false) return false
  return true
}

/* 23.133/23.152D：把参战 AAS 按原 AAF 合并回去（战损不够 3 枚时按剩余战力合并），并翻面。 */
/* 23.131A：本方某格可拆分的 AAF（陆基，未阵亡）。 */
function aaf_splittable(side, hex) {
  return (game.air || []).filter(a => !a.dead && String(a.code) === "aaf" &&
    side_of_nation(a.nation) === side && (hex == null || a.hex === Number(hex)))
}
/* 23.152D：本方在该格已拆开、可合并回去的 AAS 组（按 from_aaf 归组）。 */
function aas_merge_groups(side, hex) {
  const groups = new Map()
  for (const a of (game.air || [])) {
    if (a.dead || (a.cf || 0) <= 0) continue
    if (!AAS_TYPES.includes(String(a.code))) continue
    if (side_of_nation(a.nation) !== side) continue
    if (hex != null && a.hex !== Number(hex)) continue
    const key = String(a.from_aaf || a.nation)
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(a)
  }
  return [...groups.entries()].map(([key, list]) => ({
    key, nation: list[0].nation, hex: list[0].hex,
    ids: list.map(a => a.id), cf: list.reduce((n, a) => n + (a.cf || 0), 0),
  }))
}
function aas_recombine(ids) {
  const groups = new Map()
  for (const id of [].concat(ids || [])) {
    const a = (game.air || []).find(x => String(x.id) === String(id))
    if (!a || a.dead || (a.cf || 0) <= 0) continue
    const key = String(a.from_aaf || a.nation)
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(a)
  }
  const made = []
  for (const [, list] of groups) {
    const cf = list.reduce((n, a) => n + (a.cf || 0), 0)
    const nation = list[0].nation
    const hex = list[0].hex
    const aaf = make_air_counters("aaf", nation, cf, hex)[0]
    if (aaf) {
      aaf.inverted = 1
      game.air.push(aaf)
      made.push(aaf)
      log("23.152D：" + list.map(a => a.id).join("/") + " 合并回 AAF " + aaf.id +
        "（" + cf + " 战力" + (list.length < 3 ? "，不足 3 枚按剩余战力" : "") + "）并翻面。")
    }
    for (const a of list) { a.dead = true; a.cf = 0 }
  }
  return made
}

function aaf_to_aas(a) {
  if (!a || a.dead || String(a.code) !== "aaf") return null
  const cf = Math.max(0, a.cf || 0)
  const base = Math.floor(cf / 3)
  const rem = cf - base * 3
  const split = { aasa: base + (rem > 0 ? 1 : 0), aass: base + (rem > 1 ? 1 : 0), aasc: base }
  const made = []
  for (const code of AAS_TYPES) {
    const n = split[code]
    if (n <= 0) continue
    const c = make_air_counters(code, a.nation, n, a.hex)[0]
    if (!c) continue
    if (a.inverted) c.inverted = 1                  /* 23.144：继承翻面 */
    if (a.uninvert_after != null) c.uninvert_after = a.uninvert_after
    c.from_aaf = a.id
    game.air.push(c)
    made.push(c)
  }
  a.dead = true
  a.cf = 0
  log("23.131/23.132：" + a.id + "（AAF " + cf + " 战力）拆为 AAS " +
    made.map(c => c.code + " " + c.id + "×" + c.cf).join("、") + "。")
  return made
}
function aas_to_aaf(ids) {
  const list = (ids || []).map(id => (game.air || []).find(a => String(a.id) === String(id))).filter(Boolean)
  if (list.length !== 3) { log("23.133：合并回 AAF 需要恰好 3 枚 AAS。"); return null }
  const codes = new Set(list.map(a => String(a.code)))
  if (!AAS_TYPES.every(c => codes.has(c)) || codes.size !== 3) {
    log("23.133：合并回 AAF 需要一枚攻击、一枚搜索、一枚掩护 AAS。")
    return null
  }
  const nation = list[0].nation, hex = list[0].hex
  if (list.some(a => a.nation !== nation)) { log("23.133：只有同国籍的 AAS 才能合并。"); return null }
  if (list.some(a => a.hex !== hex)) { log("23.133：只有同格的 AAS 才能合并。"); return null }
  if (list.some(a => a.dead)) { log("23.133：已被击落的 AAS 不能参与合并。"); return null }
  const cf = list.reduce((n, a) => n + (a.cf || 0), 0)
  const inverted = list.some(a => a.inverted)      /* 23.144 */
  const uninvertAfter = list.reduce((v, a) => (a.uninvert_after == null ? v : Math.max(v == null ? 0 : v, a.uninvert_after)), null)
  const aaf = make_air_counters("aaf", nation, cf, hex)[0]
  if (!aaf) { log("23.133：AAF 战力超出该人型上限，无法合并。"); return null }
  if (inverted) aaf.inverted = 1
  if (uninvertAfter != null) aaf.uninvert_after = uninvertAfter
  game.air.push(aaf)
  for (const a of list) { a.dead = true; a.cf = 0 }
  log("23.133/23.144：AAS " + list.map(a => a.id).join("/") + " 合并为 AAF " + aaf.id +
    "（" + cf + " 战力" + (inverted ? "，继承翻面" : "") + "）。")
  return aaf
}

/* 18.72D/27.82A：已翻面的航空单位在重部署/调动后，仍要在对手玩家回合保持翻面。 */
function air_note_redeploy(a) {
  if (!a || !a.inverted) return a
  const side = side_of_nation(a.nation) || acting_side()
  const slot = (game.turn || 0) * 2 + (side === AX ? 0 : 1)
  a.uninvert_after = Math.max(a.uninvert_after || 0, slot + 2)
  game.air_redeployed = (game.air_redeployed || []).concat({ id: a.id, turn: game.turn, slot })
  log("18.72D：" + a.id + " 翻面状态下调动，下一个对手玩家回合仍保持翻面。")
  return a
}

/* 18.72C/27.82A：新造航空翻面，且要到本回合重部署阶段之后（下个本方回合末）才解翻面。 */
function air_mark_built(a) {
  if (!a) return a
  const side = acting_side()
  const slot = (game.turn || 0) * 2 + (side === AX ? 0 : 1)
  a.inverted = 1
  a.uninvert_after = slot + 2
  return a
}

/* 18.71–18.73：本方回合末解翻面陆基航空；18.72A 要求完整补给，18.73 的 SW/US 盒例外自动解。 */
function air_uninvert_own(when) {
  const side = acting_side()
  const slot = game.turn * 2 + (side === AX ? 0 : 1)
  const out = []
  for (const a of (game.air || [])) {
    if (a.dead || (!a.inverted && !a.inverted_sq)) continue
    if (side_of_nation(a.nation) !== side) continue
    const box = /box|sw/i.test(String(a.box || a.location || ""))
    if (!box) {
      if (a.uninvert_after != null && a.uninvert_after > slot) continue
      let sup = null
      try { sup = trace_land_supply(side, a.nation) } catch (e) { sup = null }
      const full = sup && a.hex != null ? sup[a.hex] === 2 : true
      if (!full) continue                       /* 18.72A */
    }
    a.inverted = 0
    delete a.inverted_sq
    out.push(a.id)
  }
  game.air_uninverted_last = { side, when, count: out.length, ids: out.slice(0, 40) }
  if (out.length) log("18.71：第 " + (game.turn + 1) + " 回合" + (when === "end" ? "末" : "初") +
    "解翻面 " + out.length + " 个陆基航空单位。")
  return out
}

// §35.32 只计冬末已经到期、仍未建造的战力。阵亡者不按双倍重建费估价。
function winter_inventory() {
  const costs = Object.fromEntries(Object.keys(awaw.opening).map(n => [n, 0]))
  const ground = new Set()
  for (const e of game.opening_inventory?.ground || [])
    if (!game.gavail[e.unit] && e.release_turn <= game.turn) ground.add(e.unit)
  for (let u = 0; u < unit_count; u++) if (game.gavail[u] && is_unit_dead(u)) ground.add(u)
  for (const u of ground) {
    const n = national_payer(unit_nation[u])
    if (n in costs) costs[n] += awaw.cost(unit_type[u], unit_attack[u])
  }
  for (const t of AIR_TYPES) {
    if (!t.producible || !(t.nation in costs)) continue
    const stats = air_cf_stats(t.code, t.nation)
    const missing = Math.max(0, air_pool_total(t) - stats.onmap - stats.inpool)
    costs[t.nation] += awaw.cost(t.code, missing)
  }
  return costs
}

function end_player_turn() {
  /* 21.71/21.72B：本方玩家回合结束（重部署之后、交给对手之前）解翻面。
   * 盟军共享阶段的 AW/AS 中间交接不算回合结束，这里只在本侧玩家回合真正结束时跑。 */
  naval_uninvert_own("end")
  air_uninvert_own("end")      /* 18.71：重部署之后解翻面 */
  /* 回合末自动跑一次空军勾稽（对比上一张 turn-end 快照），不平衡就用 ⚠ 记进日志。 */
  air_force_audit_turn_end()
  air_force_snapshot("turn-end")   /* 全量勾稽用的兵力快照（同回合同席位只拍一次） */
  declarations.end(game,war_io)
  annualEvents.check(game, "end")
  const next = next_player_turn()
  if (!next) return goto_game_over()
  if (game.initiative && next.turn !== game.turn) {
    game.initiative = profiles.a3rInitiative(game.national_brp, game.war_entry,
      next.turn, game.initiative.first)
    const i = game.initiative
    log(`新季先手：轴心 ${i.axis} BRP，盟军 ${i.allies} BRP；${i.first === "AX" ? "轴心" : "盟军"}先行${i.reason === "tie" ? "（同分沿用上季）" : ""}。`)
  }
  if (game.annual && game.phasing === AX && TURNS[game.turn].season === "Winter")
    game.annual.winterAxis = annualRegions.endAxisWinter(game)
  game.phasing = next.side
  air_uninvert_own("start")
  carrier_nas_uninvert_turn()
  if (foundation() && TURNS[next.turn].year !== TURNS[game.turn].year) {
    game.year_start_pending = TURNS[next.turn].year
    if (game.annual?.version === 1) {
      const control = Object.fromEntries(all_hexes.map(x => [x, controller_of(x)]))
      annual.freeze(game, game.year_start_pending, winter_inventory(), control)
      game.segment = "year_start"
      log(game.year_start_pending + " 年度结算，已冻结冬末余额、未建兵力与控制权。")
    } else log("旧存档缺少冬末快照，保留原年度入口。")
    game.turn = next.turn
    game.state = "year_start_pending"
    set_active_player(next.side)
    clear_undo()
    return
  }
  game.turn = next.turn
  goto_turn_start()
}

// ============================================================
// 部署阶段
// ============================================================
/* 单位堆叠数（不含池内 / 阵亡；M0 简化：不分专精单位） */
function hex_stack_count(x) {
  return units_in_hex(x).length
}

const STACK_LIMIT = 2          /* 官方 12.11A：每格 2 个地面单位（M1 细化专精/城市例外） */

/* 部署目标格：地图内 + 无敌军阵营单位。
 *   地面：陆格或海岸格（海岸既视为陆地）。堆叠上限 2（超置只在初设
 *         过程临时允许，完成时强制清超）。
 *   空军：须落在具备驻留容量的设施格（城市/港口，18.12：容量 = 设施数×15），
 *         且落格后该格点数不超过容量。air 为待部署算子（{cf, code} 或 null）。 */
function list_deploy_targets(is_air, air) {
  const faction = active_faction()
  const targets = []
  const nation = air?.nation || find_placed_entity(game.place_sel)?.nation || unit_nation[game.pool_sel]
  const sites = construction_rules() ? new Set(construction_sites(nation)) : null
  const supply = foundation() && game.sequence ? trace_land_supply(acting_side()) : null
  for (const x of all_hexes) {
    if (!is_map_hex(x))
      continue
    if (foundation()) {
      if (!nation || setup_nation_of(x) !== national_payer(nation) || !friendly_control(nation, x)) continue
      if (sites ? !sites.has(x) : supply && !supply[x]) continue
      if (!is_air && !ground_region_allowed(find_placed_entity(game.place_sel)?.ref ?? game.pool_sel, x)) continue
    }
    if (is_air) {
      const cap = hex_air_capacity(x)
      if (cap === 0)
        continue
      if (air && air_points_in_hex(x) + air.cf * air_ppcf(air.code, air.nation) > cap)
        continue
    } else {
      if (!is_ground_hex(x))
        continue
      if (hex_stack_count(x) >= STACK_LIMIT)
        continue
    }
    if (has_enemy_unit(x, faction))
      continue
    targets.push(x)
  }
  return targets
}

states.deploy = {
  inactive: "deploy",
  prompt() {
    const is_air = game.air_sel >= 0
    view.prompt = `${turnName(game.turn)} — ${acting_side()} 部署${is_air ? "空军" : "单位"}`
    view.pool_sel = is_air
      ? game.air[game.air_sel].id
      : (game.pool_sel >= 0 ? unit_id(game.pool_sel) : null)

    for (let x of list_deploy_targets(is_air, is_air ? game.air[game.air_sel] : null))
      gen_action('deploy', hex_to_id(x))

    gen_action('cancel_deploy')
    if (game.undo && game.undo.length > 0)
      gen_action('undo')
  },
  deploy(hex_id) {
    const x = parse_hex_id(hex_id)
    if (x < 0 || !is_map_hex(x)) return
    if (has_enemy_unit(x, active_faction())) return
    /* 空军：从兵力池部署入场（驻留容量格 + 点数上限） */
    if (game.air_sel >= 0) {
      const cap = hex_air_capacity(x)
      if (cap === 0) return
      const a = game.air[game.air_sel]
      if (!a || a.dead || a.hex !== 0) return
      if (side_of_nation(a.nation) !== acting_side()) return
      if (air_points_in_hex(x) + a.cf * air_ppcf(a.code, a.nation) > cap) return
      push_undo()
      a.hex = x
      a.moved = 1
      a.placed = 1          /* 本阶段可免移动费直接转位 */
      log(`${air_def(a.code, a.nation) ? air_def(a.code, a.nation).cn : a.code} ${a.id}（${a.cf} 战力）自兵力池部署于 ${hex_name[x]}。`)
      game.air_sel = -1
      game.state = 'move'
      return
    }
    /* 地面 */
    const u = game.pool_sel
    if (u < 0 || is_unit_dead(u)) return
    if (game.gavail && !game.gavail[u]) return
    if (!is_ground_hex(x)) return
    if (hex_stack_count(x) >= STACK_LIMIT) return
    push_undo()
    set_unit_hex(u, x)
    set_unit_moved(u)
    game.placed[unit_id(u)] = 1
    log(`${unit_name[u]} 部署于 ${hex_name[x]}。`)
    game.pool_sel = -1
    game.state = 'move'
  },
  cancel_deploy() {
    game.pool_sel = -1
    game.air_sel = -1
    game.state = 'move'
  },
  /* 部署选择中再点池中另一算子 = 直接换选（UI 连点容错） */
  select_pool_unit(id) {
    const u = parse_unit_id(id)
    if (u < 0 || is_unit_dead(u)) return
    if (unit_side(u) !== acting_side()) return
    if (unit_hex(u) !== 0) return
    if (game.gavail && !game.gavail[u]) return
    game.pool_sel = u
    game.air_sel = -1
    game.state = 'deploy'
  },
  select_air_pool(id) {
    const i = find_air(id)
    if (i < 0) return
    const a = game.air[i]
    if (a.dead || a.hex !== 0) return
    if (side_of_nation(a.nation) !== acting_side()) return
    game.pool_sel = -1
    game.air_sel = i
    game.state = 'deploy'
  },
}

// ============================================================
// 初始配置阶段（RS08 环节制：波兰(AW代布)→德意→英法→苏联，先于正式回合）
// ============================================================
/* 算子已在开局预放置于首都周边（本阶段只做位置调整）：
 *   点击场上本国算子 = 选中转位，再点任意合法格直接换格（不撤回池、不涉及移动）；
 *   初设过程允许超堆叠/超容量（红框提示），完成时按本环节国家强制清超。
 * 环节由 rs08_setup.stages 定义：actor=操作玩家侧，scope=该环节可动国家。 */

/* 该国籍是否属于当前初设环节的可操作范围 */
function setup_in_scope(nation) {
  const st = RS08_STAGES[game.setup_step]
  return !!(st && st.scope && st.scope.indexOf(nation) >= 0)
}

/* 按 id 定位场上实体：地面 U#### / 空军 A# / 空军基地 B# */
function find_placed_entity(ps) {
  if (!ps || !ps.id)
    return null
  const sid = String(ps.id)
  if (sid.startsWith("N")) {
    const ref = (game.naval || []).findIndex(n => n.id === sid && n.opening_tf)
    if (ref < 0) return null
    const n = game.naval[ref]
    return { kind: "fleet", ref, nation: n.nation, id: sid, label: `${n.opening_tf.name}（${n.cf} 战力）` }
  }
  if (sid.charAt(0) === 'B') {
    const arr = game.airbases || []
    for (let i = 0; i < arr.length; i++)
      if (arr[i].id === sid)
        return { kind: 'base', ref: i, nation: arr[i].nation, id: sid,
          label: '空军基地 ' + sid }
    return null
  }
  if (sid.charAt(0) === 'A') {
    const i = find_air(sid)
    if (i < 0)
      return null
    const a = game.air[i]
    if (a.dead || !air_on_map(a))
      return null
    const d = air_def(a.code, a.nation)
    return { kind: 'air', ref: i, nation: a.nation, id: sid,
      label: (d ? d.cn : a.code) + ' ' + sid + '（' + a.cf + ' 战力）' }
  }
  const u = parse_unit_id(sid)
  if (u < 0 || is_unit_dead(u) || !is_map_hex(unit_hex(u)))
    return null
  return { kind: 'unit', ref: u, nation: unit_nation[u], id: sid, label: unit_name[u] }
}

function entity_cur_hex(ent) {
  if (ent.kind === "fleet") return game.naval[ent.ref].hex
  if (ent.kind === 'air')
    return game.air[ent.ref].hex
  if (ent.kind === 'base')
    return (game.airbases || [])[ent.ref].hex
  return unit_hex(ent.ref)
}

function setup_entity_targets(ent) {
  if (ent.kind === "fleet") {
    const n = game.naval[ent.ref]
    return n.opening_tf.ports.filter(x => x !== n.hex && hex_port[x] > 0 &&
      controller_of(x) === n.nation && naval_cf_in_hex(x) + n.cf <= NAVAL_PORT_CAP)
  }
  return ent.kind === "air" ? national_air_hexes(ent.nation) : national_ground_hexes(ent.nation)
}

/* 本国实体按国籍列出（初设枚举用；含基地） */
function each_setup_entity(fn) {
  for_each_unit_on_map(u => fn('unit', unit_id(u), unit_nation[u]))
  for (const a of game.air)
    if (!a.dead && air_on_map(a))
      fn('air', a.id, a.nation)
  for (const b of (game.airbases || []))
    fn('base', b.id, b.nation)
  for (const n of game.naval || [])
    if (n.opening_tf) fn('fleet', n.id, n.nation)
}

states.mobilization_pool = {
  inactive: "动员编成",
  prompt() {
    const plan = awawMobilization.plan(game)
    const name = plan.nation === "it" ? "意大利" : "英国"
    view.prompt = name + "动员 · 待分配 " + plan.remaining + " / " + plan.budget + " 点，确认后进入空军转场。"
    view.mobilization_plan = plan
    for (const row of plan.rows) {
      row.release = turnName(row.release_turn)
      delete row.units
      for (let n = 0; n <= row.max; n++)
        if (n !== row.count) gen_action("mobilize_set", [plan.ticket, row.key, n].join(":"))
    }
    if (plan.remaining < plan.budget) gen_action("mobilize_set", plan.ticket + ":reset")
    if (plan.remaining === 0) gen_action("mobilize_confirm", plan.ticket)
  },
  mobilize_set(arg) { awawMobilization.set(game, arg) },
  mobilize_confirm() {
    const nation = game.awaw_mobilization.pending.nation
    if (!awawMobilization.commit(game)) return
    clear_undo()
    const entries = game.awaw_mobilization.events[nation].orders
    log(nation + " 动员编成 · " + entries.map(r => r.label + " ×" + r.count + "（" + turnName(r.release_turn) + " 入池）").join("、"))
    goto_move_phase()
  },
}

states.mobilization_preview = {
  inactive: "mobilization preview",
  prompt() {
    view.prompt = "1939 秋动员经济验收：意大利将在轴心回合开始入账；英国将在盟军回合开始入账。"
    gen_action("begin_mobilization_test")
  },
  begin_mobilization_test() { goto_turn_start() },
}

states.setup = {
  inactive: "setup",
  prompt() {
    const st = RS08_STAGES[game.setup_step] || { label: "", scope: [] }
    if (game.awaw_transports?.version === 1 && setup_in_scope("uk"))
      for (let k = 0; k <= 5; k++)
        if (k !== game.awaw_transports.allocation) gen_action('allocate_transports', String(k))
    view.prompt = `初始配置 ${game.setup_step + 1}/${RS08_STAGES.length}（${acting_side()}）：${st.label} — 点击场上算子直接转位，完成后点「完成初始配置」`

    /* 池中待布算子（正常为空：At St 全部已预置场上；保留旧存档兼容路径） */
    for (let u = 0; u < unit_count; u++) {
      if (is_unit_dead(u) || unit_hex(u) !== 0)
        continue
      if (!setup_in_scope(unit_nation[u]))
        continue
      if (game.gavail && !game.gavail[u])
        continue
      if (national_ground_hexes(unit_nation[u]).length > 0)
        gen_action('select_pool_unit', unit_id(u))
    }
    for (const a of game.air) {
      if (a.dead || a.hex !== 0 || !setup_in_scope(a.nation))
        continue
      if (national_air_hexes(a.nation).length > 0)
        gen_action('select_air_pool', a.id)
    }

    /* 场上本环节算子：点击选中 → 直接转移到其他合法格（不再经撤回兵力池） */
    each_setup_entity((kind, id, nation) => {
      if (setup_in_scope(nation) && (kind !== "fleet" || setup_entity_targets(find_placed_entity({ id })).length))
        gen_action('setup_select', id)
    })
    tf_reorg_actions()

    const errors = opening_errors()
    if (errors.length) view.prompt += "；" + errors.join("；")
    else gen_action('finish_setup')
    if (game.undo && game.undo.length > 0)
      gen_action('undo')
  },
  /* 场上算子点选 = 转位选中 */
  allocate_transports(arg, current) {
    if (current !== game.active || game.awaw_transports?.version !== 1 || !setup_in_scope("uk") ||
        typeof arg !== "string" || !/^[0-5]$/.test(arg) || Number(arg) === game.awaw_transports.allocation) return
    push_undo()
    awawTransports.place(game, Number(arg))
    log(`西盟运输船初设：大西洋 ${15 + Number(arg)}，印度洋 ${10 - Number(arg)}，未建造 5。`)
  },
  setup_select(id, current) {
    if (current !== game.active) return
    const ent = find_placed_entity({ id })
    if (!ent || !setup_in_scope(ent.nation))
      return
    game.pool_sel = -1
    game.air_sel = -1
    game.place_sel = { id: ent.id }
    game.state = 'setup_destination'
  },
  /* TF 编成调整：初设环节即可拆分/转移（见 tf_reorg_actions）。 */
  split_ship(arg) { tf_split_ship(arg) },
  transfer_ship(arg) { tf_transfer_ship(arg) },
  split_factor(arg) { tf_split_factor(arg) },
  transfer_factor(arg) { tf_transfer_factor(arg) },
  select_pool_unit(id, current) {
    if (current !== game.active) return
    const u = parse_unit_id(id)
    if (u < 0 || is_unit_dead(u)) return
    if (!setup_in_scope(unit_nation[u])) return
    if (unit_hex(u) !== 0) return
    if (game.gavail && !game.gavail[u]) return
    if (national_ground_hexes(unit_nation[u]).length === 0) return
    game.pool_sel = u
    game.air_sel = -1
    game.place_sel = null
    game.state = 'setup_destination'
  },
  select_air_pool(id, current) {
    if (current !== game.active) return
    const i = find_air(id)
    if (i < 0) return
    const a = game.air[i]
    if (a.dead || a.hex !== 0) return
    if (!setup_in_scope(a.nation)) return
    if (national_air_hexes(a.nation).length === 0) return
    game.pool_sel = -1
    game.air_sel = i
    game.place_sel = null
    game.state = 'setup_destination'
  },
  finish_setup(_arg, current) {
    if (current !== game.active) return
    if (opening_errors().length) return
    const of = overflow_hexes(setup_scope())
    if (of.length > 0) {
      game.flash = `仍有 ${of.length} 个格超堆叠（地面 >${STACK_LIMIT} 单位，或空军点数超所在格驻留容量：每个城市/港口/空军基地 15 点），请调整后再完成初始配置。`
      log(game.flash)
      return
    }
    const st = RS08_STAGES[game.setup_step]
    log(`${st.label} 完成初始配置。`)
    setup_stage_advance()
  },
}

states.setup_destination = {
  inactive: "setup",
  prompt() {
    const ent = find_placed_entity(game.place_sel)
    if (ent) {
      /* 转位模式：本国格全集（超堆叠允许；红框=当前超格） */
      view.prompt = ent.kind === "fleet" ? `${ent.label} — 选择高亮备选港调整驻地` :
        `${ent.label} — 选择本国新格直接转位（不涉及移动）`
      view.sel = ent.id
      const list = setup_entity_targets(ent)
      const faction = active_faction()
      const cur = entity_cur_hex(ent)
      for (const x of list) {
        if (x === cur || has_enemy_unit(x, faction))
          continue
        gen_action('deploy', hex_to_id(x))
      }
      gen_action('cancel_setup')
      if (game.undo && game.undo.length > 0)
        gen_action('undo')
      return
    }
    const is_air = game.air_sel >= 0
    const a = is_air ? game.air[game.air_sel] : null
    const u = game.pool_sel
    view.prompt = is_air
      ? `${a.id}（${a.cf} 战力）— 选择本国设施格（港/城/基地）部署`
      : `${unit_name[u]} — 选择本国可部署格（陆地/海岸）`
    view.pool_sel = is_air ? a.id : unit_id(u)

    /* 初设目标 = 本国格全集（超堆叠允许，红框提示由 view.overflow 给） */
    let list
    if (is_air)
      list = national_air_hexes(a.nation)
    else
      list = national_ground_hexes(unit_nation[u])
    const faction = active_faction()
    for (const x of list) {
      if (has_enemy_unit(x, faction))
        continue
      gen_action('deploy', hex_to_id(x))
    }
    gen_action('cancel_setup')
    if (game.undo && game.undo.length > 0)
      gen_action('undo')
  },
  deploy(hex_id, current) {
    if (current !== game.active) return
    const x = parse_hex_id(hex_id)
    if (x < 0 || !is_map_hex(x)) return
    if (has_enemy_unit(x, active_faction())) return
    /* 转位：场上算子（地面/空军/基地）直接换格，初设允许超堆叠 */
    const ent = find_placed_entity(game.place_sel)
    if (ent) {
      if (!setup_in_scope(ent.nation)) return
      const list = setup_entity_targets(ent)
      if (list.indexOf(x) < 0) return
      if (x === entity_cur_hex(ent)) return
      push_undo()
      if (ent.kind === 'air') {
        game.air[ent.ref].hex = x
      } else if (ent.kind === 'base') {
        game.airbases[ent.ref].hex = x
      } else if (ent.kind === 'fleet') {
        game.naval[ent.ref].hex = x
      } else {
        set_unit_hex(ent.ref, x)
      }
      log(`${ent.label} 初设转位于 ${hex_name[x]}。`)
      game.place_sel = null
      game.state = 'setup'
      return
    }
    if (game.air_sel >= 0) {
      const a = game.air[game.air_sel]
      if (!a || a.dead || a.hex !== 0) return
      if (setup_nation_of(x) !== a.nation || hex_air_capacity(x) === 0)
        return                    /* 初设也须落在本国设施格（超容量可暂存） */
      if (!setup_in_scope(a.nation)) return
      push_undo()
      a.hex = x
      game.air_sel = -1
      log(`${air_def(a.code, a.nation) ? air_def(a.code, a.nation).cn : a.code} ${a.id}（${a.cf} 战力）初设于 ${hex_name[x]}。`)
      game.state = 'setup'
      return
    }
    const u = game.pool_sel
    if (u < 0 || is_unit_dead(u) || unit_hex(u) !== 0) return
    if (setup_nation_of(x) !== unit_nation[u] || !is_ground_hex(x)) return
    if (!setup_in_scope(unit_nation[u])) return
    push_undo()
    set_unit_hex(u, x)          /* 初设不消耗移动：不算 moved，回合 1 仍可动 */
    game.pool_sel = -1
    log(`${unit_name[u]} 初设于 ${hex_name[x]}。`)
    game.state = 'setup'
  },
  cancel_setup(_arg, current) {
    if (current !== game.active) return
    game.pool_sel = -1
    game.air_sel = -1
    game.place_sel = null
    game.state = 'setup'
  },
  /* 初设选格中再点池中另一算子 = 换选（UI 连点容错） */
  select_pool_unit(id, current) {
    if (current !== game.active) return
    const u = parse_unit_id(id)
    if (u < 0 || is_unit_dead(u)) return
    if (!setup_in_scope(unit_nation[u]) || unit_hex(u) !== 0) return
    if (game.gavail && !game.gavail[u]) return
    if (national_ground_hexes(unit_nation[u]).length === 0) return
    game.pool_sel = u
    game.air_sel = -1
    game.place_sel = null
    game.state = 'setup_destination'
  },
  select_air_pool(id, current) {
    if (current !== game.active) return
    const i = find_air(id)
    if (i < 0) return
    const a = game.air[i]
    if (a.dead || a.hex !== 0) return
    if (!setup_in_scope(a.nation)) return
    if (national_air_hexes(a.nation).length === 0) return
    game.pool_sel = -1
    game.air_sel = i
    game.place_sel = null
    game.state = 'setup_destination'
  },
  /* 选格中再点场上其他本环节算子 = 换选转位目标 */
  setup_select(id, current) {
    if (current !== game.active) return
    const ent = find_placed_entity({ id })
    if (!ent || !setup_in_scope(ent.nation))
      return
    game.pool_sel = -1
    game.air_sel = -1
    game.place_sel = { id: ent.id }
    game.state = 'setup_destination'
  },
}

// ============================================================
// 移动阶段
// ============================================================

/* TF 编成调整（第 14 轮）：
 *   - 拆分：从原 TF 取出一枚具名舰或一定 CA/DD 战力，在同一格新编一支 TF；
 *   - 转移：把具名舰/CA/DD 战力转给同国另一支 TF——同格随时可转，
 *     跨港（两个港口之间）在初设环节自由、在换港阶段要源 TF 尚未用过本阶段活动，
 *     并检查目的港本国控制、港口 50 战力上限。
 * 地图上只有 TF 算子，舰只与 CA/DD 的「位置」就是所属 TF 的位置。
 * 只在「本方初设环节」与「本方海军换港阶段」开放；新编 TF 继承原 TF 的 moved，
 * 不给本回合额外的一次移动。地图盒之间、盒到港的调拨仍未开放（只允许同盒）。 */
const TF_FACTOR_CN = { ca: "巡洋舰", dd: "驱逐舰" }
/* 载荷里的战力代号 → opening_tf 字段名 */
const TF_FACTOR_KEYS = { ca: "cruiser", dd: "destroyer" }
function tf_location(n) {
  return n.box ? "BOX:" + n.box : "HEX:" + n.hex
}
function tf_own_factors(ships, cruiser, destroyer) {
  const factors = {}
  for (const s of ships) factors[s.factor] = (factors[s.factor] || 0) + s.cf
  if (cruiser) factors.cruiser = (factors.cruiser || 0) + cruiser
  if (destroyer) factors.destroyer = (factors.destroyer || 0) + destroyer
  return factors
}
function tf_recount(n) {
  const t = n.opening_tf
  t.factors = tf_own_factors(t.ships || [], t.cruiser || 0, t.destroyer || 0)
  n.cf = Object.values(t.factors).reduce((sum, value) => sum + value, 0)
}
function tf_reorg_window() {
  /* 同格编成调整不消耗活动权：本方回合内任何阶段都能拆出/并入一支 TF。 */
  return game.state !== "game_over"
}
/* 跨港调拨要「舰只真的换了港」，只在允许调动的时段开放。 */
function tf_cross_port_window() {
  return game.state === "setup" || game.state === "move" ||
    game.state === "redeployment" || game.state === "naval_redeployment" ||
    game.state === "strategic_redeployment"
}
/* 初设环节按「本环节可动国家」开放（与 setup_select 同口径）；其余阶段按本方开放。 */
function tf_reorg_open(n) {
  if (!n || n.code !== "tf" || !n.opening_tf || !tf_reorg_window())
    return false
  if (game.state === "setup")
    return setup_in_scope(n.nation)
  return side_of_nation(n.nation) === acting_side()
}
/* 可以拆走的舰：拆走后原 TF 至少还剩 1 战力（否则应该整支改名，而不是拆空）。 */
function tf_split_ships(n) {
  const t = n.opening_tf
  const total = (t.ships || []).reduce((sum, s) => sum + s.cf, 0) + (t.cruiser || 0) + (t.destroyer || 0)
  return (t.ships || []).filter(s => total - s.cf >= 1)
}
/* 港内调拨：两个不同港口之间；初设自由，移动/重部署阶段要源 TF 还没用过本阶段活动。 */
function tf_port_hex(n) {
  return !n.box && n.hex > 0 && hex_port[n.hex] > 0 ? n.hex : 0
}
function tf_cross_port_ok(from, to, amount) {
  if (!tf_cross_port_window())
    return false
  const fromPort = tf_port_hex(from), toPort = tf_port_hex(to)
  if (!fromPort || !toPort || fromPort === toPort)
    return false
  if (from.nation !== to.nation || controller_of(toPort) !== to.nation)
    return false
  if (naval_cf_in_hex(toPort) + amount > NAVAL_PORT_CAP)
    return false
  if (game.state === "setup")
    return true
  /* 重部署阶段用 nr_done 记已调动的舰艇（moved 是移动阶段的标记）。 */
  if (["naval_redeployment", "redeployment", "strategic_redeployment"].includes(game.state))
    return !(game.nr_done || []).includes(from.id)
  return !from.moved
}
/* 可接收这批战力的同国 TF：同格总是可以；跨港按 tf_cross_port_ok。 */
function tf_transfer_targets(from, amount) {
  return (game.naval || []).filter(to => to !== from && to.code === "tf" && to.opening_tf &&
    to.nation === from.nation &&
    (tf_location(to) === tf_location(from) || tf_cross_port_ok(from, to, amount)))
}
function tf_reorg_actions() {
  const fleets = (game.naval || []).filter(tf_reorg_open)
  if (!fleets.length) return
  for (const fleet of fleets) {
    for (const ship of fleet.opening_tf.ships || [])
      for (const to of tf_transfer_targets(fleet, ship.cf))
        gen_action("transfer_ship", fleet.id + ":" + to.id + ":" + ship.file)
    for (const code of Object.keys(TF_FACTOR_KEYS)) {
      const field = TF_FACTOR_KEYS[code]
      const have = fleet.opening_tf[field] || 0
      for (let amount = 1; amount <= have; amount++) {
        /* 巡洋舰只按偶数战力成对调出（驱逐舰不受限）。 */
        if (code === "ca" && amount % 2)
          continue
        if (fleet.cf - amount >= 1)
          gen_action("split_factor", fleet.id + ":" + code + ":" + amount)
        for (const to of tf_transfer_targets(fleet, amount))
          gen_action("transfer_factor", fleet.id + ":" + to.id + ":" + code + ":" + amount)
      }
    }
    for (const ship of tf_split_ships(fleet))
      gen_action("split_ship", fleet.id + ":" + ship.file)
  }
}
function tf_free_face(nation) {
  const used = new Set((game.naval || []).filter(n => n.opening_tf && n.nation === nation)
    .map(n => n.opening_tf.face))
  for (let face = 1; face <= 12; face++)
    if (!used.has(face)) return face
  return 1
}
/* 新编 TF：位置/港口表/moved 都与母 TF 一致，编成由调用方填写后重算。 */
function tf_new_fleet(fleet) {
  const seq = ++game.naval_seq
  return {
    id: "N" + seq, nation: fleet.nation, code: "tf", cf: 0,
    hex: fleet.hex, box: fleet.box || null, moved: fleet.moved || 0,
    opening_tf: {
      id: "TF" + seq, face: tf_free_face(fleet.nation),
      name: `新编 TF ${(game.naval || []).filter(n => n.opening_tf && n.nation === fleet.nation).length + 1}`,
      factors: {}, ports: (fleet.opening_tf.ports || []).slice(),
      ships: [], cruiser: 0, destroyer: 0,
    },
  }
}
function tf_dissolve(n) {
  game.naval = game.naval.filter(other => other !== n)
}
function tf_split_ship(arg) {
  const parts = String(arg).split(":")
  const fleet = (game.naval || []).find(n => n.id === parts[0])
  if (!tf_reorg_open(fleet)) return
  const ship = tf_split_ships(fleet).find(s => s.file === parts[1])
  if (!ship) return
  push_undo()
  const t = fleet.opening_tf
  t.ships = t.ships.filter(s => s.file !== ship.file)
  tf_recount(fleet)
  const split = tf_new_fleet(fleet)
  split.opening_tf.ships = [ship]
  tf_recount(split)
  game.naval.push(split)
  log(`${ship.name} 从 ${t.name} 拆出，编成 ${split.opening_tf.name}（${split.cf} 战力）。`)
}
function tf_split_factor(arg) {
  const parts = String(arg).split(":")
  const fleet = (game.naval || []).find(n => n.id === parts[0])
  if (!tf_reorg_open(fleet)) return
  const field = TF_FACTOR_KEYS[parts[1]]
  const amount = parseInt(parts[2], 10)
  if (!field || !(amount >= 1)) return
  if (parts[1] === "ca" && amount % 2) return
  const have = fleet.opening_tf[field] || 0
  if (amount > have || fleet.cf - amount < 1) return
  push_undo()
  fleet.opening_tf[field] = have - amount
  tf_recount(fleet)
  const split = tf_new_fleet(fleet)
  split.opening_tf[field] = amount
  tf_recount(split)
  game.naval.push(split)
  log(`${TF_FACTOR_CN[parts[1]]} ${amount} 战力从 ${fleet.opening_tf.name} 拆出，编成 ${split.opening_tf.name}。`)
}
function tf_transfer_ship(arg) {
  const parts = String(arg).split(":")
  const from = (game.naval || []).find(n => n.id === parts[0])
  const to = (game.naval || []).find(n => n.id === parts[1])
  if (!tf_reorg_open(from) || !to || to === from || to.code !== "tf" || !to.opening_tf)
    return
  const ship = (from.opening_tf.ships || []).find(s => s.file === parts[2])
  if (!ship) return
  const cross = tf_location(from) !== tf_location(to)
  if (cross && !tf_cross_port_ok(from, to, ship.cf)) return
  push_undo()
  from.opening_tf.ships = from.opening_tf.ships.filter(s => s.file !== ship.file)
  to.opening_tf.ships = (to.opening_tf.ships || []).concat([ship])
  tf_recount(from)
  tf_recount(to)
  if (cross && game.state === "move") from.moved = 1
  if (from.cf === 0) {
    tf_dissolve(from)
    log(`${ship.name} 从 ${from.opening_tf.name} 转入 ${to.opening_tf.name}；${from.opening_tf.name} 已无战力，解散。`)
    return
  }
  log(`${ship.name} 从 ${from.opening_tf.name} 转入 ${to.opening_tf.name}${cross ? "（跨港）" : ""}。`)
}
function tf_transfer_factor(arg) {
  const parts = String(arg).split(":")
  const from = (game.naval || []).find(n => n.id === parts[0])
  const to = (game.naval || []).find(n => n.id === parts[1])
  if (!tf_reorg_open(from) || !to || to === from || to.code !== "tf" || !to.opening_tf)
    return
  const field = TF_FACTOR_KEYS[parts[2]]
  const amount = parseInt(parts[3], 10)
  if (!field || !(amount >= 1)) return
  if (parts[2] === "ca" && amount % 2) return
  const have = from.opening_tf[field] || 0
  if (amount > have) return
  const cross = tf_location(from) !== tf_location(to)
  if (cross && !tf_cross_port_ok(from, to, amount)) return
  push_undo()
  from.opening_tf[field] = have - amount
  to.opening_tf[field] = (to.opening_tf[field] || 0) + amount
  tf_recount(from)
  tf_recount(to)
  if (cross && game.state === "move") from.moved = 1
  const who = `${TF_FACTOR_CN[parts[2]]} ${amount} 战力从 ${from.opening_tf.name} 转入 ${to.opening_tf.name}${cross ? "（跨港）" : ""}`
  if (from.cf === 0) {
    tf_dissolve(from)
    log(who + `；${from.opening_tf.name} 已无战力，解散。`)
    return
  }
  log(who + "。")
}

// 旧棋谱没有 sequence 选项，保留其原始动作顺序以便重放。
/* TF 编成调整（拆分/转移）不消耗活动权，因此在每个阶段都允许；
 * states.move 的 sequence 白名单必须把它们列进去，否则会被过滤掉。 */
const TF_REORG_VERBS = ["split_ship", "transfer_ship", "split_factor", "transfer_factor"]
const segment_actions = {
  air: ["select_air", "air_split_aaf", "air_merge_aas", "counterair_deny", "cap_withhold", "cap_engage", "port_split", "port_counterair", "port_counterair_limit", "counterair", "counterair_continue", "counterair_withdraw", "counterair_reinforce", ...TF_REORG_VERBS, "finish_air"],
  naval: ["select_naval", ...TF_REORG_VERBS, "finish_naval"],
  ground: ["select_unit", ...TF_REORG_VERBS, "end_movement"],
  construction: ["build_air", "build_naval", "launch_naval", "advance_shipyard", "launch_shipyard",
    "accel_shipyard", "defer_shipyard", "scuttle_shipyard",
    "naval_repair", "naval_salvage",
    ...TF_REORG_VERBS, "rebuild_air", "rebuild_unit", "build_opening_ground",
    "select_pool_unit", "select_air_pool", "reselect_unit", "finish_construction"],
}
const segment_names = { air: "空军转场", naval: "海军换港", ground: "陆军移动", construction: "单位建造" }

states.move = {
  inactive: "movement",
  prompt() {
    const side = acting_side()
    view.prompt = `${turnName(game.turn)} — ${side} Movement`

    for (const n of game.naval || [])
      if (can_select_ship(n)) gen_action('select_naval', n.id)
    tf_reorg_actions()
    /* 23.61C：陆基 NAS 射程内的敌方机场 → 反空袭（只结算一轮空战）。 */
    if (game.naval_combat && game.naval_combat.stage === "air") {
      const foeSide = game.naval_combat.air_side === "AX" ? "AW" : "AX"
      const capCap = Math.min(8, naval_carrier_nas(combat_units_of(game.naval_combat.sides[foeSide] || [])))
      for (let n = 0; n <= capCap; n++) gen_action('cap_withhold', n)
    }
    if (game.counterair && !counterair_seat_ok(game.active)) {
      /* 18.522：双席位下，非决策方只看到「等待对方决定」的提示，不下发决策按钮。 */
      view.prompt += "（等待 " + (counterair_decider_side(game.counterair) === "AX" ? "轴心" : "盟军") + " 决定反空袭）"
    } else if (game.counterair) {
      if (game.counterair.stage === "defender" || game.counterair.stage === "attacker") {
        gen_action('counterair_continue')
        if (game.counterair.stage === "defender") {
          const def = counterair_defenders(game.counterair.hex, game.counterair.side)
          const bases = counterair_disengage_bases(game.counterair.hex, [...new Set(def.map(a => a.nation))])
          if (bases.length) for (const b of bases) gen_action('counterair_withdraw', b)
          else gen_action('counterair_withdraw')
        } else gen_action('counterair_withdraw')
        if (game.counterair.stage === "attacker")
          for (const a of naval_land_nas(side, game.counterair.hex, { includeAAF: true }))
            if (!(game.counterair.attUnits || []).map(String).includes(String(a.id)))
              gen_action('counterair_reinforce', String(a.id))
      }
    } else {
      for (const t of counterair_available(side))
        for (let n = 1; n <= t.nas; n++) gen_action('counterair', t.hex + ":" + n)
      /* 18.521D：对空敌机场（有容量、无敌机、本阶段未做过）下发拒绝庇护动作。 */
      /* 23.51–23.52：港内攻击只在战斗阶段宣告（这里不再下发）。 */
      for (const x of all_hexes) {
        if (!is_ground_hex(x) || !hex_air_capacity(x)) continue
        if (side_of_nation(controller_of(x)) !== (side === "AX" ? "AW" : "AX")) continue
        if ((game.air || []).some(a => !a.dead && a.hex === x && side_of_nation(a.nation) !== side)) continue
        if (counterair_denied_hexes(side).includes(x)) continue
        gen_action('counterair_deny', x)
      }
    }

    for_each_unit_on_map(u => {
      if (unit_side(u) !== side || is_unit_disrupted(u))
        return
      if (!is_unit_moved(u))
        gen_action('select_unit', unit_id(u))
      else if ((game.placed || {})[unit_id(u)])
        gen_action('reselect_unit', unit_id(u))   /* 本回合池内部署的算子：同阶段免费转位 */
    })

    /* 兵力池：地面待部署（仅剧本可用者）+ 空军待部署 */
    for (let u = 0; u < unit_count; u++) {
      if (is_unit_dead(u)) continue
      if (game.ground_boxes?.[u]) continue
      if (unit_side(u) !== side) continue
      if (unit_hex(u) !== 0) continue
      if (game.gavail && !game.gavail[u]) continue
      gen_action('select_pool_unit', unit_id(u))
    }
    for (const a of game.air) {
      if (a.dead || side_of_nation(a.nation) !== side)
        continue
      if (a.box) continue
      if (air_on_map(a)) {
        if (game.segment === "construction" && a.placed)
          gen_action('reselect_unit', a.id)
        else if (!a.moved)
          gen_action('select_air', a.id)
        else if (a.placed)
          gen_action('reselect_unit', a.id)
      } else
        gen_action('select_air_pool', a.id)
    }
    /* 兵力池中的阵亡算子：花 BRP 重建（无补给区双倍） */
    for (let u = 0; u < unit_count; u++)
      if (is_unit_dead(u) && unit_side(u) === side)
        gen_action('rebuild_unit', unit_id(u))
    for (const a of game.air)
      if (a.dead && side_of_nation(a.nation) === side)
        gen_action('rebuild_air', a.id)
    if (game.segment === "construction") {
      for (const entry of game.opening_inventory?.ground || []) {
        const u = entry.unit
        if (!game.gavail[u] && entry.release_turn <= game.turn && unit_side(u) === side &&
            can_pay(unit_nation[u], rebuild_cost(u)))
          gen_action("build_opening_ground", unit_id(u))
      }
    }
    /* 可建造算子池：制造消耗上限（上限 = 剧本总值 − 在场 − 池中 − 孤立区）。
     * 「生产」（扩大总值）是另一行动，归 M2 科研/工厂。
     * TODO M2：科研点解锁、地面算子有限数量集、海军人型。 */
    for (const t of AIR_TYPES) {
      if (side_of_nation(t.nation) !== side || !t.producible)
        continue
      const lim = Math.min(AIR_PRODUCE_MAX, air_build_cap(t))
      for (let k = 1; k <= lim; k++)
        if (can_pay(t.nation, build_cost(t, k))) gen_action('build_air', t.nation + ":" + t.code + ":" + k)
    }
    /* 海军建造（第 11/12 轮）：战略 5 型直落格；DD/CA 入船厂表（铺设动词同为
     * build_naval）。单次 1-10 战力（CA 偶数由服务端 cf_step 校验拒绝奇数项，
     * 客户端按步长给默认值）；无剧本总值约束（吨位、船厂产能 M3 接入）。 */
    for (const t of naval_types) {
      if (NAVAL_BUILD_CODES.indexOf(t.type) < 0 ||
          (!t.producible && !t.shipyard) ||
          side_of_nation(t.nation) !== side)
        continue
      const step = t.cf_step || 1
      const lim = (t.cf_max || NAVAL_PRODUCE_MAX)
      /* 基础版 DD/CA 只按船坞图下单（27.7251B/C）：每个可用船坞港一组载荷。 */
      if (foundation() && t.shipyard) {
        for (const port of shipyard_ports_of(t.nation)) {
          if (shipyard_build_block_reason(t.nation, t.type, t.cf_min || 1, port))
            continue
          for (let k = Math.max(t.cf_min || 1, step); k <= lim; k += step)
            gen_action('build_naval', t.nation + ":" + t.type + ":" + k + ":" + port)
        }
        continue
      }
      for (let k = Math.max(t.cf_min || 1, step); k <= lim; k += step)
        if (can_pay(t.nation, build_cost(t, k)) &&
            (!foundation() || shipyard_pick_port(t.nation)))
          gen_action('build_naval', t.nation + ":" + t.type + ":" + k)
    }
    /* 具名舰（27.7251A）：备用算子图册里每艘只有一枚，已在场/已在图上的不列。
     * 载荷不带港口，服务端挑第一个「有建造点且图板没满」的船坞港。 */
    if (foundation() && game.state === "move" && game.segment === "construction") {
      for (const t of naval_types) {
        if (!t.ship || t.variable || !t.nation || side_of_nation(t.nation) !== side)
          continue
        if (naval_hull_in_play(t.nation, t.file)) continue
        const yard = shipyard_pick_chart_port(t.nation)
        if (!yard) continue
        if (!can_pay(t.nation, SHIPYARD_ADVANCE_COST)) continue
        gen_action('build_naval', t.nation + ":" + t.type + ":" + t.ship)
      }
    }
    /* 船厂表下水（第 12 轮）：铺设满 NAVAL_LAUNCH_DELAY 个玩家回合后可点 */
    for (const s of (game.shipyards || []))
      if (side_of_nation(s.nation) === side && naval_launch_ready(s) &&
          (!s.yard_port || naval_targets({ ...s, kind: "naval_launch" }).length > 0))
        gen_action('launch_naval', s.id)
    /* 船坞图（27.7272A/D/E/B/C）：本季列里的在建舰续建或下线；
     * 加速/推迟/拆毁按同一套判定给候选（拒绝原因在 view.shipyards 里）。 */
    for (const s of (game.shipyards || [])) {
      if (shipyard_can_advance(s)) gen_action('advance_shipyard', s.id)
      else if (shipyard_can_launch(s)) gen_action('launch_shipyard', s.id)
      if (shipyard_can_accel(s, false)) gen_action('accel_shipyard', s.id)
      if (shipyard_can_accel(s, true)) gen_action('accel_shipyard', s.id + ":two")
      if (shipyard_can_defer(s)) gen_action('defer_shipyard', s.id)
      if (shipyard_can_scuttle(s)) gen_action('scuttle_shipyard', s.id)
    }
    /* 27.721（P2-N07）：受损舰开始修理、港内沉舰打捞（本方建造阶段）。 */
    if (naval_repair_window()) {
      for (const c of naval_repair_candidates(side)) gen_action('naval_repair', c.key)
      for (const w of (game.naval_wrecks || []))
        if (side_of_nation(w.nation) === side &&
            naval_salvage_block_reason(w) === null)
          gen_action('naval_salvage', w.id)
    }
    gen_action('end_movement')
    if (game.undo && game.undo.length > 0)
      gen_action('undo')
  },
  finish_air() {
    if (game.counterair) { log("18.522：反空袭还在待决，先完成继续/脱离再推进阶段。"); return }
    if (allied_stage_handoff()) return
    push_undo()
    game.segment = "naval"
  },
  finish_naval() {
    if (game.counterair) { log("18.522：反空袭还在待决，不能推进阶段。"); return }
    if (game.naval_nr) {
      const supply = trace_land_supply(acting_side())
      game.relay_ports = all_hexes.filter(x => hex_port[x] && supply[x] === 2 &&
        side_of_nation(controller_of(x)) === acting_side())
    }
    log_land_supply("陆军移动前")
    if (allied_stage_handoff()) return
    push_undo()
    game.segment = "ground"
  },
  finish_construction() {
    if (game.build_pending) return
    if (allied_stage_handoff()) return
    push_undo()
    if (game.a3r_sr_sequence) {
      game.segment = "naval_redeployment"
      game.state = "naval_redeployment"
      game.naval_sel = null
      game.nr_done = []
      log_h3("进入 A3R 战略重部署：先海军，后陆军（海军路径与拦截规则待适配）")
      return
    }
    game.segment = "redeployment"
    game.state = "redeployment"
    game.redeployed = []
    log_h3("进入战术重部署阶段")
  },
  select_unit(id) {
    const u = parse_unit_id(id)
    if (u < 0 || is_unit_dead(u)) return
    const side = acting_side()
    if (unit_side(u) !== side) return
    if (is_unit_moved(u)) return
    if (!is_map_hex(unit_hex(u))) return
    game.selected = u
    game.air_sel = -1
    game.state = 'move_destination'
  },
  select_pool_unit(id) {
    const u = parse_unit_id(id)
    if (u < 0 || is_unit_dead(u)) return
    if (unit_side(u) !== acting_side()) return
    if (unit_hex(u) !== 0) return
    game.pool_sel = u
    game.air_sel = -1
    game.state = 'deploy'
  },
  select_naval(id) {
    const n = (game.naval || []).find(n => n.id === id)
    if (!n || !can_select_ship(n)) return
    game.naval_sel = id
    game.state = 'naval_destination'
  },
  /* 海军换港阶段：拆分新 TF / 同格或跨港转移舰只与战力（见 tf_reorg_actions）。 */
  split_ship(arg) { tf_split_ship(arg) },
  transfer_ship(arg) { tf_transfer_ship(arg) },
  split_factor(arg) { tf_split_factor(arg) },
  transfer_factor(arg) { tf_transfer_factor(arg) },
  /* 23.415A：防守方保留 n 个 CAP 中队不参战（0..可参战上限）。 */
  cap_withhold(arg) {
    const C = game.naval_combat
    if (!C || C.stage !== "air") { log("23.415A：只有海战空袭阶段才能调整 CAP 参战数。"); return }
    const defUnits = combat_units_of(C.sides[C.air_side === "AX" ? "AW" : "AX"] || [])
    const capCap = Math.min(8, naval_carrier_nas(defUnits))
    const n = Math.max(0, Math.min(capCap, Math.floor(Number(arg) || 0)))
    C.cap_limit = n
    /* 23.415A：把「保留不参战」落到具体 NAS 算子上（优先保留战力低的那几枚）。 */
    carrier_nas_materialize(defUnits)
    const all = carrier_nas_units_of(defUnits).sort((a, b) => (a.cf - b.cf) || String(a.id).localeCompare(String(b.id)))
    C.cap_withheld_ids = n ? all.slice(0, n).map(x => x.id) : []
    log("23.415A：防守方保留 CAP，参战上限设为 " + n + " 中队" +
      (C.cap_withheld_ids.length ? "（保留 " + C.cap_withheld_ids.join("/") + " 不参战）" : "") + "。")
  },
  /* 23.52：陆基港内攻击分配（hex:counterair / hex:mixed:N / hex:naval）。 */
  land_port_split(arg) {
    if (game.state !== "combat") { log("23.52：陆基港内攻击只在战斗阶段宣告。"); return }
    /* 23.52：参数是 格:分配，分配本身可能再带冒号（mixed:N），所以按第一个冒号切。 */
    const i = String(arg == null ? "" : arg).indexOf(":")
    if (i < 0) { log("23.52：参数应为 格:分配。"); return }
    land_port_split(acting_side(), String(arg).slice(0, i), String(arg).slice(i + 1))
  },
  /* 23.52/23.54：反空袭部分（参数 攻击ID:波次ID:格:中队数）。 */
  land_port_counterair(arg) {
    if (game.state !== "combat") { log("23.52：陆基港内攻击只在战斗阶段结算。"); return }
    const parts = String(arg == null ? "" : arg).split(":")
    if (parts.length < 4) { log("23.54：动作缺少攻击/波次标识，请使用界面当前的待办按钮。"); return }
    land_port_counterair(acting_side(), Number(parts[2]), Number(parts[3]), { id: parts[0], wave: parts[1] })
  },
  /* 23.54：主动开启下一波（参数 攻击ID:下一波次:格；不掷骰、不扣战力，只推进待办波次）。 */
  land_port_next_wave(arg) {
    if (game.state !== "combat") { log("23.54：下一波在战斗阶段发起。"); return }
    const parts = String(arg == null ? "" : arg).split(":")
    if (parts.length < 3) { log("23.54：动作缺少攻击/波次标识，请使用界面当前的待办按钮。"); return }
    const x = Number(parts[2])
    const wantWave = Number(parts[1])
    const A = land_port_declared(x)
    if (!A) { log("23.54：该格没有港内攻击。"); return }
    if (String(A.id) !== String(parts[0])) {
      log("23.54：过期动作（" + parts[0] + "）已忽略：当前为 " + A.id + "。")
      return
    }
    if (wantWave !== (A.waveNo || 1) + 1) {
      log("23.54：过期波次（" + wantWave + "）已忽略：当前待办为第 " + ((A.waveNo || 1) + 1) + " 波。")
      return
    }
    if (!A.navalDone) { log("23.54：本波尚未结算，不能发起下一波。"); return }
    const left = naval_land_nas(acting_side(), x, { includeAAF: true }).filter(a => !a.inverted && !a.dead)
    if (!A.sortieOpen || !left.length) { log("23.54：没有可用的幸存航空，无法发起下一波。"); return }
    port_resume_defenders(A)
    A.waveNo = wantWave
    A.navalDone = false
    A.defAirUsed = false
    A.defAirLast = null
    for (const a of (game.air || [])) if (a.wave_abort) { delete a.wave_abort; delete a.wave_abort_sq }
    A.overflow = 0
    log("23.54：发起第 " + A.waveNo + " 波（可用 " + left.length + " 枚航空，选机数后提交）。")
  },
  /* 23.51–23.53：陆基航空对港内舰队空袭（参数 攻击ID:波次ID:格:中队数）。 */
  land_port_strike(arg) {
    if (game.state !== "combat") { log("23.51：陆基港内空袭只在战斗阶段执行。"); return }
    const parts = String(arg == null ? "" : arg).split(":")
    if (parts.length < 4) { log("23.54：动作缺少攻击/波次标识，请使用界面当前的待办按钮。"); return }
    land_port_strike(acting_side(), Number(parts[2]), Number(parts[3]), { id: parts[0], wave: parts[1] })
  },
  /* 18.521D：对空敌机场反空袭，拒绝其作为撤离避难所。 */
  counterair_deny(arg) {
    if (game.state !== "move" && game.state !== "construction") { log("18.521D：反空袭只能在本方行动阶段发起。"); return }
    counterair_deny(acting_side(), arg)
  },
  /* 18.51：反空袭——参数 hex:机数（数值即可，单位 ID 由服务端展开）。 */
  counterair(arg) {
    const [hex, nas] = String(arg || "").split(":")
    if (game.state !== "move" && game.state !== "construction") { log("23.61C：反空袭只能在本方行动阶段发起。"); return }
    push_undo()
    const out = counterair_strike(acting_side(), hex, nas)
    if (out) clear_undo()
  },
  /* 18.522：防守方继续（进入攻击方决策）或攻击方继续（再打一轮）。 */
  counterair_continue(arg, current) {
    const K = game.counterair
    if (!K) { log("18.522：当前没有进行中的反空袭。"); return }
    if (!counterair_seat_ok(current)) { log("18.522：现在由 " + (counterair_decider_side(K) === "AX" ? "轴心" : "盟军") + " 席位决定反空袭是否继续。"); return }
    if (K.stage === "defender") {
      K.stage = "attacker"
      set_active_player(counterair_decider_side(K))
      log("18.522：防守方选择继续，交给攻击方决定。")
      return
    }
    if (K.stage === "attacker") { log("18.522：攻击方选择继续，打下一轮。"); counterair_next_round(); return }
    log("18.522：当前不在决策阶段。")
  },
  /* 18.522/18.523：撤离/结束——防守方撤离则存活防守单位全部翻面。 */
  counterair_withdraw(arg, current) {
    const K = game.counterair
    if (!K) { log("18.522：当前没有进行中的反空袭。"); return }
    if (!counterair_seat_ok(current)) { log("18.522：只有 " + (counterair_decider_side(K) === "AX" ? "轴心" : "盟军") + " 席位能决定反空袭的撤离/结束。"); return }
    if (K.stage === "defender") {
      const def = counterair_defenders(K.hex, K.side)
      const ptsByNation = {}
      for (const a of def) if (!a.dead) ptsByNation[a.nation] = (ptsByNation[a.nation] || 0) + (a.cf || 0) * air_ppcf(a.code, a.nation)
      const bases = counterair_disengage_bases(K.hex, [...new Set(def.map(a => a.nation))], ptsByNation)
      const want = arg == null || String(arg) === "" ? null : Number(arg)
      if (!bases.length) { log("18.523：防守方没有可撤离的受控机场，不能脱离反空袭。"); return }
      if (want != null && !bases.includes(want)) {
        log("18.523：所选基地不可用（需受控、有机场、在航程内、未被反空袭）。")
        return
      }
      K.disengage_base = want != null ? want : bases[0]
      log("18.523：防守方脱离，撤往 " + hex_name[K.disengage_base] + "。")
      counterair_finish("defender-disengage")
      return
    }
    counterair_finish("attacker-disengage")
  },
  /* 18.522B：增援——参数为参战单位 ID（可多个用 / 分隔）。 */
  counterair_reinforce(arg, current) {
    if (game.counterair && !counterair_seat_ok(current)) { log("18.522：只有攻击方席位能在决策阶段增援。"); return }
    counterair_reinforce(String(arg || "").split("/"))
  },
  select_air(id) {
    const i = find_air(id)
    if (i < 0) return
    const a = game.air[i]
    if (!air_on_map(a)) return
    if (side_of_nation(a.nation) !== acting_side()) return
    if (a.moved) return
    game.selected = -1
    game.air_sel = i
    game.state = 'air_destination'
  },
  select_air_pool(id) {
    const i = find_air(id)
    if (i < 0) return
    const a = game.air[i]
    if (a.dead || a.hex !== 0) return
    if (side_of_nation(a.nation) !== acting_side()) return
    game.pool_sel = -1
    game.air_sel = i
    game.state = 'deploy'
  },
  /* 阵亡地面算子重建：留在兵力池（等待部署），不直接进场 */
  rebuild_unit(id) {
    const u = parse_unit_id(id)
    if (u < 0 || !is_unit_dead(u)) return
    if (unit_side(u) !== acting_side()) return
    if (construction_rules() && unit_nation[u] === "pl") {
      if (!polish_rebuild_targets(u).length) return
      game.pool_sel = u
      game.state = "minor_rebuild_place"
      return
    }
    const cost = rebuild_cost(u)
    if ((foundation() && !game.gavail[u]) || !can_pay(unit_nation[u], cost)) {
      game.flash = `${acting_side()} 的 BRP 不足（重建 ${unit_name[u]} 需 ${cost}）。`
      log(game.flash)
      return
    }
    push_undo()
    change_brp(unit_nation[u], -cost)
    game.units[u] = 0
    invalidate_unit_index()
    log(`${unit_name[u]} 重建完成（${cost} BRP），在兵力池等待部署。`)
    game.state = 'move'
  },
  build_opening_ground(id) {
    const u = parse_unit_id(id)
    const entry = game.opening_inventory?.ground.find(item => item.unit === u)
    if (!entry || game.segment !== "construction" || game.gavail[u] ||
        entry.release_turn > game.turn || unit_side(u) !== acting_side()) return
    const cost = rebuild_cost(u)
    if (!can_pay(unit_nation[u], cost)) return
    push_undo()
    change_brp(unit_nation[u], -cost)
    game.gavail[u] = 1
    log(`建造 ${unit_name[u]}（${cost} BRP），可从兵力池选择部署。`)
  },
  rebuild_air(id) {
    const i = find_air(id)
    if (i < 0) return
    const a = game.air[i]
    if (!a.dead || side_of_nation(a.nation) !== acting_side()) return
    const cost = air_rebuild_cost(a)
    if (!can_pay(a.nation, cost)) {
      game.flash = `${acting_side()} 的 BRP 不足（重建 ${a.id} 需 ${cost}）。`
      log(game.flash)
      return
    }
    push_undo()
    change_brp(a.nation, -cost)
    a.dead = 0
    a.starved = 0
    log(`${(air_def(a.code, a.nation) ? air_def(a.code, a.nation).cn : a.code)} ${a.id}（${a.cf} 战力）重建完成（${cost} BRP）。`)
    game.state = 'move'
  },
  /* 可建造算子池：点击人型 + 输入战力数 → 花 BRP「制造」（消耗上限），
   * 拆成 ≤AIR_CF_CAP 的算子入兵力池。战力数超上限直接拒绝（先校验后 push_undo）。 */
  build_air(arg) {
    /* 参数 nation:code:cf —— 多国有同人型（de_aaf / ru_aaf…），须指定国籍，
     * 严格 (nation,code) 匹配，不走 air_def 回退。 */
    const m = String(arg).match(/^([a-z]{2}):([a-z0-9]+):(\d+)$/)
    if (!m) return
    const def = AIR_TYPES.find(t => t.nation === m[1] && t.code === m[2])
    if (!def || !def.producible || side_of_nation(def.nation) !== acting_side()) return
    const total = parseInt(m[3], 10)
    const cap = air_build_cap(def)
    if (!(total >= 1 && total <= cap)) {
      game.flash = `${def.cn} 可建造上限不足（剩 ${cap} 战力，请求 ${total}）。`
      log(game.flash)
      return
    }
    if (total > AIR_PRODUCE_MAX) return
    const cost = build_cost(def, total)
    if (!can_pay(def.nation, cost)) {
      game.flash = `${acting_side()} 的 BRP 不足（制造 ${total} 战力需 ${cost}）。`
      log(game.flash)
      return
    }
    if (game.build_pending) {
      game.flash = "尚有未落格的制造，请先在地图上落格或取消。"
      log(game.flash)
      return
    }
    push_undo()
    change_brp(def.nation, -cost)
    /* 第 10 轮：制造不再先入池生成算子——扣 BRP 后进入「选取落格」态，
     * 玩家点选合法设施格后直接在该格生成（允许临时超堆叠）。 */
    game.build_pending = { kind: "air", code: def.code, nation: def.nation, cf: total, cost: cost, payer: foundation() ? national_payer(def.nation) : def.nation }
    log(`制造 ${def.cn} ${total} 战力（${cost} BRP）：请点击合法设施格生成。`)
    game.state = 'build_place'
  },
  /* 海军建造（第 11/12 轮）分三路：
   *   基础版 DD/CA/具名舰（27.7251B/C/A）：`国:型:战力:船坞港` 或 `国:型:舰名[:船坞港]`
   *     → 扣 1 建造点 + 3 BRP，直接落进船坞图（CA 两列后 2 行；DD 次季 Launch 行免费下水；
   *       具名舰用图册里那唯一一枚算子，已在场的不再提供）；
   *   战略 5 型（SUB/ASUB/ASW/CVE/NTR，27.711/27.725）：付费 → 选落点直落
   *     （港口格或 SW 盒子），基础版同时消耗一个国家船坞港的建造点；
   *   非基础版保留旧船厂表路线。 */
  build_naval(arg) {
    const m = String(arg).match(/^([a-z]{2}):([a-z]{2,4}):([A-Za-z0-9_]+)(?::([A-Za-z]+))?$/)
    if (!m) return
    const nation = m[1], code = m[2], third = m[3]
    const hull = /^\d+$/.test(third) ? null
      : (naval_hulls_of(nation).find(t => t.type === code && t.ship === third) || null)
    const def = hull || naval_types.find(t => t.nation === nation && t.type === code)
    if (!def || (!def.producible && !def.shipyard && !hull) ||
      side_of_nation(def.nation) !== acting_side())
      return
    if (game.build_pending) {
      game.flash = "尚有未落格的制造，请先在地图上落格或取消。"
      log(game.flash)
      return
    }
    const total = hull ? hull.cf : parseInt(third, 10)
    if (!hull && !Number.isFinite(total)) return
    const port = m[4] || null
    if (hull) {
      if (naval_hull_in_play(nation, hull.file)) {
        game.flash = `${hull.ship} 已经在场（图册里同一条船只有一枚算子）。`
        log(game.flash)
        return
      }
    } else {
      const lo = def.cf_min || 1, hi = def.cf_max || NAVAL_PRODUCE_MAX
      if (!(total >= lo && total <= hi)) {
        game.flash = `${def.cn} 单次建造战力数须 ${lo}-${hi}（请求 ${total}）。`
        log(game.flash)
        return
      }
      if (total % (def.cf_step || 1) !== 0) {
        game.flash = `${def.cn} 战力数只可 ${(def.cf_step || 1)} 的倍数（请求 ${total}）。`
        log(game.flash)
        return
      }
    }
    if (foundation() && (def.shipyard || hull)) {
      const yard = port || shipyard_pick_chart_port(nation)
      if (!yard) {
        game.flash = `${nation} 没有能再放一艘的船坞港（建造点已用完或船坞已满）。`
        log(game.flash)
        return
      }
      const reason = shipyard_build_block_reason(nation, code, total, yard)
      if (reason) {
        game.flash = reason
        log(reason)
        return
      }
      push_undo()
      change_brp(nation, -SHIPYARD_ADVANCE_COST)
      shipyard_spend_point(yard)
      const s = shipyard_lay_down(nation, code, total, yard, hull)
      const label = hull ? hull.ship : `${def.cn} ${total} 战力`
      log(`在 ${yard} 下单 ${label}（${s.id}；1 建造点 + ${SHIPYARD_ADVANCE_COST} BRP）：` +
        `进入船坞图 ${s.season} 列 ${s.row === SHIPYARD_LAUNCH_ROW ? "Launch" : s.row} 行。`)
      return
    }
    const cost = build_cost(def, total)
    if (!can_pay(def.nation, cost)) {
      game.flash = `${acting_side()} 的 BRP 不足（建造 ${total} 战力需 ${cost}）。`
      log(game.flash)
      return
    }
    if (!def.shipyard && foundation()) {
      const yard = port || shipyard_pick_port(def.nation)
      if (!yard) {
        game.flash = `没有可用的船坞建造点（${def.nation} 的船坞港本回合建造点已用完或船坞已满）。`
        log(game.flash)
        return
      }
      push_undo()
      change_brp(def.nation, -cost)
      shipyard_spend_point(yard)
      game.build_pending = { kind: "naval", code: def.type, nation: def.nation, cf: total, cost: cost,
        payer: national_payer(def.nation), yard }
      log(`建造 ${def.cn} ${total} 战力（${cost} BRP + 1 建造点@${yard}）：请点击合法落点` +
        `（${naval_strat_top(def.type) ? "阵营本土港口格或大西洋SW盒子" : "大西洋SW/印度洋SW盒子"}）。`)
      game.state = 'build_place'
      return
    }
    push_undo()
    change_brp(def.nation, -cost)
    if (def.shipyard) {
      const s = { id: "S" + (++game.shipyard_seq), nation: def.nation,
        code: def.type, cf: total, turn: game.turn }
      game.shipyards.push(s)
      log(`铺设 ${def.cn} ${total} 战力入船厂表（${s.id}，${cost} BRP）：` +
        `之后回合可「下水」落船厂港。`)
      return
    }
    game.build_pending = { kind: "naval", code: def.type, nation: def.nation, cf: total, cost: cost, payer: foundation() ? national_payer(def.nation) : def.nation }
    log(`建造 ${def.cn} ${total} 战力（${cost} BRP）：请点击合法落点` +
      `（${naval_strat_top(def.type) ? "阵营本土港口格或大西洋SW盒子" : "大西洋SW/印度洋SW盒子"}）。`)
    game.state = 'build_place'
  },
  /* 船厂表下水（第 12 轮）：铺设满 NAVAL_LAUNCH_DELAY 个玩家回合后，
   * 走 build_place 选船厂港（本土港 + 锚记）落位；BRP 已在铺设时支付。 */
  launch_naval(id) {
    if (game.build_pending) {
      game.flash = "尚有未落格的制造，请先在地图上落格或取消。"
      log(game.flash)
      return
    }
    const s = (game.shipyards || []).find(x => x.id === id)
    if (!s || side_of_nation(s.nation) !== acting_side())
      return
    if (!naval_launch_ready(s)) {
      game.flash = s.opening
        ? `${s.id} 是 SC 卡开局在建舰船（${s.yard_port} ${s.launch_season} 栏），完成时机按 27.72 尚未接入，暂不能下水。`
        : `${s.id} 尚在船厂表建造中（第 ${s.turn + NAVAL_LAUNCH_DELAY} 回合起可下水）。`
      log(game.flash)
      return
    }
    const def = naval_counter_def(s)
    push_undo()
    game.build_pending = { kind: "naval_launch", shipyard: s.id, code: s.code,
      nation: s.nation, cf: s.cf, cost: 0, file: s.file ? def?.file : undefined,
      yard_port: s.yard_port }
    log(`下水 ${def?.ship || def?.cn || s.code} ${s.cf} 战力：请点击船厂港（带锚记的本土港口格）落位。`)
    game.state = 'build_place'
  },
  /* 27.7272A 续建：花 1 建造点 + 3 BRP，在同一季节列下移一行；
   * 27.7272D 从「2」行移到「Launch」行即当场上板（船厂港落位）。 */
  advance_shipyard(id) {
    const s = (game.shipyards || []).find(x => x.id === id)
    if (!s)
      return
    if (!shipyard_can_advance(s)) {
      game.flash = shipyard_advance_block_reason(s)
      log(game.flash)
      return
    }
    const row = shipyard_ship_row(s)
    const def = naval_counter_def(s)
    const name = def?.ship || s.name || def?.cn || s.code
    push_undo()
    change_brp(s.nation, -SHIPYARD_ADVANCE_COST)
    shipyard_spend_point(s.yard_port)
    s.advanced_turn = game.turn
    if (row <= 2) {
      s.row = SHIPYARD_LAUNCH_ROW
      const nv = shipyard_launch_ship(s)
      const where = nv.hex ? hex_name[nv.hex] : (nv.box ? NAVAL_BOX_CN[nv.box] : "（无船厂港）")
      const in_port = nv.hex ? naval_cf_in_hex(nv.hex) : 0
      game.flash = `${name} ${s.cf} 战力完成建造，下水于 ${where}（${nv.id}，海军 ${in_port}/${NAVAL_PORT_CAP}）。` +
        (nv.hex && in_port > NAVAL_PORT_CAP
          ? `港口已超 ${NAVAL_PORT_CAP} 战力海军上限，请在本阶段调整。` : "")
      log(game.flash)
      return
    }
    s.row = row - 1
    log(`续建 ${name} ${s.cf} 战力：${s.yard_port} ${shipyard_ship_season(s)} 列，${row} → ${row - 1} 行` +
      `（1 建造点 + ${SHIPYARD_ADVANCE_COST} BRP）。`)
  },
  /* 27.7272D 第二段：已在本季「Launch」行的舰艇，建造阶段免费上板。 */
  launch_shipyard(id) {
    const s = (game.shipyards || []).find(x => x.id === id)
    if (!s)
      return
    if (!shipyard_can_launch(s)) {
      game.flash = shipyard_launch_block_reason(s)
      log(game.flash)
      return
    }
    const def = naval_counter_def(s)
    const name = def?.ship || s.name || def?.cn || s.code
    push_undo()
    const nv = shipyard_launch_ship(s)
    const where = nv.hex ? hex_name[nv.hex] : (nv.box ? NAVAL_BOX_CN[nv.box] : "（无船厂港）")
    const in_port = nv.hex ? naval_cf_in_hex(nv.hex) : 0
    game.flash = `${name} ${s.cf} 战力从 ${s.yard_port} 下水（${nv.id}，免费落位，海军 ${in_port}/${NAVAL_PORT_CAP}）。` +
      (nv.hex && in_port > NAVAL_PORT_CAP
        ? `港口已超 ${NAVAL_PORT_CAP} 战力海军上限，请在本阶段调整。` : "")
    log(game.flash)
  },
  /* 27.7272B 加速：arg = "S3"（额外 3 BRP，下一行 + 左一列）或 "S3:two"（额外 6 BRP，下一行 + 两列）。 */
  accel_shipyard(arg) {
    const [id, mode] = String(arg).split(":")
    const two = mode === "two"
    const s = (game.shipyards || []).find(x => x.id === id)
    if (!s)
      return
    const blocking = shipyard_accel_block_reason(s, two)
    if (blocking) {
      game.flash = blocking
      log(blocking)
      return
    }
    const row = shipyard_ship_row(s)
    const from = shipyard_ship_season(s)
    const to = season_shift(from, two ? -2 : -1)
    const cost = two ? SHIPYARD_ACCEL_BRP_TWO : SHIPYARD_ACCEL_BRP
    const def = naval_counter_def(s)
    const name = def?.ship || s.name || def?.cn || s.code
    push_undo()
    change_brp(s.nation, -cost)
    shipyard_spend_point(s.yard_port)
    s.row = row - 1
    s.yard_level = s.row
    s.season = to
    s.launch_season = to
    s.advanced_turn = game.turn
    const used = (game.shipyard_accel && game.shipyard_accel.turn === game.turn)
      ? game.shipyard_accel : { turn: game.turn, nations: [] }
    if (!used.nations.includes(s.nation)) used.nations.push(s.nation)
    game.shipyard_accel = used
    game.flash = `加速 ${name} ${s.cf} 战力：${s.yard_port} ${from} 列 ${row} 行 → ${to} 列 ${row - 1} 行` +
      `（1 建造点 + ${cost} BRP，含正常续建 3 BRP）。`
    log(game.flash)
  },
  /* 27.7272C 推迟：同列右移一列，不花建造点与 BRP。 */
  defer_shipyard(id) {
    const s = (game.shipyards || []).find(x => x.id === id)
    if (!s)
      return
    const blocking = shipyard_defer_block_reason(s)
    if (blocking) {
      game.flash = blocking
      log(blocking)
      return
    }
    const from = shipyard_ship_season(s)
    const to = season_shift(from, 1)
    const def = naval_counter_def(s)
    const name = def?.ship || s.name || def?.cn || s.code
    push_undo()
    s.season = to
    s.launch_season = to
    s.advanced_turn = game.turn
    game.flash = `推迟 ${name} ${s.cf} 战力：${s.yard_port} ${from} 列 → ${to} 列（免费）。`
    log(game.flash)
  },
  /* 27.7272E 拆毁：直接消除在建舰，腾出船坞位；不退建造点与 BRP。 */
  scuttle_shipyard(id) {
    const s = (game.shipyards || []).find(x => x.id === id)
    if (!s)
      return
    const blocking = shipyard_scuttle_block_reason(s)
    if (blocking) {
      game.flash = blocking
      log(blocking)
      return
    }
    const def = naval_counter_def(s)
    const name = def?.ship || s.name || def?.cn || s.code
    push_undo()
    game.shipyards = (game.shipyards || []).filter(x => x.id !== s.id)
    game.flash = `拆毁在建舰 ${name} ${s.cf} 战力（${s.yard_port} ${shipyard_ship_season(s)} 列 ${shipyard_ship_row(s)} 行），` +
      `腾出 ${s.yard_port} 一个船坞位。`
    log(game.flash)
  },
  /* 同阶段转位：本回合从池部署的算子（moved 置位但 placed 标记在），
   * 点击后按“部署合法格”免费换格，不消耗移动、不需撤回池。 */
  reselect_unit(id, current) {
    if (current !== game.active) return
    const ent = find_placed_entity({ id })
    if (!ent)
      return
    if (ent.kind === 'air') {
      const a = game.air[ent.ref]
      if (side_of_nation(a.nation) !== acting_side() || !a.placed)
        return
    } else {
      const u = ent.ref
      if (unit_side(u) !== acting_side() || !(game.placed || {})[unit_id(u)])
        return
    }
    game.selected = -1
    game.pool_sel = -1
    game.air_sel = -1
    game.place_sel = { id: ent.id }
    game.state = 'place_destination'
  },
  end_movement: goto_combat_phase,
  finish_movement: goto_combat_phase, // 兼容旧棋谱
  /* 27.721：开始修理受损舰 / 打捞港内沉舰（P2-N07）。 */
  naval_repair(key) { naval_repair_start(key) },
  naval_salvage(id) { naval_salvage(id) },
}

/* 注意：states.move 中 BRP 不足分支为“先校验后 push_undo”，
 * 无需回滚快照。 */

/* ---------- 同阶段转位选格（部署语义：任一合法格直接换格，不涉及移动） ---------- */
/* ---------- 制造直落格（第 10 轮）：扣 BRP 后不先入池，玩家点选合法格后
 * 直接生成算子。允许临时超堆叠：先按剩余驻留容量生成可容纳的战力，
 * 超出部分拆成单独算子（置 placed 标记可同阶段免费转位）并提示玩家调整。 ---------- */
states.build_place = {
  inactive: "build_place",
  /* 合法落点参数清单：hex id 字符串（空/海）或 "BOX:<盒id>"（仅海军） */
  target_args() {
    const p = game.build_pending
    if (!p)
      return []
    if (p.kind === "naval" || p.kind === "naval_launch")
      return naval_targets(p)
    const out = []
    const faction = active_faction()
    const sites = construction_rules() ? new Set(construction_sites(p.nation)) : null
    for (const x of all_hexes) {
      if (!is_map_hex(x))
        continue
      if (sites && !sites.has(x)) continue
      if (foundation() && (setup_nation_of(x) !== national_payer(p.nation) || !friendly_control(p.nation, x))) continue
      if (game.sequence && (!game.post_combat_supply[x] ||
          air_points_in_hex(x) + p.cf * air_ppcf(p.code, p.nation) > hex_air_capacity(x, p.nation))) continue
      if (hex_air_capacity(x) === 0)
        continue
      if (has_enemy_unit(x, faction))
        continue
      out.push(hex_to_id(x))
    }
    return out
  },
  prompt() {
    const p = game.build_pending
    if (!p) {                             /* 自愈：数据异常回移动态（同 place_destination） */
      game.state = 'move'
      return
    }
    const isNav = p.kind === "naval" || p.kind === "naval_launch"
    const def = isNav ? naval_def(p.code, p.nation) : air_def(p.code, p.nation)
    view.prompt = `${turnName(game.turn)} — ${acting_side()} 制造落格：点击落点生成 ` +
      `${def && def.cn ? def.cn : p.code} ${p.cf} 战力` +
      (p.kind === "naval_launch" ? "（船厂港 = 带锚记的本土港口格）"
        : isNav ? "（本土港口格或 SW 盒子）" : "（允许临时超堆叠，超量拆单独算子）")
    for (const a of this.target_args())
      gen_action('place_built', a)
    gen_action('cancel_build')
    if (game.undo && game.undo.length > 0)
      gen_action('undo')
  },
  place_built(hex_id, current) {
    const p = game.build_pending
    if (!p || current !== game.active || side_of_nation(p.nation) !== acting_side())
      return
    if (p.kind === "naval" || p.kind === "naval_launch") {
      this.place_built_naval(p, String(hex_id))
      return
    }
    const x = parse_hex_id(hex_id)
    if (x < 0 || !this.target_args().includes(String(x))) {
      game.flash = "该格不是合法生成位置（需有驻留设施且无敌军地面单位）。"
      log(game.flash)
      return
    }
    push_undo()
    const def = air_def(p.code, p.nation)
    const capmax = air_cf_cap(p.code, p.nation)
    const ppcf = air_ppcf(p.code, p.nation)
    const room = Math.max(0, Math.floor((hex_air_capacity(x, p.nation) - air_points_in_hex(x)) / ppcf))
    const fit = Math.min(p.cf, room)
    const over = p.cf - fit
    const pieces = []
    for (let rem = fit; rem > 0; ) { const cf = Math.min(capmax, rem); rem -= cf; pieces.push(cf) }
    const fit_n = pieces.length
    for (let rem = over; rem > 0; ) { const cf = Math.min(capmax, rem); rem -= cf; pieces.push(cf) }
    const made = pieces.map(cf => {
      const c = make_air_counters(p.code, p.nation, cf, x)[0]
      c.placed = 1                        /* 超堆叠时玩家可立即点算子转位调整 */
      air_mark_built(c)                   /* 18.72C：新造航空先翻面 */
      game.air.push(c)
      return c
    })
    game.build_pending = null
    log(`生成 ${def ? def.cn : p.code} ${p.cf} 战力于 ${hex_name[x]}：` +
      `${made.map(c => c.id + "×" + c.cf).join(" + ")}。`)
    if (made.length > fit_n) {
      const ov = made.slice(fit_n).map(c => c.id)
      game.flash = `${hex_name[x]} 超出驻留容量：${ov.join("、")} 为超堆叠战力（已拆单独算子），` +
        "请点击红框格内算子调整位置（同阶段转位免费）。"
      log(game.flash)
    }
    game.state = 'move'
  },
  /* 海军落位（第 11/12 轮）：SUB/ASUB → 本土港口格（≤50 战力/港）或大西洋SW盒；
   * ASW/CVE/NTR → 仅两 SW 盒；船厂下水（naval_launch）→ 带锚记的本土船厂港。
   * 吨位、船厂产能与舰艇协同 M3 接入；单实体直接落位。 */
  place_built_naval(p, arg) {
    if (!naval_targets(p).includes(arg)) {
      game.flash = p.kind === "naval_launch"
        ? "该落点不合法：下水只能落船厂港（带锚记的本土港口格，且港口海军战力 ≤ 50）。"
        : "该落点不合法：潜艇/反潜艇可落阵营本土港口格（港口海军上限 50 战力）或大西洋SW盒子；" +
          "反潜战舰/护航航母/运输船只可落大西洋SW或印度洋SW盒子。"
      log(game.flash)
      return
    }
    push_undo()
    const nv = { id: "N" + (++game.naval_seq), nation: p.nation, code: p.code, cf: p.cf,
      hex: 0, box: null }
    const def = naval_counter_def(p)
    if (p.file && def?.file === p.file) nv.file = p.file
    if (arg.indexOf("BOX:") === 0)
      nv.box = arg.slice(4)
    else
      nv.hex = parse_hex_id(arg)
    naval_mark_inverted(nv)
    game.naval.push(nv)
    if (p.kind === "naval_launch") {
      const i = (game.shipyards || []).findIndex(s => s.id === p.shipyard)
      if (i >= 0)
        game.shipyards.splice(i, 1)
    }
    game.build_pending = null
    const where = nv.box ? NAVAL_BOX_CN[nv.box] : `${hex_name[nv.hex]}（海军 ${naval_cf_in_hex(nv.hex)}/${NAVAL_PORT_CAP}）`
    log(`${p.kind === "naval_launch" ? "下水" : "建造"} ${def?.ship || def?.cn || p.code} ${p.cf} 战力落位 ${where}（${nv.id}）。`)
    game.state = 'move'
  },
  cancel_build(arg, current) {
    if (current !== game.active)
      return
    const p = game.build_pending
    if (!p) { game.state = 'move'; return }
    push_undo()
    if (p.cost) change_brp(p.payer || p.nation, p.cost)
    game.build_pending = null
    log(p.kind === "naval_launch" ? "取消下水（算子退回船厂表，铺设费用不退）。"
      : `取消制造落格（退回 ${p.cost} BRP）。`)
    game.state = 'move'
  },
}

states.place_destination = {
  inactive: "movement",
  prompt() {
    const ent = find_placed_entity(game.place_sel)
    if (!ent) {
      game.place_sel = null
      game.state = 'move'
      return
    }
    view.prompt = `${ent.label} — 选择新的合法格转位（本阶段免费调整）`
    view.sel = ent.id
    const cur = ent.kind === 'air' ? game.air[ent.ref].hex : unit_hex(ent.ref)
    for (const x of list_deploy_targets(ent.kind === 'air',
        ent.kind === 'air' ? game.air[ent.ref] : null)) {
      if (x !== cur)
        gen_action('deploy', hex_to_id(x))
    }
    gen_action('cancel_reselect')
    if (game.undo && game.undo.length > 0)
      gen_action('undo')
  },
  deploy(hex_id, current) {
    if (current !== game.active) return
    const x = parse_hex_id(hex_id)
    if (x < 0 || !is_map_hex(x)) return
    const ent = find_placed_entity(game.place_sel)
    if (!ent) return
    if (has_enemy_unit(x, active_faction())) return
    if (ent.kind === 'air') {
      const a = game.air[ent.ref]
      if (a.hex === x || !a.placed) return
      const cap = hex_air_capacity(x)
      if (cap === 0) return
      if (air_points_in_hex(x) + a.cf * air_ppcf(a.code, a.nation) > cap) return
      push_undo()
      a.hex = x
      log(`${(air_def(a.code, a.nation) ? air_def(a.code, a.nation).cn : a.code)} ${a.id}（${a.cf} 战力）本阶段转位于 ${hex_name[x]}。`)
    } else {
      const u = ent.ref
      if (unit_hex(u) === x || !(game.placed || {})[unit_id(u)]) return
      if (!is_ground_hex(x) || hex_stack_count(x) >= STACK_LIMIT) return
      push_undo()
      set_unit_hex(u, x)
      log(`${unit_name[u]} 本阶段转位于 ${hex_name[x]}。`)
    }
    game.place_sel = null
    game.state = 'move'
  },
  cancel_reselect(_arg, current) {
    if (current !== game.active) return
    game.place_sel = null
    game.state = 'move'
  },
}

states.move_destination = {
  inactive: "movement",
  prompt() {
    const who = game.selected
    const from = unit_hex(who)
    view.prompt = `${unit_name[who]} · 剩余移动力 ${unit_mp_left(who)}/${unit_move_factor(who)} · 请选择相邻目标格`
    view.sel = unit_id(who)

    /* 13.4：按剩余移动力列出所有可进入的相邻格。
     * 12.22A：移动途中不受堆叠限制，故此处**不**按堆叠过滤（终点才检查）。
     * 13.46：仅 overrun 才可进入敌占据格。 */
    for (let s = 0; s < 6; s++) {
      const to = getNeighbor(from, s)
      if (to < 0 || !is_map_hex(to)) continue
      const occupied = has_enemy_unit(to, active_faction())
      if (!occupied) {
        const r = can_move_to(who, to)
        if (!r.ok) continue
        gen_action('move', hex_to_id(to))
      } else if (T.OVERRUN_ENABLED) {
        /* 13.52：装甲/机械化可尝试 overrun（单枚或两枚合力）。
         * 当前阶段（纯陆军移动）关闭：见 tables.js 的 OVERRUN_ENABLED。
         * 待接入防御空军支援（13.53）与战斗阶段联动（13.531）后开启。 */
        if (!is_armor_or_mech(who)) continue
        const oc = overrun_check([[who]], to)
        if (oc.ok) {
          gen_action('overrun', hex_to_id(to))
          continue
        }
        /* 单枚不足 6:1 时，若存在可配对的第二枚则可合力 overrun */
        for (const p of overrun_partners(who, to)) {
          const oc2 = overrun_check([[who], [p.unit]], to)
          if (oc2.ok) {
            gen_action('overrun_with', hex_to_id(to) + ":" + unit_id(p.unit))
            break
          }
        }
      }
    }

    view.mp_left = unit_mp_left(who)
    view.mp_max = unit_move_factor(who)

    gen_action('stop')
    if (game.undo && game.undo.length > 0)
      gen_action('undo')
  },
  move(to_id) {
    const who = game.selected
    if (who < 0) return
    if (unit_side(who) !== acting_side()) return
    const to = parse_hex_id(to_id)
    const from = unit_hex(who)
    if (to < 0 || !is_map_hex(to)) return
    const r = can_move_to(who, to)
    if (!r.ok) return
    push_undo()
    set_unit_mp_left(who, Math.max(0, unit_mp_left(who) - r.cost))
    set_unit_hex(who, to)
    set_unit_moved(who)
    /* 13.45：仍有移动力则保持选中，便于连续移动；否则结束该单位行动 */
    if (unit_mp_left(who) <= 0) {
      game.selected = -1
      game.state = 'move'
    } else {
      game.state = 'move_destination'
    }
  },
  /* 13.5 执行 overrun：进入敌占据格并消灭守军（13.54）。
   * 13.53 防御空军/拦截未接入（M3），故按 13.52 的静态 6:1 判定。 */
  overrun(to_id) {
    const who = game.selected
    if (who < 0) return
    if (unit_side(who) !== acting_side()) return
    const to = parse_hex_id(to_id)
    if (to < 0 || !is_map_hex(to)) return
    const foe = enemy_faction(active_faction())
    if (!has_enemy_unit(to, foe)) return
    const oc = overrun_check([[who]], to)
    if (!oc.ok) {
      game.flash = `13.52：无法 overrun（${oc.reason}${oc.odds ? "，比值 " +
        oc.odds.toFixed(2) + ":1 < 6:1" : ""}）。`
      log(game.flash)
      return
    }
    push_undo()
    /* 13.54：被 overrun 的守军全部消灭 */
    const killed = []
    for_each_friendly_unit_in_hex(to, foe, u => killed.push(u))
    for (const u of killed) {
      eliminate_unit(u)
      log(`13.54：${unit_name[u]} 被 overrun 消灭。`)
    }
    const cost = move_cost_into(who, unit_hex(who), to) + T.MP_OVERRUN_EXTRA
    set_unit_mp_left(who, Math.max(0, unit_mp_left(who) - cost))
    set_unit_hex(who, to)
    set_unit_moved(who)
    game.overran = game.overran || []
    game.overran.push(hex_to_id(to))
    log_h3(`${hex_name[to]}：装甲 overrun 成功（${oc.atk}:${oc.def} ≈ ` +
      `${oc.odds.toFixed(1)}:1，13.52）。`)
    if (unit_mp_left(who) <= 0) {
      game.selected = -1
      game.state = 'move'
    } else {
      game.state = 'move_destination'
    }
  },
  /* 13.521：两枚装甲/机械化合力 overrun（可来自不同格） */
  overrun_with(arg) {
    const who = game.selected
    if (who < 0) return
    if (unit_side(who) !== acting_side()) return
    const parts = String(arg).split(":")
    const to = parse_hex_id(parts[0])
    const second = parse_unit_id(parts[1])
    if (to < 0 || !is_map_hex(to) || second < 0) return
    const foe = enemy_faction(active_faction())
    if (!has_enemy_unit(to, foe)) return
    if (unit_side(second) !== acting_side() || is_unit_dead(second)) return
    const oc = overrun_check([[who], [second]], to)
    if (!oc.ok) {
      game.flash = `13.52：两枚合力仍无法 overrun（${oc.reason}）。`
      log(game.flash)
      return
    }
    push_undo()
    /* 13.54：守军全部消灭 */
    const killed = []
    for_each_friendly_unit_in_hex(to, foe, u => killed.push(u))
    for (const u of killed) {
      eliminate_unit(u)
      log(`13.54：${unit_name[u]} 被 overrun 消灭。`)
    }
    /* 两枚都付 overrun 耗费并进入该格（13.52：每枚各付 1 MP） */
    for (const u of [who, second]) {
      const cost = move_cost_into(u, unit_hex(u), to) + T.MP_OVERRUN_EXTRA
      set_unit_mp_left(u, Math.max(0, unit_mp_left(u) - cost))
      set_unit_hex(u, to)
      set_unit_moved(u)
    }
    game.overran = game.overran || []
    game.overran.push(hex_to_id(to))
    log_h3(`${hex_name[to]}：两枚装甲合力 overrun 成功（${oc.atk}:${oc.def} ≈ ` +
      `${oc.odds.toFixed(1)}:1，13.52）。`)
    if (unit_mp_left(who) <= 0) {
      game.selected = -1
      game.state = 'move'
    } else {
      game.state = 'move_destination'
    }
  },
  stop() {
    const who = game.selected
    /* 12.22A：移动结束时不得停在超堆格 */
    if (who >= 0) {
      const x = unit_hex(who)
      if (hex_stack_count(x) > STACK_LIMIT) {
        game.flash = `12.22A：${hex_name[x]} 超堆叠（${hex_stack_count(x)} > ${STACK_LIMIT}），` +
          "移动结束时须消除超堆。"
        log(game.flash)
        return
      }
    }
    game.selected = -1
    game.state = 'move'
  },
  /* 双击/连点容错：客户端应改发 stop；服务端兜底吞掉，不抛 Invalid action */
  select_unit(id) {
    if (parse_unit_id(id) === game.selected) return
  },
  select_air() {},
  select_pool_unit() {},
  select_air_pool() {},
}

// ============================================================
// 空军算子：选中后（移动 / 合并 / 拆分）
// ============================================================
/* 逐层遍历可通行的格边；容量仅在落点检查。 */
function sea_step(from, to) {
  return (hex_terrain[to] === 1 || hex_terrain[to] === 2) && !hexside_of(from, to)?.pass?.includes("sea")
}

function base_change_targets(unit, naval) {
  const faction = faction_of_side(side_of_nation(unit.nation))
  const range = naval ? 40 : 2 * (air_def(unit.code, unit.nation)?.speed || 0)
  const queue = [[unit.hex, 0]]
  const seen = new Set([unit.hex])
  const targets = []
  for (let i = 0; i < queue.length; i++) {
    const [from, distance] = queue[i]
    if (distance >= range) continue
    for (let dir = 0; dir < 6; dir++) {
      const to = getNeighbor(from, dir)
      if (to <= 0 || !is_map_hex(to) || seen.has(to)) continue
      const owner = faction_of_side(side_of_nation(controller_of(to)))
      if (foundation() && !naval && is_ground_hex(to) && !may_enter(unit.nation, to)) continue
      if (naval) {
        if (!sea_step(from, to)) continue
      } else if (hex_terrain[to] === 3 && owner === NEUTRAL) continue
      seen.add(to)
      queue.push([to, distance + 1])
      if (owner !== faction || has_enemy_unit(to, faction)) continue
      if (!friendly_control(unit.nation, to)) continue
      if (deployment_rules() && unit.nation === "pl" && setup_nation_of(to) !== "pl") continue
      const fits = naval
        ? hex_port[to] && naval_cf_in_hex(to) + unit.cf <= NAVAL_PORT_CAP
        : hex_air_capacity(to, unit.nation) >= air_points_in_hex(to) + unit.cf * air_ppcf(unit.code, unit.nation)
      if (fits) targets.push(hex_to_id(to))
    }
  }
  return targets
}

function can_select_ship(n) {
  return n.hex > 0 && !n.box && !n.moved && !n.inverted && side_of_nation(n.nation) === acting_side()
}

/* ---------- 21.31/21.34/21.71–21.73、27.81/27.82B、28.82：翻面 ----------
 * 生命周期按「玩家回合序号」记（slot = game.turn*2 + 轴心?0:1，盟军 AW/AS 共享同一 slot）：
 *  - 新造/修复完成即翻面（21.34/27.81）；
 *  - 正常在本方玩家回合**结束**（重部署之后、交棒对手之前）解翻面（21.71/21.72B）；
 *  - 重部署阶段换过基地的翻面舰，要再随一个对手回合，到本方下个回合才解（21.72D/28.82B）；
 *  - 解翻面前要过完整补给检查（21.72A），21.73 列出的位置即使断补也自动解；
 *  - 对手玩家回合不得解（21.72E），所以解算只在本方回合结束/开始时进行。
 *  `uninvert_after` = 最早可解翻面的 slot，状态里另记 `inverted_reason` 供前端解释。 */
function naval_side_slot(nation) {
  return game.turn * 2 + (side_of_nation(nation) === AX ? 0 : 1)
}
function naval_side_owns(nation, side) {
  const nation_side = side_of_nation(nation)
  return nation_side === side ||
    (game.allied_phases && side === AW && nation_side === AS) ||
    (game.allied_phases && side === AS && nation_side === AW)
}
const NAVAL_INVERT_REASONS = {
  built: "新造/修复完成即翻面（21.34、27.81）",
  activity: "执行海军活动后翻面（21.311）",
  patrol: "巡逻后返航翻面（21.32）",
  basechange: "失败换港/跨战区跨盒换基地翻面（21.222、21.224）",
  swwithdraw: "从 SW 盒撤出后翻面（25.372）",
  displaced: "被迫转移后翻面（21.233）",
}
/* 打翻面标记：默认本方玩家回合结束即可解（除非之后又在重部署阶段换基地）。 */
function naval_invert(n, reason) {
  if (!n) return n
  const slot = naval_side_slot(n.nation)
  n.inverted = 1
  n.inverted_slot = slot
  n.inverted_reason = reason || "built"
  if (reason === "built" || reason === "repaired") n.built_slot = slot
  n.uninvert_after = slot
  delete n.redeployed_slot
  return n
}
function naval_mark_inverted(nv) {
  return naval_invert(nv, "built")
}
/* 28.83：新造的 SW 单位（潜艇/ASW/运输船）在建造当回合 NR 进 SW 盒，
 * 不适用「再随一个对手回合」的舰艇推迟——当回合末就解翻面。CVE 仍按舰艇处理。 */
function naval_is_sw_unit(n) {
  return ["sub", "asw", "ntr"].includes(n.code) &&
    (NAVAL_SW_BOXES.includes(n.box) || NAVAL_US_BOXES.includes(n.box))
}
/* 重部署阶段换基地：翻面舰要再随一个对手回合（21.72D、28.82B）；
 * 新造舰同一条规则，不必单独判断建造回合。 */
function naval_note_redeploy(n) {
  if (!n) return n
  const slot = naval_side_slot(n.nation)
  if (n.redeployed_slot === slot) return n
  n.redeployed_slot = slot
  if (!n.inverted) return n
  if (naval_is_sw_unit(n)) return n                       /* 28.83：SW 单位当回合末可解 */
  /* 美国例外（21.72D）：改派到美军尚未作战的战场可以解翻面。 */
  if (n.nation === "us" && !naval_us_theater_at_war(n)) return n
  if (n.uninvert_after == null || n.uninvert_after <= slot) n.uninvert_after = slot + 2
  return n
}
/* 21.72D 的美国例外：把一个大致「美军在该战场是否已作战」的判断收在一处。
 * 欧洲地图＝大西洋战场；大西洋/太平洋 SW 与 U.S. 盒按盒名区分；其余按欧洲算。 */
function naval_us_theater_at_war(n) {
  if (n.nation !== "us") return false
  const pacific = n.box === "pac_sw" || n.box === "us_pac"
  return pacific ? shipyard_at_war("us", "jp") : (shipyard_at_war("us", "de") || shipyard_at_war("us", "it"))
}
/* 21.72A：完整补给才能解翻面。地图港口看陆上补给等级 2；
 * SW 盒与地图板盒（U.S./India 等）视为补给源。 */
function naval_fully_supplied(n) {
  if (n.box) return true
  if (!(n.hex > 0)) return false
  const side = side_of_nation(n.nation)
  const supply = trace_land_supply(side)
  return supply[n.hex] === 2
}
/* 21.73：即使断补也在本方回合末自动解翻面的位置。 */
const NAVAL_SW_BOXES = ["atl_sw", "ind_sw"]
const NAVAL_US_BOXES = ["us_atl"]
function naval_auto_uninvert(n) {
  const slot = naval_side_slot(n.nation)
  const nredThisTurn = n.redeployed_slot === slot
  if (n.code === "sub") return !nredThisTurn                    /* 21.73A：潜艇（地图 NR 过的不算） */
  if (n.box) {
    if (n.code === "asw" || n.code === "ntr") return true       /* 21.73B：SW 盒里的 ASW/运输船 */
    /* 21.73C：西盟在大西洋/太平洋 SW 盒与 U.S. 盒里的海军（本回合 NR 进盒的不算）。
     * 注意 28.83 的 CVE 例外：新造 CVE 若在建造当回合 NR 进 SW 盒，会在
     * naval_note_redeploy 里被推到「再随一个对手回合」，不在这里排除。 */
    if (["uk", "fr", "us"].includes(n.nation) && !nredThisTurn)
      return NAVAL_SW_BOXES.includes(n.box) || NAVAL_US_BOXES.includes(n.box)
  }
  return false
}
/* 本方回合末/回合初的解翻面结算（21.71/21.72B/21.73）。 */
function naval_uninvert_own(when) {
  const side = acting_side()
  let count = 0
  const blocked = []
  for (const n of game.naval || []) {
    if (!n.inverted || !naval_side_owns(n.nation, side)) continue
    const slot = naval_side_slot(n.nation)
    const after = n.uninvert_after == null ? slot : n.uninvert_after
    if (slot < after) continue
    if (!naval_auto_uninvert(n) && !naval_fully_supplied(n)) {
      blocked.push(n)
      continue
    }
    delete n.inverted
    delete n.inverted_slot
    delete n.inverted_reason
    delete n.built_slot
    delete n.uninvert_after
    delete n.redeployed_slot
    count++
  }
  if (count)
    log(`${count} 艘舰艇解翻面（${when === "end" ? "21.71/21.72B：本方玩家回合结束、重部署之后" : "21.72B：本方玩家回合开始"}）。`)
  if (blocked.length)
    log(`${blocked.length} 艘舰艇因所在港口不完整补给（21.72A）暂不解翻面，保持翻面待补给恢复。`)
  return count
}
/* 兼容旧调用名：回合开始的解翻面（含旧存档没有翻面字段的情形）。 */
function naval_uninvert_turn() {
  return naval_uninvert_own("start")
}
/* 前端解释用：为什么翻面、什么时候能解（21.34/21.72/21.73/28.82B）。 */
function naval_inversion_note(n) {
  if (!n || !n.inverted) return null
  const reason = NAVAL_INVERT_REASONS[n.inverted_reason] || "已翻面"
  const slot = naval_side_slot(n.nation)
  const after = n.uninvert_after == null ? slot : n.uninvert_after
  let when
  if (after > slot) when = "要再随一个对手回合，本方下个玩家回合可解（21.72D、28.82B）"
  else if (naval_auto_uninvert(n)) when = "本回合结束自动解翻面（21.73）"
  else if (!naval_fully_supplied(n)) when = "所在港口不完整补给，暂不解翻面（21.72A）"
  else when = "重部署之后、本回合结束前可解（21.72B）"
  return reason + "；" + when
}

/* ---------- 22.1–22.28：海军任务、拦截资格、拦截掷骰与反拦截 ----------
 * 交付范围（P2-N05 步骤 1–2）：任务申报与航路 → 拦截资格与拦截格 → 逐支舰队掷骰、
 * 判定是否赶到第一轮 → 反拦截（22.25）窗口 → 水面交战入场（步骤 3 待接）。
 * 未接：舰载机/陆基航空与潜艇对海攻击、运输与登陆、特殊海峡与跨战区航线、
 * 雷达/密码/空中侦察修正与太平洋半表，按 P2-N05 的后续步骤分别补。 */
const INTERCEPT_PATH_MAX = 40
const INTERCEPT_BASE_DICE = { cargo: 2, patrol: 2, counter: 2, base_change: 0, nr: 0 }

/* 海路最短径（拦截航路申报与距离），返回 { path, distance } 或 null。 */
function sea_path(from, to) {
  if (!from || !to || from <= 0 || to <= 0) return null
  if (from === to) return { path: [from], distance: 0 }
  const parent = new Map([[from, -1]])
  const dist = new Map([[from, 0]])
  const queue = [from]
  for (let i = 0; i < queue.length; i++) {
    const cur = queue[i]
    if (dist.get(cur) >= INTERCEPT_PATH_MAX) continue
    for (let d = 0; d < 6; d++) {
      const x = getNeighbor(cur, d)
      if (x <= 0 || !is_map_hex(x) || dist.has(x) || !sea_step(cur, x)) continue
      parent.set(x, cur)
      dist.set(x, dist.get(cur) + 1)
      if (x === to) {
        const path = [x]
        for (let p = cur; p >= 0; p = parent.get(p)) path.unshift(p)
        return { path, distance: dist.get(x) }
      }
      queue.push(x)
    }
  }
  return null
}

/* 22.21：拦截可用骰数 = 适用的基础骰（载货运输/巡逻/拦截格内的反拦截各 2）
 * + 每支 TF 1 + 地面部队（上限 3）+ 空中侦察（上限 3）+ 在巡逻/未翻面潜艇
 * （上限 3）+ 密码（上限 1）− 慢速舰或潜艇 1 − 同一活动第 2 次起的每次拦截 1。
 * 返回 { count, factors }，factors 供日志与前端逐项说明。 */
/* 22.451A/23.11A：射程内未翻面的搜索 AAS/NAS 可协助拦截——每枚 +1 骰，最多 +3，且不翻面。 */
function naval_spot_air(side, hex) {
  const targets = (Array.isArray(hex) ? hex : [hex]).map(Number).filter(x => x > 0)
  const pool = (game.air || []).filter(a => !a.dead && !a.inverted && a.hex != null &&
    side_of_nation(a.nation) === side && air_role_allows("spot", a.code))
  const seen = new Set()
  for (const a of pool) {
    const max = air_def(a.code, a.nation)?.speed || 3
    if (targets.some(t => naval_air_hex_distance(a.hex, t, max) != null)) seen.add(String(a.id))
  }
  return seen.size
}

function intercept_dice_count(ctx) {
  const factors = []
  const base = INTERCEPT_BASE_DICE[ctx.activity] || 0
  if (base) factors.push([`${ctx.activity === "counter" ? "拦截格内反拦截" : "载货/巡逻"}`, base])
  const push = (label, n, cap) => {
    if (!n) return
    factors.push([label, cap == null ? n : Math.min(n, cap)])
  }
  push("每支 TF", ctx.tfs)
  push("地面部队", ctx.ground, 3)
  push("空中侦察", ctx.air, 3)
  push("潜艇", ctx.subs, 3)
  push("密码", ctx.codebreaking, 1)
  push("慢速舰/潜艇", -ctx.slow)
  push("重复拦截", -(ctx.attempts || 0))
  const count = factors.reduce((sum, f) => sum + f[1], 0)
  return { count: Math.max(0, count), factors }
}

/* 22.23/22.24：总骰数 ≥ 到拦截格的距离 → 第一轮到位；否则按超出距离换算迟到轮次。
 * 欧洲：超出 1–4 格第二轮、5–8 格第三轮…；太平洋：超出 1–2 格第二轮、3–4 格第三轮… */
function intercept_arrival(total, distance, theater) {
  if (total >= distance) return 1
  const step = theater === "pacific" ? 2 : 4
  return 2 + Math.floor((distance - total - 1) / step)
}

/* 22.11/22.14C/22.114：可拦截的本方舰艇——未翻面、本回合未动且未参加别的活动、
 * 在地图上（不在 SW/U.S./南非盒）、非潜艇（潜艇单独拦截）。 */
function intercept_candidates(side, mission) {
  return (game.naval || []).filter(n =>
    !n.dead && n.hex > 0 && !n.box &&
    side_of_nation(n.nation) === side &&
    !n.inverted && !n.moved && n.activity_turn !== naval_side_slot(n.nation) &&
    n.code !== "sub" && n.code !== "asub" &&
    mission.ships !== n.id &&
    game.diplomacy?.belligerents?.includes(n.nation) !== false)
}
function intercept_eligible_units(mission) {
  return intercept_candidates(mission.side === AX ? AW : AX, mission)
}

/* 任务申报（22.15）：记录类型、出发/目的港与申报航路，供拦截格选择与距离计算。 */
function naval_mission_new(type, ship, to) {
  const route = sea_path(ship.hex, to)
  const path = route ? route.path : [ship.hex, to]
  const mission = {
    id: "M" + (game.naval_mission_seq = (game.naval_mission_seq || 0) + 1),
    type, side: side_of_nation(ship.nation), ships: [ship.id],
    from: ship.hex, to, path,
    distance: route ? route.distance : null,
    theater: hex_city_name?.[to]?.includes("Pacific") ? "pacific" : "europe",
  }
  game.naval_mission = mission
  ship.activity_turn = naval_side_slot(ship.nation)
  return mission
}

/* 拦截窗口：对手有可拦截舰艇才打开（22.11）；返回是否已进入拦截状态。 */
function open_interception(mission) {
  if (!intercept_eligible_units(mission).length) return false
  game.intercept = { mission, phase: "declare", hex: null, ships: [], results: [] }
  game.state = "naval_interception"
  log(mission.ships[0] + " 申报" + (mission.type === "patrol" ? "巡逻" : "换基地") + "航路：" +
    mission.path.map(x => hex_name[x]).join(" → ") + "（22.15）")
  log("对手可在航路上选择拦截格（22.12/22.13）")
  return true
}

/* 任务收尾：拦截全部失败 → 照常完成任务；否则任务中止、拦截舰进拦截格并翻面（22.24/22.26/22.28）。 */
function naval_mission_finish(mission, engaged) {
  const ships = (game.naval || []).filter(n => mission.ships.includes(n.id))
  for (const n of ships) {
    n.activity_turn = undefined
    if (!engaged.length) {
      n.hex = mission.to
      n.moved = 1
      if (mission.type === "patrol") n.patrol_hex = mission.to
    } else {
      n.inverted = n.inverted || 1
      n.home_hex = n.home_hex ?? n.hex
      if (!n.inverted_reason) naval_invert(n, "activity")
      n.moved = 1
    }
  }
  for (const unit of engaged) naval_invert(unit, "activity")
  game.naval_mission = undefined
  game.intercept = undefined
  game.state = "move"
}

/* 逐支舰队掷骰（22.21–22.24）：返回每条拦截线的骰数、总点数与迟到轮次。
 * 「每支在编 TF」按被拦截方的 TF 数计；拦截方每支 TF 各自一掷（22.14B）。 */
function interception_resolve(mission, hex, units, phase) {
  const results = []
  for (const n of units) {
    const side = side_of_nation(n.nation)
    const ctx = {
      activity: phase === "counter" ? "counter" : (mission.type === "patrol" ? "patrol" : "base_change"),
      tfs: mission.ships.length, ground: 0,
      /* 22.451A：拦截格或航路沿途任意格在射程内即可发现（去重）。 */
      air: naval_spot_air(side, [Number(hex)].concat((mission.path || []).map(Number))),
      subs: 0, codebreaking: 0, slow: 0, attempts: 0,
    }
    const dice = intercept_dice_count(ctx)
    const distance = sea_path(n.hex, hex)?.distance ?? 0
    const rolls = Array.from({ length: dice.count }, () => roll_die())
    const total = rolls.reduce((a, b) => a + b, 0)
    results.push({
      id: n.id, nation: n.nation, dice: dice.count, factors: dice.factors,
      rolls, total, distance,
      arrive: dice.count ? intercept_arrival(total, distance, mission.theater) : 0,
    })
  }
  if (results.some(r => r.dice > 0)) clear_undo()    /* 掷骰后撤回会破坏重放确定性 */
  return results
}

states.naval_interception = {
  inactive: "movement",
  prompt() {
    const I = game.intercept
    if (!I) { game.state = "move"; return }
    const m = I.mission
    const units = I.phase === "counter"
      ? intercept_candidates(m.side, m)
      : intercept_eligible_units(m)
    const choose = I.phase === "declare" && I.hex == null
    view.prompt = (I.phase === "counter" ? "反拦截" : "拦截") + "：" + m.ships[0] + " 的" +
      (m.type === "patrol" ? "巡逻" : "换基地") + "航路 " + m.path.map(x => hex_name[x]).join(" → ") +
      (I.hex ? "，拦截格 " + hex_name[I.hex] : "，请选择拦截格（22.12）")
    for (const x of m.path) if (choose) gen_action("intercept_hex", hex_to_id(x))
    for (const n of units) {
      if (I.phase === "declare") gen_action("intercept_ship", n.id)
      else gen_action("counter_ship", n.id)
    }
    if (I.hex != null && I.ships.length)
      gen_action(I.phase === "counter" ? "counter_roll" : "intercept_roll")
    if (I.phase === "declare") gen_action("intercept_pass")
    else gen_action("counter_pass")
    if (I.results.length) gen_action("intercept_continue")
    view.intercept = {
      phase: I.phase, hex: I.hex ? hex_to_id(I.hex) : null, ships: I.ships.slice(),
      mission: { type: m.type, side: m.side, from: hex_to_id(m.from), to: hex_to_id(m.to) },
      results: I.results.slice(),
    }
  },
  intercept_hex(id) {
    const I = game.intercept
    if (!I || I.phase !== "declare" || I.results.length) return
    const x = Number(id)
    if (!I.mission.path.includes(x)) return
    I.hex = x
  },
  intercept_ship(id) {
    const I = game.intercept
    if (!I || I.phase !== "declare") return
    const n = (game.naval || []).find(s => s.id === id)
    if (!n || !intercept_eligible_units(I.mission).includes(n)) return
    set_toggle(I.ships, n.id)
  },
  intercept_roll() {
    const I = game.intercept
    if (!I || I.results.length || I.hex == null) return
    const units = (game.naval || []).filter(n => I.ships.includes(n.id))
    if (!units.length) return
    push_undo()
    I.results = interception_resolve(I.mission, I.hex, units, "declare")
    for (const r of I.results)
      log(`${r.id} 掷 ${r.dice} 骰 = ${r.total}，到拦截格 ${r.distance} 格 → ` +
        (r.arrive === 1 ? "第一轮到位" : r.arrive ? `第 ${r.arrive} 轮到位` : "无法拦截"))
    const arrived = I.results.some(r => r.arrive > 0)
    if (!arrived) {
      log("22.24A：全部拦截失败，视为未发生拦截，活动照常完成。")
      naval_mission_finish(I.mission, [])
      return
    }
    I.phase = "counter"
  },
  intercept_pass() {
    const I = game.intercept
    if (!I || I.results.length) return
    log("22.24A：对手放弃拦截，活动照常完成。")
    naval_mission_finish(I.mission, [])
  },
  counter_ship(id) {
    const I = game.intercept
    if (!I || I.phase !== "counter" || I.results.length) return
    const n = (game.naval || []).find(s => s.id === id)
    if (!n || !intercept_candidates(I.mission.side, I.mission).includes(n)) return
    set_toggle(I.ships, n.id)
  },
  counter_roll() {
    const I = game.intercept
    if (!I || I.phase !== "counter" || I.hex == null) return
    const units = (game.naval || []).filter(n => I.ships.includes(n.id) &&
      side_of_nation(n.nation) === I.mission.side)
    if (!units.length) return
    push_undo()
    const counter = interception_resolve(I.mission, I.hex, units, "counter")
    I.results.push(...counter)
    for (const r of counter)
      log(`反拦截 ${r.id} 掷 ${r.dice} 骰 = ${r.total} → ` +
        (r.arrive === 1 ? "第一轮到位（22.251）" : "未到位（22.252）"))
    this.intercept_continue()
  },
  counter_pass() { this.intercept_continue() },
  intercept_continue() {
    const I = game.intercept
    if (!I) { game.state = "move"; return }
    const engaged = (game.naval || []).filter(n => I.ships.includes(n.id) &&
      I.results.some(r => r.id === n.id && r.arrive === 1))
    for (const n of (game.naval || []).filter(n => I.ships.includes(n.id)))
      if (!engaged.includes(n)) n.moved = 1                 /* 迟到者本轮未到（22.24B） */
    const missionShips = (game.naval || []).filter(n => I.mission.ships.includes(n.id))
    if (engaged.length) {
      /* 22.141/22.26：拦截方与被拦截方在拦截格交战；记录各自的出发港供战后返航。 */
      for (const n of missionShips) n.ship_base = n.ship_base ?? I.mission.from
      for (const n of engaged) n.ship_base = n.ship_base ?? n.hex
      for (const n of [...engaged, ...missionShips]) n.hex = I.hex
      const sides = { AX: [], AW: [] }
      for (const n of [...missionShips, ...engaged]) sides[side_of_nation(n.nation)].push(n.id)
      naval_mission_finish(I.mission, engaged)
      naval_combat_begin(I.hex, sides, side_of_nation(engaged[0].nation))
      game.state = "naval_combat"
      log("22.141/22.251：" + engaged.map(n => n.id).join("、") + " 在 " + hex_name[I.hex] +
        " 与 " + I.mission.ships.join("、") + " 进入水面交战（22.31/22.54）")
      return
    }
    naval_mission_finish(I.mission, engaged)
  },
}

/* ---------- 22.5–22.7 水面交战 ---------- */
/* Naval Attack Table（§20.51/§22.55/§23.44）按印刷表逐行转写：每行 =（AS 列、FF 列、
 * 骰子 2..12+ 的命中数）。AS/FF 两列在印刷表里并排；本版水面交战只用 FF 列（舰队战力档），
 * AS 列留给 §23 空中攻击对海包。行序与印刷表一致，数值逐字抄录，未做插值。 */
const NAVAL_ATTACK_TABLE = [
  { as: "-",  ff: "1",     hits: [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1] },
  { as: "-",  ff: "2",     hits: [0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 2] },
  { as: "1",  ff: "3",     hits: [0, 0, 0, 0, 1, 1, 1, 1, 1, 2, 2] },
  { as: "-",  ff: "4",     hits: [0, 0, 0, 1, 1, 1, 1, 1, 2, 2, 3] },
  { as: "2",  ff: "5-6",   hits: [0, 0, 1, 1, 1, 1, 2, 2, 2, 3, 3] },
  { as: "3",  ff: "7-9",   hits: [1, 1, 1, 1, 2, 2, 2, 3, 3, 3, 4] },
  { as: "4",  ff: "10-12", hits: [1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 5] },
  { as: "5",  ff: "13-15", hits: [2, 2, 2, 3, 3, 3, 4, 4, 5, 5, 6] },
  { as: "6",  ff: "16-18", hits: [2, 2, 3, 3, 3, 4, 4, 5, 5, 6, 6] },
  { as: "7",  ff: "19-21", hits: [2, 3, 3, 3, 4, 4, 5, 5, 6, 6, 7] },
  { as: "8",  ff: "22-24", hits: [3, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7] },
  { as: "9",  ff: "25",    hits: [3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8] },
  { as: "10", ff: "-",     hits: [3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8] },
  { as: "11", ff: "-",     hits: [4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9] },
  { as: "12", ff: "-",     hits: [4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9] },
  { as: "13", ff: "-",     hits: [5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10] },
  { as: "14", ff: "-",     hits: [5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10] },
  { as: "15", ff: "-",     hits: [6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11] },
  { as: "16", ff: "-",     hits: [6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11] },
  { as: "17", ff: "-",     hits: [7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12] },
  { as: "18", ff: "-",     hits: [7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12] },
  { as: "19", ff: "-",     hits: [8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13] },
  { as: "20", ff: "-",     hits: [8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13] },
]
/* FF 档：低档逐格，之后按印刷表给的区间分档。 */
const NAT_FF_BUCKETS = [
  { max: 1, row: 0 }, { max: 2, row: 1 }, { max: 3, row: 2 }, { max: 4, row: 3 },
  { max: 6, row: 4 }, { max: 9, row: 5 }, { max: 12, row: 6 }, { max: 15, row: 7 },
  { max: 18, row: 8 }, { max: 21, row: 9 }, { max: 24, row: 10 }, { max: 25, row: 11 },
]
/* 22.552A：海军国籍 DRM 表。 */
const NAVAL_DRM = { jp: 3, de: 2, uk: 2, us: 2, sw: 2, au: 2, it: 1, fr: 1, ru: 0, gr: 0, ro: 0, sp: 0, tu: 0, ne: 0 }

/* 水面交战的行 = 印刷表 FF 列；超过 25 战力接印刷表后续行（26+ 的处理待与实表核对）。 */
function naval_attack_row(factors) {
  const f = Math.max(1, Math.floor(factors))
  for (const b of NAT_FF_BUCKETS) if (f <= b.max) return NAVAL_ATTACK_TABLE[b.row]
  return NAVAL_ATTACK_TABLE[Math.min(12 + (f - 26), NAVAL_ATTACK_TABLE.length - 1)]
}
/* 两骰 < 2 当 2；修正后超过 12 落 12+ 列（22.55）。 */
function naval_attack_hits(factors, dice) {
  const col = Math.min(10, Math.max(0, Math.floor(dice) - 2))
  return naval_attack_row(factors).hits[col]
}

/* ============================================================
 * 23.44 航空对海攻击（P2-N08）：Naval Attack Table 的 AS 列
 * ============================================================
 * 空袭按 23.44 每个目标掷两骰查印刷表的 AS 列；AS 列在前段与 FF 列合并的行上
 * 取 1..9，后段取 10..20（>20 取末行）。23.441A 用空军国籍 DRM，23.441B 用
 * 22.552A 的海军 DRM 作防守方修正。23.73 限制单次空袭机数。 */
const AIR_DRM = { de: 2, jp: 2, us: 2, uk: 2, fi: 2, sw: 2, au: 2, in: 2, it: 1, ru: 1, fr: 1, cn: 1 }
function naval_air_drm(nation) { return AIR_DRM[nation] ?? 0 }
function naval_air_attack_row(as) {
  const n = Math.max(1, Math.floor(as))
  const hit = NAVAL_ATTACK_TABLE.find(r => String(r.as) === String(n))
  if (hit) return hit
  return NAVAL_ATTACK_TABLE[NAVAL_ATTACK_TABLE.length - 1]
}
function naval_air_strike_hits(as, dice) {
  const col = Math.min(10, Math.max(0, Math.floor(dice) - 2))
  return naval_air_attack_row(as).hits[col]
}
/* 23.73：载机空袭 德/意/英/澳 ≤6、日/美 ≤10；陆基 ≤8；合并时日美陆基 NAS 可到 10。 */
function naval_air_strike_limit(nations, carrierOnly) {
  const jpus = (nations || []).some(n => n === "jp" || n === "us")
  if (carrierOnly) return jpus ? 10 : 6
  return jpus ? 10 : 8
}
/* 17.312：未受损快速航母可载「其战力数」的 NAS（按满编）；受损航母不能起降。 */
/* 19.6/23.416/23.154：舰载机损失的**逐舰审计**——把「航母上的可用 NAS」与「账本里记在该舰名下的
 * cap-air-combat 条目」并列出来，用于对账（本版舰载 NAS 没有独立算子，靠这张表保持可追溯）。 */
function naval_carrier_nas_audit(units) {
  const rows = []
  let consistent = true
  for (const u of units || []) {
    for (const sh of (u.opening_tf?.ships || [])) {
      if (sh.damaged || sh.sunk || !["cv", "cvl", "cvb"].includes(sh.code)) continue
      const name = sh.name || sh.code
      const cf = sh.cf || 0
      const lost = sh.nas_lost || 0
      const ledger = (game.air_losses || [])
        .filter(e => (e.nas != null || e.reason === "cap-air-combat" || e.reason === "counterair-cap-def") &&
          (e.tf == null || e.tf === u.id) && String(e.unit) === String(name))
        .reduce((n, e) => n + (e.n || 0), 0)
      if (lost !== ledger) consistent = false
      rows.push({ unit: u.id, ship: name, nation: u.nation, cf, lost, available: Math.max(0, cf - lost), ledger,
        units: (sh.nas_units || []).map(x => ({ id: String(x.id), cf: x.cf || 0 })) })
    }
  }
  return { rows, consistent, totalAvailable: rows.reduce((n, r) => n + r.available, 0) }
}
/* 19.6/23.154：全兵力核算——按国籍汇总「陆基战力 + 舰载可用 NAS」。 */
function air_force_totals() {
  const tot = {}
  const add = (nation, key, n) => {
    if (!nation || !n) return
    if (!tot[nation]) tot[nation] = { land: 0, carrier: 0 }
    tot[nation][key] += n
  }
  for (const a of (game.air || [])) if (!a.dead && (a.cf || 0) > 0) add(a.nation, "land", a.cf)
  for (const u of (game.naval || [])) {
    if (u.dead) continue
    for (const sh of (u.opening_tf?.ships || [])) {
      if (sh.damaged || sh.sunk || !["cv", "cvl", "cvb"].includes(sh.code)) continue
      add(u.nation, "carrier", Math.max(0, (sh.cf || 0) - (sh.nas_lost || 0)))
    }
  }
  return tot
}
/* 拍一张空军兵力快照，供之后与账本勾稽（game.air_force_history）。 */
function air_force_snapshot(label) {
  game.air_force_history = game.air_force_history || []
  const snap = {
    label: String(label || "snapshot"), turn: game.turn || 0,
    totals: air_force_totals(),
    ledgerIndex: (game.air_losses || []).length,
  }
  game.air_force_history.push(snap)
  return snap
}
/* 全量勾稽：把「快照 → 现在」的兵力差与这段时间的账本条目按国籍对比。 */
function air_force_reconcile(label) {
  const hist = game.air_force_history || []
  const key = String(label || "snapshot")
  let snap = null
  for (let i = hist.length - 1; i >= 0; i--) if (hist[i].label === key) { snap = hist[i]; break }
  if (!snap) return { ok: false, reason: "没有对应快照：" + key, rows: [], balanced: false }
  const now = air_force_totals()
  const entries = (game.air_losses || []).slice(snap.ledgerIndex)
  /* 账本按「落到舰上的 nas_lost」与「落到陆基算子」分开统计，才能抓出串账。 */
  const ledger = {}
  const bump = (nation, col, n) => {
    if (!nation || !n) return
    if (!ledger[nation]) ledger[nation] = { land: 0, carrier: 0 }
    ledger[nation][col] += n
  }
  for (const e of entries) {
    if (!e.nation || !e.n) continue
    /* cap-air-combat 是「记在航母/舰名」的舰载损失；其余都落在陆基算子上。 */
    bump(e.nation, (e.nas != null || e.reason === "cap-air-combat" || e.reason === "counterair-cap-def") ? "carrier" : "land", e.n)
  }
  const nations = new Set([...Object.keys(now), ...Object.keys(snap.totals), ...Object.keys(ledger)])
  const rows = []
  let balanced = true
  for (const nation of [...nations].sort()) {
    const t = (x, col) => (x && x[col]) || 0
    const beforeLand = t(snap.totals[nation], "land")
    const afterLand = t(now[nation], "land")
    const beforeCar = t(snap.totals[nation], "carrier")
    const afterCar = t(now[nation], "carrier")
    const rec = ledger[nation] || { land: 0, carrier: 0 }
    const land = { before: beforeLand, after: afterLand, delta: beforeLand - afterLand, ledger: rec.land }
    const carrier = { before: beforeCar, after: afterCar, delta: beforeCar - afterCar, ledger: rec.carrier }
    land.diff = land.delta - land.ledger
    carrier.diff = carrier.delta - carrier.ledger
    if (land.diff !== 0 || carrier.diff !== 0) balanced = false
    rows.push({
      nation,
      before: beforeLand + beforeCar, after: afterLand + afterCar,
      delta: (beforeLand - afterLand) + (beforeCar - afterCar),
      ledger: rec.land + rec.carrier,
      diff: land.diff + carrier.diff,
      land, carrier,
    })
  }
  return { ok: true, label: key, turn: snap.turn, rows, balanced, entries: entries.length }
}
/* 回合末自动勾稽：拿上一张 turn-end 快照与本回合末对比，不平衡就用 ⚠ 记日志。 */
function air_force_audit_turn_end() {
  const hist = game.air_force_history || []
  let prev = null
  for (let i = hist.length - 1; i >= 0; i--) if (hist[i].label === "turn-end") { prev = hist[i]; break }
  if (!prev) return null
  const r = air_force_reconcile("turn-end")
  game.air_audit_last = { turn: game.turn, balanced: r.balanced, rows: r.rows }
  if (!r.ok) return null
  if (!r.balanced) {
    log("⚠ 空军勾稽不平衡（第 " + prev.turn + "→" + game.turn + " 回合）：" +
      r.rows.filter(x => x.diff).map(x => x.nation + " 陆基差 " + x.land.diff + "/舰载差 " + x.carrier.diff).join("、"))
  } else if (r.entries > 0) {
    log("空军勾稽平衡（第 " + prev.turn + "→" + game.turn + " 回合，账本 " + r.entries + " 条）。")
  }
  return r
}

/* 23.154：舰载 NAS 的「逐枚」表示——每艘航母可带 s.nas_units = [{ id, cf }]。
 * 没有该字段时退回旧口径（cf − nas_lost），保证旧存档与旧测试照常跑。 */
/* 23.154：把 TF 里的逐枚 NAS 展平成一行行，供选兵/损失/审计使用。 */
/* 22.4422B：舰载 NAS 的搜索选兵——逐枚（逐舰/逐算子）分配，不再只按总数。 */
function carrier_ship(r) {
  const ships = combat_units_of([r.tf])[0]?.opening_tf?.ships || []
  // 其他舰艇沉没会改变数组下标，因此用舰名与 NAS 身份回查。
  return ships.find(ship => (ship.name || ship.code) === r.ship &&
    ship.nas_units?.some(n => String(n.id) === r.id))
}
function carrier_operational(r) {
  const ship = carrier_ship(r)
  return ship && !ship.sunk && !ship.damaged && !ship.nas_inverted
}
function carrier_ready(C, side, r) {
  if (!carrier_operational(r)) return 0
  const searched = C.search_carrier_used?.[side]?.[r.id] || 0
  return Math.max(0, r.cf - r.cap - r.counterair - r.aborted - r.strike - searched)
}
function naval_land_ready(C, a) {
  return Math.max(0, air_ready_cf(a) - (C.land_aborts?.[a.id] || 0) - (C.land_strikes?.[a.id] || 0))
}
function carrier_search_free_units(side, C) {
  const C0 = C || game.naval_combat
  if (!C0) return []
  const rows = C0.carrier_air?.[side]?.rows
  if (rows) return rows.map(r => ({ ...r, cf: carrier_ready(C0, side, r) })).filter(r => r.cf)
  const units = combat_units_of(C0.sides[side] || [])
  carrier_nas_materialize(units)
  const withheld = new Set(((C0.cap_withheld_ids) || []).map(String))
  const usedIds = new Set((((C0.search_carrier_used || {})[side]) ? Object.keys(C0.search_carrier_used[side]) : []).map(String))
  return carrier_nas_units_of(units)
    .filter(x => !withheld.has(x.id) && !usedIds.has(x.id))
    .sort((a, b) => (a.cf - b.cf) || String(a.id).localeCompare(String(b.id)))
}
function carrier_search_free_cf(side, C) {
  return carrier_search_free_units(side, C).reduce((n, x) => n + Math.max(0, x.cf || 0), 0)
}
/* 把 n 个搜索中队分配到具体 NAS 算子上（战力低的先派）；返回 { used:{id:cf}, left }。 */
function carrier_search_plan(side, C, n) {
  const used = {}
  let left = Math.max(0, Math.floor(n || 0))
  for (const x of carrier_search_free_units(side, C)) {
    if (left <= 0) break
    const take = Math.min(Math.max(0, x.cf || 0), left)
    if (take <= 0) continue
    used[x.id] = (used[x.id] || 0) + take
    left -= take
  }
  return { used, left }
}
function carrier_nas_units_of(units) {
  const out = []
  for (const u of (units || [])) {
    for (const sh of (u.opening_tf?.ships || [])) {
      if (sh.damaged || sh.sunk || !["cv", "cvl", "cvb"].includes(sh.code)) continue
      for (const x of (sh.nas_units || []))
        out.push({ id: String(x.id), cf: x.cf || 0, ship: sh.name || sh.code, shipRef: sh, unit: u.id })
    }
  }
  return out
}
function carrier_nas_available_of(sh) {
  if (!sh) return 0
  if (Array.isArray(sh.nas_units))
    return sh.nas_units.reduce((n, x) => n + Math.max(0, x.cf || 0), 0)
  return Math.max(0, (sh.cf || 0) - (sh.nas_lost || 0))
}
/* 把航母的可用 NAS 展开成逐枚算子（幂等；已有 nas_units 就跳过）。 */
function carrier_nas_materialize(units) {
  let made = 0
  for (const u of (units || [])) {
    for (const sh of (u.opening_tf?.ships || [])) {
      if (sh.damaged || sh.sunk || !["cv", "cvl", "cvb"].includes(sh.code)) continue
      if (Array.isArray(sh.nas_units)) continue
      const avail = Math.max(0, (sh.cf || 0) - (sh.nas_lost || 0))
      if (!avail) { sh.nas_units = []; continue }
      sh.nas_units = [{ id: "NAS" + (sh.name || sh.code), cf: avail }]
      made++
    }
  }
  return made
}
/* 从该舰的逐枚 NAS 里扣 n 点；返回实际扣掉的数量（无 nas_units 时返回 null 表示走旧口径）。 */
function carrier_nas_lose(sh, n, opts) {
  if (!sh || !Array.isArray(sh.nas_units)) return null
  const skip = new Set(((opts && opts.skipIds) || []).map(String))
  let left = Math.max(0, Math.floor(n || 0))
  for (const x of sh.nas_units) {
    if (left <= 0) break
    if (skip.has(String(x.id))) continue
    const take = Math.min(Math.max(0, x.cf || 0), left)
    x.cf = (x.cf || 0) - take
    left -= take
  }
  sh.nas_units = sh.nas_units.filter(x => (x.cf || 0) > 0)
  /* nas_lost 作为派生量保持同步，旧代码与审计都还看它。 */
  sh.nas_lost = Math.max(0, (sh.cf || 0) - carrier_nas_available_of(sh))
  return Math.max(0, Math.floor(n || 0)) - left
}
/* 23.46/23.461：被攻击的防守方航空可以撤离到射程内、有容量的友方空军基地。 */
const AIR_ESCAPE_RANGE = 3
function air_escape_used(x, nation) {
  return (game.air || []).filter(u => !u.dead && Number(u.hex) === Number(x))
    .reduce((n, u) => n + Math.max(0, u.cf || 0) * air_ppcf(u.code, u.nation), 0)
}
function escape_attacked_hexes() {
  return new Set((game.bases_attacked || [])
    .filter(r => r.phase === counterair_phase_key())
    .map(r => Number(r.hex)))
}
function air_escape_targets(a) {
  if (!a || a.dead || (a.cf || 0) <= 0) return []
  const attacked = escape_attacked_hexes()
  const side = side_of_nation(a.nation)
  const need = Math.max(0, a.cf || 0) * air_ppcf(a.code, a.nation)
  const start = Number(a.hex)
  const seen = new Set([start])
  const out = []
  const queue = [[start, 0]]
  while (queue.length) {
    const [x, d] = queue.shift()
    if (d > 0 && d <= AIR_ESCAPE_RANGE && x !== start) {
      if (attacked.has(x)) { /* 18.523：本阶段被打过的基地不能当避难所 */ }
      else if (controller_of(x) && side_of_nation(controller_of(x)) === side && hex_air_capacity(x, a.nation) > 0 &&
          hex_air_capacity(x, a.nation) - air_escape_used(x, a.nation) >= need) out.push(x)
    }
    if (d >= AIR_ESCAPE_RANGE) continue
    for (let dir = 0; dir < 6; dir++) {
      const y = getNeighbor(x, dir)
      if (y < 0 || seen.has(y)) continue
      if (!is_ground_hex(y)) continue
      seen.add(y)
      queue.push([y, d + 1])
    }
  }
  return out.sort((p, q) => p - q)
}
/* 23.461B：撤离的防守航空本轮剩余时间保持翻面。 */
function air_escape_apply(a, hex) {
  if (!a || a.dead) return null
  const targets = air_escape_targets(a)
  const x = Number(hex)
  if (!targets.includes(x)) return null
  a.hex = x
  a.inverted = 1
  a.escaped = 1
  log("23.461：" + a.id + " 撤离到 " + hex_name[x] + "（翻面，本回合剩余时间不再出动）。")
  return a
}
/* 23.462：被空袭的舰队可撤到射程外最近的友方港（21.3613、21.23 位移）。 */
function naval_escape_safe(x, side) {
  const foe = side === "AX" ? "AW" : "AX"
  for (const a of (game.air || [])) {
    if (a.dead || a.inverted) continue
    if (side_of_nation(a.nation) !== foe) continue
    if (!air_role_allows("strike_at_sea", a.code)) continue
    const sp = air_def(a.code, a.nation)?.speed || 3
    if (naval_air_hex_distance(a.hex, x, sp) != null) return false
  }
  for (const n of (game.naval || [])) {
    if (!n || n.hex == null) continue
    if (side_of_nation(n.nation) !== foe) continue
    if (hex_port[n.hex] === 1) continue          /* 港内的不算巡逻 */
    if (naval_air_hex_distance(n.hex, x, 3) != null) return false
  }
  return true
}
function naval_escape_targets(tf) {
  if (!tf) return []
  const side = side_of_nation(tf.nation)
  const out = []
  for (const x of all_hexes) {
    if (hex_port[x] !== 1) continue
    if (side_of_nation(controller_of(x)) !== side) continue
    if (naval_air_hex_distance(tf.hex, x, 99) == null) continue
    if (!naval_escape_safe(x, side)) continue
    const d = naval_air_hex_distance(tf.hex, x, 99)
    out.push({ hex: x, distance: d == null ? 999 : d })
  }
  return out.sort((p, q) => (p.distance - q.distance) || (p.hex - q.hex)).map(o => o.hex)
}
function naval_escape_apply(tf, hex) {
  if (!tf) return null
  const x = Number(hex)
  if (!naval_escape_targets(tf).includes(x)) return null
  const fromHex = Number(tf.hex)
  tf.hex = x
  tf.inverted = 1                                /* 21.233：位移后翻面 */
  tf.escaped = 1
  game.naval_escape_chase = (game.naval_escape_chase || []).concat({
    tf: tf.id, from: fromHex, to: x, phase: counterair_phase_key(),
  })
  log("23.462：" + tf.id + " 撤离到 " + hex_name[x] + "（按位移处理，翻面）。")
  return tf
}
/* 23.462B：撤离的舰队仍可被最初攻击其基地的陆基航空继续打击。 */
function naval_chase_targets(side) {
  const phase = counterair_phase_key()
  const usedIds = ((game.land_port_last && game.land_port_last.side === side) ?
    (game.land_port_last.used || []) : [])
  const pool = (game.air || []).filter(a => !a.dead && usedIds.includes(a.id))
  const out = []
  for (const r of (game.naval_escape_chase || [])) {
    if (r.phase !== phase) continue
    const tf = (game.naval || []).find(n => String(n.id) === String(r.tf))
    if (!tf || side_of_nation(tf.nation) === side) continue
    if (!pool.length) continue
    if (!land_port_foe_units(tf.hex, side).length) continue
    out.push({ tf: tf.id, hex: Number(tf.hex), from: r.from, units: pool.map(a => a.id) })
  }
  return out
}
function naval_chase(side, tfId, n) {
  const t = naval_chase_targets(side).find(o => String(o.tf) === String(tfId))
  if (!t) { log("23.462B：没有可追击的撤离舰队（需本阶段先空袭其原基地）。"); return null }
  const tf = (game.naval || []).find(n2 => String(n2.id) === String(tfId))
  const units = land_port_foe_units(tf.hex, side)
  const pool = (game.air || []).filter(a => !a.dead && t.units.includes(a.id))
  const squadrons = Math.min(8, Math.max(1, Math.floor(Number(n) || pool.length)), pool.length)
  const text = ["23.462B：追击撤离舰队 " + tf.id + "（在 " + (hex_name[tf.hex] || tf.hex) + "），派出 " + squadrons + " 个中队。"]
  const adLevel = naval_air_defense_level(units, true)
  const adDice = roll_die() + roll_die()
  const ad = naval_air_defense_roll(adLevel, adDice)
  const flying = Math.max(0, squadrons - ad.kill - ad.abort)
  text.push("23.42：防空等级 " + adLevel + " 掷 " + adDice + " → 击落 " + ad.kill + "、驱散 " + ad.abort + "，突防 " + flying)
  if (ad.kill > 0) land_port_attacker_losses(pool, ad.kill, tf.hex)
  let hits = 0
  if (flying > 0) {
    const drm = Math.max(...pool.map(a => naval_air_drm(a.nation)), 0) - naval_force_drm(units)
    const dice = roll_die() + roll_die()
    hits = naval_air_strike_hits(flying, dice + drm)
    text.push("23.53：行 " + flying + " 个中队 掷 " + dice + (drm ? (drm > 0 ? "+" : "") + drm : "") + " → " + hits + " 命中")
    if (hits > 0) {
      const target = combat_capitals(units).filter(c => !c.ship.damaged).sort(capital_rank)[0]
      if (target) naval_hit_named(target, hits, text)
      else naval_hit_light(units, hits, text)
    }
  }
  game.naval_chase_last = { side, tf: tf.id, hex: tf.hex, squadrons, hits }
  for (const line of text) log(line)
  return { tf: tf.id, hex: tf.hex, squadrons, hits }
}
/* 22.4422B/23.11：把一枚 NAS 算子的若干中队拆出来，单独派去搜索/掩护/攻击。 */
function air_split_nas(id, n) {
  const a = (game.air || []).find(x => String(x.id) === String(id))
  if (!a || a.dead) { log("22.4422B：没有这枚 NAS 可拆分。"); return null }
  if (String(a.code) !== "nas") { log("22.4422B：只有 NAS 算子可以拆出中队。"); return null }
  const k = Math.floor(Number(n) || 0)
  if (k <= 0 || k >= (a.cf || 0)) { log("22.4422B：拆出的中队数必须小于该算子的战力。"); return null }
  const made = make_air_counters("nas", a.nation, k, a.hex)
  if (!made.length) { log("22.4422B：拆分失败（没有可用的新算子编号）。"); return null }
  game.air = game.air || []
  for (const u of made) {
    u.inverted = a.inverted ? 1 : 0
    u.from_split = a.id
    game.air.push(u)
  }
  const unit = made[0]
  a.cf = (a.cf || 0) - k
  log("22.4422B：" + a.id + " 拆出 " + k + " 个中队（" + unit.id + "，剩 " + a.cf + "）。")
  return unit
}
/* 22.4422B：把拆出去的 NAS 中队合回原算子（拆分 的 逆操作）。 */
function air_merge_nas(id) {
  const base = (game.air || []).find(a => String(a.id) === String(id))
  if (!base || base.dead) { log("22.4422B：没有原 NAS 算子可合回。"); return null }
  const parts = (game.air || []).filter(a => !a.dead && String(a.from_split) === String(id))
  if (!parts.length) { log("22.4422B：没有拆出的中队可合回。"); return null }
  const cap = air_cf_cap("nas", base.nation) || 3
  let total = base.cf || 0
  let anyInv = !!base.inverted
  for (const p of parts) {
    total += p.cf || 0
    if (p.inverted) anyInv = true
    p.cf = 0
    p.dead = true
    p.merged_into = base.id
  }
  base.cf = Math.min(cap, total)
  base.inverted = anyInv ? 1 : 0
  /* 超过单枚算子容量时，多出来的部分留成新算子（22.4422B 允许拆合）。 */
  let extra = total - base.cf
  while (extra > 0) {
    const made = make_air_counters("nas", base.nation, Math.min(cap, extra), base.hex)
    for (const u of made) { u.inverted = anyInv ? 1 : 0; u.from_split = base.id; game.air.push(u) }
    extra -= Math.min(cap, extra)
  }
  log("22.4422B：" + parts.map(p => p.id).join("/") + " 合回 " + base.id + "（合 " + total + " 个中队）。")
  return base
}
/* 22.4422B：把某一枚具体 NAS 算子（陆基或舰载）派去搜索。 */
function air_search_unit(id) {
  const C = game.naval_combat
  if (!C || C.stage !== "air") { log("22.4422：只能在空袭阶段分配搜索中队。"); return null }
  const side = acting_side()
  const coverIds = new Set(((C.air_cover && C.air_cover.ids) || []).map(String))
  C.search_air = C.search_air || {}
  C.search_air_ids = C.search_air_ids || {}
  C.search_carrier = C.search_carrier || {}
  C.search_carrier_used = C.search_carrier_used || {}
  const land = naval_land_nas(side, C.hex, { includeAAF: true })
    .find(a => String(a.id) === String(id) && !a.inverted && air_role_allows("search", a.code))
  if (land) {
    if (coverIds.has(String(land.id))) { log("22.4422A：已派去掩护的算子不能再搜索。"); return null }
    const ids = new Set((C.search_air_ids[side] || []).map(String))
    if (ids.has(String(land.id))) { log("22.4422：这枚算子已经在搜索。"); return null }
    ids.add(String(land.id))
    C.search_air_ids[side] = [...ids]
    C.search_air[side] = (C.search_air[side] || 0) + Math.max(1, land.cf || 1)
    log("22.4422B：陆基 " + land.id + " 加入搜索（共 " + C.search_air[side] + " 个中队）。")
    return land
  }
  /* 舰载：按航母逐枚账本核对这枚 NAS 是否可用。 */
  const cvUnits = combat_units_of(((C.sides && C.sides[side]) || []).map(Number).filter(n => !Number.isNaN(n)))
  const cu = carrier_nas_units_of(cvUnits).find(u => String(u.id) === String(id))
  if (!cu) { log("22.4422B：这枚算子不在可搜索的陆基/舰载清单里。"); return null }
  const used = C.search_carrier_used[side] || {}
  if (used[cu.id] != null) { log("22.4422：这枚舰载 NAS 已经在搜索。"); return null }
  used[cu.id] = Math.max(1, cu.cf || 1)
  C.search_carrier_used[side] = used
  C.search_carrier[side] = Object.values(used).reduce((k, v) => k + v, 0)
  C.search_air[side] = (C.search_air[side] || 0) + used[cu.id]
  log("22.4422B：舰载 " + cu.id + " 加入搜索（共 " + C.search_air[side] + " 个中队）。")
  return cu.unit || cu
}
function naval_carrier_nas(units) {
  let n = 0
  for (const u of units)
    for (const s of (u.opening_tf?.ships || []))
      if (!s.damaged && !s.sunk && ["cv", "cvl", "cvb"].includes(s.code))
        n += carrier_nas_available_of(s)    /* 19.6/23.416：永久损失扣在载机上（逐枚或派生口径） */
  return n
}
/* 19.6/23.416：把 CAP 空战的击落损失永久记到防守方载机的 `nas_lost` 上（驱散不影响后续出击）。 */
/* 23.415C：空中掩护中队参战后的击落损失——按具体掩护算子扣，并记账。 */
function air_cover_losses_apply(cover, n) {
  const applied = []
  let left = Math.max(0, Math.floor(n || 0))
  if (!cover) return { applied, left }
  const hex = game.naval_combat ? Number(game.naval_combat.hex) : null
  for (const id of [...(cover.ids || [])]) {
    if (left <= 0) break
    const a = (game.air || []).find(x => String(x.id) === String(id))
    if (!a || a.dead || (a.cf || 0) <= 0) continue
    const take = Math.min(cover.used?.[id] ?? a.cf, a.cf || 0, left)
    a.cf = (a.cf || 0) - take
    left -= take
    if ((a.cf || 0) <= 0) a.dead = true
    air_loss_record(a, take, "cap-air-combat-cover", hex)
    applied.push({ unit: a.id, nation: a.nation, n: take })
  }
  const used = applied.reduce((sum, a) => sum + a.n, 0)
  cover.n = Math.max(0, Math.floor(Number(cover.n) || 0) - used)
  return { applied, left }
}
function naval_cap_losses_apply(units, elim, opts) {
  let left = Math.max(0, Math.floor(elim || 0))
  const applied = []
  /* 23.415A：被保留下来不参战的 CAP 中队不承受本次空战的击落。 */
  const skip = new Set(((opts && opts.skipIds) || []).map(String))
  for (const u of units) {
    for (const s of (u.opening_tf?.ships || [])) {
      if (left <= 0) break
      if (s.damaged || s.sunk || !["cv", "cvl", "cvb"].includes(s.code)) continue
      let avail = carrier_nas_available_of(s)
      if (skip.size && Array.isArray(s.nas_units)) {
        const freeCf = s.nas_units.reduce((n, x) => n + (skip.has(String(x.id)) ? 0 : Math.max(0, x.cf || 0)), 0)
        avail = Math.min(avail, freeCf)
      }
      if (avail <= 0) continue
      const take = Math.min(avail, left)
      /* 23.154：有逐枚算子就扣到算子（跳过保留的）；否则按派生量记 nas_lost。 */
      const viaUnits = carrier_nas_lose(s, take, opts)
      if (viaUnits == null) s.nas_lost = (s.nas_lost || 0) + take
      left -= take
      applied.push({ ship: s.name || s.code, n: take })
    }
  }
  return { applied, remaining: left }
}
/* 19.11/19.12：多轮空战——双方每轮各掷两骰，直到一方无中队（或被击落/驱散光）或达 maxRounds。
 * 返回逐轮结果与累计损失；驱散只让该中队退出本次空战，击落才是永久损失（19.6）。 */
function naval_air_combat_resolve(attSquadrons, attNations, defSquadrons, defNations, maxRounds, opts) {
  let att = Math.max(0, Math.floor(attSquadrons))
  let def = Math.max(0, Math.floor(defSquadrons))
  const rounds = []
  const total = { attElim: 0, attAbort: 0, defElim: 0, defAbort: 0 }
  const limit = Math.max(1, Math.min(8, Math.floor(maxRounds || 3)))
  while (rounds.length < limit && att > 0 && def > 0) {
    const r = naval_air_combat_round(att, attNations, def, defNations, opts)
    total.attElim += r.attackerLosses.elim
    total.attAbort += r.attackerLosses.abort
    total.defElim += r.defenderLosses.elim
    total.defAbort += r.defenderLosses.abort
    rounds.push({ ...r, attIn: att, defIn: def })
    att = Math.max(0, att - r.attackerLosses.elim - r.attackerLosses.abort)
    def = Math.max(0, def - r.defenderLosses.elim - r.defenderLosses.abort)
  }
  return { rounds, total, attLeft: att, defLeft: def }
}
/* 19.6/23.416：空战损失的持久账本（算子级记录）。若该格/该国有陆基 NAS 算子在册，
 * 损失直接扣到算子上（cf 减到 0 即阵亡）；没有算子时只记账本，由航母的 nas_lost 承担。 */
function naval_air_loss_add(nation, n, reason, hex) {
  if (!nation || !n) return null
  game.air_losses = game.air_losses || []
  const entry = { nation, code: "nas", n, reason: reason || "air-combat", turn: game.turn, hex: hex ?? null }
  game.air_losses.push(entry)
  let left = n
  const pool = (game.air || []).filter(a => a.nation === nation && a.code === "nas" && !a.dead &&
    (hex == null || a.hex === hex))
  for (const a of pool) {
    if (left <= 0) break
    const take = Math.min(left, a.cf || 0)
    a.cf = (a.cf || 0) - take
    left -= take
    if (a.cf <= 0) { a.cf = 0; a.dead = true }
  }
  entry.appliedToCounters = n - left
  return entry
}
/* 23.61C/18.2：某格可被反空袭的航空单位清单（只读目标枚举，机场防空等级另行判定）。 */
function counterair_targets(hex) {
  const units = (game.air || []).filter(a => a.hex === hex && !a.dead)
  return {
    hex,
    count: units.length,
    units: units.map(a => ({
      nation: a.nation, code: a.code, cf: a.cf || 0,
      inverted: !!a.inverted, id: a.id,
    })),
    nations: [...new Set(units.map(a => a.nation))],
  }
}

/* 23.61C/19.12B：反空袭——本方陆基 NAS 射程内、该格有敌方航空单位的目标列表。 */
function counterair_available(side) {
  const foe = side === "AX" ? "AW" : "AX"
  const hexes = [...new Set((game.air || [])
    .filter(a => !a.dead && a.hex && side_of_nation(a.nation) === foe)
    .map(a => a.hex))]
  const out = []
  for (const hex of hexes) {
    const nas = naval_land_nas(side, hex, { includeAAF: true })
    if (nas.length) out.push({ hex, nas: nas.reduce((n, a) => n + (a.cf || 0), 0), targets: counterair_targets(hex) })
  }
  return out
}
/* 反空袭结算（第一段）：按 19.12B 打**一轮**空战，双方击落/驱散按 19.6 落库；
 * 对地/机场受损（23.61C 的对地表）尚未接入，日志里明确写出。 */
/* 18.526：被驱散/放弃攻击的航空单位翻面到本方回合结束。按格或全国取未翻面的单位。 */
function air_invert_units(nation, n, hex) {
  let left = Math.max(0, Math.floor(n || 0))
  const out = []
  for (const a of (game.air || [])) {
    if (left <= 0) break
    if (a.dead || a.nation !== nation || a.inverted) continue
    if (hex != null && a.hex !== hex) continue
    a.inverted = 1
    left--
    out.push(a.id)
  }
  return { inverted: out.length, ids: out }
}
/* 23.412：反空袭没有对地攻击表——效果是空中战斗结果本身：防守方在**最后一轮**被驱散的单位翻面
 * （23.412A），攻击方被驱散的单位同样翻面（18.526）。机场容量/防空等级不参与反空袭空战。 */
/* 23.412B：防守方空战结果（击落+驱散）超过参战机数时，超出部分从打港内舰队的机群里扣。 */
function counterair_excess_of(defResult, counterairing) {
  return Math.max(0, Math.floor(defResult || 0) - Math.floor(counterairing || 0))
}
/* 23.61C 参战来源（18.51/18.52）：按给定单位 ID 或数量选出陆基 NAS，校验归属、射程、翻面。
 * 损失按 19.6 先落最低 DRM 国籍；混编余数顺延到下一个国籍，单个结果只分配一次。 */
/* 18.522：反空袭的决策方——防守方先决定（stage=defender），然后攻击方（stage=attacker）。 */
function counterair_decider_side(K) {
  if (!K) return null
  if (K.stage === "attacker") return K.side
  return K.side === "AX" ? "AW" : "AX"
}
function seat_side(current) {
  if (current == null || current === "Solo") return null
  const t = String(current).toLowerCase()
  if (t.includes("allied") || t === "aw" || t === "as") return "AW"
  if (t.includes("axis") || t === "ax") return "AX"
  return null
}
/* 18.522：当前席位是否有权做这次反空袭决策（Solo 恒可；双席只有决策方本人）。 */
function counterair_seat_ok(current) {
  const K = game.counterair
  if (!K) return false
  const my = seat_side(current == null ? game.active : current)
  if (my == null) return true
  return my === counterair_decider_side(K)
}
/* 18.52/23.153：只有被承诺的中队才计入战力与损失。 */
function counterair_committed(a, K) {
  const left = K && K.attSqLeft
  const base = K && K.attSq
  const raw = left && left[String(a.id)] != null ? left[String(a.id)] : (base ? base[String(a.id)] : null)
  return raw == null ? (a.cf || 0) : Math.max(0, Math.min(a.cf || 0, Math.floor(raw)))
}
function counterair_select(side, hex, ids, count) {
  const avail = naval_land_nas(side, Number(hex), { includeAAF: true })
  let picked = avail
  if (Array.isArray(ids) && ids.length) {
    const want = new Set(ids.map(String))
    picked = avail.filter(a => want.has(String(a.id)))
    if (picked.length !== want.size) return null       /* 有单位不在射程/已翻面/非本席位 */
  } else if (count) {
    picked = avail.slice(0, Math.max(0, Math.floor(count)))
  }
  if (!picked.length) return null
  /* 23.152B：参战的 AAF 拆成 AAS 后不得保留任何 AAS → 同射程内的 AAF 全部投入。 */
  if (picked.some(a => String(a.code) === "aaf")) {
    const have = new Set(picked.map(a => String(a.id)))
    for (const a of avail) if (String(a.code) === "aaf" && !have.has(String(a.id))) picked.push(a)
  }
  return picked.slice().sort((a, b) => naval_air_drm(b.nation) - naval_air_drm(a.nation))
}
function counterair_defenders(hex, side) {
  const foe = side === "AX" ? "AW" : "AX"
  return (game.air || []).filter(a => !a.dead && a.hex === Number(hex) && side_of_nation(a.nation) === foe)
}
/* P2-N25 A1/A2：逐单位可用战力 = cf − 已翻面点数（部分驱散只翻点数，未投入战力保留）。 */
function air_ready_cf(a) {
  if (!a || a.dead) return 0
  if (a.inverted) return 0
  return Math.max(0, (a.cf || 0) - Math.max(0, Math.floor(a.inverted_sq || 0)))
}
function air_invert_sq(a, n) {
  if (!a || a.dead || a.inverted) return 0
  const take = Math.min(Math.max(0, Math.floor(n || 0)), air_ready_cf(a))
  if (take <= 0) return 0
  a.inverted_sq = Math.max(0, Math.floor(a.inverted_sq || 0)) + take
  if (air_ready_cf(a) <= 0) { a.inverted = 1; a.inverted_sq = 0 }
  return take
}
function counterair_alive(ids) {
  const set = new Set((ids || []).map(String))
  return (game.air || []).filter(a => set.has(String(a.id)) && air_ready_cf(a) > 0)
}
/* 18.523：防守方脱离前必须有可用的受控机场——同阶段未被反空袭、在航程内、有容量。
 * 本版用「受控且有机场符号的格 + NAS 航程」近似，机场容量上限未逐点核算。 */
/* 18.523/18.11–18.13：基地还要有容量放得下全部幸存单位的航空点数。 */
function counterair_base_has_room(x, ptsByNation) {
  for (const [nation, pts] of Object.entries(ptsByNation || {})) {
    const cap = hex_air_capacity(x, nation)
    if (air_points_in_hex(x) + pts > cap) return false
  }
  return true
}
function counterair_is_transport(a) { return String(a.code) === "atr" }
function counterair_defender_strength(units) {
  const fight = (units || []).filter(a => !counterair_is_transport(a))
  const pool = fight.length ? fight : (units || [])
  return pool.reduce((n, a) => n + (a.cf || 0), 0)
}
function counterair_defender_order(units) {
  const list = (units || []).slice()
  const fighters = list.filter(a => !counterair_is_transport(a))
    .sort((a, b) => naval_air_drm(a.nation) - naval_air_drm(b.nation))
  const transports = list.filter(a => counterair_is_transport(a))
    .sort((a, b) => naval_air_drm(a.nation) - naval_air_drm(b.nation))
  return fighters.concat(transports)
}

/* ============================================================
 * 23.51–23.53 陆基航空对港内舰队空袭
 * ============================================================
 * 23.51：陆基航空对敌方港内舰队是进攻任务，在战斗阶段反空袭之后结算；
 *        陆基航空不与舰载机合打同一基地。
 * 23.52：可宣告为反空袭 / 对舰 / 两者（本版走「对舰」部分；反空袭部分用 23.51 的目标格反空袭）。
 * 23.53：每枚 AAF 或陆基 NAS 在 Naval Attack Table 上**算一个中队**；AA F 的损失按航空战力扣。 */
/* 逐算子账本对账：账本按国籍汇总、与算子战力减少量比对。 */
function air_losses_total(filter) {
  const rows = (game.air_losses || []).filter(e => !filter || filter(e))
  return rows.reduce((n, e) => n + (e.n || 0), 0)
}
function air_losses_summary() {
  const out = {}
  for (const e of (game.air_losses || [])) {
    const k = e.nation || "未记国籍"
    out[k] = out[k] || { n: 0, reasons: {} }
    out[k].n += e.n || 0
    out[k].reasons[e.reason || "?"] = (out[k].reasons[e.reason || "?"] || 0) + (e.n || 0)
  }
  return out
}
function air_losses_unattributed() {
  return (game.air_losses || []).map((e, i) => (!e.nation ? i : -1)).filter(i => i >= 0)
}

function land_port_foe_units(hex, side) {
  const foe = (side || acting_side()) === "AX" ? "AW" : "AX"
  return combat_units_of((game.naval || [])
    .filter(n => !n.dead && n.hex === Number(hex) && side_of_nation(n.nation) === foe)
    .map(n => n.id))
}
function land_port_targets(side) {
  const out = []
  if (!acting_side) return out
  for (const x of all_hexes) {
    if (!is_ground_hex(x) || !(hex_port[x] > 0)) continue
    const foeUnits = combat_units_of((game.naval || [])
      .filter(n => !n.dead && n.hex === x && side_of_nation(n.nation) !== side)
      .map(n => n.id))
    if (!foeUnits.length) continue
    const pool = naval_land_nas(side, x, { includeAAF: true }).filter(a => air_ready_cf(a) > 0)
    if (!pool.length) continue
    out.push({ hex: x, units: pool.map(a => a.id), squadrons: Math.min(8, pool.reduce((sum, a) => sum + air_ready_cf(a), 0)),
      sorties: (game.land_port_attack && Number(game.land_port_attack.hex) === x) ? (game.land_port_attack.sorties || 0) : 0 })
  }
  return out.sort((a, b) => a.hex - b.hex)
}
/* 23.53：攻击方按航空战力承受防空损失。 */
function land_port_attacker_losses(pool, n, hex, reason) {
  let left = Math.max(0, Math.floor(n || 0))
  const lost = []
  for (const a of pool) {
    if (left <= 0) break
    const take = Math.min(a.cf || 0, left)
    if (take <= 0) continue
    a.cf = (a.cf || 0) - take
    left -= take
    lost.push({ id: a.id, cf: take })
    if (a.cf <= 0) { a.cf = 0; a.dead = true }
  }
  if (lost.length) {
    game.air_losses = game.air_losses || []
    const byId = new Map(pool.map(a => [a.id, a]))
    for (const l of lost) {
      const a = byId.get(l.id)
      game.air_losses.push({ nation: (a && a.nation) || null, code: (a && a.code) || "aaf",
        n: l.cf, reason: reason || "land-port-ad", turn: game.turn, hex, unit: l.id })
    }
    log("23.53：防空损失按航空战力扣 " + lost.reduce((k, l) => k + l.cf, 0) + " 点（" +
      lost.map(l => l.id + " −" + l.cf).join("、") + "）。")
  }
  return lost
}
function land_port_declared(x) {
  const A = game.land_port_attack
  return A && Number(A.hex) === Number(x) ? A : null
}
/* 23.52/23.411：港内攻击的公开动作列表（空军段与战斗阶段共用）。
 * 声明后按用途锁定入口：mixed 必须先反空袭再对舰；全反空袭声明后不再对舰。 */
function land_port_actions(side) {
  for (const t of land_port_targets(side)) {
    const A = land_port_declared(t.hex)
    if (!A) {
      for (const m of ["counterair", "naval"]) gen_action('land_port_split', t.hex + ":" + m)
      for (let r = 1; r <= t.squadrons; r++) gen_action('land_port_split', t.hex + ":mixed:" + r)
      continue
    }
    if (A.side && A.side !== side) continue                 /* 防守方不能继承攻击方的分配 */
    const waveNo = A.waveNo || 1
    const tag = A.id + ":" + waveNo + ":" + t.hex
    if (A.mode !== "naval" && !A.counterairDone)
      for (let n = 1; n <= t.squadrons; n++) gen_action('land_port_counterair', tag + ":" + n)
    const navalOpen = A.mode !== "counterair" && !A.navalDone && (A.mode === "naval" || A.counterairDone)
    if (A.mode !== "counterair" && A.navalDone && A.sortieOpen)
      gen_action('land_port_next_wave', A.id + ":" + (waveNo + 1) + ":" + t.hex)
    if (navalOpen) for (let n = 1; n <= t.squadrons; n++) gen_action('land_port_strike', tag + ":" + n)
  }
}
function land_port_split(side, hex, arg) {
  const x = Number(hex)
  if (!is_ground_hex(x) || !(hex_port[x] > 0)) { log("23.52：陆基港内攻击的目标必须是港口格。"); return null }
  if (!land_port_foe_units(x, side).length) { log("23.52：该港没有敌方舰队。"); return null }
  const mode = String(arg || "")
  const m = /^mixed:(\d+)$/.exec(mode)
  let n = 0
  if (mode !== "counterair" && mode !== "naval" && !m) { log("23.52：港内攻击分配只能是 counterair / mixed:N / naval。"); return null }
  if (m) n = Math.min(8, Math.max(0, Math.floor(Number(m[1]))))
  const prev = land_port_declared(x)
  if (prev && (prev.counterairDone || prev.navalDone || (prev.waves || []).length)) {
    log("23.52：本次港内攻击（" + (prev.id || "?") + "）已开始结算，不能再改宣告。")
    return null
  }
  game.land_port_seq = (game.land_port_seq || 0) + 1
  game.land_port_attack = { id: "LPA" + game.land_port_seq, hex: x, side, mode: m ? "mixed" : mode, n,
    counterairDone: false, navalDone: false, closed: false,
    counterairUsed: 0, navalUsed: 0, navalHits: 0, wave: 0, waveNo: 1, waves: [], overflow: 0,
    pendingResult: null, defenseWaves: {},
    counterairGroup: [], navalGroup: [] }
  log("23.52/23.411：" + (hex_name[x] || x) + " 陆基港内攻击宣告为 " +
    ({ counterair: "全部反空袭", naval: "全部对舰", mixed: "部分反空袭（保留 " + n + " 个中队）" })[game.land_port_attack.mode] + "。")
  return game.land_port_attack
}
/* 23.54：公开动作携带 攻击ID/波次ID；与当前待办不一致即为过期动作，不能掷骰或改状态。 */
function land_port_stale(A, ctx, use) {
  if (!A || !ctx) return null
  if (String(A.id) !== String(ctx.id) || Number(A.waveNo || 1) !== Number(ctx.wave)) {
    log("23.54：过期动作（" + (ctx.id || "?") + " 波次 " + ctx.wave + "）已忽略：当前为 " +
      (A.id || "?") + " 波次 " + (A.waveNo || 1) + "，未掷骰、未扣战力。")
    return true
  }
  return false
}
/* 23.52/23.53：反空袭部分——交给 18.51 的反空袭流程，结算完后在 counterair_finish 里记账。 */
/* 一次冻结参战数量，后续每次结算只能消耗名单中的剩余中队。 */
function air_commit(pool, count, strength = air_ready_cf) {
  const rows = []
  for (const a of pool) {
    if (count <= 0) break
    const committed = Math.min(count, strength(a))
    if (committed <= 0) continue
    rows.push({ a, committed, left: committed, elim: 0, abort: 0 })
    count -= committed
  }
  return rows
}

function air_apply_result(rows, elim, abort, kill) {
  const applied = { elim: 0, abort: 0 }
  for (const row of rows) {
    const lost = Math.min(row.left, elim - applied.elim)
    if (lost > 0) kill(row.a, lost)
    row.elim += lost
    row.left -= lost
    applied.elim += lost
    const stopped = Math.min(row.left, abort - applied.abort)
    row.abort += stopped
    row.left -= stopped
    applied.abort += stopped
  }
  return applied
}

function land_air_kill(a, n, reason, hex) {
  a.cf -= n
  if (!a.cf) a.dead = true
  air_loss_record(a, n, reason, hex)
}

function port_air_finish(rows, reason) {
  return rows.map(({ a, committed, elim, abort, left }) => {
    if (air_invert_sq(a, a.code === "aaf" ? a.cf : committed - elim)) a.inverted_reason = reason
    return { id: a.id, code: a.code, nation: a.nation, cf: a.cf, committed, elim, abort,
      survived: left, ready: air_ready_cf(a) }
  })
}

function land_port_counterair(side, hex, n, ctx) {
  const x = Number(hex)
  const A = land_port_declared(x)
  if (land_port_stale(A, ctx, "counterair")) return null
  if (A && A.counterairDone) { log("23.411C：本次港内攻击的反空袭部分已结算，不能重复。"); return null }
  if (A && A.mode === "naval") { log("23.411A：本次港内攻击已宣告全部对舰，不再反空袭。"); return null }
  /* counterair_defenders(hex, 攻击方) 自己推导敌方；这里传攻击方，不能传 foeside。 */
  const def = counterair_defenders(x, side)
  const foeUnits = land_port_foe_units(x, side)
  const carrierDef = land_port_carrier_def(x, side)
  const carrierSq = carrierDef.sq
  if (!def.length && carrierSq > 0) {
    /* 23.411A/B：港内只有航母载机可反空袭——打一轮空战，击落落回载机（19.6/23.416）。 */
    const pool = naval_land_nas(side, x, { includeAAF: true }).filter(a => air_ready_cf(a) > 0)
    if (!pool.length) { log("23.51：射程内没有未翻面的陆基航空可用。"); return null }
    let want = Math.min(8, Math.max(1, Math.floor(Number(n) || pool.length)))
    if (A && A.mode === "mixed") {
      const totalSq = pool.reduce((sum, a) => sum + air_ready_cf(a), 0)
      want = Math.max(1, Math.min(want, Math.max(0, totalSq - Math.max(0, Math.floor(Number(A.n) || 0)))))
    }
    const fly = air_commit(pool, want)
    want = fly.reduce((sum, row) => sum + row.committed, 0)
    const lossFrom = (game.air_losses || []).length
    const attNations = [...new Set(fly.map(row => row.a.nation))]
    const defNations = [...new Set(foeUnits.map(u => u.nation))]
    const res = naval_air_combat_resolve(want, attNations, carrierSq, defNations, 1, { attDrm: 0, defDrm: 0 })
    const text = ["23.411A/B：港内航母载机 " + carrierSq + " 中队应战（攻击方 " + want + " 中队，单轮）→ 攻击方损失 击落 " +
      res.total.attElim + "/驱散 " + res.total.attAbort + "，防守方 击落 " + res.total.defElim + "/驱散 " + res.total.defAbort]
    air_apply_result(fly, res.total.attElim, res.total.attAbort,
      (a, lost) => land_air_kill(a, lost, "port-air-combat", x))
    const details = port_air_finish(fly, "counterair")
    const defenders = port_carrier_defense(foeUnits, res.total.defElim, res.total.defAbort, "cap-air-combat", x)
    for (const d of defenders)
      text.push("23.416：港内载机击落 " + d.elim + "，驱散 " + d.abort + "（" + d.id + "）。")
    const cbElim = res.total.attElim || 0
    const cbAbort = res.total.attAbort || 0
    const cbAbsorbedElim = Math.min(cbElim, want)
    const cbAbsorbedAbort = Math.min(cbAbort, Math.max(0, want - cbAbsorbedElim))
    const cbExcessElim = Math.max(0, cbElim - cbAbsorbedElim)
    const cbExcessAbort = Math.max(0, cbAbort - cbAbsorbedAbort)
    const excess = cbExcessElim + cbExcessAbort
    if (A) {
      A.counterairDone = true
      A.counterairGroup = details.map(d => d.id)
      A.defAirUsed = true
      A.defenseWaves = A.defenseWaves || {}
      A.defenseWaves[A.waveNo || 1] = {
        wave: A.waveNo || 1, source: "carrier", sq: carrierSq,
        kill: cbElim, abort: cbAbort, units: foeUnits.map(u => u.id),
      }
      A.overflow = excess
      A.pendingResult = { elim: cbExcessElim, abort: cbExcessAbort }
      if (A.mode === "counterair") A.closed = true
      A.wave = (A.wave || 0) + 1
      A.waves = (A.waves || []).concat({
        attackId: A.id, hex: x, side, wave: A.wave, mode: A.mode, role: "counterair",
        waveId: A.waveNo || 1, counterairUnits: A.counterairGroup.slice(), counterairCommitted: want,
        counterairDetails: details, defenderDetails: defenders, losses: (game.air_losses || []).slice(lossFrom),
        dice: [res.rounds[0].aDice, res.rounds[0].dDice],
        defenderSource: "carrier",
        defenderResult: { elim: res.total.attElim || 0, abort: res.total.attAbort || 0 },
        overflow: excess, pendingAfter: { elim: cbExcessElim, abort: cbExcessAbort }, defenderPool: carrierSq,
      })
      if (excess > 0) text.push("23.412B：本波防守待分配余量 击落 " + cbExcessElim + "/驱散 " + cbExcessAbort + "，留给同波对舰机群。")
    }
    game.bases_attacked = (game.bases_attacked || []).concat({ hex: x, phase: counterair_phase_key() })
    const inv = details.reduce((sum, d) => sum + d.committed - d.elim, 0)
    if (inv) text.push("18.72B：" + inv + " 个参战中队翻面。")
    for (const line of text) log(line)
    return res
  }
  if (!def.length) { log("23.152B：该港没有可反空袭的敌方航空单位（空机场请用 18.521D）。"); return null }
  /* 23.411B：宣告为「部分反空袭」时，反空袭部分只能用 总中队数 − 保留中队数 的份额。 */
  let ids = null
  if (A && A.mode === "mixed") {
    const pool = naval_land_nas(side, x, { includeAAF: true }).filter(a => !a.inverted)
    const totalSq = pool.reduce((sum, a) => sum + air_ready_cf(a), 0)
    const budget = Math.min(Number(n) || 8, 8, totalSq - A.n)
    const committed = air_commit(pool, budget)
    const picked = committed.map(f => f.a.id)
    const used = committed.reduce((sum, f) => sum + f.committed, 0)
    n = used
    if (!picked.length) { log("23.411B：保留的中队已占满，反空袭部分没有可用航空。"); return null }
    ids = picked
    if (A) A.counterairGroup = picked.slice()
    log("23.411B：反空袭部分用 " + picked.join("/") + "（共 " + used + " 个中队，其余 " + Math.max(0, totalSq - used) + " 个中队对舰）。")
  }
  game.bases_attacked = (game.bases_attacked || []).concat({ hex: x, phase: counterair_phase_key() })
  game.land_port_counterair_pending = A ? A.id : "pending"
  const res = counterair_strike(side, x, n, ids, A ? {
    carrierSq: carrierDef.sq,
    carrierTfIds: carrierDef.tfIds,
  } : {})
  delete game.land_port_counterair_pending
  if (!res) { if (A) A.portCounterair = false; return null }
  if (A) A.counterairDone = true
  return res
}
/* 23.412B：防守方结果（对来袭机的击落+驱散）超过本波反空袭参战机数 → 溢出到同波对舰。 */
function land_port_overflow(elim, abort, committed) {
  return Math.max(0, (Number(elim) || 0) + (Number(abort) || 0) - Math.max(0, Number(committed) || 0))
}
/* 23.412/17.3126：港内防守航空——合格的未翻面陆基航空 + 港内载机（按中队计）。 */
/* §23.412A 仅在实际续波时撤销上一波防守方的临时驱散。 */
function port_resume_defenders(A) {
  for (const d of A.resumeDefenders || []) {
    if (d.tf != null) {
      const ship = combat_units_of([d.tf])[0]?.opening_tf?.ships.find(s => (s.name || s.code) === d.id)
      if (!ship || ship.sunk) continue
      ship.nas_inverted = 0
      ship.nas_inverted_sq = d.previous
      if (!d.previous) delete ship.nas_inverted_until
    } else {
      const a = game.air.find(u => u.id === d.id)
      if (!a || a.dead || a.hex !== A.hex) continue
      a.inverted = 0
      a.inverted_sq = d.previous
    }
  }
  delete A.resumeDefenders
}

function port_carrier_defense(units, elim, abort, reason, hex) {
  const ships = []
  for (const u of units) for (const ship of u.opening_tf?.ships || []) {
    if (ship.sunk || ship.damaged || ship.nas_inverted || !["cv", "cvl", "cvb"].includes(ship.code)) continue
    ships.push({ ship, nation: u.nation, tf: u.id })
  }
  const rows = air_commit(ships, Infinity, ({ ship }) => carrier_nas_available_of(ship) - (ship.nas_inverted_sq || 0))
  air_apply_result(rows, elim, abort, ({ ship, nation }, n) => {
    if (carrier_nas_lose(ship, n) == null) ship.nas_lost = (ship.nas_lost || 0) + n
    air_loss_record_plain({ nation, code: "nas", n, reason, hex, unit: ship.name || ship.code })
  })
  return rows.map(({ a, committed, elim, abort, left }) => {
    const ship = a.ship
    if (abort) {
      const A = land_port_declared(hex)
      if (A) {
        A.resumeDefenders = A.resumeDefenders || []
        A.resumeDefenders.push({ tf: a.tf, id: ship.name || ship.code, previous: ship.nas_inverted_sq || 0 })
      }
      ship.nas_inverted_sq = (ship.nas_inverted_sq || 0) + abort
      if (!left) ship.nas_inverted = 1
      ship.nas_inverted_until = (game.turn || 0) + 1
    }
    return { id: ship.name || ship.code, nation: a.nation, committed, elim, abort, ready: left }
  })
}

function land_port_carrier_def(x, side) {
  let sq = 0
  const tfIds = []
  for (const u of land_port_foe_units(x, side)) {
    tfIds.push(u.id)
    for (const sh of (u.opening_tf?.ships || [])) {
      if (sh.damaged || sh.sunk || !["cv", "cvl", "cvb"].includes(sh.code)) continue
      if (sh.nas_inverted) continue                  /* 23.412A/18.71：翻面的载机不参战 */
      sq += Math.max(0, carrier_nas_available_of(sh) - (sh.nas_inverted_sq || 0))
    }
  }
  return { sq, tfIds }
}
function land_port_def_air(x, side) {
  const units = []
  let landSq = 0
  for (const a of (game.air || [])) {
    if (a.dead || a.hex == null || Number(a.hex) !== Number(x)) continue
    if (side_of_nation(a.nation) === side) continue
    if (air_ready_cf(a) <= 0) continue              /* 23.412A：翻面/部分翻面的防守航空只剩可用点 */
    if (!/^aas/.test(String(a.code)) && String(a.code) !== "nas" && String(a.code) !== "aaf") continue
    units.push(a.id)
    landSq += String(a.code) === "aaf" ? Math.min(3, air_ready_cf(a)) : air_ready_cf(a)
  }
  const carrierSq = land_port_carrier_def(x, side).sq
  return { units, landSq, carrierSq, total: landSq + carrierSq }
}
function land_port_strike(side, hex, n, ctx) {
  const x = Number(hex)
  if (!is_ground_hex(x) || !(hex_port[x] > 0)) { log("23.51：陆基港内空袭的目标必须是港口格。"); return null }
  const foeUnits = land_port_foe_units(x, side)
  if (!foeUnits.length) { log("23.51：该港没有敌方舰队，不能做港内对舰空袭。"); return null }
  /* 23.411A/C：先看这次港内攻击的分配与是否已结算（在检查机数之前）。 */
  const A0 = land_port_declared(x)
  if (land_port_stale(A0, ctx, "naval")) return null
  /* 23.54：本波已结算 → 只能先「发起下一波」；过期/重送动作不掷骰。 */
  if (A0 && A0.navalDone) {
    if (!A0.sortieOpen)
      log("23.411C：本次港内攻击的对舰部分已结算，没有幸存航空可再出击。")
    else
      log("23.54：本波（" + A0.id + " 波次 " + (A0.waveNo || 1) + "）已结算；要打第 " +
        ((A0.waveNo || 1) + 1) + " 波请先「发起下一波」。")
    return null
  }
  if (A0 && A0.mode === "counterair") { log("23.411A：本次港内攻击已宣告全部反空袭，不再对舰。"); return null }
  if (A0 && A0.mode === "mixed" && !A0.counterairDone) {
    log("23.411B：混合攻击先结算同波反空袭（单轮），再对舰。")
    return null
  }
  const pool = naval_land_nas(side, x, { includeAAF: true }).filter(a => !a.inverted)
  if (!pool.length) { log("23.51：射程内没有未翻面的陆基航空可用。"); return null }
  const A = A0
  const lossFrom = (game.air_losses || []).length
  const prior = new Set(A?.waveNo === 1 ? A.counterairGroup : [])
  pool.sort((a, b) => Number(prior.has(a.id)) - Number(prior.has(b.id)))
  const fly = air_commit(pool, Math.min(8, Math.max(1, Math.floor(Number(n) || pool.length))))
  const dispatched = fly.reduce((sum, f) => sum + f.committed, 0)
  const text = ["23.51 陆基港内空袭 " + (hex_name[x] || x) + "：派出 " + dispatched + " 个中队。"]
  const applyFly = (elim, abort, reason) => air_apply_result(fly, elim, abort,
    (a, lost) => land_air_kill(a, lost, reason, x))
  const pending = A?.pendingResult || (A?.overflow ? { elim: A.overflow, abort: 0 } : null)
  let pendingApplied = null
  let overflowUnits = []
  if (pending && (pending.elim || pending.abort)) {
    pendingApplied = applyFly(pending.elim, pending.abort, "port-overflow-kill")
    pendingApplied.unused = { elim: pending.elim - pendingApplied.elim, abort: pending.abort - pendingApplied.abort }
    overflowUnits = fly.filter(f => f.elim || f.abort).map(f => f.a.id)
    text.push("23.412B：本波待分配 击落 " + pending.elim + "/驱散 " + pending.abort +
      " → 对舰组 击落 " + pendingApplied.elim + "/驱散 " + pendingApplied.abort + "。")
    A.pendingResult = null
    A.overflow = 0
    A.overflowUnits = overflowUnits
  }
  let flySq = fly.reduce((sum, f) => sum + f.left, 0)
  const defAir = A?.defAirUsed || A?.defenseWaves?.[A.waveNo || 1]
    ? { total: 0, units: [], landSq: 0, carrierSq: 0 }
    : land_port_def_air(x, side)
  const defAirSq = defAir.total
  let defRoll = null
  if (A && A.defAirUsed) text.push("23.413：同一批港内防守航空在本次攻击中只结算一次，本波不再掷骰。")
  else if (defAir.landSq + defAir.carrierSq > 0)
    text.push("23.412：港内防守航空 " + defAir.total + " 中队（陆基 " + defAir.landSq +
      " + 载机 " + defAir.carrierSq + "），单边掷骰。")
  if (defAirSq > 0 && flySq > 0) {
    const defNations = [...new Set([...defAir.units.map(id => {
      const a = (game.air || []).find(z => String(z.id) === String(id))
      return a ? a.nation : null
    }).filter(Boolean), ...foeUnits.map(u => u.nation)])]
    const r = naval_air_combat_round(flySq, [...new Set(fly.filter(f => f.left).map(f => f.a.nation))],
      defAirSq, defNations, { attDrm: 0, defDrm: 0 })
    /* 单边骰：只采用防守方的战果，攻击方的骰不生效（攻击方此时未还击）。 */
    const attElim = r.attackerLosses.elim
    const attAbort = r.attackerLosses.abort
    const applied = applyFly(attElim, attAbort, "port-air-combat")
    flySq = Math.max(0, flySq - applied.elim - applied.abort)
    text.push("23.412B：港内防守航空 " + defAirSq + " 中队单边掷骰 → 攻击方 击落 " +
      applied.elim + "/驱散 " + applied.abort + "，突防 " + flySq + " 个中队")
    defRoll = { dice: r.dDice, raw: r.attackerLosses, sq: defAirSq, kill: applied.elim, abort: applied.abort, penetration: flySq, units: defAir.units.slice() }
    if (A) { A.defAirUsed = true; A.defAirLast = Object.assign({ wave: A.waveNo || 1 }, defRoll) }
  }
  let fleetDefense = null
  let attackRoll = null
  const reachedFleet = flySq
  let penetration = flySq
  let hits = 0
  if (flySq > 0) {
    /* 23.42/23.53：防空骰——港内防空等级含港口 +2。 */
    const adLevel = naval_air_defense_level(foeUnits, true)
    const adDice = roll_die() + roll_die()
    const ad = naval_air_defense_roll(adLevel, adDice)
    const adApplied = applyFly(ad.kill, ad.abort, "land-port-ad")
    fleetDefense = { level: adLevel, dice: adDice, raw: ad, ...adApplied }
    flySq = Math.max(0, flySq - adApplied.elim - adApplied.abort)
    penetration = flySq
    text.push("23.42：防空等级 " + adLevel + " 掷 " + adDice + " → 击落 " + adApplied.elim + "、驱散 " + adApplied.abort + "，突防 " + penetration + " 个中队")
    if (penetration > 0) {
      const drm = Math.max(...fly.filter(f => f.left).map(f => naval_air_drm(f.a.nation)), 0) - naval_force_drm(foeUnits)
      const dice = roll_die() + roll_die()
      attackRoll = { dice, drm }
      hits = naval_air_strike_hits(penetration, dice + drm)
      text.push("23.53：Naval Attack Table 行 " + penetration + " 个中队 掷 " + dice +
        (drm ? (drm > 0 ? "+" : "") + drm : "") + " → " + hits + " 命中")
      if (hits > 0) {
        const target = combat_capitals(foeUnits).filter(c => !c.ship.damaged).sort(capital_rank)[0]
        if (target) naval_hit_named(target, hits, text)
        else naval_hit_light(foeUnits, hits, text)
      }
    }
  }
  const navalDetails = port_air_finish(fly, "land-port")
  const used = navalDetails.map(d => d.id)
  if (penetration === 0) text.push("23.412B：本波无突防（对舰机群被全部击落/驱散），本波收尾。")
  if (used.length) text.push("18.42：参战陆基航空翻面（" + used.join("/") + "）。")
  game.bases_attacked = (game.bases_attacked || []).concat({ hex: x, phase: counterair_phase_key() })
  if (A) {
    A.pendingResult = null
    A.navalDone = true
    A.navalUsed = (A.navalUsed || 0) + dispatched
    A.navalHits = (A.navalHits || 0) + hits
    A.sorties = (A.sorties || 0) + 1
    A.wave = (A.wave || 0) + 1
    if (defRoll) {
      A.defenseWaves = A.defenseWaves || {}
      A.defenseWaves[A.waveNo || 1] = Object.assign({ wave: A.waveNo || 1, source: "naval" }, defRoll)
    }
    A.waves = (A.waves || []).concat({
      attackId: A.id, hex: x, side, wave: A.wave, mode: A.mode, waveId: (A.waveNo || 1),
      navalUnits: used.slice(), squadrons: penetration, dispatched, hits, role: "naval", defense: defRoll,
      navalDetails, fleetDefense, attackRoll,
      noPenetration: penetration === 0, overflowUnits: overflowUnits.slice(),
      overflowApplied: pendingApplied ? { elim: pendingApplied.elim, abort: pendingApplied.abort, unused: pendingApplied.unused } : null,
      /* 23.412B/23.42/23.53：本波的逐单位损失（从空军账本里取本格新增条目）。 */
      losses: (game.air_losses || []).slice(lossFrom)
        .filter(e => Number(e.hex) === Number(x))
        .map(e => ({ unit: e.unit, code: e.code, n: e.n, reason: e.reason })),
    })
    /* 23.54：还有未翻面的可用航空就允许下一波。 */
    A.sortieOpen = naval_land_nas(side, x, { includeAAF: true }).filter(a => !a.inverted).length > 0
  }
  if (A) A.navalGroup = used.slice()
  game.land_port_last = { hex: x, side, squadrons: penetration, dispatched, hits, used, noPenetration: penetration === 0 }
  for (const line of text) log(line)
  return { hex: x, squadrons: reachedFleet, penetration, hits, used }
}

/* 18.521D：对不含航空单位的敌机场反空袭——不让它成为 18.523 的避难所。
 * 同一阶段内被反空袭过的基地，18.523 撤离时不能选。 */
function counterair_phase_key() { return (game.state || "") + ":" + game.turn + ":" + (game.phasing || "") }
function counterair_denied_hexes(side) {
  const key = counterair_phase_key()
  return (game.counterair_denied || [])
    .filter(d => d.phase === key && (side == null || d.side === side))
    .map(d => d.hex)
}
function counterair_deny(side, hex) {
  const x = Number(hex)
  const foe = side === "AX" ? "AW" : "AX"
  if (!is_ground_hex(x) || !hex_air_capacity(x)) { log("18.521D：该格不是机场，不能反空袭空机场。"); return null }
  if (side_of_nation(controller_of(x)) !== foe) { log("18.521D：只能对敌方机场做空机场反空袭。"); return null }
  if ((game.air || []).some(a => !a.dead && a.hex === x && side_of_nation(a.nation) === foe)) {
    log("18.521D：该格有敌方航空单位，应按普通反空袭结算。")
    return null
  }
  if (counterair_denied_hexes(side).includes(x)) { log("18.521D：本阶段已对该机场做过反空袭。"); return null }
  game.counterair_denied = (game.counterair_denied || []).concat({ hex: x, side, phase: counterair_phase_key() })
  log("18.521D 反空袭空机场 " + (hex_name[x] || x) + "：本阶段该基地不能再作为 18.523 的撤离目标。")
  return x
}

function counterair_disengage_bases(hex, nations, ptsByNation) {
  const out = []
  const speed = Math.max(...nations.map(n => (air_def("nas", n)?.speed) || 3), 3)
  for (const x of all_hexes) {
    if (x === Number(hex)) continue
    if (!airbases_in_hex(x)) continue
    if (game.counterair && game.counterair.hex === x) continue
    if (!nations.some(n => friendly_control(n, x))) continue
    if (counterair_denied_hexes().includes(x)) continue      /* 18.523：本阶段被反空袭过的基地 */
    if (naval_air_hex_distance(x, Number(hex), speed) == null) continue
    if ((game.air || []).some(a => !a.dead && a.hex === x && side_of_nation(a.nation) !== side_of_nation(nations[0])))
      continue
    if (ptsByNation && !counterair_base_has_room(x, ptsByNation)) continue   /* 18.523：容量不足 */
    out.push(x)
  }
  return out
}
function counterair_disengage_base(hex, nations, ptsByNation) {
  const speed = Math.max(...nations.map(n => (air_def("nas", n)?.speed) || 3), 3)
  for (const x of all_hexes) {
    if (x === Number(hex)) continue
    if (!airbases_in_hex(x)) continue
    if (game.counterair && game.counterair.hex === x) continue
    if (!nations.some(n => friendly_control(n, x))) continue
    if (naval_air_hex_distance(x, Number(hex), speed) == null) continue
    if ((game.air || []).some(a => !a.dead && a.hex === x && side_of_nation(a.nation) !== side_of_nation(nations[0])))
      continue
    if (ptsByNation && !counterair_base_has_room(x, ptsByNation)) continue
    return x
  }
  return null
}
function counterair_relocate(K, base) {
  const def = counterair_defenders(K.hex, K.side).filter(a => !a.dead && (a.cf || 0) > 0)
  const moved = []
  for (const a of def) { a.hex = Number(base); a.inverted = 1; moved.push(a.id) }
  if (moved.length) log("18.523：防守方 " + moved.join("/") + " 撤往 " + hex_name[Number(base)] + " 并翻面。")
  return moved
}
function counterair_can_disengage(K) {
  const def = counterair_defenders(K.hex, K.side)
  if (!def.length) return { ok: true, base: null }
  const ptsByNation = {}
  for (const a of def) if (!a.dead) ptsByNation[a.nation] = (ptsByNation[a.nation] || 0) + (a.cf || 0) * air_ppcf(a.code, a.nation)
  const base = counterair_disengage_base(K.hex, [...new Set(def.map(a => a.nation))], ptsByNation)
  return base != null ? { ok: true, base } : { ok: false, reason: "18.523：防守方没有可撤离的受控机场，不能脱离反空袭。" }
}
/* 18.522B：攻击方可用此前未参战的本方陆基 NAS 增援下一轮。 */
function counterair_reinforce(ids) {
  const K = game.counterair
  if (!K) { log("18.522：当前没有进行中的反空袭。"); return null }
  if (K.stage !== "attacker") { log("18.522B：只有攻击方在决定阶段才能增援。"); return null }
  const avail = naval_land_nas(K.side, K.hex, { includeAAF: true })
  const have = new Set((K.attUnits || []).map(String))
  const add = []
  for (const id of [].concat(ids || [])) {
    const a = avail.find(x => String(x.id) === String(id))
    if (!a || have.has(String(a.id))) continue
    add.push(a.id)
  }
  if (!add.length) { log("18.522B：没有可增援的本方陆基 NAS（需在射程内、未参战、未翻面）。"); return null }
  K.attUnits = (K.attUnits || []).concat(add)
  K.attSq = K.attSq || {}
  K.attSqLeft = K.attSqLeft || {}
  for (const a of avail) if (add.includes(a.id)) {
    K.attSq[String(a.id)] = Math.max(0, a.cf || 0)
    K.attSqLeft[String(a.id)] = Math.max(0, a.cf || 0)
  }
  K.attCommitted = (K.attCommitted || 0) + avail.filter(a => add.includes(a.id)).reduce((n, a) => n + (a.cf || 0), 0)
  log("18.522B 增援：" + add.join("/") + " 加入下一轮反空袭。")
  return add
}

/* 18.522：一轮打完后的决策链——防守方先决定（继续/脱离），再由攻击方决定（继续/结束）。 */
/* 通用「只记账」条目：用于舰载 NAS 等没有独立算子对象的损失（23.154/19.6）。 */
function air_loss_record_plain(entry) {
  if (!entry || !entry.n) return null
  game.air_losses = game.air_losses || []
  const row = { nation: entry.nation || null, code: entry.code || "nas", type: null,
    n: Math.max(0, Math.floor(entry.n)), reason: entry.reason || "air", turn: game.turn,
    hex: entry.hex ?? null, unit: entry.unit ?? null, plain: true }
  game.air_losses.push(row)
  return row
}
/* 23.154/19.6：把一次已落到具体算子上的损失记进账本（不再重复扣战力）。 */
function air_loss_record(a, n, reason, hex) {
  const take = Math.max(0, Math.floor(n || 0))
  if (!a || !take) return null
  game.air_losses = game.air_losses || []
  const entry = { nation: a.nation || null, code: a.code || null, type: String(a.code || "").slice(0, 3) || null,
    n: take, reason: reason || "air", turn: game.turn, hex: hex ?? null, unit: a.id }
  game.air_losses.push(entry)
  return entry
}

function counterair_next_round() {
  const K = game.counterair
  if (!K) return null
  const attIds = (K.attUnits || []).filter(id => (game.air || []).some(a => String(a.id) === String(id) && !a.dead && (a.cf || 0) > 0))
  const def = counterair_defenders(K.hex, K.side).filter(a => (a.cf || 0) > 0)
  if (!attIds.length) { return counterair_finish("attacker-eliminated") }
  if (!def.length && !(K.carrierSq > 0)) { return counterair_finish("defender-eliminated") }
  /* 18.521B：运输机不计入防守战力。 */
  const defFighters = def.filter(a => !counterair_is_transport(a))
  const att = attIds.reduce((n, id) => {
    const a = game.air.find(x => String(x.id) === String(id))
    return n + counterair_committed(a, K)
  }, 0)
  if (att <= 0) return counterair_finish("attacker-eliminated")
  const attNations = [...new Set(attIds.map(id => game.air.find(x => String(x.id) === String(id)).nation))]
  const defNations = [...new Set(def.map(a => a.nation))]
  const defSq = counterair_defender_strength(def) + Math.max(0, Math.floor(K.carrierSq || 0))
  if (K.defInit == null) { K.defInit = defSq; K.carrierInit = Math.max(0, Math.floor(K.carrierSq || 0)) }
  const r = naval_air_combat_round(att, attNations, defSq, defNations)
  K.round = (K.round || 0) + 1
  K.last = { att, def: defSq, aDice: r.aDice, dDice: r.dDice, attackerLosses: r.attackerLosses, defenderLosses: r.defenderLosses }
  const text = ["18.52 反空袭第 " + K.round + " 轮：" + att + " 中队掷 " + r.aDice + "（防守 " +
    defSq + " 中队掷 " + r.dDice + "）→ 攻击方 击落 " + r.attackerLosses.elim +
    "/驱散 " + r.attackerLosses.abort + "；防守方 击落 " + r.defenderLosses.elim + "/驱散 " + r.defenderLosses.abort]
  /* 攻击方击落：从最低 DRM 起的参战单位逐格扣；驱散：存活单位翻面（18.526A）。 */
  let leftElim = r.attackerLosses.elim
  const attOrder = attIds.map(id => game.air.find(x => String(x.id) === String(id)))
    .sort((a, b) => naval_air_drm(a.nation) - naval_air_drm(b.nation))
  for (const a of attOrder) {
    if (leftElim <= 0) break
    /* 18.52：只有被投入的中队承受损失；未投入的中队留在原算子。 */
    const take = Math.min(counterair_committed(a, K), (a.cf || 0), leftElim)
    if (take <= 0) continue
    K.attSqLeft = K.attSqLeft || {}
    K.attSqLeft[String(a.id)] = Math.max(0, counterair_committed(a, K) - take)
    a.cf = (a.cf || 0) - take
    leftElim -= take
    if (a.cf <= 0) { a.cf = 0; a.dead = true }
    air_loss_record(a, take, "counterair", K.hex)      /* 战力已在上面扣过，这里只记账 */
    text.push("18.52 攻击方损失：" + a.id + " −" + take + "（余 " + (a.cf || 0) + "）")
  }
  let leftAbort = r.attackerLosses.abort
  for (const a of attOrder) {
    if (leftAbort <= 0) break
    if (a.dead || a.inverted) continue
    if (K.portCounterair) {
      K.aborts = K.aborts || {}
      K.aborts[a.id] = Math.min(leftAbort, counterair_committed(a, K))
      leftAbort -= K.aborts[a.id]
    } else {
      a.inverted = 1
      leftAbort--
    }
  }
  /* 防守方击落：立即落到该格具体单位（低 DRM 先扣）。驱散按 18.526 只在最后一轮翻面。 */
  let dElim = r.defenderLosses.elim
  const defOrder = counterair_defender_order(def)     /* 19.641：运输机最后受影响 */
  for (const d of defOrder) {
    if (dElim <= 0) break
    const take = Math.min(d.cf || 0, dElim)
    d.cf = (d.cf || 0) - take
    dElim -= take
    if (d.cf <= 0) { d.cf = 0; d.dead = true }
    air_loss_record(d, take, "counterair-def", Number(K.hex))
    text.push("18.52 防守方损失：" + d.id + " −" + take + "（余 " + (d.cf || 0) + "）")
  }
  if (dElim > 0 && K.carrierSq > 0) {
    const tf = (game.naval || []).filter(u => (K.carrierTfIds || []).map(String).includes(String(u.id)))
    const cut = Math.min(K.carrierSq, dElim)
    K.carrierDetails = port_carrier_defense(tf, cut, 0, "counterair-cap-def", Number(K.hex))
    const taken = K.carrierDetails.reduce((sum, d) => sum + d.elim, 0)
    K.carrierSq -= taken
    if (taken) text.push("18.52 港内载机防守损失：" + taken + " 个中队（余 " + K.carrierSq + "）")
    dElim = Math.max(0, dElim - taken)
  }
  K.lastDefAbort = r.defenderLosses.abort
  K.log = (K.log || []).concat(text)
  for (const line of text) log(line)
  if (!counterair_alive(K.attUnits).length) return counterair_finish("attacker-eliminated")
  if (!counterair_defenders(K.hex, K.side).filter(a => (a.cf || 0) > 0).length && !(K.carrierSq > 0))
    return counterair_finish("defender-eliminated")
  /* 23.411B：港内攻击里的反空袭只打一轮，没有继续/撤离决策。 */
  if (K.singleRound) {
    K.stage = "defender"
    return counterair_finish("port-single-round")
  }
  K.stage = "defender"
  set_active_player(counterair_decider_side(K))      /* 18.522：先把决定权交给防守方 */
  return K
}
/* 23.412A/18.71：港内载机被驱散翻面，到下一回合开始解翻面（期限记在 nas_inverted_until）。 */
function carrier_nas_uninvert_turn() {
  let cleared = 0
  for (const u of (game.naval || [])) for (const sh of (u.opening_tf?.ships || [])) {
    if (!sh.nas_inverted && !sh.nas_inverted_sq) continue
    if (sh.nas_inverted_until != null && (game.turn || 0) < sh.nas_inverted_until) continue
    sh.nas_inverted = 0
    delete sh.nas_inverted_sq
    delete sh.nas_inverted_until
    cleared++
  }
  if (cleared) log("18.71/23.412A：港口载机解翻面 " + cleared + " 艘。")
}
/* 18.522/18.526/18.523：结束。防守方脱离 → 存活防守单位全部翻面；否则按攻击方最后一轮骰的驱散数翻面。 */
function counterair_finish(reason) {
  const K = game.counterair
  if (!K) return null
  const def = counterair_defenders(K.hex, K.side)
  let inverted = 0
  if (reason === "defender-disengage") {
    const base = K.disengage_base != null ? Number(K.disengage_base)
      : counterair_disengage_base(K.hex, [...new Set(def.map(a => a.nation))])
    if (base != null) counterair_relocate(K, base)
    for (const a of def) if (!a.inverted && (a.cf || 0) > 0) { a.inverted = 1; inverted++ }
    log("18.523 防守方脱离反空袭：存活 " + inverted + " 个防守单位全部翻面" +
      (base != null ? "，已迁往 " + hex_name[base] : "（无可用基地，原地翻面）") + "。")
  } else {
    let remaining = K.lastDefAbort || 0
    K.defenderDetails = []
    for (const a of counterair_defender_order(def)) {
      const committed = air_ready_cf(a)
      if (!committed || remaining <= 0) continue
      const A = K.portCounterair && land_port_declared(K.hex)
      if (A) {
        A.resumeDefenders = A.resumeDefenders || []
        A.resumeDefenders.push({ id: a.id, previous: a.inverted_sq || 0 })
      }
      const abort = K.portCounterair ? air_invert_sq(a, remaining) : 1
      if (!K.portCounterair) a.inverted = 1
      remaining -= abort
      inverted += abort
      K.defenderDetails.push({ id: a.id, committed, elim: 0, abort, ready: air_ready_cf(a) })
    }
    if (remaining && K.carrierSq > 0) {
      const tf = combat_units_of(K.carrierTfIds || [])
      const stopped = port_carrier_defense(tf, 0, remaining, "counterair-cap-def", K.hex)
      for (const row of stopped) {
        const initial = K.carrierDetails?.find(d => d.id === row.id)
        if (initial) Object.assign(initial, { abort: row.abort, ready: row.ready })
        else K.defenderDetails.push(row)
      }
      if (stopped.some(d => d.abort)) log("23.412A/18.526：港内载机被驱散翻面。")
    }
    log("18.526A 最后一轮击落结果：防守方 " + inverted + " 个存活单位翻面（多余驱散按 18.526A 忽略）。")
  }
  /* 18.72B：参加过任务的航空单位在任务结束后翻面，直到本方回合末才能解翻面（18.71）。 */
  let usedInv = 0
  for (const id of (K.attUnits || [])) {
    const a = (game.air || []).find(x => String(x.id) === String(id))
    if (!a || a.dead || a.inverted || (a.cf || 0) <= 0) continue
    if (K.portCounterair) air_invert_sq(a, counterair_committed(a, K))
    else a.inverted = 1
    a.inverted_reason = "counterair"
    usedInv++
  }
  const survivors = (K.attUnits || []).filter(id => {
    const a = (game.air || []).find(x => String(x.id) === String(id))
    return a && !a.dead && (a.cf || 0) > 0
  }).length
  if (survivors) log("18.72B：反空袭结束，" + survivors + " 个存活参战单位翻面（其中本轮新翻 " + usedInv +
    " 个；本方回合末可解翻面，18.71C）。")
  /* 23.152D：参战 AAF 的 AAS 合并回 AAF 并翻面（不论空战结果）。 */
  const aasIds = (K.aas || [])
  if (aasIds.length) aas_recombine(aasIds)        /* 23.152D：合并回 AAF 并翻面 */
  const defResultOnAttackers = (K.last && K.last.attackerLosses) || { elim: 0, abort: 0 }
  const committed = Math.max(0, Math.floor(K.last?.att || 0))
  const absorbedElim = Math.min(defResultOnAttackers.elim || 0, committed)
  const absorbedAbort = Math.min(defResultOnAttackers.abort || 0, Math.max(0, committed - absorbedElim))
  const excessElim = Math.max(0, (defResultOnAttackers.elim || 0) - absorbedElim)
  const excessAbort = Math.max(0, (defResultOnAttackers.abort || 0) - absorbedAbort)
  const excess = excessElim + excessAbort
  /* 23.412B：溢出只作用于**同一次港内攻击的同一波**，不进入全局池，海上/普通反空袭消费不到它。 */
  const lp = game.land_port_attack && Number(game.land_port_attack.hex) === Number(K.hex) &&
    K.portCounterair === true ? game.land_port_attack : null
  if (lp) {
    lp.counterairUsed = (lp.counterairUsed || 0) + (K.last?.att || 0)
    if (lp.singleRoundLogged !== true) { lp.singleRoundLogged = true }
    log("23.411B：港内攻击的反空袭按单轮结算（18.52 只打一轮）。")
    lp.counterairDone = true
    lp.counterairGroup = (K.attUnits || []).filter(id => K.attSq?.[id] > 0)
    lp.defAirUsed = true
    lp.defAirLast = { wave: (lp.wave || 0) + 1, source: "counterair" }
    lp.defenseWaves = lp.defenseWaves || {}
    lp.defenseWaves[lp.waveNo || 1] = {
      wave: lp.waveNo || 1, source: "counterair",
      sq: K.defInit != null ? K.defInit : (K.last && K.last.def) || 0,
      kill: defResultOnAttackers.elim || 0, abort: defResultOnAttackers.abort || 0,
      units: counterair_defenders(K.hex, K.side).filter(a => (a.cf || 0) > 0).map(a => a.id),
    }
    if (lp.mode === "counterair") lp.closed = true
    lp.wave = (lp.wave || 0) + 1
    lp.overflow = excess
    lp.pendingResult = { elim: excessElim, abort: excessAbort }
    lp.waves = (lp.waves || []).concat({
      attackId: lp.id, hex: Number(K.hex), side: K.side, wave: lp.wave, mode: lp.mode, role: "counterair",
      waveId: lp.waveNo || 1, losses: (game.air_losses || []).slice(K.lossFrom ?? (game.air_losses || []).length),
      dice: [K.last?.aDice, K.last?.dDice],
      defenderDetails: [...(K.defenderDetails || []), ...(K.carrierDetails || [])],
      counterairUnits: (K.attUnits || []).slice(), counterairCommitted: K.attCommitted || 0,
      counterairDetails: (K.attUnits || []).map(id => {
        const a = game.air.find(u => u.id === id)
        const committed = K.attSq?.[id] || 0
        return { id, committed, elim: committed - (K.attSqLeft?.[id] ?? committed),
          abort: K.aborts?.[id] || 0, ready: air_ready_cf(a), cf: a?.cf || 0, code: a?.code, nation: a?.nation }
      }),
      overflow: excess, pendingAfter: { elim: excessElim, abort: excessAbort }, round: K.round,
      defenderSource: (K.carrierInit || 0) > 0
        ? (((K.defInit || 0) > (K.carrierInit || 0)) ? "land+carrier" : "carrier")
        : "land",
      defenderPool: K.defInit != null ? K.defInit : counterair_defender_strength(def.filter(a => (a.cf || 0) > 0)),
      defenderResult: { elim: defResultOnAttackers.elim || 0, abort: defResultOnAttackers.abort || 0 },
    })
    game.counterair_excess = null
    if (excess > 0) log("23.412B：本波反空袭待分配余量 击落 " + excessElim + "/驱散 " + excessAbort +
      "，只削减同一次港内攻击这一波的对舰机群。")
  } else {
    game.counterair_excess = excess > 0 ? { side: K.side, hex: Number(K.hex), n: excess, source: "naval-port" } : null
    if (excess > 0) log("23.412B：防守方结果超过参战机数 " + excess + "，本轮打港内舰队可用机数上限相应减少。")
  }
  K.stage = "done"
  K.reason = reason
  game.counterair_last = { hex: K.hex, side: K.side, round: K.round, reason }
  game.counterair = null
  set_active_player(game.phasing)                    /* 18.522：结束后回到原行动方 */
  return K.last
}
/* 18.51：发起反空袭。选参战 → 建状态 → 打第 1 轮。 */
function counterair_strike(side, hex, nas, ids, opts) {
  opts = opts || {}
  const extraCarrierSq = Math.max(0, Math.floor(opts.carrierSq || 0))
  const extraCarrierTfIds = (opts.carrierTfIds || []).slice()
  if (side !== acting_side()) { log("18.51：只能在本方席位发起反空袭。"); return null }
  const list = counterair_available(side)
  const t = list.find(x => x.hex === Number(hex))
  if (!t) { log("23.61C：该格没有可反空袭的目标，或目标在本方陆基 NAS 射程外。"); return null }
  if (game.counterair) { log("18.522：已有反空袭在进行，先结算完再发起新的。"); return null }
  const units = counterair_select(side, hex, ids, Number(nas) || null)
  if (!units) { log("23.61C：所选参战单位不在射程内、已翻面或不属于本方。"); return null }
  const wantSq = Array.isArray(ids) && ids.length && !game.land_port_counterair_pending ? null : (Number(nas) || null)
  if (!counterair_defenders(Number(hex), side).length) { log("23.61C：该格没有敌方航空单位。"); return null }
  if (!counterair_defenders(Number(hex), side).some(a => String(a.code) === "nas")) {
    log("23.152B：该格没有 NAS，AAF 不能对其反空袭（只有含 NAS 的敌基地才是目标）。")
    return null
  }
  /* 23.131A/23.152A：参战 AAF 真的拆成三型 AAS 再打（不再用“全战力”近似）。 */
  let roster = units.slice()
  const aas = []
  for (const a of units.filter(x => String(x.code) === "aaf")) {
    const made = aaf_to_aas(a) || []
    if (!made.length) continue
    roster = roster.filter(x => String(x.id) !== String(a.id)).concat(made)
    for (const m of made) aas.push(m.id)
  }
  /* 18.52：记录每枚参战单位实际投入的中队数（同一枚 NAS 算子可以只派一部分）。 */
  const attSq = {}
  let remaining = wantSq == null ? null : Math.max(0, Math.floor(wantSq))
  for (const a of roster) {
    const cf = air_ready_cf(a)
    attSq[String(a.id)] = remaining == null ? cf : Math.min(cf, remaining)
    if (remaining != null) remaining = Math.max(0, remaining - attSq[String(a.id)])
  }
  const committed = roster.reduce((n, a) => n + attSq[String(a.id)], 0)
  const portSingle = !!game.land_port_counterair_pending
  game.counterair = {
    hex: Number(hex), side, round: 0, attUnits: roster.map(a => a.id), stage: "start",
    carrierSq: extraCarrierSq, carrierTfIds: extraCarrierTfIds,
    lossFrom: (game.air_losses || []).length,
    singleRound: portSingle, portCounterair: portSingle,
    last: null, log: [], aas, attSq, attSqLeft: Object.assign({}, attSq), attCommitted: committed,
  }
  log("18.51 发起反空袭 " + hex_name[Number(hex)] + "：参战 " + roster.map(a => a.id + "×" + attSq[String(a.id)]).join("/") +
    "（投入 " + committed + " 个中队）。")
  if (extraCarrierSq > 0)
    log("23.411B/17.3126：港内载机 " + extraCarrierSq + " 个中队加入防守（载机不计入 18.52 的参战机群）。")
  if (aas.length) log("23.131A：AAF 已拆为 AAS 参战（" + aas.join("/") + "）；23.153：每枚 AAS 计 1 个中队。")
  counterair_next_round()
  /* 18.526A 可能在一轮内结束：此时 game.counterair 已清空，仍要返回「已结算」的结果，
   * 否则 23.52 的组合攻击（先反空袭再对舰）会误判为失败。 */
  return game.counterair || { hex: Number(hex), side, done: true, attUnits: roster.map(a => a.id), aas }
}

/* 20.524：暴击骰——一骰，修正后**超过舰艇大小（cf）**即暴击。20.525：一次攻击对一艘舰至多一次。 */
function naval_critical_roll(ship, mods) {
  const die = roll_die()
  const modified = die + (mods || 0)
  const size = ship.cf || 0
  return { die, modified, size, crit: modified > size }
}
/* 20.526：暴击效果——未受损舰受损；受损舰在海上被击沉、在港内沉没；港内已沉则被摧毁。 */
function naval_critical_apply(target, text, inPort) {
  const ship = target.ship
  const r = naval_critical_roll(ship, 0)
  const label = ship.name || ship.code
  if (!r.crit) {
    text.push("20.524 暴击骰：" + label + "（大小 " + r.size + "）掷 " + r.die + " → 无暴击")
    return false
  }
  if (!ship.damaged) {
    ship.damaged = 1
    text.push("20.524 暴击骰：" + label + " 掷 " + r.die + " > " + r.size + " → 额外受损（20.526A）")
  } else if (inPort) {
    ship.damaged = 1; ship.sunk = 1
    text.push("20.524 暴击骰：" + label + " 掷 " + r.die + " > " + r.size + " → 港内沉没（20.526C）")
  } else {
    ship.damaged = 1; ship.sunk = 1
    text.push("20.524 暴击骰：" + label + " 掷 " + r.die + " > " + r.size + " → 击沉（20.526B）")
  }
  return true
}
/* 陆基海航：射程（speed 格）内的本方 NAS 算子，且未翻面、未阵亡。 */
function naval_air_hex_distance(from, to, max) {
  if (from === to) return 0
  const queue = [[from, 0]]
  const seen = new Set([from])
  for (let i = 0; i < queue.length; i++) {
    const [at, d] = queue[i]
    if (d >= max) continue
    for (let dir = 0; dir < 6; dir++) {
      const next = getNeighbor(at, dir)
      if (next <= 0 || !is_map_hex(next) || seen.has(next)) continue
      if (next === to) return d + 1
      seen.add(next)
      queue.push([next, d + 1])
    }
  }
  return null
}
function naval_land_nas(side, hex, opts = {}) {
  const out = []
  /* 18.52/30.523：参战航空必须从有完整补给的格起飞。 */
  const supCache = new Map()
  const supplied = (a) => {
    if (!supCache.has(a.nation)) {
      try { supCache.set(a.nation, trace_land_supply(side, a.nation)) }
      catch (e) { supCache.set(a.nation, null) }
    }
    const map = supCache.get(a.nation)
    if (!map) return true
    /* 该国有补给网才校验；完全没有补给网（未参战/本剧本无该网络）时不据此排除。 */
    if (!Object.values(map).some(v => v === 2)) return true
    return map[a.hex] === 2
  }
  for (const a of game.air || []) {
    if (air_ready_cf(a) <= 0 || (game.naval_combat && !naval_land_ready(game.naval_combat, a))) continue
    if (side_of_nation(a.nation) !== side) continue
    /* 23.131A/23.152A：反空袭时 AAF 先拆为 3 AAS 也可参战；对舰空袭仍只用 NAS。 */
    /* 23.11/23.131：陆基航空含 NAS、AAF 与三型 AAS（拆分后的单位也是陆基航空）。
   * opts.codes 可显式指定机种（如海上对舰只允许 NAS + 攻击AAS，见 23.11E）。 */
  const okCodes = opts.codes ? opts.codes.slice()
    : opts.includeAAF ? ["nas", "aaf", "aasa", "aass", "aasc"] : ["nas"]
    if (!okCodes.includes(String(a.code))) continue
    if (a.hex == null) continue
    const speed = air_def(a.code, a.nation)?.speed || 3
    if (naval_air_hex_distance(a.hex, hex, speed) == null) continue
    if (!supplied(a)) continue      /* 18.52：无完整补给不能参战 */
    out.push(a)
  }
  return out
}
/* 本方本轮可用空袭兵力（载机 + 陆基）。 */
function naval_air_available(C, side) {
  const units = combat_units_of(C.sides[side] || [])
  const carrier = naval_carrier_nas(units)
  /* 23.11F：港内目标允许陆基 AAF 参与对舰空袭；本版只在宣告了 23.41 港内攻击时放开，
   * 普通港内单次空袭仍按 NAS 计（AAS 攻击型的逐枚建模未做）。 */
  const inPort = hex_port[C.hex] > 0
  const allowAaf = inPort && !!C.port_attack
  /* 23.11E：海上对舰只允许 NAS 与攻击AAS；23.11F：港内允许全部陆基航空。 */
  const land = naval_land_nas(side, C.hex,
    allowAaf ? { includeAAF: true } : { codes: ["nas", "aasa"] })
  /* 22.4422B：本轮已分配去搜索的中队不再参与攻击。 */
  const searchedIds = new Set(((C.search_air_ids && C.search_air_ids[side]) || []).map(String))
  const landAttack = land.filter(a => !searchedIds.has(String(a.id)) && !C.cover_orders?.[a.id])
  const landNas = landAttack.reduce((n, a) => n + naval_land_ready(C, a), 0)
  const nations = [...new Set([...units.map(u => u.nation), ...land.map(a => a.nation)])]
  const used = (C.air_used && C.air_used[side]) || 0
  /* 22.4422B：舰载 NAS 去搜索后也不能攻击。 */
  const carrierUsedMap = (C.search_carrier_used && C.search_carrier_used[side]) || null
  const searchCarrier = carrierUsedMap
    ? Math.max(0, Object.values(carrierUsedMap).reduce((n, v) => n + (Number(v) || 0), 0))
    : Math.max(0, (C.search_carrier && C.search_carrier[side]) || 0)
  const tracked = C.carrier_air?.[side]?.rows
  const carrierAttack = tracked ? carrier_search_free_cf(side, C) : Math.max(0, carrier - searchCarrier)
  const untracked = tracked ? (C.prior_strikes?.[side] || 0) : used
  return {
    carrier: carrierAttack, land: landNas, total: Math.max(0, carrierAttack + landNas - untracked), used,
    carrierLeft: Math.max(0, carrierAttack - untracked), searchCarrier,
    inPort, allowAaf, landUnits: landAttack.map(a => a.id),
    searchCommitted: land.length - landAttack.length,
    nations, carrierNations: [...new Set(units.map(u => u.nation))],
  }
}
/* 23.42 防空表：行 = 防空等级 1..10，列 = 两骰 2..12+，格 = 「击落/驱散」。
 * 取自 Tables1.pdf「Air Defense Table - 23.42」。 */
const AIR_DEFENSE_TABLE = [
  [[0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [0, 1], [0, 1], [1, 0], [1, 0], [1, 1], [1, 1]],
  [[0, 0], [0, 0], [0, 1], [0, 1], [1, 0], [1, 0], [1, 1], [1, 1], [1, 2], [1, 2], [2, 1]],
  [[0, 1], [0, 1], [1, 0], [1, 0], [1, 1], [1, 1], [1, 2], [1, 2], [2, 1], [2, 1], [2, 2]],
  [[1, 0], [1, 0], [1, 1], [1, 1], [1, 2], [1, 2], [2, 1], [2, 1], [2, 2], [2, 2], [2, 3]],
  [[1, 0], [1, 1], [1, 1], [1, 2], [1, 2], [2, 1], [2, 1], [2, 2], [2, 2], [2, 3], [2, 3]],
  [[1, 1], [1, 1], [1, 2], [1, 2], [2, 1], [2, 1], [2, 2], [2, 2], [2, 3], [2, 3], [3, 2]],
  [[1, 1], [1, 2], [1, 2], [2, 1], [2, 1], [2, 2], [2, 2], [2, 3], [2, 3], [3, 2], [3, 2]],
  [[1, 2], [1, 2], [2, 1], [2, 1], [2, 2], [2, 2], [2, 3], [2, 3], [3, 2], [3, 2], [3, 3]],
  [[1, 2], [2, 1], [2, 1], [2, 2], [2, 2], [2, 3], [2, 3], [3, 2], [3, 2], [3, 3], [3, 3]],
  [[2, 1], [2, 1], [2, 2], [2, 2], [2, 3], [2, 3], [3, 2], [3, 2], [3, 3], [3, 3], [3, 4]],
]
/* 23.4211：被攻击战斗群的防空等级——每 10 个海军战力 +1（CVE 记 3，港内沉舰/潜艇/运输船不计，
 * 受损舰仍计，分数进位），每个五战力战列舰 +1，每个 CVB +1。研究/flak/要塞等修正在本段按 0，
 * 港口防空（23.4212 基础 2）另算。 */
function naval_air_defense_factors(units) {
  let factors = 0
  let fiveFactorBb = 0
  let cvb = 0
  for (const u of units) {
    const ships = u.opening_tf?.ships || []
    if (!ships.length) { factors += u.cf || 0; continue }
    for (const s of ships) {
      if (s.sunk) continue
      if (s.code === "sub" || s.code === "ntr" || s.code === "asw" || s.code === "asub") continue
      const cf = s.code === "cve" ? 3 : (s.cf || 0)
      factors += cf
      if (s.code === "bb" && (s.cf || 0) >= 5) fiveFactorBb += 1
      if (s.code === "cvb") cvb += 1
    }
  }
  return { factors, fiveFactorBb, cvb }
}
function naval_air_defense_level(units, inPort) {
  const { factors, fiveFactorBb, cvb } = naval_air_defense_factors(units)
  let level = Math.ceil(factors / 10) + fiveFactorBb + cvb
  if (inPort) level += 2                       /* 23.4212：港口基础防空 2 */
  return level
}
/* 等级 >10 时按表注：取「10」行加另一行（和等于总等级）的结果相加。 */
function naval_air_defense_roll(level, dice) {
  const col = Math.min(10, Math.max(0, Math.floor(dice) - 2))
  const rows = []
  let left = Math.max(1, Math.floor(level))
  while (left > 10) { rows.push(AIR_DEFENSE_TABLE[9]); left -= 10 }
  rows.push(AIR_DEFENSE_TABLE[Math.max(0, left - 1)])
  const out = { kill: 0, abort: 0 }
  for (const r of rows) { out.kill += r[col][0]; out.abort += r[col][1] }
  return out
}

/* 23.44 前段：某方是否还有合法空袭（有搜索结果余额 + 有机可用）。 */
function naval_air_has_options(C, side) {
  if (!C || C.stage !== "air") return false
  const foe = side === "AX" ? "AW" : "AX"
  const avail = naval_air_available(C, side)
  if (avail.total <= 0) return false
  for (const n of (C.found[foe] || [])) {
    const results = ((C.results?.[side]?.[n]) || 0) - ((C.air_strikes?.[side]?.[n]) || 0)
    if (results > 0) return true
  }
  return false
}

/* 19.2 空战表：行 = 该方参战中队数（1..20），列 = 两骰 2..12+，格 = [击落敌方, 驱散敌方]。
 * 逐格转写自 rules/Tables1.pdf「Air Combat Table - 19.2」。 */
const AIR_COMBAT_TABLE = [
  [[0, 0], [0, 0], [0, 1], [0, 1], [1, 0], [1, 0], [1, 1], [1, 1], [1, 2], [1, 2], [1, 3]],
  [[0, 1], [0, 1], [1, 0], [1, 0], [1, 1], [1, 1], [1, 2], [1, 2], [1, 3], [1, 3], [2, 2]],
  [[1, 0], [1, 0], [1, 1], [1, 1], [1, 2], [1, 2], [1, 3], [1, 3], [2, 2], [2, 3], [2, 4]],
  [[1, 1], [1, 1], [1, 2], [1, 2], [1, 3], [1, 3], [2, 2], [2, 3], [2, 4], [3, 3], [3, 4]],
  [[1, 2], [1, 2], [1, 3], [1, 3], [2, 2], [2, 3], [2, 4], [3, 3], [3, 4], [3, 5], [4, 4]],
  [[1, 2], [1, 3], [1, 3], [2, 2], [2, 3], [2, 4], [3, 3], [3, 4], [3, 5], [4, 4], [4, 5]],
  [[1, 3], [1, 3], [2, 2], [2, 3], [2, 4], [3, 3], [3, 4], [3, 5], [4, 4], [4, 5], [4, 6]],
  [[1, 3], [2, 2], [2, 3], [2, 4], [3, 3], [3, 4], [3, 5], [4, 4], [4, 5], [4, 6], [5, 5]],
  [[2, 2], [2, 3], [2, 4], [3, 3], [3, 4], [3, 5], [4, 4], [4, 5], [4, 6], [5, 5], [5, 6]],
  [[2, 3], [2, 4], [3, 3], [3, 4], [3, 5], [4, 4], [4, 5], [4, 6], [5, 5], [5, 6], [5, 7]],
  [[2, 4], [3, 3], [3, 4], [3, 5], [4, 4], [4, 5], [4, 6], [5, 5], [5, 6], [5, 7], [6, 6]],
  [[3, 3], [3, 4], [3, 5], [4, 4], [4, 5], [4, 6], [5, 5], [5, 6], [5, 7], [6, 6], [6, 7]],
  [[3, 4], [3, 5], [4, 4], [4, 5], [4, 6], [5, 5], [5, 6], [5, 7], [6, 6], [6, 7], [6, 8]],
  [[3, 5], [4, 4], [4, 5], [4, 6], [5, 5], [5, 6], [5, 7], [6, 6], [6, 7], [6, 8], [7, 7]],
  [[4, 4], [4, 5], [4, 6], [5, 5], [5, 6], [5, 7], [6, 6], [6, 7], [6, 8], [7, 7], [7, 8]],
  [[4, 5], [4, 6], [5, 5], [5, 6], [5, 7], [6, 6], [6, 7], [6, 8], [7, 7], [7, 8], [7, 9]],
  [[4, 6], [5, 5], [5, 6], [5, 7], [6, 6], [6, 7], [6, 8], [7, 7], [7, 8], [7, 9], [8, 8]],
  [[5, 5], [5, 6], [5, 7], [6, 6], [6, 7], [6, 8], [7, 7], [7, 8], [7, 9], [8, 8], [8, 9]],
  [[5, 6], [5, 7], [6, 6], [6, 7], [6, 8], [7, 7], [7, 8], [7, 9], [8, 8], [8, 9], [8, 10]],
  [[5, 7], [6, 6], [6, 7], [6, 8], [7, 7], [7, 8], [7, 9], [8, 8], [8, 9], [8, 10], [9, 9]],
]
/* 19.2 表注：超过 20 个中队时取「20」行加另一行（和等于总数）。返回 [击落, 驱散]（作用于敌方）。 */
function air_combat_result(squadrons, dice) {
  const col = Math.min(10, Math.max(0, Math.floor(dice) - 2))
  const rows = []
  let left = Math.max(1, Math.floor(squadrons))
  while (left > 20) { rows.push(AIR_COMBAT_TABLE[19]); left -= 20 }
  rows.push(AIR_COMBAT_TABLE[Math.max(0, Math.min(19, left - 1))])
  const out = { elim: 0, abort: 0 }
  for (const r of rows) { out.elim += r[col][0]; out.abort += r[col][1] }
  return out
}
/* 19.12A/19.21：CAP 与来袭机群的一轮空战。每方各掷两骰，结果作用于对方；
 * 19.31A：空军国籍 DRM 高的一方加差值、低的一方减差值（取本方参战机种的最低 DRM）。
 * 「combat involving CAP +/-1」与雷达修正暂按 0（输入未接）。 */
function naval_air_combat_round(attSquadrons, attNations, defSquadrons, defNations, opts = {}) {
  const drm = nations => Math.min(...(nations && nations.length ? nations : ["xx"]).map(n => naval_air_drm(n)))
  const aDrm = drm(attNations)
  const dDrm = drm(defNations)
  const attDrm = Math.floor(opts.attDrm || 0)      /* 19.31C：攻击骰修正（CAP 参战时 −1） */
  const defDrm = Math.floor(opts.defDrm || 0)      /* 19.31C：防守骰修正（CAP 参战时 +1） */
  const aDice = roll_die() + roll_die()
  const dDice = roll_die() + roll_die()
  const defenderLosses = air_combat_result(attSquadrons, aDice + attDrm + (aDrm - dDrm))
  const attackerLosses = air_combat_result(defSquadrons, dDice + defDrm + (dDrm - aDrm))
  return { aDice, dDice, aDrm, dDrm, attDrm, defDrm, attackerLosses, defenderLosses }
}

/* 22.461A/23.7411：惊喜空袭的资格——只有舰载机、只有「发现敌群且自己没被发现」的一方、
 * 每轮一次、且必须是本轮对该敌群的第一次空袭。 */
function naval_surprise_eligible(C, side, num) {
  if (!C || C.stage !== "air") return null
  if (C.surprise_done) return "本轮已经有过惊喜空袭（23.7411）。"
  if (naval_planned_strike(C) && C.air_used?.[side]) return "本轮已开始普通空袭（22.461）。"
  const foe = side === "AX" ? "AW" : "AX"
  if (!(C.found[foe] || []).includes(Number(num))) return "该敌群未被发现。"
  if ((C.found[side] || []).length > 0) return "本方战斗群也已被发现，不能惊喜（23.7411B）。"
  if (((C.air_strikes?.[side]?.[num]) || 0) > 0) return "本轮对该群已空袭过，只能是普通空袭（23.7411C）。"
  const avail = naval_air_available(C, side)
  if (avail.carrier <= 0) return "惊喜空袭只能用舰载机（23.7411A）。"
  if (avail.land > 0 && avail.carrier <= 0) return "没有舰载机可用。"
  return null
}
/* 23.74121/23.74122：惊喜掷骰修正——对敌群 2 个搜索结果 +1、3 个以上 +2；防御方雷达 -1（输入按 0）。 */
function naval_surprise_level(C, side, num, die) {
  const results = (C.results?.[side]?.[num]) || 0
  let level = Math.floor(die)
  if (results === 2) level += 1
  else if (results >= 3) level += 2
  return Math.max(1, Math.min(7, level))
}
/* 23.7413：惊喜效果——2 级及以上防空等级 −1；3 级及以上对舰掷骰 +1；
 * 4 级起减少防守参战中队（CAP 未接，只记录）；7 级及以上触发具名舰暴击（20.524 未接，只记录）。 */
function naval_surprise_effects(level) {
  return {
    level,
    adDown: level >= 2 ? 1 : 0,
    attackDrm: level >= 3 ? 1 : 0,
    lessCap: level >= 4 ? Math.min(4, level - 3) : 0,
    critical: level >= 7,
  }
}

/* 23.73/23.415 海上空袭：只保存来源标识和数量，读档后再绑定具体算子。 */
function naval_planned_strike(C) {
  return !!(C.id && !C.port_attack && C.cover_orders && C.carrier_air?.AX?.rows && C.carrier_air?.AW?.rows)
}

function sortie_source(a, max) {
  const { id, nation, ship, tf, shipIndex } = a
  return { id, nation, ship, tf, shipIndex, code: a.code || "nas", max, n: 0 }
}

function sortie_key(r) {
  return r.tf == null ? "land:" + r.id : [r.tf, r.shipIndex, r.id].join(":")
}

function sortie_sum(rows) {
  return rows.reduce((sum, r) => sum + r.n, 0)
}

/* 23.73：纯陆基最多 8，德意英澳舰载部分最多 6。日美舰载可扩至 10，但不能带 AAS 扩容。 */
function sortie_valid(rows, limit) {
  let land = 0, normal = 0, large = 0, aas = false
  for (const r of rows) if (r.n) {
    if (r.tf == null) {
      land += r.n
      if (r.code !== "nas") aas = true
    } else if (r.nation === "jp" || r.nation === "us") large += r.n
    else normal += r.n
  }
  return land <= 8 && normal <= 6 && land + normal + large <= Math.min(limit, large && !aas ? 10 : 8)
}

function sortie_fill(step, rows, limit) {
  let left = limit
  for (const r of rows) {
    r.n = Math.min(left, r.max)
    if (step === "declare") while (r.n && !sortie_valid(rows, limit)) r.n--
    left -= r.n
  }
  return rows
}

function sortie_attackers(C, side, avail, surprise) {
  const rows = C.carrier_air[side].rows.map(r => sortie_source(r, carrier_ready(C, side, r)))
  if (!surprise) for (const id of avail.landUnits) {
    const a = game.air.find(a => a.id === id)
    rows.push(sortie_source(a, naval_land_ready(C, a)))
  }
  // 23.73C：有日美舰载机时先试 NAS 组合，避免先填入 AAS 将可选上限锁在 8。
  if (rows.some(r => r.tf != null && r.max && (r.nation === "us" || r.nation === "jp")))
    rows.sort((a, b) => Number(a.code !== "nas") - Number(b.code !== "nas"))
  return sortie_fill("declare", rows.filter(r => r.max), Math.min(10, surprise ? avail.carrierLeft : avail.total))
}

function sortie_defenders(C, side, target) {
  const rows = C.carrier_air[side].rows.filter(r => r.group === target && r.cap && carrier_operational(r))
    .map(r => sortie_source(r, r.cap))
  const cover = naval_group_cover(C, side, target)
  for (const id of cover.ids) rows.push(sortie_source(game.air.find(a => a.id === id), cover.used[id]))
  for (const r of rows) r.max -= C.withheld?.[sortie_key(r)] || 0
  return rows.filter(r => r.max > 0)
}

function sortie_step(C, step, side, rows, limit) {
  Object.assign(C.engagement, { step, side, rows, limit })
  C.pendingNo++
  set_active_player(side)
}

function sortie_begin(C, target, mode, surprise) {
  const side = C.air_side
  const avail = naval_air_available(C, side)
  const rows = sortie_attackers(C, side, avail, surprise)
  const limit = sortie_sum(rows)
  C.engagement = { attacker: side, defender: side === "AX" ? "AW" : "AX", target, mode, surprise }
  sortie_step(C, "declare", side, rows, limit)
}

function sortie_prompt(C) {
  const E = C.engagement
  const { side, rows, limit, step } = E
  const ticket = [C.id, C.round, C.pendingNo, side, step].join(":")
  const total = sortie_sum(rows)
  view.prompt = side + " · 空袭群 " + E.target + " · " +
    ({ declare: "选择出击编队", defend: "选择接战的 CAP 和掩护", engage: "指定接战中队" })[step] +
    "（" + total + "/" + limit + "）"
  rows.forEach((r, i) => {
    const old = r.n
    for (let n = 0; n <= Math.min(r.max, limit - total + old); n++) {
      if (n === old) continue
      if (step === "declare" && !sortie_valid(rows.map(a => a === r ? { ...r, n } : a), limit)) continue
      gen_action("naval_engage_set", ticket + ":" + i + ":" + n)
    }
    if (i && old) gen_action("naval_engage_first", ticket + ":" + i)
  })
  if (step === "declare") gen_action("naval_engage_cancel", ticket)
  if (step === "declare" ? total > 0 : step === "defend" || total === limit)
    gen_action("naval_engage_confirm", ticket)
}

function sortie_confirm(C) {
  const E = C.engagement
  if (E.step === "declare") {
    clear_undo()
    E.attack = E.rows.filter(r => r.n)
    if (E.surprise) {
      E.die = roll_die()
      E.fx = naval_surprise_effects(naval_surprise_level(C, E.attacker, E.target, E.die))
      C.surprise_done = true
      C.surprise_level = E.fx.level
    }
    const rows = sortie_defenders(C, E.defender, E.target)
    const limit = Math.max(0, Math.min(8, rows.reduce((sum, r) => sum + r.max, 0)) - (E.fx?.lessCap || 0))
    sortie_step(C, "defend", E.defender, sortie_fill("defend", rows, limit), limit)
    if (rows.length) return
  }
  if (E.step === "defend") {
    C.withheld ||= {}
    for (const r of E.rows) {
      const key = sortie_key(r)
      C.withheld[key] = (C.withheld[key] || 0) + r.max - r.n
    }
    E.defense = E.rows
    const defenders = sortie_sum(E.defense)
    const rows = E.attack.map(r => ({ ...r, max: r.n, n: 0 }))
    const limit = Math.min(defenders, sortie_sum(E.attack))
    sortie_step(C, "engage", E.attacker, sortie_fill("engage", rows, limit), limit)
    if (defenders && defenders < sortie_sum(E.attack)) return
  }
  sortie_resolve(C, E)
  delete C.engagement
  naval_strike_handoff(C)
}

function naval_strike_handoff(C) {
  clear_undo()
  if (C.id) C.pendingNo++
  const other = C.air_side === "AX" ? "AW" : "AX"
  // 22.461B：先手可逐波决定目标，已放弃的一方不能插回同一轮。
  if (naval_planned_strike(C)) {
    if (!naval_air_has_options(C, C.air_side) && !C.air_passed.includes(other)) C.air_side = other
  } else {
    C.air_side = other
    C.air_passed = []
  }
  delete C.cap_limit
  if (C.id) set_active_player(C.air_side)
}

/* 19.61–65：按国籍和类型轮流分摊，先击落再驱散。同量先低 DRM，再按玩家排序。 */
function sortie_losses(rows, elim, abort, kill) {
  const groups = new Map()
  for (const f of rows) if (f.left) {
    const key = f.a.nation + ":" + (f.a.code?.startsWith("aas") ? "aas" : "nas")
    if (!groups.has(key)) groups.set(key, { rows: [], total: 0, drm: naval_air_drm(f.a.nation) })
    const group = groups.get(key)
    group.rows.push(f)
    group.total += f.left
  }
  const order = [...groups.values()].sort((a, b) => b.total - a.total || a.drm - b.drm)
  const applied = { elim: 0, abort: 0 }
  while (elim || abort) {
    let available = false
    for (const group of order) {
      const f = group.rows.find(r => r.left)
      if (!f) continue
      available = true
      if (elim) {
        kill(f.a, 1)
        f.elim++
        applied.elim++
        elim--
      } else {
        f.abort++
        applied.abort++
        abort--
      }
      f.left--
      if (!elim && !abort) break
    }
    if (!available) break
  }
  return applied
}

function sortie_flight(C, side, r, n) {
  const a = r.tf == null ? game.air.find(a => a.id === r.id)
    : C.carrier_air[side].rows.find(a => sortie_key(a) === sortie_key(r))
  return { a, committed: n, left: n, elim: 0, abort: 0 }
}

function sortie_report_row(f) {
  const { id, nation, tf, ship, shipIndex } = f.a
  return { id, nation, tf, ship, shipIndex, committed: f.committed, engaged: f.engaged,
    elim: f.elim, abort: f.abort, left: f.left }
}

function sortie_resolve(C, E) {
  const { attacker: side, defender: foe, target: num, mode, fx } = E
  const defUnits = combat_units_of(C.groups[foe].find(g => g.num === num).ids)
  const text = []
  const sorties = sortie_sum(E.attack)
  const report = { side, num, mode, sorties, surprise: fx || null, die: E.die, combat: null, ad: null }
  if (fx) text.push("23.7413 惊喜空袭掷 " + E.die + " → 等级 " + fx.level + "，防守上限 −" + fx.lessCap)
  const patrol = E.defense.filter(r => r.n).map(r => sortie_flight(C, foe, r, r.n))
  const front = E.rows.filter(r => r.n).map(r => sortie_flight(C, side, r, r.n))
  const rest = E.rows.filter(r => r.n < r.max).map(r => sortie_flight(C, side, r, r.max - r.n))
  const attackLoss = (a, n) => {
    if (a.tf != null) carrier_kill(a, n, "cap-air-combat", C.hex)
    else land_air_kill(a, n, "naval-air-strike", C.hex)
  }
  report.withheld = E.defense.filter(r => r.n < r.max).map(r => ({ id: r.id, ship: r.ship, n: r.max - r.n }))
  const defenders = sortie_sum(E.defense)
  const engaged = sortie_sum(E.rows)
  text.push(side + " 空袭群 " + num + "，出击 " + sorties + "，接战 " + engaged + " 对 " + defenders +
    "，防守保留 " + report.withheld.reduce((sum, r) => sum + r.n, 0))
  if (defenders) {
    const bonus = !fx?.level && patrol.every(f => f.a.tf != null)
    const rc = naval_air_combat_round(engaged, front.map(f => f.a.nation), defenders, patrol.map(f => f.a.nation),
      bonus ? { attDrm: -1, defDrm: 1 } : {})
    const raw = rc.attackerLosses
    const first = sortie_losses(front, raw.elim, raw.abort, attackLoss)
    const extra = sortie_losses(rest, raw.elim - first.elim, raw.abort - first.abort, attackLoss)
    const applied = sortie_losses(patrol, rc.defenderLosses.elim, 0, (a, n) => {
      if (a.tf == null) land_air_kill(a, n, "cap-air-combat-cover", C.hex)
      else {
        carrier_kill(a, n, "cap-air-combat", C.hex)
        a.cap -= n
        C.carrier_air[foe].cap -= n
      }
    })
    report.combat = { ...rc, engaged, defenders, first, extra, applied }
    text.push("23.415 空战骰 " + rc.aDice + "/" + rc.dDice + (bonus ? "（CAP −1/+1）" : "") +
      "，攻方实际击落 " + (first.elim + extra.elim) + "、驱散 " + (first.abort + extra.abort) +
      "，防方击落 " + applied.elim + "、忽略驱散 " + rc.defenderLosses.abort)
  }
  // 防空时合并同一来源的接战与未接战部分，按剩余兵力重新分摊。
  const fly = E.rows.map(r => {
    const f = sortie_flight(C, side, r, r.max)
    f.engaged = r.n
    for (const part of [...front, ...rest]) if (part.a === f.a) {
      f.elim += part.elim
      f.abort += part.abort
      f.left -= part.elim + part.abort
    }
    return f
  })
  const survivors = fly.reduce((sum, f) => sum + f.left, 0)
  if (survivors) {
    const level = Math.max(0, naval_air_defense_level(defUnits, false) - (fx?.adDown || 0))
    const dice = roll_die() + roll_die()
    const raw = naval_air_defense_roll(level, dice)
    const applied = sortie_losses(fly, raw.kill, raw.abort, attackLoss)
    report.ad = { level, dice, survivors, raw, applied }
    text.push("23.42 防空等级 " + level + " 掷 " + dice + "，实际击落 " + applied.elim + "、驱散 " + applied.abort)
  } else text.push("23.416 无机突防，跳过舰队防空。")
  for (const f of fly) {
    const a = f.a
    if (a.tf != null) a.strike += f.committed - f.elim
    else C.land_strikes[a.id] = (C.land_strikes[a.id] || 0) + f.committed - f.elim
  }
  report.attack = fly.map(sortie_report_row)
  report.defense = patrol.map(sortie_report_row)
  for (const r of [...report.attack, ...report.defense])
    text.push((r.ship || r.nation) + " " + r.id + " ×" + r.committed + "，击落 " + r.elim + "、驱散 " + r.abort + "、余 " + r.left)
  const flying = fly.reduce((sum, f) => sum + f.left, 0)
  const drm = flying ? Math.min(...fly.filter(f => f.left).map(f => naval_air_drm(f.a.nation))) : 0
  C.air_round_done = true
  C.strike_report = report
  return finish_naval_strike(C, side, num, mode, defUnits, sorties, flying, drm, fx, text, report)
}

/* 23.44/23.441/23.452C：一次空袭——扣一个对该敌群的搜索结果，掷两骰查 AS 列。 */
function naval_air_strike(side, target, mode, nas, surprise) {
  const C = game.naval_combat
  if (!C || C.stage !== "air") return null
  const foe = side === "AX" ? "AW" : "AX"
  const num = Number(target)
  const group = (C.groups[foe] || []).find(g => g.num === num)
  if (!group) return null
  let wantSurprise = !!surprise
  if (wantSurprise) {
    const block = naval_surprise_eligible(C, side, num)
    if (block) { log("23.7411：" + block); return null }
  }
  const results = (C.results && C.results[side] && C.results[side][num]) || 0
  const used = ((C.air_strikes && C.air_strikes[side] && C.air_strikes[side][num]) || 0)
  if (results <= used) { log("23.452C：对群 " + num + " 没有剩余搜索结果，不能空袭。"); return null }
  if (C.port_split === "counterair") {
    log("23.411A：本次港内攻击已宣告全部反空袭，不再对舰空袭。")
    return null
  }
  if (C.port_attack && C.port_attack.navalDone) {
    log("23.411C：本次港内攻击的对舰部分已结算，不能重复。")
    return null
  }
  let reserved = 0
  if (C.port_split === "mixed") {
    reserved = Math.max(0, Math.floor(Number(C.port_split_n) || 0))
    if (reserved > 0) log("23.411B：本次为部分反空袭，保留 " + reserved + " 个中队用于反空袭，其余对舰。")
  }
  const avail = naval_air_available(C, side)
  if (avail.total <= 0) { log("23.73：没有可用的空袭兵力。"); return null }
  let pool = wantSurprise ? avail.carrierLeft : avail.total
  if (reserved > 0) {
    pool = Math.max(0, pool - reserved)
    if (pool <= 0) { log("23.411B：保留的反空袭机数已用尽对舰可用机数，本次不对舰。"); return null }
  }
  if (pool <= 0) { log("23.7411A：惊喜空袭只能用舰载机。"); return null }
  /* 23.412B：本轮同等 dex 的反空袭超杀会削减打港内舰队的机数。 */
  const ex = game.counterair_excess
  if (ex && ex.side === side && Number(ex.hex) === Number(C.hex)) {
    pool = Math.max(0, pool - ex.n)
    game.counterair_excess = null
    if (pool <= 0) { log("23.412B：反空袭超杀 " + ex.n + " 用尽了本轮可打港内舰队的机数。"); return null }
    log("23.412B：反空袭超杀 " + ex.n + "，本轮打港内舰队可用机数降为 " + pool + "。")
  }
  if (avail.allowAaf && (avail.landUnits || []).length)
    log("23.11F：港内对舰空袭，陆基 AAF 可参与（可用 " + avail.landUnits.length + " 枚陆基单位）。")
  /* 23.131B：参与对舰的 AAF 必须拆成 AAS 参战（1 AAF = 3 AAS），损失也落在 AAS 上。 */
  if (avail.allowAaf) {
    const conv = []
    for (const id of (avail.landUnits || [])) {
      const a = (game.air || []).find(x => String(x.id) === String(id))
      if (!a || a.dead) continue
      if (String(a.code) === "aaf") {
        for (const c of (aaf_to_aas(a) || [])) conv.push(c.id)
      } else conv.push(a.id)
    }
    if (conv.length) {
      let landCf = 0
      for (const id of conv) {
        const a = (game.air || []).find(x => String(x.id) === String(id))
        if (a && !a.dead) landCf += a.cf || 0
      }
      avail.landUnits = conv
      avail.land = landCf
      avail.total = Math.max(0, avail.carrier + landCf - avail.used)
      log("23.131B：港内对舰的 AAF 拆为 AAS 参战（" + conv.length + " 枚 AAS，合计 " + landCf + " 中队）。")
    }
  }
  const requested = Math.max(1, Math.floor(Number(nas) || pool))
  const limit = naval_air_strike_limit(avail.nations, wantSurprise || avail.land === 0)
  const sorties = Math.min(requested, pool, limit)
  if (sorties <= 0) return null
  const defUnits = combat_units_of(group.ids)
  C.air_round_done = true          /* 23.46：至少一轮空中攻击已结算，可宣告撤离 */
  const text = []
  /* 23.7413：惊喜等级与效果——2 级起防空 −1，3 级起对舰 +1。 */
  let surpriseFx = null
  if (wantSurprise) {
    const die = roll_die()
    surpriseFx = naval_surprise_effects(naval_surprise_level(C, side, num, die))
    C.surprise_done = true
    C.surprise_level = surpriseFx.level
    text.push("23.7413 惊喜空袭：掷 " + die + " → 等级 " + surpriseFx.level +
      (surpriseFx.adDown ? "（防空 −1）" : "") + (surpriseFx.attackDrm ? "（对舰 +1）" : "") +
      (surpriseFx.lessCap ? "（防守参战中队 −" + surpriseFx.lessCap + "，CAP 未接）" : "") +
      (surpriseFx.critical ? "（具名舰暴击 20.524 未接）" : ""))
  }
  const portBound = !!(C.port_attack && C.port_attack.counterairDone)
  if (portBound) text.push("23.411C：本次港内攻击的反空袭部分已结算，对舰阶段不再重复 CAP 空战。")
  /* 23.415/19.12A：防守方有 CAP 时先打一轮空战（损失先落在攻击机上），存活者才进防空骰。 */
  const assigned = C.carrier_air?.[foe]?.rows
  const capRows = assigned?.filter(r => r.group === group.num && r.cap && carrier_operational(r))
  const capCap = portBound ? 0 : Math.min(8, capRows ? capRows.reduce((sum, r) => sum + r.cap, 0) : naval_carrier_nas(defUnits))   /* 23.415B：防守参战最多 8 个中队 */
  const capLimit = Number(game.naval_combat?.cap_limit)
  let capSq = Number.isFinite(capLimit) && capLimit >= 0 ? Math.min(capCap, capLimit) : capCap   /* 23.415A：保留的 CAP 不参战 */
  if (surpriseFx) capSq = Math.max(0, capSq - surpriseFx.lessCap)
  /* 23.415C：空中掩护（air cover）与 CAP 合成一次空战；掩护来自防守方射程内的陆基航空。 */
  const cover = portBound ? null : C.cover_orders ? naval_group_cover(C, foe, group.num) : C.air_cover
  const coverSq = cover
    ? Math.min(8 - capSq, cover.used
      ? Object.values(cover.used).reduce((k, v) => k + (Number(v) || 0), 0)
      : Math.max(0, Math.floor(Number(cover.n) || 0)))
    : 0
  const defFightSq = Math.min(8, capSq + coverSq)
  if (coverSq > 0) text.push("23.415C：防守方另有 " + coverSq + " 个空中掩护中队参战（合计 " + defFightSq + " 个中队）。")
  let survivors = sorties
  if (capSq <= 0 && coverSq <= 0) {
    /* 19.31C：只对 CAP 参战的空战加骰修正；没有 CAP 参战（含保留全部 CAP）就不适用。 */
    text.push("19.31C：本格没有 CAP 参战（保留或起飞数为 0），不加防守 +1/攻击 −1。")
  }
  let capTotal = { attElim: 0, attAbort: 0, defElim: 0, defAbort: 0 }
  if (defFightSq > 0) {
    /* 19.12A：海上空袭的 CAP 空战只打**一轮**（不是 19.11 的多轮）；
     * 19.31C：CAP 参战且未达惊喜 1+ 时，防守骰 +1、攻击骰 −1。 */
    /* 23.415D：CAP 的 +1 在惊喜 1+ 或 air cover 参战时失去。 */
    const capDrm = ((!surpriseFx || surpriseFx.level < 1) && coverSq === 0) ? { attDrm: -1, defDrm: 1 } : {}
    if (coverSq > 0) text.push("23.415D：air cover 参战，CAP 的 +1 不再适用。")
    let attNat = avail.nations
    if (C.cap_engage === "carrier") attNat = avail.carrierNations
    else if (C.cap_engage === "land")
      attNat = [...new Set(naval_land_nas(side, C.hex, { includeAAF: true }).map(a => a.nation))]
    if (C.cap_engage && C.cap_engage !== "mixed")
      text.push("23.415B：按攻击方选择，空战以 " + ({ carrier: "舰载机", land: "陆基航空" })[C.cap_engage] + " 参战。")
    /* 23.415B：攻击方参战机数不得多于防守方——超额部分留在外面，只扣损失不参与掷骰。 */
    const engaging = Math.min(sorties, defFightSq)
    if (sorties > capSq)
      text.push("23.415B：攻击方共 " + sorties + " 机，实际只派 " + engaging + " 机参战（不得多于防守 " + capSq + "）。")
    const defNats = [...new Set([...defUnits.map(u => u.nation),
      ...((cover && cover.nations) || [])])]
    const res = naval_air_combat_resolve(engaging, attNat.length ? attNat : avail.nations, defFightSq,
      defNats, 1, capDrm)
    capTotal = res.total
    text.push("19.12A：CAP 与来袭机的空战只结算 1 轮（19.11 的多轮规则只用于反空袭）。")
    survivors = Math.max(0, sorties - res.total.attElim - res.total.attAbort)
    for (let i = 0; i < res.rounds.length; i++) {
      const rc = res.rounds[i]
      text.push("23.415 空战第 " + (i + 1) + " 轮：攻击 " + rc.attIn + " 机掷 " + rc.aDice +
        "，CAP " + rc.defIn + " 中队掷 " + rc.dDice +
        " → 攻击方损失 击落 " + rc.attackerLosses.elim + "/驱散 " + rc.attackerLosses.abort +
        "；防守方损失 击落 " + rc.defenderLosses.elim + "/驱散 " + rc.defenderLosses.abort)
    }
    /* 19.6/23.416：防守方击落数永久记到载机上；驱散只影响本次出击。 */
    const lostCap = Math.min(capSq, res.total.defElim)
    const capLoss = { applied: [] }
    if (capRows) {
      const patrol = air_commit(capRows, capSq, r => r.cap)
      air_apply_result(patrol, lostCap, 0, (row, lost) => {
        carrier_kill(row, lost, "cap-air-combat", C.hex)
        row.cap -= lost
        C.carrier_air[foe].cap -= lost
        capLoss.applied.push({ ship: row.ship, n: lost })
      })
    } else {
      const loss = naval_cap_losses_apply(defUnits, lostCap, { skipIds: C.cap_withheld_ids || [] })
      for (const a of loss.applied) {
        const u = defUnits.find(x => x.opening_tf?.ships.some(s => (s.name || s.code) === a.ship))
        air_loss_record_plain({ nation: u?.nation, code: "nas", n: a.n, reason: "cap-air-combat", hex: C.hex, unit: a.ship })
        capLoss.applied.push(a)
      }
    }
    if (res.total.defAbort > 0)
      text.push("23.416B：防守方被驱散 " + res.total.defAbort + " 中队在本轮不产生效果（只击落才永久记损失）。")
    /* 23.415C：CAP 先挨打，剩下的击落落到空中掩护中队上。 */
    const capAbsorbed = capLoss.applied.reduce((sum, a) => sum + a.n, 0)
    const coverLeft = Math.min(coverSq, Math.max(0, res.total.defElim - capAbsorbed))
    if (coverLeft > 0) {
      const covered = air_cover_losses_apply(cover, coverLeft)
      for (const a of covered.applied) {
        text.push("23.415C：空中掩护损失 " + a.unit + " −" + a.n + " 中队。")
      }
      if (covered.left > 0) text.push("23.415C：空中掩护只吸收了 " + (coverLeft - covered.left) + " 个击落。")
    }
    text.push("23.415 空战合计：" + res.rounds.length + " 轮，攻击方损失 击落 " + res.total.attElim +
      "/驱散 " + res.total.attAbort + "；防守方损失 击落 " + res.total.defElim +
      "/驱散 " + res.total.defAbort + "，突防 " + survivors + " 机" +
      (capLoss.applied.length
        ? "；CAP 永久损失 " + capLoss.applied.map(a => a.ship + " −" + a.n).join("、")
        : ""))
  }
  /* 23.42：先过防空骰——击落与驱散的中队不参与 AS 列结算。 */
  const adBase = naval_air_defense_level(defUnits, hex_port[C.hex] > 0)
  const adLevel = Math.max(0, adBase - (surpriseFx ? surpriseFx.adDown : 0))
  const adDice = roll_die() + roll_die()
  const ad = naval_air_defense_roll(adLevel, adDice)
  const flying = Math.max(0, survivors - ad.kill - ad.abort)
  text.push(side + " 空袭群 " + num + "：" + survivors + " 机，防空等级 " + adLevel +
    " 掷 " + adDice + " → 击落 " + ad.kill + "、驱散 " + ad.abort + "，突防 " + flying + " 机")
  /* 23.42/23.415：攻击方的击落要落到**具体算子**（此前只记在 air_used 出动数上，是账本缺口）。
   * 顺序按 19.6：最低 DRM 国籍先受损；舰载 NAS 的损失仍由航母侧表示，这里只处理陆基。 */
  if (C.carrier_air?.[side]?.rows) {
    const land = wantSurprise ? [] : avail.landUnits.map(id => game.air.find(a => a.id === id)).filter(Boolean)
    const carriers = C.carrier_air[side].rows
    const first = wantSurprise || C.cap_engage === "carrier"
    const pool = first ? carriers.concat(land) : land.concat(carriers)
    const fly = air_commit(pool, sorties, a => a.tf != null ? carrier_ready(C, side, a) : naval_land_ready(C, a))
    const kill = (a, n) => {
      if (a.tf != null) carrier_kill(a, n, "cap-air-combat", C.hex)
      else land_air_kill(a, n, "naval-air-strike", C.hex)
    }
    air_apply_result(fly, capTotal.attElim, capTotal.attAbort, kill)
    air_apply_result(fly, ad.kill, ad.abort, kill)
    for (const f of fly) {
      const a = f.a
      if (a.tf != null) a.strike += f.committed - f.elim
      else C.land_strikes[a.id] = (C.land_strikes[a.id] || 0) + f.committed - f.elim
      text.push(a.id + " 出击 " + f.committed + "，击落 " + f.elim + "，驱散 " + f.abort + "。")
    }
  } else {
    const attElim = Math.max(0, (capTotal.attElim || 0) + ad.kill)
    if (attElim > 0) {
      const landPool = (avail.landUnits || [])
        .map(id => (game.air || []).find(a => String(a.id) === String(id)))
        .filter(a => a && !a.dead && (a.cf || 0) > 0)
        .sort((a, b) => naval_air_drm(a.nation) - naval_air_drm(b.nation))
      let left = attElim
      for (const a of landPool) {
        if (left <= 0) break
        const take = Math.min(a.cf || 0, left)
        a.cf = (a.cf || 0) - take
        left -= take
        if (a.cf <= 0) { a.cf = 0; a.dead = true }
        air_loss_record(a, take, "naval-air-strike", C.hex)
        text.push("23.415 攻击方损失：" + a.id + " −" + take + "（余 " + (a.cf || 0) + "）")
      }
      if (left > 0) {
        /* 19.6/23.416：陆基不够时，剩余击落落到本方舰载机的 nas_lost 上（逐舰扣）。 */
        const own = combat_units_of(C.sides[side] || [])
        const capLoss = naval_cap_losses_apply(own, left)
        for (const a of capLoss.applied) {
          const u = own.find(y => (y.opening_tf?.ships || []).some(sh => (sh.name || sh.code) === a.ship))
          air_loss_record_plain({ nation: u ? u.nation : null, code: "nas", n: a.n,
            reason: "cap-air-combat", hex: C.hex, unit: a.ship })
        }
        if (capLoss.applied.length)
          text.push("19.6：攻击方舰载机永久损失 " + capLoss.applied.map(a => a.ship + " −" + a.n).join("、"))
        if (capLoss.remaining > 0)
          text.push("19.6：仍有 " + capLoss.remaining + " 个中队的损失无处落账（本方无可用舰载机）。")
      }
    }
    /* 23.416B/18.526：被驱散的攻击方陆基算子翻面（本回合不再可用），已翻面的跳过。 */
    const attAbort = Math.max(0, (capTotal.attAbort || 0) + ad.abort)
    if (attAbort > 0) {
      const pool = (avail.landUnits || [])
        .map(id => (game.air || []).find(a => String(a.id) === String(id)))
        .filter(a => a && !a.dead && (a.cf || 0) > 0 && !a.inverted)
        .sort((a, b) => naval_air_drm(a.nation) - naval_air_drm(b.nation))
      let left = attAbort
      const flipped = []
      for (const a of pool) {
        if (left <= 0) break
        a.inverted = 1
        left--
        flipped.push(a.id)
      }
      if (flipped.length) text.push("18.526/23.416B：攻击方被驱散的陆基单位翻面 " + flipped.join("/") + "。")
      if (left > 0) text.push("18.526：另有 " + left + " 个驱散结果由舰载机群或已翻面单位承担。")
    }
  }
  return finish_naval_strike(C, side, num, mode, defUnits, sorties, flying,
    Math.max(...avail.nations.map(n => naval_air_drm(n)), 0), surpriseFx, text)
}

function finish_naval_strike(C, side, num, mode, defUnits, sorties, flying, airDrm, surpriseFx, text, report) {
  const used = C.air_strikes?.[side]?.[num] || 0
  let hits = 0
  let airDice = 0
  if (flying > 0) {
    const drm = airDrm - naval_force_drm(defUnits) +
      (surpriseFx ? surpriseFx.attackDrm : 0)
    const r = roll_die() + roll_die()
    airDice = r
    hits = naval_air_strike_hits(flying, r + drm)
    text.push("23.44：" + flying + " 机 掷 " + r + (drm ? (drm > 0 ? "+" : "") + drm : "") +
      " → " + hits + " 命中")
  } else {
    text.push("23.422：攻击机全部被击落或驱散，本次空袭无效。")
  }
  if (report) Object.assign(report, { flying, airDice: airDice || null, airDrm, hits })
  if (hits > 0) {
    const target = mode === "light" ? null
      : combat_capitals(defUnits).filter(c => !c.ship.damaged).sort(capital_rank)[0]
    if (target) {
      naval_hit_named(target, hits, text)
      /* 20.5241A/C：自然双六，或惊喜 7+ 级打伤具名舰 → 暴击骰；20.525 每舰每次攻击至多一次。 */
      if ((airDice === 12 || (surpriseFx && surpriseFx.critical)) && target.ship.damaged) {
        naval_critical_apply(target, text, !naval_planned_strike(C) && hex_port[C.hex] > 0)
      }
    } else naval_hit_light(defUnits, hits, text)
  }
  if (C.port_attack) {
    C.port_attack.navalDone = true
    C.port_attack.navalUsed = (C.port_attack.navalUsed || 0) + sorties
    C.port_attack.navalHits = (C.port_attack.navalHits || 0) + hits
  }
  C.air_used = C.air_used || {}
  C.air_used[side] = (C.air_used[side] || 0) + sorties
  C.air_strikes = C.air_strikes || {}
  C.air_strikes[side] = C.air_strikes[side] || {}
  C.air_strikes[side][num] = used + 1
  C.last = text
  for (const line of text) log(line)
  return text
}
/* 单舰国籍 DRM：五战力战列舰 +1；CV/CVE −2，CVL 日美 −2 其他 −1，CVB −1（22.552A 修正段）。 */function naval_ship_drm(nation, ship) {
  let drm = NAVAL_DRM[nation] ?? 0
  if (!ship) return drm
  if (ship.code === "bb" && (ship.cf || 0) >= 5) drm += 1
  if (ship.code === "cv" || ship.code === "cve") drm -= 2
  else if (ship.code === "cvl") drm -= ["jp", "us"].includes(nation) ? 2 : 1
  else if (ship.code === "cvb") drm -= 1
  return drm
}
function naval_force_drm(units) {
  const vals = []
  for (const u of units) {
    if (!u.opening_tf || !u.opening_tf.ships.length) { vals.push(NAVAL_DRM[u.nation] ?? 0); continue }
    for (const s of u.opening_tf.ships) vals.push(naval_ship_drm(u.nation, s))
  }
  return vals.length ? Math.min(...vals) : 0
}
function combat_units_of(ids) {
  return (game.naval || []).filter(n => ids.includes(n.id) && (n.cf || 0) > 0)
}
function combat_capitals(units) {
  const list = []
  for (const u of units)
    for (const s of (u.opening_tf?.ships || []))
      if (s.factor === "fastCapital" || s.factor === "slowCapital") list.push({ unit: u, ship: s })
  return list
}
function combat_light_factors(units) {
  let cruiser = 0, one = 0
  for (const u of units) {
    cruiser += u.opening_tf?.factors?.cruiser || 0
    one += u.opening_tf?.factors?.destroyer || 0
  }
  return { cruiser, one }
}
/* 22.54A：大舰先、同尺寸快舰先、同尺寸同速中弹少者先、DRM 高者先。 */
function capital_rank(a, b) {
  const size = (b.ship.cf || 0) - (a.ship.cf || 0)
  if (size) return size
  const fast = (b.ship.factor === "fastCapital" ? 1 : 0) - (a.ship.factor === "fastCapital" ? 1 : 0)
  if (fast) return fast
  const hits = (a.ship.hits || 0) - (b.ship.hits || 0)
  if (hits) return hits
  return naval_ship_drm(b.unit.nation, b.ship) - naval_ship_drm(a.unit.nation, a.ship)
}
function unit_of_ship(shipOwner) { return shipOwner }
/* 具名舰中弹：受损 = 尺寸−1，击沉 = 尺寸（20.51/20.511A）。 */
function naval_hit_named(owner, hits, text) {
  const { unit, ship } = owner
  const size = ship.cf || 2
  const before = ship.hits || 0
  ship.hits = before + hits
  if (ship.hits >= size) {
    ship.sunk = true
    unit.opening_tf.ships = unit.opening_tf.ships.filter(s => s !== ship)
    if (ship.factor) unit.opening_tf.factors[ship.factor] =
      Math.max(0, (unit.opening_tf.factors[ship.factor] || 0) - size)
    unit.cf = Math.max(0, (unit.cf || 0) - size)
    text.push((ship.name || ship.file) + " 被击沉（" + size + " 战力）")
    naval_record_wreck(unit, ship)          /* 27.721：港内沉没可打捞 */
  } else if (ship.hits === size - 1 && !ship.damaged) {
    ship.damaged = true
    ship.damaged_turn = game.turn          /* 27.7264：受损当回合不能开修 */
    text.push((ship.name || ship.file) + " 受损（" + ship.hits + "/" + size + "）")
  } else {
    text.push((ship.name || ship.file) + " 累积 " + ship.hits + "/" + size)
  }
}
/* 轻舰中弹（20.51 结果段）：巡洋舰满两战力击沉、奇数命中受损一艘；一战力单位每命中沉一因子；
 * 混合轻型部队在两者间均分。 */
function naval_hit_light(units, hits, text) {
  let left = hits
  let guard = 0
  while (left > 0 && guard++ < 60) {
    const { cruiser, one } = combat_light_factors(units)
    const target = units.find(u => (u.opening_tf?.factors?.cruiser || 0) + (u.opening_tf?.factors?.destroyer || 0) > 0)
    if (!target) break
    if (cruiser > 0 && one > 0) {
      /* 均分：先两战力巡洋舰，再一因子驱逐舰 */
      if (left >= 2 && cruiser >= 2) {
        target.opening_tf.factors.cruiser -= 2
        target.cf = Math.max(0, (target.cf || 0) - 2)
        const ca = (target.opening_tf.ships || []).find(s => s.code === "ca" && !s.sunk)
        if (ca) { ca.sunk = true; target.opening_tf.ships = target.opening_tf.ships.filter(s => s !== ca) }
        text.push("巡洋舰被击沉（2 战力）")
        left -= 2
      } else {
        target.damaged_light = (target.damaged_light || 0) + 1
        text.push("巡洋舰受损（屏护）")
        left -= 1
      }
      if (left > 0) {
        target.opening_tf.factors.destroyer -= 1
        target.cf = Math.max(0, (target.cf || 0) - 1)
        text.push("驱逐舰因子被击沉")
        left -= 1
      }
      continue
    }
    if (cruiser > 0) {
      if (cruiser >= 2 && left >= 2) {
        target.opening_tf.factors.cruiser -= 2
        target.cf = Math.max(0, (target.cf || 0) - 2)
        const ca = (target.opening_tf.ships || []).find(s => s.code === "ca" && !s.sunk)
        if (ca) { ca.sunk = true; target.opening_tf.ships = target.opening_tf.ships.filter(s => s !== ca) }
        text.push("巡洋舰被击沉（2 战力）")
        left -= 2
      } else {
        target.damaged_light = (target.damaged_light || 0) + 1
        text.push("巡洋舰受损（屏护）")
        left -= 1
      }
      continue
    }
    target.opening_tf.factors.destroyer -= 1
    target.cf = Math.max(0, (target.cf || 0) - 1)
    text.push("驱逐舰因子被击沉")
    left -= 1
  }
}

/* 单轮交战（22.54）：大舰配对 → 余舰打轻舰群 → 轻舰按 3:1 配对互射 → 结算命中。 */
/* 一对战斗群的舰队交战（22.54）：大舰配对互射 → 余舰打轻舰群 → 轻舰 3:1 互射 → 命中结算。 */
function naval_fleet_combat_pair(a, ua, b, ub, log2) {
  if (!ua.length || !ub.length) return
  const roll = () => roll_die() + roll_die()
  const ca = combat_capitals(ua).filter(c => !c.ship.damaged).sort(capital_rank)
  const cb = combat_capitals(ub).filter(c => !c.ship.damaged).sort(capital_rank)
  const drm = naval_force_drm(ua) - naval_force_drm(ub)
  const pairs = Math.min(ca.length, cb.length)
  for (let i = 0; i < pairs; i++) {
    const mine = ca[i], theirs = cb[i]
    const asA = mine.ship.cf || 2               /* 配对互射：强度取本方该舰战力（22.55 合并火力） */
    const r = roll()
    const hits = naval_attack_hits(asA, r + drm)
    log2.push(`${a} 群 ${mine.ship.name || mine.ship.file} 掷 ${r}${drm ? (drm > 0 ? "+" : "") + drm : ""} → ${hits} 命中`)
    if (hits > 0) naval_hit_named(theirs, hits, log2)
  }
  /* 余舰（22.54B）：默认打对方轻舰群 */
  for (let i = pairs; i < ca.length; i++) {
    const as = (ca[i].ship.cf || 2)
    const r = roll()
    const hits = naval_attack_hits(as, r + drm)
    log2.push(`${a} 余舰 ${ca[i].ship.name || ca[i].ship.file} 掷 ${r} → ${hits} 命中（打轻舰群）`)
    if (hits > 0) naval_hit_light(ub, hits, log2)
  }
  /* 轻舰互射（22.54D–F）：轻舰战力按 3:1 配对，双方各以本方轻舰战力为强度打对方轻舰群 */
  const la = combat_light_factors(ua), lb = combat_light_factors(ub)
  const fa = la.cruiser + la.one, fb = lb.cruiser + lb.one
  if (fa > 0 && fb > 0) {
    const r = roll()
    const hits = naval_attack_hits(Math.min(fa, fb * 3), r + drm)
    log2.push(`${a} 轻舰 ${fa} 战力 掷 ${r} → ${hits} 命中`)
    if (hits > 0) naval_hit_light(ub, hits, log2)
    /* 超出对方三倍的余量（22.54E）改打对方大舰 */
    if (fa > fb * 3) {
      const surplus = fa - fb * 3
      const r2 = roll()
      const h2 = naval_attack_hits(surplus, r2 + drm)
      const enemyCap = combat_capitals(ub).filter(c => !c.ship.damaged).sort(capital_rank)[0]
      log2.push(`${a} 轻舰余量 ${surplus} 掷 ${r2} → ${h2} 命中（打大舰）`)
      if (h2 > 0 && enemyCap) naval_hit_named(enemyCap, h2, log2)
    }
  }
}

/* 22.421/22.422：编成战斗群。每支未载货 TF 独立成组；不足 10 战力的非 TF 力量合编；
 * 单群上限 25 战力，超出另成一群；编号 1–6，多于 6 队的为 pending（22.421C）。 */
function naval_combat_groups(units) {
  const groups = []
  const small = []
  for (const u of units) {
    const cargo = !!(u.cargo || u.transport_cargo)
    if (u.opening_tf && !cargo) {
      const f = u.opening_tf.factors || {}
      const damaged = (u.opening_tf.ships || []).some(s => s.damaged)
      groups.push({ num: 0, ids: [u.id], factors: u.cf || 0,
        fast: !(f.slowCapital > 0) && !damaged && !cargo, cargo, fastCarrier: !!f.fastCarrier })
    } else {
      small.push(u)
    }
  }
  /* 不足 10 战力的非 TF 力量合编（22.421A） */
  if (small.length) {
    let batch = { num: 0, ids: [], factors: 0, fast: true, cargo: false, fastCarrier: false }
    for (const u of small) {
      if (batch.factors + (u.cf || 0) > 25 && batch.ids.length) {
        groups.push(batch)
        batch = { num: 0, ids: [], factors: 0, fast: true, cargo: false, fastCarrier: false }
      }
      batch.ids.push(u.id)
      batch.factors += u.cf || 0
      if (!u.opening_tf) batch.fastCarrier = batch.fastCarrier || false
    }
    if (batch.ids.length) groups.push(batch)
  }
  groups.forEach((g, i) => { g.num = i + 1; g.pending = i >= 6 })
  return groups
}
/* 22.425：编号 ≤ 轮次为 active，其余 distant；pending 不参与。 */
function naval_group_status(C, side, g) {
  if (g.pending) return "pending"
  return g.num <= C.round ? "active" : "distant"
}
/* 22.451：搜索骰数。空中搜索与密码未接线，留 0；每已结算一轮 +1。 */
function naval_search_dice(C, side) {
  let d = 0
  for (const g of C.groups[side] || []) {
    const st = naval_group_status(C, side, g)
    if (st === "active" && g.factors >= 10) d += 1
    else if (st === "distant" && g.fastCarrier) d += 1
  }
  d += Math.max(0, C.round - 1)
  /* 22.4422C：空中搜索每中队 +1 骰，最多 +3。 */
  d += Math.min(3, Math.max(0, Math.floor(Number((C.search_air && C.search_air[side]) || 0))))
  return d
}
/* 22.45/22.452：掷搜索骰，点数等于敌方某战斗群编号即发现该群。
 * found[side] = 该方被敌方发现的战斗群编号。 */
function naval_combat_search_side(C, side) {
  const foe = side === "AX" ? "AW" : "AX"
  const dice = naval_search_dice(C, side)
  const rolls = []
  for (let i = 0; i < dice; i++) rolls.push(roll_die())
  const groups = (C.groups[foe] || []).filter(g => !g.pending)
  const dice_rolls = rolls
  const hits = [...new Set(rolls.filter(r => groups.some(g => g.num === r)))].sort()
  /* 22.452C：每个命中点数是「一个搜索结果」，可供空袭/舰队交战各用一次。 */
  C.results = C.results || {}
  C.results[side] = C.results[side] || {}
  for (const r of dice_rolls) {
    if (!groups.some(g => g.num === r)) continue
    C.results[side][r] = (C.results[side][r] || 0) + 1
  }
  C.found[foe] = [...new Set([...(C.found[foe] || []), ...hits])].sort()
  C.search = C.search || {}
  C.search[side] = { dice, rolls, hits }
  return C.search[side]
}
/* 舰队交战配对：active 群主动打「已被本方发现」的敌方群，编号升序一对一（22.452C）。 */
function naval_combat_pairs(C) {
  const pairs = []
  const used = new Set()
  for (const att of ["AX", "AW"]) {
    const def = att === "AX" ? "AW" : "AX"
    const actives = (C.groups[att] || []).filter(g => !g.pending && g.num <= C.round)
    const targets = (C.found[def] || []).filter(n => (C.groups[def] || []).some(g => g.num === n && !g.pending)).sort((x, y) => x - y)
    let i = 0
    for (const g of actives) {
      if (i >= targets.length) break
      const tn = targets[i++]
      if (used.has(def + ":" + tn) || used.has(att + ":" + g.num)) continue
      const tg = C.groups[def].find(x => x.num === tn)
      used.add(att + ":" + g.num); used.add(def + ":" + tn)
      pairs.push({ attacker: att, a: g, defender: def, t: tg })
    }
  }
  return pairs
}
/* 一轮舰队交战：只打「被发现」的战斗群对（22.452A/C）。
 * 从空袭阶段直接进入也可以：先把阶段切到 fleet 再结算。 */
function naval_combat_round() {
  const C = game.naval_combat
  if (!C || (C.stage !== "fleet" && C.stage !== "air")) return null
  C.stage = "fleet"
  const log2 = []
  const pairs = naval_combat_pairs(C)
  C.pairs = pairs.map(p => ({ a: p.a.num, t: p.t.num, attacker: p.attacker }))
  for (const p of pairs) {
    const ua = combat_units_of(p.a.ids)
    const ub = combat_units_of(p.t.ids)
    log2.push("第 " + C.round + " 轮舰队交战：" + p.attacker + " 群 " + p.a.num + " vs 群 " + p.t.num)
    naval_fleet_combat_pair(p.attacker, ua, p.defender, ub, log2)
  }
  if (!pairs.length) log2.push("22.452A：本轮没有发现对方战斗群，未发生舰队交战。")
  C.stage = "after"
  C.last = log2
  for (const line of log2) log(line)
  return log2
}

/* ============================================================
 * 27.721 受损舰修理与港内打捞（P2-N07）
 * ============================================================
 * 修理表（27.721）：巡洋舰受损 1 回合、不花造船点；具名舰受损 2 回合、1 造船点。
 * 运输船返航即免费修复（一战力单位不进入 damaged，故不列）。港内沉没的具名舰
 * 可花 1 造船点 + 3 BRP 打捞为 damaged；巡洋舰/驱逐舰/CVE 沉于港内永久消灭。 */
const NAVAL_REPAIR_CA_TURNS = 1
const NAVAL_REPAIR_NAMED_TURNS = 2
const NAVAL_REPAIR_NAMED_BRP = 3        /* 27.7262：具名舰开修要付 3 BRP */
const NAVAL_SALVAGE_BRP = 3
function naval_repair_window() {
  return foundation() && game.state === "move" && game.segment === "construction"
}
function naval_repair_turns(ship) {
  return ship && ship.code === "ca" ? NAVAL_REPAIR_CA_TURNS : NAVAL_REPAIR_NAMED_TURNS
}
function naval_repair_sb_cost(ship) {
  return ship && ship.code === "ca" ? 0 : 1
}
/* 27.7262：巡洋舰修理免费；具名舰 1 造船点 + 3 BRP。 */
function naval_repair_brp_cost(ship) {
  return ship && ship.code === "ca" ? 0 : NAVAL_REPAIR_NAMED_BRP
}
/* 修理必须在有船坞的港口（27.721 的修理行按船坞计）。港名取自 hex_city_name。 */
function naval_yard_port_at(hex) {
  if (!hex_port[hex]) return null
  const port = hex_city_name[hex]
  if (!port) return null
  return SHIPYARD_PORT_RATES[port] ? port : null
}
function naval_repairing(unitId, index) {
  return (game.naval_repairs || []).some(r => r.unit_id === unitId && r.index === index)
}
/* 候选：本方行动、建造阶段、舰队停在有船坞的港口、编成里有受损具名舰。 */
function naval_repair_candidates(side) {
  if (!naval_repair_window()) return []
  const out = []
  for (const u of game.naval) {
    if (side_of_nation(u.nation) !== side || !u.opening_tf || u.hex == null) continue
    const port = naval_yard_port_at(u.hex)
    if (!port) continue
    ;(u.opening_tf.ships || []).forEach((ship, index) => {
      if (!ship.damaged || ship.sunk) return
      if (ship.damaged_turn != null && ship.damaged_turn >= game.turn) return  /* 27.7264 */
      if (naval_repairing(u.id, index)) return
      out.push({ key: u.id + "/" + index, unit: u, ship, index, port,
        turns: naval_repair_turns(ship), sb: naval_repair_sb_cost(ship) })
    })
  }
  return out
}
function naval_repair_block_reason(unit, ship, port) {
  if (!foundation()) return "本规则集未启用舰艇修理。"
  if (!naval_repair_window()) return "只有本方建造阶段才能开始修理。"
  if (!unit || !ship) return "找不到这艘受损舰。"
  if (side_of_nation(unit.nation) !== acting_side()) return "不是本方舰艇。"
  if (!port) return "这艘舰停的港口没有船坞，不能修理。"
  if (ship.damaged_turn != null && ship.damaged_turn >= game.turn)
    return "受损当回合不能开修（27.7264）。"
  if (naval_repair_sb_cost(ship) > 0 && shipyard_points_left(port) <= 0)
    return `${port} 本回合建造点已用完（修理需 ${naval_repair_sb_cost(ship)} 点）。`
  if (naval_repair_brp_cost(ship) > 0 && !can_pay(unit.nation, naval_repair_brp_cost(ship)))
    return `BRP 或建造限额不足（修理需 ${naval_repair_brp_cost(ship)} BRP）。`
  return null
}
function naval_repair_start(key) {
  if (!naval_repair_window()) return
  const [uid, idx] = String(key).split("/")
  const unit = game.naval.find(n => String(n.id) === uid)
  const index = Number(idx)
  const ships = unit && unit.opening_tf && unit.opening_tf.ships
  const ship = ships && ships[index]
  const port = unit ? naval_yard_port_at(unit.hex) : null
  const reason = naval_repair_block_reason(unit, ship, port)
  if (reason) { log("27.721：" + reason); return }
  push_undo()
  const sb = naval_repair_sb_cost(ship)
  const brp = naval_repair_brp_cost(ship)
  if (sb > 0) shipyard_spend_point(port)
  if (brp > 0) change_brp(unit.nation, -brp)
  const entry = {
    id: "R" + ((game.naval_repair_seq = (game.naval_repair_seq || 0) + 1)),
    nation: unit.nation, port, hex: unit.hex, unit_id: unit.id,
    ship: ship.name || ship.file, file: ship.file, code: ship.code,
    cf: ship.cf, factor: ship.factor, turns: naval_repair_turns(ship),
    sb, brp, started_turn: game.turn, hits: ship.hits,
  }
  /* 27.7261：入修即离开可部署编成，进 Waiting for Repair 盒。 */
  ships.splice(index, 1)
  if (ship.factor) unit.opening_tf.factors[ship.factor] =
    Math.max(0, (unit.opening_tf.factors[ship.factor] || 0) - (ship.cf || 0))
  unit.cf = Math.max(0, (unit.cf || 0) - (ship.cf || 0))
  game.naval_repairs = game.naval_repairs || []
  game.naval_repairs.push(entry)
  log("27.721：" + entry.ship + " 在 " + port + " 进入待修（" + entry.turns + " 回合" +
    (sb ? "，1 造船点" : "，不收建造点") + (brp ? "，" + brp + " BRP" : "") + "）")
}
/* 27.7267/27.7272D：修好的舰进图板 Launch 行，按建造阶段的下水流程重新落位。 */
function naval_repairs_sweep() {
  const list = game.naval_repairs || []
  if (!list.length) return
  const keep = []
  for (const r of list) {
    if (game.turn - r.started_turn < r.turns) { keep.push(r); continue }
    game.shipyards = game.shipyards || []
    game.shipyards.push({
      id: "S" + ((game.shipyard_seq = (game.shipyard_seq || 0) + 1)),
      nation: r.nation, code: r.code, cf: r.cf, file: r.file, name: r.ship,
      yard_port: r.port, row: SHIPYARD_LAUNCH_ROW, yard_level: 0,
      season: TURNS[game.turn]?.season, repaired: true, turn: game.turn,
    })
    log("27.721：" + r.ship + " 修理完成，进 " + r.port + " 图板 Launch 行（27.7267），" +
      "可在本方建造阶段下水。")
  }
  game.naval_repairs = keep
}
/* 港内沉舰：具名舰记入残骸表等打捞，巡洋舰/驱逐舰/CVE 永久消灭（27.721 末段）。 */
function naval_record_wreck(unit, ship) {
  const hex = game.naval_combat && game.naval_combat.hex
  if (hex == null || !hex_port[hex] || hex_nation[hex] !== unit.nation) return false
  const port = naval_yard_port_at(hex)              /* 打捞/修理都要船坞（27.721） */
  if (!port) return false
  if (ship.code === "ca" || ship.code === "dd" || ship.code === "cve") {
    log("27.721：" + (ship.name || ship.file) + " 在港内沉没，永久消灭（巡洋舰/驱逐舰/CVE 不可打捞）。")
    return false
  }
  game.naval_wrecks = game.naval_wrecks || []
  game.naval_wreck_seq = (game.naval_wreck_seq || 0) + 1
  game.naval_wrecks.push({
    id: "W" + game.naval_wreck_seq, nation: unit.nation, port,
    hex, unit_id: unit.id, ship: ship.name || ship.file, file: ship.file,
    code: ship.code, cf: ship.cf, factor: ship.factor, turn: game.turn,
  })
  log("27.721：" + (ship.name || ship.file) + " 沉于 " + port +
    " 港内，可花 1 造船点 + 3 BRP 打捞。")
  return true
}
function naval_salvage_block_reason(wreck) {
  if (!foundation()) return "本规则集未启用打捞。"
  if (!naval_repair_window()) return "只有本方建造阶段才能打捞。"
  if (!wreck) return "找不到这艘残骸。"
  if (side_of_nation(wreck.nation) !== acting_side()) return "不是本方残骸。"
  const port = naval_yard_port_at(wreck.hex)
  if (!port) return "残骸所在的港口没有船坞。"
  if (shipyard_points_left(port) <= 0) return `${port} 本回合建造点已用完（打捞需 1 点）。`
  if (!can_pay(wreck.nation, NAVAL_SALVAGE_BRP))
    return `BRP 或建造限额不足（打捞需 ${NAVAL_SALVAGE_BRP} BRP）。`
  return null
}
function naval_salvage(id) {
  const wreck = (game.naval_wrecks || []).find(w => w.id === id)
  const port = wreck ? naval_yard_port_at(wreck.hex) : null
  const reason = naval_salvage_block_reason(wreck)
  if (reason) { log("27.721：" + reason); return }
  push_undo()
  change_brp(wreck.nation, -NAVAL_SALVAGE_BRP)
  shipyard_spend_point(port)
  game.naval_wrecks = (game.naval_wrecks || []).filter(w => w !== wreck)
  let unit = game.naval.find(n => n.id === wreck.unit_id && n.opening_tf)
  if (!unit) unit = game.naval.find(n => n.opening_tf && n.nation === wreck.nation &&
    n.hex === wreck.hex)
  if (!unit) {
    /* 27.7262–3：港口里没有接收舰队时，打捞成一支只含该受损舰的新编成，留在原港。 */
    const id = "N" + (++game.naval_seq)
    unit = {
      id, nation: wreck.nation, code: "tf", cf: 0, hex: wreck.hex,
      opening_tf: {
        id, face: 0, name: "打捞舰", ports: [], ships: [],
        factors: wreck.factor ? { [wreck.factor]: wreck.cf } : {},
      },
    }
    game.naval.push(unit)
    log("27.721：打捞后在 " + port + " 新建编成 " + id + " 接收该舰。")
  }
  unit.opening_tf.ships = unit.opening_tf.ships || []
  unit.opening_tf.ships.push({
    file: wreck.file, name: wreck.ship, code: wreck.code, cf: wreck.cf,
    factor: wreck.factor, hits: Math.max(0, wreck.cf - 1), damaged: true,
    damaged_turn: game.turn,               /* 27.7264：打捞当回合不能开修 */
  })
  if (wreck.factor) unit.opening_tf.factors[wreck.factor] =
    (unit.opening_tf.factors[wreck.factor] || 0) + wreck.cf
  unit.cf = (unit.cf || 0) + wreck.cf
  log("27.721：" + wreck.ship + " 从 " + port + " 港内打捞为受损（1 造船点 + " +
    NAVAL_SALVAGE_BRP + " BRP），可继续按 27.721 修理。")
}

/* 22.6/22.7：交战结束 → 双方返航、参战翻面、交还原阶段控制权。 */
function naval_combat_finish(reason) {
  const C = game.naval_combat
  if (!C) { game.state = "move"; return }
  const ids = [...(C.sides.AX || []), ...(C.sides.AW || [])]
  for (const n of combat_units_of(ids)) {
    n.inverted = n.inverted || 1
    n.moved = 1
    if (!n.inverted_reason) naval_invert(n, "activity")
    n.patrol_hex = undefined
    if (n.ship_base != null) n.hex = n.ship_base       /* 返航到出发港（21.222/22.28） */
  }
  game.naval_combat = undefined
  for (const a of game.air || []) {
    const n = C.final_aborts?.[a.id]
    if (n && air_invert_sq(a, n)) a.inverted_reason = "carrier-counterair"
  }
  set_active_player(C.returnSide || game.phasing)
  game.naval_mission = undefined
  game.intercept = undefined
  game.naval_sel = undefined
  game.state = "move"
  log((reason || "22.7") + "：交战结束，参战舰艇返航并翻面（22.26），交还原阶段的换港/巡逻流程。")
}

/* 22.41/22.421：交战开始 —— 编战斗群、清发现状态，进入第 1 轮搜索。 */
/* 22.431：编组后、搜索前先分配舰载航空（CAP / 反空袭），双方确认后进入搜索。 */
function carrier_roster(C, side) {
  const units = combat_units_of(C.sides[side])
  carrier_nas_materialize(units)
  const withheld = new Map()
  const rows = []
  for (const u of carrier_nas_units_of(units)) {
    if (!u.cf || u.shipRef.nas_inverted) continue
    const blocked = withheld.get(u.shipRef) ?? (u.shipRef.nas_inverted_sq || 0)
    withheld.set(u.shipRef, Math.max(0, blocked - u.cf))
    if (blocked >= u.cf) continue
    const tf = units.find(t => t.id === u.unit)
    const group = C.groups[side].find(g => g.ids.includes(tf.id))
    rows.push({ id: u.id, cf: u.cf - blocked, ship: u.ship, tf: u.unit, shipIndex: tf.opening_tf.ships.indexOf(u.shipRef),
      group: group?.num, nation: tf.nation, cap: 0, counterair: 0, aborted: 0, used: 0, strike: 0 })
  }
  return rows
}

function naval_carrier_air_init(C) {
  if (!C.id) C.id = next_naval_combat_id()
  C.carrier_air = {}
  C.land_aborts = {}
  C.land_strikes = {}
  C.withheld = {}
  delete C.engagement
  delete C.strike_report
  C.cover_orders = {}
  C.search_done = {}
  C.carrier_results = []
  C.carrier_counterair_last = null
  for (const side of ["AX", "AW"]) {
    const rows = carrier_roster(C, side)
    C.carrier_air[side] = { rows, cap: 0, counterair: 0, confirmed: false, aborted: 0, used: 0, targets: [] }
  }
  C.carrier_air_open = ["AX", "AW"].some(side => C.carrier_air[side].rows.length)
  C.stage = C.carrier_air_open ? "carrier_air" : "search"
  if (C.carrier_air_open) log("22.431：编组后的舰载航空分配，双方确认后搜索。")
  carrier_advance(C)
}

/* 兼容旧存档中只有总量的分配。旧档没有逐舰来源时按编组顺序补齐。 */
function carrier_restore(C) {
  if (!C.carrier_air || C.carrier_air.AX.rows) return
  C.id = next_naval_combat_id()
  C.returnSide = game.phasing
  C.carrier_results = []
  C.land_aborts = {}
  C.land_strikes = {}
  C.cover_orders = {}
  C.search_done = {}
  C.search_side = game.solo ? "Solo" : game.active
  C.pendingNo = 1
  for (const side of ["AX", "AW"]) {
    const A = C.carrier_air[side]
    A.rows = carrier_roster(C, side)
    A.targets = C.carrier_counterair_last?.side === side ? [C.carrier_counterair_last.hex] : []
    for (const kind of ["cap", "aborted", "counterair"]) {
      let remaining = A[kind] || 0
      for (const r of A.rows) {
        r[kind] = Math.min(remaining, r.cf - r.cap - r.aborted)
        remaining -= r[kind]
      }
      A[kind] = (A[kind] || 0) - remaining
    }
  }
  if (C.stage === "air") {
    // 旧档只记总出击量，先保留当轮已经消耗的额度。
    C.prior_strikes = { ...C.air_used }
    if (C.air_cover) delete C.cover_orders
  }
  if (["carrier_air", "carrier_counterair"].includes(C.stage)) carrier_advance(C)
}

function carrier_advance(C) {
  C.pendingNo = (C.pendingNo || 0) + 1
  if (C.stage === "carrier_air") {
    for (const side of ["AX", "AW"]) {
      const A = C.carrier_air[side]
      if (A.confirmed) continue
      if (game.solo && !A.rows.length) { A.confirmed = true; continue }
      C.carrier_side = side
      set_active_player(side)
      return
    }
    C.stage = "carrier_counterair"
    for (const side of ["AX", "AW"]) {
      const A = C.carrier_air[side]
      log("22.431：" + side + " 确认 CAP " + A.cap + "、反空袭 " + A.counterair + " 个中队。")
    }
  }
  if (C.stage === "carrier_counterair") {
    for (const side of ["AX", "AW"]) {
      const A = C.carrier_air[side]
      if (A.counterair && naval_carrier_targets(C, side).length) {
        C.carrier_side = side
        set_active_player(side)
        return
      }
      for (const r of A.rows) r.counterair = 0
      A.counterair = 0
    }
    log("22.432：舰载反空袭结束，进入搜索。")
  }
  C.stage = "search"
  C.carrier_side = null
  C.search_side = game.solo ? "Solo" : (C.returnSide || game.phasing)
  set_active_player(C.returnSide || game.phasing)
}

function naval_cap_count(C, side) {
  const rows = C.carrier_air?.[side]?.rows
  if (!rows) return naval_carrier_nas(combat_units_of(C.sides[side]))
  return rows.filter(carrier_operational).reduce((sum, r) => sum + Math.max(0, r.cap - (C.withheld?.[sortie_key(r)] || 0)), 0)
}

function naval_air_busy(C, side) {
  const ids = [...(C.search_air_ids?.[side] || []), ...(C.air_cover?.ids || [])]
  for (const orders of [C.cover_orders, C.land_aborts, C.land_strikes, C.final_aborts])
    for (const [id, amount] of Object.entries(orders || {})) if (amount) ids.push(id)
  return new Set(ids.map(String))
}

function naval_group_cover(C, side, num) {
  const units = game.air.filter(a => C.cover_orders[a.id] === num && side_of_nation(a.nation) === side && naval_land_ready(C, a))
  return { ids: units.map(a => a.id), nations: units.map(a => a.nation),
    used: Object.fromEntries(units.map(a => [a.id, naval_land_ready(C, a)])) }
}

/* 搜索前逐单位选择任务。双席只看本方掩护目标，Solo 同时配置双方。 */
function naval_search_orders(C) {
  const options = []
  for (const side of (game.solo ? ["AX", "AW"] : [C.search_side])) {
    const carried = C.search_carrier_used?.[side] || {}
    const searched = C.search_air_ids?.[side] || []
    const budget = 3 - (C.search_air?.[side] || 0)
    for (const r of C.carrier_air[side].rows) {
      const current = carried[r.id] || 0
      const max = current + Math.min(budget, carrier_ready(C, side, r))
      if (max) options.push({ side, id: r.id, ship: r.ship, current, max, groups: [] })
    }
    for (const a of naval_land_nas(side, C.hex, { includeAAF: true })) {
      const cf = naval_land_ready(C, a)
      const current = searched.includes(a.id) ? cf : 0
      const max = air_role_allows("search", a.code) && cf <= budget + current ? cf : 0
      const groups = air_role_allows("cover", a.code) ? C.groups[side].map(g => g.num) : []
      if (max || groups.length) options.push({ side, id: a.id, current, max, groups, cover: C.cover_orders[a.id] })
    }
  }
  return options
}

function carrier_ticket(C) {
  return [C.id, C.round, C.carrier_side, C.pendingNo].join(":")
}

function carrier_kill(row, n, reason, hex) {
  const ship = carrier_ship(row)
  const nas = ship.nas_units.find(u => String(u.id) === row.id)
  nas.cf -= n
  row.cf -= n
  ship.nas_units = ship.nas_units.filter(u => u.cf > 0)
  ship.nas_lost = (ship.nas_lost || 0) + n
  const e = air_loss_record_plain({ nation: row.nation, code: "nas", n, reason, hex, unit: row.ship })
  Object.assign(e, { tf: row.tf, nas: row.id, shipIndex: row.shipIndex })
}

/* 22.431/17.32：舰载 NAS 航程内、有敌方航空的陆基机场。 */
function naval_carrier_targets(C, side) {
  const foe = side === "AX" ? "AW" : "AX"
  const nations = [...new Set(combat_units_of(C.sides[side]).map(u => u.nation))]
  const speed = Math.max(3, ...nations.map(n => (air_def("nas", n)?.speed) || 3))
  const hexes = new Set()
  for (const a of (game.air || [])) {
    if (!air_ready_cf(a) || a.hex == null) continue
    if (side_of_nation(a.nation) !== foe) continue
    const x = Number(a.hex)
    if (!is_ground_hex(x) || !hex_air_capacity(x)) continue
    if (naval_air_hex_distance(x, C.hex, speed) == null) continue
    if (!C.carrier_air[side].targets.includes(x)) hexes.add(x)
  }
  return [...hexes].sort((a, b) => a - b)
}
function next_naval_combat_id() {
  game.naval_combat_serial = (game.naval_combat_serial || 0) + 1
  return game.naval_combat_serial
}

function naval_combat_begin(hex, sides, interceptor) {
  const C = {
    id: next_naval_combat_id(), returnSide: acting_side(),
    hex, round: 1, stage: "search", pending: true, sides,
    interceptor: interceptor || null,          /* 22.461B：平手由拦截方先空袭 */
    groups: {
      AX: naval_combat_groups(combat_units_of(sides.AX)),
      AW: naval_combat_groups(combat_units_of(sides.AW)),
    },
    found: { AX: [], AW: [] },
    results: { AX: {}, AW: {} },
    air_used: { AX: 0, AW: 0 }, air_strikes: { AX: {}, AW: {} },
    search: null, pairs: [], last: [],
  }
  game.naval_combat = C
  naval_carrier_air_init(C)
  return C
}

function legacy_naval_air_actions(C) {
  /* 22.4422：本方可用的搜索中队数逐值下发。 */
  {
    const selfSide = acting_side()
    const coverSet = new Set(((C.air_cover && C.air_cover.ids) || []).map(String))
    const searchPool = naval_land_nas(selfSide, C.hex, { includeAAF: true })
      .filter(a => !a.inverted && air_role_allows("search", a.code))
      .filter(a => !coverSet.has(String(a.id)))
    const carrierFree = carrier_search_free_cf(acting_side(), C)
    for (let n = 1; n <= Math.min(3, searchPool.length + carrierFree); n++) gen_action("air_search", n)
    for (const a of searchPool) gen_action("air_search_unit", a.id)
    for (const u of carrier_search_free_units(acting_side(), C)) gen_action("air_search_unit", u.id)
  }
  /* 23.415C：防守方可用陆基航空的空中掩护中队数逐值下发。 */
  {
    const foeSide = acting_side() === "AX" ? "AW" : "AX"
    const searchSet = new Set(((C.search_air_ids && C.search_air_ids[foeSide]) || []).map(String))
    const coverPool = naval_land_nas(foeSide, C.hex, { includeAAF: true })
      .filter(a => !a.inverted && air_role_allows("cover", a.code))
      .filter(a => !searchSet.has(String(a.id)))
    for (let n = 1; n <= Math.min(8, coverPool.length); n++) gen_action("air_cover", n)
    /* 23.415C 逐枚版：每个可选单位一个动作，另给清空。 */
    for (const a of coverPool) gen_action("air_cover_unit", a.id)
    for (const id of ((C.air_cover && C.air_cover.ids) || [])) gen_action("air_cover_remove", id)
    if (C.air_cover && (C.air_cover.ids || []).length) gen_action("air_cover_clear")
  }
}

states.naval_combat = {
  inactive: "movement",
  prompt() {
    const C = game.naval_combat
    if (!C) { game.state = "move"; return }
    /* 22.461B：搜索结果多的一方先空袭，平手由拦截方先（震荡方 = AX 侧发起）。 */
    const resultsTotal = s => Object.values((C.results && C.results[s]) || {})
      .reduce((n, v) => n + v, 0)
    const tie = C.interceptor === "AW" ? "AW" : "AX"   /* C.interceptor 存的是侧别 */
    const first = resultsTotal("AX") === resultsTotal("AW") ? tie
      : (resultsTotal("AX") > resultsTotal("AW") ? "AX" : "AW")
    C.air_side = C.stage === "air" ? (C.air_side || first) : undefined
    C.air_passed = C.stage === "air" ? (C.air_passed || []) : []
    const stageText = C.stage === "search"
      ? "第 " + C.round + " 轮搜索（22.45）：分配搜索和掩护后掷骰，只有被发现的战斗群才能交战。"
      : C.stage === "carrier_air"
        ? "22.431：编组后先分配舰载航空（CAP / 反空袭），双方确认后搜索。"
      : C.stage === "carrier_counterair"
        ? "22.432：按航程选择陆基基地，逐基地单轮反空袭。"
      : C.stage === "air"
        ? "第 " + C.round + " 轮空袭（23.44）：" + C.air_side + " 先攻击已发现的战斗群，每个搜索结果限一次。"
        : C.stage === "fleet"
          ? "第 " + C.round + " 轮舰队交战（22.54）：对已发现的战斗群逐个结算。"
          : "第 " + C.round + " 轮已结算。可再开一轮（22.451C 搜索骰 +1）或撤出（22.6）。"
    view.prompt = stageText + "（" + hex_name[C.hex] + "）"
    if (C.engagement) sortie_prompt(C)
    else if (C.stage === "carrier_air") {
      const A = C.carrier_air[C.carrier_side]
      const ticket = carrier_ticket(C)
      A.rows.forEach((row, index) => {
        const group = A.rows.filter(r => r.group === row.group)
        const capMax = Math.ceil(group.reduce((sum, r) => sum + r.cf, 0) / 3)
        const otherCap = group.reduce((sum, r) => sum + r.cap, 0) - row.cap
        for (const kind of ["cap", "counterair"]) {
          const limit = kind === "cap" ? Math.min(row.cf - row.counterair, capMax - otherCap) : row.cf - row.cap
          for (let n = 0; n <= limit; n++)
            gen_action("naval_carrier_assign", ticket + ":" + index + ":" + kind + ":" + n)
        }
      })
      gen_action("naval_carrier_confirm", ticket)
    } else if (C.stage === "carrier_counterair") {
      const ticket = carrier_ticket(C)
      for (const h of naval_carrier_targets(C, C.carrier_side))
        for (let n = 1; n <= Math.min(8, C.carrier_air[C.carrier_side].counterair); n++)
          gen_action("naval_carrier_counterair_target", ticket + ":" + h + ":" + n)
      gen_action("naval_carrier_skip", ticket)
    } else if (C.stage === "search") {
      if (C.id) {
        const ticket = [C.id, C.round, C.search_side, C.pendingNo].join(":")
        naval_search_orders(C).forEach((o, i) => {
          const tag = ticket + ":" + i + ":"
          if (o.current || o.cover) gen_action("naval_carrier_order", tag + "clear:0")
          for (let n = o.ship ? 1 : o.max; n > 0 && n <= o.max; n++)
            gen_action("naval_carrier_order", tag + "search:" + n)
          for (const num of o.groups) gen_action("naval_carrier_order", tag + "cover:" + num)
        })
      }
      gen_action("combat_search")
    }
    else if (C.stage === "air") {
      const foe = C.air_side === "AX" ? "AW" : "AX"
      const avail = naval_air_available(C, C.air_side)
      for (const n of (C.found[foe] || []).slice().sort((a, b) => a - b)) {
        const results = (C.results?.[C.air_side]?.[n] || 0) -
          (C.air_strikes?.[C.air_side]?.[n] || 0)
        if (results <= 0) continue
        const size = naval_planned_strike(C) ? sortie_sum(sortie_attackers(C, C.air_side, avail, false))
          : Math.min(avail.total, naval_air_strike_limit(avail.nations, avail.land === 0))
        if (size <= 0) continue
        gen_action("air_strike", n + ":named:" + size)
        gen_action("air_strike", n + ":light:" + size)
        /* 22.461A/23.7411：满足资格时给「惊喜空袭」（只用舰载机、每轮一次、该群首击）。 */
        if (naval_surprise_eligible(C, C.air_side, n) === null && avail.carrierLeft > 0) {
          const csize = naval_planned_strike(C) ? sortie_sum(sortie_attackers(C, C.air_side, avail, true))
          : Math.min(avail.carrierLeft, naval_air_strike_limit(avail.nations, true))
          if (csize > 0) {
            gen_action("air_strike", n + ":named:" + csize + ":surprise")
            gen_action("air_strike", n + ":light:" + csize + ":surprise")
          }
        }
      }
      /* 23.131A/23.152D：空袭阶段可以现场拆 AAF / 合并 AAS。 */
      {
        const busy = naval_air_busy(C, acting_side())
        const used = ((C.air_used && C.air_used[acting_side()]) || 0) > 0 ||
          Object.keys(C.air_strikes?.[acting_side()] || {}).length
        if (!used) for (const a of aaf_splittable(acting_side(), C.hex))
          if (!busy.has(String(a.id))) gen_action("air_split_aaf", a.id)
        for (const g of aas_merge_groups(acting_side(), C.hex))
          if (g.ids.some(id => !busy.has(String(id)))) gen_action("air_merge_aas", g.key)
      }
      if (!naval_planned_strike(C)) {
        for (const m of ["carrier", "land", "mixed"]) gen_action("cap_engage", m)
        if (!C.id) legacy_naval_air_actions(C)
        for (const m of ["counterair", "mixed", "naval"]) gen_action("port_split", m)
        if (C.port_attack && !C.port_attack.counterairDone) {
          gen_action("port_counterair")
          for (let n = 1; n <= 7; n++) gen_action("port_counterair_limit", n)
        }
        {
          /* 23.411B：部分反空袭要指定保留机数，按当时可用兵力枚举。 */
          const av = naval_air_available(C, C.air_side)
          const cap = Math.min(10, Math.max(0, av.total))
          for (let n = 1; n <= cap; n++) gen_action("port_split", "mixed:" + n)
        }
      }
      gen_action("air_pass")
      /* 双席位不能由攻击方替对手保留 CAP。 */
      if (!naval_planned_strike(C) && (game.solo || !C.id)) {
        const foeSide = C.air_side === "AX" ? "AW" : "AX"
        const capCap = Math.min(8, naval_cap_count(C, foeSide))
        for (let n = 0; n <= capCap; n++) gen_action("cap_withhold", n)
      }
      gen_action("combat_round")
    } else if (C.stage === "fleet") gen_action("combat_round")
    else gen_action("combat_continue")
    if (!C.carrier_side && !C.engagement) {
      if (game.solo || game.active === "AX") gen_action("withdraw_ax")
      if (game.solo || game.active === "AW") gen_action("withdraw_aw")
      gen_action("combat_finish")
    }
    if (C.id) {
      const tag = [C.id, C.round, C.stage, C.air_side || game.active, C.pendingNo].join(":")
      if (view.actions.air_strike)
        view.actions.air_strike = view.actions.air_strike.map(arg => arg + "@" + tag)
      for (const verb of ["combat_search", "combat_round", "combat_continue", "withdraw_ax", "withdraw_aw", "combat_finish", "air_pass"])
        if (view.actions[verb]) view.actions[verb] = [tag]
    }
    if (!C.carrier_side && !C.engagement && game.undo.length) gen_action("undo")
    const groupView = side => (C.groups[side] || []).map(g => ({
      num: g.num, ids: g.ids, factors: g.factors,
      fast: g.fast, fastCarrier: g.fastCarrier, cargo: g.cargo,
      status: naval_group_status(C, side, g),
      found: (C.found[side] || []).includes(g.num),
    }))
    const inPort = !naval_planned_strike(C) && hex_port[C.hex] > 0
    view.naval_combat = {
      hex: hex_to_id(C.hex), round: C.round, stage: C.stage,
      confirmSearch: C.id && !game.solo && C.stage === "search" && !Object.keys(C.search_done).length,
      searchOrders: C.id && C.stage === "search" ? naval_search_orders(C) : [],
      engagement: C.engagement || null,
      strikeReport: C.strike_report || null,
      carrierSide: C.carrier_side,
      carrierAir: C.stage === "carrier_air" && !game.solo
        ? { [C.carrier_side]: C.carrier_air[C.carrier_side] } : C.carrier_air || null,
      carrierResults: C.carrier_results || [],
      carrierTargets: C.stage === "carrier_counterair" ? naval_carrier_targets(C, C.carrier_side) : [],
      AX: combat_units_of(C.sides.AX).map(u => ({ id: u.id, cf: u.cf })),
      AW: combat_units_of(C.sides.AW).map(u => ({ id: u.id, cf: u.cf })),
      groups: { AX: groupView("AX"), AW: groupView("AW") },
      search: C.search || null,
      results: C.results || { AX: {}, AW: {} },
      air: C.stage === "air" ? {
        side: C.air_side,
        available: {
          AX: naval_air_available(C, "AX"), AW: naval_air_available(C, "AW"),
        },
        /* 23.42：双方当前防空等级（港内攻击 +2）。 */
        defense: {
          AX: naval_air_defense_level(combat_units_of(C.sides.AX), inPort),
          AW: naval_air_defense_level(combat_units_of(C.sides.AW), inPort),
        },
        /* 23.415：双方可用的 CAP 中队（未受损航母的舰载机战力）。 */
        cap: {
          AX: naval_cap_count(C, "AX"),
          AW: naval_cap_count(C, "AW"),
        },
        /* 19.6：本局累计的空战损失（按侧汇总 game.air_losses）。 */
        losses: (() => {
          const out = { AX: 0, AW: 0 }
          for (const e of (game.air_losses || []))
            out[side_of_nation(e.nation)] = (out[side_of_nation(e.nation)] || 0) + (e.n || 0)
          return out
        })(),
        /* 23.61C/18.2：本格的陆基航空单位（反空袭目标枚举，只读）。 */
        landTargets: counterair_targets(C.hex),
        /* 23.415A：防守方保留的 CAP 参战上限（未设则 null = 全部参战）。 */
        capLimit: Number.isFinite(Number(C.cap_limit)) ? Number(C.cap_limit) : null,
        portSplit: C.port_split || null,
        portSplitN: Number(C.port_split_n) || 0,
        portAttack: C.port_attack || null,
        capEngage: C.cap_engage || null,
        capWithheld: (C.cap_withheld_ids || []).slice(),
        airCover: C.air_cover ? C.air_cover.n : 0,
        /* 23.415C：掩护编组里每一枚算子的中队数（逐枚）。 */
        airCoverUsed: (C.air_cover && C.air_cover.used) || null,
        searchAir: (C.search_air && C.search_air[acting_side()]) || 0,
        /* 22.4422B：舰载侧本回合派去搜索的具体 NAS 算子（逐枚）。 */
        searchCarrierIds: Object.keys(((C.search_carrier_used || {})[acting_side()]) || {}),
        searchCarrierUsed: ((C.search_carrier_used || {})[acting_side()]) || {},
        /* 23.154：双方舰载机的逐舰审计（哪艘航母掉了几个中队、账本是否对得上）。 */
        carrierAudit: {
          AX: naval_carrier_nas_audit(combat_units_of(C.sides.AX || [])),
          AW: naval_carrier_nas_audit(combat_units_of(C.sides.AW || [])),
        },
      } : null,
      air_audit: game.air_audit_last || null,
      land_port_attack: game.land_port_attack || null,
      land_port_last: game.land_port_last || null,
      air_reconcile: air_force_reconcile((game.air_force_history || []).length ?
        game.air_force_history[game.air_force_history.length - 1].label : "turn-end"),
      pairs: (C.pairs || []).slice(),
      last: (C.last || []).slice(),
    }
  },
  /* 22.45：双方各掷搜索骰，点数等于敌方战斗群编号即发现该群 */
  combat_search() {
    const C = game.naval_combat
    if (!C || C.stage !== "search") return
    if (C.id && !game.solo) {
      C.search_done[C.search_side] = true
      const other = C.search_side === "AX" ? "AW" : "AX"
      if (!C.search_done[other]) {
        C.search_side = other
        C.pendingNo++
        set_active_player(other)
        return
      }
    }
    push_undo()
    for (const side of ["AX", "AW"]) {
      const r = naval_combat_search_side(C, side)
      log("第 " + C.round + " 轮搜索（" + side + "）：" + r.dice + " 骰 → " + r.rolls.join("、") +
        (r.hits.length ? "，发现敌方群 " + r.hits.join("、") : "，未发现（22.452A）"))
    }
    if (C.search.AX.dice || C.search.AW.dice) clear_undo()
    if (C.id) {
      const total = side => Object.values(C.results[side]).reduce((sum, n) => sum + n, 0)
      C.air_side = total("AX") === total("AW") ? (C.interceptor || "AX") : total("AX") > total("AW") ? "AX" : "AW"
      set_active_player(C.air_side)
    }
    C.stage = "air"                 /* 22.41G：搜索之后先空袭，再舰队交战 */
  },
  naval_engage_set(arg) {
    const C = game.naval_combat
    const [i, n] = arg.split(":").slice(-2).map(Number)
    C.engagement.rows[i].n = n
    C.pendingNo++
  },
  naval_engage_first(arg) {
    const C = game.naval_combat
    const rows = C.engagement.rows
    rows.unshift(...rows.splice(Number(arg.split(":").pop()), 1))
    C.pendingNo++
  },
  naval_engage_cancel() {
    const C = game.naval_combat
    delete C.engagement
    C.pendingNo++
  },
  naval_engage_confirm() {
    sortie_confirm(game.naval_combat)
  },
  /* 23.44：一次空袭（arg = 目标群:目标类型:机数） */
  air_strike(arg) {
    const C = game.naval_combat
    if (!C || C.stage !== "air") return
    const [target, mode, nas, surprise] = String(arg || "").split("@")[0].split(":")
    if (naval_planned_strike(C)) {
      sortie_begin(C, Number(target), mode, surprise === "surprise")
      return
    }
    push_undo()
    const out = naval_air_strike(C.air_side || "AX", target, mode === "light" ? "light" : "named",
      nas, surprise === "surprise")
    if (out) naval_strike_handoff(C)
  },
  /* 放弃本方空袭 → 交给对方；两侧都放弃则进入舰队交战。 */
  /* 19.12B：防守方宣告港内反空袭只打 n 轮后脱离。 */
  port_counterair_limit(n) {
    const C = game.naval_combat
    const P = C && C.port_attack
    if (!P) { log("19.12B：先宣告港内攻击分配。"); return }
    const k = Math.max(1, Math.min(8, Math.floor(Number(n) || 0)))
    P.counterairLimit = k
    log("19.12B：防守方宣告港内反空袭打 " + k + " 轮后脱离。")
  },
  port_counterair() {
    const C = game.naval_combat
    if (!C || C.stage !== "air") { log("23.411：只有在海战空袭阶段才能结算港内反空袭部分。"); return }
    const P = C.port_attack
    if (!P) { log("23.411：先宣告港内攻击分配（port_split）再结算反空袭部分。"); return }
    if (P.counterairDone) { log("23.411：本次攻击的反空袭部分已结算，不能重复。"); return }
    const side = C.air_side || acting_side()
    const foe = side === "AX" ? "AW" : "AX"
    const pool = naval_land_nas(side, C.hex, { includeAAF: true })
      .slice().sort((a, b) => naval_air_drm(b.nation) - naval_air_drm(a.nation))
    const want = P.mode === "counterair" ? pool.length : Math.min(pool.length, Math.max(0, Number(P.n) || 0))
    const units = pool.slice(0, want)
    if (!units.length) { log("23.411：没有可用于反空袭部分的陆基航空单位。"); return }
    const def = (game.air || []).filter(a => !a.dead && a.hex === Number(C.hex) && side_of_nation(a.nation) === foe)
    if (!def.length) { log("23.61C：该格没有敌方航空单位。"); return }
    const att = units.reduce((n, a) => n + (a.cf || 0), 0)
    const defSq = def.reduce((n, a) => n + (a.cf || 0), 0)
    /* 23.412：港内反空袭按 19.12 的**多轮**空战结算（不是只掷一次）。
     * 19.12B：防守方可宣告「打 N 轮后脱离」，本轮数上限即其脱离点。 */
    const maxRounds = Math.max(1, Math.min(8, Number(P.counterairLimit) || 8))
    const rounds = naval_air_combat_resolve(att, [...new Set(units.map(a => a.nation))], defSq,
      [...new Set(def.map(a => a.nation))], maxRounds)
    if (P.counterairLimit && rounds.rounds.length >= maxRounds && rounds.attLeft > 0 && rounds.defLeft > 0) {
      log("19.12B：" + (foe === "AX" ? "轴心" : "盟军") + " 防守方在 " + maxRounds + " 轮后脱离，空战结束（双方仍有中队）。")
    }
    const r = {
      attackerLosses: { elim: rounds.total.attElim, abort: rounds.total.attAbort },
      defenderLosses: { elim: rounds.total.defElim, abort: rounds.total.defAbort },
    }
    const text = ["23.412 港内反空袭部分：" + units.map(a => a.id).join("/") + "（" + att + " 中队）对防守 " +
      defSq + " 中队，空战 " + rounds.rounds.length + " 轮 → 攻击方 击落 " + r.attackerLosses.elim +
      "/驱散 " + r.attackerLosses.abort + "；防守方 击落 " + r.defenderLosses.elim + "/驱散 " + r.defenderLosses.abort]
    let left = r.attackerLosses.elim
    for (const a of units) {
      if (left <= 0) break
      const take = Math.min(a.cf || 0, left)
      a.cf = (a.cf || 0) - take
      left -= take
      if (a.cf <= 0) { a.cf = 0; a.dead = true }
      air_loss_record(a, take, "port-counterair", Number(C.hex))
      text.push("23.412 反空袭损失：" + a.id + " −" + take + "（余 " + (a.cf || 0) + "）")
    }
    let leftAbort = r.attackerLosses.abort
    for (const a of units) {
      if (leftAbort <= 0) break
      if (a.dead || a.inverted) continue
      a.inverted = 1
      leftAbort--
    }
    let dLeft = r.defenderLosses.elim
    for (const d of counterair_defender_order(def)) {
      if (dLeft <= 0) break
      const take = Math.min(d.cf || 0, dLeft)
      d.cf = (d.cf || 0) - take
      dLeft -= take
      if (d.cf <= 0) { d.cf = 0; d.dead = true }
      air_loss_record(d, take, "port-counterair-def", Number(C.hex))
      text.push("23.412 防守方损失：" + d.id + " −" + take + "（余 " + (d.cf || 0) + "）")
    }
    let dAbort = r.defenderLosses.abort
    for (const d of def) {
      if (dAbort <= 0) break
      if (d.dead || d.inverted) continue
      d.inverted = 1
      dAbort--
    }
    P.counterairDone = true
    P.counterairUsed = units.map(a => a.id)
    if (P.mode === "counterair") {
      P.navalDone = true
      text.push("23.411A：本次攻击为全部反空袭，跳过防空（23.42）与对舰结算。")
    }
    for (const line of text) log(line)
  },
  /* 22.4422：分配 n 个搜索中队（搜索AAS / NAS），每中队 +1 搜索骰（最多 +3）。 */
  air_search(arg) {
    const C = game.naval_combat
    if (!C || C.stage !== "air") { log("22.4422：只能在空袭阶段分配搜索中队。"); return }
    const side = acting_side()
    const n = Math.max(0, Math.floor(Number(arg) || 0))
    const coverIds = new Set(((C.air_cover && C.air_cover.ids) || []).map(String))
    const pool = naval_land_nas(side, C.hex, { includeAAF: true })
      .filter(a => !a.inverted && air_role_allows("search", a.code))
      .filter(a => !coverIds.has(String(a.id)))          /* 22.4422A：已去掩护的不能再搜索 */
    /* 22.4422/23.11B：舰载 NAS 同样可以搜索，从航母侧扣减可用战力。 */
    const carrierFree = carrier_search_free_cf(side, C)
    const maxN = pool.length + carrierFree
    if (n > maxN) { log("22.4422：可分配的搜索中队只有 " + maxN + " 个（搜索AAS/NAS + 舰载 NAS）。"); return }
    C.search_air = C.search_air || {}
    C.search_air_ids = C.search_air_ids || {}
    C.search_carrier = C.search_carrier || {}
    C.search_carrier_used = C.search_carrier_used || {}
    if (n <= 0) {
      C.search_air[side] = 0; C.search_air_ids[side] = []; C.search_carrier[side] = 0
      C.search_carrier_used[side] = {}
      log("22.4422：取消空中搜索。")
      return
    }
    const pick = pool.slice(0, Math.min(n, pool.length))
    const carrierN = Math.max(0, n - pick.length)
    /* 22.4422B：舰载侧真正派哪几枚 NAS 去搜索（逐枚记录，供攻击池精确扣减）。 */
    const plan = carrier_search_plan(side, C, carrierN)
    C.search_air[side] = n
    C.search_air_ids[side] = pick.map(a => a.id)
    C.search_carrier[side] = carrierN
    C.search_carrier_used[side] = plan.used
    log("22.4422：" + side + " 分配 " + n + " 个搜索中队" +
      (pick.length ? "（陆基 " + pick.map(a => a.id).join("/") + "）" : "") +
      (carrierN ? "（舰载 " + carrierN + " 个" + (Object.keys(plan.used).length ? "：" + Object.keys(plan.used).join("/") : "") + "）" : "") +
      "，搜索骰 +" + Math.min(3, n) + "（最多 +3），这些单位本回合不再攻击。")
  },
  /* 23.415C（逐枚版）：一次指定一个掩护中队，可累加；air_cover_clear 清空并复原翻面。 */
  air_cover_unit(id) {
    const C = game.naval_combat
    if (!C || C.stage !== "air") { log("23.415C：只能在空袭阶段指定空中掩护。"); return }
    const foe = acting_side() === "AX" ? "AW" : "AX"
    const searched = new Set(((C.search_air_ids && C.search_air_ids[foe]) || []).map(String))
    const pool = naval_land_nas(foe, C.hex, { includeAAF: true })
      .filter(a => !a.inverted && air_role_allows("cover", a.code))
      .filter(a => !searched.has(String(a.id)))
    const a = pool.find(x => String(x.id) === String(id))
    if (!a) { log("23.415C：该单位不能做空中掩护（需射程内、未翻面、掩护AAS/NAS，且未去搜索）。"); return }
    const cur = C.air_cover || { n: 0, ids: [], nations: [], inverted: [] }
    if (cur.ids.map(String).includes(String(a.id))) { log("23.415C：" + a.id + " 已在掩护编组里。"); return }
    if (cur.n >= 8) { log("23.415C：一次空袭最多 8 个掩护中队。"); return }
    cur.ids.push(a.id)
    cur.inverted = (cur.inverted || []).concat(a.id)
    /* 23.415C：逐枚记录每枚掩护算子的中队数（cf），并据此求掩护中队总数（最多 8）。 */
    cur.used = cur.used || {}
    cur.used[a.id] = Math.max(0, a.cf || 1)
    cur.n = Math.min(8, Object.values(cur.used).reduce((k, v) => k + v, 0))
    cur.nations = [...new Set(cur.ids.map(x => ((game.air || []).find(y => String(y.id) === String(x)) || {}).nation).filter(Boolean))]
    C.air_cover = cur
    a.inverted = 1        /* 18.42：出动即翻面 */
    log("23.415C：" + a.id + " 加入空中掩护（共 " + cur.n + " 个中队）。")
  },
  /* 23.415C：从掩护编组里移除一枚（并复原它的翻面）。 */
  air_cover_remove(id) {
    const C = game.naval_combat
    if (!C || !C.air_cover) return
    const cur = C.air_cover
    if (!(cur.ids || []).map(String).includes(String(id))) { log("23.415C：该单位不在掩护编组里。"); return }
    cur.ids = cur.ids.filter(x => String(x) !== String(id))
    if ((cur.inverted || []).map(String).includes(String(id))) {
      const a = (game.air || []).find(x => String(x.id) === String(id))
      if (a) a.inverted = 0
      cur.inverted = cur.inverted.filter(x => String(x) !== String(id))
    }
    if (cur.used) delete cur.used[id]
    cur.n = cur.used
      ? Math.min(8, Object.values(cur.used).reduce((k, v) => k + v, 0))
      : cur.ids.length
    cur.nations = [...new Set(cur.ids.map(x => ((game.air || []).find(y => String(y.id) === String(x)) || {}).nation).filter(Boolean))]
    if (!cur.n) C.air_cover = null
    log("23.415C：" + id + " 退出空中掩护（余 " + cur.n + " 个中队）。")
  },
  air_cover_clear() {
    const C = game.naval_combat
    if (!C || !C.air_cover) return
    for (const id of (C.air_cover.inverted || [])) {
      const a = (game.air || []).find(x => String(x.id) === String(id))
      if (a) a.inverted = 0
    }
    log("23.415C：取消空中掩护，" + (C.air_cover.ids || []).join("/") + " 复原为未翻面。")
    C.air_cover = null
  },
  /* 23.415C：防守方用射程内未翻面的陆基航空为港外舰队提供空中掩护（n 个中队）。 */
  air_cover(arg) {
    const C = game.naval_combat
    if (!C || C.stage !== "air") { log("23.415C：只能在空袭阶段宣告空中掩护。"); return }
    const n = Math.max(0, Math.floor(Number(arg) || 0))
    const foe = acting_side() === "AX" ? "AW" : "AX"
    const coverSearch = new Set(((C.search_air_ids && C.search_air_ids[foe]) || []).map(String))
    const pool = naval_land_nas(foe, C.hex, { includeAAF: true })
      .filter(a => !a.inverted && air_role_allows("cover", a.code))
      .filter(a => !coverSearch.has(String(a.id)))       /* 22.4422A：已去搜索的不能再掩护 */
    if (n > pool.length) { log("23.415C：可用的空中掩护只有 " + pool.length + " 个中队（23.11D：掩护AAS/NAS；22.4422A：已搜索的不能掩护）。"); return }
    if (n <= 0) { C.air_cover = null; log("23.415C：取消空中掩护。"); return }
    const pick = pool.slice(0, n)
    /* 23.415C：掩护里每一枚算子贡献的中队数按它的 cf 记（AAS/NAS 的 cf 即中队数）。 */
    const used = {}
    for (const a of pick) used[a.id] = Math.max(0, a.cf || 1)
    const sq = Math.min(8, Object.values(used).reduce((k, v) => k + v, 0))
    C.air_cover = { n: sq, ids: pick.map(a => a.id), nations: [...new Set(pick.map(a => a.nation))], used }
    for (const a of pick) a.inverted = 1     /* 18.42：出动即翻面 */
    log("23.415C：" + (foe === "AX" ? "轴心" : "盟军") + " 派 " + pick.length + " 枚空中掩护算子（共 " + sq +
      " 个中队：" + pick.map(a => a.id).join("/") + "）保护港外舰队。")
  },
  /* 23.131A：在空袭阶段把一枚陆基 AAF 拆成 3 枚 AAS（搜索/掩护/攻击各一）。 */
  air_split_aaf(id) {
    const C = game.naval_combat
    if (!C || C.stage !== "air") { log("23.131A：只有在空袭阶段才能拆分 AAF。"); return }
    const side = acting_side()
    const a = aaf_splittable(side, C.hex).find(x => String(x.id) === String(id))
    if (!a) { log("23.131A：该 AAF 不在这里，或不在射程内。"); return }
    /* 23.131A：拆分必须在该方出击之前完成（已经派飞机出去就不能再重组编成）。 */
    if (((C.air_used && C.air_used[side]) || 0) > 0 || Object.keys(C.air_strikes?.[side] || {}).length) {
      log("23.131A：本方已经出击，不能再拆新的 AAF。"); return
    }
    const made = aaf_to_aas(a) || []
    if (!made.length) { log("23.131A：拆分失败（需要整整 3 点战力）。"); return }
    log("23.131A：" + a.id + " 拆为 " + made.map(x => x.id + "(" + x.code + ")").join("/") +
      "；23.11E：海上对舰只能用攻击 AAS/NAS。")
  },
  /* 23.152D：把已拆开的一组 AAS 合并回 AAF 并翻面。 */
  air_merge_aas(key) {
    const C = game.naval_combat
    if (!C || C.stage !== "air") { log("23.152D：只有在空袭阶段才能合并 AAS。"); return }
    const grp = aas_merge_groups(acting_side(), C.hex).find(x => String(x.key) === String(key))
    if (!grp) { log("23.152D：没有可合并的 AAS 组。"); return }
    /* 23.131B：本轮已派去搜索或已被指派掩护的 AAS 不能合并回去。 */
    const busy = naval_air_busy(C, acting_side())
    const free = grp.ids.filter(id => !busy.has(String(id)))
    if (!free.length) { log("23.152D：该组 AAS 都已被派去搜索/掩护，本轮不能合并。"); return }
    if (free.length < grp.ids.length)
      log("23.131B：" + grp.ids.filter(id => busy.has(String(id))).join("/") + " 已执行任务，本次只合并空闲的。")
    aas_recombine(free)
  },
  /* 23.415B：攻击方决定以哪类航空参战——carrier（舰载）、land（陆基，含 AAF）、mixed。 */
  cap_engage(arg) {
    const C = game.naval_combat
    if (!C || C.stage !== "air") { log("23.415B：只有在海战空袭阶段才能选择参战机种。"); return }
    const mode = String(arg || "")
    if (!["carrier", "land", "mixed"].includes(mode)) { log("23.415B：参战机种只能是 carrier / land / mixed。"); return }
    C.cap_engage = mode
    log("23.415B：攻击方选择以 " + ({ carrier: "舰载机", land: "陆基航空", mixed: "混编" })[mode] + " 参与 CAP 空战。")
  },
  /* 23.411：港内联合空袭分配——counterair / mixed / naval。 */
  port_split(arg) {
    const C = game.naval_combat
    if (!C || C.stage !== "air") { log("23.411：只有在海战空袭阶段才能宣告港内攻击分配。"); return }
    const raw = String(arg || "")
    const [mode, nRaw] = raw.split(":")
    if (!["counterair", "mixed", "naval"].includes(mode)) { log("23.411：分配只能是 counterair / mixed / naval。"); return }
    C.port_split = mode
    C.port_split_n = mode === "mixed" ? Math.max(1, Math.floor(Number(nRaw) || 1)) : 0
    C.port_attack = { hex: C.hex, mode, n: C.port_split_n, counterairDone: false, navalDone: false }
    log("23.411 港内空袭分配：" + ({ counterair: "全部反空袭（不打港内舰队）", mixed: "部分反空袭、部分对舰", naval: "全部对舰" })[mode] + "。")
  },
  /* 22.4422B：逐枚指定某一枚 NAS 去搜索。 */
  air_search_unit(arg) {
    air_search_unit(String(arg || ""))
  },
  /* 22.4422B：把拆出的 NAS 中队合回原算子。 */
  air_merge_nas(arg) {
    air_merge_nas(String(arg || ""))
  },
  /* 22.4422B：拆出 NAS 中队，用于只派部分中队搜索/掩护/攻击。 */
  air_split_nas(arg) {
    const [id, nRaw] = String(arg || "").split(":")
    air_split_nas(id, Number(nRaw) || 0)
  },
  /* 23.462B：最初攻击其基地的陆基航空可继续追击撤离的舰队。 */
  chase_naval(arg) {
    const C = game.naval_combat
    if (!C || C.stage !== "air") { log("23.462B：只有在海战空袭阶段才能追击。"); return }
    const [id, nRaw] = String(arg || "").split(":")
    naval_chase(acting_side(), id, Number(nRaw) || 0)
  },
  /* 23.462：被空袭的防守舰队撤到射程外的友方港。 */
  escape_naval(arg) {
    const C = game.naval_combat
    if (!C || C.stage !== "air") { log("23.462：只有在海战空袭阶段才能撤离舰队。"); return }
    if (!C.air_round_done) { log("23.46：至少要结算一轮空中攻击后才能撤离。"); return }
    const [id, hexRaw] = String(arg || "").split(":")
    const tf = (game.naval || []).find(n => String(n.id) === String(id))
    if (!tf) { log("23.462：没有这个舰队。"); return }
    if (tf.escaped) { log("23.462：" + tf.id + " 本阶段已经撤离过。"); return }
    if (!naval_escape_apply(tf, Number(hexRaw)))
      log("23.462：目标必须是航程内、在敌方航空与巡逻舰艇射程外的友方港。")
  },
  /* 23.461：被攻击的防守航空撤离到射程内有容量的友方基地。 */
  escape_air(arg) {
    const C = game.naval_combat
    if (!C || C.stage !== "air") { log("23.461：只有在海战空袭阶段才能撤离航空。"); return }
    if (!C.air_round_done) { log("23.46：至少要结算一轮空中攻击后才能撤离。"); return }
    const raw = String(arg || "")
    const [id, hexRaw] = raw.split(":")
    const a = (game.air || []).find(x => String(x.id) === String(id))
    if (!a || a.dead) { log("23.461：没有这枚航空单位可撤离。"); return }
    if (a.escaped) { log("23.461：" + a.id + " 本阶段已经撤离过。"); return }
    const done = air_escape_apply(a, Number(hexRaw))
    if (!done) { log("23.461：目标格必须是射程内、有容量、未被攻击的友方基地。"); return }
    C.air_round_done = true
  },
  /* 23.415A：防守方保留 n 个 CAP 中队不参战。 */
  cap_withhold(arg) {
    const C = game.naval_combat
    if (!C || C.stage !== "air") { log("23.415A：只有海战空袭阶段才能调整 CAP 参战数。"); return }
    const defUnits = combat_units_of(C.sides[C.air_side === "AX" ? "AW" : "AX"] || [])
    const capCap = Math.min(8, naval_carrier_nas(defUnits))
    const n = Math.max(0, Math.min(capCap, Math.floor(Number(arg) || 0)))
    C.cap_limit = n
    if (C.carrier_air) return
    /* 23.415A：把「保留不参战」落到具体 NAS 算子上（优先保留战力低的那几枚）。 */
    carrier_nas_materialize(defUnits)
    const all = carrier_nas_units_of(defUnits).sort((a, b) => (a.cf - b.cf) || String(a.id).localeCompare(String(b.id)))
    C.cap_withheld_ids = n ? all.slice(0, n).map(x => x.id) : []
    log("23.415A：防守方保留 CAP，参战上限设为 " + n + " 中队" +
      (C.cap_withheld_ids.length ? "（保留 " + C.cap_withheld_ids.join("/") + " 不参战）" : "") + "。")
  },
  air_pass() {
    const C = game.naval_combat
    if (!C || C.stage !== "air") return
    if (C.id) C.pendingNo++
    C.air_passed = C.air_passed || []
    if (!C.air_passed.includes(C.air_side)) C.air_passed.push(C.air_side)
    if (C.air_passed.length >= 2) { C.stage = "fleet"; log("23.44：双方都不再空袭，进入舰队交战。"); return }
    C.air_side = C.air_side === "AX" ? "AW" : "AX"
    delete C.cap_limit
    if (C.id) set_active_player(C.air_side)
  },
  combat_round() {
    const C = game.naval_combat
    if (!C || (C.stage !== "fleet" && C.stage !== "air")) return
    if (C.stage === "air" &&
        (naval_air_has_options(C, "AX") || naval_air_has_options(C, "AW"))) {
      log("23.44：仍有合法空袭，先用「空袭」出击或「放弃空袭」，再进舰队交战。")
      return
    }
    push_undo()
    const out = naval_combat_round()
    if (out && out.length) clear_undo()
    if (!combat_units_of(C.sides.AX).length || !combat_units_of(C.sides.AW).length) {
      naval_combat_finish("22.7 一方全灭")
    }
  },
  /* 22.411B：再开一轮 → 轮次 +1，重新搜索（搜索骰按 22.451C 增加） */
  combat_continue() {
    const C = game.naval_combat
    if (!C) return
    C.round += 1
    for (const key of ["search_air", "search_air_ids", "search_carrier", "search_carrier_used",
      "cap_limit", "cap_withheld_ids", "cap_engage", "air_side", "air_round_done", "port_attack",
      "port_split_n", "port_split", "air_cover", "air_passed", "prior_strikes"]) delete C[key]
    C.found = { AX: [], AW: [] }
    C.search = null
    C.results = { AX: {}, AW: {} }
    C.air_used = { AX: 0, AW: 0 }
    C.air_strikes = { AX: {}, AW: {} }
    C.surprise_done = false
    C.surprise_level = 0
    C.pairs = []
    C.groups = { AX: naval_combat_groups(combat_units_of(C.sides.AX)),
      AW: naval_combat_groups(combat_units_of(C.sides.AW)) }
    naval_carrier_air_init(C)
    log("22.411B：第 " + C.round + " 轮开始，双方重新搜索。")
  },
  withdraw_ax() { naval_combat_withdraw("AX") },
  withdraw_aw() { naval_combat_withdraw("AW") },
  /* 「结束海战」= 两侧同时选择撤出（22.61）；单方撤出走 withdraw_ax/withdraw_aw。 */
  combat_finish() { naval_combat_finish("22.61 双方脱离") },
}
/* 22.431：分配舰载航空（CAP / 反空袭），双方各自确认。 */
states.naval_combat.naval_carrier_order = function (arg) {
  const C = game.naval_combat
  const [, , , , i, kind, count] = arg.split(":")
  const o = naval_search_orders(C)[i]
  const side = o.side
  const n = kind === "search" ? Number(count) : 0
  C.search_air = C.search_air || {}
  C.search_air[side] = (C.search_air[side] || 0) - o.current + n
  if (o.ship) {
    C.search_carrier_used = C.search_carrier_used || {}
    const used = C.search_carrier_used[side] || {}
    if (n) used[o.id] = n
    else delete used[o.id]
    C.search_carrier_used[side] = used
    C.search_carrier = C.search_carrier || {}
    C.search_carrier[side] = Object.values(used).reduce((sum, amount) => sum + amount, 0)
  } else {
    C.search_air_ids = C.search_air_ids || {}
    const ids = new Set(C.search_air_ids[side])
    if (n) ids.add(o.id)
    else ids.delete(o.id)
    C.search_air_ids[side] = [...ids]
    if (kind === "cover") C.cover_orders[o.id] = Number(count)
    else delete C.cover_orders[o.id]
  }
  C.pendingNo++
}
states.naval_combat.naval_carrier_assign = function (arg) {
  const C = game.naval_combat
  const [, , , , index, kind, value] = arg.split(":")
  const A = C.carrier_air[C.carrier_side]
  const row = A.rows[index]
  A[kind] += Number(value) - row[kind]
  row[kind] = Number(value)
  C.pendingNo++
}
states.naval_combat.naval_carrier_confirm = function () {
  const C = game.naval_combat
  C.carrier_air[C.carrier_side].confirmed = true
  carrier_advance(C)
}

states.naval_combat.naval_carrier_counterair_target = function (arg) {
  const C = game.naval_combat
  const side = C.carrier_side
  const A = C.carrier_air[side]
  const [, , , , hex, count] = arg.split(":")
  const x = Number(hex)
  const want = Number(count)
  const fly = air_commit(A.rows, want, r => r.counterair)
  const defenders = counterair_defender_order(counterair_defenders(x, side).filter(a => air_ready_cf(a)))
  const defense = air_commit(defenders, Infinity)
  const defSq = defense.reduce((sum, d) => sum + d.committed, 0)
  if (!defSq || !fly.length) return
  const r = naval_air_combat_round(want, fly.map(f => f.a.nation), defSq, defenders.map(a => a.nation))
  const att = air_apply_result(fly, r.attackerLosses.elim, r.attackerLosses.abort,
    (row, lost) => carrier_kill(row, lost, "carrier-counterair-att", x))
  const def = air_apply_result(defense, r.defenderLosses.elim, r.defenderLosses.abort,
    (a, lost) => land_air_kill(a, lost, "carrier-counterair-def", x))
  for (const f of fly) {
    f.a.counterair -= f.committed
    f.a.used += f.committed
    f.a.aborted += f.abort
  }
  C.final_aborts = C.final_aborts || {}
  for (const d of defense) {
    C.land_aborts[d.a.id] = d.abort
    C.final_aborts[d.a.id] = d.abort
  }
  A.used += want
  A.aborted += att.abort
  A.counterair -= want
  A.targets.push(x)
  const details = rows => rows.map(({ a, committed, elim, abort, left }) => ({
    id: a.id, nation: a.nation, tf: a.tf, ship: a.ship, group: a.group, committed, elim, abort, left
  }))
  C.carrier_counterair_last = { side, hex: x, want, defSq, round: C.round,
    aDice: r.aDice, dDice: r.dDice, raw: { att: r.attackerLosses, def: r.defenderLosses },
    res: { attElim: att.elim, attAbort: att.abort, defElim: def.elim, defAbort: def.abort },
    attackers: details(fly), defenders: details(defense) }
  C.carrier_results.push(C.carrier_counterair_last)
  log("22.432：舰载反空袭 " + side + " → " + (hex_name[x] || x) + "，攻 " + want + " 掷 " + r.aDice +
    "，守 " + defSq + " 掷 " + r.dDice + "，实际击落/驱散 攻 " + att.elim + "/" + att.abort +
    "，守 " + def.elim + "/" + def.abort + "。")
  clear_undo()
  carrier_advance(C)
}
states.naval_combat.naval_carrier_skip = function () {
  const C = game.naval_combat
  const A = C.carrier_air[C.carrier_side]
  log("22.432：" + C.carrier_side + " 放弃剩余 " + A.counterair + " 个反空袭中队。")
  A.counterair = 0
  for (const row of A.rows) row.counterair = 0
  carrier_advance(C)
}
function naval_combat_withdraw(side) {
  const C = game.naval_combat
  if (!C) return
  const ids = C.sides[side] || []
  log("22.6：" + side + " 撤出 " + ids.join("、"))
  for (const n of combat_units_of(ids)) {
    n.inverted = n.inverted || 1
    n.moved = 1
    if (!n.inverted_reason) naval_invert(n, "activity")
    n.patrol_hex = undefined
    if (n.ship_base != null) n.hex = n.ship_base
  }
  C.sides[side] = []
  if (!combat_units_of(C.sides.AX).length || !combat_units_of(C.sides.AW).length) {
    naval_combat_finish("22.71 一方撤出")
    return
  }
  C.groups = { AX: naval_combat_groups(combat_units_of(C.sides.AX)),
    AW: naval_combat_groups(combat_units_of(C.sides.AW)) }
  C.stage = "search"
  C.found = { AX: [], AW: [] }
  C.search = null
}

/* 船厂表下水（旧路径）与 27.71x/27.9 的建造落位都走这里，统一打翻面标记。 */

states.naval_destination = {
  inactive: "movement",
  prompt() {
    const n = game.naval.find(n => n.id === game.naval_sel)
    view.sel = n.id
    if (game.strategic && patrol_cost(n) !== null && brp_balance(n.nation) >= patrol_cost(n))
      gen_action("plan_patrol")
    view.prompt = n.id + " 换港 · 选择海路 40 格内可容纳本舰的友方港口"
    for (const target of base_change_targets(n, true)) gen_action('naval_move', target)
    gen_action('stop_naval')
    if (game.undo.length) gen_action('undo')
  },
  naval_move(target) {
    const n = game.naval.find(n => n.id === game.naval_sel)
    if (!n || !can_select_ship(n) || !base_change_targets(n, true).includes(String(target))) return
    push_undo()
    const mission = naval_mission_new("base_change", n, Number(target))
    game.naval_sel = null
    if (open_interception(mission)) return          /* 22.12/22.131：先处理拦截，完成后才落港 */
    n.hex = Number(target)
    n.moved = 1
    n.activity_turn = undefined
    game.naval_mission = undefined
    this.stop_naval()
  },
  plan_patrol() {
    const n = game.naval.find(ship => ship.id === game.naval_sel)
    if (game.strategic && n && can_select_ship(n) && patrol_cost(n) !== null &&
        brp_balance(n.nation) >= patrol_cost(n)) game.state = "patrol_destination"
  },
  stop_naval() {
    game.naval_sel = null
    game.state = 'move'
  },
}

function patrol_cost(n) {
  if (n.code === "sub" || n.code === "asub") return 0
  if (n.code === "dd") return n.cf
  if (n.code === "ca") return Math.ceil(n.cf / 2)
  return null
}

function patrol_targets(ship) {
  if (!can_select_ship(ship) || !hex_port[ship.hex]) return []
  const supply = trace_land_supply(acting_side())
  if (supply[ship.hex] !== 2) return []
  const sea = new Set()
  function leg(starts) {
    const seen = new Set(starts)
    const queue = starts.map(x => [x, 0])
    for (let i = 0; i < queue.length; i++) {
      const [from, distance] = queue[i]
      if (distance === 20) continue
      for (let d = 0; d < 6; d++) {
        const x = getNeighbor(from, d)
        if (x <= 0 || !is_map_hex(x) || seen.has(x) || !sea_step(from, x)) continue
        seen.add(x)
        sea.add(x)
        queue.push([x, distance + 1])
      }
    }
  }
  leg([ship.hex])
  leg([...sea].filter(x => hex_port[x] && supply[x] === 2 && side_of_nation(controller_of(x)) === acting_side()))
  sea.delete(ship.hex)
  return [...sea].filter(x => hex_terrain[x] === 1).map(hex_to_id)
}
states.patrol_destination = {
  inactive: "naval patrol",
  prompt() {
    const n = game.naval.find(ship => ship.id === game.naval_sel)
    view.sel = n.id
    view.prompt = n.id + " 巡逻：选择海格，费用 " + patrol_cost(n) + " BRP；战斗阶段结束后返港"
    for (const x of patrol_targets(n)) gen_action("patrol", x)
    gen_action("stop_naval")
  },
  stop_naval: states.naval_destination.stop_naval,
  patrol(id) {
    const n = game.naval.find(ship => ship.id === game.naval_sel)
    if (!n || patrol_cost(n) === null || brp_balance(n.nation) < patrol_cost(n) ||
        !patrol_targets(n).includes(String(id))) return
    push_undo()
    change_brp(n.nation, -patrol_cost(n), "patrol")
    const mission = naval_mission_new("patrol", n, Number(id))
    game.naval_sel = null
    log(n.id + " 自 " + hex_name[n.hex] + " 出港巡逻至 " + hex_name[Number(id)] + "（" + patrol_cost(n) + " BRP）")
    if (open_interception(mission)) return          /* 21.416：巡逻途中可被拦截 */
    n.patrol_hex = Number(id)
    n.moved = 1
    n.activity_turn = undefined
    game.naval_mission = undefined
    this.stop_naval()
  },
}

states.air_destination = {
  inactive: "movement",
  prompt() {
    const a = game.air[game.air_sel]
    if (!a) { game.state = 'move'; return }
    const def = air_def(a.code, a.nation)
    view.prompt = `${def ? def.cn : a.code} ${a.id}（${a.cf} 战力）— 转场上限 ${2 * (def?.speed || 0)} 格 / 合并 / 拆分`
    view.sel = a.id

    for (const target of base_change_targets(a, false)) gen_action('air_move', target)
    /* 合并：同格、同人型、同国籍的另一枚（战力合计，默认并到上限，
      * 多余战力保留为同格另一枚算子）。任一已满的配对合并不改变算子集合，
      * 不列出（选中枚已满或候选枚已满都跳过）。上限按人型（运输机=1 永不可并）。 */
    const cap = air_cf_cap(a.code, a.nation)
    if (a.cf < cap) {
      for (const b of game.air) {
        if (b === a || b.dead || b.moved || b.hex !== a.hex) continue
        if (b.cf >= air_cf_cap(b.code, b.nation)) continue
        if (b.nation === a.nation && b.code === a.code)
          gen_action('merge_air', b.id)
      }
    }
    /* 拆分：拆出 1 .. cf-1 战力，合计不变 */
    for (let k = 1; k < a.cf; k++)
      gen_action('split_air', String(k))

    gen_action('stop_air')
    if (game.undo && game.undo.length > 0)
      gen_action('undo')
  },
  air_move(to_id) {
    const a = game.air[game.air_sel]
    if (!a) return
    if (!base_change_targets(a, false).includes(String(to_id))) return
    const to = Number(to_id)
    push_undo()
    a.hex = to
    a.moved = 1
    air_note_redeploy(a)          /* 18.72D：翻面调动不提前解翻面 */
    game.air_sel = -1
    game.state = 'move'
  },
  merge_air(id2) {
    const i = game.air_sel
    const j = find_air(id2)
    if (i < 0 || j < 0 || i === j) return
    const a = game.air[i]
    const b = game.air[j]
    if (b.dead || a.dead || b.moved) return
    if (b.hex !== a.hex || b.nation !== a.nation || b.code !== a.code) return
    /* 上限按人型：运输机（1 战力/枚）不可合并 */
    const cap = air_cf_cap(a.code, a.nation)
    if (a.cf >= cap || b.cf >= cap) return
    push_undo()
    const sum = a.cf + b.cf
    a.cf = Math.min(cap, sum)
    b.cf = sum - a.cf
    const def = air_def(a.code, a.nation)
    if (b.cf <= 0) {
      game.air.splice(j, 1)
      if (j < i) game.air_sel = i - 1
      log(`${def ? def.cn : a.code} 合并：${a.id} 吸收 ${b.id} → ${a.cf} 战力。`)
    } else {
      log(`${def ? def.cn : a.code} 合并：${a.id} ${a.cf} + ${b.id} ${b.cf}（合计 ${sum} 战力，同格）。`)
    }
    /* 保持选中，便于连续合并 */
    game.state = 'air_destination'
  },
  split_air(k_str) {
    const a = game.air[game.air_sel]
    if (!a) return
    const k = parseInt(k_str, 10)
    if (!(k >= 1 && k < a.cf)) return
    push_undo()
    a.cf -= k
    const piece = make_air_counters(a.code, a.nation, k, a.hex)[0]
    piece.moved = a.moved
    game.air.push(piece)
    const def = air_def(a.code, a.nation)
    log(`${def ? def.cn : a.code} 拆分：${a.id} ${a.cf} + ${piece.id} ${piece.cf}（合计不变）。`)
    /* 保持选中 */
    game.state = 'air_destination'
  },
  stop_air() {
    game.air_sel = -1
    game.state = 'move'
  },
  /* 双击/连点容错：客户端应改发 stop_air；服务端兜底吞掉 */
  select_air(id) {
    if (find_air(id) === game.air_sel) return
  },
  select_unit() {},
  select_pool_unit() {},
  select_air_pool() {},
}

// ============================================================
// 战斗阶段
// ============================================================

/* 官方 15：进攻战斗 = 相邻格单位攻击敌军所在格。
 * 可攻击格 = 有敌军阵营单位 + 至少一格相邻格有我阵营单位 + 本战斗阶段未攻击过 */
function adjacent_friendly_hexes(x, faction) {
  const out = []
  for (let d = 0; d < 6; d++) {
    const n = getNeighbor(x, d)
    if (n >= 0 && is_map_hex(n) && has_friendly_unit(n, faction))
      out.push(n)
  }
  return out
}

function list_combat_hexes(faction) {
  let result = []
  for (let x of all_hexes) {
    if (!is_map_hex(x)) continue
    if (!has_enemy_unit(x, faction)) continue
    if (game.attacked.includes(x)) continue
    if (adjacent_friendly_hexes(x, faction).length === 0) continue
    result.push(x)
  }
  return result
}

/* 攻方强度：相邻我阵营单位之和（M0 简化：全部相邻单位参战；
 * 官方允许指定参战单位，M1 细化） */
function attacker_strength(x, faction) {
  let n = 0
  for (const h of adjacent_friendly_hexes(x, faction))
    for_each_friendly_unit_in_hex(h, faction, u => { n += unit_combat_strength(u) })
  return n
}

states.combat = {
  inactive: "combat",
  /* 同格编成调整随时可做（不消耗活动权），战斗阶段也保留入口。 */
  split_ship(arg) { tf_split_ship(arg) },
  transfer_ship(arg) { tf_transfer_ship(arg) },
  split_factor(arg) { tf_split_factor(arg) },
  transfer_factor(arg) { tf_transfer_factor(arg) },
  prompt() {
    const side = acting_side()
    tf_reorg_actions()
    const hexes = list_combat_hexes(active_faction())

    /* 23.51–23.52：战斗阶段的陆基港内攻击入口（与空军段共用同一套动作）。 */
    land_port_actions(side)
    if (game.land_port_attack) {
      const A = game.land_port_attack
      view.prompt = `${turnName(game.turn)} — ${side} Combat：港内攻击 ${A.id || ""} ` +
        ({ counterair: "全反空袭", naval: "全对舰", mixed: "部分反空袭（保留 " + A.n + "）" })[A.mode] +
        (A.counterairDone ? "；反空袭已完成" : "") + (A.navalDone ? "；对舰已完成" : "") +
        (A.closed ? "；本波已收尾" : "") + "。选择战斗格或结束战斗。"
    } else if (hexes.length === 0) {
      view.prompt = `${turnName(game.turn)} — ${side} Combat: No battles.`
    } else {
      view.prompt = `${turnName(game.turn)} — ${side} Combat: Select battle hex.`
    }
    for (let x of hexes)
      gen_action('declare_battle', hex_to_id(x))

    gen_action('end_combat')
    if (game.undo && game.undo.length > 0)
      gen_action('undo')
  },
  /* 23.52/23.51：战斗阶段的港内攻击动作（复用 move 段的包装器）。 */
  land_port_split(arg) { states.move.land_port_split(arg) },
  land_port_counterair(arg) { states.move.land_port_counterair(arg) },
  land_port_strike(arg) { states.move.land_port_strike(arg) },
  land_port_next_wave(arg) { states.move.land_port_next_wave(arg) },
  declare_battle(id) {
    const x = parse_hex_id(id)
    if (x < 0) return
    if (!list_combat_hexes(active_faction()).includes(x)) return
    game.battle = x
    game.state = 'battle'
  },
  end_combat() {
    for (const n of game.naval || []) {
      if (n.patrol_hex != null && side_of_nation(n.nation) === acting_side()) {
        log(n.id + " 结束巡逻，返回 " + hex_name[n.hex])
        delete n.patrol_hex
        /* 21.32/21.311：巡逻结束返港的舰艇立刻翻面，要等重部署之后才可能解（21.72B）。 */
        naval_invert(n, "patrol")
      }
    }
    log_land_supply("战斗结束时")
    game.battle = -1
    if (game.allied_phases && [AW, AS].includes(game.phasing)) {
      game.post_combat_supply = Array.from(trace_land_supply(acting_side()))
      if (allied_stage_handoff()) return
    }
    declarations.combat(game,war_io)
    settle_regions("combat")
    if (game.sequence) {
      game.segment = "construction"
      naval_repairs_sweep()                  /* 27.721：进入建造阶段时结算到期修理 */
      game.post_combat_supply = Array.from(trace_land_supply(acting_side()))
      game.state = "move"
      clear_undo()
      log_h3("进入单位建造阶段")
      return
    }
    end_player_turn()
  },
}

// ============================================================
// 战斗结算（官方 15.3–15.9）
// ============================================================
/* 逐单位净 DM（15.31/15.32/15.33/15.35）。
 *
 * 15.35 明确「同格不同单位可有不同 DM」，故 DM 必须按单位算，不能按格算。
 * 正负 DM 累加后不得低于 1（15.35）——即守方永不低于印刷战力（15.31）。
 *
 * ctx（本次攻击的上下文）字段：
 *   from_invasion  15.32B 攻方含登陆部队
 *   marine_half    15.32B 例外：登陆地面战力至少一半为陆战队 → 取消 +1
 *   from_river     15.32C 全部攻方均隔河/跨越箭头攻击
 *   has_airdrop    15.32C 空降该格 → 取消河流优势
 *   across_unfortified 15.32E/F 存在跨未筑垒格边的攻方 → 取消防要塞/筑垒优势
 *   beach_defense  15.32G 该格有滩头防御算子
 *   attacked_by_land 15.32G 同时被邻格地面部队攻击 → 取消滩头 +1
 *   airdrop_only   15.32H 仅遭空降攻击（无其他地面进攻）
 *   exploiting_armor 15.33A 至少一枚 CTL>=2 的 exploiting armor 参战
 *   med_overrun    15.33G 地中海区被装甲 overrun / 被 CTL>=2 装甲攻击
 *   isolated_turns 15.33D 该格孤立回合数
 *   winter_dm      34.41 冬季表带来的负向 DM（M2b 接入）
 *   oil_dm         33.61C 石油效果负向 DM（M2b 接入）
 *
 * `exempt`（15.33A/C 豁免：首都/目标格/IC/桥头堡/铁轨头）由 hex 判定。 */
function hex_dm_exempt(hex) {
  if (hex_capital[hex])
    return true
  if (hex_factory[hex])
    return true            /* IC / 工厂格 */
  if (hex_brp[hex])
    return true            /* 目标格（含 BRP 值的目标格）*/
  return false
}

function net_dm(u, hex, ctx) {
  ctx = ctx || {}
  let dm = T.DM_BASIC                      /* 15.32A 基础 +2（无条件） */

  /* 15.32D 地形 */
  const lf = hex_landform[hex]
  dm += T.DM_LANDFORM[lf] || 0
  if (lf === 5)                            /* 丛林/山地（数据待补） */
    dm += T.DM_JUNGLE_MOUNTAIN

  /* 15.32B 抗登陆（陆战队占一半以上则取消） */
  if (ctx.from_invasion && !ctx.marine_half)
    dm += T.DM_INVASION

  /* 15.32C 隔河/跨越箭头；空降或存在非隔河攻方则取消 */
  if (ctx.from_river && !ctx.airdrop_negates_river && !ctx.has_non_river_attacker)
    dm += T.DM_RIVER

  /* 15.32E/F 要塞 +2 / 筑垒 +1（跨未筑垒格边则取消；空降不取消） */
  if (!ctx.across_unfortified) {
    if (hex_fort[hex])
      dm += T.DM_FORTRESS
  }

  /* 15.32G 滩头防御：抗登陆 +1；若同时被邻格地面攻击则取消（仅空降不取消） */
  if (ctx.beach_defense && ctx.from_invasion && !ctx.attacked_by_land)
    dm += T.DM_BEACH_DEFENSE

  /* 15.32H 仅遭空降：步兵/补充兵/游击队 +1，装甲/特化 +2 */
  if (ctx.airdrop_only) {
    if (is_specialized(u) || is_armor(u))
      dm += T.DM_AIRDROP_ARMOR
    else
      dm += T.DM_AIRDROP_INF
  }

  /* ---- 负向 DM ---- */
  const exempt = hex_dm_exempt(hex)

  /* 15.33A exploiting armor：仅步兵/补充兵/游击队，且不在豁免格 */
  if (ctx.exploiting_armor && is_infantry_like(u) && !exempt)
    dm += T.DM_EXPLOITING_ARMOR

  /* 15.33C CTL<=0 的步兵/补充兵；游击队恒 -1 */
  if (is_partisan(u)) {
    dm += T.DM_CTL_ZERO                    /* 游击队总是 -1 */
  } else if (is_infantry_like(u) && (ctx.ctl !== undefined && ctx.ctl <= 0) && !exempt) {
    dm += T.DM_CTL_ZERO
  }

  /* 15.33D 孤立 */
  if (ctx.isolated_turns > 0)
    dm += T.DM_ISOLATION * ctx.isolated_turns

  /* 15.33G 地中海区被装甲 overrun / CTL>=2 装甲攻击 */
  if (ctx.med_overrun && is_infantry_like(u) && !exempt)
    dm += T.DM_MED_OVERRUN

  /* 34.41 冬季 / 33.61C 石油（M2b 接入后生效） */
  if (ctx.winter_dm)
    dm += ctx.winter_dm
  if (ctx.oil_dm)
    dm += ctx.oil_dm

  /* 15.35 战前 DM 下限 1 */
  return Math.max(T.DM_FLOOR, dm)
}

/* 守方修正后总战力（15.41：同格守军战力按各自 DM 修正后相加） */
function defender_strength(x, faction, ctx) {
  let n = 0
  for_each_friendly_unit_in_hex(x, faction, u => {
    const cf = unit_combat_strength(u)
    if (cf > 0)
      n += cf * net_dm(u, x, ctx)
  })
  return n
}

/* 15.41 的「忽略 DM」守方总战力（供 15.61 的 'd' 结果使用） */
function defender_face_strength(x, faction) {
  let n = 0
  for_each_friendly_unit_in_hex(x, faction, u => {
    n += unit_combat_strength(u)
  })
  return n
}

/* 兼容旧调用点：单值 DM（取该格守军的**最高** DM，仅用于展示/概览）。
 * 正式结算一律走 net_dm / defender_strength。 */
function defense_multiplier(hex) {
  const foe = game ? enemy_faction(active_faction()) : null
  let best = T.DM_FLOOR
  for_each_friendly_unit_in_hex(hex, foe, u => {
    const d = net_dm(u, hex, {})
    if (d > best) best = d
  })
  return best
}

/* 判定本次攻击的 DM 上下文（依据攻方所在格与格边）。
 * 传入 attacking 数组：{hex, units:[u]} */
function build_dm_context(target, attackers, extra) {
  const ctx = {
    from_invasion: false, marine_half: false,
    from_river: false, has_non_river_attacker: false, airdrop_negates_river: false,
    across_unfortified: false, beach_defense: false, attacked_by_land: false,
    airdrop_only: false, exploiting_armor: false, med_overrun: false,
    isolated_turns: 0, ctl: undefined,
    winter_dm: 0, oil_dm: 0,
  }
  if (extra)
    for (const k of Object.keys(extra))
      ctx[k] = extra[k]

  let any_land = false
  let any_non_river = false
  let any_river = false
  for (const a of (attackers || [])) {
    /* 15.32C：仅当**所有**攻方都隔河攻击时才给 +1 */
    const hs = hexside_of(a.hex, target)
    const is_river = !!(hs && hs.terrain && String(hs.terrain).indexOf("river") >= 0)
    if (is_river) any_river = true
    else any_non_river = true
    any_land = true
    /* 15.32E/F：跨未筑垒格边 → 取消防要塞/筑垒优势 */
    if (a.across_unfortified)
      ctx.across_unfortified = true
  }
  ctx.from_river = any_river && !any_non_river
  ctx.has_non_river_attacker = any_non_river
  ctx.attacked_by_land = any_land && !ctx.airdrop_only
  return ctx
}

states.battle = {
  inactive: "battle",
  show_battle: true,
  prompt() {
    /* 15.9 战后推进子态：优先处理（此时 game.battle 已清空） */
    if (game.advance_unit !== undefined && game.advance_unit !== null) {
      const x = game.advance_from
      view.prompt = `15.9 战后推进：${hex_name[x]} 已清空 —— ` +
        `可推进单位 ${unit_name[game.advance_unit]}（自 ${hex_name[game.advance_src]}）`
      gen_action('advance', hex_to_id(x))
      gen_action('skip_advance')
      if (game.undo && game.undo.length > 0)
        gen_action('undo')
      return
    }
    if (game.battle < 0) {
      game.state = 'combat'
      return
    }
    const x = game.battle
    const faction = active_faction()
    const foe = enemy_faction(faction)

    const cols = attacking_columns(x, faction)
    const ctx = build_dm_context(x, cols)
    const atk = attacker_strength(x, faction)
    const def = defender_strength(x, foe, ctx)
    const col = T.crt_column_for(def > 0 ? atk / def : Infinity)

    view.battle = hex_to_id(x)
    view.atk = atk
    view.def = def
    view.dm = defense_multiplier(x)
    view.odds = col >= 0 ? T.CRT_COLUMNS[col] : "<1:4"
    view.prompt = `Battle at ${hex_name[x]} — 攻方 ${atk} vs 守方修正后 ${def}` +
      `（${view.odds}）`

    gen_action('resolve_battle', hex_to_id(x))
    if (game.undo && game.undo.length > 0)
      gen_action('undo')
  },
  /* 15.9 切换推进单位 */
  advance_select(id, current) {
    if (current !== game.active) return
    const u = parse_unit_id(id)
    if (u < 0 || is_unit_dead(u)) return
    if (u === game.advance_unit) return
    const x = game.advance_from
    if (x === undefined || x === null) return
    const h = unit_hex(u)
    if (adjacent_friendly_hexes(x, active_faction()).indexOf(h) < 0) return
    if (is_unit_starved(u)) return
    game.advance_src = h
    game.advance_unit = u
  },
  resolve_battle(id) {
    const x = parse_hex_id(id)
    if (x < 0 || x !== game.battle) return

    const faction = active_faction()
    const foe = enemy_faction(faction)

    const columns = attacking_columns(x, faction)
    const ctx = build_dm_context(x, columns)
    const atk = attacker_strength(x, faction)
    const def = defender_strength(x, foe, ctx)

    push_undo()

    if (atk <= 0 || def <= 0) {
      /* 一方无战斗力：守方为空则该格已被占（不该进战斗），攻方为 0 则取消 */
      game.flash = atk <= 0 ? "攻方无战斗力，战斗取消。" : "该格无守军，战斗取消。"
      log(game.flash)
      end_battle()
      return
    }

    for (const column of columns) for (const u of column.units) {
      const n = political_nation(unit_nation[u])
      for (const defender of units_in_hex(x))
        declarations.note(game,n,political_nation(unit_nation[defender]),setup_nation_of(x),"地面进攻")
    }
    /* 15.52 列限制：<1:4 → 攻方自动全灭、守方无损 */
    const ratio = atk / def
    const col = T.crt_column_for(ratio)
    if (col < 0) {
      log(`${hex_name[x]}：战力比 ${atk}:${def} 低于 1:4 —— 15.52 攻方自动全灭（守方无损）。`)
      eliminate_attackers(x, faction)
      end_battle()
      return
    }

    const roll = roll_die()
    const letter = T.crt_result(col, roll)

    log(`${hex_name[x]}：攻 ${atk} : 守修正后 ${def} = ${T.CRT_COLUMNS[col]}，` +
      `掷骰 ${roll} → ${letter}`)

    /* 15.61 结果语义 */
    const defFace = defender_face_strength(x, foe)
    let killed_defenders = false

    const half = n => Math.ceil(n / 2)   /* 15.62：分数一律向上取整 */

    if (letter === 'A' || letter === 'a') {
      const loss = letter === 'a' ? half(def) : def
      apply_attacker_losses(x, faction, loss)
    } else if (letter === 'Ex') {
      /* 15.61 Ex：战力较小一方全灭；较大方至少损失等量 */
      if (atk <= def) {
        eliminate_attackers(x, faction)
        apply_defender_losses(x, foe, atk, ctx)
      } else {
        killed_defenders = eliminate_defenders(x, foe)
        apply_attacker_losses(x, faction, def)
      }
    } else if (letter === 'Ex-1' || letter === 'Ex-2' || letter === 'Ex-3') {
      /* 守方全灭；攻方损失按守方 DM 降 1/2/3 级计算 */
      const drop = letter === 'Ex-1' ? 1 : (letter === 'Ex-2' ? 2 : 3)
      const lowered = lowered_dm_strength(x, foe, ctx, drop)
      killed_defenders = eliminate_defenders(x, foe)
      apply_attacker_losses(x, faction, lowered)
    } else if (letter === 'd') {
      /* 15.61 d：守方损失未修正战力的一半（忽略 DM） */
      apply_defender_losses(x, foe, half(defFace), ctx)
    } else if (letter === 'D') {
      /* 15.61 D：守方全部消灭 */
      killed_defenders = eliminate_defenders(x, foe)
    }

    /* 15.9 战后推进：守方地面全灭时攻方可推进 */
    if (killed_defenders || !has_enemy_unit(x, faction))
      game.advance_from = x

    end_battle()
  },
  /* 15.9 战后推进：攻方选择哪些相邻格单位进入刚清空的格 */
  advance(id, current) {
    if (current !== game.active) return
    const x = parse_hex_id(id)
    const from = game.advance_from
    if (x < 0 || from === undefined || from === null || x !== from) return
    const faction = active_faction()
    /* 目标格须已无敌军（15.91） */
    if (has_enemy_unit(x, faction)) return
    /* 15.92D：守方永不推进（本动词仅攻方可用，由 active 保证）*/
    const src = game.advance_src
    if (src === undefined || src === null || src < 0) return
    const u = game.advance_unit
    if (u === undefined || u === null || u < 0 || is_unit_dead(u)) return
    if (!ground_region_allowed(u, x)) return
    if (unit_hex(u) !== src) return
    /* 15.92A：无补给单位不得推进 */
    if (is_unit_starved(u)) {
      game.flash = "15.92A：无补给的单位不得战后推进。"
      log(game.flash)
      return
    }
    /* 15.91：受堆叠限制 */
    if (hex_stack_count(x) >= STACK_LIMIT) {
      game.flash = `15.91：${hex_name[x]} 已达堆叠上限，无法推进。`
      log(game.flash)
      return
    }
    if (land_edge_blocked(src, x)) return
    push_undo()
    set_unit_hex(u, x)
    log(`${unit_name[u]} 战后推进至 ${hex_name[x]}（15.91）。`)
    clear_advance()
    game.state = 'combat'
  },
  skip_advance(_arg, current) {
    /* 无推进待决时容错吞掉（双击/连点）：不抛 Invalid action */
    if (current !== game.active) return
    clear_advance()
    if (game.state === 'battle')
      game.state = 'combat'
  },
}

/* 15.9 推进态清理 */
function clear_advance() {
  game.advance_from = null
  game.advance_src = null
  game.advance_unit = null
}

/* 15.47：每格最多 2 枚地面单位参战。返回 [{hex, units:[u]}]。
 * 15.42：同格单位可分别攻击不同目标 —— 这里按「该格能派出多少」取前 2 枚。 */
function attacking_columns(x, faction) {
  const out = []
  for (const h of adjacent_friendly_hexes(x, faction)) {
    const units = []
    for_each_friendly_unit_in_hex(h, faction, u => {
      if (unit_combat_strength(u) > 0)
        units.push(u)
    })
    /* 15.47：装甲在突破格等例外暂未接入，统一取 2 */
    units.sort((a, b) => unit_attack[b] - unit_attack[a])
    const chosen = units.slice(0, T.MAX_ATTACKERS_PER_HEX)
    if (chosen.length > 0)
      out.push({ hex: h, units: chosen })
  }
  return out
}

/* 攻方参战总战力（15.47 限制后的合计） */
function attacker_strength(x, faction) {
  let n = 0
  for (const col of attacking_columns(x, faction))
    for (const u of col.units)
      n += unit_combat_strength(u)
  return n
}

/* 15.61 Ex-1/2/3：守方 DM 降 n 级后的总战力（用作战胜方损失） */
function lowered_dm_strength(x, foe, ctx, drop) {
  let n = 0
  for_each_friendly_unit_in_hex(x, foe, u => {
    const cf = unit_combat_strength(u)
    if (cf <= 0) return
    const d = net_dm(u, x, ctx)
    /* 「DM 降级」= 降低正向 DM，下限 0（15.61 Ex-1 明确降到 0 或以下时
     * 攻方损失以守方防御空军战力为限；本模组尚无防御空军，取 0） */
    n += cf * Math.max(0, d - drop)
  })
  return n
}

/* 15.62：不得无谓多损失 —— 按「战力/枚数」从小到大的顺序承受，
 * 尽量整枚消灭。返回未承受完的剩余。 */
function apply_attacker_losses(target, faction, factors) {
  const pool = []
  for (const col of attacking_columns(target, faction))
    for (const u of col.units)
      pool.push(u)
  /* 先损失战力最小的整枚，减少浪费 */
  pool.sort((a, b) => unit_attack[a] - unit_attack[b])
  let remaining = factors
  for (const u of pool) {
    if (remaining <= 0) break
    const cf = unit_combat_strength(u)
    if (cf <= 0) continue
    eliminate_unit(u)
    remaining -= cf
    log(`攻方 ${unit_name[u]}（${cf} 战力）被消灭。`)
  }
  return Math.max(0, remaining)
}

/* 全歼攻方（15.52 <1:4 / 15.61 Ex 小方全灭） */
function eliminate_attackers(target, faction) {
  let n = 0
  for (const col of attacking_columns(target, faction))
    for (const u of col.units) {
      eliminate_unit(u)
      n++
      log(`攻方 ${unit_name[u]} 被消灭。`)
    }
  return n
}

/* 守方按「印刷战力」整枚消灭，直到损失 ≥ factors（15.62 取整） */
function apply_defender_losses(x, faction, factors, ctx) {
  const units = []
  for_each_friendly_unit_in_hex(x, faction, u => units.push(u))
  /* 优先损失战力最小的整枚 */
  units.sort((a, b) => unit_attack[a] - unit_attack[b])
  let remaining = factors
  for (const u of units) {
    if (remaining <= 0) break
    const cf = unit_combat_strength(u)
    if (cf <= 0) continue
    eliminate_unit(u)
    remaining -= cf
    log(`守方 ${unit_name[u]}（${cf} 战力）被消灭。`)
  }
  return Math.max(0, remaining)
}

/* 守方全灭（'D' / 'Ex' 大方 / 'Ex-1..3'）。返回是否确实清空了该格。 */
function eliminate_defenders(x, faction) {
  const units = []
  for_each_friendly_unit_in_hex(x, faction, u => units.push(u))
  for (const u of units) {
    eliminate_unit(u)
    log(`守方 ${unit_name[u]} 被消灭。`)
  }
  return !has_enemy_unit(x, faction)
}

function end_battle() {
  const x = game.battle
  const faction = active_faction()
  /* 标记该格本战斗阶段已攻击过（15.46：地面单位每阶段只可被攻击一次） */
  if (!has_enemy_unit(x, faction)) {
    log_h3(`${hex_name[x]} 已被攻占。`)
    /* 15.9：进入战后推进态，攻方按相邻格逐个决定是否推进 */
    begin_advance(x, faction)
  }
  game.attacked = game.attacked.filter(h => h !== x)
  set_add(game.attacked, x)
  game.battle = -1
  game.state = game.advance_unit !== null && game.advance_unit !== undefined
    ? 'battle' : 'combat'
}

/* 15.9：把可推进的「来源格 → 单位」列出来。
 * 15.91 受堆叠限制；15.92A 无补给不得推进；15.92D 守方永不推进。 */
function begin_advance(x, faction) {
  clear_advance()
  game.advance_from = x
  const cands = []
  for (const h of adjacent_friendly_hexes(x, faction)) {
    if (land_edge_blocked(h, x))
      continue
    for_each_friendly_unit_in_hex(h, faction, u => {
      if (is_unit_dead(u)) return
      if (!ground_region_allowed(u, x)) return
      if (is_unit_starved(u)) return          /* 15.92A */
      cands.push({ hex: h, unit: u })
    })
  }
  if (cands.length === 0 || hex_stack_count(x) >= STACK_LIMIT) {
    clear_advance()
    return
  }
  /* 默认选中第一枚；玩家可用 advance_select 切换，advance 执行 */
  game.advance_src = cands[0].hex
  game.advance_unit = cands[0].unit
  log(`15.9：${hex_name[x]} 已清空，攻方可推进（当前选中 ${unit_name[cands[0].unit]}）。`)
}

/* TODO M1：撤退、突破/扩张（16）、损耗战（14） */

// ============================================================
// 公共接口
// ============================================================

exports.roles = (_scenario, options) => options?.solo === true ? ['Solo'] : [AX, AW, AS]
exports.scenarios = [ ...awaw.SCENARIOS, "A3R Europe (Prototype)", "A3R SR Test", "Europe" ]

/* 移动/战斗内部函数的测试钩子（官方 13.4/13.5 与 15.x）。
 * 这些不参与 RTT 对局协议，仅用于 tools/test-*.js 直接断言规则算术；
 * 放在 exports 上可避免测试重复实现规则导致「测试与实现同错」。 */
exports._t = {
  controller_of, trace_land_supply, occupy_hex,
  hex_move_cost, move_cost_into, zoc_move_cost, in_enemy_armor_zoc,
  can_move_to, unit_mp_left, set_unit_mp_left, unit_move_factor, mp_reset,
  overrun_check, overrun_partners, was_overrun, overrun_blocked, mark_overrun_failed,
  unit_combat_strength, net_dm, defender_strength, hex_dm_exempt,
  all_hexes, hex_port, hex_name, is_ground_hex, getNeighbor, parse_hex_id, hex_to_id, is_map_hex,
  /* 21.71–21.73、27.81–27.82B、28.82：翻面生命周期（P2-U02 的算术断言用）。 */
  naval_side_slot, naval_invert, naval_note_redeploy, naval_fully_supplied,
  naval_auto_uninvert, naval_uninvert_own, naval_us_theater_at_war,
  /* 22.1–22.28：任务申报、拦截资格与掷骰（P2-N05 步骤 1–2 的算术断言用）。 */
  sea_path, intercept_dice_count, naval_spot_air, intercept_arrival, intercept_candidates,
  /* 20.51/22.5：Naval Attack Table 与水面交战（P2-N05 步骤 3 的算术断言用）。 */
  NAVAL_ATTACK_TABLE, naval_attack_row, naval_attack_hits, naval_ship_drm,
  naval_force_drm, combat_capitals, combat_light_factors, capital_rank,
  /* 22.41–22.452：战斗群与搜索（P2-N06 的算术断言用）。 */
  naval_combat_groups, naval_group_status, naval_search_dice, naval_combat_pairs,
  /* 27.721：修理与打捞（P2-N07 的算术断言用）。 */
  naval_repair_turns, naval_repair_sb_cost, naval_repair_candidates,
  naval_yard_port_at, naval_salvage_block_reason, naval_repairs_sweep,
  naval_record_wreck, naval_salvage, naval_repair_start, naval_repair_window,
  naval_repair_brp_cost, naval_repair_block_reason,
  /* 23.44：航空对海（P2-N08 的算术断言用）。 */
  naval_air_attack_row, naval_air_strike_hits, naval_air_strike_limit, naval_air_drm,
  naval_air_defense_level, naval_air_defense_roll, AIR_DEFENSE_TABLE, naval_air_has_options,
  naval_surprise_eligible, naval_surprise_level, naval_surprise_effects,
  AIR_COMBAT_TABLE, air_combat_result, naval_air_combat_round,
  naval_cap_losses_apply, naval_critical_roll, naval_critical_apply,
  naval_air_combat_resolve, naval_air_loss_add, counterair_targets,
  counterair_available, counterair_strike, counterair_select, air_invert_units, counterair_excess_of,
  counterair_next_round, counterair_finish, counterair_reinforce, counterair_can_disengage, counterair_disengage_base, counterair_disengage_bases, counterair_base_has_room, counterair_defender_strength, counterair_defender_order, counterair_is_transport, counterair_relocate, air_uninvert_own,
  hex_air_capacity, air_points_in_hex, air_ppcf, air_mark_built, air_note_redeploy,
  aaf_to_aas, aas_to_aaf, aas_recombine, AAS_TYPES, air_loss_record, air_loss_record_plain, AIR_ROLE_TABLE, air_role_allows,
  land_port_strike, land_port_targets, land_port_split, land_port_def_air, land_port_counterair, carrier_nas_uninvert_turn, air_losses_total, air_losses_summary, air_losses_unattributed, land_port_counterair, land_port_declared, counterair_deny, counterair_denied_hexes, counterair_phase_key,
  naval_combat_begin, naval_carrier_nas, naval_air_hex_distance, hex_air_capacity, naval_carrier_nas_audit, air_cover_losses_apply, air_escape_targets, air_escape_apply, air_split_nas, air_merge_nas, air_search_unit, land_port_foe_units, naval_escape_targets, naval_escape_apply, naval_escape_safe, naval_chase_targets, naval_chase, naval_air_hex_distance, counterair_phase_key, carrier_search_free_units, carrier_search_free_cf, carrier_search_plan, carrier_nas_units_of, carrier_nas_available_of, carrier_nas_materialize, carrier_nas_lose, air_force_totals, air_force_snapshot, air_force_reconcile, air_force_audit_turn_end, naval_land_nas, naval_air_available, naval_air_strike,
}

exports.setup = function (seed, scenario, options) {
  const a3r = scenario === "A3R Europe (Prototype)" || scenario === "A3R SR Test"
  const modern = awaw.SCENARIOS.includes(scenario)
  if (a3r || modern) options = { ...options, sequence: 3 }
  game = {
    schema_version: 1,
    awaw_version: modern ? awaw.VERSION : undefined,
    awaw_deployment: modern ? 1 : undefined,
    awaw_construction: modern ? 1 : undefined,
    ground_boxes: modern ? {} : undefined,
    minor_built: modern ? {} : undefined,
    minor_build_log: modern ? [] : undefined,
    control: modern ? {} : undefined,
    control_events: modern ? [] : undefined,
    diplomacy: modern ? awaw.relationships() : undefined,
    construction_spent: modern ? {} : undefined,
    transactions: modern ? [] : undefined,
    transaction_seq: modern ? 0 : undefined,
    ruleset: a3r ? "a3r" : "awaw",
    national_brp_base: modern ? awaw.bases() : {},
    allied_phases: a3r || modern,
    a3r_sr_sequence: a3r,
    a3r_naval_sr: a3r,
    a3r_air_sr: a3r,
    air_sr_done: [],
    air_sr_groups: {},
    sr_ledger: a3r ? {} : undefined,
    a3r_naval_routes: a3r,
    a3r_air_links: a3r,
    naval_sr_groups: {},
    national_brp: modern ? awaw.accounts() : a3r ? { de: 100, it: 100, uk: 100, fr: 100, ru: 100, us: 100 } : undefined,
    war_entry: a3r ? { ru: null, us: null } : undefined,
    initiative: a3r ? profiles.a3rInitiative(
      { de: 100, it: 100, uk: 100, fr: 100, ru: 100, us: 100 }, { ru: null, us: null }, 0) : undefined,
    sr_used: { de: 0, it: 0, uk: 0, fr: 0, ru: 0, us: 0 },
    seed: seed,
    solo: options?.solo === true,
    sequence: [1, 2, 3].includes(Number(options?.sequence)),
    naval_nr: [2, 3].includes(Number(options?.sequence)),
    strategic: Number(options?.sequence) === 3,
    log: [],
    undo: [],

    state: null,
    phasing: AX,
    active: AX,
    selected: -1,
	pool_sel: -1,      // ★
    air_sel: -1,       // ★ 选中的 game.air 下标
    place_sel: null,   // ★ 初设/部署转位选中的场上实体 {id}
    air: [],           // ★ 可变战力算子实例（A 类：空军/未来海军）
    air_seq: 0,        // ★ 算子编号种子（id 永久递增，合并 splice 不撞号）
    airbases: [],      // ★ 空军基地设施（18.14，RS08 初设放置）
    airbase_seq: 0,    // ★ 基地编号种子
    build_pending: null, // ★ 第 10 轮：已付费待落格的制造 { kind, code, nation, cf, cost }
    naval: [],         // ★ 第 11 轮：海军 A 类实体（本土港口格或 SW 盒子落点）
    naval_seq: 0,      // ★ 海军编号种子（N1..）
    shipyards: [],     // ★ 第 12 轮：船厂表（DD/CA 先铺设后下水，27.712）
    shipyard_seq: 0,   // ★ 船厂表编号种子（S1..）
    placed: {},        // ★ 本侧回合内由池部署、可免费转位的算子 id 集
    gavail: [],        // ★ 剧本 At St 地面算子解锁位（其余待增援/生产，M2b）
    setup_step: 0,     // ★ RS08 初设环节游标（先于正式回合）

    scenario: scenario,
    turn: 0,

    units: new Array(unit_count).fill(0),
    moved: [],
    fired: [],

    battle: -1,
    attacked: [],
    /* 13.4 移动力：{unitIndex: 剩余MP}；13.42 不可跨回合累积 → 回合开始重置 */
    mp: {},
    /* 13.54 本回合被 overrun 过的格（供战报/后续 15.33G 判定） */
    overran: [],
    /* 15.9 战后推进态：标空格 + 选中的推进单位与来源格 */
    advance_from: null,
    advance_src: null,
    advance_unit: null,
    flash: "",
	
	brp: { AX: 150, AW: 120, AS: 100 },      /* 各方 BRP 余额
	 * TODO M2：开局值/收入按官方剧本与 24 章规则。
	 * 现给非零占位以便测试生产/重建费用。 */
    brp_base: { AX: 150, AW: 120, AS: 100 }, /* BRP 基础值 */
    oil: { AX: 0, AW: 0, AS: 0 },            /* 石油计数器 */
    supply_zones: { AX: [], AW: [], AS: [] },/* 各方的补给区域 */
    attritions: [],                           /* 本回合已执行的损耗战战线 */
    exploited: [],                            /* 已执行扩张的单位 */
    air_naval_missions: [],                   /* 空中/海军任务 */
    weather: null,                            /* 当前天气 */
    diary: [],                                /* 外交点数 */
    tension: { USAT: 0, USJT: 0, RGT: 0 },   /* 张力等级 */
    declarations: [],                         /* 本回合的宣战 */
  }

  for (let u = 0; u < unit_count; u++)
    set_unit_hex(u, 0)

  /* ---------- RS08-EuroForces「At St」预置（Europe 剧本） ----------
   * 地面：各族按表取 N 枚（选筹=unit.csv 顺序前 N，TODO M2b 细表定番号），
   *       以「首都 → 周边 BFS」本国格序每格铺 2 枚（初设环节清超）。
   * 空军：按战力总值拆 ≤AIR_CF_CAP 枚预置首都格（超容量初设环节清）。
   * 基地：德国 2 座预置柏林周边邻格；其余各 1 座预置首都格（环节内可调位）。
   * 西盟运输船由 awaw-transports 单独配置；其余海军与 NAT 栏待核验。 */
  for (const n of Object.keys(RS08_NATIONS)) {
    const tbl = RS08_NATIONS[n]
    const cap = NATION_CAP_HEX[n]
    if (foundation())
      continue                    /* SC 卡开局在 apply_sc_opening 统一落位 */
    if (cap < 0) {
      log(`注意：${n} 未找到首都格，At St 预置跳过。`)
      continue
    }
    const picked = ob_pick_ground(n, msg => log(msg))
    const hexes = nation_bfs_hexes(n)
    let hi = 0, used = 0
    for (const u of picked) {
      if (used >= STACK_LIMIT) { hi++; used = 0 }
      set_unit_hex(u, hexes[Math.min(hi, hexes.length - 1)])
      game.gavail[u] = 1
      used++
    }
    let air_n = 0
    for (const e of tbl.air) {
      const cs = make_air_counters(e.code, n, e.cf, cap)
      for (const c of cs)
        game.air.push(c)
      air_n += cs.length
    }
    let base_n = 0
    for (let i = 0; i < (tbl.bases || 0); i++) {
      const x = tbl.base_spread ? hexes[i + 1] : cap
      if (x == null)
        break
      game.airbases.push({ id: "B" + (++game.airbase_seq), nation: n, hex: x })
      base_n++
    }
    log(`${n} At St 预置：地面 ${picked.length} 枚、空军 ${air_n} 枚、空军基地 ${base_n} 座（首都 ${hex_name[cap]}）。`)
  }

  setup_stage_begin()   /* 初设环节制（先于正式回合），取代旧 setup_left 玩家回合 */
  if (scenario === "AWAW Europe (Foundation)") {
    game.awaw_transports = awawTransports.initial()
    awawTransports.place(game, 5)
    if (options.fleet_opening === true) {
      game.opening_fleet_draft = 1     /* 草案 TF 取代 SC 卡水面 TF（独立舰艇仍按 SC 卡落位） */
      for (const tf of prepareOpening(navalOpeningDraft).taskForces) {
        const ports = [tf.hex, ...tf.alternates.map(name => all_hexes.find(x => hex_port[x] && hex_city_name[x] === name))]
        game.naval.push({ id: "N" + (++game.naval_seq), nation: tf.nation, code: "tf", cf: tf.strength,
          hex: tf.hex, moved: 0, opening_tf: { id: tf.id, name: tf.name, factors: tf.factors, ports } })
      }
      log("已载入舰队初设草案（草案 TF 取代 SC 卡水面 TF）。各席位可选择本国 TF 调整驻港。")
    }
    log("西盟共同运输船池：已建 25、未建 5；默认大西洋 20、印度洋 5，西盟初设时可调整 5 艘的分配。")
  }
  if (scenario === "AWAW Europe (Foundation)" || scenario === "AWAW Mobilization Economy Test")
  {
    game.awaw_mobilization = awawMobilization.initial()
    game.annual = annual.initial()
    if (scenario === "AWAW Europe (Foundation)") game.foreign = declarations.initial()
  }
  if (modern) {
    apply_sc_opening()
    if (options.opening_inventory === true) setup_inventory_test()   /* 测试夹具覆盖 SC 卡建造池 */
    for (const [id, spec] of Object.entries(awawDeployment.garrisons)) {
      const u = unit_appearance.indexOf(id)
      const x = all_hexes.find(x => hex_city_name[x] === spec.city && spec.region.includes(hex_nation[x]))
      if (u < 0 || !game.gavail[u] || x === undefined) throw new Error("Missing garrison data: " + id)
      set_unit_hex(u, x)
    }
    for (const id of awawDeployment.ethiopia) {
      const u = unit_appearance.indexOf(id)
      if (u < 0 || !game.gavail[u]) throw new Error("Missing Ethiopian garrison: " + id)
      set_unit_hex(u, 0)
      game.ground_boxes[u] = "eth"
    }
    log("AWAW 基础版：开局余额来自 RS08；At start 兵力按 SC 卡（awaw-opening.json v3）落位——含补充兵、英联邦/美国盒驻留、舰队 TF（构成见「TF 构成」表）、船坞表，以及 1939 秋建造池与回合轨。船坞图、舰艇翻面与回合末解翻面已启用。地图精确格、海军建造限额与完整战役规则仍待核对。")
  }
  if (scenario === "AWAW Mobilization Economy Test") {
    game.setup_step = RS08_STAGES.length
    game.phasing = AX
    set_active_player(AX)
    game.state = "mobilization_preview"
    game.test_fixture = { description: "动员经济测试：点击开始轴心回合，意大利自动入账；完成轴心回合后英国入账。两国在各自回合开始时分配动员额度并确认入池时间。" }
  }
  if (scenario === "AWAW Economy & Control Test") {
    game.units.fill(0)
    game.ground_boxes = {}
    game.gavail.fill(0)
    game.air = []
    game.airbases = []
    game.naval = []
    const city = name => all_hexes.find(x => hex_city_name[x] === name)
    const de = unit_nation.findIndex((n, u) => n === "de" && unit_type[u] === "inf" && !unit_vlasov[u])
    const pl = unit_nation.findIndex((n, u) => n === "pl" && unit_type[u] === "inf")
    const berlin = city("Berlin")
    const target = Array.from({ length: 6 }, (_, d) => getNeighbor(berlin, d)).find(x => is_ground_hex(x) && !land_edge_blocked(berlin, x))
    game.units[de] = berlin << 8
    game.units[pl] = city("Warsaw") << 8
    game.gavail[de] = game.gavail[pl] = 1
    game.control[target] = "pl"
    game.setup_step = RS08_STAGES.length
    game.test_fixture = { unit: unit_id(de), target: String(target), description: "Berlin 邻格人为设为波兰控制；用于占领、撤回和国家建造测试" }
    game.phasing = AX
    goto_turn_start()
    log(game.test_fixture.description)
  }
  if (scenario === "AWAW Poland Rebuild Test") {
    game.units.fill(0)
    game.gavail.fill(0)
    game.ground_boxes = {}
    game.air = []
    game.airbases = []
    const losses = [1, 1, 2].map(cf => {
      const u = unit_nation.findIndex((n, i) => n === "pl" && unit_type[i] === "inf" && unit_attack[i] === cf && !game.gavail[i])
      if (u < 0) throw new Error("Polish rebuild fixture missing")
      game.gavail[u] = 1
      game.units[u] = UNIT_DEAD_MASK
      return unit_id(u)
    })
    game.setup_step = RS08_STAGES.length
    game.phasing = AW
    goto_turn_start()
    game.segment = "construction"
    game.post_combat_supply = Array.from(trace_land_supply(AW))
    game.test_fixture = { losses, description: "波兰重建测试：两枚 1 战力、一枚 2 战力损失；每季可免费重建合计 2 战力，必须在本国完整补给且非敌 ZOC 的回合初控制格落位" }
    log(game.test_fixture.description)
  }
  if (scenario === "A3R SR Test") {
    const city = name => all_hexes.find(x => hex_city_name[x] === name)
    game.units.fill(UNIT_DEAD_MASK)
    game.air = [3, 2].map((cf, i) => ({ id: "A" + (i + 1), nation: "uk", code: "aaf", cf, hex: city("London"), moved: 0 }))
    game.naval = [6, 3].map((cf, i) => ({ id: "N" + (i + 1), nation: "uk", code: "dd", cf, hex: city("Scapa Flow"), moved: 0 }))
    game.air_seq = game.naval_seq = 2
    game.airbases = ["London", "Plymouth", "Scapa Flow"].map((name, i) => ({ id: "B" + (i + 1), nation: "uk", hex: city(name) }))
    game.airbase_seq = 3
    const u = unit_nation.findIndex((n, i) => n === "uk" && unit_type[i] === "inf")
    game.units[u] = city("London") << 8 | 2
    game.gavail = game.gavail.map(() => 0)
    game.state = "naval_redeployment"
    game.segment = "naval_redeployment"
    game.phasing = AW
    set_active_player(AW)
    game.setup_step = RS08_STAGES.length
    game.nr_done = []
    game.relay_ports = []
    game.sr_units = []
    game.post_combat_supply = Array(hex_exists.length || 2020).fill(2)
    game.allied_context = { AW: {}, AS: {} }
    game.log = ["SR 测试场景：英军舰队 6+3、陆航 3+2、步兵；补给强制完整，仅供功能验收。"]
    invalidate_unit_index()
  }
  return game
}

exports.view = function (state, current) {
  if (state.awaw_version && state.awaw_version !== awaw.VERSION) throw new Error("Unsupported AWAW save version")
  game = state
  invalidate_unit_index()

  if (game.state === "naval_combat" && game.naval_combat) carrier_restore(game.naval_combat)
  // 旧存档在最后一季结束时已将 turn 加一。
  const turn = game.state === 'game_over' ? Math.min(game.turn, TURN_COUNT - 1) : game.turn
  view = {
    turn:         turn,
    turn_name:    turnName(turn),
    pool_turn: game.annual?.pending?.snap.turn,
    turn_year:    TURNS[turn].year,
    turn_season:  TURNS[turn].season,
    turn_side:    acting_side(),
    turn_faction: faction_of_side(acting_side()),
    phase:        PHASE_OF_STATE[game.state] || game.state,
    units:        build_view_units(current),
    /* 23.154：上回合末自动勾稽的结果（平衡 / ⚠ + 逐国差额）。 */
    air_audit:    game.air_audit_last || null,
    /* 23.52：本次港内攻击的分配（counterair / naval / mixed:N），供刷新后恢复显示。 */
    land_port_attack: game.land_port_attack || null,
    brp:          game.national_brp ? Object.fromEntries([AX, AW, AS].map(side => [side,
      Object.entries(game.national_brp).reduce((sum, [n, amount]) => sum + (side_of_nation(n) === side ? amount : 0), 0)])) : game.brp,
    national_brp: game.national_brp,
    national_brp_base: game.national_brp_base,
    economy_note: foundation() ? (game.awaw_mobilization ? "已接入1939秋意英动员经济；At start 兵力按 SC 卡落位，建造限额按当前基值计算。开局建造池及回合轨已接入。年度结算已接入，外交事件和石油补给仍不完整。" : "RS08 开局余额（动员前）；At start 兵力按 SC 卡落位（含补充兵、英联邦/美国盒驻留、起始舰队与船坞表），建造限额已启用。船坞图续建/下水/新舰铺设入图/加速/推迟/拆毁已接（27.7272A–E、27.7251），新造舰上板翻面、回合末解翻面（含补给与 SW 盒例外，27.81/21.71–21.73/28.82）已接，海军换基地/巡逻的航路申报、拦截格与拦截掷骰（22.12/22.21–22.24）、反拦截窗口（22.25）已接，水面交战入场待步骤 3，开局建造池、回合轨增援与年度经济/动员未接入。") : game.national_brp ? "测试预算：每国初始 100 BRP；正式剧本、年度收入和小国付款归属待接入" : null,
    construction_remaining: foundation() ? Object.fromEntries(Object.keys(game.national_brp).map(n => [n, construction_remaining(n)])) : undefined,
    control: foundation() ? Object.fromEntries(all_hexes.filter(is_ground_hex).map(x => [x, controller_of(x)])) : undefined,
    control_changes: foundation() ? game.control : undefined,
    diplomacy: game.diplomacy,
    transactions: game.transactions,
    participating_nations: foundation() ? Object.keys(game.national_brp).filter(n => side_of_nation(n) === acting_side()) : undefined,
    deferred: foundation() ? awaw.DEFERRED : undefined,
    test_fixture: game.test_fixture,
    minor_built: game.minor_built,
    airbase_remaining: foundation() ? Object.fromEntries(Object.keys(AIRBASE_STOCK).map(n => [n, airbase_remaining(n)])) : undefined,
    transports: awawTransports.summary(game),
    mobilization: awawMobilization.summary(game),
    initiative: game.initiative,
    allied_phases: !!game.allied_phases,
    a3r_sr_sequence: !!game.a3r_sr_sequence,
    oil:          game.oil,
    log:          game.log,
  }
  if (game.sequence) {
    view.sequence = true
    if (game.segment === "construction" && game.state !== "game_over") view.phase = "construction"
    if (view.phase === "movement") view.segment = game.segment
    if (["naval_redeployment", "strategic_redeployment", "final_tr"].includes(game.state)) {
      view.phase = "redeployment"
      view.segment = game.state
    }
  }

  if (current === game.active && game.selected >= 0)
    view.sel = unit_id(game.selected)
  else if (current === game.active && game.air_sel >= 0 && game.air[game.air_sel])
    view.sel = game.air[game.air_sel].id
  else if (current === game.active && game.place_sel)
    view.sel = game.place_sel.id
  else
    view.sel = null

  if (current === game.active && game.pool_sel >= 0)
    view.pool_sel = unit_id(game.pool_sel)
  else
    view.pool_sel = null

  /* 可建造算子池（build）：下发全部方/全部人型与战力统计，任何人可观；
   * 按钮可用性由 actions.build_air 决定（仅行动侧列出）。
   * cap = 剧本总值 − 在场 − 池中 − 孤立区（不变式）。地面有限数量集
   * 与科研锁 M2 再接入。 */
  view.build = AIR_TYPES.map(t => {
    const s = air_cf_stats(t.code, t.nation)
    const cap = air_build_cap(t, s)
    return {
      kind:        "air",
      code:        t.code,
      cn:          t.cn,
      nation:      t.nation,
      side:        side_of_nation(t.nation),
      file:        t.file,
      speed:       t.speed,
      producible:  !!t.producible,
      cost_per_cf: build_cost(t, 1),
      cost_by_cf: Array.from({ length: 101 }, (_, cf) => build_cost(t, cf)),
      points_per_cf: t.points_per_cf || AIR_POINT_PER_CF,
      tech:        t.tech || null,
      total:       air_pool_total(t),
      onmap:       s.onmap,
      inpool:      s.inpool,
      isolated:    s.isolated,
      cap:         cap,
      max:         Math.min(AIR_PRODUCE_MAX, cap),
    }
  })
  /* 海军建造行（第 11 轮）：战略 5 型可建造（无剧本总值 → unlimited），
   * DD/CA 信息行展示（落点规则待 M3 → producible false）。 */
  {
    const naval_onmap = {}
    for (const n of (game.naval || []))
      naval_onmap[n.nation + "|" + n.code] = (naval_onmap[n.nation + "|" + n.code] || 0) + n.cf
    for (const t of naval_types) {
      if (NAVAL_BUILD_CODES.indexOf(t.type) < 0)
        continue
      view.build.push({
        kind:        "naval",
        code:        t.type,
        cn:          t.cn,
        nation:      t.nation,
        side:        side_of_nation(t.nation),
        file:        t.file,
        speed:       0,
        producible:  !!t.producible,
        cost_per_cf: build_cost(t, 1),
      cost_by_cf: Array.from({ length: 101 }, (_, cf) => build_cost(t, cf)),
        points_per_cf: null,
        tech:        null,
        total:       null,
        unlimited:   1,
        onmap:       naval_onmap[t.nation + "|" + t.type] || 0,
        inpool:      0,
        isolated:    0,
        cap:         null,
        max:         t.cf_max || NAVAL_PRODUCE_MAX,
        nav_kind:    t.nav_kind,
        cf_pos:      t.cf_pos,
        cf_step:     t.cf_step || 1,
        embedded:    !!t.embedded,
        shipyard:    t.shipyard || 0,
      })
    }
  }
  /* 船厂表（第 12 轮）：DD/CA 建造中的算子 + 27.72 船坞图（季节列/等级行）。
   * ready = 旧船厂表下水门控（铺设满 NAVAL_LAUNCH_DELAY 个玩家回合）；
   * 开局在建舰改为看 yard_row / season：can_advance = 本季列可续建，
   * can_launch = 已在 Launch 行本季可免费下水。 */
  /* 27.721（P2-N07）：受损舰修理与港内打捞面板数据。 */
  view.naval_repairs = (game.naval_repairs || []).map(r => ({
    id: r.id, nation: r.nation, port: r.port, unit_id: r.unit_id, ship: r.ship,
    cf: r.cf, turns: r.turns, started_turn: r.started_turn, sb: r.sb, brp: r.brp,
    remaining: Math.max(0, r.turns - (game.turn - r.started_turn)),
  }))
  view.naval_damaged = naval_repair_candidates(acting_side())
    .map(c => ({ key: c.key, unit_id: c.unit.id, ship: c.ship.name || c.ship.file,
      cf: c.ship.cf, port: c.port, turns: c.turns, sb: c.sb,
      brp: naval_repair_brp_cost(c.ship),
      reason: naval_repair_block_reason(c.unit, c.ship, c.port) }))
  view.naval_wrecks = (game.naval_wrecks || []).map(w => ({
    id: w.id, nation: w.nation, port: w.port, ship: w.ship, cf: w.cf,
    reason: naval_salvage_block_reason(w),
  }))
  view.shipyards = (game.shipyards || []).map(s => {
    const def = naval_counter_def(s)
    const chart = !!s.opening || s.row != null
    return {
      id:     s.id,
      nation: s.nation,
      code:   s.code,
      cf:     s.cf,
      turn:   s.turn,
      yard_port: s.yard_port,
      yard_level: s.yard_level || 2,
      launch_season: s.launch_season || TURNS[s.turn + NAVAL_LAUNCH_DELAY]?.season,
      name: s.name || def?.ship || undefined,
      side:   side_of_nation(s.nation),
      ready:  naval_launch_ready(s),
      opening: !!s.opening,
      chart,
      yard_row: chart ? shipyard_ship_row(s) : undefined,
      season: chart ? shipyard_ship_season(s) : undefined,
      in_column: chart ? shipyard_in_column(s) : undefined,
      advanced: chart ? shipyard_advanced(s) : undefined,
      laid: chart ? shipyard_laid_this_turn(s) : undefined,
      points_left: chart ? shipyard_points_left(s) : undefined,
      yard_rate: chart ? shipyard_rates(s.yard_port).rate : undefined,
      can_advance: chart && shipyard_can_advance(s),
      can_launch: chart && shipyard_can_launch(s),
      /* 27.7272B/C/E：给前端算子的「其他选项」面板用；拒绝原因一并下发。 */
      can_accel: chart && shipyard_can_accel(s, false),
      can_accel_two: chart && shipyard_can_accel(s, true),
      can_defer: chart && shipyard_can_defer(s),
      can_scuttle: chart && shipyard_can_scuttle(s),
      advance_reason: chart ? shipyard_advance_block_reason(s) : undefined,
      accel_reason: chart ? shipyard_accel_block_reason(s, false) : undefined,
      accel_two_reason: chart ? shipyard_accel_block_reason(s, true) : undefined,
      defer_reason: chart ? shipyard_defer_block_reason(s) : undefined,
      scuttle_reason: chart ? shipyard_scuttle_block_reason(s) : undefined,
      accel_brp: chart ? SHIPYARD_ACCEL_BRP : undefined,
      accel_two_brp: chart ? SHIPYARD_ACCEL_BRP_TWO : undefined,
      file:   def ? def.file : (s.nation + "_" + s.code + ".png"),
      nav_kind: def ? def.nav_kind : null,
      cf_pos:   def ? def.cf_pos : null,
      embedded: def ? def.embedded || 0 : 0,
    }
  })
  /* 27.724A/B：每座船坞本回合的建造点与容量（地图上真有的船坞港全列，
   * 建造托盘按 nation 过滤，用来放新舰入图或建造 SUB/ASW/运输船）。 */
  view.shipbuilding = foundation()
    ? shipyard_ports_of_all().map(port => {
      const { rate, capacity } = shipyard_rates(port)
      const spent = shipyard_points_spent(port)
      const x = shipyard_port_hex(port)
      const nation = national_payer(hex_nation[x] || "")
      return { port, nation, side: side_of_nation(nation), rate, capacity, spent,
        left: Math.max(0, rate - spent), used: shipyard_chart_used(port) }
    })
    : undefined
  /* 海军备用算子图册（27.7251A）：按国家列还有哪些具名舰算子可铺设。
   * 在场（TF 编成/独立舰）、在船坞图上、已下水的都不再出现。 */
  if (foundation()) {
    view.naval_reserve = {}
    for (const t of naval_types) {
      if (!t.ship || t.variable || !t.nation) continue
      if (!view.naval_reserve[t.nation]) view.naval_reserve[t.nation] = []
      if (naval_hull_in_play(t.nation, t.file)) continue
      view.naval_reserve[t.nation].push({ nation: t.nation, code: t.type, cf: t.cf,
        name: t.ship, file: t.file, cn: t.cn, side: side_of_nation(t.nation) })
    }
  }
  if (game.pool_schedule?.length) {
    const placed = new Set(view.units.filter(unit => unit.grid).map(unit => unit.id))
    view.pool_schedule = game.pool_schedule.filter(unit => !placed.has(unit.id))
  }
  if (game.annual?.history) {
    view.year_records = Object.values(game.annual.history).map(h => annual.record(h, current, game.solo))
    view.year_record = view.year_records.at(-1)
    if (game.annual.regions) {
      const { pending, journal } = game.annual.regions
      view.region_accounts = { pending, journal }
    }
  }
  if (game.opening_inventory) {
    const schedule = view.pool_schedule ||= []
    for (const entry of game.opening_inventory.ground) {
      const u = entry.unit
      if (game.gavail[u]) continue
      schedule.push({
        id: unit_id(u), nation: unit_nation[u], unit_class: "ground", label: unit_name[u],
        fixed_face: unit_appearance[u] + ".png", level: unit_max_steps[u], level_max: unit_max_steps[u],
        release_turn: entry.release_turn, source: entry.source, build_cost: rebuild_cost(u),
      })
    }
    for (const [i, entry] of game.opening_inventory.air.entries()) {
      if (entry.release_turn <= inventory_turn()) continue
      const def = air_def(entry.code, entry.nation)
      schedule.push({
        id: "opening-air-" + i, nation: entry.nation, unit_class: "air", type_code: entry.code,
        label: def.cn + " " + entry.cf, fixed_face: def.file, level: entry.cf, speed: def.speed,
        release_turn: entry.release_turn, source: entry.source,
      })
    }
  }
  /* 超堆叠格（地面 >2 / 空军点数 > 所在格驻留容量）：客户端红框；初设完成按钮据此把关。
   * 初设期间仅检查当前环节国家（预置超堆叠在他国环节尚未轮到，不标红）。 */
  view.overflow = overflow_hexes(setup_scope())
  /* 初设环节信息（波兰→德意→英法→苏联）：客户端可用于标题/按钮文案 */
  const stage = RS08_STAGES[game.setup_step]
  view.setup_stage = stage ? {
    index: game.setup_step,
    total: RS08_STAGES.length,
    actor: stage.actor,
    label: stage.label,
  } : null
  /* 提示语（拒绝类 flash）：每次 action 开头清空，本轮被拒则透传一次 */
  view.flash = game.flash || ""

  if (game.state === 'combat' || game.state === 'battle') {
    view.next_turn = next_player_turn()
    view.combat_hexes = list_combat_hexes(active_faction()).map(hex_to_id)
    if (game.battle >= 0)
      view.battle_hex = hex_to_id(game.battle)
  }

  if (states[game.state] && states[game.state].show_battle && game.battle >= 0) {
    view.battle = hex_to_id(game.battle)
    view.flash = game.flash
    view.atk = attacker_strength(game.battle, active_faction())
    const _ctx = build_dm_context(game.battle, attacking_columns(game.battle, active_faction()))
    view.def = defender_strength(game.battle, enemy_faction(active_faction()), _ctx)
    view.dm = defense_multiplier(game.battle)
  }

  /* 15.9 战后推进：把候选推进单位与目标格透传给客户端 */
  if (game.advance_from !== undefined && game.advance_from !== null) {
    view.advance_hex = hex_to_id(game.advance_from)
    view.advance_unit = game.advance_unit >= 0 ? unit_id(game.advance_unit) : null
  }

  if (game.state === 'game_over') {
    view.prompt = "对局结束"
  } else if (current === 'Observer' || game.active !== current) {
    const inactive = states[game.state] ? (states[game.state].inactive || game.state) : game.state
    if ((current === "AX" || current === "AW") && game.state === "naval_combat" && game.naval_combat?.strike_report)
      view.naval_strike_report = game.naval_combat.strike_report
    view.prompt = `Waiting for ${acting_side()} — ${inactive}...`
  } else {
    view.actions = {}
    if (states[game.state])
      states[game.state].prompt()
    else
      view.prompt = "Unknown state: " + game.state
    if (game.sequence && game.state === "move") {
      const allowed = segment_actions[game.segment]
      for (const verb of Object.keys(view.actions))
        if (verb !== "undo" && !allowed.includes(verb)) delete view.actions[verb]
      const finish = allowed[allowed.length - 1]
      gen_action(finish)
      view.prompt = acting_side() + " · " + segment_names[game.segment]
      /* 21.31/21.34：翻面中的本方舰艇本回合不能换港，提示一句免得玩家以为漏给了选项。 */
      if (game.segment === "naval") {
        const stalled = (game.naval || []).filter(n => n.inverted && side_of_nation(n.nation) === acting_side())
        if (stalled.length) {
          view.prompt += ` · ${stalled.length} 艘舰艇翻面中，本回合不能换港（21.34）`
          view.naval_stalled = stalled.map(n => ({
            id: n.id, nation: n.nation, cf: n.cf,
            note: naval_inversion_note(n),
          }))
        }
      }
    }
  }

  if (game.counterair) {
    const K = game.counterair
    const decider = K.stage === "attacker" ? K.side : (K.side === "AX" ? "AW" : "AX")
    view.counterair = {
      hex: K.hex, round: K.round, stage: K.stage,
      attLeft: counterair_alive(K.attUnits).reduce((n, a) => n + counterair_committed(a, K), 0),
      attCommitted: K.attCommitted || 0,
      /* 18.52：逐轮战果明细（供前端展示「部分驱散」等）。 */
      rounds: (K.log || []).slice(-8),
      defLeft: counterair_defenders(K.hex, K.side).reduce((n, a) => n + (a.cf || 0), 0) + Math.max(0, K.carrierSq || 0),
      defCarrier: Math.max(0, K.carrierSq || 0),
      took: K.stage === "attacker" ? "attacker" : "defender",
      decider,
      deciderLabel: decider === "AX" ? "轴心" : "盟军",
      canDecide: current === "Solo" || !current || String(current).toLowerCase().includes("solo") ||
        decider === (String(current).toLowerCase().includes("allied") || String(current).toLowerCase().includes("aw") ? "AW" : "AX"),
    }
  }
  view.ruleset = game.ruleset || "awaw"
  if (is_a3r()) {
    view.sr_remaining = Object.fromEntries(["de", "it", "fr", "ru", "uk", "us"].map(n => [n, sr_remaining(n)]))
    view.prompt = "[A3R 测试原型：兵力/回合待适配] " + view.prompt
  }
  if (game.foreign) {
    if (view.actions && game.foreign.open && game.state === "move" && game.segment === "air") war_view()
    if (view.war_plan) view.war_plan.names = declarations.names
    if (game.foreign.last.length) view.war_report = { rows:game.foreign.last,names:declarations.names }
  }
  if (foundation()) {
    view.prompt = "[AWAW 基础版] " + view.prompt
    if (view.actions) {
      if (airbase_placement_open())
        for (const n of Object.keys(AIRBASE_STOCK)) if (airbase_targets(n).length) gen_action("place_airbase", n)
      if (view.actions.select_pool_unit) view.actions.select_pool_unit = view.actions.select_pool_unit.filter(id => !game.ground_boxes?.[parse_unit_id(id)])
      if (view.actions.select_air_pool) view.actions.select_air_pool = view.actions.select_air_pool.filter(id => !game.air[find_air(id)]?.box)
      if (deployment_rules() && game.state === "setup_destination" && view.actions.deploy) {
        const ent = find_placed_entity(game.place_sel)
        const u = ent?.kind === "unit" ? ent.ref : game.pool_sel
        if (u >= 0) view.actions.deploy = view.actions.deploy.filter(x => ground_region_allowed(u, Number(x)))
      }
      if (["naval_destination", "patrol_destination"].includes(game.state) && game.naval_sel) {
        const ship = game.naval.find(n => n.id === game.naval_sel)
        if (ship && !game.diplomacy.belligerents.includes(ship.nation)) {
          delete view.actions.plan_patrol
          delete view.actions.patrol
        }
      }
      for (const verb of ["rebuild_unit", "rebuild_air"]) if (view.actions[verb])
        view.actions[verb] = view.actions[verb].filter(id => {
          if (verb === "rebuild_unit") {
            const u = parse_unit_id(id)
            if (construction_rules() && unit_nation[u] === "pl") return polish_rebuild_targets(u).length > 0
            return game.gavail[u] && can_pay(unit_nation[u], rebuild_cost(u))
          }
          const a = game.air[find_air(id)]
          return a && can_pay(a.nation, air_rebuild_cost(a))
        })
      // 海军建造改由船坞港建造点与船坞图行/列约束（27.724/27.7251），
      // 不再整体屏蔽；SUB/ASW/运输船等直落型同样要吃一个建造点。
      if (view.actions.build_air) view.actions.build_air = view.actions.build_air.filter(arg => {
        const [nation, code] = arg.split(":")
        return RS08_NATIONS[nation]?.air.some(a => a.code === code)
      })
    }
  }
  return view
}

exports.action = function (state, current, action, arg) {
  if (state.awaw_version && state.awaw_version !== awaw.VERSION) throw new Error("Unsupported AWAW save version")
  game = state
  invalidate_unit_index()
  if (current !== game.active || game.state === 'game_over') return state
  if (foundation() || game.state === "naval_combat") {
    const offered = exports.view(state, current).actions?.[action]
    if (Array.isArray(offered) ? !offered.includes(arg) : offered !== 1) return state
  }
  if (game.foreign && action === "war_order") {
    war_order(arg)
    return game
  }
  if (game.foreign?.open && game.state === "move" && action !== "undo") game.foreign.open = false
  if (game.state === "move" && action !== "undo") {
    if (action === "place_airbase" && airbase_placement_open() && airbase_targets(arg).length) {
      game.airbase_pending = { nation: arg, state: game.state }
      game.state = "airbase_destination"
      return game
    }
    if (game.sequence && !segment_actions[game.segment].includes(action)) return state
    if (!game.sequence && ["finish_air", "finish_naval", "finish_construction"].includes(action)) return state
  }
  game.flash = ""            /* 一次性提示：本轮动作若被拒会重新写 flash */
  let S = states[game.state]
  if (action === "place_airbase" && airbase_placement_open() && airbase_targets(arg).length) {
    game.airbase_pending = { nation: arg, state: game.state }
    game.state = "airbase_destination"
    return game
  }
  const sharedFinish = game.allied_phases && [AW, AS].includes(game.phasing) &&
    ["finish_air", "finish_naval", "end_movement", "finish_movement", "end_combat", "finish_construction",
      "finish_ground_redeployment", "finish_nr", "finish_sr"].includes(action)
  const previousSide = game.phasing
  if (S && action in S) {
    S[action](arg, current)
    if (sharedFinish && game.phasing !== previousSide) clear_undo()
  } else {
    if (action === 'undo' && game.undo && game.undo.length > 0)
      pop_undo()
    else
      throw new Error("Invalid action: " + action)
  }
  return game
}

// ============================================================
// 日志
// ============================================================

function log_br() {
  if (game.log.length > 0 && game.log[game.log.length-1] !== "")
    game.log.push("")
}

function log(msg) {
  game.log.push(msg)
}

function log_h1(msg) {
  log_br()
  log(".h1 " + msg)
  log_br()
}

function log_h3(msg) {
  log_br()
  log(".h3 " + msg)
  log_br()
}

// ============================================================
// 公共模板
// ============================================================

function gen_action(action, argument) {
  if (argument !== undefined) {
    if (!(action in view.actions)) {
      view.actions[action] = [ argument ]
    } else {
      set_add(view.actions[action], argument)
    }
  } else {
    view.actions[action] = 1
  }
}

function gen_action_unit(u) {
  gen_action('select_unit', unit_id(u))
}

function gen_action_hex(x) {
  gen_action('move', hex_to_id(x))
}

// 28.2/28.4：目前可追踪陆路补给的己方陆军进行战术重部署。
function redeploy_corridor() {
  const supply = game.post_combat_supply ? Uint8Array.from(game.post_combat_supply) : trace_land_supply(acting_side())
  if (foundation()) for (const x of all_hexes)
    if (faction_of_side(side_of_nation(controller_of(x))) !== active_faction()) supply[x] = 0
  function block(x) {
    if (!x) return
    supply[x] = 0
    for (let d = 0; d < 6; d++) {
      const n = getNeighbor(x, d)
      if (n > 0) supply[n] = 0
    }
  }
  const enemy = enemy_faction(active_faction())
  for_each_unit_on_map(u => { if (unit_faction(u) === enemy) block(unit_hex(u)) })
  for (const pieces of [game.air, game.naval, game.airbases])
    for (const p of pieces || [])
      if (!p.dead && faction_of_side(side_of_nation(p.nation)) === enemy) block(p.hex)
  return supply
}

function can_redeploy(u, corridor) {
  return u >= 0 && !is_unit_dead(u) && unit_side(u) === acting_side() &&
    (game.state !== "final_tr" || game.sr_units.includes(u)) &&
    corridor[unit_hex(u)] && !unit_partisan[u] && !is_unit_starved(u) &&
    !game.redeployed.includes(u)
}

function redeploy_targets(u) {
  const corridor = redeploy_corridor()
  if (!can_redeploy(u, corridor)) return []
  if (foundation()) for (const x of all_hexes) if (!friendly_control(unit_nation[u], x)) corridor[x] = 0
  if (deployment_rules()) for (const x of all_hexes) if (!ground_region_allowed(u, x)) corridor[x] = 0
  const start = unit_hex(u)
  const budget = unit_move_factor(u)
  const cost = new Map([[start, 0]])
  const queue = [start]
  for (let i = 0; i < queue.length; i++) {
    const from = queue[i]
    for (let d = 0; d < 6; d++) {
      const to = getNeighbor(from, d)
      if (!corridor[to] || land_edge_blocked(from, to)) continue
      const total = cost.get(from) + hex_move_cost(to)
      if (total > budget || total >= (cost.get(to) ?? Infinity)) continue
      cost.set(to, total)
      queue.push(to)
    }
  }
  return Array.from(cost.keys()).filter(x => x !== start && hex_stack_count(x) < STACK_LIMIT).map(hex_to_id)
}

states.redeployment = {
  inactive: "redeployment",
  /* 同格编成调整随时可做；跨港调拨在重部署阶段按「源 TF 尚未调动」开放。 */
  split_ship(arg) { tf_split_ship(arg) },
  transfer_ship(arg) { tf_transfer_ship(arg) },
  split_factor(arg) { tf_split_factor(arg) },
  transfer_factor(arg) { tf_transfer_factor(arg) },
  prompt() {
    tf_reorg_actions()
    view.prompt = acting_side() + " 战术重部署：选择己方陆军，或完成本段"
    if (game.selected >= 0) {
      for (const x of redeploy_targets(game.selected)) gen_action("redeploy", x)
      gen_action("cancel_redeploy")
    } else {
      const corridor = redeploy_corridor()
      for_each_unit_on_map(u => { if (can_redeploy(u, corridor)) gen_action("select_redeploy", unit_id(u)) })
      gen_action(game.naval_nr ? "finish_ground_redeployment" : "end_redeployment")
    }
    if (game.undo.length) gen_action("undo")
  },
  select_redeploy(id) {
    const u = parse_unit_id(id)
    if (game.selected < 0 && can_redeploy(u, redeploy_corridor())) game.selected = u
  },
  cancel_redeploy() { game.selected = -1 },
  redeploy(id) {
    const u = game.selected
    if (!redeploy_targets(u).includes(String(id))) return
    push_undo()
    set_unit_hex(u, Number(id))
    game.redeployed.push(u)
    game.selected = -1
    log(unit_name[u] + " 战术重部署至 " + hex_name[Number(id)])
  },
  end_redeployment() {
    if (!game.naval_nr && game.selected < 0) end_player_turn()
  },
  finish_ground_redeployment() {
    if (!game.naval_nr || game.selected >= 0) return
    if (allied_stage_handoff()) return
    push_undo()
    game.state = "naval_redeployment"
    game.naval_sel = null
    game.nr_done = []
    log_h3("进入海军重部署阶段")
  },
}

function nr_ports() {
  const side = acting_side()
  const foe = enemy_faction(active_faction())
  const blocked = new Set()
  function mark(x) {
    if (!x) return
    blocked.add(x)
    for (let d = 0; d < 6; d++) {
      const n = getNeighbor(x, d)
      const edge = hexside_of(x, n)
      if (n > 0 && !edge?.pass?.includes("land") && edge?.terrain !== "strait") blocked.add(n)
    }
  }
  for_each_unit_on_map(u => { if (unit_faction(u) === foe) mark(unit_hex(u)) })
  for (const pieces of [game.air, game.airbases, game.naval])
    for (const p of pieces || [])
      if (!p.dead && faction_of_side(side_of_nation(p.nation)) === foe) mark(p.hex)
  return new Set(all_hexes.filter(x => hex_port[x] && !blocked.has(x) &&
    side_of_nation(controller_of(x)) === side))
}

function nr_eligible(ship, ports) {
  return ship && !ship.box && ports.has(ship.hex) && side_of_nation(ship.nation) === acting_side() &&
    friendly_control(ship.nation, ship.hex) &&
    (!game.a3r_naval_sr || ["dd", "ca"].includes(ship.code)) &&
    !game.nr_done.includes(ship.id)
}

function naval_sr_key(ship, dest) { return ship.nation + ":" + ship.hex + ":" + dest }
function naval_sr_cost(ship, dest) {
  if (game.sr_ledger) return srLedger.quote(game.sr_ledger, "naval", ship, dest, 9).cost
  const previous = game.naval_sr_groups[naval_sr_key(ship, dest)] || 0
  return Math.ceil((previous + ship.cf) / 9) - Math.ceil(previous / 9)
}

function nr_targets(ship, ports) {
  if (!nr_eligible(ship, ports)) return []
  if (game.a3r_naval_routes) {
    const reachable = profiles.navalSrReachable(ship.hex,
      x => Array.from({ length: 6 }, (_, d) => getNeighbor(x, d)).filter(n => n > 0 && is_map_hex(n)),
      // Suda Bay has a legacy data typo, 33 instead of Mediterranean front 3.
      x => hex_sea_front[x] === 33 ? 3 : hex_sea_front[x],
      (x, y) => sea_step(x, y))
    return [...ports].filter(x => x !== ship.hex && reachable.has(x) && game.post_combat_supply[x] === 2 &&
      naval_cf_in_hex(x) + ship.cf <= 36 && naval_sr_cost(ship, x) <= sr_remaining(ship.nation)).map(hex_to_id)
  }
  const relays = new Set(game.relay_ports)
  const best = new Map([[ship.hex, 0]])
  const queue = [ship.hex]
  // 每格记录自最近一次靠港后的最短航程；发现更短航段时重新扩展。
  for (let i = 0; i < queue.length; i++) {
    const from = queue[i]
    const distance = best.get(from) + 1
    if (distance > 20) continue
    for (let d = 0; d < 6; d++) {
      const to = getNeighbor(from, d)
      if (to <= 0 || !is_map_hex(to) || !sea_step(from, to)) continue
      const leg = ports.has(to) && relays.has(to) && game.post_combat_supply[to] ? 0 : distance
      if (leg >= (best.get(to) ?? Infinity)) continue
      best.set(to, leg)
      queue.push(to)
    }
  }
  return Array.from(ports).filter(x => friendly_control(ship.nation, x) && x !== ship.hex && best.has(x) &&
    (game.a3r_naval_sr ? game.post_combat_supply[x] === 2 : game.post_combat_supply[x]) &&
    naval_cf_in_hex(x) + ship.cf <= (game.a3r_naval_sr ? 36 : NAVAL_PORT_CAP) &&
    (!game.a3r_naval_sr || naval_sr_cost(ship, x) <= sr_remaining(ship.nation))).map(hex_to_id)
}

states.naval_redeployment = {
  inactive: "naval redeployment",
  /* 海军重部署阶段也能拆并 TF：同格随时，跨港要求源 TF 本阶段尚未调动。 */
  split_ship(arg) { tf_split_ship(arg) },
  transfer_ship(arg) { tf_transfer_ship(arg) },
  split_factor(arg) { tf_split_factor(arg) },
  transfer_factor(arg) { tf_transfer_factor(arg) },
  prompt() {
    tf_reorg_actions()
    const ports = nr_ports()
    const ship = game.naval.find(n => n.id === game.naval_sel)
    if (ship) {
      view.sel = ship.id
      view.prompt = ship.id + " 海军重部署：选择有补给的目的港（每段航程最多 20 格）"
      if (game.a3r_naval_routes) view.prompt = ship.id + " 海军 SR：距离不限，最多跨越一次战区边界；特殊海峡及拦截待校正"
      if (game.a3r_naval_sr) view.prompt += "；" + ship.nation + " 国家 SR 剩余 " + sr_remaining(ship.nation) + "，同起讫港每 9 舰队战力占 1 SR（路径/拦截待适配）"
      for (const x of nr_targets(ship, ports)) gen_action("redeploy", x)
      gen_action("cancel_redeploy")
    } else {
      view.prompt = acting_side() + " 海军重部署：选择港内舰艇，或完成本段"
      if (foundation() && acting_side() === AW && awawTransports.canRedeploy(game))
        for (let k = 0; k <= 5; k++)
          if (k !== game.awaw_transports.allocation) gen_action("redeploy_transports", String(k))
      for (const n of game.naval) if (nr_eligible(n, ports)) gen_action("select_redeploy", n.id)
      gen_action(game.strategic ? "finish_nr" : "end_redeployment")
    }
    if (game.undo.length) gen_action("undo")
  },
  select_redeploy(id) {
    const n = game.naval.find(n => n.id === id)
    if (!game.naval_sel && nr_eligible(n, nr_ports())) game.naval_sel = id
  },
  redeploy_transports(arg) {
    if (!foundation() || acting_side() !== AW || game.naval_sel || !awawTransports.canRedeploy(game) ||
        typeof arg !== "string" || !/^[0-5]$/.test(arg) || Number(arg) === game.awaw_transports.allocation) return
    push_undo()
    // Existing version-1 transport saves have had no cross-box action before
    // this feature: their unchanged current locations are the safe first snapshot.
    awawTransports.beginTurn(game)
    awawTransports.place(game, Number(arg))
    log(`运输船重部署：大西洋 ${15 + Number(arg)}，印度洋 ${10 - Number(arg)}；新位置从下个盟军回合起供运输任务使用。`)
  },
  cancel_redeploy() { game.naval_sel = null },
  redeploy(id) {
    const n = game.naval.find(n => n.id === game.naval_sel)
    if (!nr_targets(n, nr_ports()).includes(String(id))) return
    push_undo()
    log(n.id + " 海军重部署：" + hex_name[n.hex] + " → " + hex_name[Number(id)])
    if (game.a3r_naval_sr) {
      const cost = naval_sr_cost(n, Number(id))
      game.sr_used[n.nation] = (game.sr_used[n.nation] || 0) + cost
      if (game.sr_ledger) srLedger.record(game.sr_ledger, "naval", n, Number(id), 9)
      const key = naval_sr_key(n, Number(id))
      game.naval_sr_groups[key] = (game.naval_sr_groups[key] || 0) + n.cf
      log(n.nation + " 消耗 " + cost + " SR；剩余 " + sr_remaining(n.nation))
    }
    n.hex = Number(id)
    naval_note_redeploy(n)
    game.nr_done.push(n.id)
    game.naval_sel = null
  },
  end_redeployment() {
    if (!game.strategic && !game.naval_sel) end_player_turn()
  },
  finish_nr() {
    if (!game.strategic || game.naval_sel) return
    if (allied_stage_handoff()) return
    push_undo()
    game.state = "strategic_redeployment"
    game.sr_units = []
    if (is_a3r() && !game.a3r_naval_sr) {
      for (const n of ["de", "it", "fr", "ru", "uk", "us"])
        if (side_of_nation(n) === acting_side()) game.sr_used[n] = 0
    }
    if (game.sr_turn !== game.turn) {
      game.sr_turn = game.turn
      game.sr_sent = {}
      game.sr_received = {}
    }
    log_h3("进入陆军战略重部署")
  },
}

function sr_objective(x) {
  return !!(hex_red_city[x] || hex_brp[x])
}
function can_sr(u, corridor) {
  if (u < 0 || is_unit_dead(u) || unit_side(u) !== acting_side() || unit_partisan[u] ||
      is_unit_starved(u) || game.sr_units.includes(u)) return false
  const x = unit_hex(u)
  return corridor[x] && (is_a3r() ? sr_remaining(unit_nation[u]) > 0 : sr_objective(x) && (game.sr_sent[x] || 0) < 2)
}
function sr_targets(u) {
  const corridor = redeploy_corridor()
  if (!can_sr(u, corridor)) return []
  if (foundation()) for (const x of all_hexes) if (!friendly_control(unit_nation[u], x)) corridor[x] = 0
  if (deployment_rules()) for (const x of all_hexes) if (!ground_region_allowed(u, x)) corridor[x] = 0
  const start = unit_hex(u)
  const queue = [start]
  corridor[start] = 0
  for (let i = 0; i < queue.length; i++) {
    for (let d = 0; d < 6; d++) {
      const x = getNeighbor(queue[i], d)
      if (!corridor[x] || land_edge_blocked(queue[i], x)) continue
      corridor[x] = 0
      queue.push(x)
    }
  }
  return queue.filter(x => x !== start && (is_a3r() || sr_objective(x)) && hex_stack_count(x) < STACK_LIMIT &&
    (is_a3r() || (game.sr_received[x] || 0) < 2)).map(hex_to_id)
}
// Initial air SR implementation: controlled land routes only. Sea escort and
// eight-hex overseas airbase chains require the naval/territorial-control module.
function air_sr_cost(a, dest) {
  if (game.sr_ledger) return srLedger.quote(game.sr_ledger, "air", a, dest, 5).cost
  const n = game.air_sr_groups?.[a.nation + ":" + a.hex + ":" + dest] || 0
  return Math.ceil((n + a.cf) / 5) - Math.ceil(n / 5)
}
function air_sr_targets(a) {
  if (!game.a3r_air_sr || !a || a.dead || a.box || a.code !== "aaf" || (!game.a3r_air_links && a.cf !== 5) || !a.hex ||
      side_of_nation(a.nation) !== acting_side() || (!game.sr_ledger && game.air_sr_done.includes(a.id))) return []
  const faction = active_faction(), blocked = new Set()
  const block = x => { if (x > 0) { blocked.add(x); for (let d = 0; d < 6; d++) blocked.add(getNeighbor(x, d)) } }
  for_each_unit_on_map(u => { if (unit_faction(u) === enemy_faction(faction)) block(unit_hex(u)) })
  for (const list of [game.air, game.naval, game.airbases])
    for (const p of list || []) if (!p.dead && faction_of_side(side_of_nation(p.nation)) === enemy_faction(faction)) block(p.hex)
  if (blocked.has(a.hex)) return []
  const supply = game.post_combat_supply || Array.from(trace_land_supply(acting_side()))
  const land = x => {
    if (!is_ground_hex(x)) return false
    return faction_of_side(side_of_nation(setup_nation_of(x))) === faction && !has_enemy_unit(x, faction) ? true : null
  }
  const base = x => land(x) === true && hex_air_capacity(x) > 0 && !blocked.has(x)
  const supplied = x => base(x) && supply[x] === 2
  const neighbors = x => Array.from({ length: 6 }, (_, d) => getNeighbor(x, d)).filter(n => n > 0 && is_map_hex(n))
  const reached = profiles.airSrReachable(a.hex, neighbors, land,
    x => game.a3r_air_links && base(x), supplied, (x, y) => !land_edge_blocked(x, y))
  const targets = [...reached].filter(x => x !== a.hex && supplied(x) &&
    air_points_in_hex(x) + a.cf * air_ppcf(a.code, a.nation) <= hex_air_capacity(x, a.nation) &&
    (game.a3r_air_links ? air_sr_cost(a, x) : 1) <= sr_remaining(a.nation)).map(hex_to_id)
  return targets
}
states.strategic_redeployment = {
  inactive: "strategic redeployment",
  split_ship(arg) { tf_split_ship(arg) },
  transfer_ship(arg) { tf_transfer_ship(arg) },
  split_factor(arg) { tf_split_factor(arg) },
  transfer_factor(arg) { tf_transfer_factor(arg) },
  prompt() {
    tf_reorg_actions()
    view.prompt = acting_side() + " 战略重部署：选择目标城内陆军"
    if (is_a3r()) view.prompt = "A3R 陆空 SR：选择陆军或陆航（跨海每段最多八格）；国家剩余额度 " +
      ["de", "it", "fr", "ru", "uk", "us"].filter(n => side_of_nation(n) === acting_side())
        .map(n => n + " " + sr_remaining(n)).join("、")
    if (game.air_sel >= 0) {
      const a = game.air[game.air_sel]
      view.sel = a.id
      view.prompt = "空军 SR：选择完整补给基地；" + a.nation + " 剩余 " + sr_remaining(a.nation) + " SR；跨海需八格内完整补给基地，不含护送"
      for (const x of air_sr_targets(a)) gen_action("redeploy", x)
      gen_action("cancel_redeploy")
    } else if (game.selected >= 0) {
      const targets = sr_targets(game.selected)
      for (const x of targets) gen_action("redeploy", x)
      view.prompt = targets.length ? "目的地（剩余接收名额）：" +
        targets.map(x => hex_name[x] + "（" + (2 - (game.sr_received[x] || 0)) + "）").join("、") : "没有可达目的地"
      if (is_a3r()) view.prompt = unit_nation[game.selected] + " 国家 SR 剩余 " + sr_remaining(unit_nation[game.selected]) +
        (targets.length ? "；选择高亮目的地" : "；没有可达目的地")
      gen_action("cancel_redeploy")
    } else {
      const corridor = redeploy_corridor()
      for_each_unit_on_map(u => { if (can_sr(u, corridor)) gen_action("select_redeploy", unit_id(u)) })
      for (const a of game.air) if (air_sr_targets(a).length) gen_action("select_redeploy", a.id)
      gen_action("finish_sr")
    }
    if (game.undo.length) gen_action("undo")
  },
  select_redeploy(id) {
    if (game.air_sel >= 0 || game.selected >= 0) return
    const i = find_air(id)
    if (i >= 0) { if (air_sr_targets(game.air[i]).length) game.air_sel = i; return }
    const u = parse_unit_id(id)
    if (game.selected < 0 && can_sr(u, redeploy_corridor())) game.selected = u
  },
  cancel_redeploy() { game.selected = -1; game.air_sel = -1 },
  redeploy(id) {
    if (game.air_sel >= 0) {
      const a = game.air[game.air_sel]
      if (!air_sr_targets(a).includes(String(id))) return
      push_undo()
      const cost = game.a3r_air_links ? air_sr_cost(a, Number(id)) : 1
      if (game.a3r_air_links) {
        if (game.sr_ledger) srLedger.record(game.sr_ledger, "air", a, Number(id), 5)
        const key = a.nation + ":" + a.hex + ":" + Number(id)
        game.air_sr_groups[key] = (game.air_sr_groups[key] || 0) + a.cf
      }
      a.hex = Number(id)
      game.air_sr_done.push(a.id)
      game.sr_used[a.nation] = (game.sr_used[a.nation] || 0) + cost
      log(a.id + " 空军 SR 至 " + hex_name[a.hex] + "，消耗 " + cost + " SR")
      game.air_sel = -1
      return
    }
    const u = game.selected
    if (!sr_targets(u).includes(String(id))) return
    push_undo()
    const start = unit_hex(u), dest = Number(id)
    game.sr_sent[start] = (game.sr_sent[start] || 0) + 1
    game.sr_received[dest] = (game.sr_received[dest] || 0) + 1
    if (is_a3r()) game.sr_used[unit_nation[u]] = (game.sr_used[unit_nation[u]] || 0) + 1
    game.sr_units.push(u)
    set_unit_hex(u, dest)
    game.selected = -1
    log(unit_name[u] + " 战略重部署至 " + hex_name[dest])
  },
  finish_sr() {
    if (game.selected >= 0 || game.air_sel >= 0) return
    if (foundation()) {
      if (allied_stage_handoff()) return
      game.redeployed = []
      if (game.allied_context) for (const side of [AW, AS]) game.allied_context[side].redeployed = []
      game.state = "final_tr"
      clear_undo()
      return
    }
    if (allied_stage_handoff(true)) return
    if (is_a3r() || !game.sr_units.length) return end_player_turn()
    push_undo()
    game.redeployed = []
    game.state = "final_tr"
  },
}
states.final_tr = {
  ...states.redeployment,
  prompt() {
    states.redeployment.prompt()
    view.prompt = "追加战术重部署：本段仅限刚完成战略重部署的陆军"
    delete view.actions.finish_ground_redeployment
    if (game.selected < 0) gen_action("end_redeployment")
  },
  finish_ground_redeployment() {},
  end_redeployment() {
    if (game.selected >= 0) return
    if (foundation() && allied_stage_handoff(true)) return
    end_player_turn()
  },
}

states.minor_rebuild_place = {
  inactive: "波兰步兵重建",
  prompt() {
    view.pool_sel = unit_id(game.pool_sel)
    view.sel = view.pool_sel
    view.prompt = `波兰免费重建：${unit_name[game.pool_sel]}（${unit_attack[game.pool_sel]} 战力），本季剩余 ${2 - (game.minor_built.pl || 0)} 战力；请选择合法本国补给格`
    for (const x of polish_rebuild_targets(game.pool_sel)) gen_action("deploy", x)
    gen_action("cancel_deploy")
  },
  deploy(id) {
    const u = game.pool_sel
    if (!polish_rebuild_targets(u).includes(String(id))) return
    push_undo()
    game.units[u] = 0
    set_unit_hex(u, Number(id))
    game.minor_built.pl = (game.minor_built.pl || 0) + unit_attack[u]
    game.minor_build_log.push({ turn: game.turn, nation: "pl", unit: unit_id(u), factors: unit_attack[u], hex: Number(id), cost: 0 })
    log(`波兰 ${unit_name[u]} 免费重建于 ${hex_name[Number(id)]}；本季已用 ${game.minor_built.pl}/2 战力。`)
    game.pool_sel = -1
    game.state = "move"
  },
  cancel_deploy() { game.pool_sel = -1; game.state = "move" },
}

// §82.52–55. The responding seat places the existing counters, capital first.
const war_io = {
  pay:change_brp, log,
  events() { annualEvents.check(game,"declaration") },
  present(piece) {
    if (piece.kind === "ground") return !!unit_hex(piece.u) || is_unit_dead(piece.u)
    const list = piece.kind === "air" ? game.air : game.naval
    return list.some(u => u.nation === piece.nation && u.code === piece.code && u.hex)
  },
  targets(n,piece,first) {
    const capitals = declarations.capitals(n)
    return all_hexes.filter(x => {
      if (declarations.country(hex_nation[x]) !== n || !is_ground_hex(x)) return false
      if (units_in_hex(x).some(u => awaw.atWar(game.diplomacy,n,political_nation(unit_nation[u])))) return false
      if (piece.kind === "ground") return (!first || capitals.includes(x)) && hex_stack_count(x) < STACK_LIMIT
      if (piece.kind === "air") return hex_air_capacity(x) >= air_points_in_hex(x) + piece.cf * air_ppcf("aaf",piece.nation)
      return hex_port[x] && naval_cf_in_hex(x) + piece.cf <= NAVAL_PORT_CAP
    })
  },
  place(p,x) {
    if (p.kind === "ground") {
      game.gavail[p.u] = 1
      game.units[p.u] = x << UNIT_HEX_SHIFT
      invalidate_unit_index()
      return unit_id(p.u)
    }
    if (p.kind === "air") {
      const units = make_air_counters(p.code,p.nation,p.cf,x)
      game.air.push(...units)
      return units.map(a=>a.id)
    }
    const id = "N" + (++game.naval_seq)
    game.naval.push({ id,nation:p.nation,code:p.code,cf:p.cf,hex:x,moved:0 })
    return id
  },
  remove({piece:p,token}) {
    if (p.kind === "ground") {
      game.gavail[p.u] = 0
      game.units[p.u] = 0
      invalidate_unit_index()
    } else if (p.kind === "air") game.air = game.air.filter(a=>!token.includes(a.id))
    else game.naval = game.naval.filter(v=>v.id !== token)
  },
  clear(n) {
    for (let u = 0; u < unit_count; u++) if (declarations.country(unit_nation[u]) === n) {
      game.units[u] = 0
      game.gavail[u] = 0
    }
    invalidate_unit_index()
    game.air = game.air.filter(a=>declarations.country(a.nation)!==n)
    game.naval = game.naval.filter(v=>declarations.country(v.nation)!==n)
  },
  enemy(x,n) {
    return units_in_hex(x).some(u=>awaw.atWar(game.diplomacy,n,political_nation(unit_nation[u])))
  },
  evacuate() {
    for_each_unit_on_map(u=>{
      if (unit_nation[u]==="de" && hex_nation[unit_hex(u)]==="it") eliminate_unit(u,false)
    })
    for (const a of game.air) if (a.nation==="de" && hex_nation[a.hex]==="it") {
      a.dead=1
      a.hex=0
    }
    for (const v of game.naval) if (v.nation==="de" && hex_nation[v.hex]==="it") {
      v.hex=0
      v.dead=1
    }
  }
}
function war_view() {
  const v = declarations.view(game)
  for (const option of v.actions) gen_action("war_order",option)
  delete v.actions
  if (v.piece) v.places = game.foreign.pending.hexes.map(x=>({x,label:hex_name[x] + (hex_city_name[x] ? " · " + hex_city_name[x] : "")}))
  view.war_plan = v
}
states.declaration = {
  inactive:"宣战与小国部署",
  prompt() {
    war_view()
    view.prompt = view.war_plan.seat + " · 宣战与小国部署"
  }
}
function war_order(arg) {
  const origin = game.foreign.pending?.origin || game.phasing
  declarations.act(game,arg,war_io)
  const p = game.foreign.pending
  game.state = p ? "declaration" : "move"
  set_active_player(p?.seat || origin)
  clear_undo()
}

states.year_start_pending = {
  inactive: "年度结算",
  prompt() {
    if (!game.annual?.pending) {
      view.prompt = "旧存档缺少冬末快照，无法结转。请使用新建欧洲战役。"
      return
    }
    const draft = annual.view(game.annual)
    for (const arg of draft.actions) gen_action("year_order", arg)
    delete draft.actions
    view.year_start = draft
    view.prompt = draft.year + " 年度结算 · " + draft.s +
      (draft.step === "economy" ? " 核对冬末收入和增长用油" : " 分配科研点与外交点")
  },
  year_order(arg) {
    const next = annual.act(game, arg, change_brp)
    if (!next) return
    clear_undo()
    if (next !== "done") {
      set_active_player(next)
      return
    }
    log(game.year_start_pending + " 年度结算完成，春季增援入池。")
    delete game.year_start_pending
    goto_turn_start()
  },
}

function goto_game_over() {
  game.state = 'game_over'
  game.active = "None"
  clear_undo()              // 跨回合转场：撤回栈作废（与 goto_turn_start 同理）
  log_br()
  log("Game over.")
  return true
}

states.game_over = {
  inactive: "Game over",
  prompt() {
    view.prompt = "Game over"
  }
}

// ============================================================
// 集合操作
// ============================================================

function set_has(set, item) {
  let a = 0
  let b = set.length - 1
  while (a <= b) {
    let m = (a + b) >> 1
    let x = set[m]
    if (item < x)
      b = m - 1
    else if (item > x)
      a = m + 1
    else
      return true
  }
  return false
}

function set_toggle(set, item) {
  const i = set.indexOf(item)
  if (i >= 0) set.splice(i, 1)
  else set.push(item)
}

function set_add(set, item) {
  let a = 0
  let b = set.length - 1
  while (a <= b) {
    let m = (a + b) >> 1
    let x = set[m]
    if (item < x)
      b = m - 1
    else if (item > x)
      a = m + 1
    else
      return
  }
  array_insert(set, a, item)
}

function array_insert(array, index, item) {
  for (let i = array.length; i > index; i--)
    array[i] = array[i - 1]
  array[index] = item
}

function array_remove(array, index) {
  let n = array.length
  for (let i = index + 1; i < n; i++)
    array[i - 1] = array[i]
  array.length = n - 1
}

// ============================================================
// 撤销
// ============================================================

function push_undo() {
  let copy = {}
  for (let k in game) {
    let v = game[k]
    if (k === "undo") continue
    else if (k === "log") v = v.length
    else if (typeof v === "object" && v !== null) v = object_copy(v)
    copy[k] = v
  }
  game.undo.push(copy)
}

function pop_undo() {
  let save_log = game.log
  let save_undo = game.undo
  game = save_undo.pop()
  save_log.length = game.log
  game.log = save_log
  game.undo = save_undo
  invalidate_unit_index()
}

function object_copy(original) {
  if (Array.isArray(original)) {
    let n = original.length
    let copy = new Array(n)
    for (let i = 0; i < n; i++) {
      let v = original[i]
      if (typeof v === "object" && v !== null)
        copy[i] = object_copy(v)
      else
        copy[i] = v
    }
    return copy
  } else {
    let copy = {}
    for (let i in original) {
      let v = original[i]
      if (typeof v === "object" && v !== null)
        copy[i] = object_copy(v)
      else
        copy[i] = v
    }
    return copy
  }
}

// ============================================================
// 随机数
// ============================================================

function random(range) {
  return (game.seed = game.seed * 200105 % 34359738337) % range
}

function roll_die() {
  clear_undo()          // RTT 约定：掷骰后撤回会破坏重放确定性 → 立即锁撤回（同 RID）
  return random(6) + 1
}

function clear_undo() {
  if (game.undo && game.undo.length > 0)
    game.undo = []
}
