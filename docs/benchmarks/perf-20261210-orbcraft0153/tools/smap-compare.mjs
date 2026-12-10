// Compare the surface map's SVG markup and pixels between two dists for every view.
import { spawn } from 'node:child_process'
import { chromium } from 'playwright-core'
const [distA, distB, out] = process.argv.slice(2)
const serve = (dist, port) => new Promise((resolve) => { const c = spawn(process.execPath, ['scripts/perf/serve.mjs', '--dist', dist, '--port', port], { stdio: ['ignore', 'pipe', 'inherit'] }); c.stdout.once('data', () => resolve(c)) })
const servers = [await serve(distA, '47331'), await serve(distB, '47332')]
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const views = ['equirectangular', 'mollweide', 'orthographic', 'north-polar', 'south-polar', 'azimuthal-equidistant']
const cases = []
for (const body of ['mars', 'moon', 'mercury']) for (const view of views) cases.push({ body, view, lang: body === 'moon' ? 'zh' : 'en' })
let differ = 0
for (const { body, view, lang } of cases) {
  const shots = []
  for (const port of ['47331', '47332']) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 860 } })
    await context.addInitScript(() => localStorage.setItem('solar-atlas-first-run-v1', 'complete'))
    const page = await context.newPage()
    await page.goto(`http://127.0.0.1:${port}/?page=explorer&lang=${lang}&focused=${body}&bodies=earth,${body}&jd=2461384.5&smap=${view}`, { waitUntil: 'load' })
    const svg = page.locator(`.surface-map-svg[data-view=${view}][data-ready=true]`)
    await svg.waitFor({ timeout: 30000 })
    await page.waitForTimeout(800)
    shots.push({ html: await svg.evaluate(e => e.outerHTML), png: await svg.screenshot() })
    if (out) await svg.screenshot({ path: `${out}/smap-${body}-${view}-${port === '47331' ? 'before' : 'after'}.png` })
    await context.close()
  }
  const same = shots[0].html === shots[1].html, pix = Buffer.compare(shots[0].png, shots[1].png) === 0
  if (!same || !pix) differ++
  console.log(`${same && pix ? 'same' : 'DIFF'} ${body} ${view} markup ${same ? 'same' : 'differs'} · png ${pix ? 'identical bytes' : 'differs'} · ${shots[0].html.length} chars`)
}
console.log(`${cases.length - differ} of ${cases.length} surface map views identical`)
await browser.close(); for (const s of servers) s.kill()
process.exit(differ ? 1 : 0)
