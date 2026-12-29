"use strict"
// Classic Europe, §§39.22, 50.1–5, 82.5–6, 83.2, 84.2.
const A = require("./awaw-foundation")
const D = require("./data")
const { cities } = require("./awaw-regions")
const { atWar } = A
const major = n => Object.hasOwn(A.opening,n)
const axis = n => A.side(n) === "AX"
const factions = { AX:["de","it"], AW:["uk","fr","us"], AS:["ru"] }
const names = exports.names = { de:"德国",it:"意大利",uk:"英国",fr:"法国",us:"美国",ru:"苏联",pl:"波兰",
  be:"比利时",lu:"卢森堡",nl:"荷兰",dm:"丹麦",no:"挪威",sy:"瑞典",fi:"芬兰",bg:"保加利亚",
  hu:"匈牙利",ro:"罗马尼亚",yu:"南斯拉夫",gr:"希腊",tu:"土耳其",pe:"波斯",es:"西班牙",
  pt:"葡萄牙",ie:"爱尔兰",bs:"波罗的海三国",ab:"阿拉伯",ag:"阿尔及利亚",tn:"突尼斯",mo:"摩洛哥",
  li:"利比亚",ls:"黎巴嫩与叙利亚",eg:"埃及",ps:"巴勒斯坦" }
const colonies = { ag:"fr",tn:"fr",mo:"fr",ls:"fr",li:"it",eg:"uk",ps:"uk" }
const groups = { be_lu:["be","lu"], dm_no:["dm","no"] }
const targets = [...Object.keys(names),...Object.keys(groups)]
const capitals = {
  be:["Brussels"],lu:["Luxembourg"],nl:["The Hague"],dm:["Copenhagen"],no:["Oslo"],sy:["Stockholm"],
  fi:["Helsinki"],bg:["Sofia"],hu:["Budapest"],ro:["Bucharest"],yu:["Belgrade"],gr:["Athens"],
  tu:["Ankara"],pe:["Tehran"],es:["Madrid","Tangier"],pt:["Lisbon"],ie:["Dublin"],
  bs:["Riga","Parnu","Tallinn"],pl:["Warsaw"]
}
const byNation = exports.country = n => ({tr:"tu",lb:"lu",po:"pl"}[n] || n)
exports.capitals = n => (capitals[n] || []).map(c => cities.get(c))
const roster = { be:[1],nl:[1],no:[0],fi:[1],bg:[1],hu:[1],yu:[1],gr:[1,1,2],
  ro:[1,0,2],sy:[1,1,2],tu:[2,2,2],es:[2,3,3] }
