"use strict"
const assert = require("node:assert/strict")
const R = require("../rules")
const mobilize = require("./mobilization-fixture")
const phases = ["finish_air","finish_naval","end_movement","end_combat","finish_construction",
  "finish_ground_redeployment","finish_nr","finish_sr","end_redeployment"]
// Move an existing infantry unit to O26 using legal setup actions. No edits to the clock or units.
function winter(solo) {
  let g = R.setup(31,"AWAW Europe (Foundation)",{solo})
  const view = () => R.view(g,g.active)
  function act(name,arg) {
    const opts = view().actions[name]
    assert.ok(Array.isArray(opts) ? opts.includes(arg) : opts===1,name+":"+arg)
    g = R.action(g,g.active,name,arg)
  }
  act("finish_setup")
  const unit = view().units.find(u=>u.nation==="de" && u.grid && u.type==="inf").id
  act("setup_select",unit)
  act("deploy","724")
  for(let i=0;i<3;i++) act("finish_setup")
  for (const repeats of [1,2]) {
    g = mobilize(g)
    for (const action of phases) for(let i=0;i<repeats;i++) act(action)
  }
  assert.equal(g.turn,1)
  assert.equal(g.phasing,"AX")
  return { g,unit }
}
module.exports = { winter,phases }
