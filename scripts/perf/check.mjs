// Performance report: measures the built dist/ with scripts/perf/bundle.mjs and prints the sizes. Optional
// --pages <file> also prints the page metrics recorded by scripts/perf/pages.mjs, and --playback <file> the layouts
// forced while the deck plays as recorded by scripts/perf/playback.mjs (one JSON object a line, or its --out file).
// No size or time is a failure (owner, 2026-12-15: budgets do not block); compare runs by hand, as PERFORMANCE.md
// describes. --out <file> writes the rows as JSON.
// Usage: node scripts/perf/check.mjs [--dist dist] [--pages docs/benchmarks/…/after-pages.json]
//   [--playback docs/benchmarks/…/playback.jsonl] [--out report.json]
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { brotliCompressSync, constants } from 'node:zlib'
import { join } from 'node:path'

const KiB = 1024
const arg = (name, fallback) => { const index = process.argv.indexOf(name); return index >= 0 ? process.argv[index + 1] : fallback }
const dist = arg('--dist', 'dist')
const directory = mkdtempSync(join(tmpdir(), 'solar-perf-'))
const out = join(directory, 'bundle.json')
try {
  execFileSync(process.execPath, ['scripts/perf/bundle.mjs', '--dist', dist, '--out', out], { stdio: 'ignore' })
  const bundle = JSON.parse(readFileSync(out, 'utf8'))
  const js = bundle.chunks ?? bundle.largest.filter(file => file.name.endsWith('.js'))
  const entry = bundle.firstScreen.files.filter(file => /^assets\/index-[\w-]+\.js$/.test(file.name))
  const measured = {
    firstScreenRequests: bundle.firstScreen.requests,
    firstScreenBrotli: bundle.firstScreen.brotli,
    entryChunkBrotli: entry.reduce((sum, file) => sum + file.brotli, 0),
    totalJsBrotli: bundle.totals.jsBrotli,
    largestJsChunkRaw: Math.max(...js.filter(file => file.name.endsWith('.js')).map(file => file.raw)),
    cssBrotli: bundle.totals.cssBrotli,
    contentPackBrotli: bundle.largest.find(file => file.name === 'packs/solar.json')?.brotli ?? 0,
    // The timeline's first content request: every item without sources, claims and long text.
    outlineBrotli: brotliCompressSync(readFileSync(join(dist, 'packs/solar.outline.json')), { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length,
  }
  const rows = Object.entries(measured).map(([name, value]) => ({ name, measured: value }))
  const pages = arg('--pages')
  if (pages) {
    const report = JSON.parse(readFileSync(pages, 'utf8'))
    for (const row of report.results ?? report) {
      for (const metric of ['lcp', 'cls', 'tbt']) {
        const value = row.median?.[metric] ?? row[metric]
        if (typeof value === 'number') rows.push({ name: `${row.route}/${row.profile} ${metric}`, measured: value })
      }
    }
  }
  const playback = arg('--playback')
  if (playback) {
    const text = readFileSync(playback, 'utf8').trim()
    // A playback.mjs --out file holds one object with results; a series holds one object a line.
    const entries = text.startsWith('{"round"') ? text.split(/\r?\n/).map(line => JSON.parse(line)) : JSON.parse(text).results.map(result => ({ result }))
    for (const entry of entries.filter(item => !item.variant || item.variant === 'after')) {
      rows.push({ name: `${entry.scenario ?? 'playback'} ${entry.view ?? ''} ${entry.profile ?? ''} forced layouts/s`.replace(/\s+/g, ' '), measured: entry.result.forcedLayoutsPerSecond })
    }
  }
  const format = (name, value) => /Brotli|Raw/.test(name) ? `${(value / KiB).toFixed(1)} KiB` : String(Math.round(value * 1000) / 1000)
  for (const row of rows) console.log(`${row.name.padEnd(28)} ${format(row.name, row.measured).padStart(12)}`)
  const json = arg('--out')
  if (json) writeFileSync(json, `${JSON.stringify(rows, null, 2)}\n`)
} finally {
  rmSync(directory, { recursive: true, force: true })
}
