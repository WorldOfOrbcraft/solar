// Data-file size and parse cost for the JSON the web client fetches or bundles.
// Parse time is the median of 7 JSON.parse runs after one warm-up.
// Usage: node scripts/perf/data.mjs [--out file.json]
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { brotliCompressSync, gzipSync } from 'node:zlib'

const roots = ['public/packs', 'src/data', 'dist/packs']
const files = []
for (const root of roots) {
  let entries = []
  try { entries = await readdir(root) } catch { continue }
  for (const name of entries.filter(name => name.endsWith('.json'))) files.push(join(root, name).replaceAll('\\', '/'))
}
const median = (values) => values.sort((a, b) => a - b)[values.length >> 1]
const rows = []
for (const path of files) {
  const bytes = await readFile(path)
  const text = bytes.toString('utf8')
  JSON.parse(text)
  const times = []
  for (let run = 0; run < 7; run++) {
    const start = performance.now()
    JSON.parse(text)
    times.push(performance.now() - start)
  }
  rows.push({ path, raw: bytes.length, gzip: gzipSync(bytes).length, brotli: brotliCompressSync(bytes).length, parseMs: Number(median(times).toFixed(2)) })
}
rows.sort((a, b) => b.raw - a.raw)
for (const row of rows) console.log(`${row.path.padEnd(52)} ${String(row.raw).padStart(10)} B ${String(row.brotli).padStart(9)} br ${row.parseMs.toFixed(2).padStart(8)} ms`)
const out = process.argv.indexOf('--out')
if (out >= 0) await writeFile(process.argv[out + 1], JSON.stringify(rows, null, 2) + '\n')
