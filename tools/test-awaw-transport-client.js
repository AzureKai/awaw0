"use strict"
// Frontend/engine contract test, NOT a real-browser or WebSocket test.
// Executes actual play.js UI and the installed RTT client's click/send helpers.
const assert = require("node:assert/strict")
const fs = require("node:fs"), path = require("node:path"), vm = require("node:vm")
const R = require("../rules")
const source = fs.readFileSync(path.join(__dirname, "../play.js"), "utf8")
const clientFile = process.env.RTT_CLIENT_PATH || path.resolve(__dirname, "../../server/public/common/client.js")
const client = fs.readFileSync(clientFile, "utf8")
function section(text, start, end) {
  const a = text.indexOf(start), b = text.indexOf(end, a + start.length)
  assert.ok(a >= 0 && b > a, `Source boundary missing: ${start}`)
  return text.slice(a,b)
}
const phases = ["finish_air","finish_naval","end_movement","end_combat","finish_construction","finish_ground_redeployment","finish_nr","finish_sr","end_redeployment"]
for (const solo of [true,false]) {
  let game = R.setup(73,"AWAW Europe (Foundation)",{solo})
  const act = action => { game = R.action(game,game.active,action) }
  for(let i=0;i<4;i++) act("finish_setup")
  require("./mobilization-fixture")(game)
  for(const action of phases) act(action)
  require("./mobilization-fixture")(game)
  for(const action of phases.slice(0,6)) { act(action); act(action) }
  assert.equal(game.state,"naval_redeployment"); assert.equal(game.phasing,"AW")
  const elements = Object.create(null), messages = []
  function element() {
    return { hidden:false,disabled:false,textContent:"",listeners:{},
      addEventListener(name,fn) { this.listeners[name]=fn },
      prepend(child) { elements[child.id]=child } }
  }
  elements.actions=element(); elements.transport_status=element()
  const noop=()=>{}
  const ctx={ document:{ getElementById:id=>elements[id]||null, createElement:element },
    params:{mode:"play"},game_cookie:1,merge_button_ids:new Set(),assets_ready:false,
    send_message:(verb,args)=>messages.push(JSON.parse(JSON.stringify([verb,args]))),
    ensure_view_units:noop,update_move_targets:noop,update_overflow:noop,update_combat_hexes:noop,
    render_turn_marker:noop,render_scheduled_counters:noop,render_control_layer:noop,update_land_supply_summary:noop }
  vm.createContext(ctx)
  vm.runInContext(section(client,"function action_button_with_argument_imp(","function confirm_send_action("),ctx)
  vm.runInContext(section(source,"function phase_action_button(","function turn_status_text("),ctx)
  function update(role=game.active) { ctx.view=JSON.parse(JSON.stringify(R.view(game,role)));ctx.on_update() }
  function click(id) {
    const el=elements[id];assert.ok(el && !el.hidden && !el.disabled,`Button unavailable: ${id}`)
    el.listeners.click({})
  }
  function receive() {
    const [kind,[action,arg,cookie]]=messages.shift()
    assert.equal(kind,"action");assert.equal(cookie,ctx.game_cookie)
    game=R.action(game,game.active,action,arg)
    ctx.game_cookie++;update()
  }
  const button=k=>`redeploy_transports_${k}_button`
  update()
  assert.equal(elements[button(5)].hidden,true,"current allocation hidden")
  assert.equal(elements[button(2)].hidden,false)
  click(button(2));click(button(2))
  assert.equal(messages.length,1,"pending response suppresses double click")
  assert.deepEqual(messages[0],["action",["redeploy_transports","2",1]])
  receive()
  assert.match(elements.transport_status.textContent,/大西洋 17，印度洋 8，未建造 5，总池 30/)
  assert.match(elements.transport_status.textContent,/本回合开始：大西洋 20 \/ 印度洋 5/)
  assert.equal(elements[button(2)].hidden,true)
  assert.equal(elements[button(5)].hidden,false)
  click("undo_button");receive()
  assert.match(elements.transport_status.textContent,/大西洋 20，印度洋 5/)
  click(button(0));receive()
  game=JSON.parse(JSON.stringify(game));update()
  assert.match(elements.transport_status.textContent,/大西洋 15，印度洋 10/)
  assert.match(elements.transport_status.textContent,/本回合开始：大西洋 20 \/ 印度洋 5/)
  update("Observer")
  for(let k=0;k<=5;k++) assert.equal(elements[button(k)].hidden,true,"observer buttons cleared")
  const before=messages.length
  elements[button(3)].listeners.click({})
  assert.equal(messages.length,before,"stale callback cannot send observer action")
  update();click("finish_nr_button");receive()
  assert.equal(game.phasing,"AS")
  for(let k=0;k<=5;k++) assert.equal(elements[button(k)].hidden,true,"AW controls cleared on AS handoff")
  elements[button(3)].listeners.click({})
  assert.equal(messages.length,0)
  click("finish_nr_button");receive()
  assert.equal(game.state,"strategic_redeployment")
  assert.match(elements.transport_status.textContent,/大西洋 15，印度洋 10/)
  game=R.setup(73,"A3R SR Test",{solo});update()
  assert.equal(elements.transport_status.hidden,true)
  assert.equal(elements.transport_status.textContent,"")
  for(let k=0;k<=5;k++) assert.equal(elements[button(k)].hidden,true)
  // Newly added airbase controls use the same production button/send path.
  game=R.setup(73,"AWAW Mobilization Economy Test",{solo})
  game=R.action(game,game.active,"begin_mobilization_test")
  game=require("./mobilization-fixture")(game);update()
  click("place_airbase_de_button");receive()
  assert.equal(game.state,"airbase_destination")
  assert.equal(elements.finish_air_button.hidden,true)
  const target=ctx.view.actions.deploy[0], baseCount=game.airbases.length
  ctx.send_action("deploy",target);receive()
  assert.equal(game.airbases.length,baseCount+1)
  assert.equal(game.state,"move")
  click("undo_button");receive()
  assert.equal(game.airbases.length,baseCount)
  click("cancel_airbase_button");receive()
  assert.equal(game.state,"move")

  for (const phase of phases.slice(0,3)) { act(phase);update() }
  for (const action of ["end_combat","end_redeployment"]) {
    const first=action+"_button", confirm=action+"_inline_confirm", cancel=action+"_inline_cancel"
    click(first)
    assert.equal(messages.length,0)
    click(cancel)
    assert.equal(elements[first].hidden,false)
    assert.equal(elements[confirm].hidden,true)
    click(first);update()
    assert.equal(elements[confirm].hidden,true,"new server view clears confirmation even for the same action")
    elements[confirm].listeners.click({})
    assert.equal(messages.length,0)
    click(first);click(confirm)
    elements[confirm].listeners.click({})
    assert.equal(messages.length,1)
    receive()
    assert.equal(elements[confirm].hidden,true)
    if (action === "end_combat") {
      assert.equal(game.segment,"construction")
      for (const phase of phases.slice(4,-1)) { act(phase);update() }
    } else assert.equal(game.phasing,"AW")
  }
}
console.log("Transport client contract: real button callbacks/send guards, duplicate suppression, state redraw, undo/save, observer/stale clicks, allied handoff and A3R cleanup (simulated DOM)")
