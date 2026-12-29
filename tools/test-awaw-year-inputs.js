"use strict"
const assert = require("node:assert/strict")
const A = require("../awaw-foundation")
const Y = require("../awaw-year-start")
const E = require("../awaw-year-events")
const B = require("../awaw-regions")
const R = require("../rules")
const copy = v => JSON.parse(JSON.stringify(v))
const hex = label => B.cities.get(label)
const zero = Object.fromEntries(Object.keys(A.opening).map(n => [n,0]))
const fresh = () => ({
  turn:0, phasing:"AX", annual:Y.initial(), control:{}, tension:{RGT:0,USAT:0},
  diplomacy:A.relationships(), national_brp:A.accounts(), national_brp_base:A.bases(),
  transactions:[], transaction_seq:0
})
let g = fresh()
const pay = (nation,delta,reason) => {
  g.national_brp[nation] += delta
  g.transactions.push({ nation,delta,reason,id:++g.transaction_seq })
}
function phase(turn, side, when) {
  g.turn = turn
  g.phasing = side
  if (when === "start") Y.start(g,()=>5)
  E.check(g,when)
  const season = ["Fall","Winter","Spring","Summer"][turn % 4]
  const rows = B.settle(g,season,when,pay)
  g = copy(g)
  assert.deepEqual(B.settle(g,season,when,pay),[])
  return rows.map(r => [r.nation,r.delta]).sort()
}
function winter(year) {
  Y.freeze(g,year,zero,g.control)
  assert.deepEqual(g.annual.pending.issues,[])
  ++g.turn
  return g.annual.pending.snap
}
const view = () => Y.view(g.annual)
const row = key => view().projects.find(r => r.key === key)
function act(suffix) {
  const v = view(), token = v.ticket + ":" + suffix
  assert.ok(v.actions.includes(token),token)
  Y.act(g,token,pay)
  const saved = JSON.stringify(g)
  g = JSON.parse(saved)
  if (g.annual.pending) {
    assert.equal(Y.act(g,token,pay),undefined)
    assert.equal(JSON.stringify(g),saved)
  }
}
function sign() {
  for (const seat of ["AX","AW","AS"]) {
    assert.equal(view().s,seat)
    if (seat === "AS") {
      assert.ok(!row("rp3") && !row("rp4") && !row("dp_usat") && row("rp28"))
      assert.ok(row("rp12"))
    }
    if (seat === "AW") assert.ok(row("rp29") && !row("rp28"))
    if (!view().actions.includes(view().ticket + ":confirm")) act("suggest")
    assert.deepEqual(view().remaining,{rp:0,dp:0})
    act("confirm")
  }
}

