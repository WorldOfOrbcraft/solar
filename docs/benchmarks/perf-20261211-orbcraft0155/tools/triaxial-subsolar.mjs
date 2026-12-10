import { spawn } from 'node:child_process'
import { chromium } from 'playwright-core'
const [dist] = process.argv.slice(2)
const child = await new Promise(r => { const c = spawn(process.execPath, ['scripts/perf/serve.mjs', '--dist', dist, '--port', '47391'], { stdio: ['ignore', 'pipe', 'inherit'] }); c.stdout.once('data', () => r(c)) })
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
for (const [body, parent] of [['naif:601', 'saturn'], ['naif:705', 'uranus']]) for (const jd of ['2461384.5', '2462000.5']) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } })
  await context.addInitScript(() => localStorage.setItem('solar-atlas-first-run-v1', 'complete'))
  const page = await context.newPage()
  await page.goto(`http://127.0.0.1:47391/?page=explorer&lang=en&focused=${encodeURIComponent(body)}&bodies=earth,${parent},${encodeURIComponent(body)}&jd=${jd}&smap=equirectangular`)
  try {
    await page.locator('.surface-map-svg[data-ready=true]').waitFor({ timeout: 30000 })
    const toggle = page.locator('.surface-map-night-toggle input')
    if (await toggle.isDisabled()) { console.log(body, jd, 'no sunFromBody'); await context.close(); continue }
    await toggle.check()
    const el = page.locator('[data-testid=surface-map-subsolar]'); await el.waitFor({ timeout: 30000 })
    console.log(JSON.stringify({ body, jd, lon: await el.getAttribute('data-lon'), lat: await el.getAttribute('data-lat'), night: (await page.locator('[data-testid=surface-map-night]').getAttribute('d')).length }))
  } catch (e) { console.log(body, jd, 'failed', e.message.split('\n')[0]) }
  await context.close()
}
await browser.close(); child.kill()
