// Checks what a first visit has to download: node scripts/check-bundle.mjs (after pnpm build).
// The first load is the entry script plus everything index.html preloads. It must stay within a
// budget, and the chart library and the engine must not be part of it.
import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'

/** Gzipped kilobytes of script on first load. Raise it on purpose, not by accident. */
const BUDGET_KB = 225
const LAZY_ONLY = [/eval-graph/, /recharts/, /stockfish/]

const html = readFileSync('dist/index.html', 'utf8')
const files = [...html.matchAll(/<(?:script[^>]+src|link rel="modulepreload"[^>]+href)="\/([^"]+\.js)"/g)].map((match) => match[1])
if (files.length === 0) {
  console.error('No scripts found in dist/index.html. Run pnpm build first.')
  process.exit(2)
}

let total = 0
let failed = false
for (const file of files) {
  const size = gzipSync(readFileSync(`dist/${file}`)).length
  total += size
  console.log(`${(size / 1024).toFixed(1).padStart(7)} kB  ${file}`)
  if (LAZY_ONLY.some((pattern) => pattern.test(file))) {
    console.error(`  ${file} must be loaded on demand, not on first load.`)
    failed = true
  }
}
const totalKb = total / 1024
console.log(`${totalKb.toFixed(1).padStart(7)} kB  first load, gzipped (budget ${BUDGET_KB} kB)`)
if (totalKb > BUDGET_KB) {
  console.error(`First load is ${(totalKb - BUDGET_KB).toFixed(1)} kB over the budget.`)
  failed = true
}
process.exit(failed ? 1 : 0)