// §64.41: a conquered Poland does not pay Britain. Fall conquest pays in Winter.
phase(0,"AX","start")
g.control[hex("Warsaw")] = "de"
phase(0,"AX","combat")
assert.deepEqual(phase(0,"AW","start"),[])
phase(0,"AW","combat")
assert.deepEqual(phase(1,"AX","start"),[["de",5]])
phase(1,"AX","combat")
g.annual.winterAxis = B.endAxisWinter(g)
phase(1,"AW","start")
g.control[hex("Warsaw")] = "uk"
g.control_events = [{hex:hex("Warsaw"),from:"de",to:"uk",turn:1}]
phase(1,"AW","combat")
const snap = winter(1940)
const right = snap.rights.find(r => r.label === "Warsaw")
assert.deepEqual([right.previous,right.recipient,right.controller,right.contested],["de","de","uk",true])
assert.equal(snap.powers.uk.areas.some(r=>r.label==="Warsaw"),false)
assert.equal(snap.powers.de.dpControl,0,"territorial DPs use winter control")
for(let i=0;i<3;i++) act("confirm")
assert.equal(row("rp2").limit,1)
assert.equal(row("rp21"),undefined)
act("rp2:1")
act("rename:rp2")
const alias = row("rp2").alias
act("dp_rp10:1")
act("rp10:2")
assert.equal(row("dp_rp10").max,1)
assert.equal(row("rp10").max,2)
assert.equal(row("dp_rp25").max,view().third-1)
act("back")
assert.equal(row("rp10").n,0)
act("rp10:2")
sign()
assert.equal(g.annual.history[1940].orders.AX.dp_rp10,1)
assert.equal(g.annual.codes.AX.rp2,alias)
const previous = copy(g)
phase(2,"AX","start")
g.control[hex("Warsaw")] = "de"
assert.deepEqual(phase(2,"AX","combat"),[])
assert.deepEqual(phase(2,"AW","start"),[])
g = previous
phase(2,"AX","start")
assert.deepEqual(phase(2,"AX","combat"),[["de",-20]])
assert.deepEqual(phase(2,"AW","start"),[["uk",20]])
phase(2,"AW","combat")
assert.deepEqual(phase(3,"AX","start"),[])
g.control[hex("Paris")] = "de"
g.control[hex("Lyon")] = "de"
assert.deepEqual(phase(3,"AX","combat"),[["fr",-22]],"30 times .75, one rounding")
assert.equal(A.limit(g,"fr"),Math.floor((g.national_brp_base.fr-30)/3))
const us = g.tension.USAT
E.check(g,"combat")
assert.equal(g.tension.USAT,us)
phase(3,"AW","start")
phase(3,"AW","combat")
assert.deepEqual(phase(4,"AX","start"),[["de",15]])
phase(4,"AX","combat")
phase(4,"AW","start")
const before = g.tension.USAT
g.control[hex("Paris")] = "fr"
phase(4,"AW","combat")
assert.equal(g.tension.USAT,before-2)
assert.equal(A.limit(g,"fr"),Math.floor((g.national_brp_base.fr-10)/3))
phase(5,"AX","start")
assert.deepEqual(phase(5,"AX","combat"),[["de",-5]])
g.annual.winterAxis = B.endAxisWinter(g)
assert.deepEqual(phase(5,"AW","start"),[["fr",5]])
phase(5,"AW","combat")
const next = winter(1941)
assert.deepEqual(next.powers.de.areas.map(r=>r.label),["Lyon"])
assert.ok(next.modifiers.some(m=>m.key==="控制 Paris"))
assert.ok(next.modifiers.some(m=>m.key==="失去 Paris"))
for(let i=0;i<3;i++) act("confirm")
assert.equal(row("rp2").limit,2)
assert.equal(row("rp21").limit,1)
act("rp2:2")
assert.equal(row("rp2").alias,alias)
assert.ok(!view().actions.some(k=>k.endsWith(":rename:rp2")))
sign()
for (const bill of Object.values(g.annual.history)) {
  const spectator = Y.record(bill,"Observer",false)
  assert.deepEqual([spectator.orders,spectator.names,spectator.labels],[{},{},{}])
  for (const seat of ["AX","AW","AS"]) assert.deepEqual(Object.keys(Y.record(bill,seat,false).names),[seat])
}
assert.equal(Y.consume(g.annual,1941,"AX","rp2"),3)
assert.equal(Y.consume(g.annual,1941,"AX","rp2"),0)
assert.equal(Y.consume(g.annual,1940,"AX","dp_rp10"),0)
assert.equal(Y.consume(g.annual,1940,"AX","rp10"),3)
assert.equal(Y.consume(g.annual,1940,"AX","rp10"),0)

// §83.32 first winter conquest vs. an unconfirmed change of control.
for (const conquered of [false,true]) {
  g = fresh()
  g.diplomacy.wars.push(["de","be"])
  g.control[hex("Brussels")] = "de"
  if (conquered) phase(1,"AX","combat")
  g.annual.winterAxis = B.endAxisWinter(g)
  phase(1,"AW","start")
  g.control[hex("Brussels")] = "fr"
  g.control_events = [{hex:hex("Brussels"),from:"de",to:"fr",turn:1}]
  phase(1,"AW","combat")
  const brussels = winter(1940).rights.find(r=>r.label==="Brussels")
  assert.equal(brussels.recipient,conquered ? "de":"fr")
  assert.equal(brussels.contested,conquered)
}

