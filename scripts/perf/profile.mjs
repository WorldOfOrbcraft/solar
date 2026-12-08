// CPU profile of one page load: self time per script (and the top functions) from the V8
// sampling profiler, under the same mobile or desktop profile as scripts/perf/pages.mjs.
// Usage: node scripts/perf/profile.mjs --path '/?page=timeline&lang=en' [--profile mobile]
//   [--dist dist] [--port 47331] [--ms 4000] [--top 15] [--first-run complete] [--requests]
import { chromium } from 'playwright-core'
import { startServer } from './serve.mjs'

const args = process.argv.slice(2)
const option = (name, fallback) => { const index = args.indexOf(name); return index >= 0 ? args[index + 1] : fallback }
const path = option('--path', '/?page=timeline&lang=en')
const mobile = option('--profile', 'mobile') === 'mobile'
const port = option('--port', '47331')
const waitMs = Number(option('--ms', '4000'))
const top = Number(option('--top', '15'))
const server = await startServer()
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'] })
const context = await browser.newContext(mobile ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : { viewport: { width: 1440, height: 900 } })
if (option('--first-run')) await context.addInitScript(() => { try { localStorage.setItem('solar-atlas-first-run-v1', 'complete') } catch { /* measurement only */ } })
const page = await context.newPage()
const requested = []
page.on('requestfinished', request => requested.push(request.url().replace(/^https?:\/\/[^/]+/, '')))
const cdp = await context.newCDPSession(page)
if (mobile) {
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
  await cdp.send('Network.enable')
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 9e6 / 8, uploadThroughput: 1.5e6 / 8 })
}
await cdp.send('Profiler.enable')
await cdp.send('Profiler.setSamplingInterval', { interval: 200 })
await cdp.send('Profiler.start')
await page.goto(`http://127.0.0.1:${port}${path}`, { waitUntil: 'load' })
await page.waitForTimeout(waitMs)
const { profile } = await cdp.send('Profiler.stop')
await browser.close()
server.close()

// Self time per node from the sample deltas.
const self = new Map()
const byId = new Map(profile.nodes.map(node => [node.id, node]))
profile.samples.forEach((id, index) => self.set(id, (self.get(id) ?? 0) + (profile.timeDeltas[index] ?? 0) / 1000))
const scripts = new Map(), functions = new Map()
for (const [id, ms] of self) {
  const frame = byId.get(id).callFrame
  if (['(idle)', '(program)', '(root)'].includes(frame.functionName)) continue
  const script = frame.url ? frame.url.replace(/^https?:\/\/[^/]+/, '') : frame.functionName || '(native)'
  scripts.set(script, (scripts.get(script) ?? 0) + ms)
  const name = `${frame.functionName || '(anonymous)'} ${script}:${frame.lineNumber + 1}:${frame.columnNumber + 1}`
  functions.set(name, (functions.get(name) ?? 0) + ms)
}
const total = [...scripts.values()].reduce((a, b) => a + b, 0)
const print = (title, map) => {
  console.log(`\n${title}`)
  for (const [name, ms] of [...map].sort((a, b) => b[1] - a[1]).slice(0, top)) console.log(`${ms.toFixed(1).padStart(8)} ms  ${name}`)
}
console.log(`${path} · ${mobile ? 'mobile (4× CPU)' : 'desktop'} · busy ${total.toFixed(0)} ms`)
print('Self time by script', scripts)
print('Self time by function', functions)
if (args.includes('--requests')) console.log(`\nRequests (${requested.length})\n${requested.join('\n')}`)
