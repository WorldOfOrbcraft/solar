// Real-GL acceptance of measured surfaces on Solar's TrajectoryCanvas3D (isolated fixture, no backend, no product edits).
//
//   rtk proxy node tests/observed-3d-render.mjs [--hardware] [--only=pack,rocky,gas,moons,withdraw,fail,black,switch,ui]
//
// Starts the fixture server (tests/observed-3d/vite.config.ts, port 5296) in-process, drives Chrome
// (SwiftShader WebGL2) with playwright-core, and writes evidence to .local/observed-3d-validation/runs/<stamp>/
// (results.json, summary.txt, PNG screenshots). Positions come from the offline JPL SPK kernels in public/data/ephemerides.
// GL evidence is read from the real scene: three.js announces its Scene and WebGLRenderer to window.__THREE_DEVTOOLS__,
// the driver wraps renderer.render to keep the last camera, re-renders that scene and reads the framebuffer with
// gl.readPixels in the same task, and reads which image is bound to each body's `surfaceImage` uniform.
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createServer } from 'vite'
import { chromium } from 'playwright-core'
import { settledScreenshot } from '@dajiaohuang/orbcraft/site'

const solar = resolve(import.meta.dirname, '..')
process.chdir(solar)
const only = (process.argv.find(a => a.startsWith('--only=')) ?? '').slice(7).split(',').filter(Boolean)
const want = name => !only.length || only.includes(name)
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
const out = resolve(solar, '.local/observed-3d-validation/runs', stamp)
mkdirSync(out, { recursive: true })
const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const ORIGIN = 'http://localhost:5296'
const results = { stamp, chrome: CHROME, checks: [], scenarios: {} }
const lines = []
const say = (...args) => { const line = args.map(a => typeof a === 'string' ? a : JSON.stringify(a)).join(' '); lines.push(line); console.log(line) }
const check = (name, ok, detail) => { results.checks.push({ name, ok: !!ok, detail }); say(ok ? 'PASS' : 'FAIL', name, detail ?? '') }