exports.force = n => {
  const [air,ca,dd] = roster[n] || []
  const nation = n === "tu" ? "tr" : n
  const out = []
  for (let u = 0; u < D.unit_nation.length; u++)
    if (D.unit_nation[u] === nation && !D.unit_partisan[u]) out.push({kind:"ground",u,nation,face:D.unit_appearance[u]})
  out.sort((a,b) => D.unit_attack[b.u] - D.unit_attack[a.u])
  if (air) out.push({kind:"air",nation,cf:air,code:"aaf"})
  if (ca) out.push({kind:"naval",nation,cf:ca,code:"ca"})
  if (dd) out.push({kind:"naval",nation,cf:dd,code:"dd"})
  return out
}
exports.initial = () => ({ rev:0, minors:{}, history:[], last:[], open:false })
function creditor(g,n) {
  const rel = g.annual.minors[n]
  return colonies[n] || (rel && rel.kind !== "economic" ? rel.power : null) ||
    g.foreign.minors[n]?.conqueror || n
}
function available(g,n) {
  const base = g.national_brp_base[n] - (g.annual.limitBasis?.[n]?.loss || 0) - (n === "uk" ? 40 : 0)
  return g.national_brp[n] + (g.turn >= 2 && !["fr","it"].includes(n) ? Math.max(0,base) : 0)
}
function reason(g,by,n,p) {
  const d = g.diplomacy
  if (by === n || major(n) && axis(by) === axis(n) || n === "pl" && by !== "de") return "同盟或受保护"
  if (atWar(d,by,n)) return "已交战"
  if (d.surrendered?.includes(by) || d.surrendered?.includes(n)) return "已投降"
  if (major(n)) {
    if (by === "it") {
      if (n === "ru") return "意大利不能对苏宣战"
      if (!g.turn || atWar(d,"us","de")) return "意大利参战时点受限"
    }
    if (by === "us" && (n !== "de" || p.usat < 50)) return "对德需有效美轴张力达到 50"
    if (by === "ru" && !atWar(d,"ru","de")) {
      if (n === "it") return "须先对德宣战"
      if (p.rgt < 50) return "苏德张力未达 50"
    }
    return
  }
  if (g.foreign.minors[n]) return "已有交战关系"
  if (by === "de" && !g.turn) return "1939 秋禁止德国对小国宣战"
  if (by === "it" && !["gr","yu","pe","ab"].includes(n)) return "不在意大利目标范围"
  if (by === "us" && !atWar(d,"us","de")) return "美国尚未与德国交战"
  if (by === "ru") {
    if (!["bs","bg","fi","gr","hu","pe","ro","tu","yu"].includes(n)) return "不在苏联目标范围"
    const threshold = g.annual.minors[n]?.power === "de" ? 35 : 25
    if (!atWar(d,"ru","de") && p.rgt < threshold) return "苏德张力未达 " + threshold
  }
  if (!capitals[n] || exports.capitals(n).some(x=>!x)) return "缺少征服地点"
}
function option(g,p,by,id) {
  const raw = groups[id] || [id]
  const nations = [...new Set(raw.map(n => creditor(g,n)))]
  const target = nations[0]
  const cost = major(target) ? ([by,target].includes("de") && [by,target].includes("us") ? 0 : 35) : 10
  const label = raw.map(n=>names[n]).join("＋") + (raw.length === 1 && target !== id ? " → " + names[target] : "")
  const rows = p.rows.filter(r => r.by === by)
  const chosen = rows.some(r => r.id === id)
  const balance = g.national_brp[by] - rows.reduce((v,r)=>v+r.cost,0)
  let disabled = raw.length > 1 && nations.some(major) ? "一国已受大国控制" :
    nations.map(n=>reason(g,by,n,p)).find(Boolean)
  if (!disabled && p.rows.some(r => nations.some(n => r.nations.includes(n)) ||
    (by === "it" && major(target) && r.by === by && major(r.target)) ||
    (target === "it" && ["uk","fr"].includes(by) && ["uk","fr"].includes(r.by) && r.target === "it")))
    disabled = "目标已包含在本次宣战中"
  if (available(g,by) - (g.national_brp[by]-balance) < cost) disabled = "超出本国可付额度"
  return { by,id,label,target,nations,cost,chosen,balance,disabled:chosen ? null : disabled || null }
}
exports.start = g => {
  const f = g.foreign
  if (!f) return
  f.open = true
  f.rev++
  f.last = []
  for (const [n,m] of Object.entries(f.minors)) {
    if (m.conqueror || m.associated || !m.survived) continue
    const power = m.seat === "AX" ? "de" : "uk"
    if (!atWar(g.diplomacy,m.by,power)) continue
    m.associated = power
    g.diplomacy.sponsors[n] = power
    g.annual.minors[n] = { power,kind:"associate" }
    for (const pair of g.diplomacy.wars.slice()) if (pair.includes(power)) addWar(g.diplomacy,n,pair.find(v=>v!==power))
  }
}
exports.begin = g => {
  const f = g.foreign
  f.open = false
  f.rev++
  f.pending = { origin:g.phasing, seat:g.phasing, step:"draft", rows:[],
    usat:g.annual.effective?.USAT ?? g.tension.USAT, rgt:g.tension.RGT }
}
exports.view = g => {
  const f = g.foreign, p = f.pending
  const ticket = [g.turn,f.rev,p?.seat || g.phasing].join(":")
  const v = {ticket,actions:[],step:p?.step || "open",seat:p?.seat || g.phasing}
  const offer = suffix => v.actions.push(ticket+":"+suffix)
  if (!p) offer("open")
  else if (p.step === "draft") {
    v.usat = p.usat
    v.rgt = p.rgt
    v.countries = factions[p.seat].map(by=>{
      const choices = targets.map(n=>option(g,p,by,n))
      for (const r of choices) if (!r.disabled) offer(by+":"+r.id)
      return {by,choices,balance:choices[0].balance,credit:available(g,by)-g.national_brp[by]}
    })
    offer("confirm")
    if (p.seat === p.origin) offer("cancel")
  } else if (p.step === "support" || p.step === "escalate") {
    v.target = p.rows[p.question].target
    if (p.step === "support") { offer("support"); offer("decline") }
    else {
      if (available(g,"ru") >= 35) offer("escalate")
      offer("withdraw")
    }
  } else {
    v.country = p.queue[0]
    v.piece = p.force[0]
    v.left = p.force.length
    if (!v.piece) offer("ready")
    else {
      for (const x of p.hexes) offer("place:"+x)
      if (!p.hexes.length) offer("eliminate")
      if (p.placed.length) offer("undo")
    }
  }
  return v
}

