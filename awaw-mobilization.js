"use strict"
// §36.11A / 36.21A. v1 存档只结算经济，v2 在进入空军阶段前确认编成。
const D = require("./data")
const { cost } = require("./awaw-foundation")
exports.initial = () => ({ version: 2, events: {} })
exports.specs = { it: { side: "AX", brp: 10, forcePool: 8 }, uk: { side: "AW", brp: 10, forcePool: 16 } }
exports.due = (game, side) => [1, 2].includes(game.awaw_mobilization?.version) && game.turn === 0 ?
  Object.keys(exports.specs).filter(n => exports.specs[n].side === side && !game.awaw_mobilization.events[n]) : []
exports.summary = game => [1, 2].includes(game.awaw_mobilization?.version) ? Object.entries(exports.specs).map(([nation, spec]) => ({
  nation, applied: !!game.awaw_mobilization.events[nation], base: game.national_brp_base[nation],
  balance: game.national_brp[nation], forcePool: spec.forcePool,
  legacy: game.awaw_mobilization.version === 1,
  orders: game.awaw_mobilization.events[nation]?.orders,
})) : undefined

// §36.32、36.341D、36.35 经典欧洲 1939 秋。每行代表一种规格，数量按枚或战力计算。
const delay = { inf: 2, mech: 4, aaf: 4, nas: 4, tank: 6 }
const names = { inf: "步兵", mech: "机械化步兵", tank: "装甲", aaf: "陆航 AAF", nas: "海航 NAS" }

function options(g, nation) {
  const reserved = new Set(g.opening_inventory.ground.map(e => e.unit))
  const ground = new Map()
  for (let u = 0; u < D.unit_nation.length; ++u) {
    if (D.unit_nation[u] !== nation || g.gavail[u] || g.units[u] || reserved.has(u) || g.ground_boxes?.[u]) continue
    const code = D.unit_type[u], cf = D.unit_attack[u], speed = D.unit_speed[u]
    if (!["inf", "mech", "tank"].includes(code) || D.unit_partisan[u]) continue
    if (code === "tank" && !(speed === 5 && (cf === 2 || nation === "uk" && cf === 4))) continue
    if (code === "mech" && !(nation === "uk" && cf === 3 && speed === 4)) continue
    const key = code + cf + "-" + speed
    if (!ground.has(key)) ground.set(key, { key, code, cf, label: cf + "-" + speed + " " + names[code], units: [] })
    ground.get(key).units.push(u)
  }
  const rows = [...ground.values()]
  // §36.32C 英国可各增编一枚 4-5 和 2-5，意大利仅一枚 2-5。
  for (const row of rows) row.max = row.code === "inf" ? row.units.length : 1
  for (const code of ["aaf", "nas"]) {
    rows.push({ key: code, code, cf: 1, label: names[code], max: code === "aaf" ? 5 : exports.specs[nation].forcePool })
  }
  return rows.map(row => ({ ...row, price: cost(row.code, row.cf), release_turn: g.turn + delay[row.code] }))
}

exports.begin = (g, nation) => {
  const m = g.awaw_mobilization
  if (m.version === 1) {
    m.events[nation].forcePoolUnimplemented = exports.specs[nation].forcePool
    return
  }
  m.pending = { nation, revision: 0, counts: {} }
}

exports.plan = g => {
  const p = g.awaw_mobilization.pending
  const rows = options(g, p.nation)
  const budget = exports.specs[p.nation].forcePool
  let remaining = budget
  for (const row of rows) {
    row.count = p.counts[row.key] || 0
    remaining -= row.count * row.price
  }
  const ticket = [g.turn, p.nation, p.revision].join(":")
  for (const row of rows)
    row.max = Math.min(row.max, row.count + Math.floor(remaining / row.price))
  return { nation: p.nation, budget, remaining, rows, ticket }
}

exports.set = (g, arg) => {
  const p = g.awaw_mobilization.pending
  const [, , , key, count] = arg.split(":")
  if (key === "reset") p.counts = {}
  else p.counts[key] = Number(count)
  p.revision++
}

exports.commit = g => {
  const m = g.awaw_mobilization
  const { nation, remaining, rows } = exports.plan(g)
  if (remaining || rows.some(r => r.count < 0 || r.count > r.max)) return false
  const orders = []
  for (const { label, code, units, release_turn, count, price } of rows) {
    if (!count) continue
    const order = { label, code, release_turn, count, cost: price * count }
    if (units) {
      order.units = units.slice(0, count)
      for (const unit of order.units)
        g.opening_inventory.ground.push({ unit, release_turn, source: "mobilization" })
    } else {
      g.opening_inventory.air.push({ nation, code, cf: count, release_turn, source: "mobilization" })
    }
    orders.push(order)
  }
  m.events[nation].orders = orders
  delete m.pending
  return true
}
