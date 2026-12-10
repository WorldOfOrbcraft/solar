// Phrase mode against word mode (the default since 2026-12-10) on representative queries: for each query, the
// entries a reader would be looking for, and where each mode ranks the first of them in its 12
// results (0 when none is listed). Then the time of each mode per keystroke, typing every query
// one character at a time, and the time to build the index, the modes alternated over 20 rounds
// (medians). The default changed on 2026-12-10 on quality (76 of 76 against 57) with a keystroke
// still far below a millisecond.
// Usage: node scripts/perf/search-modes.mjs [--out file.json] [--data-origin https://solar-atlas-data.vercel.app]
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
  const { createScanSearch } = await server.ssrLoadModule('@dajiaohuang/orbcraft/content')
  const { en } = await server.ssrLoadModule('/src/i18n/en.ts')
  const { zh } = await server.ssrLoadModule('/src/i18n/zh.ts')
  const pack = JSON.parse(readFileSync('public/packs/solar.outline.json', 'utf8'))
  const pointer = await (await fetch(`${dataOrigin}/data/asteroids/dataset-version.json`)).json()
  const manifest = await (await fetch(`${dataOrigin}/data/asteroids/${pointer.manifestPath}`)).json()
  const CASES = {
   en: [
    ["mars", ["body:mars"]],
    ["titan", ["body:titan"]],
    ["ceres", ["body:ceres"]],
    ["io", ["body:io"]],
    ["ganymede", ["body:ganymede"]],
    ["Ganymède", ["body:ganymede"]],
    ["europa", ["body:europa"]],
    ["olympus mons", ["feature:olympus-mons"]],
    ["olympus", ["feature:olympus-mons"]],
    ["valles marineris", ["feature:valles-marineris"]],
    ["kraken mare", ["feature:kraken-mare-titan"]],
    ["apollo 11", ["event:apollo-launch"]],
    ["cassini saturn", ["event:cassini-saturn"]],
    ["saturn cassini", ["event:cassini-saturn"]],
    ["cassini", ["event:cassini-saturn", "event:cassini-launch"]],
    ["huygens titan", ["event:huygens-titan"]],
    ["titan huygens", ["event:huygens-titan"]],
    ["curiosity", ["event:curiosity-mars"]],
    ["mars rover", ["event:curiosity-mars", "event:perseverance-mars"]],
    ["rover mars", ["event:curiosity-mars", "event:perseverance-mars"]],
    ["perseverance", ["event:perseverance-mars"]],
    ["voyager 2 neptune", ["event:voyager2-neptune"]],
    ["neptune voyager", ["event:voyager2-neptune"]],
    ["new horizons pluto", ["event:new-horizons-pluto"]],
    ["pluto new horizons", ["event:new-horizons-pluto"]],
    ["halley", ["event:giotto-halley"]],
    ["philae", ["event:philae-67p"]],
    ["67p", ["event:philae-67p"]],
    ["bennu", ["catalog:asteroid:mpc:A1955"]],
    ["ryugu", ["body:asteroid:162173", "catalog:asteroid:mpc:G2173"]],
    ["vesta", ["catalog:asteroid:mpc:00004"]],
    ["apophis", ["catalog:asteroid:mpc:99942"]],
    ["retrograde", ["story:retrograde-mars"]],
    ["mars retrograde", ["story:retrograde-mars"]],
    ["kirkwood", ["story:kirkwood-gaps"]],
    ["trojans", ["story:trojans"]],
    ["resonance pluto", ["story:pluto-resonance"]],
    ["gravity assist", ["term:voyagers:Gravity assist"]],
    ["timeline", ["route:timeline"]],
    ["compare", ["route:compare"]],
    ["data", ["route:data"]],
    ["mission", ["route:mission"]],
    ["galileo io", ["event:galilei-io"]],
    ["dawn ceres", ["event:dawn-ceres"]],
    ["osiris rex", ["event:osiris-rex-bennu-arrival", "event:osiris-rex-bennu-sample"]],
    ["osiris-rex", ["event:osiris-rex-bennu-arrival", "event:osiris-rex-bennu-sample"]],
    ["jupiter moon", ["body:io", "body:europa", "body:ganymede"]],
    ["near earth", ["story:neo-types"]],
    ["l4", ["story:trojans"]],
    ["1977", ["event:voyager2-launch"]],
   ],
   zh: [
    ["火星", ["body:mars"]],
    ["土卫六", ["body:titan"]],
    ["谷神星", ["body:ceres"]],
    ["木卫三", ["body:ganymede"]],
    ["奥林波斯山", ["feature:olympus-mons"]],
    ["水手峡谷", ["feature:valles-marineris"]],
    ["克拉肯海", ["feature:kraken-mare-titan"]],
    ["阿波罗", ["event:apollo-launch"]],
    ["阿波罗 11", ["event:apollo-launch"]],
    ["卡西尼", ["event:cassini-saturn"]],
    ["卡西尼 土星", ["event:cassini-saturn"]],
    ["土星 卡西尼", ["event:cassini-saturn"]],
    ["惠更斯", ["event:huygens-titan"]],
    ["好奇号", ["event:curiosity-mars"]],
    ["火星 着陆", ["event:curiosity-mars", "event:perseverance-mars"]],
    ["哈雷", ["event:giotto-halley"]],
    ["菲莱", ["event:philae-67p"]],
    ["逆行", ["story:retrograde-mars"]],
    ["柯克伍德", ["story:kirkwood-gaps"]],
    ["特洛伊", ["story:trojans"]],
    ["共振", ["story:pluto-resonance", "story:kirkwood-gaps"]],
    ["伽利略 木卫一", ["event:galilei-io"]],
    ["mars", ["body:mars"]],
    ["titan", ["body:titan"]],
    ["cassini saturn", ["event:cassini-saturn"]],
    ["olympus mons", ["feature:olympus-mons"]],
   ],
  }
  const median = values => { const sorted = [...values].sort((a, b) => a - b); const middle = sorted.length >> 1; return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2 }
  const report = { queries: [], quality: {}, timing: {} }
  for (const [language, dict] of [['en', en], ['zh', zh]]) {
    const entries = searchEntries({ language, t: key => dict[key] ?? en[key], featured: manifest.featured, pack })
    const modes = { phrase: createGlobalSearch(entries, false), words: createGlobalSearch(entries, true) }
    const quality = { queries: 0, phrase: { first: 0, top3: 0, top12: 0 }, words: { first: 0, top3: 0, top12: 0 } }
    for (const [query, expected] of CASES[language]) {
      quality.queries++
      const row = { language, query, expected }
      for (const [mode, search] of Object.entries(modes)) {
        const ids = search(query, 12).map(entry => entry.id)
        const ranks = expected.map(id => ids.indexOf(id)).filter(index => index >= 0)
        const rank = ranks.length ? Math.min(...ranks) + 1 : 0
        row[mode] = { rank, results: ids.length, top3: ids.slice(0, 3) }
        if (rank === 1) quality[mode].first++
        if (rank && rank <= 3) quality[mode].top3++
        if (rank) quality[mode].top12++
      }
      report.queries.push(row)
      if (row.phrase.rank !== row.words.rank) console.log(language, JSON.stringify(query), 'phrase', row.phrase.rank, 'of', row.phrase.results, '· words', row.words.rank, 'of', row.words.results)
    }
    report.quality[language] = quality
    const keystrokes = CASES[language].flatMap(([query]) => [...query].map((_, index) => [...query].slice(0, index + 1).join('')))
    const runs = { phrase: { build: [], perKey: [] }, words: { build: [], perKey: [] } }
    for (let round = 0; round < 20; round++) for (const mode of round % 2 ? ['words', 'phrase'] : ['phrase', 'words']) {
      let started = performance.now()
      const search = createGlobalSearch(entries, mode === 'words')
      runs[mode].build.push(performance.now() - started)
      for (let warm = 0; warm < 3; warm++) for (const query of keystrokes) search(query, 12)
      started = performance.now()
      for (let repeat = 0; repeat < 5; repeat++) for (const query of keystrokes) search(query, 12)
      runs[mode].perKey.push((performance.now() - started) / (5 * keystrokes.length))
    }
    report.timing[language] = { keystrokes: keystrokes.length, ...Object.fromEntries(Object.entries(runs).flatMap(([mode, { build, perKey }]) => [[`${mode}BuildMs`, median(build)], [`${mode}MsPerKeystroke`, median(perKey)], [`${mode}PerKeystrokeRange`, [Math.min(...perKey), Math.max(...perKey)]]])) }
    console.log(language, JSON.stringify(quality), JSON.stringify(report.timing[language]))
  }
  const out = option('--out')
  if (out) writeFileSync(out, JSON.stringify(report, null, 1))
} finally { await server.close() }