function addWar(d,a,b) {
  if (a !== b && !atWar(d,a,b)) d.wars.push([a,b])
  for (const n of [a,b]) if (!d.belligerents.includes(n)) d.belligerents.push(n)
}
function apply(g,rows) {
  const d = g.diplomacy, f = g.foreign
  d.sponsors ||= {}
  d.independent ||= []
  for (const row of rows) for (const n of row.nations) {
    if (row.revoked?.includes(n) || row.withdrawn) continue
    addWar(d,row.by,n)
    if (!major(n)) {
      f.minors[n] ||= { by:row.by, turn:g.turn, seat:axis(row.by) ? "AW":"AX" }
    }
  }
  // §50.521–524. Independent wars do not automatically activate alliance partners.
  for (const n of ["ru","it","us"]) if (d.belligerents.includes(n)) {
    const independent = !Object.keys(A.opening).some(other=>atWar(d,n,other))
    d.independent = d.independent.filter(k=>k!==n)
    if (independent) d.independent.push(n)
  }
  const partners = n => d.belligerents.filter(other => A.friendly(d,n,other))
  for (const [a,b] of d.wars.slice()) {
    if (a === "ru" || b === "ru") continue
    for (const left of partners(a)) for (const right of partners(b)) {
      if (left !== "ru" && right !== "ru" && !A.friendly(d,left,right)) addWar(d,left,right)
    }
  }
}
function charge(g,row,io) {
  if (row.cost) io.pay(row.by,-row.cost,"declaration")
  row.transaction = row.cost ? g.transaction_seq : null
  row.turn = g.turn
  row.evidence = {}
  row.revoked = []
}
function prepare(g,io) {
  const f = g.foreign, p = f.pending
  const next = p.rows.findIndex(r=>r.by==="ru" && !r.responded && !major(r.target) &&
    !atWar(g.diplomacy,"ru","de") && !p.rows.some(e=>e.by==="ru" && e.target==="de") &&
    (["fi","ro","tu"].includes(r.target) || g.annual.minors[r.target]?.power==="de"))
  if (next >= 0) {
    p.question = next
    p.step = "support"
    p.seat = "AX"
    return
  }
  f.before = JSON.parse(JSON.stringify(g.diplomacy))
  apply(g,p.rows)
  f.last = p.rows
  p.queue = []
  for (const r of p.rows) {
    if (r.withdrawn) continue
    g.declarations.push({turn:g.turn, by:r.by, target:r.target, nations:r.nations, transaction:r.transaction})
    io.log(names[r.by]+" 对 "+r.label+" 宣战，支付 "+r.cost+" BRP。")
    for (const n of r.nations) if (!major(n)) p.queue.push(n)
  }
  io.events()
  return nextMinor(g,io)
}
function nextMinor(g,io) {
  const p = g.foreign.pending
  while (p.queue.length) {
    const n = p.queue[0]
    p.step = "deploy"
    p.seat = g.foreign.minors[n].seat
    p.force = exports.force(n).filter(piece=>!io.present(piece))
    p.placed = []
    if (!p.force.length) { p.queue.shift(); continue }
    p.hexes = io.targets(n,p.force[0],true)
    return
  }
  delete g.foreign.pending
}
exports.act = (g,arg,io) => {
  const f = g.foreign
  const v = exports.view(g)
  if (!v.actions.includes(arg)) return
  const [key,id] = arg.slice(v.ticket.length+1).split(":")
  if (key === "open") return exports.begin(g)
  const p = f.pending
  f.rev++
  if (key === "cancel") {
    f.open = true
    delete f.pending
  } else if (key === "confirm") {
    if (p.seat === "AW") { p.seat = "AS"; return }
    for (const row of p.rows) charge(g,row,io)
    return prepare(g,io)
  } else if (p.step === "draft") {
    const r = option(g,p,key,id)
    if (r.chosen) p.rows = p.rows.filter(e=>e.by!==key || e.id!==id)
    else p.rows.push({ by:key, id, label:r.label, target:r.target, nations:r.nations, cost:r.cost })
  } else if (p.step === "deploy") {
    if (key === "ready") {
      p.queue.shift()
      return nextMinor(g,io)
    }
    if (key === "undo") {
      const last = p.placed.pop()
      if (last.x) io.remove(last)
      p.force.unshift(last.piece)
    } else {
      const piece = p.force.shift()
      const x = Number(id) || 0
      const token = x ? io.place(piece,x) : null
      p.placed.push({piece,x,token})
      if (!x) io.log(names[p.queue[0]]+" 无合法部署地点，移除一枚算子。")
    }
    p.hexes = p.force.length ? io.targets(p.queue[0],p.force[0],!p.placed.some(r=>r.x)) : []
  } else {
    const row = p.rows[p.question]
    if (key === "support") { p.step="escalate"; p.seat="AS"; return }
    if (key === "escalate") {
      const war = { by:"ru",id:"de",target:"de",nations:["de"],label:names.de,cost:35 }
      charge(g,war,io)
      p.rows.push(war)
    }
    if (key === "withdraw") {
      row.withdrawn = true
      io.log("苏联撤回对"+row.label+"的宣战，已付费用不退。")
    }
    row.responded = true
    return prepare(g,io)
  }
}

