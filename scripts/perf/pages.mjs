// Page and interaction metrics with a locally installed Chrome (playwright-core, no
// bundled browser). Serves dist/ through scripts/perf/serve.mjs unless --url is given.
// Desktop: 1440×900, no throttling. Mobile: 390×844, 4× CPU slowdown, 9 Mbps / 150 ms RTT.
// Usage: node scripts/perf/pages.mjs [--url http://127.0.0.1:4173] [--runs 3] [--out file.json]
import { writeFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { startServer } from './serve.mjs'

const args = process.argv.slice(2)
const option = (name, fallback) => { const index = args.indexOf(name); return index >= 0 ? args[index + 1] : fallback }
const runs = Number(option('--runs', '3'))
let base = option('--url')
const server = base ? undefined : await startServer()
base ??= `http://127.0.0.1:${option('--port', '4173')}`
const executablePath = option('--chrome', process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe')

const routes = [
  { name: 'deck', path: '/?lang=en', ready: 'canvas, .first-run-choice, [class*="preview"]' },
  { name: 'deck-3d', path: '/?lang=en', ready: 'canvas', explore: true, drag: true },
  { name: 'timeline', path: '/?page=timeline&lang=en', ready: '.timeline-event', drag: '.timeline-axis-svg svg' },
  { name: 'catalog', path: '/?page=catalog&lang=en', ready: '.workspace-page' },
  { name: 'elements', path: '/?page=elements&lang=en', ready: '.workspace-page' },
  { name: 'events', path: '/?page=events&lang=en', ready: '.workspace-page' },
  { name: 'mission', path: '/?page=mission&lang=en', ready: '.workspace-page' },
  { name: 'stories', path: '/?page=stories&lang=en', ready: '.workspace-page' },
  { name: 'about', path: '/?page=about&lang=en', ready: '.workspace-page' },
]
const profiles = {
  desktop: { viewport: { width: 1440, height: 900 }, cpu: 1 },
  mobile: { viewport: { width: 390, height: 844 }, cpu: 4, isMobile: true, hasTouch: true, network: { latency: 150, downloadThroughput: 9e6 / 8, uploadThroughput: 1.5e6 / 8 } },
}

const observerScript = () => {
  const state = { lcp: 0, cls: 0, longTasks: [], fcp: 0 }
  new PerformanceObserver(list => { for (const entry of list.getEntries()) state.lcp = entry.startTime }).observe({ type: 'largest-contentful-paint', buffered: true })
  new PerformanceObserver(list => { for (const entry of list.getEntries()) if (!entry.hadRecentInput) state.cls += entry.value }).observe({ type: 'layout-shift', buffered: true })
  new PerformanceObserver(list => { for (const entry of list.getEntries()) state.longTasks.push([entry.startTime, entry.duration]) }).observe({ type: 'longtask', buffered: true })
  new PerformanceObserver(list => { for (const entry of list.getEntries()) if (entry.name === 'first-contentful-paint') state.fcp = entry.startTime }).observe({ type: 'paint', buffered: true })
  globalThis.__perf = state
}

const percentile = (values, p) => { if (!values.length) return null; const sorted = [...values].sort((a, b) => a - b); return Number(sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))].toFixed(2)) }
const median = (values) => percentile(values.filter(value => value !== null), 0.5)

async function frameTimesDuringDrag(page, selector) {
  const box = await page.locator(selector).first().boundingBox()
  if (!box) return null
  await page.evaluate(() => {
    globalThis.__frames = []
    let last = performance.now()
    const tick = (now) => { globalThis.__frames.push(now - last); last = now; if (!globalThis.__stopFrames) requestAnimationFrame(tick) }
    globalThis.__stopFrames = false
    requestAnimationFrame(tick)
  })
  const x = box.x + box.width / 2, y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  for (let step = 0; step < 90; step++) await page.mouse.move(x + Math.sin(step / 9) * box.width * 0.3, y + Math.cos(step / 11) * box.height * 0.2, { steps: 1 })
  await page.mouse.up()
  for (let step = 0; step < 6; step++) await page.mouse.wheel(0, step % 2 ? 240 : -240)
  await page.waitForTimeout(300)
  const frames = await page.evaluate(() => { globalThis.__stopFrames = true; return globalThis.__frames.slice(1) })
  return { frames: frames.length, p50: percentile(frames, 0.5), p95: percentile(frames, 0.95), p99: percentile(frames, 0.99) }
}

