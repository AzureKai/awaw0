"use strict"

// A paid SR group can be filled by additional counters on the same journey.
// Returning to the origin must never let the same counter reuse a paid journey.
function key(kind, unit, destination) {
  return [kind, unit.nation, unit.hex, destination].join(":")
}
function quote(ledger, kind, unit, destination, size) {
  const batches = ledger[key(kind, unit, destination)] || []
  const last = batches.at(-1)
  const reuse = last && !last.members.includes(unit.id)
  const factors = reuse ? last.factors : 0
  return {
    key: key(kind, unit, destination), reuse: !!reuse,
    cost: Math.ceil((factors + unit.cf) / size) - Math.ceil(factors / size),
  }
}
function record(ledger, kind, unit, destination, size) {
  const q = quote(ledger, kind, unit, destination, size)
  const batches = ledger[q.key] ||= []
  if (!q.reuse) batches.push({ factors: 0, members: [] })
  const batch = batches.at(-1)
  batch.factors += unit.cf
  batch.members.push(unit.id)
  return q.cost
}
module.exports = { quote, record }
