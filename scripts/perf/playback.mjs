// Main-thread cost of the Observation Deck while the clock plays (or, with --scenario
// catalog-stream, of the catalog while its expanded snapshot streams in): script time per second, the
// layouts that script forced inside a task (synchronous reflows: a Layout trace event that
// carries the stack of the script that asked for it) and their time, all layouts, style
// recalculations, the frames drawn and the intervals between them. Same desktop and mobile
// profiles as pages.mjs.
// Usage: node scripts/perf/playback.mjs [--dist dist] [--port 47331] [--view 3d|2d] [--scenario deck|catalog-stream]
//   [--profile desktop|mobile] [--seconds 5] [--runs 1] [--out file.json]
import { writeFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { startServer } from './serve.mjs'

const args = process.argv.slice(2)
const option = (name, fallback) => { const index = args.indexOf(name); return index >= 0 ? args[index + 1] : fallback }
const port = option('--port', '47331')
const view = option('--view', '3d')
const mobile = option('--profile', 'desktop') === 'mobile'
const seconds = Number(option('--seconds', '5'))
const runs = Number(option('--runs', '1'))
const scenario = option('--scenario', 'deck')
const server = await startServer()
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'] })

async function once() {
  const context = await browser.newContext(mobile ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : { viewport: { width: 1440, height: 900 } })
  await context.addInitScript(() => { try { localStorage.setItem('solar-atlas-first-run-v1', 'complete') } catch { /* measurement only */ } })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(String(error)))
  const cdp = await context.newCDPSession(page)
  if (mobile) await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
  await cdp.send('Performance.enable')
  if (scenario === 'catalog-stream') {
    await page.goto(`http://127.0.0.1:${port}/?page=catalog&lang=en`, { waitUntil: 'load' })
    const start = page.locator('button:has-text("Load expanded snapshot"):not([disabled])').first()
    await start.waitFor({ timeout: 60000 })
    await page.waitForLoadState('networkidle')
    await start.click()
    await page.waitForSelector('[data-testid=catalog-stream-canvas]', { timeout: 60000 })
    await page.waitForTimeout(300)
  } else {
    await page.goto(`http://127.0.0.1:${port}/?lang=en&view=${view}`, { waitUntil: 'load' })
    await page.waitForSelector('.simulation-bar .primary-button', { timeout: 60000 })
    await page.waitForSelector('canvas', { timeout: 60000 })
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(1500)
    await page.click('.simulation-bar .primary-button')
    await page.waitForTimeout(1000)
  }
  const events = []
  cdp.on('Tracing.dataCollected', ({ value }) => events.push(...value))
  const done = new Promise(resolve => cdp.once('Tracing.tracingComplete', resolve))
  const metric = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(({ name, value }) => [name, value]))
  await page.evaluate(() => {
    globalThis.__intervals = []; let last = performance.now()
    const tick = now => { globalThis.__intervals.push(now - last); last = now; if (!globalThis.__stop) requestAnimationFrame(tick) }
    globalThis.__stop = false; requestAnimationFrame(tick)
  })
  await cdp.send('Tracing.start', { categories: 'devtools.timeline,disabled-by-default-devtools.timeline,disabled-by-default-devtools.timeline.stack', transferMode: 'ReportEvents' })
  const before = await metric()
  const started = Date.now()
  await page.waitForTimeout(seconds * 1000)
  const after = await metric()
  const elapsed = (Date.now() - started) / 1000
  await cdp.send('Tracing.end')
  await done
  const intervals = await page.evaluate(() => { globalThis.__stop = true; return globalThis.__intervals.slice(1) })
  const frames = intervals.length
  const sorted = [...intervals].sort((a, b) => a - b), at = p => sorted.length ? Number(sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))].toFixed(1)) : null
  const playing = scenario === 'deck' ? await page.textContent('.simulation-bar .primary-button') : 'pause'
  const drawnRows = scenario === 'catalog-stream' ? await page.getAttribute('[data-testid=catalog-stream-canvas]', 'data-drawn-rows') : undefined
  await context.close()
  const layouts = events.filter(event => event.name === 'Layout' && event.ph === 'X')
  const forced = layouts.filter(event => event.args?.beginData?.stackTrace?.length)
  const sum = list => list.reduce((total, event) => total + (event.dur ?? 0) / 1000, 0)
  const delta = name => after[name] - before[name]
  return {
    playing: /pause/i.test(playing ?? ''), errors: errors.length, seconds: Number(elapsed.toFixed(2)),
    scriptMsPerSecond: Number((delta('ScriptDuration') * 1000 / elapsed).toFixed(1)),
    taskMsPerSecond: Number((delta('TaskDuration') * 1000 / elapsed).toFixed(1)),
    layoutsPerSecond: Number((delta('LayoutCount') / elapsed).toFixed(1)),
    layoutMsPerSecond: Number((delta('LayoutDuration') * 1000 / elapsed).toFixed(2)),
    styleRecalcsPerSecond: Number((delta('RecalcStyleCount') / elapsed).toFixed(1)),
    forcedLayoutsPerSecond: Number((forced.length / elapsed).toFixed(1)),
    forcedLayoutMsPerSecond: Number((sum(forced) / elapsed).toFixed(2)),
    forcedBy: Object.entries(forced.reduce((counts, event) => {
      const frame = event.args.beginData.stackTrace[0]
      const key = `${frame.functionName || '(anonymous)'} ${String(frame.url).replace(/^https?:\/\/[^/]+/, '')}:${frame.lineNumber}`
      counts[key] = (counts[key] ?? 0) + 1
      return counts
    }, {})).sort((a, b) => b[1] - a[1]).slice(0, 5),
    framesPerSecond: Number((frames / elapsed).toFixed(1)),
    frameP50: at(0.5), frameP95: at(0.95), frameP99: at(0.99),
    ...(drawnRows !== undefined ? { drawnRows: Number(drawnRows) } : {}),
  }
}

const results = []
try {
  for (let run = 0; run < runs; run++) {
    const result = await once()
    results.push(result)
    console.log(JSON.stringify(result))
  }
} finally {
  await browser.close()
  server.close()
}
const out = option('--out')
if (out) await writeFile(out, JSON.stringify({ scenario, view, profile: mobile ? 'mobile' : 'desktop', seconds, results }, null, 2))