const server = await createServer({ configFile: resolve(solar, 'tests/observed-3d/vite.config.ts'), mode: 'development' })
await server.listen()
const hardware = process.argv.includes('--hardware')
const args = hardware ? ['--enable-gpu', '--use-angle=d3d11'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']
const browser = await chromium.launch({ executablePath: CHROME, args: [...args, '--ignore-gpu-blocklist'] }).catch(async error => {
  await server.close()
  throw error
})
const fx = async (path, params = {}) => (await fetch(`${ORIGIN}/__fx/${path}?${new URLSearchParams(params)}`)).json()

// ---------------------------------------------------------------- in-page instrumentation (test only)
import { INIT } from './observed-3d/render-hook.mjs'

// Body globe state + framebuffer statistics for one body, measured on the real scene.
const PROBE = ({ id, markerColor, poleLat, fromSouth }) => {
  const three = window.__three
  const last = three.last
  if (!last) return { error: 'no render yet' }
  const { renderer, scene, camera } = last
  let mesh = null
  scene.traverse(o => { if (o.userData?.bodyId === id && o.isMesh) mesh = o })
  if (!mesh) {
    // Bodies without a globe are drawn through the shared instanced marker buffer; procedural gas planets live in the
    // gas renderer's scene. Report what exists instead of failing.
    const gasScenes = last.calls.slice(1).map(([s]) => { const names = []; s.traverse(o => { if (o.isMesh) names.push(o.name || o.material?.type || o.type) }); return names })
    return { error: `no body mesh for ${id} in the main scene`, globe: { inMainScene: false, gasScenes, calls: last.calls.length } }
  }
  const globe = { inMainScene: true, calls: last.calls.length, children: mesh.children.map(c => c.constructor?.name ?? c.type), markerVisible: mesh.material.visible }
  mesh.traverse(o => {
    const u = o.material?.uniforms
    if (!u) return
    if (u.surfaceImage) {
      const image = u.surfaceImage.value?.image
      globe.surfaceImage = { has: u.hasSurfaceImage?.value, width: image?.width ?? image?.naturalWidth ?? null, height: image?.height ?? image?.naturalHeight ?? null }
    }
    if (u.hasCloudImage) globe.cloudImage = { has: u.hasCloudImage.value, width: u.cloudImage.value?.image?.width ?? null }
    if (u.hasTerrain) globe.hasTerrain = u.hasTerrain.value
    const terrainKey = Object.keys(u).find(k => /terrain/i.test(k) && u[k]?.value?.isTexture)
    if (terrainKey) globe.terrainTexture = { key: terrainKey, width: u[terrainKey].value.image?.width ?? null, height: u[terrainKey].value.image?.height ?? null }
    if (!globe.material) globe.material = o.material.type
  })
  // Render once more and read the drawing buffer in the same task.
  const saved = fromSouth ? [camera.position.clone(), camera.quaternion.clone(), camera.up.clone()] : null
  if (fromSouth) {
    // OrbitControls limits inclination in scene coordinates. Pluto's IAU south
    // is oblique to this plane, so a vertical drag does not aim at that pole.
    const frame = mesh.children.find(child => child.surface?.material?.uniforms)
    const direction = new mesh.position.constructor(0,-1,.25).normalize().applyQuaternion(frame.quaternion)
    const distance = camera.position.distanceTo(mesh.position)
    camera.position.copy(mesh.position).addScaledVector(direction,distance)
    camera.up.set(0,0,1).applyQuaternion(frame.quaternion)
    camera.lookAt(mesh.position)
    camera.updateMatrixWorld()
  }
  const gl = renderer.getContext()
  const debug = gl.getExtension('WEBGL_debug_renderer_info')
  const device = debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)
  three.draw()
  const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight
  const pixels = new Uint8Array(w * h * 4)
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
  const cssW = renderer.domElement.clientWidth, ratio = w / cssW
  const V = mesh.position.constructor
  const world = new V(), right = new V()
  mesh.getWorldPosition(world)
  const radius = mesh.scale.x
  camera.updateMatrixWorld()
  right.setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(radius).add(world)
  const toPx = v => { const p = v.clone().project(camera); return { x: (p.x + 1) / 2 * w, y: (p.y + 1) / 2 * h, z: p.z } }
  const c = toPx(world), r = Math.hypot(toPx(right).x - c.x, toPx(right).y - c.y)
  const hex = markerColor.replace('#', '')
  const marker = [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16))
  const at = (x, y) => { const i = (Math.round(y) * w + Math.round(x)) * 4; return [pixels[i], pixels[i + 1], pixels[i + 2]] }
  const corner = at(2, 2)
  let lightSum = 0, total = 0, black = 0, markerLike = 0, background = 0
  const near = (a, b, t) => Math.abs(a[0] - b[0]) <= t && Math.abs(a[1] - b[1]) <= t && Math.abs(a[2] - b[2]) <= t
  const r2 = (0.92 * r) ** 2
  for (let y = Math.max(0, Math.floor(c.y - r)); y < Math.min(h, c.y + r); y++) for (let x = Math.max(0, Math.floor(c.x - r)); x < Math.min(w, c.x + r); x++) {
    if ((x - c.x) ** 2 + (y - c.y) ** 2 > r2) continue
    const p = at(x, y)
    total++
    lightSum += p[0] + p[1] + p[2]
    if (Math.max(...p) < 14) black++
    if (near(p, marker, 10)) markerLike++
    if (near(p, corner, 3)) background++
  }
  // Points at a given latitude on the camera-facing meridian (visible hemisphere): pixel colours there.
  let pole = null
  if (poleLat !== undefined) {
    pole = []
    const frame = mesh.children.find(child => child.surface?.material?.uniforms) ?? mesh
    const inv = frame.matrixWorld.clone().invert()
    const camLocal = camera.position.clone().applyMatrix4(inv).normalize()
    const lon = Math.atan2(camLocal.x, camLocal.z)
    for (const lat of [poleLat, -poleLat]) {
      const phi = lat * Math.PI / 180
      const local = new V(Math.sin(lon) * Math.cos(phi), Math.sin(phi), Math.cos(lon) * Math.cos(phi))
      const normal = local.clone()
      if (frame.surfacePosition) {
        frame.surfacePosition([lon * 180 / Math.PI, lat], {}, local)
        normal.multiply(frame.surface.material.uniforms.inverseAxesSq.value).normalize()
      }
      const facing = normal.dot(camLocal)
      const p = toPx(local.clone().applyMatrix4(frame.matrixWorld))
      pole.push({ lat, facing: +facing.toFixed(3), px: [Math.round(p.x), Math.round(p.y)], rgb: facing > 0.05 && p.x >= 0 && p.x < w && p.y >= 0 && p.y < h ? at(p.x, p.y) : null })
    }
  }
  if (saved) {
    camera.position.copy(saved[0]); camera.quaternion.copy(saved[1]); camera.up.copy(saved[2])
    camera.updateMatrixWorld()
  }
  return {
    device, globe, cameraPosition: camera.position.toArray(), mean: total ? lightSum / (3 * total) : null, drawingBuffer: [w, h], ratio, center: [Math.round(c.x), Math.round(c.y)], radiusPx: +r.toFixed(1), diameterCss: +(2 * r / ratio).toFixed(1),
    disc: { total, black: total ? +(black / total).toFixed(4) : null, marker: total ? +(markerLike / total).toFixed(4) : null, background: total ? +(background / total).toFixed(4) : null },
    cornerRgb: corner, markerRgb: marker, pole,
    maxTextureSize: renderer.capabilities.maxTextureSize,
  }
}

// Decode pack levels in the browser: share of alpha-0 pixels and of opaque pure-black pixels.
const PACK_AUDIT = async ({ files }) => {
  const rows = []
  for (const file of files) {
    const blob = await (await fetch(`/solar/packs/solar/surfaces/${file}`)).blob()
    const bitmap = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    ctx.drawImage(bitmap, 0, 0)
    const data = ctx.getImageData(0, 0, bitmap.width, bitmap.height).data
    let transparent = 0, opaqueBlack = 0, partial = 0
    const rowsTransparent = new Uint32Array(bitmap.height)
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] === 0) { transparent++; rowsTransparent[(i / 4 / bitmap.width) | 0]++ }
      else if (data[i + 3] < 255) partial++
      else if (data[i] <= 2 && data[i + 1] <= 2 && data[i + 2] <= 2) opaqueBlack++
    }
    const n = bitmap.width * bitmap.height
    const firstFull = [...rowsTransparent].findIndex(v => v < bitmap.width)
    rows.push({ file, width: bitmap.width, transparent: +(transparent / n).toFixed(4), partialAlpha: +(partial / n).toFixed(4), opaqueBlack: +(opaqueBlack / n).toFixed(4), topRowsFullyTransparent: firstFull })
  }
  return rows
}

