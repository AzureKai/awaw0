"use strict"

const { readFileSync } = require("node:fs")
const path = require("node:path")
const map = require("../data")

const FAST_SCREEN = ["fastCapital", "cruiser", "destroyer"]
const TYPES = new Set([...FAST_SCREEN, "slowCapital", "fastCarrier"])
const PORTS = new Map(map.all_hexes.filter(hex => map.hex_port[hex] > 0)
  .map(hex => [map.hex_city_name[hex], hex]))

function prepareOpening(draft, overrides = {}) {
  if (draft.version !== 1 || !Array.isArray(draft.taskForces)) throw new Error("Unsupported fleet draft")
  const ids = new Set()
  const occupied = new Map()
  const taskForces = draft.taskForces.map(tf => {
    if (!tf.id || ids.has(tf.id)) throw new Error(`Duplicate or missing TF ID: ${tf.id}`)
    ids.add(tf.id)
    const entries = Object.entries(tf.factors)
    if (entries.some(([type, cf]) => !TYPES.has(type) || !Number.isInteger(cf) || cf <= 0))
      throw new Error(`${tf.id}: invalid fleet factors`)
    const strength = entries.reduce((sum, [, cf]) => sum + cf, 0)
    if (strength < 10 || strength > 25) throw new Error(`${tf.id}: total factors must be 10–25`)
    const screen = FAST_SCREEN.reduce((sum, type) => sum + (tf.factors[type] || 0), 0)
    if ((tf.factors.fastCarrier || 0) > screen) throw new Error(`${tf.id}: insufficient fast fleet screen`)

    const choices = [tf.port, ...tf.alternates]
    for (const port of choices) {
      if (!PORTS.has(port) || !draft.ports[tf.nation]?.includes(port))
        throw new Error(`${tf.id}: port unavailable to ${tf.nation}: ${port}`)
    }
    const port = Object.hasOwn(overrides, tf.id) ? overrides[tf.id] : tf.port
    if (!choices.includes(port)) throw new Error(`${tf.id}: port outside its deployment area: ${port}`)
    const hex = PORTS.get(port)
    const load = (occupied.get(hex) || 0) + strength
    if (load > 50 * map.hex_port[hex]) throw new Error(`${port}: port capacity exceeded`)
    occupied.set(hex, load)
    return { ...tf, factors: { ...tf.factors }, alternates: choices.filter(choice => choice !== port),
      port, hex, grid: map.hex_name[hex], strength }
  })
  for (const id of Object.keys(overrides)) if (!ids.has(id)) throw new Error(`Unknown TF: ${id}`)
  return { version: draft.version, name: draft.name, taskForces }
}

module.exports = { prepareOpening }
if (require.main === module) {
  try {
    const draftPath = process.argv[2] || path.join(__dirname, "../naval-opening-draft.json")
    const overrides = process.argv[3] ? JSON.parse(readFileSync(process.argv[3], "utf8")) : {}
    const result = prepareOpening(JSON.parse(readFileSync(draftPath, "utf8")), overrides)
    console.log(JSON.stringify(result, null, 2))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
