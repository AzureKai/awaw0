"use strict"

const assert = require("node:assert/strict")
const fs = require("node:fs"), vm = require("node:vm")
const path = require("node:path")
const R = require("../rules"), D = require("../data")
const scenario = "AWAW Europe (Foundation)"
const fleets = game => game.naval.filter(n => n.opening_tf)
const port = name => D.all_hexes.find(x => D.hex_port[x] && D.hex_city_name[x] === name)
const reload = game => JSON.parse(JSON.stringify(game))
const activeView = game => R.view(game, game.active)
const act = (game, action, arg) => R.action(game, game.active, action, arg)
const reject = (game, role, action, arg) => {
  const before = JSON.stringify(game)
  assert.equal(JSON.stringify(R.action(game, role, action, arg)), before)
}

assert.equal(fleets(R.setup(42, scenario, {})).length, 14)
assert.equal(fleets(R.setup(42, scenario, { fleet_opening: false })).length, 14)
assert.equal(fleets(R.setup(42, "A3R SR Test", { fleet_opening: true })).length, 0)
assert.equal(fleets(R.setup(42, "AWAW Mobilization Economy Test", { fleet_opening: true })).length, 14)

for (const solo of [true, false]) {
  let game = R.setup(42, scenario, { solo, fleet_opening: true })
  const fleet = id => fleets(game).find(n => n.opening_tf.id === id)
  assert.equal(fleets(game).length, 9)
  assert.equal(new Set(game.naval.map(n => n.id)).size, game.naval.length)
  assert.equal(game.naval.filter(n => n.opening_transport).reduce((sum, n) => sum + n.cf, 0), 25)
  const german = fleet("DE-NORTH").id
  const british = fleet("GB-MED").id
  const soviet = fleet("SU-BLACK").id
  const counters = activeView(game).units.filter(u => u.task_force)
  assert.ok(counters.some(u => u.id === german && u.fixed_face === "de_tf1.png" && u.level === 14 && u.grid === String(port("Wilhelmshaven"))))
  assert.deepEqual(counters.find(u => u.id === german).fleet_factors, { fastCapital: 6, cruiser: 4, destroyer: 4 })
  assert.equal(new Set(counters.map(u => u.fixed_face)).size, 9)
  for (const u of counters) assert.ok(fs.existsSync(path.join(__dirname, "../images/NAVAL", u.fixed_face)), u.fixed_face)
  reject(game, game.active, "setup_select", german)

  game = act(game, "finish_setup")
  assert.equal(game.phasing, "AX")
  reject(game, "Observer", "setup_select", german)
  reject(game, game.active, "setup_select", british)
  if (!solo) reject(game, "AW", "setup_select", german)
  game = act(game, "setup_select", german)
  assert.equal(activeView(game).sel, german)
  assert.deepEqual(activeView(game).actions.deploy, [String(port("Kiel"))])
  reject(game, game.active, "deploy", String(port("Brest")))
  const occupied = structuredClone(game)
  occupied.naval.push({ id:"N99", cf: 40, nation:"de", hex:port("Kiel") })
  assert.equal(activeView(occupied).actions.deploy, undefined)
  reject(occupied, occupied.active, "deploy", String(port("Kiel")))
  const captured = structuredClone(game)
  captured.control[port("Kiel")] = "uk"
  reject(captured, captured.active, "deploy", String(port("Kiel")))
  game = act(game, "deploy", String(port("Kiel")))
  assert.equal(fleet("DE-NORTH").hex, port("Kiel"))
  game = act(reload(game), "undo")
  assert.equal(fleet("DE-NORTH").hex, port("Wilhelmshaven"))
  game = act(game, "deploy", String(port("Kiel")))

  game = act(game, "finish_setup")
  assert.equal(game.phasing, "AW")
  assert.equal(fleet("GB-MED").hex, port("Alexandria"))
  game = act(game, "setup_select", british)
  game = act(game, "deploy", String(port("Gibraltar")))
  game = act(game, "finish_setup")
  assert.equal(game.phasing, "AS")
  game = act(game, "setup_select", soviet)
  reject(game, game.active, "deploy", String(port("Leningrad")))
  game = act(game, "deploy", String(port("Odessa")))
  game = act(reload(game), "finish_setup")
  require("./mobilization-fixture")(game)
  assert.equal(game.state, "move")
  assert.equal(fleet("DE-NORTH").hex, port("Kiel"))
  assert.equal(fleet("GB-MED").hex, port("Gibraltar"))
  assert.equal(fleet("SU-BLACK").hex, port("Odessa"))
  reject(game, game.active, "setup_select", german)
  game = act(game, "finish_air")
  assert.ok(activeView(game).actions.select_naval.includes(german))
}

