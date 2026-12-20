// Copies the Stockfish builds the app offers from node_modules into public/engine,
// so each worker script sits next to its .wasm file. The folder is git-ignored.
import { copyFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const source = join(root, 'node_modules', 'stockfish', 'bin')
const target = join(root, 'public', 'engine')

const files = [
  'stockfish-19-lite-single.js',
  'stockfish-19-lite-single.wasm',
  'stockfish-19-lite.js',
  'stockfish-19-lite.wasm',
]

// The full build is about 94 MB. It is left out unless asked for, because not every host
// accepts a file that large: ROCHADE_FULL_ENGINE=1 pnpm build
if (process.env.ROCHADE_FULL_ENGINE === '1') files.push('stockfish-19.js', 'stockfish-19.wasm')

mkdirSync(target, { recursive: true })
for (const file of files) copyFileSync(join(source, file), join(target, file))
console.log(`Copied ${files.length} engine files to public/engine`)
