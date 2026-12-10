// Mimas and Miranda on the surface map with day and night shown, in a build that draws them as spheres and in one
// that draws them on their cited triaxial ellipsoids: screenshots, differing pixels, the scale bar and the subsolar
// point each build prints. Usage: node smap-triaxial.mjs <sphere dist> <triaxial dist> <shots dir>
import { spawn } from 'node:child_process'
import { writeFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
const [distA, distB, out] = process.argv.slice(2)
const serve = (dist, port) => new Promise(r => { const c = spawn(process.execPath, ['scripts/perf/serve.mjs', '--dist', dist, '--port', port], { stdio: ['ignore', 'pipe', 'inherit'] }); c.stdout.once('data', () => r(c)) })
const servers = [await serve(distA, '47361'), await serve(distB, '47362')]
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const diffPage = await browser.newPage()
const pixelDiff = (a, b) => diffPage.evaluate(async ([a, b]) => {
  const load = async b64 => { const i = new Image(); i.src = `data:image/png;base64,${b64}`; await i.decode(); return i }
  const [ia, ib] = [await load(a), await load(b)]
  if (ia.width !== ib.width || ia.height !== ib.height) return -1
  const data = img => { const c = new OffscreenCanvas(img.width, img.height), x = c.getContext('2d'); x.drawImage(img, 0, 0); return x.getImageData(0, 0, img.width, img.height).data }
  const [da, db] = [data(ia), data(ib)]; let n = 0
  for (let i = 0; i < da.length; i += 4) if (da[i] !== db[i] || da[i + 1] !== db[i + 1] || da[i + 2] !== db[i + 2]) n++
  return n
}, [a.toString('base64'), b.toString('base64')])
for (const [body, parent, name] of [['naif:601', 'saturn', 'mimas'], ['naif:705', 'uranus', 'miranda']]) for (const jd of ['2461384.5', '2462000.5']) for (const view of ['equirectangular', 'orthographic']) {
  const shots = []
  for (const [port, label] of [['47361', 'sphere'], ['47362', 'triaxial']]) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 860 } })
    await context.addInitScript(() => localStorage.setItem('solar-atlas-first-run-v1', 'complete'))
    const page = await context.newPage()
    await page.goto(`http://127.0.0.1:${port}/?page=explorer&lang=en&focused=${encodeURIComponent(body)}&bodies=earth,${parent},${encodeURIComponent(body)}&jd=${jd}&smap=${view}`)
    const svg = page.locator(`.surface-map-svg[data-view=${view}][data-ready=true]`)
    await svg.waitFor({ timeout: 30000 })
    await page.locator('.surface-map-night-toggle input').check()
    const sub = page.locator('[data-testid=surface-map-subsolar]'); await sub.waitFor({ timeout: 30000 })
    await page.waitForTimeout(800)
    const png = await svg.screenshot()
    await writeFile(`${out}/${name}-${jd}-${view}-${label}.png`, png)
    shots.push({ label, png, shape: await svg.getAttribute('data-shape'), scale: (await page.locator('[data-testid=surface-map-scale]').textContent()).trim(), subsolar: (await sub.innerText()).split('.')[0] + '.' + (await sub.innerText()).split('.')[1].slice(0, 2) })
    await context.close()
  }
  const pixels = await pixelDiff(shots[0].png, shots[1].png)
  console.log(JSON.stringify({ body: name, jd, view, pixels, sphere: { scale: shots[0].scale, subsolar: shots[0].subsolar }, triaxial: { shape: shots[1].shape, scale: shots[1].scale, subsolar: shots[1].subsolar } }))
}
await browser.close(); servers.forEach(s => s.kill())