const createPage = fs.readFileSync(require.resolve("../create.html"), "utf8")
assert.match(createPage, /<input type="checkbox" id="fleet_opening" name="fleet_opening" value="true">/)
assert.match(createPage, /<input type="checkbox" id="opening_inventory" name="opening_inventory" value="true">/)
const selector = { value: scenario }, checkbox = {}, inventory = {}
vm.runInNewContext(createPage.split("<script>")[1].split("</script>")[0], {document:{
  querySelector: () => selector,
  querySelectorAll: () => [],
  getElementById: id => ({ fleet_opening: checkbox, opening_inventory: inventory })[id] || null,
}})
assert.equal(checkbox.disabled, false)
assert.equal(inventory.disabled, false)
selector.value = "A3R SR Test"
selector.onchange()
assert.equal(checkbox.disabled, true)
assert.equal(inventory.disabled, true)

const client = fs.readFileSync(require.resolve("../play.js"), "utf8")
const sent = []
const tfUnit = { id: "N5", nation: "de", grid: String(port("Wilhelmshaven")), task_force: true, fixed_face: "de_tf1.png", level: 14 }
const element = { u: tfUnit, style: {}, dataset: {} }
const sandbox = {
  unit_view_state: 0, unit_SIZE: 71, bevel_cls: () => "ax", cell_of: () => ({}), focus_stack: () => true,
  view: { phase: "setup", actions: { setup_select: [tfUnit.id] } },
  send_action: (...args) => sent.push(args),
}
vm.createContext(sandbox)
vm.runInContext(client.slice(client.indexOf("function get_face("), client.indexOf("function my_side(")), sandbox)
vm.runInContext(client.slice(client.indexOf("function on_mouse_unit("), client.indexOf("function bind_unit_click(")), sandbox)
sandbox.apply_face(element, tfUnit)
assert.equal(element.style.backgroundImage, 'url("images/NAVAL/de_tf1.png")')
const click = target => sandbox.on_mouse_unit({ type:"mousedown", button:0, stopPropagation(){}, currentTarget:target })
click(element)
assert.deepEqual(sent.pop(), ["setup_select", tfUnit.id])
const destination = String(port("Kiel"))
sandbox.view = { phase:"setup", sel:tfUnit.id, actions:{deploy:[destination]} }
click({u:{id:"U0001",grid:destination}})
assert.deepEqual(sent.pop(), ["deploy", destination], "counter above a target still sends port deployment")

function node() {
  return { children: [], hidden: false, textContent: "",
    appendChild(child) { this.children.push(child) },
    replaceChildren() { this.children = [] },
    addEventListener(event, callback) { this[event] = callback },
  }
}
const panel = node(), list = node()
sandbox.document = {
  createElement: node,
  getElementById: id => ({ fleet_setup_panel: panel, fleet_setup_list: list })[id],
}
sandbox.hex_city_name = D.hex_city_name
sandbox.hex_name = D.hex_name
vm.runInContext(client.slice(client.indexOf("function update_fleet_setup_panel("), client.indexOf("function turn_status_text(")), sandbox)
let preview = R.setup(42, scenario, { solo: true, fleet_opening: true })
preview = act(preview, "finish_setup")
const show = (role = preview.active) => {
  sandbox.view = R.view(preview, role)
  sandbox.update_fleet_setup_panel()
}
const label = "北海水面舰队"
const row = () => list.children.find(item => item.textContent.includes(label) || item.children[0]?.textContent.includes(label))
show("Observer")
assert.equal(panel.hidden, false)
assert.equal(row().children.length, 0, "observer sees a read-only row")
show()
assert.match(row().children[0].textContent, /14.*Wilhelmshaven/)
row().children[0].click()
let [verb, arg] = sent.pop()
assert.equal(verb, "setup_select")
preview = act(preview, verb, arg)
show()
const portButton = row().children[0].children[0].children[0]
assert.equal(portButton.textContent, "改驻 Kiel")
portButton.click()
;[verb, arg] = sent.pop()
assert.deepEqual([verb, arg], ["deploy", destination])
preview = act(preview, verb, arg)
show()
assert.match(row().children[0].textContent, /14.*Kiel/)
preview = act(preview, "undo")
show()
assert.match(row().textContent, /14.*Wilhelmshaven/)
preview = act(preview, "cancel_setup")
for (let i = 0; i < 3; i++) preview = act(preview, "finish_setup")
show()
assert.equal(panel.hidden, true)
assert.equal(list.children.length, 0)
console.log("Fleet opening option: form gating, default/opt-in, Solo/multiplayer setup, alternative ports, capacity, control, undo and naval turn entry")
