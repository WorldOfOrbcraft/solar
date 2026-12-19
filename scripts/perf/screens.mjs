// Visual equivalence of two builds: serves each dist/ on its own port, opens the same fixed
// views once their content has settled, and compares element screenshots pixel by pixel and
// the element's markup. Exits non-zero on any difference.
// Usage: node scripts/perf/screens.mjs --before <dist> [--after dist] [--ports 47321,47322] [--out dir]
import { spawn } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { settledScreenshot } from '@dajiaohuang/orbcraft/site'

const args = process.argv.slice(2)
const option = (name, fallback) => { const index = args.indexOf(name); return index >= 0 ? args[index + 1] : fallback }
const before = option('--before')
if (!before) throw new Error('--before <dist> is required')
const after = option('--after', 'dist')
const [portA, portB] = option('--ports', '47321,47322').split(',')
const out = option('--out')

const serve = (dist, port) => new Promise((resolve, reject) => {
  const child = spawn(process.execPath, ['scripts/perf/serve.mjs', '--dist', dist, '--port', port], { stdio: ['ignore', 'pipe', 'inherit'] })
  child.stdout.once('data', () => resolve(child))
  child.once('error', reject)
})

// Each view: a path, steps after load, the element compared and what marks it as settled.
const views = [
  { name: 'timeline-default', path: '/?page=timeline&lang=en', element: '.timeline-detail', settled: '.timeline-detail .oc-evidence' },
  { name: 'timeline-default-zh', path: '/?page=timeline&lang=zh', element: '.timeline-detail', settled: '.timeline-detail .oc-evidence' },
  { name: 'timeline-list', path: '/?page=timeline&lang=en', element: '.timeline-events', settled: '.timeline-event' },
  { name: 'timeline-axis', path: '/?page=timeline&lang=en', element: '.timeline-axis', settled: '.timeline-axis-svg svg' },
  { name: 'timeline-cassini', path: '/?page=timeline&lang=en&event=cassini-saturn', element: '.timeline-detail', settled: '.timeline-detail .oc-evidence' },
  { name: 'timeline-curiosity-body', path: '/?page=timeline&lang=en&event=curiosity-mars', element: '.timeline-detail', settled: '.timeline-detail .oc-evidence',
    steps: async page => { await page.locator('.timeline-participants button').first().click() } },
  { name: 'timeline-huygens-moon', path: '/?page=timeline&lang=en&event=huygens-titan', element: '.timeline-detail', settled: '.timeline-detail .oc-evidence',
    steps: async page => { await page.locator('.timeline-participants button').first().click() } },
  { name: 'timeline-apollo-legs', path: '/?page=timeline&lang=en&event=apollo-landing', element: '.timeline-detail', settled: '.timeline-detail .oc-evidence' },
  { name: 'compare', path: '/?page=compare&lang=en&cmp=earth,mars,titan,ceres', element: '.compare-workspace', settled: '.compare-workspace tbody tr' },
  { name: 'compare-zh', path: '/?page=compare&lang=zh', element: '.compare-workspace', settled: '.compare-workspace tbody tr' },
  { name: 'stories', path: '/?page=stories&lang=en', element: '.workspace-page', settled: '.workspace-page h1' },
  { name: 'stories-zh', path: '/?page=stories&lang=zh', element: '.workspace-page', settled: '.workspace-page h1' },
  { name: 'shell-nav', path: '/?page=timeline&lang=en', element: 'header, nav', settled: '.timeline-event' },
  { name: 'data', path: '/?page=data&lang=en', element: '.data-workspace', settled: '.data-workspace dd code' },
  { name: 'search-feature', path: '/?page=about&lang=en', element: '.command-results', settled: '.command-results [role=option]:has-text("Olympus Mons")',
    steps: async page => { await page.waitForSelector('.workspace-page'); await page.keyboard.press('Control+k'); await page.waitForSelector('.command-palette input'); await page.waitForTimeout(1500); await page.fill('.command-palette input', 'Olympus') } },
  { name: 'search-event', path: '/?page=about&lang=en', element: '.command-results', settled: '.command-results [role=option]:has-text("Philae")',
    steps: async page => { await page.waitForSelector('.workspace-page'); await page.keyboard.press('Control+k'); await page.waitForSelector('.command-palette input'); await page.waitForTimeout(1500); await page.fill('.command-palette input', 'Philae') } },
  { name: 'inspector-mars', path: '/?page=explorer&lang=en&focused=mars&bodies=earth,mars', element: '.reference-facts', settled: '.reference-features li',
    steps: async page => { await page.waitForSelector('.inspector-toggle', { timeout: 30000 }); await page.click('.inspector-toggle'); await page.waitForTimeout(1000); await page.locator('[role=tab]:has-text("Physical")').first().click() } },
]

