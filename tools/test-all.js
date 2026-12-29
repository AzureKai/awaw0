"use strict"
const fs = require("node:fs")
const path = require("node:path")
const { spawnSync } = require("node:child_process")
let failed = 0, count = 0
for (const file of fs.readdirSync(__dirname).filter(f => /^test-.*\.js$/.test(f) && f !== "test-all.js").sort()) {
  const run = spawnSync(process.execPath, [path.join(__dirname, file)], { encoding: "utf8" })
  ++count
  console.log(`${run.status === 0 ? "PASS" : "FAIL"} ${file}`)
  if (run.status !== 0) { ++failed; console.error(run.stdout, run.stderr, run.error || "") }
}
console.log(`${count - failed}/${count} scripts passed`)
process.exitCode = failed ? 1 : 0
