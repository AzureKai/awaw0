"use strict"
// Classic Europe. §35.13, §§35.2–5. All calculations use the previous winter.
const D = require("./data")
const A = require("./awaw-foundation")
const powers = Object.keys(A.opening)
const seats = ["AX", "AW", "AS"]
const side = A.side
const regions = require("./awaw-regions")
const { cities } = regions
const events = require("./awaw-year-events")
const byPower = fn => Object.fromEntries(powers.map(n => [n, fn(n)]))
const bySeat = fn => Object.fromEntries(seats.map(s => [s, fn(s)]))
const sum = a => a.reduce((v, n) => v + n, 0)
const war = (g, a, b) => A.atWar(g.diplomacy, a, b)
const occupied = (g, city) => g.control[cities.get(city)]
exports.initial = () => ({ version: 1, history: {}, regions: regions.initial(), events: events.initial(), minors: {}, oilFifths: { AX: 50, AW: 30, AS: 30 } })

// Diplomacy pp. 12–14. Baseline turn and war status modifiers. §49.851 effective USAT never changes actual USAT.
exports.start = (g, roll) => {
  const a = g.annual
  if (!a || a.version !== 1) return
  if (g.phasing === "AX" && a.turn !== g.turn) {
    const ongoing = (n, enemy) => war(g,n,enemy) && ![...(g.declarations || []), ...(g.diplomacy.declarations || [])].some(
      e => e.turn === g.turn && [e.by,e.target].includes(n) && [e.by,e.target].includes(enemy))
    const enemies = ["uk","fr","ru","us"].filter(n =>
      !g.diplomacy.surrendered?.includes(n) && (ongoing(n,"de") || ongoing(n,"it")))
    const step = 1 + (g.turn === 0 ? 0 : Math.max(1, 3 - enemies.length))
    if (a.events) events.base(g,step)
    else {
      g.tension.RGT += step
      g.tension.USAT += step
    }
    a.turn = g.turn
  }
  events.check(g, "start")
  if (g.phasing === "AW" && a.effective?.turn !== g.turn) {
    const die = roll()
    a.effective = { turn: g.turn, die, USAT: g.tension.USAT + [-2,-1,0,0,1,2][die - 1] }
  }
}

function geography(g, year, issues) {
  const areas = byPower(() => [])
  const rights = regions.winter(g, areas, issues)
  areas.uk.push({ label: "亚洲殖民地", kind: "colony", value: year <= 1941 ? 40 : 10 })
  if (year <= 1941) areas.us.push({ label: "菲律宾", kind: "associate", value: 10 })
  return { areas, rights }
}

// Diplomacy p.1. Control-dependent DPs use winter control rather than BRP ownership.
function diplomacy(g, control) {
  const owns = (s, name) => side(control[cities.get(name)]) === s
  const count = (s, names) => names.split(" ").filter(name => owns(s, name.replace("_", " "))).length
  const axis = names => count("AX", names)
  const allied = names => count("AW", names) + count("AS", names)
  const group = (s, names) => Number(count(s, names) === names.split(" ").length)
  const points = byPower(n => g.annual.dpEvents?.[n] || 0)
  points.de += 2 * axis("Paris") + axis("London Warsaw Moscow Leningrad Stalingrad Grozny Madrid") +
    group("AX","Brussels The_Hague Luxembourg") + group("AX","Copenhagen Oslo") +
    group("AX","Budapest Bucharest Sofia") + group("AX","Riga Helsinki Stockholm") +
    Number(occupied(g,"Belgrade") === "de") - 2 * allied("Berlin") - allied("Breslau Essen Cologne Leipzig")
  points.it += axis("Malta Gibraltar Baghdad Athens") + Number(axis("Alexandria Suez") > 0) +
    Number(occupied(g,"Belgrade") === "it") - 2 * allied("Rome") - allied("Genoa Milan")
  points.fr += count("AW","Brussels") - axis("Marseille Lyon")
  points.uk += count("AW","Athens Belgrade Madrid Oslo Warsaw") + group("AW","Antwerp Brussels The_Hague Luxembourg") -
    2 * axis("London") - axis("Birmingham Manchester Baghdad Gibraltar") - Number(axis("Alexandria Suez") > 0)
  points.ru += count("AS","Helsinki Riga Stockholm Copenhagen Budapest Bucharest Sofia Belgrade Athens") +
    2 * count("AS","Warsaw") - 2 * axis("Moscow") - axis("Leningrad Stalingrad Grozny")
  for (const x of D.all_hexes) {
    if (!D.hex_red_city[x] && !D.hex_capital[x]) continue
    if (["de","it"].includes(D.hex_nation[x]) && side(control[x]) === "AW") points.uk++
    if (D.hex_nation[x] === "de" && side(control[x]) === "AS") points.ru++
  }
  return points
}

