const assert=require('node:assert/strict'), R=require('../rules'),D=require('../data');
for(const solo of [false,true]) {
 let g=R.setup(5,'A3R Europe (Prototype)',{solo});
 const port=n=>D.all_hexes.find(x=>D.hex_city_name[x]===n), start=port('Berlin'), dest=port('Essen');
 Object.assign(g,{state:'strategic_redeployment',active:solo?'Solo':'AX',phasing:'AX',sr_units:[],sr_sent:{},sr_received:{},air_sel:-1,airbases:[],naval:[],post_combat_supply:Array(2020).fill(0)});
 g.units.fill(16);g.air=[{id:'A1',nation:'de',code:'aaf',cf:5,hex:start}];
 const v=()=>R.view(g,g.active),act=(a,x)=>{g=R.action(g,g.active,a,x)};
 g.airbases=[{id:"B1",nation:"de",hex:dest}];g.post_combat_supply[dest]=2;
 assert.ok(v().actions.select_redeploy.includes('A1'));
 act('select_redeploy','A1'); assert.ok(v().actions.redeploy.includes(String(dest)));
 act('finish_sr');assert.equal(g.state,'strategic_redeployment');
 g.post_combat_supply[dest]=1;act('redeploy',String(dest));assert.equal(g.air[0].hex,start);
 g.airbases=[{id:"B1",nation:"de",hex:dest}];g.post_combat_supply[dest]=2;g.sr_used.de=9;act('redeploy',String(dest));assert.equal(g.air[0].hex,start);
 g.sr_used.de=8;act('redeploy',String(dest));assert.equal(g.air[0].hex,dest);assert.equal(g.sr_used.de,9);
 assert.ok(!v().actions.select_redeploy?.includes('A1'));
 g=JSON.parse(JSON.stringify(g));act('undo');assert.equal(g.air[0].hex,start);assert.equal(g.sr_used.de,8);
 act('redeploy',String(dest));assert.equal(g.sr_used.de,9);
 // A new pair of partial counters fills one paid five-factor group.
 g.air=[{id:'A2',nation:'de',code:'aaf',cf:3,hex:start},{id:'A3',nation:'de',code:'aaf',cf:2,hex:start}];
 g.air_sr_groups={};g.air_sr_done=[];g.sr_used.de=8;g.air_sel=-1;
 act('select_redeploy','A2');act('redeploy',String(dest));assert.equal(g.sr_used.de,9);
 act('select_redeploy','A3');act('redeploy',String(dest));assert.equal(g.air[1].hex,dest);assert.equal(g.sr_used.de,9);
 act('undo');assert.equal(g.air[1].hex,start);assert.equal(g.sr_used.de,9);
 // Rule 26.75: arrive at an intermediate base, join another counter and
 // continue together. Moving again must pay for the new journey.
 const third=port('Munich');
 g.air=[{id:'C1',nation:'de',code:'aaf',cf:1,hex:start},{id:'C2',nation:'de',code:'aaf',cf:4,hex:dest}];
 g.airbases.push({id:'B2',nation:'de',hex:third});
 g.post_combat_supply[third]=2;g.sr_ledger={};g.sr_used.de=0;g.air_sel=-1;
 act('select_redeploy','C1');act('redeploy',String(dest));assert.equal(g.sr_used.de,1);
 assert.ok(v().actions.select_redeploy.includes('C1'));
 act('select_redeploy','C1');act('redeploy',String(third));assert.equal(g.sr_used.de,2);
 act('select_redeploy','C2');act('redeploy',String(third));assert.equal(g.sr_used.de,2);
 assert.ok(g.air.every(a=>a.hex===third));
 g=JSON.parse(JSON.stringify(g));act('undo');assert.equal(g.air[1].hex,dest);assert.equal(g.sr_used.de,2);
}
console.log('A3R air SR: selection, full supply, budget, pending selection, save/load and undo passed');

