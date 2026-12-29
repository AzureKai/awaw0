"use strict"

// Campaign Games: France deployment limits; Italy Ethiopian garrison;
// British opening setup. Counter identities are representatives of equal factors.
exports.garrisons = {
  fr_1x3_Levant: { region: ["ls"], city: "Damascus", label: "黎巴嫩/叙利亚驻军" },
  fr_1x3_LE: { region: ["ag", "tn", "mo", "li"], city: "Algiers", label: "法属北非驻军" },
  fr_1x3_Tunisie: { region: ["ag", "tn", "mo", "li"], city: "Tunis", label: "法属北非驻军" },
}
exports.ethiopia = ["it_1x3_1", "it_1x3_14", "it_1x3_15"]
// Map codes are project-specific: sy=Sweden, lb=Luxembourg, ls=Levant.
exports.owner = n => ({ po: "pl", ls: "fr", ag: "fr", tn: "fr", mo: "fr", li: "it", eg: "uk", ps: "uk" }[n] || n)
exports.groundAllowed = (appearance, nation, printedNation) => {
  if (nation === "pl") return ["po", "pl"].includes(printedNation) // §82.83C, §84.46A
  return !exports.garrisons[appearance] || exports.garrisons[appearance].region.includes(printedNation)
}