exports.rate = (n, snap) => {
  if (n === "ru") return snap.germanWar ? 50 : Math.max(0, Math.min(50, snap.RGT))
  if (n === "us") return Math.max(0, Math.min(50, snap.USAT))
  return Math.min({ de: 50, uk: 40, fr: 30, it: 20 }[n], Math.max(10, (snap.year - 1939) * 10))
}

exports.calculate = (n, snap, oil) => {
  const { balance, base, unbuilt, neutral, areas, dpControl } = snap.powers[n]
  const rate = exports.rate(n, snap)
  const deduction = neutral ? unbuilt : 0
  const growthBase = Math.max(0, balance - deduction)
  const raw = Math.floor(growthBase * rate / 100)
  const loss = -sum(areas.filter(a => a.kind === "lost").map(a => a.value))
  const income = sum(areas.map(a => a.value))
  const ceiling = n === "de" ? Math.max(0, 150 + Math.floor((income + loss) / 2) - base) : raw
  const possible = Math.min(raw, ceiling)
  const growth = Math.min(possible, oil * 5)
  const used = Math.ceil(growth / 5)
  const floor = n === "uk" ? 40 : 0
  const deficit = Math.max(0, -balance)
  const reduction = Math.min(Math.max(0, base - floor), Math.ceil(deficit * rate / 100))
  const nextBase = base + growth - reduction
  const total = nextBase + income - (deficit - reduction)
  const ic = n === "ru" ? sum(areas.filter(a => a.kind === "ic").map(a => a.value)) : 0
  const limit = Math.floor((Math.max(floor, nextBase - loss) + ic) / 3)
  const us = Math.max(0, Math.min(5, Math.floor(snap.USAT / 10)))
  const rpBase = n === "us" ? (snap.americanWar ? 5 : us) +
    (snap.year >= 1943 ? 5 : snap.year === 1942 ? 3 : snap.year === 1941 ? 1 : 0) :
    { de: 8, it: 2, uk: 6, fr: 3, ru: 6 }[n]
  const dpBase = n === "us" ? us + Math.min(5, Math.max(0, snap.year - 1941)) :
    { de: 3, it: 2, uk: 3, fr: 2, ru: 3 }[n]
  const conquered = ["fr","it"].includes(n) && snap.surrendered?.includes(n)
  const rp = conquered ? 0 : rpBase + Math.floor(Math.max(0, total) / 50) + Math.floor(growth / 25)
  const dp = Math.max(0, dpBase + Math.floor(Math.max(0, total) / 100) + dpControl)
  return { n, balance, base, deduction, growthBase, rate, raw, possible, growth, used,
    reduction, carried: deficit - reduction, nextBase, areas, income, total, loss, ic, limit, rp, dp, dpControl }
}

exports.freeze = (g, year, unbuilt, control) => {
  const a = g.annual, issues = []
  const { areas, rights } = geography(g, year, issues)
  const dp = diplomacy(g, control)
  const germanWar = war(g, "de", "ru")
  const tracked = a.events ? { ...a.events.tracked } : { AX: germanWar || g.tension.RGT >= 45, AW: !!a.franceFell,
    AS: ["Maikop", "Grozny", "Baku"].some(city => side(occupied(g, city)) === "AX") }
  const oil = bySeat(s => tracked[s] ? a.oilFifths?.[s] : s === "AX" ? 50 : 30)
  for (const s of seats) if (!Number.isInteger(oil[s]) || oil[s] < 0) issues.push(s + " 缺少冬末储油")
  if (a.effective?.turn !== g.turn || !Number.isFinite(a.effective?.USAT)) issues.push("缺少冬末有效美轴张力")
  if (!Number.isFinite(g.tension.RGT)) issues.push("缺少冬末苏德张力")
  if (!Number.isFinite(g.tension.USAT)) issues.push("缺少冬末实际美轴张力")
  const snap = {
    year, rights, modifiers: a.events?.log.filter(e => e.turn > (a.history[year-1]?.snapshot.turn ?? -1)),
    surrendered: [...(g.diplomacy.surrendered || [])], cap: a.events?.cap, turn: g.turn, RGT: g.tension.RGT, USAT: a.effective?.USAT, die: a.effective?.die,
    actual: g.tension.USAT, germanWar, americanWar: war(g,"us","de"), oil, tracked,
    control: { ...g.control }, wars: g.diplomacy.wars.map(pair => pair.slice()),
    powers: byPower(n => {
      const base = g.national_brp_base[n], balance = g.national_brp[n]
      if (![base, balance, unbuilt[n], ...areas[n].map(r => r.value)].every(Number.isFinite)) issues.push(n + " 账户或库存不完整")
      return { balance, base, unbuilt: unbuilt[n], neutral: !g.diplomacy.belligerents.includes(n), areas: areas[n], dpControl: dp[n] }
    })
  }
  a.pending = { snap, issues, revision: 0, step: "economy", seat: 0, use: {}, orders: bySeat(() => ({})) }
}

