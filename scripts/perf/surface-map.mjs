// Cost of the inspector's surface map in a real browser: opening it (its lazy chunk), switching
// to an extended projection (the catalogue chunk) and back, and turning on day and night (the PCK
// chunk, its SHA-256 check and the orientation model), each from the input to the next painted
// frame, with the longest task in between. Desktop 1440×900 unthrottled and the phone profile
// (390×844, 4× CPU, 9 Mbps / 150 ms), --rounds rounds each (default 6), medians.
// Usage: node scripts/perf/surface-map.mjs [--dist dist] [--port 4173] [--rounds 6] [--out file.json]
import { writeFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { startServer } from './serve.mjs'

const args = process.argv.slice(2)
const option = (name, fallback) => { const index = args.indexOf(name); return index >= 0 ? args[index + 1] : fallback }
const rounds = Number(option('--rounds', '6'))
const server = await startServer()
const base = `http://127.0.0.1:${option('--port', '4173')}`
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const profiles = {
  desktop: { viewport: { width: 1440, height: 900 }, cpu: 1 },
  mobile: { viewport: { width: 390, height: 844 }, cpu: 4, isMobile: true, hasTouch: true, network: { latency: 150, downloadThroughput: 9e6 / 8, uploadThroughput: 1.5e6 / 8 } },
}
const median = values => { const sorted = values.filter(Number.isFinite).sort((a, b) => a - b); return sorted.length ? Number(sorted[Math.floor(sorted.length / 2)].toFixed(1)) : null }

// Time from now to the frame after `selector` matches, and the longest task in between.
async function timed(page, action, selector) {
  await page.evaluate(() => {
    globalThis.__tasks = []
    globalThis.__observer?.disconnect()
    globalThis.__observer = new PerformanceObserver(list => { for (const entry of list.getEntries()) globalThis.__tasks.push(entry.duration) })
    globalThis.__observer.observe({ type: 'longtask' })
    globalThis.__start = performance.now()
  })
  await action()
  await page.waitForSelector(selector, { timeout: 60000 })
  return page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve({
    ms: performance.now() - globalThis.__start, longestTask: Math.max(0, ...globalThis.__tasks),
  })))))
}

const results = []
for (let round = 0; round < rounds; round++) for (const [name, profile] of Object.entries(profiles)) {
  const context = await browser.newContext({ viewport: profile.viewport, isMobile: profile.isMobile, hasTouch: profile.hasTouch })
  await context.addInitScript(() => { try { localStorage.setItem('solar-atlas-first-run-v1', 'complete') } catch { /* measurement only */ } })
  const page = await context.newPage()
  const cdp = await context.newCDPSession(page)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: profile.cpu })
  if (profile.network) await cdp.send('Network.emulateNetworkConditions', { offline: false, ...profile.network })
  await page.goto(`${base}/?page=explorer&lang=en&focused=mars&bodies=earth,mars`)
  await page.waitForSelector('.inspector-toggle', { timeout: 60000 })
  await page.click('.inspector-toggle')
  await page.locator('[role=tab]:has-text("Physical")').first().click()
  await page.waitForSelector('.surface-map-toggle', { timeout: 60000 })
  await page.waitForTimeout(1500)
  const open = await timed(page, () => page.click('.surface-map-toggle'), '.surface-map-svg[data-ready=true]')
  await page.waitForTimeout(500)
  const extended = await timed(page, () => page.selectOption('.surface-map-controls select', 'mollweide'), '.surface-map-svg[data-view=mollweide][data-ready=true]')
  await page.waitForTimeout(500)
  const core = await timed(page, () => page.selectOption('.surface-map-controls select', 'orthographic'), '.surface-map-svg[data-view=orthographic][data-ready=true]')
  await page.waitForTimeout(500)
  const night = await timed(page, () => page.check('[data-testid=surface-map-night-toggle]'), '[data-testid=surface-map-night]')
  results.push({ round, profile: name, open, extended, core, night })
  console.log(round, name, JSON.stringify({ open, extended, core, night }))
  await context.close()
}
const summary = {}
for (const name of Object.keys(profiles)) {
  const rows = results.filter(row => row.profile === name)
  summary[name] = Object.fromEntries(['open', 'extended', 'core', 'night'].map(key => [key, { ms: median(rows.map(row => row[key].ms)), longestTask: median(rows.map(row => row[key].longestTask)) }]))
}
console.log(JSON.stringify(summary, null, 1))
const out = option('--out')
if (out) await writeFile(out, JSON.stringify({ rounds, results, summary }, null, 1))
await browser.close(); server?.close?.()
process.exit(0)