// §50.43: the declaring power or its sponsored minor can meet an obligation, not another major.
exports.note = (g,nation,owner,home,action) => {
  const f = g.foreign
  if (!f?.before || f.pending) return
  const n = byNation(nation)
  home = byNation(home)
  owner = byNation(owner)
  const by = g.diplomacy.sponsors?.[n] || (n==="pl" ? "uk" : major(n) ? n : A.payer(n))
  for (const r of f.last) {
    if (r.by !== by || r.withdrawn) continue
    for (const target of r.nations) {
      const matches = major(target) ? owner === target || (action !== "入境" &&
        (g.diplomacy.sponsors?.[owner] === target || g.annual.minors[owner]?.power === target)) : home === target
      if (matches && !r.evidence[target]) r.evidence[target] = action
    }
  }
}
exports.combat = (g,io) => {
  const f = g.foreign
  if (!f) return
  if (f.before) {
    for (const r of f.last) {
      if (r.withdrawn) continue
      for (const n of r.nations) {
        if (r.evidence[n] || !r.cost) continue
        r.revoked.push(n)
        if (!major(n)) {
          io.clear(n)
          delete f.minors[n]
        }
        if (r.by==="it" && major(n)) f.evacuate = true
        io.log(names[r.by]+" 未履行对"+names[n]+"的行动义务，宣战撤销，费用及张力保留。")
      }
    }
    g.diplomacy = f.before
    delete f.before
    apply(g,f.last)
    f.history.push(...f.last)
  }
  for (const [n,m] of Object.entries(f.minors)) {
    if (m.conqueror || (g.phasing==="AX") !== axis(m.by)) continue
    const xs = exports.capitals(n)
    const captor = g.control[xs[0]]
    if (captor && xs.every(x=>g.control[x] === captor) && atWar(g.diplomacy,captor,n)) {
      m.conqueror = captor
      m.transfer = m.turn === g.turn
      io.clear(n)
      io.log(names[captor]+" 征服"+names[n]+"。")
    } else m.survived = true
  }
}
exports.end = (g,io) => {
  const f = g.foreign
  if (!f) return
  for (const [n,m] of Object.entries(f.minors)) if (m.transfer) {
    for (const x of D.all_hexes) if (byNation(D.hex_nation[x]) === n && !io.enemy(x,m.conqueror))
      g.control[x] = m.conqueror
    delete m.transfer
  }
  if (f.evacuate) {
    if (!atWar(g.diplomacy,"it","uk")) io.evacuate()
    delete f.evacuate
  }
}
