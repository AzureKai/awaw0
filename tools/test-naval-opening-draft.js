"use strict"

const assert = require("node:assert/strict")
const defaults = require("../naval-opening-draft.json")
const { prepareOpening } = require("./prepare-naval-opening")

const original = prepareOpening(defaults)
assert.equal(original.taskForces.length, 9)
assert.equal(original.taskForces.find(tf => tf.id === "GB-MED").grid, "LL29")
const adjusted = prepareOpening(defaults, { "GB-MED": "Gibraltar", "SU-BLACK": "Odessa" })
assert.equal(adjusted.taskForces.find(tf => tf.id === "GB-MED").grid, "AA7")
assert.equal(adjusted.taskForces.find(tf => tf.id === "SU-BLACK").grid, "T37")
assert.deepEqual(adjusted.taskForces.map(tf => tf.strength), original.taskForces.map(tf => tf.strength))
assert.equal(defaults.taskForces.find(tf => tf.id === "GB-MED").port, "Alexandria")
assert.throws(() => prepareOpening(defaults, { "SU-BLACK": "Leningrad" }), /outside its deployment area/)
assert.throws(() => prepareOpening(defaults, { "IT-CENTRAL": "Brest" }), /outside its deployment area/)
assert.throws(() => prepareOpening(defaults, { "NO-SUCH-TF": "Brest" }), /Unknown TF/)

function modified(change) {
  const draft = structuredClone(defaults)
  change(draft.taskForces)
  return () => prepareOpening(draft)
}
assert.throws(modified(tfs => { tfs[1].id = tfs[0].id }), /Duplicate/)
assert.throws(modified(tfs => { tfs[0].factors = { destroyer: 9 } }), /10–25/)
assert.throws(modified(tfs => { tfs[0].factors = { destroyer: 26 } }), /10–25/)
assert.throws(modified(tfs => { tfs[0].factors = { slowCapital: 10, fastCarrier: 4 } }), /screen/)
assert.throws(modified(tfs => { tfs[0].factors.submarine = 1 }), /invalid fleet factors/)
assert.throws(modified(tfs => { tfs[0].alternates.push("Brest") }), /port unavailable/)
assert.throws(modified(tfs => {
  const base = tfs[0]
  for (const id of ["RESERVE-1", "RESERVE-2", "RESERVE-3"])
    tfs.push({ ...base, id })
}), /capacity exceeded/)
console.log("Fleet opening: default and edited ports, preserved fleet factors, TF limits, escort, unique IDs and combined port capacity")