g = fresh()
g.annual.minors.fi = {power:"de",kind:"associate",value:5}
g.annual.minors.hu = {power:"de",kind:"economic",value:5}
assert.deepEqual(phase(3,"AX","start"),[["de",7]])
delete g.annual.minors.hu
assert.deepEqual(phase(3,"AW","start"),[["de",-3]])
g.annual.minors.fi.value = 0
assert.deepEqual(phase(4,"AX","start"),[["de",-2]])

// §33: tracking begins at the appropriate player turn, capacity can fall, exemption can return.
g = fresh()
phase(1,"AX","start")
g.diplomacy.wars.push(["de","ru"])
g.diplomacy.declarations = [{turn:1,by:"de",target:"ru"}]
g.diplomacy.surrendered = ["fr"]
g.control[hex("Grozny")] = "de"
g.control[hex("London")] = "de"
g.control[hex("Leningrad")] = "de"
phase(1,"AX","combat")
assert.equal(g.annual.events.log.filter(e=>e.key==="de 宣战 ru").length,1)
assert.deepEqual(g.annual.events.tracked,{AX:false,AW:false,AS:true})
assert.equal(g.annual.oilFifths.AS,20)
assert.equal(A.limit(g,"ru"),26)
phase(1,"AW","start")
assert.equal(g.annual.oilFifths.AW,20)
g.annual.oilFifths.AW = 1
g.control[hex("Grozny")] = "ru"
phase(1,"AW","combat")
assert.equal(g.annual.events.tracked.AS,true)
winter(1940)
act("confirm")
assert.equal(view().oil,1)
assert.equal(view().rows.reduce((n,r)=>n+r.used,0),1)
act("uk:0")
act("fr:1")
assert.equal(view().rows.find(r=>r.n==="fr").used,1)
act("confirm")
act("confirm")
assert.equal(g.annual.oilFifths.AW,0)
phase(2,"AX","start")
assert.equal(g.annual.events.tracked.AX,true)
g.annual.oilFifths.AS = 30
g.control[hex("Leningrad")] = "ru"
phase(2,"AW","start")
assert.equal(g.annual.events.tracked.AS,false)
delete g.annual.oilFifths.AW
Y.freeze(g,1941,zero,g.control)
assert.ok(Y.view(g.annual).issues.some(s=>s.includes("储油")))
assert.deepEqual(Y.view(g.annual).actions,[])
g = fresh()
delete g.annual.events
delete g.annual.regions
assert.deepEqual(phase(0,"AW","start"),[])
assert.equal(g.national_brp.uk,60)
assert.equal(R.setup(2,"A3R Europe (Prototype)",{solo:true}).annual,undefined)
// Public engine movement on a clear, adjacent hex. Undo must also roll back event modifiers.
let board = R.setup(31,"AWAW Economy & Control Test",{solo:true})
board.annual = Y.initial()
function play(verb,arg) {
  const offer = R.view(board,"Solo").actions[verb]
  assert.ok(Array.isArray(offer) ? offer.includes(arg) : offer === 1, verb)
  board = copy(R.action(board,"Solo",verb,arg))
}
play("finish_air")
play("finish_naval")
const id = board.test_fixture.unit
board.units[Number(id.slice(1))-1] = (hex("Paris")-1) << 8
board.control[hex("Paris")-1] = "de"
play("select_unit",id)
play("move",String(hex("Paris")))
assert.equal(board.tension.USAT,2)
play("undo")
assert.equal(board.tension.USAT,0)
assert.deepEqual(board.annual.events.log,[])
play("move",String(hex("Paris")))
if (board.state === "move_destination") play("stop")
play("end_movement")
play("end_combat")
assert.equal(board.national_brp.fr,30)
assert.equal(A.limit(board,"fr"),13)
assert.equal(R.view(board,"Solo").region_accounts.journal[0].items[0].label,"Paris")

console.log("Y02: contested income, timing, control, oil, tension, aliases, joint caps, carry and privacy OK")
