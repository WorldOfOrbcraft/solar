// Mimas and Miranda on the surface map, day and night shown, in two builds: the map's SVG markup, scale bar and subsolar
// text compared (pixels are not a measure here: the map's translucent panel lies over the live 3D view).
// Usage: node smap-triaxial-markup.mjs <dist A> <dist B>
import { spawn } from 'node:child_process'
import { chromium } from 'playwright-core'
const [distA, distB] = process.argv.slice(2)
const serve = (dist, port) => new Promise(r => { const c = spawn(process.execPath, ['scripts/perf/serve.mjs', '--dist', dist, '--port', port], { stdio: ['ignore', 'pipe', 'inherit'] }); c.stdout.once('data', () => r(c)) })
const servers = [await serve(distA, '47371'), await serve(distB, '47372')]
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let same = 0, total = 0
for (const [body, parent, name] of [['naif:601', 'saturn', 'mimas'], ['naif:705', 'uranus', 'miranda']]) for (const jd of ['2461384.5', '2462000.5']) for (const view of ['equirectangular', 'mollweide', 'orthographic', 'north-polar']) {
  const got = []
  for (const port of ['47371', '47372']) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 860 } })
    await context.addInitScript(() => localStorage.setItem('solar-atlas-first-run-v1', 'complete'))
    const page = await context.newPage()
    await page.goto(`http://127.0.0.1:${port}/?page=explorer&lang=en&focused=${encodeURIComponent(body)}&bodies=earth,${parent},${encodeURIComponent(body)}&jd=${jd}&smap=${view}`)
    const svg = page.locator(`.surface-map-svg[data-view=${view}][data-ready=true]`)
    await svg.waitFor({ timeout: 30000 })
    await page.locator('.surface-map-night-toggle input').check()
    await page.locator('[data-testid=surface-map-subsolar]').waitFor({ timeout: 30000 })
    await page.waitForTimeout(800)
    got.push({ markup: await svg.evaluate(e => e.outerHTML), shape: await svg.getAttribute('data-shape'), text: await page.locator('.surface-map').innerText() })
    await context.close()
  }
  total++
  const ok = got[0].markup === got[1].markup && got[0].text === got[1].text && got[0].shape === got[1].shape
  if (ok) same++
  console.log(`${ok ? 'same' : 'DIFF'} ${name} ${jd} ${view} shape ${got[0].shape}/${got[1].shape} · markup ${got[0].markup.length} chars${got[0].markup === got[1].markup ? '' : ' differs'} · text${got[0].text === got[1].text ? ' same' : ' differs'}`)
}
console.log(`${same} of ${total} triaxial views identical`)
await browser.close(); servers.forEach(s => s.kill())
process.exit(same === total ? 0 : 1)
