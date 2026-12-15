// Performance budget gate: measures the built dist/ with scripts/perf/bundle.mjs and
// fails when any budget is exceeded. Optional --pages <file> also checks page metrics
// recorded by scripts/perf/pages.mjs, and --playback <file> the layouts forced while the deck
// plays as recorded by scripts/perf/playback.mjs (one JSON object a line, or its --out file).
// Usage: node scripts/perf/check.mjs [--dist dist] [--pages docs/benchmarks/…/after-pages.json]
//   [--playback docs/benchmarks/…/playback.jsonl]
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { brotliCompressSync, constants } from 'node:zlib'
import { join } from 'node:path'

const KiB = 1024
// Budgets sit a few percent above the measured build of the orbcraft 0.14.3 pass
// (2026-12-09: first screen 142.0, entry 127.6, all JS 1125.5 and largest chunk 537.5 KiB) so
// that a real regression fails while routine content edits do not.
export const BUDGETS = {
  firstScreenRequests: 5,
  firstScreenBrotli: 144 * KiB,
  // The entry chunk holds the whole static shell since the shell group of vite.config.ts.
  entryChunkBrotli: 130 * KiB,
  // orbcraft 0.15.2 (2026-12-10): 1194.3 → 1126.3 KiB. 0.15.0 registered its core projections in
  // the module of wrapAngle and wrapSigned, so nine workers carried d3-geo's projection code
  // (+7.0 KiB each); 0.15.2 moved the angle helpers out and every worker is byte for byte the
  // 0.14.4 size again (budget 1145 KiB). The surface map of IAU features (2026-12-10) adds
  // 41.9 KiB of lazy JS, loaded only when a reader opens it: its own chunk (13.9 KiB, with its own
  // copy of d3-geo's projections), the projection catalogue (5.8 KiB, on the first extended
  // projection) and day and night (20.8 KiB, the pinned PCK text); all JS 1126.3 → 1168.2 KiB.
  // orbcraft 0.15.3 (2026-12-10): splitModules() in place of the map's copy of d3-geo and one
  // /projections/<id> entry per extended projection in place of the catalogue: 1168.1 → 1164.1 KiB
  // (the d3-geo chunk solarPack loads 2.0 → 0.7 KiB, the map's d3 no longer a second copy, the
  // first extended projection 1.1 instead of 5.8 KiB). The budget is the measured total plus 1.7%.
  // orbcraft 0.15.4 (2026-12-10): d3's small parts merged into the shared d3-geo chunk, one chunk
  // per /projections/<id> entry and the map's names from the name constants: 1164.3 → 1162.8 KiB,
  // so the budget is 1183 KiB (measured + 1.7%).
  // orbcraft 0.15.5 (2026-12-11): Mimas and Miranda drawn on their triaxial ellipsoids (the map's
  // chunk +1.4 KiB, the geodesic circles 1.1 KiB apart) and the map's grid labels kept apart by
  // their boxes: 1163.0 → 1166.1 KiB, so the budget is 1186 KiB (measured + 1.7%).
  // orbcraft 0.15.6 (2026-12-11): copySharedChunks() copies 9 small shared chunks into their importers
  // (JS files 103 → 94) and the triaxial body loads with its circles: 1166.1 → 1166.5 KiB, so the budget
  // stays 1186 KiB (measured + 1.7%).
  // orbcraft 0.24.0 (2026-12-15): the library from 0.15.6 to 0.24.0 brought it to 1185.5 KiB; the surface map's
  // labels laid out in one pass by ./labels (layoutLabels, graticuleLabelRequests, pointLabelCandidates) add 3.5 KiB
  // to the map's lazy chunk only: 1189.0 KiB, so the budget is 1209 KiB (measured + 1.7%).
  totalJsBrotli: 1209 * KiB,
  largestJsChunkRaw: 545 * KiB,
  cssBrotli: 15 * KiB,
  contentPackBrotli: 88 * KiB,
  outlineBrotli: 36 * KiB,
}
export const PAGE_BUDGETS = {
  // Desktop TBT stays at 700 ms (owner's decision, 2026-12-10; it was 900 ms from the 0.14.1 pass
  // pending that decision). Desktop deck-3d TBT is bimodal under SwiftShader on the reference
  // machine, about 370 or about 810 ms depending on whether WebGL setup splits into a fourth
  // long task, and runs measured while other sites build and measure on the same machine read
  // higher still and can exceed 700 ms. Judge the budget by alternating runs in a quiet period,
  // not by one run under load: the 0.14.2 pass measured 386 and 448 ms, the 0.14.3 pass 488 and
  // 386 ms (medians of three runs), 386 and 414 ms over six, the 0.14.4 pass 610 and 515 ms
  // with six other sites measuring.
  desktop: { lcp: 1600, cls: 0.1, tbt: 700 },
  mobile: { lcp: 2400, cls: 0.1, tbt: 300 },
}

// Since the orbcraft 0.14.3 pass no canvas reads its host's size while the deck plays or the
// catalog streams: a frame forcing a layout again fails (0 in 36 runs of each after the pass,
// 0 in 72 runs of the 0.14.4 pass).
export const PLAYBACK_BUDGETS = { forcedLayoutsPerSecond: 0.5 }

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
  const rows = Object.entries(BUDGETS).map(([name, budget]) => ({ name, measured: measured[name], budget, ok: measured[name] <= budget }))
  const pages = arg('--pages')
  if (pages) {
    const report = JSON.parse(readFileSync(pages, 'utf8'))
    for (const row of report.results ?? report) {
      const budget = PAGE_BUDGETS[row.profile]
      if (!budget) continue
      for (const metric of ['lcp', 'cls', 'tbt']) {
        const value = row.median?.[metric] ?? row[metric]
        if (typeof value === 'number') rows.push({ name: `${row.route}/${row.profile} ${metric}`, measured: value, budget: budget[metric], ok: value <= budget[metric] })
      }
    }
  }
  const playback = arg('--playback')
  if (playback) {
    const text = readFileSync(playback, 'utf8').trim()
    // A playback.mjs --out file holds one object with results; a series holds one object a line.
    const entries = text.startsWith('{"round"') ? text.split(/\r?\n/).map(line => JSON.parse(line)) : JSON.parse(text).results.map(result => ({ result }))
    for (const entry of entries.filter(item => !item.variant || item.variant === 'after')) {
      const value = entry.result.forcedLayoutsPerSecond
      rows.push({ name: `${entry.scenario ?? 'playback'} ${entry.view ?? ''} ${entry.profile ?? ''} forced layouts/s`.replace(/\s+/g, ' '), measured: value, budget: PLAYBACK_BUDGETS.forcedLayoutsPerSecond, ok: value <= PLAYBACK_BUDGETS.forcedLayoutsPerSecond })
    }
  }
  const format = (name, value) => /Brotli|Raw/.test(name) ? `${(value / KiB).toFixed(1)} KiB` : String(Math.round(value * 1000) / 1000)
  for (const row of rows) console.log(`${row.ok ? 'ok  ' : 'FAIL'} ${row.name.padEnd(28)} ${format(row.name, row.measured).padStart(12)} / ${format(row.name, row.budget)}`)
  const failed = rows.filter(row => !row.ok)
  if (failed.length) {
    console.error(`${failed.length} performance budget(s) exceeded`)
    process.exitCode = 1
  } else console.log('performance budgets OK')
} finally {
  rmSync(directory, { recursive: true, force: true })
}
