"use strict"
const assert = require("node:assert/strict")
const R = require("../rules")
const W = require("../awaw-declarations")
const A = require("../awaw-foundation")
const { winter, phases } = require("./declaration-fixture")
const copy = g=>JSON.parse(JSON.stringify(g))
let g
const view = () => R.view(g,g.active)
function act(name,arg) {
  const opts = view().actions[name]
  assert.ok(Array.isArray(opts) ? opts.includes(arg) : opts===1,g.state+":"+name+":"+arg)
  g = copy(R.action(g,g.active,name,arg))
}
function reject(role,arg) {
  const old = JSON.stringify(g)
  assert.equal(JSON.stringify(R.action(g,role,"war_order",arg))===old,true)
}
function order(suffix) {
  const token = view().war_plan.ticket + ":" + suffix
  act("war_order",token)
  reject(g.active,token)
}
const choice = (by,id)=>view().war_plan.countries.find(c=>c.by===by).choices.find(c=>c.id===id)
let baseline
for (const solo of [true,false]) {
  const setup = winter(solo)
  g = setup.g
  if (solo) baseline = copy(g)
  const initial = g.national_brp.de, tension = g.tension.USAT
  const open = view().actions.war_order[0]
  reject("Observer",open)
  order("open")
  assert.equal(choice("de","be_lu").cost,10)
  assert.equal(choice("de","us").cost,0)
  assert.equal(choice("de","ru").cost,35)
  assert.ok(choice("de","pl").disabled)
  assert.ok(choice("it","ru").disabled)
  order("de:be_lu")
  assert.ok(choice("de","be").disabled)
  assert.ok(choice("de","lu").disabled)
  assert.equal(choice("de","dm_no").cost,10)
  assert.equal(g.national_brp.de,initial)
  if (!solo) {
    assert.equal(R.view(g,"AW").war_plan,undefined)
    reject("AW",view().war_plan.ticket+":confirm")
  }
  order("cancel")
  assert.equal(g.national_brp.de,initial)
  reject(g.active,open)
  order("open")
  order("de:be_lu")
  order("confirm")
  assert.equal(g.active,solo?"Solo":"AW")
  assert.equal(g.national_brp.de,initial-10)
  assert.equal(g.tension.USAT,tension+1)
  assert.equal(view().war_plan.step,"deploy")
  assert.deepEqual(view().war_plan.places.map(r=>r.x),[621])
  reject(g.active,view().war_plan.ticket+":place:672")
  order("place:621")
  order("undo")
  assert.deepEqual(view().war_plan.places.map(r=>r.x),[621])
  for(const x of [621,622,672,570,621]) order("place:"+x)
  assert.equal(view().units.filter(u=>u.grid && u.nation==="be").length,5)
  order("ready")
  assert.equal(g.active,solo?"Solo":"AX")
  assert.equal(view().war_plan,undefined)
  act("finish_air")
  act("finish_naval")
  act("select_unit",setup.unit)
  act("move","723")
  assert.equal(g.control[723],"de")
  assert.equal(g.foreign.last[0].evidence.lu,"入境")
  act("undo")
  assert.equal(g.foreign.last[0].evidence.lu,undefined)
  act("move","723")
  if (g.state==="move_destination") act("stop")
  act("end_movement")
  act("end_combat")
  assert.deepEqual(g.foreign.last[0].revoked,["be"])
  assert.equal(g.foreign.minors.lu.conqueror,"de")
  assert.equal(view().units.some(u=>u.grid&&u.nation==="be"),false)
  assert.equal(A.atWar(g.diplomacy,"de","be"),false)
  assert.equal(A.atWar(g.diplomacy,"de","lu"),true)
  assert.equal(g.tension.USAT,tension+1)
  assert.equal(g.national_brp.de,initial-10)
  for(const action of phases.slice(4)) act(action)
  for(const action of phases) { act(action);act(action) }
  assert.equal(g.state,"year_start_pending")
  assert.equal(view().year_start.rows.find(r=>r.n==="de").income,5)
}
console.log("D01: legitimate setup, deployment, entry, revocation, spring income and roles OK")
