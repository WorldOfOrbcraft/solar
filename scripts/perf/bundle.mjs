// Build-artifact size report: raw, gzip and brotli bytes for every file in dist/,
// the first-screen request set declared by dist/index.html, the largest files and
// totals. Usage: node scripts/perf/bundle.mjs [--dist dist] [--out file.json]
import { readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { brotliCompressSync, constants, gzipSync } from 'node:zlib'

const args = process.argv.slice(2)
const option = (name, fallback) => { const index = args.indexOf(name); return index >= 0 ? args[index + 1] : fallback }
const dist = option('--dist', 'dist')
const out = option('--out')
const compressible = /\.(?:js|mjs|css|html|json|svg|txt|xml|webmanifest|map)$/i

async function* walk(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) yield* walk(path)
    else yield path
  }
}

async function measure(path) {
  const bytes = await readFile(path)
  const name = relative(dist, path).replaceAll('\\', '/')
  if (!compressible.test(name)) return { name, raw: bytes.length, gzip: bytes.length, brotli: bytes.length }
  return {
    name, raw: bytes.length,
    gzip: gzipSync(bytes, { level: 9 }).length,
    brotli: brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length,
  }
}

const files = []
for await (const path of walk(dist)) {
  if ((await stat(path)).isFile()) files.push(await measure(path))
}
files.sort((a, b) => b.raw - a.raw)
const byName = new Map(files.map(file => [file.name, file]))
const sum = (list, key) => list.reduce((total, file) => total + file[key], 0)

// First screen = index.html plus everything it references directly (entry script,
// modulepreloads, stylesheets). Lazy route chunks are excluded by construction.
const html = await readFile(join(dist, 'index.html'), 'utf8')
const referenced = [...html.matchAll(/<(?:script|link)[^>]+(?:src|href)="\/([^"?#]+)"/g)].map(match => match[1])
  .filter(name => byName.has(name) && /\.(?:js|css)$/.test(name))
const firstScreen = ['index.html', ...new Set(referenced)].map(name => byName.get(name))
const assets = files.filter(file => file.name.startsWith('assets/'))
const js = assets.filter(file => file.name.endsWith('.js'))
const css = assets.filter(file => file.name.endsWith('.css'))

const report = {
  dist,
  totals: {
    files: files.length, raw: sum(files, 'raw'), gzip: sum(files, 'gzip'), brotli: sum(files, 'brotli'),
    jsFiles: js.length, jsRaw: sum(js, 'raw'), jsGzip: sum(js, 'gzip'), jsBrotli: sum(js, 'brotli'),
    cssRaw: sum(css, 'raw'), cssBrotli: sum(css, 'brotli'),
  },
  firstScreen: {
    requests: firstScreen.length, raw: sum(firstScreen, 'raw'), gzip: sum(firstScreen, 'gzip'), brotli: sum(firstScreen, 'brotli'),
    files: firstScreen,
  },
  chunks: assets.filter(file => /\.(?:js|css)$/.test(file.name)),
  largest: files.slice(0, 20),
}

const kib = (value) => `${(value / 1024).toFixed(1)} KiB`
console.log(`dist ${report.totals.files} files · raw ${kib(report.totals.raw)} · gzip ${kib(report.totals.gzip)} · brotli ${kib(report.totals.brotli)}`)
console.log(`JS ${js.length} files · raw ${kib(report.totals.jsRaw)} · brotli ${kib(report.totals.jsBrotli)}`)
console.log(`first screen ${report.firstScreen.requests} requests · raw ${kib(report.firstScreen.raw)} · gzip ${kib(report.firstScreen.gzip)} · brotli ${kib(report.firstScreen.brotli)}`)
for (const file of report.largest) console.log(`  ${file.name.padEnd(64)} ${kib(file.raw).padStart(12)} ${kib(file.brotli).padStart(12)} br`)
if (out) await writeFile(out, JSON.stringify(report, null, 2) + '\n')