function rowsFor(p, seat) {
  const s = seats[seat]
  let left = p.snap.oil[s]
  const rows = []
  for (const n of powers.filter(n => side(n) === s)) {
    const r = exports.calculate(n, p.snap, Math.min(left, p.use[n] ?? left))
    rows.push(r)
    left -= r.used
  }
  return rows
}

// §§41.31, 41.61–63, 49.31–36. The pool belongs to the faction.
const research = [
  ["air","航空基础"], ["air","空军国籍"], ["air","航程",1939,"AX AW AS",true],
  ["naval","海军基础",1939,"AX AW"], ["naval","海军国籍",1939,"AX AW"], ["naval","反潜",1940,"AW",true],
  ["naval","鱼雷",1940,"AX"], ["naval","鱼雷",1943,"AW"],
  ["military","军事基础"], ["military","战斗训练"],
  ["intelligence","情报基础"], ["atomic","原子基础"], ["atomic","雷达",1939,"AX AW AS",true],
  ["air","喷气机",1943,"AX",true], ["air","喷气机",1944,"AW AS",true],
  ["military","火箭",1943,"AX",true], ["military","火箭",1944,"AW AS",true],
  ["naval","先进潜艇",1943,"AX",true],
  // Keep rp0–rp17 stable for Y01 saves. Research tables pp. 2, 4, 8–10.
  ["air","战略轰炸机"], ["air","防空"], ["naval","港口袭击",1939,"AX AW"],
  ["atomic","受控链式反应",1941,"AX AW AS",true],
  ["atomic","铀分离",1944,"AX AW AS",true], ["atomic","钚生产",1944,"AX AW AS",true],
  ["atomic","原子弹",1944,"AX AW AS",true],
  ["intelligence","反间谍"], ["intelligence","秘密行动"], ["intelligence","谍报"],
  ["intelligence","颠覆",1939,"AS"], ["intelligence","英法合作",1939,"AW"]
]
const targets = { bg:"保加利亚", fi:"芬兰", gr:"希腊", hu:"匈牙利", ro:"罗马尼亚", sy:"瑞典", tu:"土耳其",
  ua:"乌克兰", yu:"南斯拉夫", be:"比利时与卢森堡", es:"西班牙", no:"挪威", ie:"爱尔兰", pt:"葡萄牙", usat:"美轴张力" }

const aliases = "北辰 山雀 海风 流星 青松 白帆 长河 月桂 晨露 灯塔 新月 远山 星图 晚霞 铁杉 霜花 望潮 海燕 天弓 银杏 雨燕 秋水 风帆 燕麦 砂岩 冬青 赤枫 奇峰 青岚 暮雪 云雀 云杉".split(" ")
function projectID(k) { return k.startsWith("dp_rp") ? k.slice(3) : k }
function aliasesFor(a, p, s) {
  const fixed = a.codes?.[s] || {}
  const names = { ...fixed }
  const keys = Object.keys(p.orders[s]).map(projectID).filter(k => k.startsWith("rp"))
  for (const key of keys) if (p.names?.[s]?.[key]) names[key] = p.names[s][key]
  for (const key of keys) if (!names[key]) names[key] = aliases.find(name => !Object.values(names).includes(name))
  return Object.fromEntries(keys.map(k => [k,names[k]]))
}

