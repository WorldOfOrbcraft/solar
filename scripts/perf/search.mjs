// Global search equivalence: the former rule (the whole lower-cased query inside the label or
// the joined terms, entry order, 12 results) against createGlobalSearch on the real entries,
// English and Chinese, with the outline pack and the featured catalog entries of the hosted
// dataset. Phrase mode (the default) must match exactly; word mode is reported.
// Usage: node scripts/perf/search.mjs [--out file.json] [--data-origin https://solar-atlas-data.vercel.app]
import { createServer } from 'vite'
import { readFileSync, writeFileSync } from 'node:fs'
const args = process.argv.slice(2)
const option = (name, fallback) => { const index = args.indexOf(name); return index >= 0 ? args[index + 1] : fallback }
const dataOrigin = option('--data-origin', 'https://solar-atlas-data.vercel.app')
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} }
const server = await createServer({ root: process.cwd(), configFile: false, logLevel: 'error', server: { middlewareMode: true, hmr: false }, appType: 'custom', optimizeDeps: { noDiscovery: true }, define: { __SOLAR_WEB_EXECUTION__: '"segmented"', __SOLAR_PRODUCT_PROFILE__: '"full"', __SOLAR_EPHEMERIS_PROFILE__: '"full"', __SOLAR_DATA_ROOT__: '""', __SOLAR_BUILD_INFO__: '{"version":"0","commitSha":"x","buildTime":"2026-01-01T00:00:00Z","environment":"t","datasetVersion":null}' } })
try {
  const { searchEntries } = await server.ssrLoadModule('/src/app/searchEntries.ts')
  const { createGlobalSearch } = await server.ssrLoadModule('/src/app/globalSearch.ts')
  const { en } = await server.ssrLoadModule('/src/i18n/en.ts')
  const { zh } = await server.ssrLoadModule('/src/i18n/zh.ts')
  const pack = JSON.parse(readFileSync('public/packs/solar.outline.json', 'utf8'))
  const pointer = await (await fetch(`${dataOrigin}/data/asteroids/dataset-version.json`)).json()
  const manifest = await (await fetch(`${dataOrigin}/data/asteroids/${pointer.manifestPath}`)).json()
  const report = { queries: 0, differences: [], words: [] }
  for (const [language, dict] of [['en', en], ['zh', zh]]) {
    const entries = searchEntries({ language, t: key => dict[key] ?? en[key], featured: manifest.featured, pack })
    const old = (query) => { const q = query.trim().toLowerCase(); return entries.filter(e => e.terms.join(' ').toLowerCase().includes(q) || e.label.toLowerCase().includes(q)).slice(0, 12) }
    const phrase = createGlobalSearch(entries, false), words = createGlobalSearch(entries, true)
    const queries = new Set(['mars', 'MARS', 'saturn', 'cassini', 'cassini saturn', 'titan', 'olympus mons', 'olympus', 'crater', 'apollo 11', 'apollo', 'voyager', 'voyager 2', 'jupiter moon', 'ganymede', 'europa', 'io', 'ceres', 'pluto', 'new horizons', 'huygens', 'curiosity', 'rover', 'mission', 'discovery', '1610', '1977', '2004', 'sat', 'vo', 'a', 'e', ' mars ', 'mars  rover', 'mars\trover', '火星', '土卫', '土卫六', '木星', '卡西尼', '阿波罗', '旅行者', '陨石坑', '月球', '小行星', 'neo', 'pha', 'Ceres', 'vesta', 'eros', 'bennu', 'ryugu', 'halley', 'comet', 'kuiper', 'galileo', 'herschel', 'tombaugh', 'saturn v', 'é', 'Ganymède', 'jwst', 'hubble', 'transfer', 'timeline', 'compare', 'data', 'sha-256', 'csv'])
    for (const entry of entries) {
      const label = entry.label
      queries.add(label); queries.add(label.slice(0, 3)); if (label.length > 6) queries.add(label.slice(2, 6))
      for (const term of entry.terms.slice(0, 3)) if (term) { queries.add(term.split(/\s+/).slice(0, 2).join(' ')) }
    }
    for (const query of queries) {
      report.queries++
      const a = old(query).map(e => e.id), b = phrase(query, 12).map(e => e.id)
      if (a.join('|') !== b.join('|')) report.differences.push({ language, query, old: a, phrase: b })
      const w = words(query, 12).map(e => e.id)
      const oldAll = new Set(entries.filter(e => { const q = query.trim().toLowerCase(); return q && (e.terms.join(' ').toLowerCase().includes(q) || e.label.toLowerCase().includes(q)) }).map(e => e.id))
      const wordAll = new Set(words(query, Infinity).map(e => e.id))
      const missing = [...oldAll].filter(id => !wordAll.has(id)), extra = [...wordAll].filter(id => !oldAll.has(id))
      if (missing.length || extra.length || a.join('|') !== w.join('|')) report.words.push({ language, query, missing: missing.length, extra: extra.length, sameTop12: a.join('|') === w.join('|'), sameSet: !missing.length && !extra.length, oldTop: a.slice(0, 5), wordsTop: w.slice(0, 5) })
    }
    report[`${language}Entries`] = entries.length
    const qs = [...queries]
    const time = (fn) => { const runs = []; for (let r = 0; r < 5; r++) { const t = performance.now(); for (const q of qs) fn(q); runs.push((performance.now() - t) / qs.length) } return runs.sort((x, y) => x - y)[2] }
    const fresh = createGlobalSearch(entries, false); let t1 = performance.now(); fresh('mars', 12); const first = performance.now() - t1
    report[`${language}Timing`] = { formerRuleMsPerQueryLowerCasingEveryEntry: time(old), phraseMsPerQuery: time(q => phrase(q, 12)), wordsMsPerQuery: time(q => words(q, 12)), firstPhraseQueryMs: first }
    console.log(language, JSON.stringify(report[`${language}Timing`]))
  }
  const out = option('--out')
  if (out) writeFileSync(out, JSON.stringify(report, null, 1))
  console.log('entries', report.enEntries, report.zhEntries, 'queries', report.queries, 'phrase differences', report.differences.length)
  console.log('word mode: queries with a different set', report.words.filter(r => !r.sameSet).length, 'missing any', report.words.filter(r => r.missing).length, 'different top 12', report.words.filter(r => !r.sameTop12).length)
  if (report.differences.length) process.exitCode = 1
} finally { await server.close() }
