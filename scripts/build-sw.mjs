// Writes sw.js into the build folder: node scripts/build-sw.mjs [folder] (default dist), after vite build.
// The worker gets the list of this build's files and a version made from that list, so every
// build that changes a file is a new worker and an unchanged build is not.
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = process.argv[2] ?? join(root, 'dist')

// The lite engine builds are part of the app. The full build (about 94 MB) is not stored up
// front; a browser that uses it keeps it from then on.
const ENGINE = ['stockfish-19-lite-single.js', 'stockfish-19-lite-single.wasm', 'stockfish-19-lite.js', 'stockfish-19-lite.wasm']
const files = [
  '/index.html',
  '/manifest.webmanifest',
  '/favicon.svg',
  '/icon-192.png',
  '/icon-512.png',
  '/apple-touch-icon.png',
  ...readdirSync(join(out, 'assets')).sort().map((name) => `/assets/${name}`),
  ...ENGINE.map((name) => `/engine/${name}`),
]

const hash = createHash('sha256')
for (const file of files) hash.update(file).update(readFileSync(join(out, file)))
const version = hash.digest('hex').slice(0, 12)

const template = readFileSync(join(root, 'scripts', 'sw-template.js'), 'utf8')
writeFileSync(join(out, 'sw.js'), template.replace("'__VERSION__'", JSON.stringify(version)).replace('__FILES__', JSON.stringify(files, null, 2)))
console.log(`Wrote sw.js: version ${version}, ${files.length} files`)
