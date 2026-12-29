"use strict"

// §20.1/20.4: no SR distance limit, but at most one front boundary crossing.
exports.navalSrReachable = function (start, neighbors, front, passable) {
  const first = front(start)
  if (![1, 2, 3].includes(first)) return new Set()
  const queue = [[start, 0]], best = new Map([[start, 0]])
  for (let i = 0; i < queue.length; i++) {
    const [x, crossed] = queue[i]
    for (const to of neighbors(x)) {
      if (![1, 2, 3].includes(front(to)) || !passable(x, to)) continue
      const count = crossed + (front(x) === front(to) ? 0 : 1)
      if (count > 1 || count >= (best.get(to) ?? Infinity)) continue
      best.set(to, count)
      queue.push([to, count])
    }
  }
  return new Set(best.keys())
}

// Air SR graph: unlimited controlled land travel, overseas legs of <=8 hexes
// between bases. Each supplied intermediate base starts a new sea leg.
exports.airSrReachable = function (start, neighbors, land, base, suppliedBase, landEdge) {
  const reached = new Set([start]), queue = [start]
  const add = x => { if (!reached.has(x)) { reached.add(x); queue.push(x) } }
  for (let i = 0; i < queue.length; i++) {
    const x = queue[i]
    for (const to of neighbors(x)) if (land(to) && landEdge(x, to)) add(to)
    if (!base(x) || (x !== start && !suppliedBase(x))) continue
    const water = [[x, 0]], seen = new Set([x])
    for (let j = 0; j < water.length; j++) {
      const [from, distance] = water[j]
      if (distance === 8) continue
      for (const to of neighbors(from)) {
        if (seen.has(to)) continue
        seen.add(to)
        if (land(to)) { if (suppliedBase(to)) add(to) }
        else if (!base(to) && land(to) !== null) water.push([to, distance + 1])
      }
    }
  }
  return reached
}

// A3R rewrite v3 §19.2 and §20.1. Other mechanics remain prototype adapters.
exports.a3rCost = function (code, factors, fallback) {
  if (code === "strb") return Math.ceil(factors * 1.5)
  const rate = { inf: 1, rep: 1, sub: 1, tank: 2, partisan: 2, int: 2, asw: 2,
    aaf: 3, par: 3, mc: 3 }[code]
  return factors * (rate ?? fallback)
}

// Base capacities only: war losses, oil, winter and minor-power attribution
// require their own rule implementations. US is disabled until its base exists.
exports.a3rSrCapacity = function (nation, nationalBase = {}) {
  if (nation === "us") return Math.floor((nationalBase.us || 0) / 20)
  return { de: 9, it: 5, fr: 5, ru: 6, uk: 9 }[nation] || 0
}

// Rewrite §9.11–9.14: freeze this result at the start of a game turn.
// warEntry stores the game-turn index of entry against Germany (null = neutral).
exports.a3rInitiative = function (balances, warEntry, turn, previous = "AX") {
  const amount = n => Math.max(0, balances[n] || 0)
  const axis = amount("de") + amount("it")
  const included = ["uk", "fr"]
  for (const n of ["ru", "us"])
    if (Number.isInteger(warEntry[n]) && warEntry[n] < turn) included.push(n)
  const allies = included.reduce((sum, n) => sum + amount(n), 0)
  const first = turn === 0 ? "AX" : axis === allies ? previous : axis > allies ? "AX" : "AL"
  return { turn, axis, allies, first, included,
    reason: turn === 0 ? "opening" : axis === allies ? "tie" : "brp" }
}
