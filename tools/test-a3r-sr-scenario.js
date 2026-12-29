const assert=require('node:assert/strict'),R=require('../rules'),D=require('../data');
for(const solo of [false,true]) {
 let g=R.setup(1,'A3R SR Test',{solo});
 const act=(a,x)=>{g=R.action(g,g.active,a,x)},v=()=>R.view(g,g.active);
 const dest=String(D.all_hexes.find(x=>D.hex_city_name[x]==='Plymouth'));
 for(const id of ['N1','N2']){act('select_redeploy',id);assert.ok(v().actions.redeploy.includes(dest));act('redeploy',dest)}
 assert.equal(g.sr_used.uk,1);
 act('finish_nr');assert.equal(g.phasing,'AS');act('finish_nr');assert.equal(g.phasing,'AW');
 assert.equal(v().sr_remaining.uk,8);
 for(const id of ['A1','A2']){act('select_redeploy',id);assert.ok(v().actions.redeploy.includes(dest));act('redeploy',dest)}
 assert.equal(g.sr_used.uk,2);
 const id=v().actions.select_redeploy.find(x=>x.startsWith('U'));
 assert.ok(id);act('select_redeploy',id);act('redeploy',v().actions.redeploy[0]);assert.equal(g.sr_used.uk,3);
 act('finish_sr');assert.equal(g.phasing,'AS');act('finish_sr');assert.equal(g.turn,1);assert.equal(g.phasing,'AX');
 assert.equal(g.state,'move');assert.equal(g.segment,'air');
}
console.log('SR scenario: fleet+air grouping, ground shared quota, Allied handoffs and next season passed');
