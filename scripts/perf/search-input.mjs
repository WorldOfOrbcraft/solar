// Input latency of the global search on a phone profile (390x844, touch, CPU slowed 4x): the
// palette is opened and representative queries are typed a character at a time; the Event Timing
// API gives each keystroke's interaction duration (input delay + processing + presentation, as
// INP counts it) and its processing time. Word mode (the default) and phrase mode
// (localStorage solar-atlas-search = phrase) alternate round by round on the same build.
// Usage: node scripts/perf/search-input.mjs [origin] [--rounds 6] [--out file.json]   (npm run perf:search-input)
import { chromium } from 'playwright-core'
import { writeFileSync } from 'node:fs'
import { startServer } from './serve.mjs'
const args = process.argv.slice(2)
const option = (name, fallback) => { const index = args.indexOf(name); return index >= 0 ? args[index + 1] : fallback }
const base = args.find(arg => /^https?:\/\//.test(arg)) ?? null
const rounds = Number(option('--rounds', '6'))
const server = base ? null : await startServer()
const origin = base ?? 'http://127.0.0.1:4173'
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const QUERIES = { en: ['mars rover', 'cassini saturn', 'titan', 'olympus mons', 'jupiter moon'], zh: ['卡西尼 土星', '火星', 'titan', '惠更斯'] }
const median = values => { const sorted = [...values].sort((a, b) => a - b); const middle = sorted.length >> 1; return sorted.length ? (sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2) : null }
const quantile = (values, q) => { const sorted = [...values].sort((a, b) => a - b); return sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] : null }
async function run(mode, language) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })
  await context.addInitScript(stored => {
    localStorage.setItem('solar-atlas-first-run-v1', 'complete')
    if (stored) localStorage.setItem('solar-atlas-search', stored); else localStorage.removeItem('solar-atlas-search')
    window.__keys = []
    new PerformanceObserver(list => { for (const entry of list.getEntries()) if (entry.interactionId && entry.name === 'keydown') window.__keys.push({ duration: entry.duration, processing: entry.processingEnd - entry.processingStart, delay: entry.processingStart - entry.startTime }) })
      .observe({ type: 'event', durationThreshold: 16, buffered: true })
  }, mode === 'phrase' ? 'phrase' : null)
  const page = await context.newPage()
  const cdp = await context.newCDPSession(page)
  await page.goto(`${origin}/?page=about&lang=${language}`, { waitUntil: 'load' })
  await page.waitForSelector('.workspace-page', { timeout: 30000 })
  await page.waitForTimeout(2000)
  await page.keyboard.press('Control+k')
  await page.waitForSelector('.command-palette input', { timeout: 10000 })
  await page.fill('.command-palette input', 'a'); await page.fill('.command-palette input', '')
  await page.waitForTimeout(500)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
  await page.evaluate(() => { window.__keys = [] })
  let keystrokes = 0
  for (const query of QUERIES[language]) {
    await page.fill('.command-palette input', '')
    await page.waitForTimeout(150)
    for (const char of query) { await page.keyboard.type(char); keystrokes++; await page.waitForTimeout(120) }
  }
  await page.waitForTimeout(500)
  const keys = await page.evaluate(() => window.__keys)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
  await context.close()
  return { keystrokes, keys }
}
const report = { rounds, cpuSlowdown: 4, runs: [] }
for (let round = 0; round < rounds; round++) for (const mode of round % 2 ? ['phrase', 'words'] : ['words', 'phrase']) for (const language of ['en', 'zh']) {
  const { keystrokes, keys } = await run(mode, language)
  const durations = keys.map(key => key.duration), processing = keys.map(key => key.processing)
  const row = { round, mode, language, keystrokes, measured: keys.length, medianMs: median(durations), p90Ms: quantile(durations, 0.9), maxMs: Math.max(...durations), medianProcessingMs: median(processing), maxProcessingMs: Math.max(...processing) }
  report.runs.push(row)
  console.log(JSON.stringify(row))
}
for (const language of ['en', 'zh']) for (const mode of ['words', 'phrase']) {
  const rows = report.runs.filter(row => row.mode === mode && row.language === language)
  const summary = { medianMs: median(rows.map(row => row.medianMs)), p90Ms: median(rows.map(row => row.p90Ms)), maxMs: Math.max(...rows.map(row => row.maxMs)), medianProcessingMs: median(rows.map(row => row.medianProcessingMs)), maxProcessingMs: Math.max(...rows.map(row => row.maxProcessingMs)), medianRange: [Math.min(...rows.map(row => row.medianMs)), Math.max(...rows.map(row => row.medianMs))] }
  report[`${language}-${mode}`] = summary
  console.log(language, mode, JSON.stringify(summary))
}
const out = option('--out')
if (out) writeFileSync(out, JSON.stringify(report, null, 1))
await browser.close(); server?.close()
