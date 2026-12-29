"use strict"

// Local RS08-EuroForces (©2024, 06-30-24) headings; values before Fall
// mobilization. New saves opt into awaw-mobilization's opening economic events;
// later mobilizations, research and YSS remain incomplete.
exports.VERSION = 1
exports.SCENARIOS = ["AWAW Europe (Foundation)", "AWAW Economy & Control Test", "AWAW Poland Rebuild Test", "AWAW Mobilization Economy Test"]
exports.opening = {
  de: { balance: 110, base: 150, limit: 50 },
  it: { balance: 40, base: 50, limit: 20 },
  uk: { balance: 60, base: 110, limit: 40 },
  fr: { balance: 40, base: 60, limit: 20 },
  ru: { balance: 80, base: 20, ic: 70, limit: 30 },
  us: { balance: 160, base: 150, limit: 50 },
}
exports.payer = n => ({ ca: "uk", za: "uk", at: "uk", in: "uk",
  eg: "uk", ps: "uk", li: "it", ag: "fr", tn: "fr", mo: "fr", sy: "fr", lb: "fr" }[n] || n)
exports.side = n => n === "de" || n === "it" ? "AX" : n === "ru" ? "AS" :
  ["uk", "fr", "us", "pl"].includes(exports.payer(n)) ? "AW" : "NEUTRAL"
exports.cost = (code, cf) => cf * ({ inf: 1, mech: 1, rep: 1, nas: 1, flak: 1,
  tank: 2, partisan: 2 }[code] || 3) // §27.11
exports.atWar = (state, a, b) => !!state.wars?.some(pair => pair.includes(a) && pair.includes(b) && a !== b)
exports.friendly = (state, a, b) => {
  if (a === b) return true
  if (exports.atWar(state,a,b) || !state.belligerents.includes(a) || !state.belligerents.includes(b)) return false
  if (state.independent?.includes(a) || state.independent?.includes(b)) return false
  if (state.sponsors) {
    a = state.sponsors[a] || a
    b = state.sponsors[b] || b
    if (![a,b].every(n=>exports.opening[n] || n === "pl")) return false
  }
  return exports.side(a) !== "NEUTRAL" && exports.side(b) !== "NEUTRAL" &&
    (exports.side(a) === "AX") === (exports.side(b) === "AX")
}
exports.relationships = () => ({ belligerents: ["de", "uk", "fr", "pl"],
  wars: [["de", "uk"], ["de", "fr"], ["de", "pl"]] })
exports.accounts = () => Object.fromEntries(Object.entries(exports.opening).map(([n, v]) => [n, v.balance]))
exports.bases = () => Object.fromEntries(Object.entries(exports.opening).map(([n, v]) => [n, v.base]))
exports.limit = (game, nation) => {
  if (game.turn === 0 && !game.annual?.limitBasis?.[nation] && ![1, 2].includes(game.awaw_mobilization?.version)) return exports.opening[nation]?.limit || 0
  const basis = game.annual?.limitBasis?.[nation]
  const base = Math.max(nation === "uk" ? 40 : 0, (game.national_brp_base[nation] || 0) - (basis?.loss || 0))
  return Math.floor((base + (nation === "ru" ? basis?.ic ?? 70 : 0)) / 3)
}

exports.STAGES = ["air", "naval", "ground", "combat", "construction", "TR", "NR", "SR", "final_TR"]
exports.DEFERRED = ["research", "diplomacy", "declarations", "oil", "YSS", "mobilization", "surrender"]
