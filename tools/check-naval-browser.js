"use strict"
/* 本地浏览器验收。仅在内存中运行测试对局，通过 WebSocket 发送真实规则视图。 */
const path = require("node:path")
const fs = require("node:fs")
const http = require("node:http")
const assert = require("node:assert/strict")
const { chromium } = require("playwright")
const R = require("../rules")
const root = path.resolve(__dirname, "../../server/public")
const { WebSocketServer } = require(require.resolve("ws", { paths: [root] }))
const war = process.argv.includes("--war")
const year = process.argv.includes("--year")
const mobilization = process.argv.includes("--mobilization")
const scenario = mobilization ? "AWAW Mobilization Economy Test" : "AWAW Europe (Foundation)"

function battle(solo) {
  const g = R.setup(14, scenario, { solo })
  Object.assign(g, { phasing: "AX", active: solo ? "Solo" : "AX", state: "naval_combat", segment: "naval" })
  const sides = {}
  for (const [side, nation] of [["AX", "de"], ["AW", "uk"]]) {
    const tf = g.naval.find(u => u.nation === nation && u.code === "tf" && u.hex > 0)
    tf.hex = 471
    tf.opening_tf.ships = [{ code: "cv", cf: 3, name: nation + "CV", factor: "fastCarrier" }]
    tf.opening_tf.factors = {}
    sides[side] = [tf.id]
  }
  g.air = [
    { id: "U0", nation: "uk", code: "nas", hex: 519, cf: 3 },
    { id: "U1", nation: "uk", code: "nas", hex: 520, cf: 1 },
    { id: "D1", nation: "de", code: "nas", hex: 520, cf: 1 },
  ]
  R._t.naval_combat_begin(471, sides, "AW")
  return g
}

