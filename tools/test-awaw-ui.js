"use strict"
const assert = require("node:assert/strict"), vm = require("node:vm"), fs = require("node:fs"), path = require("node:path")
const source = fs.readFileSync(path.join(__dirname, "../play.js"), "utf8")
const host = { children: [], appendChild(c) { this.children.push(c) }, set textContent(_) { this.children = [] } }
const ctx = { view: { control_changes: { 577: "pl" } }, cell_of: () => ({ x: 100, y: 200 }),
  document: { getElementById: () => host, createElement: () => ({ style: {} }) } }
vm.createContext(ctx)
vm.runInContext(source.slice(source.indexOf("function render_control_layer()"), source.indexOf("function on_update()")), ctx)
vm.runInContext("render_control_layer()", ctx)
assert.equal(host.children[0].textContent, "PL")
ctx.view.control_changes[577] = "de"
vm.runInContext("render_control_layer()", ctx)
assert.equal(host.children.length, 1)
assert.equal(host.children[0].textContent, "DE")
ctx.view = {}
vm.runInContext("render_control_layer()", ctx)
assert.equal(host.children.length, 0, "legacy/A3R clears control markers")
console.log("AWAW control markers update, undo redraw and legacy isolation")
