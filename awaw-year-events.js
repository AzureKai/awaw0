"use strict"
// Diplomacy pp.12–14, §49.84. Persistent events are reversed on liberation;
// status conditions earn their modifier at most once each game turn.
const D = require("./data")
const A = require("./awaw-foundation")
const { cities, ics } = require("./awaw-regions")
const axis = n => A.side(n) === "AX"
const lost = (g, name) => axis(g.control[cities.get(name)])
exports.initial = () => ({ flags:{}, once:{}, log:[], tracked:{AX:false,AW:false,AS:false} })

function change(g, key, rgt, usat) {
  if (!rgt && !usat) return
  g.tension.RGT += rgt
  g.tension.USAT += usat
  const a = g.annual
  if (a.effective?.turn === g.turn) a.effective.USAT += usat
  a.events.log.push({ turn:g.turn, key, rgt, usat })
}

exports.check = (g, phase, ground = []) => {
  const a = g.annual, ev = a?.events
  if (!ev) return
  const ax = g.phasing === "AX"
  function once(id, key, rgt, usat) {
    if (ev.once[id]) return
    change(g,key,rgt,usat)
    ev.once[id] = true
  }
  function status(key, rgt, usat) { once(g.turn + ":" + key,key,rgt,usat) }
  function event(key, on, rgt, usat) {
    if (!!ev.flags[key] === !!on) return
    ev.flags[key] = !!on
    change(g, (on ? "控制 " : "失去 ") + key, on ? rgt : -rgt, on ? usat : -usat)
  }
  const controls = Object.keys(g.control).filter(x => axis(g.control[x]))
  const has = n => controls.some(x => D.hex_nation[x] === n)
  const egypt = controls.some(x => D.hex_nation[x] === "eg" && D.hex_city_name[x])
  for (const [name, delta] of Object.entries({ Paris:2, London:2, Birmingham:1, Manchester:1 }))
    event(name,lost(g,name),delta,delta)
  for (const [name, delta] of Object.entries({ Gibraltar:1, Malta:1, Baghdad:1, Moscow:2, Baku:2,
    Leningrad:1, Stalingrad:1, Maikop:1, Grozny:1 })) event(name,lost(g,name),0,delta)
  for (const name of ics) event(name + " IC",lost(g,name),0,1)
  for (const [n,d] of Object.entries({ fi:1, hu:2, ro:2, bg:2, tu:6 })) event(n,has(n),d,0)
  event("埃及城市",egypt,0,1)
  if (egypt || lost(g,"Madrid") || lost(g,"Gibraltar") || ["ps","tj","ir","ls","pe","tu"].some(has))
    status("地中海及近东",0,1)
  if (ground.includes("uk")) status("轴心进入英国",1,1)
  if (ground.includes("ru")) status("轴心进入苏联",0,1)
  if (phase === "end" && ax && a.pact !== false && !lost(g,"Warsaw") && !a.polandConquered)
    status("波兰未被征服",1,0)
  if (phase === "combat" && ax && lost(g,"Warsaw")) a.polandConquered = true
  if (a.pact === false) status("苏德条约失效",1,0)
  // The initial war pairs are not declarations (§64.3).
  for (const e of [...(g.declarations || []), ...(g.diplomacy.declarations || [])]) {
    if (e.turn !== g.turn || !e.by || !e.target) continue
    const major = !!A.opening[e.target]
    const usat = axis(e.by) ? (major ? 2 : 1) : e.by === "ru" ? (major ? -2 : -1) : -2
    once("war:" + g.turn + ":" + e.by + ":" + e.target, e.by + " 宣战 " + e.target,
      e.by === "ru" && !major ? -1 : 0, usat)
  }
  const surrendered = g.diplomacy.surrendered || []
  if (surrendered.includes("fr")) a.franceFell = true
  if (phase === "start" && ax && surrendered.includes("jp")) status("日本投降",2,2)

  // §§33.422, 33.4424, 33.4624, 33.471. Quantities are fifths of a counter.
  const cap = {
    AX: 10 * ["Berlin","Breslau","Cologne","Essen","Leipzig"].filter(n => {
      const owner = g.control[cities.get(n)]
      return !owner || axis(owner)
    }).length,
    AW: 10 * ["Birmingham","London","Manchester"].filter(n => !lost(g,n)).length,
    AS: 5 * (1 + ["Moscow","Leningrad","Stalingrad","Grozny","Maikop"].filter(n => !lost(g,n)).length)
  }
  ev.cap = cap
  if (phase === "start" && ax && (A.atWar(g.diplomacy,"de","ru") || g.tension.RGT >= 45)) ev.tracked.AX = true
  if (phase === "start" && !ax && a.franceFell) ev.tracked.AW = true
  if (["Maikop","Grozny","Baku"].some(n => lost(g,n))) {
    if (!ev.tracked.AS && a.oilFifths) a.oilFifths.AS = cap.AS
    ev.tracked.AS = true
  } else if (phase === "start" && !ax && a.oilFifths?.AS === 30) ev.tracked.AS = false
  for (const s of ["AX","AW","AS"]) {
    if (!ev.tracked[s]) continue
    if (Number.isFinite(a.oilFifths?.[s])) a.oilFifths[s] = Math.min(a.oilFifths[s],cap[s])
  }
}
exports.base = (g,step) => change(g,"自动与交战国数",step,step)