async function measure(browser, route, profileName) {
  const profile = profiles[profileName]
  const context = await browser.newContext({ viewport: profile.viewport, isMobile: profile.isMobile, hasTouch: profile.hasTouch, deviceScaleFactor: profile.isMobile ? 3 : 1 })
  if (route.explore) await context.addInitScript(() => { try { localStorage.setItem('solar-atlas-first-run-v1', 'complete') } catch { /* measurement only */ } })
  await context.addInitScript(observerScript)
  const page = await context.newPage()
  const cdp = await context.newCDPSession(page)
  await cdp.send('Network.enable')
  await cdp.send('Performance.enable')
  if (profile.cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: profile.cpu })
  if (profile.network) await cdp.send('Network.emulateNetworkConditions', { offline: false, ...profile.network })
  const requests = []
  cdp.on('Network.loadingFinished', event => requests.push(event.encodedDataLength))
  const dataRequests = []
  page.on('requestfinished', request => { if (/\/(data|packs)\//.test(request.url())) dataRequests.push(request.url()) })
  const start = Date.now()
  await page.goto(base + route.path, { waitUntil: 'load' })
  await page.locator(route.ready).first().waitFor({ state: 'attached', timeout: 60000 }).catch(() => {})
  const readyMs = Date.now() - start
  if (route.explore) {
    const button = page.getByRole('button', { name: 'Explore independently' })
    if (await button.isVisible().catch(() => false)) await button.click()
    await page.locator('canvas').first().waitFor({ timeout: 60000 }).catch(() => {})
  }
  await page.waitForTimeout(3000)
  const vitals = await page.evaluate(() => globalThis.__perf)
  const tbt = vitals.longTasks.filter(([startTime]) => startTime >= vitals.fcp).reduce((total, [, duration]) => total + Math.max(0, duration - 50), 0)
  const longestTask = vitals.longTasks.filter(([startTime]) => startTime >= vitals.fcp).reduce((longest, [, duration]) => Math.max(longest, duration), 0)
  const drag = route.drag ? await frameTimesDuringDrag(page, route.drag === true ? 'canvas' : route.drag) : null
  const metrics = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(({ name, value }) => [name, value]))
  await context.close()
  return {
    route: route.name, profile: profileName, readyMs, fcp: Math.round(vitals.fcp), lcp: Math.round(vitals.lcp), cls: Number(vitals.cls.toFixed(4)),
    tbt: Math.round(tbt), longestTask: Math.round(longestTask), longTasks: vitals.longTasks.length, requests: requests.length,
    transferKiB: Number((requests.reduce((a, b) => a + b, 0) / 1024).toFixed(1)), dataRequests: dataRequests.length,
    heapMiB: Number((metrics.JSHeapUsedSize / 1048576).toFixed(1)), drag,
  }
}

const browser = await chromium.launch({ executablePath, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'] })
const onlyRoutes = option('--routes')?.split(',')
const onlyProfiles = option('--profiles')?.split(',')
const results = []
for (const profileName of Object.keys(profiles).filter(name => !onlyProfiles || onlyProfiles.includes(name))) {
  for (const route of routes.filter(item => !onlyRoutes || onlyRoutes.includes(item.name))) {
    const samples = []
    for (let run = 0; run < runs; run++) samples.push(await measure(browser, route, profileName))
    const pick = (key) => median(samples.map(sample => sample[key]))
    const drags = samples.map(sample => sample.drag).filter(Boolean)
    const row = {
      route: route.name, profile: profileName, runs,
      readyMs: pick('readyMs'), fcp: pick('fcp'), lcp: pick('lcp'), cls: pick('cls'), tbt: pick('tbt'), longestTask: pick('longestTask'), longTasks: pick('longTasks'),
      requests: pick('requests'), transferKiB: pick('transferKiB'), dataRequests: pick('dataRequests'), heapMiB: pick('heapMiB'),
      ...(drags.length ? { frameP50: median(drags.map(d => d.p50)), frameP95: median(drags.map(d => d.p95)), frameP99: median(drags.map(d => d.p99)) } : {}),
    }
    results.push(row)
    console.log(JSON.stringify(row))
  }
}
await browser.close()
server?.close()
const out = option('--out')
if (out) await writeFile(out, JSON.stringify({ base, runs, chrome: executablePath, results }, null, 2) + '\n')