async function check(browser, solo) {
  const winter = war && require("./declaration-fixture").winter(solo)
  let g = war ? winter.g : mobilization || year ? R.setup(31, scenario, { solo }) : battle(solo)
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://localhost")
    const file = path.resolve(root, "." + url.pathname)
    const mime = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".svg": "image/svg+xml", ".png": "image/png" }
    const type = mime[path.extname(file)]
    if (!file.startsWith(root + path.sep) || !type || !fs.existsSync(file)) {
      res.writeHead(404).end()
      return
    }
    res.writeHead(200, { "Content-Type": type })
    fs.createReadStream(file).pipe(res)
  })
  const ws = new WebSocketServer({ server })
  const roles = solo ? ["Solo"] : year || war ? ["AX", "AW", "AS"] : ["AX", "AW"]
  let serial = 1
  function update(client) {
    const v = R.view(g, client.role)
    client.send(JSON.stringify(["state", { ...v, log_start: 0 }, serial]))
  }
  ws.on("connection", (client, req) => {
    client.role = new URL(req.url, "http://localhost").searchParams.get("role")
    client.send(JSON.stringify(["players", [client.role, roles.map(role => ({ role, name: role })), scenario, { solo }]]))
    update(client)
    client.on("message", data => {
      const [cmd, args] = JSON.parse(data)
      if (cmd !== "action") return
      g = JSON.parse(JSON.stringify(R.action(g, client.role, args[0], args[1])))
      serial++
      for (const c of ws.clients) if (c.readyState === 1) update(c)
    })
  })
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve))
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  const pages = {}
  const errors = []
  try {
    for (const role of roles) {
      const p = pages[role] = await context.newPage()
      p.setDefaultTimeout(7000)
      p.on("pageerror", e => errors.push(e.message))
      p.on("dialog", dialog => { errors.push(dialog.message()); return dialog.dismiss() })
      await p.goto("http://127.0.0.1:" + server.address().port + "/awaw/play.html?game=1&role=" + role)
      await p.waitForFunction(() => window.view != null)
    }
    async function click(selector) {
      const p = pages[g.active]
      const last = serial
      await p.locator(selector).first().click()
      await p.waitForFunction(n => game_cookie > n, last)
      assert.deepEqual(errors, [])
    }
    if (war) {
      const { phases } = require("./declaration-fixture")
      const order = key => click('#war_plan button[data-order="' + key + '"]')
      async function finish(a) {
        if (a === "end_combat" || a === "end_redeployment") {
          await pages[g.active].locator("#"+a+"_button").click()
          await click("#"+a+"_inline_confirm")
        } else await click("#"+a+"_button")
      }
      const initial = g.national_brp.de
      const tension = g.tension.USAT
      await order("open")
      await order("de:be_lu")
      if (!solo) assert.equal(await pages.AW.locator("#war_plan button").count(),0)
      await order("confirm")
      assert.equal(g.active,solo ? "Solo" : "AW")
      await order("place:621")
      await pages[g.active].reload()
      await order("undo")
      for (const x of [621,622,672,570,621]) await order("place:"+x)
      await order("ready")
      assert.equal(g.national_brp.de,initial-10)
      assert.equal(g.tension.USAT,tension+1)
      await finish("finish_air")
      await finish("finish_naval")
      await click('[data-map-unit="'+winter.unit+'"]')
      await click('[data-move-hex="723"]')
      assert.equal(g.foreign.last[0].evidence.lu,"入境")
      if (g.state==="move_destination") await click("#stop_button")
      await finish("end_movement")
      await finish("end_combat")
      const report = pages[g.active].locator("#war_plan .war_report")
      await report.locator("summary").click()
      assert.match(await report.innerText(),/比利时 · 未履行，已撤销/)
      assert.match(await report.innerText(),/卢森堡 · 入境/)
      assert.equal(g.national_brp.de,initial-10)
      assert.equal(g.control[723],"de")
      assert.equal(g.diplomacy.wars.some(pair=>pair.includes("be")),false)
      for (const a of phases.slice(4)) await finish(a)
      for (const a of phases) { await finish(a); await finish(a) }
      assert.equal(g.state,"year_start_pending")
      const de = R.view(g,g.active).year_start.rows.find(r=>r.n==="de")
      assert.equal(de.income,5)
      assert.ok(de.areas.some(r=>r.label==="Luxembourg"))
      assert.deepEqual(errors,[])
      console.log(roles.join("/") + " joint declaration, defender setup, map move, revocation and YSS OK")
      return
    }
    if (mobilization || year) {
      const select = async (key, n) => {
        const p = pages[g.active]
        const last = serial
        await p.locator('#mobilization_plan select[data-key="' + key + '"]').selectOption(String(n))
        await p.waitForFunction(n => game_cookie > n, last)
        assert.deepEqual(errors, [])
      }
      if (year) for (let i = 0; i < 4; i++) await click("#finish_setup_button")
      else await click("#begin_mobilization_test_button")
      const axis = pages[g.active]
      assert.equal(await axis.locator(".mobilize_confirm").isDisabled(), true)
      if (!solo) assert.equal(await pages.AW.locator("#mobilization_plan select").count(), 0)
      await select("tank2-5", 1)
      await axis.reload()
      await axis.locator(".mobilization_row").first().waitFor()
      assert.equal(await axis.locator('[data-key="tank2-5"]').inputValue(), "1")
      await select("inf3-3", 1)
      await select("nas", 1)
      await click(".mobilize_confirm")
      assert.equal(g.national_brp.it, 50)
      await axis.locator("#country_pools_button").click()
      await axis.locator("#pool_release_track summary").click()
      for (const turn of [2, 4, 6]) {
        const img = axis.locator('#pool_release_cells [data-turn="' + turn + '"] img[title^="动员"]')
        await img.first().waitFor()
        assert.equal(await img.count(), 1)
      }
      await axis.locator("#country_pools_button").click()
      for (const action of ["finish_air", "finish_naval", "end_movement", "end_combat", "finish_construction",
        "finish_ground_redeployment", "finish_nr", "finish_sr", "end_redeployment"]) {
        if (action === "end_combat" || action === "end_redeployment") {
          await axis.locator("#" + action + "_button").click()
          await click("#" + action + "_inline_confirm")
        } else await click("#" + action + "_button")
      }
      assert.equal(g.active, solo ? "Solo" : "AW")
      await select("tank4-5", 1)
      await select("tank2-5", 1)
      await select("mech3-4", 1)
      await select("nas", 1)
      await click(".mobilize_confirm")
      assert.equal(g.state, "move")
      assert.equal(g.segment, "air")
      assert.equal(g.national_brp.uk, 80)
      assert.equal(g.awaw_mobilization.events.uk.orders.length, 4)
      if (year) {
        const phases = ["finish_air", "finish_naval", "end_movement", "end_combat", "finish_construction",
          "finish_ground_redeployment", "finish_nr", "finish_sr", "end_redeployment"]
        async function finish(action) {
          if (["end_combat", "end_redeployment"].includes(action)) {
            await pages[g.active].locator("#" + action + "_button").click()
            await click("#" + action + "_inline_confirm")
          } else await click("#" + action + "_button")
        }
        for (const repeats of [2, 1, 2])
          for (const a of phases) for (let i = 0; i < repeats; i++) await finish(a)
        assert.equal(g.state, "year_start_pending")
        for (let i = 0; i < 3; i++) await click(".year_confirm")
        async function assign(key, n) {
          const page = pages[g.active]
          const before = serial
          await page.locator('#year_plan select[data-key="' + key + '"]').selectOption(String(n))
          await page.waitForFunction(n => game_cookie > n, before)
        }
        await assign("rp2", 1)
        await click(".year_rename")
        await assign("dp_rp10", 1)
        await click(".year_back")
        assert.equal(g.annual.pending.orders.AX.dp_rp10, undefined)
        await assign("dp_rp10", 1)
        for (let i = 0; i < 3; i++) {
          await click(".year_suggest")
          if (!i) await axis.reload()
          await click(".year_confirm")
        }
        assert.equal(g.annual.history[1940].snapshot.powers.it.unbuilt, 8)
        assert.equal(g.turn, 2)
        assert.equal(g.segment, "air")
        for (const role of roles) {
          const page = pages[role]
          await page.locator("#year_record_title").click()
          const bill = page.locator("#year_record")
          assert.match(await bill.innerText(), /1940 年度账单/)
          assert.match(await bill.innerText(), /意大利 · 年初 74 BRP/)
          assert.match(await bill.innerText(), /航空基础 ×/)
          assert.deepEqual(await bill.locator("[data-seat]").evaluateAll(ns => ns.map(n => n.dataset.seat)),
            solo ? ["AX","AW","AS"] : [role])
          await page.locator("#year_record_title").click()
        }
        for (const a of phases.slice(0,4)) await finish(a)
        const u = g.awaw_mobilization.events.it.orders.find(r => r.code === "inf").units[0]
        const id = "U" + String(u + 1).padStart(4, "0")
        const buy = async () => {
          const button = axis.locator("#country_pools_button")
          if (await button.getAttribute("aria-expanded") !== "true") await button.click()
          await axis.locator('button[data-nation="it"]').first().click()
          await click('button[data-unit="' + id + '"]')
          if (await button.getAttribute("aria-expanded") === "true") await button.click()
        }
        const balance = g.national_brp.it
        await buy()
        assert.equal(g.national_brp.it, balance - 3)
        await click("#undo_button")
        assert.equal(g.national_brp.it, balance)
        await buy()
        assert.equal(g.gavail[u], 1)
        assert.equal(g.national_brp.it, balance - 3)
        assert.equal(g.transactions.filter(t => t.reason === "year_start").length, 6)
        const first = g.annual.history[1940]
        const name = first.names.AX.rp2
        assert.ok(name && first.orders.AX.dp_rp10)
        console.log(roles.join("/") + " 1940 spring, assignment and build/undo/rebuild OK")
        // Continue the same game. Inject only the Warsaw ownership changes, never the economy or clock.
        const warsaw = require("../awaw-regions").cities.get("Warsaw")
        for (let turn = 2; turn <= 5; turn++) {
          for (const repeats of [1,2]) {
            const todo = turn === 2 && repeats === 1 ? phases.slice(4) : phases
            for (const a of todo) {
              if (a === "end_combat" && turn === 4 && repeats === 1) g.control[warsaw] = "de"
              if (a === "end_combat" && turn === 5 && repeats === 2) g.control[warsaw] = "pl"
              for (let j = 0; j < repeats; j++) await finish(a)
            }
          }
        }
        assert.equal(g.state, "year_start_pending")
        assert.equal(g.annual.pending.snap.year, 1941)
        await axis.locator("#year_plan").getByText(/冬季争夺/).waitFor()
        for (let i = 0; i < 3; i++) await click(".year_confirm")
        await assign("rp2",2)
        assert.equal(await axis.locator(".year_rename").count(),0)
        for (let i = 0; i < 3; i++) {
          await click(".year_suggest")
          await click(".year_confirm")
        }
        assert.equal(g.annual.history[1941].names.AX.rp2, name)
        assert.equal(g.transactions.filter(t => t.reason === "year_start").length,12)
        const before = g.national_brp.de
        for (const a of phases.slice(0,4)) await finish(a)
        assert.equal(g.national_brp.de, before - 20)
        const uk = g.national_brp.uk
        for (const a of phases.slice(4)) await finish(a)
        assert.equal(g.national_brp.uk, uk + 20)
        for (const role of roles) {
          const page = pages[role]
          await page.locator("#year_record_title").click()
          if (solo) {
            await page.locator("#year_seat_filter").selectOption("AS")
            assert.deepEqual(await page.locator("#year_record [data-seat]").evaluateAll(ns=>ns.map(n=>n.dataset.seat)),["AS"])
            await page.locator("#year_seat_filter").selectOption({ label:"全部席位" })
          } else assert.equal(await page.locator("#year_seat_filter").count(),0)
          await page.locator("#year_history").selectOption("1940")
          assert.match(await page.locator("#year_record_body").innerText(),/意大利 · 年初 74 BRP/)
          await page.locator("#year_history").selectOption("1941")
          assert.match(await page.locator("#area_journal").innerText(),/英国 \+20 BRP/)
          assert.match(await page.locator("#area_journal").innerText(),/德国 -20 BRP/)
          assert.deepEqual(await page.locator("#year_record [data-seat]").evaluateAll(ns=>ns.map(n=>n.dataset.seat)),
            solo ? ["AX","AW","AS"] : [role])
        }
        assert.deepEqual(errors,[])
        console.log(roles.join("/") + " 1941 YSS, permanent code, saved history and spring transfer OK")
        return
      }
      console.log(roles.join("/") + " mobilization and turn track OK")
      return
    }
    for (let round = 1; round <= 2; round++) {
      for (const side of ["AX", "AW"]) {
        assert.equal(g.naval_combat.carrier_side, side)
        if (round === 1) await click('.naval_carrier_assign[data-arg$=":counterair:' + (side === "AX" ? 2 : 1) + '"]')
        if (round === 1 && side === "AX") await click('.naval_carrier_assign[data-arg$=":cap:1"]')
        await click(".naval_carrier_confirm")
      }
      if (round === 1) {
        await click('.naval_carrier_counterair_target[data-arg$=":519:1"]')
        await click('.naval_carrier_counterair_target[data-arg$=":520:1"]')
        await click(".naval_carrier_skip")
        assert.equal(g.naval_combat.carrier_results.length, 2)
      }
      if (round === 2) {
        await click('.naval_carrier_order[data-arg$=":0:search:1"]')
        assert.equal(g.naval_combat.search_air.AX, 1)
      }
      await click("#naval_combat_search")
      if (!solo) await click("#naval_combat_search")
      if (round === 1) {
        await click('.naval_air_strike[data-arg^="1:light:3@"]')
        await click('.naval_engage_set[data-arg$=":0:2"]')
        for (const [step, side] of [["declare", "AW"], ["defend", "AX"], ["engage", "AW"]]) {
          assert.equal(g.naval_combat.engagement.step, step)
          assert.equal(g.active, solo ? "Solo" : side)
          await click(".naval_engage_confirm")
        }
        const p = pages[g.active]
        await p.locator(".sortie_report summary").click()
        const detail = await p.locator(".sortie_report").innerText()
        assert.match(detail, /2 出击 \/ 1 突防 \/ 1 命中/)
        assert.match(detail, /ukCV/)
        assert.match(detail, /deCV/)
        assert.match(detail, /忽略驱散/)
        assert.equal(g.naval_combat.air_strikes.AW[1], 1)
        if (!solo) {
          await pages.AW.locator(".sortie_report summary").waitFor()
          assert.equal(await pages.AW.locator(".naval_engage_confirm").count(), 0)
        }
      }
      await click(".naval_air_pass")
      await click(".naval_air_pass")
      await click("#naval_combat_round")
      await click(round === 1 ? "#naval_combat_continue" : "#naval_combat_finish")
    }
    assert.equal(g.state, "move")
    assert.equal(g.active, roles[0])
    console.log(roles.join("/") + " two rounds OK")
  } catch (err) {
    console.error(errors, g.active, g.state, g.segment, g.naval_combat?.stage)
    throw err
  } finally {
    await context.close()
    ws.close()
    server.close()
  }
}
async function main() {
  const browser = await chromium.launch({ channel: "msedge", headless: true })
  try {
    await check(browser, true)
    await check(browser, false)
  } finally {
    await browser.close()
  }
}
main().catch(e => { console.error(e); process.exitCode = 1 })