const settledOf = async (page, target, options = {}, timeoutMs = 4000) => {
  const result = await settledScreenshot({ evaluate: (fn, arg) => page.evaluate(fn, arg), screenshot: shot => target.screenshot(shot) }, options, { timeoutMs })
  return result?.bytes ?? await target.screenshot(options)
}
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const servers = [await serve(before, portA), await serve(after, portB)]
async function capture(port, view) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 1000 }, deviceScaleFactor: 1, reducedMotion: 'reduce' })
  await context.addInitScript(() => localStorage.setItem('solar-atlas-first-run-v1', 'complete'))
  const page = await context.newPage()
  await page.goto(`http://127.0.0.1:${port}${view.path}`, { waitUntil: 'load' })
  await view.steps?.(page)
  await page.waitForSelector(view.settled, { timeout: 30000 })
  await page.waitForLoadState('networkidle')
  const element = page.locator(view.element).first()
  // Fonts and images ready, then captures a few frames apart until two in a row are equal (in place of a fixed wait).
  const png = await settledOf(page, element, { animations: 'disabled', caret: 'hide' })
  // Markup with attributes in name order: React may set the same attributes in another order
  // when an element was first rendered for a different state.
  const html = await element.evaluate(node => {
    const copy = node.cloneNode(true)
    for (const item of [copy, ...copy.querySelectorAll('*')]) {
      const attributes = [...item.attributes].map(({ name, value }) => [name, value]).sort(([a], [b]) => a < b ? -1 : 1)
      for (const [name] of attributes) item.removeAttribute(name)
      for (const [name, value] of attributes) item.setAttribute(name, value)
    }
    return copy.outerHTML
  })
  await context.close()
  return { html, png }
}
// Pixel comparison in the browser: decodes both PNGs and counts differing pixels.
const comparePage = await (await browser.newContext()).newPage()
async function pixelDiff(a, b) {
  return comparePage.evaluate(async ([a64, b64]) => {
    const load = async (b64) => { const image = new Image(); image.src = `data:image/png;base64,${b64}`; await image.decode(); return image }
    const [ia, ib] = await Promise.all([load(a64), load(b64)])
    if (ia.width !== ib.width || ia.height !== ib.height) return { size: `${ia.width}×${ia.height} vs ${ib.width}×${ib.height}`, pixels: -1 }
    const read = (image) => { const canvas = new OffscreenCanvas(image.width, image.height); const ctx = canvas.getContext('2d'); ctx.drawImage(image, 0, 0); return ctx.getImageData(0, 0, image.width, image.height).data }
    const da = read(ia), db = read(ib)
    let pixels = 0
    for (let i = 0; i < da.length; i += 4) if (da[i] !== db[i] || da[i + 1] !== db[i + 1] || da[i + 2] !== db[i + 2] || da[i + 3] !== db[i + 3]) pixels++
    return { size: `${ia.width}×${ia.height}`, pixels }
  }, [a.toString('base64'), b.toString('base64')])
}

let failed = 0
if (out) await mkdir(out, { recursive: true })
try {
  for (const view of views) {
    const [a, b] = [await capture(portA, view), await capture(portB, view)]
    const diff = a.png.equals(b.png) ? { size: 'identical bytes', pixels: 0 } : await pixelDiff(a.png, b.png)
    const sameHtml = a.html === b.html
    const ok = diff.pixels === 0 && sameHtml
    if (!ok) failed++
    console.log(`${ok ? 'same' : 'DIFF'} ${view.name.padEnd(26)} pixels ${diff.pixels} (${diff.size}) · markup ${sameHtml ? 'same' : 'differs'}`)
    if (out && !ok) {
      await writeFile(join(out, `${view.name}-before.png`), a.png); await writeFile(join(out, `${view.name}-after.png`), b.png)
      await writeFile(join(out, `${view.name}-before.html`), a.html); await writeFile(join(out, `${view.name}-after.html`), b.html)
    }
  }
} finally {
  await browser.close()
  for (const server of servers) server.kill()
}
console.log(failed ? `${failed} view(s) differ` : `${views.length} views identical`)
if (failed) process.exitCode = 1
