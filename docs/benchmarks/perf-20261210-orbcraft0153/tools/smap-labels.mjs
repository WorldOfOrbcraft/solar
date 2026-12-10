import { spawn } from 'node:child_process'
import { chromium } from 'playwright-core'
const dists = process.argv.slice(2)
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' })
let port = 47341
for (const dist of dists) {
  const child = await new Promise(r => { const c = spawn(process.execPath, ['scripts/perf/serve.mjs', '--dist', dist, '--port', String(port)], { stdio: ['ignore', 'pipe', 'inherit'] }); c.stdout.once('data', () => r(c)) })
  for (const lang of ['en', 'zh']) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 860 } })
    await context.addInitScript(() => localStorage.setItem('solar-atlas-first-run-v1', 'complete'))
    const page = await context.newPage()
    await page.goto(`http://127.0.0.1:${port}/?page=explorer&lang=${lang}&focused=mars&bodies=earth,mars&smap=equirectangular`)
    await page.waitForSelector('.surface-map-svg[data-ready=true]', { timeout: 30000 })
    const options = await page.$$eval('.surface-map-controls select option', os => os.map(o => o.textContent))
    console.log(dist, lang, JSON.stringify(options))
    await context.close()
  }
  child.kill(); port++
}
await browser.close()