async function openPage(params, viewport = { width: 1000, height: 700 }) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1 })
  page.on('pageerror', e => say('PAGEERROR', e.message))
  page.on('console', m => { if (m.type() === 'error') say('CONSOLE', m.text().slice(0, 300)) })
  const requests = []
  page.on('request', r => { if (/packs\/solar\/surfaces|solar[-_/]catalog|catalog-/.test(r.url())) requests.push({ t: Date.now(), url: r.url().replace(ORIGIN, '') }) })
  page.on('requestfailed', r => { if (/packs\/solar\/surfaces/.test(r.url())) requests.push({ t: Date.now(), failed: r.failure()?.errorText, url: r.url().replace(ORIGIN, '') }) })
  await page.addInitScript(INIT)
  await page.goto(`${ORIGIN}/solar/?${new URLSearchParams(params)}`, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => window.__fx?.ready && window.__three?.last, null, { timeout: 120_000 })
  return { page, requests }
}
const set = (page, patch) => page.evaluate(p => window.__fx.set(p), patch)
const probe = (page, id, markerColor, poleLat) => page.evaluate(PROBE, { id, markerColor, poleLat })
const notice = page => page.evaluate(() => {
  const el = document.querySelector('[data-testid="observed-surface-notice"]')
  if (!el) return null
  return { status: el.dataset.status, text: el.textContent.replace(/\s+/g, ' ').trim(), alert: [...el.querySelectorAll('[role="alert"]')].map(a => a.textContent), snapshot: el.querySelector('[data-observed-snapshot]')?.getAttribute('data-observed-snapshot') ?? null, statedGaps: el.querySelector('[data-observed-stated-gaps]')?.getAttribute('data-observed-stated-gaps') ?? null }
})
// Fonts and images ready, then captures a few frames apart until two in a row are equal (in place of a fixed wait).
const shot = async (page, name) => { const settled = await settledScreenshot(page, {}, { timeoutMs: 4000 }); writeFileSync(resolve(out, `${name}.png`), settled?.bytes ?? await page.screenshot()); return `${name}.png` }
const settle = async (page, predicate, arg, timeout = 30_000) => {
  const started = Date.now()
  for (;;) {
    const value = await predicate(page, arg)
    if (value || Date.now() - started > timeout) return { value, ms: Date.now() - started }
    await page.waitForTimeout(250)
  }
}
const imageWidth = async (page, id, color) => (await probe(page, id, color))?.globe?.surfaceImage?.width ?? 0
const wheelIn = async (page, steps, delta = -400) => {
  const box = await page.locator('[data-testid="trajectory-canvas-3d"]').boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  for (let i = 0; i < steps; i++) { await page.mouse.wheel(0, delta); await page.waitForTimeout(60) }
}
const color = id => ({ mars: '#', jupiter: '#' })[id]
const bodyColor = async (page, id) => page.evaluate(id => { let c = null; window.__three.last.scene.traverse(o => { if (o.userData?.bodyId === id && o.isMesh) c = '#' + o.material.color.getHexString() }); return c }, id)

