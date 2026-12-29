"use strict"
const assert=require('node:assert/strict'),R=require('../rules'),D=require('../data')
const hex=name=>D.all_hexes.find(x=>D.hex_name[x]===name)
const m27=hex('M27')
assert.equal(D.hex_city[m27],2)
function fresh(solo=true){let g=R.setup(92,'AWAW Mobilization Economy Test',{solo});return require("./mobilization-fixture")(R.action(g,g.active,'begin_mobilization_test'))}
const v=g=>R.view(g,g.active)
const act=(g,a,arg)=>R.action(g,g.active,a,arg)
const refused=(g,role,a,arg)=>{const before=JSON.stringify(g);assert.equal(JSON.stringify(R.action(g,role,a,arg)),before)}
// Actual map data: two cities support ten AAF, not zero or five.
let g=fresh();g.air=[];g.airbases=[]
const origin=D.all_hexes.find(x=>D.hex_city_name[x]==='Berlin')
g.air=[{id:'A999',nation:'de',code:'aaf',cf:5,hex:origin,moved:0},{id:'A998',nation:'de',code:'aaf',cf:5,hex:m27,moved:0}]
g=act(g,'select_air','A999');assert.ok(v(g).actions.air_move.includes(String(m27)))
g.air[1].cf=6;assert.ok(!v(g).actions.air_move.includes(String(m27)))
g.air[1].cf=5;g=act(g,'air_move',String(m27));assert.equal(g.air[0].hex,m27)
g=act(g,'undo');assert.equal(g.air[0].hex,origin)
for(const solo of [true,false]) {
 g=fresh(solo)
 const cash=structuredClone(g.national_brp), initial=g.airbases.length
 assert.ok(v(g).actions.place_airbase.includes('de'))
 refused(g,'Observer','place_airbase','de')
 if(!solo)refused(g,'AW','place_airbase','de')
 g=act(g,'place_airbase','de')
 assert.equal(g.state,'airbase_destination');assert.equal(v(g).actions.finish_air,undefined)
 assert.ok(v(g).actions.deploy.length)
 const targets=v(g).actions.deploy
 assert.ok(targets.every(x=>!g.airbases.some(b=>b.hex===Number(x))))
 const empty=targets.find(x=>!D.hex_city[x]&&!D.hex_port[x])
 assert.ok(empty,'ordinary land can host a base')
 g=act(g,'cancel_airbase');assert.equal(g.airbases.length,initial)
 assert.equal(v(g).airbase_remaining.de,2)
 g=act(g,'place_airbase','de');refused(g,g.active,'deploy','0')
 g=act(g,'deploy',empty)
 assert.equal(g.airbases.length,initial+1);assert.equal(v(g).airbase_remaining.de,1)
 assert.deepEqual(g.national_brp,cash)
 const base=g.airbases.at(-1);assert.equal(base.hex,Number(empty))
 // Own aircraft can stage to the new facility immediately.
 const neighboring=D.all_hexes.find(x=>Array.from({length:6},(_,d)=>R._t.getNeighbor(Number(empty),d)).includes(x)&&D.hex_nation[x]==='de')
 assert.ok(neighboring)
 const trial=structuredClone(g);trial.air=[{id:'A999',nation:'de',code:'aaf',cf:5,hex:neighboring,moved:0}]
 act(trial,'select_air','A999');assert.ok(v(trial).actions.air_move.includes(empty))
 const ally=structuredClone(g)
 ally.diplomacy.belligerents.push('it')
 ally.air=[{id:'A999',nation:'it',code:'aaf',cf:1,hex:neighboring,moved:0}]
 act(ally,'select_air','A999')
 assert.ok(!v(ally).actions.air_move.includes(empty),'ally cannot use newly placed base in same phase')
 const isolated=structuredClone(g)
 isolated.control[Number(empty)]='pl'
 isolated.airbases=isolated.airbases.filter(b=>b.hex!==Number(empty))
 act(isolated,'place_airbase','de')
 assert.ok(!v(isolated).actions.deploy.includes(empty),'enemy control prohibits placement')
 g=JSON.parse(JSON.stringify(g));g=act(g,'undo')
 assert.equal(g.airbases.length,initial);assert.equal(g.state,'airbase_destination')
 g=act(g,'deploy',empty);g=act(g,'place_airbase','de')
 assert.ok(!v(g).actions.deploy.includes(empty))
 g=act(g,'deploy',v(g).actions.deploy[0])
 assert.equal(v(g).airbase_remaining.de,0)
 assert.ok(!v(g).actions.place_airbase?.includes('de'))
 refused(g,g.active,'place_airbase','de')
 g=act(g,'finish_air');assert.ok(!v(g).actions.place_airbase?.includes('de'),'quota shared across movement segments')
}
for(const scenario of ['Europe','A3R Europe (Prototype)']){
 const old=R.setup(92,scenario,{solo:true});assert.equal(v(old).actions.place_airbase,undefined)
}
g=fresh();g.phasing='AW';g.active='Solo'
assert.ok(!v(g).actions.place_airbase?.includes('us'),'US needs war with Germany')
console.log('M27 double-city capacity; airbase placement, plain land, staging, quotas, stock, duplicate/role checks, cancel, undo/save and legacy isolation')
