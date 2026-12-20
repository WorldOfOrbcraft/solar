// Real-browser check of the surface map's measured views on the built site (dist/): the relief base drawn from the
// measured elevation layer, the elevation profile between two features, and the inspector's element-set line.
// Desktop (1280 × 860) and phone (390 × 844, touch). Screenshots and results go to .local/surface-views/<stamp>/.
// Usage: bun scripts/build-hosted-app.mjs (the hosted build, served at /), then node scripts/perf/surface-views.mjs [--port 4173] [--body moon]
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { settledScreenshot } from '@dajiaohuang/orbcraft/site'
import { startServer } from './serve.mjs'

const args = process.argv.slice(2)
const option = (name, fallback) => { const index = args.indexOf(name); return index >= 0 ? args[index + 1] : fallback }
const port = option('--port', '4173')
const body = option('--body', 'moon')
const stamp = new Date().toISOString().replace(/[:.]/g, '-')
const out = resolve(import.meta.dirname, '../../.local/surface-views', stamp)
mkdirSync(out, { recursive: true })
const server = await startServer()
const origin = `http://127.0.0.1:${port}`
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const results = []
const check = (name, ok, detail = '') => { results.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`) }

async function open(path, mobile) {
  const context = await browser.newContext(mobile ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: 1280, height: 860 } })
  await context.addInitScript(() => localStorage.setItem('solar-atlas-first-run-v1', 'complete'))
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(String(error)))
  await page.goto(`${origin}${path}`, { waitUntil: 'load' })
  return { page, context, errors }
}

try {
  for (const mobile of [false, true]) {
    const label = mobile ? 'phone' : 'desktop'
    const { page, context, errors } = await open(`/?page=explorer&lang=en&focused=${body}&bodies=earth,${body}&smap=equirectangular`, mobile)
    const base = page.locator('[data-testid=surface-map-base]')
    await base.waitFor({ timeout: 30000 })
    await page.waitForSelector('[data-testid=surface-map-observed]', { timeout: 60000 })
    check(`${label}: the measured image is the default base`, await page.getAttribute('[data-testid=surface-map-observed]', 'data-width') !== null)
    await page.locator('[data-testid=surface-map-relief-toggle]').check()
    const note = page.locator('[data-testid=surface-map-relief-note]')
    await note.waitFor({ timeout: 60000 })
    const low = Number(await note.getAttribute('data-low')), high = Number(await note.getAttribute('data-high'))
    check(`${label}: relief drawn from the elevation layer`, Number.isFinite(low) && high > low, `colour range ${low} to ${high} m`)
    await page.waitForFunction(() => document.querySelector('[data-testid=surface-map-observed]')?.getAttribute('data-ms') !== null, null, { timeout: 20000 })
    const drawn = await page.evaluate(() => {
      const canvas = document.querySelector('[data-testid=surface-map-observed]')
      const context = canvas.getContext('2d')
      const data = context.getImageData(0, 0, canvas.width, canvas.height).data
      let opaque = 0, sum = 0, sum2 = 0
      for (let i = 3; i < data.length; i += 4) if (data[i] > 0) { opaque++; const v = data[i - 3]; sum += v; sum2 += v * v }
      const mean = sum / Math.max(1, opaque)
      return { width: canvas.width, opaque, path: canvas.dataset.path, ms: canvas.dataset.ms, sd: Math.sqrt(Math.max(0, sum2 / Math.max(1, opaque) - mean * mean)) }
    })
    check(`${label}: relief pixels on the map`, drawn.opaque > 1000 && drawn.sd > 3, `${drawn.opaque} px, red sd ${drawn.sd.toFixed(1)}, ${drawn.path}, ${drawn.ms} ms`)
    await page.selectOption('[data-testid=surface-map-base] select', '10')
    await page.waitForFunction(() => /×10/.test(document.querySelector('[data-testid=surface-map-relief-note]')?.textContent ?? ''), null, { timeout: 20000 })
    check(`${label}: exaggeration ×10 applies`, true)
    const profile = page.locator('[data-testid=elevation-profile]')
    const hasProfile = await profile.waitFor({ timeout: 30000 }).then(() => true, () => false)
    const samples = hasProfile ? Number(await profile.getAttribute('data-samples')) : 0
    check(`${label}: elevation profile between two features`, samples >= 2, `${samples} samples, ${hasProfile ? await profile.getAttribute('data-gaps') : '—'} gaps`)
    if (hasProfile) {
      const svg = profile.locator('svg')
      await svg.focus()
      await page.keyboard.press('Home')
      await page.keyboard.press('ArrowRight')
      const readout = await page.textContent('[data-testid=elevation-profile-readout]')
      check(`${label}: profile reads by keyboard`, /From the start/.test(readout ?? ''), readout?.trim())
    }
    await page.locator('[data-testid=surface-map-base]').scrollIntoViewIfNeeded()
    await settledScreenshot(page, { path: resolve(out, `${label}-relief.png`), fullPage: false })
    check(`${label}: no page errors`, errors.length === 0, errors.join(' | '))
    await context.close()
  }
  // The inspector's model line for a body whose orbit now comes from the catalog (Naiad, an inventory moon).
  {
    const { page, context, errors } = await open(`/?page=explorer&lang=en&focused=${encodeURIComponent('naif:803')}&bodies=neptune,${encodeURIComponent('naif:803')}`, false)
    const details = page.getByRole('button', { name: /show body details/i })
    if (await details.waitFor({ timeout: 20000 }).then(() => true, () => false)) await details.click()
    const shown = await page.waitForSelector('[data-testid=body-model]', { timeout: 30000 }).then(() => true, () => false)
    const model = shown ? (await page.textContent('[data-testid=body-model]'))?.trim() : null
    // The hosted (segmented) build uses its precomputed states, the full build the catalog ellipse: either is named.
    check('inspector names the model for an inventory moon', Boolean(model), model ?? 'inspector not shown')
    await settledScreenshot(page, { path: resolve(out, 'naiad-inspector.png'), fullPage: false })
    check('inspector: no page errors', errors.length === 0, errors.join(' | '))
    await context.close()
  }
} finally {
  await browser.close()
  server.close()
  writeFileSync(resolve(out, 'results.json'), JSON.stringify({ stamp, body, results }, null, 1))
  console.log(`\n${results.filter(r => r.ok).length}/${results.length} passed · ${out}`)
  if (results.some(r => !r.ok)) process.exitCode = 1
}
