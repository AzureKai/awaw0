"use strict"

// Campaign Games, European scenario; §20.61 and §20.631.
// A shared Western Allied pool, not separate British and American inventories.
exports.initial = () => ({ version: 1, allocation: 5, unbuilt: 5, total: 30 })
exports.validAllocation = n => Number.isInteger(n) && n >= 0 && n <= 5
exports.summary = game => {
  if (game.awaw_transports?.version !== 1) return undefined
  const t = game.awaw_transports
  const count = box => game.naval.filter(n => n.opening_transport && n.box === box).reduce((s, n) => s + n.cf, 0)
  return { atlantic: count("atl_sw"), indian: count("ind_sw"), unbuilt: t.unbuilt,
    total: t.total, allocation: t.allocation,
    ...(t.turnStart ? { turnStart: { ...t.turnStart } } : {}) }
}
exports.beginTurn = game => {
  const s = exports.summary(game)
  if (s && game.awaw_transports.turnStart?.turn !== game.turn)
    game.awaw_transports.turnStart = { turn: game.turn, atlantic: s.atlantic, indian: s.indian }
}
exports.canRedeploy = game => game.awaw_transports?.version === 1 && exports.valid(game) &&
  !game.naval.some(n => n.code === "ntr" && (!n.opening_transport || n.dead || n.sunk || n.damaged || n.damage || n.repair))
exports.place = (game, allocation) => {
  if (!exports.validAllocation(allocation)) throw new Error("Invalid opening transport allocation")
  const t = game.awaw_transports
  if (!t.ids) t.ids = Array.from({ length: 4 }, () => "N" + (++game.naval_seq))
  game.naval = game.naval.filter(n => !n.opening_transport)
  // Stable identities across setup edits; counters never exceed ten factors.
  const groups = [["atl_sw", 10], ["atl_sw", 5 + allocation], ["ind_sw", 5], ["ind_sw", 5 - allocation]]
  groups.forEach(([box, cf], i) => {
    if (cf) game.naval.push({ id: t.ids[i], nation: "uk", code: "ntr", cf,
      hex: 0, box, moved: 0, opening_transport: true })
  })
  t.allocation = allocation
}
exports.valid = game => {
  const s = exports.summary(game)
  if (!s) return true
  return exports.validAllocation(s.allocation) && s.atlantic === 15 + s.allocation &&
    s.indian === 10 - s.allocation && s.unbuilt === 5 && s.total === 30 &&
    game.naval.filter(n => n.opening_transport).every(n => n.code === "ntr" && n.nation === "uk" &&
      n.hex === 0 && ["atl_sw", "ind_sw"].includes(n.box) && Number.isInteger(n.cf) && n.cf > 0 && n.cf <= 10)
}
