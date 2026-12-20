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

mkdirSync(target, { recursive: true })
for (const file of files) copyFileSync(join(source, file), join(target, file))
console.log(`Copied ${files.length} engine files to public/engine`)
