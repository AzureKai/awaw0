"use strict"
// Reproducible local RTT customization. Only AWAW on a loopback host skips
// the native delete confirmation; other titles/hosts retain the original UI.
const fs = require("node:fs")
const path = require("node:path")
const marker = "// AWAW_LOCAL_DELETE_WITHOUT_DIALOG"
const replacement = `function confirm_delete() {
  ${marker}
  const local = ["localhost", "127.0.0.1", "[::1]", "::1"].includes(window.location.hostname)
  if (game.title_id === "awaw" && local) {
    post("/api/delete/" + game.game_id, "/games/active")
    return
  }
  let warning = "Are you sure you want to DELETE this game?"
  if (window.confirm(warning))
    post("/api/delete/" + game.game_id, "/games/active")
}`
exports.patch = function (source) {
  if (source.includes(marker)) return source
  const pattern = /function confirm_delete\(\) \{\r?\n\tlet warning = "Are you sure you want to DELETE this game\?"\r?\n\tif \(window\.confirm\(warning\)\)\r?\n\t\tpost\("\/api\/delete\/" \+ game\.game_id, "\/games\/active"\)\r?\n\}/
  if (!pattern.test(source)) throw new Error("Unrecognized RTT confirm_delete; review before applying")
  return source.replace(pattern, replacement)
}
exports.replacement = replacement
if (require.main === module) {
  if (!process.argv[2]) throw new Error("Usage: node tools/configure-local-dialogs.js <RTT server directory>")
  const file = path.resolve(process.argv[2], "public", "join.js")
  const before = fs.readFileSync(file, "utf8"), after = exports.patch(before)
  if (before !== after) fs.writeFileSync(file, after)
  console.log(before === after ? "Local AWAW delete dialog already disabled" : "Disabled native delete confirmation for local AWAW")
}
