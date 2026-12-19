// Canvas equivalence and size following of two builds: serves each dist/ on its own port,
// opens fixed canvas views (deck 2D and 3D at a fixed epoch, element space, the about page's
// Gaia plots, the catalog), compares each canvas's screenshot pixel by pixel, and then checks on
// both builds that every canvas's backing store follows its box after a window resize, a turn
// of a phone, an inspector panel opening, the host hidden and shown again and a route left and
// entered again. Exits non-zero on any difference or any canvas that does not follow.
// With --sequence deck-3d (a comma-separated list of view names) those views' pictures are also
// compared after every step of the size checks: mount, three window sizes, the inspector opened
// and closed, the host hidden, resized and shown, and on a phone mount, landscape and portrait.
// --only limits the run to the named views.
// Usage: node scripts/perf/canvases.mjs --before <dist> [--after dist] [--ports 47641,47642] [--out dir]
//   [--only deck-3d,elements] [--sequence deck-3d]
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
const [portA, portB] = option('--ports', '47641,47642').split(',')
const out = option('--out')
const only = option('--only')?.split(',')
const sequence = option('--sequence')?.split(',') ?? []
const serve = (dist, port) => new Promise((resolve, reject) => {
  const child = spawn(process.execPath, ['scripts/perf/serve.mjs', '--dist', dist, '--port', port], { stdio: ['ignore', 'pipe', 'inherit'] })
  child.stdout.once('data', () => resolve(child))
  child.once('error', reject)
})
const jd = '2461000.5'
const views = [
  { name: 'deck-2d', path: `/?lang=en&view=2d&jd=${jd}` },
  { name: 'deck-3d', path: `/?lang=en&view=3d&jd=${jd}` },
  { name: 'elements', path: '/?page=elements&lang=en' },
  { name: 'about', path: '/?page=about&lang=en',
    steps: async page => {
      // The laboratories further down mount when the reader scrolls near them (on phones).
      const button = page.locator('button:has-text("Open Pleiades-area example")').first()
      for (let step = 0; step < 240 && !await button.count(); step++) { await page.evaluate(() => window.scrollBy(0, 600)); await page.waitForTimeout(250) }
      await button.scrollIntoViewIfNeeded({ timeout: 120000 }); await button.click(); await page.waitForTimeout(3000) } },
  { name: 'catalog', path: '/?page=catalog&lang=en' },
].filter(view => !only || only.includes(view.name))
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const servers = [await serve(before, portA), await serve(after, portB)]
const settle = async page => { await page.waitForLoadState('networkidle').catch(() => {}); await page.waitForTimeout(1200) }
async function open(port, view, mobile = false) {
  const context = await browser.newContext(mobile
    ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, reducedMotion: 'reduce' }
    : { viewport: { width: 1280, height: 860 }, deviceScaleFactor: 1, reducedMotion: 'reduce' })
  await context.addInitScript(() => localStorage.setItem('solar-atlas-first-run-v1', 'complete'))
  // Captions print the wall clock; a fixed date keeps them the same in both builds.
  await context.clock.setFixedTime(new Date('2026-12-09T00:00:00Z'))
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(String(error)))
  await page.goto(`http://127.0.0.1:${port}${view.path}`, { waitUntil: 'load' })
  await view.steps?.(page)
  await page.waitForSelector('canvas', { timeout: 60000 }).catch(() => {})
  await settle(page)
  return { page, context, errors }
}
// Every visible canvas: its box and its backing store. A canvas follows its box when the
// backing store is the box times one ratio for both sides (within a pixel of rounding), the
// same ratio as before the change.
const canvases = page => page.evaluate(() => [...document.querySelectorAll('canvas')].map(canvas => {
  const box = canvas.getBoundingClientRect()
  return { width: box.width, height: box.height, backingWidth: canvas.width, backingHeight: canvas.height }
}).filter(entry => entry.width > 4 && entry.height > 4))
const ratio = entry => [entry.backingWidth / entry.width, entry.backingHeight / entry.height]
function follows(start, end, label) {
  const problems = []
  if (start.length !== end.length) return [`${label}: ${start.length} canvases before, ${end.length} after`]
  start.forEach((a, index) => {
    const b = end[index]
    const [ax, ay] = ratio(a), [bx, by] = ratio(b)
    const close = (r, s, size) => Math.abs(r * size - s * size) <= 1.5
    if (!close(ax, bx, b.width) || !close(ay, by, b.height)) problems.push(`${label} canvas ${index}: ${a.backingWidth}×${a.backingHeight} for ${a.width.toFixed(1)}×${a.height.toFixed(1)}, then ${b.backingWidth}×${b.backingHeight} for ${b.width.toFixed(1)}×${b.height.toFixed(1)}`)
  })
  return problems
}
// The size is read again in the frame after the ResizeObserver tells of a change; on a busy
// machine that frame can come late, so each check waits up to two seconds for the canvases.
async function settled(page, start, label) {
  let problems = []
  for (let waited = 0; waited <= 2000; waited += 250) {
    await page.waitForTimeout(250)
    const now = await canvases(page)
    problems = follows(start, now, label)
    if (!problems.length) return { now, problems }
  }
  return { now: await canvases(page), problems }
}
async function canvasPictures(page) {
  const handles = await page.locator('canvas').elementHandles()
  const pictures = []
  for (const handle of handles) {
    const box = await handle.boundingBox()
    if (!box || box.width <= 4 || box.height <= 4) continue
    // Fonts and images ready, then two equal captures in a row (in place of the fixed wait before each picture).
    const result = await settledScreenshot({ evaluate: (fn, arg) => page.evaluate(fn, arg), screenshot: shot => handle.screenshot(shot) }, { animations: 'disabled' }, { timeoutMs: 4000 })
    pictures.push(result?.bytes ? Buffer.from(result.bytes) : await handle.screenshot({ animations: 'disabled' }))
  }
  return pictures
}
const comparePage = await (await browser.newContext()).newPage()
async function pixelDiff(a, b) {
  return comparePage.evaluate(async ([a64, b64]) => {
    const load = async (b64) => { const image = new Image(); image.src = `data:image/png;base64,${b64}`; await image.decode(); return image }
    const [ia, ib] = await Promise.all([load(a64), load(b64)])
    if (ia.width !== ib.width || ia.height !== ib.height) return { size: `${ia.width}×${ia.height} vs ${ib.width}×${ib.height}`, pixels: -1 }
    const read = (image) => { const canvas = new OffscreenCanvas(image.width, image.height); const ctx = canvas.getContext('2d'); ctx.drawImage(image, 0, 0); return ctx.getImageData(0, 0, image.width, image.height).data }
    const da = read(ia), db = read(ib)
    let pixels = 0, max = 0
    for (let i = 0; i < da.length; i += 4) {
      const d = Math.max(Math.abs(da[i] - db[i]), Math.abs(da[i + 1] - db[i + 1]), Math.abs(da[i + 2] - db[i + 2]), Math.abs(da[i + 3] - db[i + 3]))
      if (d) { pixels++; max = Math.max(max, d) }
    }
    return { size: `${ia.width}×${ia.height}`, pixels, max }
  }, [a.toString('base64'), b.toString('base64')])
}

