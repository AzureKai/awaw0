"use strict"
const assert = require("node:assert/strict")
const L = require("../sr-ledger")
for (const [kind, size] of [["air", 5], ["naval", 9]]) {
  let ledger = {}
  const a = { id: "A", nation: "de", hex: 10, cf: 1 }
  const b = { id: "B", nation: "de", hex: 10, cf: size - 1 }
  assert.equal(L.record(ledger, kind, a, 20, size), 1)
  const snapshot = JSON.stringify(ledger)
  assert.equal(L.quote(ledger, kind, b, 20, size).cost, 0)
  assert.equal(JSON.stringify(ledger), snapshot, "quoting must not mutate saved state")
  assert.equal(L.record(ledger, kind, b, 20, size), 0)
  assert.equal(L.quote(ledger, kind, { ...b, nation: "it" }, 20, size).cost, 1)
  assert.equal(L.quote(ledger, kind, { ...b, hex: 11 }, 20, size).cost, 1)
  assert.equal(L.quote(ledger, kind, b, 21, size).cost, 1)
  assert.equal(L.record(ledger, kind, { ...a, hex: 20 }, 30, size), 1)
  ledger = JSON.parse(JSON.stringify(ledger))
  assert.equal(L.record(ledger, kind, a, 20, size), 1, "revisiting an old origin starts a new paid group")
  assert.equal(L.record(ledger, kind, b, 20, size), 0)
}
console.log("SR ledger: grouped factors, national/route isolation, repeated journeys, serialization and pure quotes passed")
