"use strict"
const assert = require("node:assert/strict"), fs = require("node:fs"), vm = require("node:vm")
const R = require("../rules"), T = require("../awaw-transports")
const fresh = solo => R.setup(91, "AWAW Europe (Foundation)", { solo })
const view = g => R.view(g, g.active)
const act = (g, name, arg) => R.action(g, g.active, name, arg)
const refused = (g, role, name, arg) => {
  const before = JSON.stringify(g)
  assert.equal(JSON.stringify(R.action(g, role, name, arg)), before)
}
for (const solo of [true, false]) {
  let g = fresh(solo)
  assert.deepEqual(view(g).transports, { atlantic:20, indian:5, unbuilt:5, total:30, allocation:5 })
  refused(g,g.active,"allocate_transports","0") // Poland stage
  g = act(g,"finish_setup"); refused(g,g.active,"allocate_transports","0") // Axis stage
  g = act(g,"finish_setup")
  assert.equal(g.phasing,"AW")
  const ids = g.awaw_transports.ids.slice(), balance = structuredClone(g.national_brp)
  for (const k of [0,1,2,3,4,5]) {
    assert.ok(view(g).actions.allocate_transports.includes(String(k)))
    g = act(g,"allocate_transports",String(k))
    assert.equal(T.valid(g),true)
    assert.equal(view(g).transports.atlantic,15+k)
    assert.equal(view(g).transports.indian,10-k)
    assert.deepEqual(g.awaw_transports.ids,ids)
    assert.equal(new Set(g.naval.map(n=>n.id)).size,g.naval.length)
    assert.equal(g.naval.filter(n=>n.opening_transport).reduce((s,n)=>s+n.cf,0),25)
    assert.deepEqual(g.national_brp,balance)
    assert.equal(g.transactions.length,0)
    assert.equal(view(g).units.filter(u=>u.type_code==='ntr').every(u=>['BOX:atl_sw','BOX:ind_sw'].includes(u.grid)),true)
    refused(g,g.active,"allocate_transports",String(k)) // replay duplicate
  }
  for (const bad of [6,-1,2,"6","-1","2.0","02","",null]) refused(g,g.active,"allocate_transports",bad)
  refused(g,"Observer","allocate_transports","2")
  if (!solo) refused(g,"AX","allocate_transports","2")
  g = act(g,"allocate_transports","2")
  g = JSON.parse(JSON.stringify(g))
  g = act(g,"undo")
  assert.equal(view(g).transports.allocation,5)
  const damaged = structuredClone(g); damaged.naval.find(n=>n.opening_transport).cf--
  assert.equal(R.view(damaged,damaged.active).actions.finish_setup,undefined)
  refused(damaged,damaged.active,"finish_setup")
  g = act(g,"finish_setup")
  refused(g,g.active,"allocate_transports","2") // Soviet setup
  g = act(g,"finish_setup")
  require("./mobilization-fixture")(g)
  assert.equal(g.state,"move")
  refused(g,g.active,"allocate_transports","2")
  assert.equal(T.valid(g),true)
}
for (const scenario of ['Europe','A3R Europe (Prototype)','AWAW Poland Rebuild Test']) {
  const g=R.setup(91,scenario,{solo:true})
  assert.equal(g.awaw_transports,undefined)
  assert.equal(view(g).transports,undefined)
}
const old=fresh(true); delete old.awaw_transports; old.naval=[]
for(let i=0;i<4;i++) act(old,'finish_setup')
require("./mobilization-fixture")(old)
assert.equal(old.state,'move','old foundation saves do not acquire transports')
// Actual UI renderer updates totals and removes stale content for old saves.
const source=fs.readFileSync(require.resolve('../play.js'),'utf8')
const host={}; const ctx={view:{transports:{atlantic:17,indian:8,unbuilt:5,total:30}},
  document:{getElementById:id=>id==='transport_status'?host:null}}
vm.createContext(ctx)
vm.runInContext(source.slice(source.indexOf('function update_mobilization_plan()'),source.indexOf('function initiative_status_text(')),ctx)
ctx.update_role_panel()
assert.match(host.textContent,/大西洋 17，印度洋 8，未建造 5，总池 30/)
ctx.view={};ctx.update_role_panel();assert.equal(host.hidden,true);assert.equal(host.textContent,'')
console.log('AWAW transports: shared pool, all six allocations, permissions, repeat/invalid actions, undo/save, setup gate, legacy and UI')
