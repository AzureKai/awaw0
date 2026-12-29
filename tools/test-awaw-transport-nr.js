"use strict"
const assert=require('node:assert/strict'),R=require('../rules'),T=require('../awaw-transports')
const v=g=>R.view(g,g.active)
const act=(g,a,arg)=>{const offered=v(g).actions[a];assert.ok(Array.isArray(offered)?offered.includes(arg):offered===1,`${g.state}/${g.phasing} ${a} ${arg}`);return R.action(g,g.active,a,arg)}
const refused=(g,role,a,arg)=>{const before=JSON.stringify(g);assert.equal(JSON.stringify(R.action(g,role,a,arg)),before)}
const phases=['finish_air','finish_naval','end_movement','end_combat','finish_construction','finish_ground_redeployment','finish_nr','finish_sr','end_redeployment']
for(const solo of [true,false]) {
 let g=R.setup(54,'AWAW Europe (Foundation)',{solo})
 for(let i=0;i<4;i++)g=act(g,'finish_setup')
  require("./mobilization-fixture")(g)
 refused(g,g.active,'redeploy_transports','0')
 for(const a of phases)g=act(g,a)
  require("./mobilization-fixture")(g)
 assert.deepEqual(T.summary(g).turnStart,{turn:0,atlantic:20,indian:5})
 for(const a of phases.slice(0,6)){g=act(g,a);g=act(g,a)}
 assert.equal(g.state,'naval_redeployment');assert.equal(g.phasing,'AW')
 const cash=structuredClone(g.national_brp)
 for(const k of [0,1,2,3,4,5,0]) {
  g=act(g,'redeploy_transports',String(k))
  assert.equal(T.summary(g).atlantic,15+k);assert.equal(T.summary(g).indian,10-k)
  assert.equal(g.naval.filter(n=>n.opening_transport).reduce((sum,n)=>sum+n.cf,0),25)
  assert.deepEqual(T.summary(g).turnStart,{turn:0,atlantic:20,indian:5})
  assert.deepEqual(g.national_brp,cash)
  refused(g,g.active,'redeploy_transports',String(k))
 }
 for(const bad of ['-1','6','2.5','BOX:atl_sw','0 ',2,null])refused(g,g.active,'redeploy_transports',bad)
 refused(g,'Observer','redeploy_transports','2')
 if(!solo)refused(g,'AS','redeploy_transports','2')
 for(const flag of ['damaged','dead','sunk','damage','repair']) {
  const damaged=structuredClone(g);damaged.naval.find(n=>n.opening_transport)[flag]=1
  assert.equal(v(damaged).actions.redeploy_transports,undefined)
 }
 const shortage=structuredClone(g);shortage.naval.find(n=>n.opening_transport).cf--
 assert.equal(v(shortage).actions.redeploy_transports,undefined)
 const extra=structuredClone(g);extra.naval.push({id:'N99',code:'ntr',cf:1,nation:'us',box:'atl_sw',hex:0})
 assert.equal(v(extra).actions.redeploy_transports,undefined)
 g=JSON.parse(JSON.stringify(g));g=act(g,'undo')
 assert.equal(T.summary(g).atlantic,20)
 g=act(g,'redeploy_transports','2')
 g=act(g,'finish_nr');assert.equal(g.phasing,'AS')
 refused(g,g.active,'redeploy_transports','0')
 g=act(g,'finish_nr')
 g=act(g,'finish_sr');g=act(g,'finish_sr')
 g=act(g,'end_redeployment');g=act(g,'end_redeployment')
 assert.equal(g.turn,1)
 for(const a of phases)g=act(g,a)
 assert.deepEqual(T.summary(g).turnStart,{turn:1,atlantic:17,indian:8})
}
assert.equal(T.canRedeploy(R.setup(1,'A3R SR Test',{solo:true})),false)
console.log('AWAW transport NR: public full-turn entry, six distributions, minima, snapshots, undo/save, roles, damaged/extra ships and next-turn activation')