// Only send labels for orders visible to this role, including after a reload.
exports.record = (last, role, solo) => {
  const visible = solo && role === "Solo" ? seats : seats.filter(s => s === role && !solo)
  const orders = Object.fromEntries(visible.map(s => [s, last.orders[s]]))
  const labels = {}
  for (const counts of Object.values(orders)) for (const key of Object.keys(counts))
    labels[key] = key.startsWith("dp_") && !key.startsWith("dp_rp") ? targets[key.slice(3)] :
      (key.startsWith("dp_") ? "转情报 · " : "") + research[Number(projectID(key).slice(2))]?.[1]
  const names = Object.fromEntries(visible.map(s => [s,last.names?.[s] || {}]))
  return { year: last.snapshot.year, rows: last.rows, orders, labels, names, modifiers:last.snapshot.modifiers,
    changes: last.snapshot.rights?.filter(r => r.contested || r.previous !== r.recipient) || [] }
}

function allocation(a, p, s, rows) {
  const counts = p.orders[s]
  const budget = { rp: sum(rows.map(r => r.rp)), dp: sum(rows.map(r => r.dp)) }
  const category = Math.ceil(budget.rp / 2)
  const third = Math.ceil(budget.dp / 3)
  const projects = []
  const year = p.snap.year
  for (const [i, [group, label, start = 1939, allowed = "AX AW AS", high]] of research.entries()) {
    if (year < start || (!allowed.split(" ").includes(s) && !counts["rp" + i])) continue
    if (i === 29 && a.franceFell && !counts.rp29) continue
    const key = "rp" + i
    const invested = Object.values(a.history).filter(h => h.orders[s]?.[key]).length
    const advances = a.breakthroughs?.[s]?.[group] || 0
    const max = 3 + Math.min(advances, Math.max(0, Math.floor(Math.max(...rows.map(r => r.total)) / 100) - 3))
    const limit = !allowed.split(" ").includes(s) ? counts[key] : high ? Math.min(max, invested + 1) : max
    projects.push({ key, group, label, type: "rp", limit })
    if (group === "intelligence")
      projects.push({ key: "dp_" + key, label: "转情报 · " + label, type:"dp", limit, convert:true })
  }
  for (const [key, label] of Object.entries(targets)) {
    if (s === "AS" && !["bg","fi","gr","hu","ro","sy","tu","ua","yu"].includes(key)) continue
    if (key === "usat" && year > 1941) continue
    projects.push({ key: "dp_" + key, label, type: "dp", limit: key === "usat" ? Math.min(4, third) : third })
  }
  const remaining = { ...budget }
  const groups = {}
  for (const row of projects) {
    row.n = counts[row.key] || 0
    remaining[row.type] -= row.n
    if (row.group) groups[row.group] = (groups[row.group] || 0) + row.n
  }
  const converted = sum(projects.filter(r => r.convert).map(r => r.n))
  const names = aliasesFor(a,p,s)
  for (const row of projects) {
    const id = projectID(row.key)
    const shared = row.convert ? counts[id] : counts["dp_" + id]
    row.max = Math.min(row.limit - (shared || 0), row.n + remaining[row.type],
      row.group ? row.n + category - groups[row.group] : row.convert ? row.n + third - converted : third)
    if (names[id]) {
      row.alias = names[id]
      row.fixed = !!a.codes?.[s]?.[id]
    }
  }
  return { projects, budget, remaining, category, third }
}

exports.view = a => {
  const p = a.pending, s = seats[p.seat], snap = p.snap
  const ticket = [snap.year, p.step, s, p.revision].join(":")
  const result = { year: snap.year, step: p.step, s, ticket, issues: p.issues, actions: [] }
  if (p.issues.length) return result
  const rows = rowsFor(p, p.seat)
  Object.assign(result, { rows, changes:snap.rights?.filter(r => r.contested), modifiers:snap.modifiers,
    cap:snap.cap?.[s], oil: snap.oil[s], tracked: snap.tracked[s],
    RGT: snap.RGT, USAT: snap.USAT, die: snap.die, actual: snap.actual })
  const offer = suffix => result.actions.push(ticket + ":" + suffix)
  if (p.step === "economy") {
    for (const r of rows) {
      r.max = Math.min(result.oil, Math.ceil(r.possible / 5))
      for (let i = 0; i <= r.max; i++) if (i !== r.used) offer(r.n + ":" + i)
    }
    offer("confirm")
  } else {
    const alloc = allocation(a, p, s, rows)
    Object.assign(result, alloc)
    if (p.previous) offer("back")
    for (const r of alloc.projects) {
      for (let i = 0; i <= r.max; i++) if (i !== r.n) offer(r.key + ":" + i)
      if (r.alias && !r.fixed && r.type === "rp") offer("rename:" + r.key)
    }
    if (!alloc.remaining.rp && !alloc.remaining.dp) offer("confirm")
    else offer("suggest")
    if (Object.keys(p.orders[s]).length) offer("reset")
  }
  return result
}

