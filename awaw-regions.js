"use strict"
// §§35.64–73, 37.4, 38.2. Map control, income and construction have different clocks.
const D = require("./data")
const A = require("./awaw-foundation")
const cities = new Map(D.all_hexes.filter(x => D.hex_city_name[x]).map(x => [D.hex_city_name[x], x]))
cities.set("Luxembourg", 723)
const ics = ["Moscow", "Leningrad", "Stalingrad", "Kharkov", "Dnepropetrovsk", "Rostov", "Gorki"]
const colonies = { uk: ["Cairo", "Jerusalem"], it: ["Tirane", "Tripoli"], fr: ["Algiers", "Damascus", "Rabat", "Tunis"] }
const keyAreas = {
  de: { Berlin: 50, Essen: 25, Cologne: 25, Leipzig: 25, Breslau: 25 },
  uk: { London: 30, Manchester: 15, Birmingham: 15 },
  fr: { Paris: 20, Marseille: 10, Lyon: 10 },
  it: { Rome: 20, Milan: 10, Genoa: 10 }
}

exports.cities = cities
exports.ics = ics
const sites = []
function site(label, home, kind, value) {
  const x = cities.get(label)
  if (x == null) throw Error("Missing site " + label)
  sites.push({ x, label, home, kind, value })
}
for (const [n, row] of Object.entries(keyAreas))
  for (const [label, v] of Object.entries(row)) site(label, n, "key", v)
for (const [n, row] of Object.entries(colonies))
  for (const label of row) site(label, n, "colony", 5)
for (const label of ics) site(label, "ru", "ic", 10)
for (const x of D.all_hexes) {
  if (!(D.hex_brp[x] > 0) || sites.some(r => r.x === x)) continue
  site(x === 723 ? "Luxembourg" : D.hex_city_name[x], x === 723 ? "lu" :
    D.hex_nation[x] === "po" ? "pl" : D.hex_nation[x], "minor", Number(D.hex_brp[x]))
}
const axis = n => A.side(n) === "AX"
const team = n => axis(n) ? "AX" : "AW"
const economic = r => r.kind === "key" || r.kind === "ic"
exports.initial = () => ({
  paid: Object.fromEntries(sites.filter(r => r.kind !== "minor").map(r => [r.x,r.home])),
  since: {}, values:{}, journal: [], processed: {}, pending: [], diplomatic: {}
})

function claim(g, r) {
  const n = g.control[r.x]
  if (r.kind !== "minor") return !n || A.side(n) === A.side(r.home) ? r.home : n
  const status = g.annual.minors?.[r.home]
  if (!n || n === r.home) return status?.power || null
  // §83.31A: Madrid alone governs Spanish income, Tangier also matters for conquest.
  if (n === status?.power || A.atWar(g.diplomacy,n,r.home) ||
    (status && A.atWar(g.diplomacy,n,status.power)) || g.annual.regions?.since[r.x]?.power === n ||
    g.annual.regions?.paid[r.x] === n || g.control_events?.some(e => e.hex === r.x && e.to === n && A.atWar(g.diplomacy,n,e.from))) return n
  return null
}
// §83.32 also protects a conquest first made in the Axis winter combat phase.
exports.endAxisWinter = g => {
  const state = g.annual.regions
  const winter = {}
  if (!state) return { ...g.control }
  for (const r of sites) {
    const n = claim(g,r)
    if (axis(n) && (state.paid[r.x] === n ||
      (r.kind === "minor" && state.since[r.x]?.power === n && state.since[r.x].turn === g.turn)))
      winter[r.x] = n
  }
  return winter
}
function value(g, r, n) {
  const status = r.kind === "minor" && g.annual.minors?.[r.home]
  if (status && status.power === n) return status.value ?? r.value
  if (r.kind === "key" && r.home === "de" && n !== "de") return 0
  return r.value
}
function updateLimits(g) {
  const basis = {}
  for (const n of Object.keys(A.opening)) basis[n] = { loss: 0, ic: 0 }
  for (const r of sites) {
    if (r.kind === "key" && claim(g,r) !== r.home) basis[r.home].loss += r.value
    if (r.kind === "ic" && claim(g,r) === "ru") basis.ru.ic += r.value
  }
  g.annual.limitBasis = basis
}