async function sizeChecks(port, view) {
  const problems = []
  {
    const { page, context, errors } = await open(port, view)
    let start = await canvases(page)
    for (const size of [{ width: 1000, height: 700 }, { width: 1440, height: 900 }, { width: 1280, height: 860 }]) {
      await page.setViewportSize(size)
      const result = await settled(page, start, `${view.name} resize ${size.width}×${size.height}`)
      problems.push(...result.problems); start = result.now
    }
    const toggle = page.locator('.inspector-toggle').first()
    if (await toggle.count() && await toggle.isVisible()) {
      await toggle.click()
      const opened = await settled(page, start, `${view.name} inspector`); problems.push(...opened.problems); start = opened.now
      await toggle.click().catch(() => {})
      const closed = await settled(page, start, `${view.name} inspector closed`); problems.push(...closed.problems); start = closed.now
    }
    // The host hidden and shown again: its size goes to nothing and back.
    await page.evaluate(() => { for (const canvas of document.querySelectorAll('canvas')) canvas.parentElement.style.display = 'none' })
    await page.waitForTimeout(300)
    await page.setViewportSize({ width: 1100, height: 760 })
    await page.waitForTimeout(300)
    await page.evaluate(() => { for (const canvas of document.querySelectorAll('canvas')) canvas.parentElement.style.display = '' })
    { const shown = await settled(page, start, `${view.name} hidden, resized and shown`); problems.push(...shown.problems); start = shown.now }
    // A route left and entered again.
    if (!view.path.includes('page=timeline')) {
      await page.goto(`http://127.0.0.1:${port}/?page=timeline&lang=en`, { waitUntil: 'load' })
      await page.waitForTimeout(800)
      await page.goBack({ waitUntil: 'load' })
      await view.steps?.(page)
      await page.waitForSelector('canvas', { timeout: 60000 }).catch(() => {})
      await settle(page)
      await page.setViewportSize({ width: 1280, height: 860 }); await page.waitForTimeout(1000)
      const now = await canvases(page)
      if (!now.length && start.length) problems.push(`${view.name} route back: no canvas`)
      for (const [index, entry] of now.entries()) {
        const [x, y] = ratio(entry)
        if (Math.abs(x - y) * Math.max(entry.width, entry.height) > 1.5) problems.push(`${view.name} route back canvas ${index}: ${entry.backingWidth}×${entry.backingHeight} for ${entry.width}×${entry.height}`)
      }
    }
    if (errors.length) problems.push(`${view.name}: page errors ${errors.join(' | ')}`)
    await context.close()
  }
  {
    const { page, context } = await open(port, view, true)
    let start = await canvases(page)
    await page.setViewportSize({ width: 844, height: 390 })
    const landscape = await settled(page, start, `${view.name} mobile landscape`); problems.push(...landscape.problems); start = landscape.now
    await page.setViewportSize({ width: 390, height: 844 })
    problems.push(...(await settled(page, start, `${view.name} mobile portrait`)).problems)
    await context.close()
  }
  return problems
}