// Commands are exact, versioned options generated by the public view. Drafts are never logged.
exports.act = (g, arg, pay) => {
  const a = g.annual, p = a.pending, v = exports.view(a)
  if (!v.actions.includes(arg)) return
  const [key, count] = arg.slice(v.ticket.length + 1).split(":")
  const s = v.s
  p.revision++
  if (p.step === "allocation") {
    p.names ||= bySeat(() => ({}))
    if (key === "back") {
      p.orders[s] = p.previous.orders
      p.names[s] = p.previous.names
      delete p.previous
      return s
    }
    if (key === "confirm") {
      p.names[s] = aliasesFor(a,p,s)
      delete p.previous
    } else p.previous = { orders: { ...p.orders[s] }, names: { ...p.names[s] } }
  }
  if (key === "rename") {
    const names = aliasesFor(a,p,s)
    const taken = Object.values({ ...a.codes?.[s], ...names })
    const i = aliases.indexOf(names[count])
    names[count] = aliases.slice(i + 1).concat(aliases.slice(0,i)).find(n => !taken.includes(n))
    p.names[s] = names
  } else if (key === "reset") {
    p.orders[s] = {}
    p.names[s] = {}
  } else if (key === "suggest") {
    // Distribute a balanced draft. The owning seat can change any amount before signing.
    for (;;) {
      const options = allocation(a, p, s, v.rows).projects.filter(r => r.n < r.max)
      if (!options.length) break
      const row = options.sort((x, y) => x.n - y.n)[0]
      p.orders[s][row.key] = row.n + 1
    }
  } else if (key !== "confirm") {
    if (p.step === "economy") {
      let left = v.oil - Number(count)
      p.use[key] = Number(count)
      for (const r of v.rows) if (r.n !== key) {
        p.use[r.n] = Math.min(left, r.used)
        left -= p.use[r.n]
      }
    } else if (Number(count)) p.orders[s][key] = Number(count)
    else delete p.orders[s][key]
  } else if (++p.seat === seats.length) {
    if (p.step === "economy") {
      p.seat = 0
      p.step = "allocation"
      p.rows = seats.flatMap((s, i) => {
        const rows = rowsFor(p, i)
        if (p.snap.tracked[s]) a.oilFifths[s] -= sum(rows.map(r => r.used))
        return rows
      })
      if (p.snap.rights) regions.commit(g, p.snap.rights)
      a.limitBasis = {}
      for (const r of p.rows) {
        g.national_brp_base[r.n] = r.nextBase
        a.limitBasis[r.n] = { ic: r.ic, loss: r.loss }
        pay(r.n, r.total - r.balance, "year_start")
        r.transaction = g.transaction_seq
      }
    } else {
      a.codes ||= bySeat(() => ({}))
      for (const seat of seats) Object.assign(a.codes[seat], p.names[seat])
      a.history[v.year] = { snapshot:p.snap, rows:p.rows, orders:p.orders, names:p.names, spent:bySeat(() => ({})) }
      delete a.pending
      delete a.dpEvents
      return "done"
    }
  }
  return seats[p.seat]
}

// §41.76. Research carries forward until rolled. Ordinary diplomacy is year-specific.
exports.consume = (a, year, seat, key) => {
  if (!seats.includes(seat) || !a.history[year] || projectID(key) !== key ||
      !/^(rp[0-9]+|dp_[a-z]+)$/.test(key)) return 0
  let points = 0
  for (const [y,h] of Object.entries(a.history)) {
    if (Number(y) > year || (key.startsWith("dp_") && Number(y) !== year)) continue
    if (!h.spent?.[seat] || h.spent[seat][key]) continue
    const n = (h.orders[seat][key] || 0) + (h.orders[seat]["dp_" + key] || 0)
    if (n) h.spent[seat][key] = n
    points += n
  }
  return points
}
