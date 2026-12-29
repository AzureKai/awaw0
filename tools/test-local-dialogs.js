"use strict"
const assert = require("node:assert/strict"), vm = require("node:vm"), fs = require("node:fs"), path = require("node:path")
const { patch, replacement } = require("./configure-local-dialogs")
const original = 'function confirm_delete() {\n\tlet warning = "Are you sure you want to DELETE this game?"\n\tif (window.confirm(warning))\n\t\tpost("/api/delete/" + game.game_id, "/games/active")\n}'
assert.equal(patch(original), replacement)
assert.equal(patch(replacement), replacement)
assert.throws(() => patch("unexpected source"), /Unrecognized/)
for (const [hostname, title, bypass] of [["localhost","awaw",true],["127.0.0.1","awaw",true],["[::1]","awaw",true],["example.com","awaw",false],["localhost","other",false]]) {
  let prompts = 0; const posts = []
  const ctx = { game: { game_id: 47, title_id: title }, window: { location: {hostname}, confirm: () => { ++prompts; return false } }, post: (...args) => posts.push(args) }
  vm.runInNewContext(replacement + "\nconfirm_delete()", ctx)
  assert.equal(prompts, bypass ? 0 : 1)
  assert.deepEqual(posts, bypass ? [["/api/delete/47", "/games/active"]] : [])
}
// Exercise the actual pool click handler, with confirmation set to fail if called.
const source = fs.readFileSync(path.join(__dirname,"../play.js"),"utf8")
const handler = source.slice(source.indexOf("function on_pool_unit("),source.indexOf("function blur_pool("))
for (const verb of ["rebuild_unit", "rebuild_air"]) {
  const sent = []; let renders = 0
  const ctx = { pool_focus_key: null, render_pools: () => ++renders, pool_action: () => verb,
    confirm_send_action: () => assert.fail("Native confirmation must not be used"), send_action: (...args) => sent.push(args) }
  vm.createContext(ctx); vm.runInContext(handler,ctx)
  const el = { pool_column_key: "test", u: {id: "U0001",rebuild_cost:0} }
  ctx.on_pool_unit({},el)
  assert.equal(sent.length,0,"first click only expands stack")
  ctx.on_pool_unit({},el)
  assert.deepEqual(sent,[[verb,"U0001"]])
  assert.equal(ctx.pool_focus_key,null)
  assert.equal(renders,2)
}
console.log("Local AWAW delete and rebuild: no native confirmation, other hosts/titles preserved, patch idempotent")