// The pictures of one view after each step of the size checks, each taken once the canvases
// follow their boxes again.
async function sequencePictures(port, view) {
  const steps = []
  const take = async (page, label) => { steps.push({ label, pictures: await canvasPictures(page) }) }
  {
    const { page, context } = await open(port, view)
    let start = await canvases(page)
    await take(page, 'mount 1280×860')
    for (const size of [{ width: 1000, height: 700 }, { width: 1440, height: 900 }, { width: 1280, height: 860 }]) {
      await page.setViewportSize(size)
      start = (await settled(page, start, 'resize')).now
      await take(page, `resize ${size.width}×${size.height}`)
    }
    const toggle = page.locator('.inspector-toggle').first()
    if (await toggle.count() && await toggle.isVisible()) {
      await toggle.click()
      start = (await settled(page, start, 'inspector')).now
      await take(page, 'inspector open')
      await toggle.click().catch(() => {})
      start = (await settled(page, start, 'inspector closed')).now
      await take(page, 'inspector closed')
    }
    await page.evaluate(() => { for (const canvas of document.querySelectorAll('canvas')) canvas.parentElement.style.display = 'none' })
    await page.waitForTimeout(300)
    await page.setViewportSize({ width: 1100, height: 760 })
    await page.waitForTimeout(300)
    await page.evaluate(() => { for (const canvas of document.querySelectorAll('canvas')) canvas.parentElement.style.display = '' })
    start = (await settled(page, start, 'shown')).now
    await take(page, 'hidden, resized to 1100×760 and shown')
    await context.close()
  }
  {
    const { page, context } = await open(port, view, true)
    let start = await canvases(page)
    await take(page, 'phone portrait mount')
    await page.setViewportSize({ width: 844, height: 390 })
    start = (await settled(page, start, 'landscape')).now
    await take(page, 'phone landscape')
    await page.setViewportSize({ width: 390, height: 844 })
    start = (await settled(page, start, 'portrait')).now
    await take(page, 'phone portrait again')
    await context.close()
  }
  return steps
}

let failed = 0
if (out) await mkdir(out, { recursive: true })
try {
  for (const view of views) {
    const [a, b] = [await open(portA, view), await open(portB, view)]
    const [pa, pb] = [await canvasPictures(a.page), await canvasPictures(b.page)]
    await a.context.close(); await b.context.close()
    if (pa.length !== pb.length) { failed++; console.log(`DIFF ${view.name.padEnd(10)} ${pa.length} canvases vs ${pb.length}`); continue }
    for (const [index, picture] of pa.entries()) {
      const diff = picture.equals(pb[index]) ? { size: 'identical bytes', pixels: 0 } : await pixelDiff(picture, pb[index])
      if (diff.pixels) failed++
      console.log(`${diff.pixels ? 'DIFF' : 'same'} ${view.name.padEnd(10)} canvas ${index} pixels ${diff.pixels}${diff.max ? ` (max ${diff.max}/255)` : ''} (${diff.size})`)
      if (out && diff.pixels) { await writeFile(join(out, `${view.name}-${index}-before.png`), picture); await writeFile(join(out, `${view.name}-${index}-after.png`), pb[index]) }
    }
    if (!pa.length) console.log(`none ${view.name.padEnd(10)} no canvas drawn`)
  }
  for (const view of views.filter(item => sequence.includes(item.name))) {
    const [sa, sb] = [await sequencePictures(portA, view), await sequencePictures(portB, view)]
    for (const [step, a] of sa.entries()) {
      const b = sb[step]
      if (!b || a.pictures.length !== b.pictures.length) { failed++; console.log(`DIFF ${view.name} ${a.label}: ${a.pictures.length} canvases vs ${b?.pictures.length}`); continue }
      for (const [index, picture] of a.pictures.entries()) {
        const diff = picture.equals(b.pictures[index]) ? { size: 'identical bytes', pixels: 0 } : await pixelDiff(picture, b.pictures[index])
        if (diff.pixels) failed++
        console.log(`${diff.pixels ? 'DIFF' : 'same'} ${view.name} ${a.label.padEnd(40)} canvas ${index} pixels ${diff.pixels}${diff.max ? ` (max ${diff.max}/255)` : ''} (${diff.size})`)
        if (out && diff.pixels) { const name = `${view.name}-${a.label.replace(/[^a-z0-9]+/gi, '-')}-${index}`; await writeFile(join(out, `${name}-before.png`), picture); await writeFile(join(out, `${name}-after.png`), b.pictures[index]) }
      }
    }
  }
  for (const [label, port] of [['before', portA], ['after', portB]]) {
    for (const view of views) {
      const problems = await sizeChecks(port, view)
      if (problems.length) failed++
      console.log(`${problems.length ? 'FAIL' : 'ok  '} ${label} ${view.name.padEnd(10)} size follows${problems.length ? `: ${problems.join('; ')}` : ''}`)
    }
  }
} finally {
  await browser.close()
  for (const server of servers) server.kill()
}
console.log(failed ? `${failed} problem(s)` : 'all canvases identical and following their boxes')
if (failed) process.exitCode = 1