exports.settle = (g, season, phase, pay) => {
  const a = g.annual, state = a?.regions
  if (!state) return []
  const player = g.phasing === "AX" ? "AX" : "AW"
  const stamp = [g.turn, player, phase].join(":")
  if (state.processed[stamp]) return []
  state.processed[stamp] = true
  const entries = {}
  const rates = { Spring:4, Summer:3, Fall:2, Winter:1 }
  const change = (r, n, amount, cause) => {
    if (!amount) return
    const list = entries[n] ||= []
    list.push({ x:r.x, label:r.label, amount, cause })
  }
  // §64.41, §85.49. A surviving Poland joins Britain in its opening Allied turn.
  if (!g.turn && player === "AW" && phase === "start" && !claim(g, sites.find(r => r.home === "pl")))
    a.minors.pl = { power:"uk", kind:"minor_ally", value:20 }
  for (const r of sites) {
    const x = r.x, held = state.paid[x], now = claim(g,r)
    const status = r.kind === "minor" && a.minors[r.home]
    const old = state.values[x] ?? (held ? r.value : 0)
    const due = now ? value(g,r,now) : 0
    if (now && (!A.opening[now] || !Number.isFinite(due) || due < 0)) continue
    if (phase === "start") {
      state.diplomatic ||= {}
      const activation = status && status.power === now
      const former = state.diplomatic[x]
      if (activation && held && held !== now && former === held && !state.since[x]) {
        change(r,held,-old,"外交退出")
        change(r,now,due,"小国关系")
        state.paid[x] = now
      } else if (activation && (!held || held === now) && !state.since[x]) {
        change(r, now, due - old, "小国关系")
        state.paid[x] = now
      } else if (r.kind === "minor" && !now && held && former === held && !g.control[x]) {
        change(r, held, -old, "外交退出")
        delete state.paid[x]
      } else if (!held && now && team(now) === player && state.since[x]?.power === now && state.since[x].turn < g.turn) {
        change(r, now, due, "保有地区")
        state.paid[x] = now
      }
      if (activation) state.diplomatic[x] = now
      else delete state.diplomatic[x]
    } else {
      if (now !== held && held && (team(held) === player || (economic(r) && held === r.home))) {
        change(r, held, -old, economic(r) && held === r.home ? "原属地失守" : "未能夺回")
        delete state.paid[x]
        if (now && team(held) === team(now)) {
          change(r, now, due, "盟国收回")
          state.paid[x] = now
        }
      }
      if (now && state.paid[x] !== now) {
        if (state.since[x]?.power !== now) state.since[x] = { power:now, turn:g.turn }
      } else delete state.since[x]
    }
    if (state.paid[x] === now && now) {
      state.values[x] = due
      delete state.since[x]
    } else if (!state.paid[x]) delete state.values[x]
  }
  if (phase === "combat") updateLimits(g)
  state.pending = sites.filter(r => state.since[r.x]).map(r => ({
    label:r.label, previous:state.paid[r.x], controller:claim(g,r), turn:state.since[r.x].turn
  }))
  const rows = []
  for (const [nation, items] of Object.entries(entries)) {
    const face = items.reduce((n,r) => n + r.amount, 0)
    const delta = Math.sign(face) * Math.floor(Math.abs(face) * rates[season] / 4)
    if (delta) pay(nation, delta, "area_" + phase)
    const row = { turn:g.turn, player, phase, season, nation, items, face, delta,
      transaction:delta ? g.transaction_seq : null }
    state.journal.push(row)
    rows.push(row)
  }
  return rows
}

exports.winter = (g, areas, issues) => {
  const state = g.annual.regions
  const rights = []
  for (const r of sites) {
    const now = claim(g,r), prior = state?.paid[r.x]
    if (!now && !prior) continue
    const winter = g.annual.winterAxis?.[r.x]
    const contested = axis(winter) && now && !axis(now) &&
      (winter === prior || (r.kind === "minor" && state?.since[r.x]?.turn === g.turn)) &&
      (winter !== r.home || r.kind === "colony")
    const n = contested ? winter : now
    const amount = n && value(g,r,n)
    const status = g.annual.minors?.[r.home]
    const kind = r.kind === "minor" ? (status?.power === n ? status.kind : "conquest") : r.kind
    rights.push({ x:r.x, label:r.label, previous:prior || null, controller:now, recipient:n,
      contested:!!contested, amount })
    if (!n) continue
    if (!areas[n] || !Number.isFinite(amount) || amount < 0) {
      issues.push("无法核对地区收益 " + r.label)
      continue
    }
    if (r.kind === "key") {
      if (now !== r.home) areas[r.home].push({ label:r.label, kind:"lost", value:-r.value })
      if (n === r.home || !amount) continue
    }
    areas[n].push({ label:r.label, kind, value:amount })
  }
  return rights
}
exports.commit = (g, rights) => {
  const state = g.annual.regions
  if (!state) return
  state.paid = {}
  state.values = {}
  for (const row of rights) {
    if (row.recipient) {
      state.paid[row.x] = row.recipient
      state.values[row.x] = row.amount
    }
    if (!row.contested) delete state.since[row.x]
    else state.since[row.x] = { power:row.controller, turn:g.turn - 1 }
  }
  state.pending = state.pending.filter(e => rights.some(r => r.contested && r.label === e.label))
}