// ---------------------------------------------------------------- scenarios
try {
  await fx('fault'); await fx('clear')

  if (want('pack')) {
    const { page } = await openPage({ reference: 'mars', surface: 'marker' })
    const files = ['jupiter/512.webp', 'jupiter/2048.webp', 'saturn/512.webp', 'uranus/512.webp', 'neptune/512.webp', 'pluto/512.webp', 'triton/512.webp', 'charon/512.webp', 'mars/512.webp', 'io/512.webp', 'mercury/512.webp', 'venus/512.webp']
    const rows = await page.evaluate(PACK_AUDIT, { files })
    results.scenarios.pack = rows
    for (const row of rows) say('pack', row)
    for (const id of ['mercury', 'venus']) {
      const row = rows.find(r => r.file === id + '/512.webp')
      const expected = id === 'mercury' ? 0.04 : 0.081
      check('pack: ' + id + ' gaps are strictly binary alpha', Math.abs(row.transparent - expected) < .01 && !row.partialAlpha, row)
    }
    const jup = rows.find(r => r.file === 'jupiter/2048.webp')
    check('pack: Jupiter gaps are flagged by alpha 0 (not opaque black)', jup.transparent > 0.05 && jup.opaqueBlack < 0.01, jup)
    await page.close()
  }

  if (want('clouds')) {
    await fx('clear')
    const { page, requests } = await openPage({ reference: 'earth', others: '', observed: 'earth', lang: 'zh', quality: 'auto' })
    const ec = await bodyColor(page, 'earth')
    await wheelIn(page, 10)
    const read = () => probe(page, 'earth', ec)
    const ready = async enabled => {
      const result = await settle(page, async p => {
        const pr = await read()
        return pr.globe.cloudImage?.has === Number(enabled) && (await notice(p))?.status === 'ready' && pr
      })
      if (!result.value) throw Error('Earth clouds did not settle ' + JSON.stringify(await read()))
      return result.value
    }
    await ready(true)
    const panel = page.locator('[data-testid="observed-surface-notice"]')
    await panel.locator('summary').first().click()
    const box = panel.locator('[data-observed-clouds] input')
    await box.waitFor({ state: 'visible' })
    const n = await notice(page)
    const before = await read()
    await shot(page,'earth-clouds-on')
    const marker = requests.length
    await box.uncheck()
    const clear = await ready(false)
    await shot(page,'earth-clouds-off')
    await box.check()
    const restored = await ready(true)
    await shot(page,'earth-clouds-restored')
    const repeats = requests.slice(marker).filter(r => r.url.includes('/surfaces/earth/'))
    results.scenarios.clouds = { before, clear, restored, requests, notice:n }
    check('clouds: Earth binds the independent 2001 MODIS layer over a measured surface', before.globe.cloudImage.width === 2048 && before.globe.surfaceImage.has === 1 && /2001/.test(n.text) && /NASA/.test(n.text), before.globe)
    check('clouds: disabling the overlay shows the same ground and changes the framebuffer', clear.globe.surfaceImage.width === before.globe.surfaceImage.width && clear.globe.surfaceImage.has === 1 && before.mean - clear.mean > 2, [before.mean, clear.mean])
    check('clouds: enabling it again reproduces the view without any additional Earth transfers', restored.globe.cloudImage.width === 2048 && Math.abs(restored.mean-before.mean) < .25 && repeats.length === 0, { repeats, restored: restored.mean })
    await page.close()
  }

  if (want('rocky')) {
    await fx('clear')
    const { page, requests } = await openPage({ reference: 'mars', others: 'earth', observed: 'mars', quality: 'auto' })
    const mc = await bodyColor(page, 'mars')
    const steps = []
    let r = await settle(page, async p => (await imageWidth(p, 'mars', mc)) >= 512)
    steps.push({ step: 'fit', ...(await probe(page, 'mars', mc)), notice: await notice(page), ms: r.ms })
    await shot(page, 'rocky-1-fit')
    await wheelIn(page, 14)
    r = await settle(page, async p => { const pr = await probe(p, 'mars', mc); return pr.globe?.surfaceImage?.width >= 2048 && (await notice(p))?.status === 'ready' })
    steps.push({ step: 'zoomed-auto', ...(await probe(page, 'mars', mc)), notice: await notice(page), ms: r.ms })
    await shot(page, 'rocky-2-zoom-auto')
    // max tier: a new reader, bounded by MAX_TEXTURE_SIZE
    const switchAt = requests.length
    await set(page, { quality: 'max' })
    await page.waitForTimeout(30)
    steps.push({ step: 'just-after-quality-switch', ...(await probe(page, 'mars', mc)), notice: await notice(page), ms: 30 })
    r = await settle(page, async p => (await imageWidth(p, 'mars', mc)) >= 4096 && (await notice(p))?.status === 'ready', undefined, 60_000)
    steps.push({ step: 'zoomed-max', ...(await probe(page, 'mars', mc)), notice: await notice(page), ms: r.ms })
    await shot(page, 'rocky-3-zoom-max')
    results.scenarios.rocky = { steps, requests }
    for (const s of steps) say('rocky', s.step, { tex: s.globe?.surfaceImage, terrain: s.globe?.terrainTexture ?? s.globe?.hasTerrain, diameterCss: s.diameterCss, disc: s.disc, status: s.notice?.status, ms: s.ms })
    const widths = list => list.filter(q => /mars\/\d+\.webp/.test(q.url) && !q.failed).map(q => +/mars\/(\d+)/.exec(q.url)[1])
    const auto = widths(requests.slice(0, switchAt)), max = widths(requests.slice(switchAt))
    const ascending = order => order.every((w, i) => i === 0 || w > order[i - 1])
    check('rocky: colour levels read smallest first, one step at a time (per reader)', ascending(auto) && ascending(max), { auto, max })
    check('rocky: quality change reuses levels already read (no re-download)', !max.some(w => auto.includes(w)), { auto, max, elevation: requests.filter(q => /i16/.test(q.url)).length })
    const flash = steps.find(s => s.step === 'just-after-quality-switch')
    check('rocky: quality change keeps the bound image until the new reader has one', flash.globe?.surfaceImage?.has === 1, flash.globe?.surfaceImage)
    check('rocky: auto tier upgrades past 512 when zoomed', steps[1].globe?.surfaceImage?.width >= 2048, steps[1].globe?.surfaceImage)
    check('rocky: auto tier stays at or below 2048', steps[1].globe?.surfaceImage?.width <= 2048, steps[1].globe?.surfaceImage)
    check('rocky: max tier reaches >= 4096 within MAX_TEXTURE_SIZE', steps[3].globe?.surfaceImage?.width >= 4096 && steps[3].globe.surfaceImage.width <= steps[3].maxTextureSize, { tex: steps[3].globe?.surfaceImage, max: steps[3].maxTextureSize })
    check('rocky: marker hidden under the globe, disc is not marker colour or black', !steps[1].globe.markerVisible && steps[1].disc.marker < 0.05 && steps[1].disc.black < 0.02, steps[1].disc)
    check('rocky: Mars elevation requested', requests.some(q => /mars\/\d+\.i16\.gz/.test(q.url)), requests.filter(q => /i16/.test(q.url)).map(q => q.url))
    await page.close()
  }

  if (want('gas')) {
    await fx('clear')
    const { page, requests } = await openPage({ reference: 'jupiter', others: 'io', observed: '', quality: 'auto' })
    const jc = await bodyColor(page, 'jupiter')
    // D3D11 may compile the gas program asynchronously. The first scene alone
    // is still the marker fallback until the gas pass has actually rendered.
    const waitForGas = () => page.waitForFunction(() => window.__three?.last?.calls.length > 1, null, {timeout: 30_000})
    await waitForGas()
    const before = await probe(page, 'jupiter', jc)
    await shot(page, 'gas-0-unwatched')
    await set(page, { observed: ['jupiter'] })
    await wheelIn(page, 12)
    const r = await settle(page, async p => (await imageWidth(p, 'jupiter', jc)) >= 2048 && (await notice(p))?.status === 'ready', undefined, 45_000)
    const watched = await probe(page, 'jupiter', jc, 87)
    const nWatched = await notice(page)
    await shot(page, 'gas-1-watched')
    // tilt the camera to look at the north cap (drag downward) and probe the cap
    const box = await page.locator('[data-testid="trajectory-canvas-3d"]').boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down(); await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 260, { steps: 12 }); await page.mouse.up()
    await page.waitForTimeout(800)
    const cap = await probe(page, 'jupiter', jc, 88)
    await shot(page, 'gas-2-north-cap')
    await set(page, { observed: [] })
    await waitForGas()
    const after = await probe(page, 'jupiter', jc)
    await shot(page, 'gas-3-unwatched-again')
    if (hardware) check('hardware: the run uses a physical GPU', Boolean(watched.device) && !/SwiftShader|llvmpipe|software|basic render|microsoft warp/i.test(watched.device), watched.device)
    results.scenarios.gas = { before, watched, nWatched, cap, after, requests, ms: r.ms }
    say('gas before', before.globe ?? before, 'watched', watched.globe, watched.disc, 'pole', watched.pole, 'cap', cap.pole, cap.disc, cap.markerRgb, 'after', after.globe ?? after)
    say('gas notice', nWatched)
    check('gas: unwatched Jupiter keeps the procedural illustration (gas pass drawn, no surfaceImage globe)', !before.globe?.surfaceImage && before.globe?.children?.includes('Planet') && before.globe.calls > 1, before.globe ?? before)
    check('gas: watched Jupiter becomes a globe carrying the OPAL map', watched.globe.surfaceImage?.has === 1 && watched.globe.surfaceImage.width >= 2048, watched.globe.surfaceImage)
    check('gas: notice names the snapshot window and says archived, not live', !!nWatched?.snapshot && /not live|archived/i.test(nWatched.text), nWatched?.snapshot)
    check('gas: unwatching returns to the illustration', !after.globe?.surfaceImage && after.globe?.children?.includes('Planet') && after.globe.calls > 1, after.globe ?? after)
    const capPixels = (cap.pole ?? []).filter(p => p.rgb)
    const capBlack = capPixels.filter(p => Math.max(...p.rgb) < 14)
    check('gas: no-data polar cap is not drawn as black (alpha-0 shows marker colour)', capPixels.length > 0 && capBlack.length === 0, { capPixels, marker: cap.markerRgb })
    check('gas: notice no-data wording agrees with the pack (transparent, not "kept black ... not flagged as transparent")',
      !/kept black \(not filled and not flagged as transparent\)/.test(nWatched?.text ?? ''), (nWatched?.text ?? '').match(/Gaps:[^.]*\./)?.[0] ?? (nWatched?.text ?? '').match(/no data[^·]*/)?.[0])
    await page.close()
  }

  if (want('moons')) {
    const cases = [['io', 'jupiter'], ['titan', 'saturn'], ['naif:601', 'saturn']]
    results.scenarios.moons = []
    for (const [id, parent] of cases) {
      await fx('clear')
      const { page, requests } = await openPage({ reference: id, others: parent, observed: id, quality: 'auto' })
      const mc = await bodyColor(page, id)
      const r = await settle(page, async p => (await imageWidth(p, id, mc)) >= 512 && (await notice(p))?.status === 'ready', undefined, 45_000)
      const early = { probe: await probe(page, id, mc), notice: (await notice(page))?.text?.slice(0, 140) }
      await wheelIn(page, 12)
      await settle(page, async p => (await imageWidth(p, id, mc)) >= 2048, undefined, 30_000)
      const pr = await probe(page, id, mc)
      const n = await notice(page)
      const name = `moon-${id.replace(':', '')}`
      await shot(page, name)
      const catalogFetched = requests.some(q => /catalog/i.test(q.url) && !/packs\/solar\/surfaces/.test(q.url))
      results.scenarios.moons.push({ id, parent, early, probe: pr, notice: n, catalogFetched, requests, ms: r.ms })
      say('moon', id, 'early', early.probe.globe?.surfaceImage ?? early.probe.error, early.notice, { tex: pr.globe?.surfaceImage, children: pr.globe?.children, disc: pr.disc, status: n?.status, catalogFetched, ms: r.ms })
      check(`moons: ${id} (no Solar radius) gets a catalog-radius globe with its measured image`, pr.globe?.surfaceImage?.has === 1 && pr.globe.surfaceImage.width >= 512 && pr.disc.background < 0.05 && pr.disc.black < 0.05, { tex: pr.globe?.surfaceImage, children: pr.globe?.children, disc: pr.disc, error: pr.error })
      await page.close()
    }
  }

  if (want('withdraw')) {
    await fx('clear')
    const { page, requests } = await openPage({ reference: 'mars', others: 'earth', observed: 'mars', quality: 'max' })
    const mc = await bodyColor(page, 'mars')
    await settle(page, async p => (await imageWidth(p, 'mars', mc)) >= 512)
    await fx('fault', { delayMs: '6000', delayMatch: 'mars/4096' })
    await wheelIn(page, 14)
    const reading = await settle(page, async () => (await fx('log')).log.some(e => e.file === 'mars/4096.webp'), undefined, 30_000)
    const mid = { probe: await probe(page, 'mars', mc), notice: await notice(page) }
    // zoom far out while 4096 is still in flight
    await wheelIn(page, 30, 600)
    await page.waitForTimeout(7000)
    const log1 = (await fx('log')).log
    const outProbe = await probe(page, 'mars', mc), outNotice = await notice(page)
    await shot(page, 'withdraw-1-zoomed-out')
    await page.close()
    // a fresh page: unwatch Mars while its 2048 read is held by the server, then Mars must drop its image and the read must end
    await fx('clear'); await fx('fault', { delayMs: '6000', delayMatch: 'mars/2048' })
    const second = await openPage({ reference: 'mars', others: 'earth', observed: 'mars', quality: 'auto' })
    await settle(second.page, async p => (await imageWidth(p, 'mars', mc)) >= 512)
    await wheelIn(second.page, 14)
    await settle(second.page, async () => (await fx('log')).log.some(e => e.file === 'mars/2048.webp'), undefined, 30_000)
    await second.page.waitForTimeout(500)
    await set(second.page, { observed: ['earth'] })
    await second.page.waitForTimeout(8000)
    const log2 = (await fx('log')).log
    const switchedProbe = await probe(second.page, 'mars', mc), switchedNotice = await notice(second.page)
    const earthProbe = await probe(second.page, 'earth', await bodyColor(second.page, 'earth'))
    await shot(second.page, 'withdraw-2-unwatched-mid-read')
    await second.page.close()
    await fx('fault')
    results.scenarios.withdraw = { mid, log1, outProbe, outNotice, log2, switchedProbe, switchedNotice, earthProbe, requests, readingSeenMs: reading.ms }
    const inflight4096 = log1.find(e => e.file === 'mars/4096.webp')
    say('withdraw mid', mid.probe.globe?.surfaceImage, mid.notice?.text?.slice(0, 160))
    say('withdraw out', outProbe.globe?.surfaceImage, outProbe.diameterCss, outNotice?.status, 'log', log1.map(e => `${e.file}${e.aborted ? '(aborted)' : ''}`).join(' '))
    say('withdraw switch', switchedProbe.globe, switchedNotice?.text?.slice(0, 120), 'log', log2.map(e => `${e.file}${e.aborted ? '(aborted)' : ''}`).join(' '))
    check('withdraw: zooming out aborts the 4096 read still in flight', inflight4096?.aborted === true, inflight4096)
    check('withdraw: the previous level stays bound after the abort', (outProbe.globe?.surfaceImage?.width ?? 0) >= 2048 && outProbe.globe.surfaceImage.width < 4096, outProbe.globe?.surfaceImage)
    check('withdraw: notice does not stay "loading" after the abort', outNotice?.status !== 'loading', outNotice?.status)
    const held = log2.find(e => e.file === 'mars/2048.webp')
    check('withdraw: unwatching Mars aborts its 2048 read still held by the server', held?.aborted === true, held)
    check('withdraw: unwatched Mars drops its measured image (marker-coloured globe again)', switchedProbe.globe?.surfaceImage?.has !== 1, { mars: switchedProbe.globe?.surfaceImage, disc: switchedProbe.disc })
    say('withdraw info: Earth is watched but off screen (diameter px, image)', earthProbe.diameterCss, earthProbe.globe?.surfaceImage, switchedNotice?.status ?? 'no notice')
  }

  if (want('fail')) {
    await fx('clear'); await fx('fault', { fail: 'mars/2048.webp', corrupt: 'moon/2048.webp' })
    const { page, requests } = await openPage({ reference: 'mars', others: 'earth', observed: 'mars', quality: 'auto' })
    const mc = await bodyColor(page, 'mars')
    await settle(page, async p => (await imageWidth(p, 'mars', mc)) >= 512)
    await wheelIn(page, 14)
    await settle(page, async p => (await notice(p))?.alert?.length > 0, undefined, 20_000)
    await page.waitForTimeout(10_000)
    const failProbe = await probe(page, 'mars', mc), failNotice = await notice(page)
    const attempts = (await fx('log')).log.filter(e => e.file === 'mars/2048.webp').length
    await shot(page, 'fail-1-http500')
    // corrupted bytes (checksum mismatch) on the Moon
    await set(page, { reference: 'moon', others: ['earth'], observed: ['moon'] })
    const moonColor = '#' // resolved after positions arrive
    await page.waitForTimeout(3000)
    const mo = await bodyColor(page, 'moon')
    await wheelIn(page, 14)
    await settle(page, async p => (await notice(p))?.alert?.length > 0, undefined, 20_000)
    await page.waitForTimeout(4000)
    const corruptProbe = await probe(page, 'moon', mo ?? moonColor), corruptNotice = await notice(page)
    const corruptLog = (await fx('log')).log.filter(e => e.file.startsWith('moon/'))
    say('fail corrupt log', corruptLog)
    await shot(page, 'fail-2-corrupt')
    await page.close()
    // manifest failure: marker colour stays, error status, bounded retries
    await fx('clear'); await fx('fault', { fail: 'manifest.json' })
    const m = await openPage({ reference: 'mars', others: 'earth', observed: 'mars' })
    const mc2 = await bodyColor(m.page, 'mars')
    await m.page.waitForTimeout(12_000)
    const manProbe = await probe(m.page, 'mars', mc2), manNotice = await notice(m.page)
    const manifestHits = (await fx('log')).log.filter(e => e.file === 'manifest.json').length
    await shot(m.page, 'fail-3-manifest')
    await m.page.close()
    await fx('fault')
    results.scenarios.fail = { failProbe, failNotice, attempts, corruptProbe, corruptNotice, corruptLog, manProbe, manNotice, manifestHits, requests }
    say('fail 500', failProbe.globe?.surfaceImage, failNotice, 'attempts', attempts)
    say('fail corrupt', corruptProbe.globe?.surfaceImage, corruptNotice)
    say('fail manifest', manProbe.globe, manProbe.disc, manNotice, 'hits', manifestHits)
    check('fail: HTTP 500 on 2048 is reported and 512 stays bound', failNotice?.alert?.length > 0 && failProbe.globe?.surfaceImage?.width === 512, { alert: failNotice?.alert, tex: failProbe.globe?.surfaceImage })
    check('fail: a failed level is not retried in a loop (<=2 requests in ~10 s)', attempts <= 2, attempts)
    check('fail: corrupted bytes are rejected (checksum) and the previous level stays', corruptNotice?.alert?.length > 0 && corruptProbe.globe?.surfaceImage?.width === 512, { alert: corruptNotice?.alert, tex: corruptProbe.globe?.surfaceImage })
    check('fail: manifest failure leaves the marker colour, with an error notice', manNotice?.status === 'error' && !manProbe.globe?.surfaceImage?.has, { status: manNotice?.status, tex: manProbe.globe?.surfaceImage, disc: manProbe.disc })
    check('fail: manifest failure retried at most once per ~30 s', manifestHits <= 2, manifestHits)
  }

  if (want('black')) {
    // The GeoTIFF NoData masks must survive resampling, packing and the final GPU draw.
    results.scenarios.black = []
    for (const id of ['venus', 'mercury']) {
      await fx('clear')
      const { page } = await openPage({ reference: id, others: 'earth', observed: id, quality: 'auto' })
      const c = await bodyColor(page, id)
      await settle(page, async p => (await notice(p))?.status === 'ready', undefined, 30_000)
      await wheelIn(page, 14)
      await settle(page, async p => (await imageWidth(p, id, c)) >= 2048 && (await notice(p))?.status === 'ready', undefined, 30_000)
      const n = await notice(page)
      await page.evaluate(() => document.querySelectorAll('[data-testid="observed-surface-notice"] details').forEach(d => { d.open = false }))
      // orbit to the north (Mercury's unmapped polar cap lies above ~75N)
      const cb = await page.locator('[data-testid="trajectory-canvas-3d"]').boundingBox()
      await page.mouse.move(cb.x + cb.width / 2, cb.y + 100)
      await page.mouse.down(); await page.mouse.move(cb.x + cb.width / 2, cb.y + 100 + 400, { steps: 16 }); await page.mouse.up()
      await page.waitForTimeout(1500)
      const pr = await probe(page, id, c, 85)
      await shot(page, `black-${id}-north`)
      const printed = n?.text?.match(/[\d.]+% no data \(not filled\)/)?.[0] ?? null
      const blackWords = (n?.text ?? '').match(/[^.]*(black|gaps?)[^.]*\./gi)?.slice(0, 3) ?? []
      results.scenarios.black.push({ id, probe: pr, notice: n, printed, blackWords })
      say('black', id, { tex: pr.globe?.surfaceImage, disc: pr.disc, pole: pr.pole, printed })
      const share = Number.parseFloat(printed)
      check('mask: ' + id + ' notice reports actual missing pixels', Math.abs(share - (id === 'mercury' ? 4 : 8.1)) < .8, { printed, discBlack: pr.disc.black, pole: pr.pole })
      check('mask: ' + id + ' polar gaps reveal the base colour', pr.disc.marker > .005 && pr.disc.black < .01, pr.disc)
      await page.close()
    }
  }

  if (want('switch')) {
    await fx('clear')
    const { page, requests } = await openPage({ reference: 'earth', others: 'moon,mars', quality: 'auto' })
    await set(page, { focus: 'moon' })
    const ec = await bodyColor(page, 'earth'), mo = await bodyColor(page, 'moon')
    await page.waitForTimeout(6000)
    const def = { earth: await probe(page, 'earth', ec), moon: await probe(page, 'moon', mo), notice: await notice(page) }
    await shot(page, 'switch-1-default-focus-moon')
    await set(page, { reference: 'mars', others: ['earth', 'moon'] })
    await page.waitForTimeout(6000)
    const mc = await bodyColor(page, 'mars')
    const sw = { mars: await probe(page, 'mars', mc), earth: await probe(page, 'earth', ec), notice: await notice(page) }
    await shot(page, 'switch-2-reference-mars')
    await set(page, { surface: 'marker' })
    await fx('clear')
    await page.waitForTimeout(3000)
    const mk = { mars: await probe(page, 'mars', mc), notice: await notice(page), packRequests: (await fx('log')).log.length }
    await shot(page, 'switch-3-marker')
    results.scenarios.switch = { def, sw, mk, requests }
    say('switch default', def.earth.globe?.surfaceImage, def.moon.globe?.surfaceImage, def.notice?.text?.slice(0, 80))
    say('switch ref mars', sw.mars.globe?.surfaceImage, sw.earth.globe?.surfaceImage, sw.notice?.text?.slice(0, 80))
    say('switch marker', mk.mars.globe, mk.notice, mk.packRequests)
    check('switch: default watches focused Moon and reference Earth', def.earth.globe?.surfaceImage?.has === 1 && def.moon.globe?.surfaceImage?.has === 1, { earth: def.earth.globe?.surfaceImage, moon: def.moon.globe?.surfaceImage })
    check('switch: notice describes the focused body first', /Moon|月/.test(def.notice?.text ?? ''), def.notice?.text?.slice(0, 60))
    check('switch: new reference Mars is watched; Earth (no longer reference or focus) is released', sw.mars.globe?.surfaceImage?.has === 1 && !sw.earth.globe?.surfaceImage?.has, { mars: sw.mars.globe?.surfaceImage, earth: sw.earth.globe?.surfaceImage })
    check('switch: marker mode removes globes and notice, no pack requests', !mk.mars.globe?.surfaceImage && mk.mars.globe?.markerVisible && !mk.notice && mk.packRequests === 0, { globe: mk.mars.globe, notice: mk.notice, requests: mk.packRequests })
    await page.close()
  }

  if (want('ui')) {
    await fx('clear')
    const { page } = await openPage({ reference: 'pluto', others: '', observed: 'pluto', lang: 'zh' }, { width: 390, height: 780 })
    const pc = await bodyColor(page, 'pluto')
    await settle(page, async p => (await notice(p))?.status === 'ready', undefined, 30_000)
    // Zoom while the compact credit is present. Keep the globe small enough to probe -75° on the phone.
    const beforeZoom = await probe(page, 'pluto', pc)
    await wheelIn(page, 6)
    await page.waitForTimeout(1500)
    const afterZoom = await probe(page, 'pluto', pc)
    check('ui: the collapsed credit leaves the centre free for wheel zoom', afterZoom.diameterCss > beforeZoom.diameterCss * 1.5 && afterZoom.diameterCss < 390, { before: beforeZoom.diameterCss, after: afterZoom.diameterCss })
    const panel = page.locator('[data-testid="observed-surface-notice"]')
    const toggle = panel.locator('summary').first()
    const compact = await toggle.boundingBox()
    check('ui: the credit opens via a 44 px touch target', compact && compact.height >= 44 && await panel.getAttribute('data-open') === 'false', compact)
    await toggle.click()
    await page.locator('[data-testid="observed-surface-notice"][data-open="true"]').waitFor()
    const n0 = await notice(page)
    const box0 = await page.locator('[data-testid="observed-surface-notice"]').boundingBox()
    await shot(page, 'ui-phone-zh-pluto')
    // orbit the camera to look up at the far south (unobserved in polar night) and probe it
    check('ui: the expanded credit leaves the centre of the viewport free', box0 && box0.y > 390, box0)
    await toggle.click()
    await page.locator('[data-testid="observed-surface-notice"][data-open="false"]').waitFor()
    const collapsed = await page.locator('[data-testid="observed-surface-notice"]').boundingBox()
    say('ui collapsed notice box', collapsed)
    const cbox = await page.locator('[data-testid="trajectory-canvas-3d"]').boundingBox()
    await page.mouse.move(cbox.x + cbox.width / 2, cbox.y + 600)
    await page.mouse.down(); await page.mouse.move(cbox.x + cbox.width / 2, cbox.y + 600 - 420, { steps: 16 }); await page.mouse.up()
    await page.waitForTimeout(1500)
    const dragged = await probe(page, 'pluto', pc, -75)
    check('ui: dragging turns the camera', Math.hypot(...afterZoom.cameraPosition.map((v,i) => v-dragged.cameraPosition[i])) > .01 * Math.hypot(...afterZoom.cameraPosition), [afterZoom.cameraPosition,dragged.cameraPosition])
    const pr = await page.evaluate(PROBE, { id:'pluto', markerColor:pc, poleLat:-75, fromSouth:true }), n = n0
    const box = box0
    await shot(page, 'ui-phone-zh-pluto-south')
    results.scenarios.ui = { probe: pr, notice: n, box }
    say('ui pluto', pr.globe?.surfaceImage, pr.disc, pr.pole, n?.text?.slice(0, 200), box)
    check('ui: zh notice on phone fits the viewport', box && box.x >= 0 && box.x + box.width <= 390 && box.y + box.height <= 780, box)
    check('ui: Pluto no-data share printed (not filled)', /无数据 [\d.]+%/.test(n?.text ?? ''), n?.text?.match(/无数据[^）]*）/)?.[0])
    const south = (pr.pole ?? []).filter(p => p.rgb && p.lat < 0)
    check('ui: Pluto unobserved far south shows the marker colour, not black', south.length > 0 && south.every(p => p.rgb.every((c, i) => Math.abs(c - pr.markerRgb[i]) < 12)), { south, marker: pr.markerRgb, disc: pr.disc })
    await page.close()
  }
} catch (error) {
  say('ERROR', error?.stack ?? String(error))
  results.error = String(error?.stack ?? error)
} finally {
  await fx('fault').catch(() => undefined)
  try { await browser.close() } finally { await server.close() }
  const passed = results.checks.filter(c => c.ok).length
  say(`\n${passed}/${results.checks.length} checks passed; evidence in ${out}`)
  if (results.error || !results.checks.length || passed !== results.checks.length) process.exitCode = 1
  writeFileSync(resolve(out, 'results.json'), JSON.stringify(results, null, 1))
  writeFileSync(resolve(out, 'summary.txt'), lines.join('\n') + '\n')
}
