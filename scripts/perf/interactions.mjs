// Focused interaction checks for the timeline, comparison, data downloads, search, the surface map and
// reference panels. Runs against the local dist (default) or a deployed origin.
// Usage: node scripts/perf/interactions.mjs [https://deployed.example] [--port 4173] [--dist dist]   (bun run check:interactions)
// Requires a local Chrome; set CHROME_PATH to override the default Windows location.
import { chromium } from 'playwright-core'
import { settledScreenshot } from '@dajiaohuang/orbcraft/site'
import { startServer } from './serve.mjs'
const args = process.argv.slice(2)
const base = args.find(arg => /^https?:\/\//.test(arg)) ?? null
const port = args.includes('--port') ? args[args.indexOf('--port') + 1] : '4173'
const server = base ? null : await startServer()
const origin = base ?? `http://127.0.0.1:${port}`
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const results = []
const check = (name, ok, detail = '') => { results.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`) }
async function open(path, mobile = false) {
  const context = await browser.newContext(mobile ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: 1280, height: 860 } })
  await context.addInitScript(() => localStorage.setItem('solar-atlas-first-run-v1', 'complete'))
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(String(error)))
  await page.goto(`${origin}${path}`, { waitUntil: 'load' })
  return { page, context, errors }
}

// Timeline: deep link selects the event, filters narrow the list, the deck link carries jd and focus.
{
  const { page, context, errors } = await open('/?page=timeline&lang=en&event=cassini-saturn')
  await page.waitForSelector('#timeline-detail-heading', { timeout: 20000 })
  check('timeline deep link selects event', /Cassini/i.test(await page.textContent('#timeline-detail-heading')), await page.textContent('#timeline-detail-heading'))
  const total = await page.locator('.timeline-event').count()
  await page.selectOption('.timeline-filters select >> nth=0', 'landing')
  const landings = await page.locator('.timeline-event').count()
  check('kind filter narrows list', landings > 0 && landings < total, `${landings}/${total}`)
  await page.selectOption('.timeline-filters select >> nth=0', '')
  await page.fill('.timeline-filters input[type=search]', 'Hayabusa2')
  const found = await page.locator('.timeline-event').count()
  check('text search finds Hayabusa2', found >= 1 && found <= 6, `${found}`)
  await page.locator('.timeline-event').first().click()
  await page.waitForTimeout(600)
  check('selection updates URL event', /[?&]event=/.test(page.url()) && !/event=cassini-saturn/.test(page.url()), page.url())
  await page.fill('.timeline-filters input[type=search]', '')
  await page.fill('.timeline-filters input[type=search]', 'Curiosity')
  await page.locator('.timeline-event').first().click()
  const deck = await page.getAttribute('a:has-text("Open this day in the Observation Deck")', 'href')
  check('deck link has jd and focused', /jd=\d+\.\d+/.test(deck ?? '') && /focused=mars/.test(deck ?? ''), deck)
  const evidence = await page.locator('.timeline-detail .oc-evidence a').count()
  check('evidence links present', evidence >= 1, `${evidence} links`)
  const firstEvidence = await page.locator('.timeline-detail .oc-evidence a').first().getAttribute('href')
  check('evidence link is official https source', /^https:\/\/(\w+\.)*(nasa\.gov|jpl\.nasa\.gov|esa\.int|jaxa\.jp|cnsa\.gov\.cn|isro\.gov\.in|usgs\.gov|doi\.org)/.test(firstEvidence ?? ''), firstEvidence)
  check('timeline has no page errors', errors.length === 0, errors.join(' | '))
  await context.close()
}
// Timeline evidence: the outline carries no claims, so while the chunk with the full items is
// on its way the panel says it is loading (never an empty source list), then lists them all.
{
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } })
  let release
  const held = new Promise(resolve => { release = resolve })
  await context.route('**/packs/solar/timeline-*.json', async route => { await held; await route.continue() })
  const page = await context.newPage()
  await page.goto(`${origin}/?page=timeline&lang=en&event=apollo-landing`, { waitUntil: 'load' })
  await page.waitForSelector('.timeline-event', { timeout: 20000 })
  const waiting = await page.locator('.timeline-detail [role=status]').textContent().catch(() => '')
  const early = await page.locator('.timeline-detail .oc-evidence').count()
  release()
  await page.waitForSelector('.timeline-detail .oc-evidence a', { timeout: 20000 })
  const expected = await page.evaluate(async () => {
    const pack = await (await fetch('/packs/solar.json')).json()
    const event = pack.events.find(item => item.id === 'apollo-landing')
    const mission = pack.entities.find(item => item.ref === event.participants.find(participant => participant.ref.includes(':mission:')).ref)
    const legs = pack.dispersals.filter(dispersal => event.participants.some(participant => participant.ref === dispersal.subject)).flatMap(dispersal => dispersal.legs)
    return new Set([...event.claims, ...mission.claims, ...legs.flatMap(leg => leg.claims)]).size
  })
  const shown = await page.locator('.timeline-detail .oc-evidence > li, .timeline-detail .oc-evidence > div').count()
  check('evidence waits for full items', /Loading evidence/.test(waiting ?? '') && early === 0, `${waiting} · ${early} lists before`)
  check('evidence lists every claim after loading', shown === expected, `${shown}/${expected}`)
  await context.close()
}
// Compare: URL state drives columns; adding a body updates the URL.
{
  const { page, context, errors } = await open('/?page=compare&lang=en&cmp=earth,mars')
  await page.waitForSelector('.compare-workspace table', { timeout: 20000 })
  const cols = await page.locator('.compare-workspace thead th').count()
  check('compare shows two bodies', cols === 3, `${cols - 1} bodies`)
  await page.selectOption('.compare-picker select', 'titan')
  await page.waitForTimeout(500)
  check('adding body updates URL', /cmp=earth(%2C|,)mars(%2C|,)titan/.test(page.url()), page.url())
  const rows = await page.locator('.compare-workspace tbody tr').count()
  check('compare has parameter rows', rows >= 8, `${rows} rows`)
  check('compare has no page errors', errors.length === 0, errors.join(' | '))
  await context.close()
}
// Data: every file has a checksum and the CSV checksum matches the served bytes.
{
  const { page, context, errors } = await open('/?page=data&lang=en')
  await page.waitForSelector('.data-workspace article code', { timeout: 20000 })
  const codes = await page.locator('.data-workspace dd code').allTextContents()
  check('data page lists checksums', codes.filter(code => /^[0-9a-f]{64}$/.test(code)).length >= 5, `${codes.length}`)
  const verified = await page.evaluate(async () => {
    const manifest = await (await fetch('/packs/solar.manifest.json')).json()
    const out = []
    for (const file of manifest.files) {
      const bytes = await (await fetch(`/${file.path}`)).arrayBuffer()
      const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(b => b.toString(16).padStart(2, '0')).join('')
      out.push(digest === file.sha256 && bytes.byteLength === file.bytes)
    }
    return out
  })
  check('served files match published SHA-256', verified.length >= 4 && verified.every(Boolean), JSON.stringify(verified))
  check('data has no page errors', errors.length === 0, errors.join(' | '))
  await context.close()
}
// Inspector: Mars physical tab shows cited parameters and IAU features.
{
  const { page, context, errors } = await open('/?page=explorer&lang=en&focused=mars&bodies=earth,mars')
  await page.waitForSelector('.inspector-toggle', { timeout: 30000 })
  await page.click('.inspector-toggle')
  await page.waitForTimeout(1000)
  const tab = page.locator('[role=tab]:has-text("Physical")').first()
  if (await tab.count()) {
    await tab.click()
    await page.waitForSelector('.reference-facts', { timeout: 20000 }).catch(() => undefined)
    const rows = await page.locator('.reference-table tbody tr').count()
    const features = await page.locator('.reference-features li').count()
    check('inspector shows cited Mars parameters', rows >= 6, `${rows} rows`)
    check('inspector lists Mars IAU features', features >= 5, `${features} features`)
  } else check('inspector physical tab found', false)
  check('deck has no page errors', errors.length === 0, errors.join(' | '))
  await context.close()
}
// Surface map: the inspector's map of IAU features opens from a button, keeps its projection in
// the URL, measures great-circle distances on the cited mean radius, loads extended projections on
// demand, shows the day side, works from the keyboard and fits a phone.
{
  const { page, context, errors } = await open('/?page=explorer&lang=en&focused=mars&bodies=earth,mars')
  await page.waitForSelector('.inspector-toggle', { timeout: 30000 })
  await page.click('.inspector-toggle')
  await page.locator('[role=tab]:has-text("Physical")').first().click()
  await page.waitForSelector('.surface-map-toggle', { timeout: 20000 })
  check('surface map is closed by default', await page.locator('.surface-map').count() === 0 && await page.getAttribute('.surface-map-toggle', 'aria-expanded') === 'false')
  await page.focus('.surface-map-toggle'); await page.keyboard.press('Enter')
  await page.waitForSelector('.surface-map-svg[data-ready=true]', { timeout: 20000 })
  await page.waitForTimeout(700)
  const dots = await page.locator('.surface-map-point').count()
  check('surface map opens from the keyboard with every Mars feature', dots === 13 && /[?&]smap=equirectangular/.test(page.url()), `${dots} points, ${page.url().match(/smap=[^&]*/)?.[0]}`)
  const scale = await page.locator('[data-testid=surface-map-scale] text').textContent()
  check('surface map scale bar from the cited radius', /\d km/.test(scale ?? ''), scale)
  await page.selectOption('.surface-map-distance select >> nth=0', 'gale-crater')
  await page.selectOption('.surface-map-distance select >> nth=1', 'jezero-crater')
  const km = Number(await page.getAttribute('[data-testid=surface-map-distance]', 'data-km'))
  // Gale (137.81°E, 5.37°S) to Jezero (77.69°E, 18.41°N) on a 3389.5 km sphere, by haversine.
  const rad = Math.PI / 180, h = Math.sin((18.41 + 5.37) * rad / 2) ** 2 + Math.cos(-5.37 * rad) * Math.cos(18.41 * rad) * Math.sin((77.69 - 137.81) * rad / 2) ** 2
  const expected = 2 * 3389.5 * Math.asin(Math.sqrt(h))
  check('surface map distance Gale to Jezero', Math.abs(km - expected) < 0.01, `${km.toFixed(3)} km, haversine ${expected.toFixed(3)}`)
  check('surface map draws the route', await page.locator('.surface-map-route').count() === 1)
  // Pan and zoom (orbcraft 0.25 projectionCameras): the wheel zooms about the pointer, a tap on a point still selects it
  // (the gestures capture only after 5 px of travel) and the reset button returns to the fitted view.
  const sphereWidth = async () => (await page.locator('.surface-map-sphere').boundingBox())?.width ?? 0
  const fittedWidth = await sphereWidth()
  await page.locator('.surface-map-view').scrollIntoViewIfNeeded()
  const box = await page.locator('.surface-map-view').boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.wheel(0, -600)
  await page.waitForSelector('.surface-map-svg[data-zoomed=true]', { timeout: 10000 }).catch(() => undefined)
  const zoomedWidth = await sphereWidth()
  check('surface map zooms with the wheel', zoomedWidth > fittedWidth * 1.3, `${fittedWidth.toFixed(0)} → ${zoomedWidth.toFixed(0)} px`)
  // The camera at rest is in the URL (`scam=longitude,latitude,zoom`); a link with it opens the map zoomed, and the reset button
  // takes it out again.
  await page.waitForFunction(() => /[?&]scam=/.test(location.search), null, { timeout: 5000 }).catch(() => undefined)
  const scam = page.url().match(/[?&]scam=([^&]*)/)?.[1]
  check('a zoomed surface map puts its camera in the URL', /^-?\d+(\.\d+)?%2C-?\d+(\.\d+)?%2C\d+(\.\d+)?$/.test(scam ?? '') && Number(decodeURIComponent(scam).split(',')[2]) > 0.3, scam)
  if (scam) {
    const linked = await open(`/?page=explorer&lang=en&focused=mars&bodies=earth,mars&smap=equirectangular&scam=${scam}`)
    await linked.page.waitForSelector('.surface-map-svg[data-ready=true]', { timeout: 30000 })
    check('a link with a camera opens the surface map zoomed', await linked.page.locator('.surface-map-svg[data-zoomed=true]').count() === 1 && await linked.page.locator('.surface-map-zoom button:has-text("Reset view")').isEnabled())
    const wide = async p => (await p.locator('.surface-map-sphere').boundingBox())?.width ?? 0
    check('the linked view is as wide as the one that made the link', Math.abs(await wide(linked.page) - zoomedWidth) < 2, `${(await wide(linked.page)).toFixed(0)} px against ${zoomedWidth.toFixed(0)} px`)
    check('linked surface map has no page errors', linked.errors.length === 0, linked.errors.join(' | '))
    await linked.context.close()
  }
  const badCamera = await open('/?page=explorer&lang=en&focused=mars&bodies=earth,mars&smap=equirectangular&scam=500,0,9')
  await badCamera.page.waitForSelector('.surface-map-svg[data-ready=true]', { timeout: 30000 })
  check('a camera outside the sphere and the zoom range opens the fitted map', await badCamera.page.locator('.surface-map-svg[data-zoomed=true]').count() === 0)
  await badCamera.context.close()
  const startBefore = await page.inputValue('.surface-map-distance select >> nth=0')
  const visiblePoint = await page.locator('.surface-map-point:not(.selected)').evaluateAll(nodes => {
    const svg = nodes[0]?.ownerSVGElement?.getBoundingClientRect()
    return nodes.map(node => node.getBoundingClientRect()).map(r => [r.x + r.width / 2, r.y + r.height / 2])
      .find(([x, y]) => svg && x > svg.left + 4 && x < svg.right - 4 && y > svg.top + 4 && y < svg.bottom - 4) ?? null
  })
  if (visiblePoint) await page.mouse.click(visiblePoint[0], visiblePoint[1])
  await page.waitForTimeout(300)
  const startAfter = await page.inputValue('.surface-map-distance select >> nth=0')
  check('a tap on a point of the zoomed map selects it as the start', !!visiblePoint && startAfter !== startBefore, `${startBefore} → ${startAfter}`)
  await page.click('.surface-map-zoom button:has-text("Reset view")')
  await page.waitForTimeout(800)
  check('reset returns to the fitted map', Math.abs(await sphereWidth() - fittedWidth) < 1 && await page.locator('.surface-map-svg[data-zoomed=true]').count() === 0)
  await page.waitForFunction(() => !/[?&]scam=/.test(location.search), null, { timeout: 5000 }).catch(() => undefined)
  check('the fitted view leaves no camera in the URL', !/[?&]scam=/.test(page.url()), page.url().match(/scam=[^&]*/)?.[0])
  await page.selectOption('.surface-map-controls select', 'mollweide')
  await page.waitForSelector('.surface-map-svg[data-view=mollweide][data-ready=true]', { timeout: 20000 })
  await page.waitForTimeout(700)
  check('extended projection loads on demand and enters the URL', /[?&]smap=mollweide/.test(page.url()) && await page.locator('.surface-map-point').count() === 13, page.url().match(/smap=[^&]*/)?.[0])
  // The day-and-night checkbox by its own test id: the measured-image checkbox before it shares the label's class, and
  // checking the first match only re-checked that one, so the subsolar line never appeared (read back as NaN).
  const nightToggle = page.locator('[data-testid=surface-map-night-toggle]')
  await nightToggle.check()
  check('the day-and-night checkbox is one control and turns on', await nightToggle.count() === 1 && await nightToggle.isChecked() && await page.locator('[data-testid=surface-map-observed-toggle]').isChecked())
  await page.waitForSelector('[data-testid=surface-map-subsolar]', { timeout: 30000 }).catch(() => undefined)
  const lat = Number(await page.getAttribute('[data-testid=surface-map-subsolar]', 'data-lat').catch(() => NaN))
  check('surface map day side at the simulation time', Number.isFinite(lat) && Math.abs(lat) <= 25.2 && await page.locator('[data-testid=surface-map-night]').count() === 1, `subsolar latitude ${lat}`)
  // Pan and zoom move the camera only: the subsolar point and the night side stay where the clock puts them.
  const nightBox = await page.locator('.surface-map-view').boundingBox()
  await page.mouse.move(nightBox.x + nightBox.width / 2, nightBox.y + nightBox.height / 2)
  await page.mouse.wheel(0, -480)
  await page.mouse.down(); await page.mouse.move(nightBox.x + nightBox.width / 2 + 60, nightBox.y + nightBox.height / 2 + 20, { steps: 6 }); await page.mouse.up()
  await page.waitForTimeout(800)
  const latAfter = Number(await page.getAttribute('[data-testid=surface-map-subsolar]', 'data-lat', { timeout: 5000 }).catch(() => NaN))
  check('the subsolar point holds through pan and zoom', Number.isFinite(latAfter) && Math.abs(latAfter - lat) < 0.01 && await page.locator('[data-testid=surface-map-night]').count() === 1, `${lat} → ${latAfter}`)
  await page.locator('[role=tab]:has-text("Orbit")').first().click()
  await page.waitForTimeout(700)
  check('leaving the physical tab closes the map and its URL state', !/[?&]smap=/.test(page.url()))
  check('surface map has no page errors', errors.length === 0, errors.join(' | '))
  await context.close()
}
{
  const { page, context, errors } = await open('/?page=explorer&lang=zh&focused=moon&bodies=earth,moon&smap=south-polar', true)
  await page.waitForSelector('.surface-map-svg[data-view=south-polar][data-ready=true]', { timeout: 30000 })
  await page.waitForTimeout(1500)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  const points = await page.locator('.surface-map-point').count()
  check('surface map link opens the inspector on a phone', points >= 3 && overflow <= 1, `${points} points on the southern hemisphere, ${overflow}px overflow`)
  check('surface map on a phone has no page errors', errors.length === 0, errors.join(' | '))
  await context.close()
}
// Search: Ctrl+K finds a timeline event and a surface feature.
{
  const { page, context, errors } = await open('/?page=about&lang=en')
  await page.waitForSelector('.workspace-page', { timeout: 20000 })
  await page.keyboard.press('Control+k')
  await page.waitForSelector('.command-palette input', { timeout: 5000 })
  await page.waitForTimeout(1500)
  await page.fill('.command-palette input', 'Olympus')
  const feature = await page.locator('.command-results [role=option]:has-text("Olympus Mons")').count()
  check('search finds IAU feature', feature >= 1)
  await page.fill('.command-palette input', 'Philae')
  const event = await page.locator('.command-results [role=option]').filter({ hasText: /Philae/ }).count()
  check('search finds timeline event', event >= 1)
  await page.keyboard.press('Enter')
  await page.waitForTimeout(1200)
  check('enter opens timeline event', /page=timeline/.test(page.url()) && /event=/.test(page.url()), page.url())
  check('search has no page errors', errors.length === 0, errors.join(' | '))
  await context.close()
}
// Search mode: word mode by default (words in any order, best match first, so "cassini saturn"
// lists the Cassini arrival first, which a phrase does not find); a stored 'phrase' keeps the phrase.
for (const stored of [null, 'phrase']) {
  const { page, context, errors } = await open('/?page=about&lang=en')
  if (stored) await page.evaluate(value => localStorage.setItem('solar-atlas-search', value), stored)
  if (stored) await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('.workspace-page', { timeout: 20000 })
  await page.keyboard.press('Control+k')
  await page.waitForSelector('.command-palette input', { timeout: 5000 })
  await page.fill('.command-palette input', 'cassini saturn')
  await page.waitForTimeout(300)
  const options = await page.locator('.command-results [role=option]').allTextContents()
  if (stored) check('stored phrase mode keeps the phrase search', !options.some(text => /Cassini enters Saturn orbit/.test(text)), `${options.length} results`)
  else check('search defaults to word mode', /Cassini enters Saturn orbit/.test(options[0] ?? ''), options.slice(0, 2).join(' / '))
  check(`search mode ${stored ?? 'default'} has no page errors`, errors.length === 0, errors.join(' | '))
  await context.close()
}
// Shell without the body registry: mission endpoints from the URL, body titles, the guided
// story overlay and the first search all load it on demand.
{
  const { page, context, errors } = await open('/?page=mission&lang=en&from=venus&to=jupiter')
  await page.waitForSelector('.workspace-page select', { timeout: 30000 })
  const values = await page.locator('.workspace-page label.field select').evaluateAll(nodes => nodes.slice(0, 2).map(node => node.value))
  check('mission deep link keeps endpoints', values[0] === 'venus' && values[1] === 'jupiter', values.join(' → '))
  check('mission title names the bodies', /Venus → Jupiter/.test(await page.title()), await page.title())
  check('mission has no page errors', errors.length === 0, errors.join(' | '))
  await context.close()
}
{
  const { page, context, errors } = await open('/?page=mission&lang=en&from=nope&to=jupiter')
  await page.waitForSelector('.workspace-page select', { timeout: 30000 })
  const values = await page.locator('.workspace-page label.field select').evaluateAll(nodes => nodes.slice(0, 2).map(node => node.value))
  check('unknown mission endpoint falls back', values[0] === 'earth' && values[1] === 'jupiter', values.join(' → '))
  check('mission fallback has no page errors', errors.length === 0, errors.join(' | '))
  await context.close()
}
{
  const { page, context, errors } = await open('/?lang=en&focused=mars&bodies=earth,mars')
  await page.waitForSelector('canvas', { timeout: 30000 })
  await page.waitForFunction(() => /^Mars — /.test(document.title), null, { timeout: 20000 }).catch(() => undefined)
  check('explorer title names the focused body', /^Mars — Solar Atlas/.test(await page.title()), await page.title())
  check('explorer has no page errors', errors.length === 0, errors.join(' | '))
  await context.close()
}
{
  const { page, context, errors } = await open('/?lang=en&story=geocentric-model&guide=1')
  const overlay = await page.waitForSelector('.guided-story-overlay', { timeout: 30000 }).then(() => true, () => false)
  check('guided story overlay opens from the URL', overlay)
  check('guided story has no page errors', errors.length === 0, errors.join(' | '))
  await context.close()
}
{
  const { page, context, errors } = await open('/?page=timeline&lang=en')
  await page.waitForSelector('.timeline-event', { timeout: 20000 })
  const registryBefore = await page.evaluate(() => performance.getEntriesByType('resource').some(entry => /ephemeris-registry|majorBodies/.test(entry.name)))
  await page.keyboard.press('Control+k')
  await page.waitForSelector('.command-palette input', { timeout: 10000 })
  await page.fill('.command-palette input', 'Ganymede')
  const found = await page.locator('.command-results [role=option]:has-text("Ganymede")').count()
  check('timeline first screen has no body registry', !registryBefore)
  check('first search loads and finds a body', found >= 1, `${found}`)
  check('first search has no page errors', errors.length === 0, errors.join(' | '))
  await context.close()
}
// Element space: the mini 3D view frames the selected bodies whatever the order in which their
// ephemeris chunks arrive (held until after mount here, picture equal to an unheld load), and a
// camera turned by hand before they arrive is left where the reader put it.
{
  const path = '/?page=elements&lang=en&jd=2461000.5'
  const mini = '.linked-space-panel canvas'
  async function miniPicture({ hold = false, drag = false } = {}) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 860 } })
    await context.addInitScript(() => localStorage.setItem('solar-atlas-first-run-v1', 'complete'))
    let release = () => {}
    const held = new Promise(resolve => { release = resolve })
    let heldCount = 0
    if (hold) await context.route('**/data/approximation/chunks/**', async route => { heldCount++; await held; await route.continue() })
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', error => errors.push(String(error)))
    await page.goto(`${origin}${path}`, { waitUntil: 'load' })
    await page.waitForSelector(mini, { timeout: 60000 })
    if (hold) for (let step = 0; step < 120 && !heldCount; step++) await page.waitForTimeout(250)
    // Pictures wait for fonts, images and two equal captures in a row, in place of fixed waits.
    const picture = async () => {
      const element = page.locator(mini)
      const result = await settledScreenshot({ evaluate: (fn, arg) => page.evaluate(fn, arg), screenshot: shot => element.screenshot(shot) }, {}, { timeoutMs: 4000 })
      return Buffer.from(result?.bytes ?? await element.screenshot()).toString('base64')
    }
    const early = hold ? await picture() : null
    if (drag) {
      const box = await page.locator(mini).boundingBox()
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
      await page.mouse.down()
      await page.mouse.move(box.x + box.width / 2 + 90, box.y + box.height / 2 + 40, { steps: 8 })
      await page.mouse.up()
    }
    release()
    await page.waitForLoadState('networkidle', { timeout: 120000 })
    const settledPicture = await picture()
    await context.close()
    return { picture: settledPicture, early, errors, heldCount }
  }
  const plain = await miniPicture()
  const late = await miniPicture({ hold: true })
  const turned = await miniPicture({ hold: true, drag: true })
  check('element-space mini view frames bodies whose positions arrive late', late.heldCount > 0 && late.picture !== late.early && late.picture === plain.picture, `${late.heldCount} chunks held`)
  check('element-space mini view keeps a camera turned before positions arrive', turned.heldCount > 0 && turned.picture !== late.picture)
  check('element-space has no page errors', [plain, late, turned].every(run => run.errors.length === 0), [plain, late, turned].flatMap(run => run.errors).join(' | '))
}
// Mobile: timeline and compare fit 390 px without horizontal page scroll.
for (const path of ['/?page=timeline&lang=zh', '/?page=compare&lang=zh&cmp=earth,mars,titan,ceres', '/?page=data&lang=zh']) {
  const { page, context } = await open(path, true)
  await page.waitForSelector('.workspace-page', { timeout: 20000 })
  await page.waitForTimeout(2500)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  check(`mobile no horizontal scroll ${path}`, overflow <= 1, `${overflow}px`)
  await context.close()
}
await browser.close(); server?.close()
const failed = results.filter(row => !row.ok).length
console.log(`${results.length - failed}/${results.length} passed`)
process.exitCode = failed ? 1 : 0
