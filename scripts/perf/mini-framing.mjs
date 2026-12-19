// Element space's mini 3D view under three arrival timings: loads /?page=elements at a fixed
// epoch --runs times, with data requests undelayed (none), each delayed 1.5 s (slow) or each
// delayed 0–1.2 s at random so they arrive out of order (random), and counts the distinct
// screenshots of the mini canvas after the network settles. One hash per mode is a stable frame.
// Usage: node scripts/perf/mini-framing.mjs [--mode none|slow|random] [--runs 10] [--dist dist]
//   [--port 4391] [--base https://deployed.example] [--save] (pictures go to .local/) [--settle 2500] (longest wait for a settled picture, ms)
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chromium } from 'playwright-core'
import { settledScreenshot } from '@dajiaohuang/orbcraft/site'
const args = process.argv.slice(2)
const opt = (n, f) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : f }
const runs = Number(opt('--runs', '5')), port = opt('--port', '4391'), mode = opt('--mode', 'none'), dist = opt('--dist', 'dist')
const base = opt('--base', '')
let server
if (!base) {
  server = spawn(process.execPath, ['scripts/perf/serve.mjs', '--dist', dist, '--port', port], { stdio: ['ignore', 'pipe', 'inherit'] })
  await new Promise(r => server.stdout.once('data', r))
}
const origin = base || `http://localhost:${port}`
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const results = {}
for (let r = 0; r < runs; r++) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()
  const log = []
  if (mode !== 'none') await page.route('**/*', async route => {
    const u = route.request().url()
    const isData = /\/data\/|\.json|\.bin/.test(u) && !/assets\//.test(u)
    const delay = mode === 'slow' ? (isData ? 1500 : 0) : mode === 'random' ? Math.random() * 1200 : 0
    if (delay) await new Promise(res => setTimeout(res, delay))
    await route.continue().catch(() => {})
  })
  page.on('request', q => log.push(q.url().replace(origin, '')))
  await page.goto(`${origin}/?page=elements&lang=en&jd=2461000.5`, { waitUntil: 'load' })
  const sel = '.linked-space-panel canvas'
  await page.waitForSelector(sel, { timeout: 60000 })
  await page.waitForLoadState('networkidle', { timeout: 120000 })
  // --settle is now the longest wait for two equal captures in a row, not a fixed wait.
  const element = page.locator(sel).first()
  const settledShot = await settledScreenshot({ evaluate: (fn, arg) => page.evaluate(fn, arg), screenshot: shot => element.screenshot(shot) }, {}, { timeoutMs: Number(opt('--settle', '2500')) })
  const shot = settledShot?.bytes ?? await element.screenshot()
  const h = createHash('sha256').update(shot).digest('hex').slice(0, 12)
  results[h] = (results[h] ?? 0) + 1
  if (args.includes('--save')) (await import('node:fs')).writeFileSync(`.local/mini-${mode}-${r}-${h}.png`, shot)
  if (args.includes('--log') && r === 0) console.log(log.filter(u => !u.includes('/assets/')).join('\n'))
  await ctx.close()
}
console.log(mode, JSON.stringify(results))
await browser.close(); server?.kill()
