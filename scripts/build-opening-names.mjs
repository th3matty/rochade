// Builds src/features/repertoire/opening-names.json from the opening names Lichess publishes
// (https://github.com/lichess-org/chess-openings, in the public domain, CC0).
//
//   node scripts/build-opening-names.mjs <folder with a.tsv … e.tsv>
//
// Each opening is filed under the position its moves lead to, so a line finds its name whatever
// the move order. The position is kept as the short key `positionKey` in opening-names.ts
// makes; the two must stay the same.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Chess } from 'chessops/chess'
import { makeFen } from 'chessops/fen'
import { parseSan } from 'chessops/san'

const folder = process.argv[2]
if (!folder) throw new Error('Name the folder that holds a.tsv to e.tsv')

function positionKey(epd) {
  let high = 0xdeadbeef
  let low = 0x41c6ce57
  for (let index = 0; index < epd.length; index += 1) {
    const code = epd.charCodeAt(index)
    high = Math.imul(high ^ code, 2654435761)
    low = Math.imul(low ^ code, 1597334677)
  }
  high = Math.imul(high ^ (high >>> 16), 2246822507) ^ Math.imul(low ^ (low >>> 13), 3266489909)
  low = Math.imul(low ^ (low >>> 16), 2246822507) ^ Math.imul(high ^ (high >>> 13), 3266489909)
  return (4294967296 * (2097151 & low) + (high >>> 0)).toString(36)
}

const names = {}
let read = 0
for (const file of ['a', 'b', 'c', 'd', 'e']) {
  const lines = readFileSync(join(folder, `${file}.tsv`), 'utf8').split('\n').slice(1)
  for (const line of lines) {
    const [, name, pgn] = line.split('\t')
    if (!name || !pgn) continue
    const position = Chess.default()
    for (const token of pgn.trim().split(/\s+/)) {
      if (/^\d+\.+$/.test(token)) continue
      const move = parseSan(position, token)
      if (!move) throw new Error(`${name}: ${token} is not a move in ${pgn}`)
      position.play(move)
    }
    const key = positionKey(makeFen(position.toSetup()).split(' ').slice(0, 4).join(' '))
    read += 1
    // Two names for one position: the one listed first stays.
    names[key] ??= name
  }
}
writeFileSync(new URL('../src/features/repertoire/opening-names.json', import.meta.url), `${JSON.stringify(names)}\n`)
console.log(`${read} openings read, ${Object.keys(names).length} positions named`)
