// Mollweide map screenshots, several per build, with pixel counts of differences against the first.
import { spawn } from 'node:child_process'
import { chromium } from 'playwright-core'
const [distA, distB, repeats = '4'] = process.argv.slice(2)
const serve = (dist, port) => new Promise(r => { const c = spawn(process.execPath, ['scripts/perf/serve.mjs', '--dist', dist, '--port', port], { stdio: ['ignore', 'pipe', 'inherit'] }); c.stdout.once('data', () => r(c)) })
const servers = [await serve(distA, '47351'), await serve(distB, '47352')]
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const tool = await (await browser.newContext()).newPage()
const diff = (a, b) => tool.evaluate(async ([a, b]) => {
  const load = async src => { const i = new Image(); i.src = src; await i.decode(); const c = new OffscreenCanvas(i.width, i.height); const x = c.getContext('2d'); x.drawImage(i, 0, 0); return x.getImageData(0, 0, i.width, i.height) }
  const [p, q] = await Promise.all([load(a), load(b)]); if (p.width !== q.width || p.height !== q.height) return `size ${p.width}x${p.height} vs ${q.width}x${q.height}`
  let n = 0, max = 0; for (let k = 0; k < p.data.length; k += 4) { let d = 0; for (let j = 0; j < 4; j++) d = Math.max(d, Math.abs(p.data[k + j] - q.data[k + j])); if (d) { n++; max = Math.max(max, d) } }
  return `${n} px differ, max ${max}/255`
}, [`data:image/png;base64,${a.toString('base64')}`, `data:image/png;base64,${b.toString('base64')}`])
for (const body of ['mars', 'moon', 'mercury']) {
  const shots = []
  for (let r = 0; r < Number(repeats); r++) for (const port of ['47351', '47352']) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 860 } })
    await context.addInitScript(() => localStorage.setItem('solar-atlas-first-run-v1', 'complete'))
    const page = await context.newPage()
    await page.goto(`http://127.0.0.1:${port}/?page=explorer&lang=${body === 'moon' ? 'zh' : 'en'}&focused=${body}&bodies=earth,${body}&jd=2461384.5&smap=mollweide`)
    const svg = page.locator('.surface-map-svg[data-view=mollweide][data-ready=true]'); await svg.waitFor({ timeout: 30000 }); await page.waitForTimeout(800)
    shots.push({ port, png: await svg.screenshot(), box: JSON.stringify(await svg.boundingBox()) }); await context.close()
  }
  const first = shots[0]
  for (const s of shots.slice(1)) console.log(body, s.port === '47351' ? 'A' : 'B', 'vs first A:', await diff(first.png, s.png), s.box === first.box ? '' : `box ${first.box} → ${s.box}`)
}
await browser.close(); for (const s of servers) s.kill()
