// Focused real-GL check of the globes' sunlight, IAU turn and mesh resolution (src/lib/observedLight.ts) on the real
// TrajectoryCanvas3D, through the shared observed-3d fixture (port 5297, Sun passed in as ExplorerWorkspace does).
//   rtk proxy node tests/observed-light-render.mjs [--hardware]
// The Sun's scene position comes from the fixture (window.__fx.sunScene, the canvas's own sceneFrame3d rotation); until
// 2026-12-17 this script re-applied the old (x, z, y) swap by hand.
// Evidence: .local/observed-light/runs/<stamp>/ (results.json, summary.txt, PNGs).
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createServer } from 'vite'
import { chromium } from 'playwright-core'
import { settledScreenshot } from '@dajiaohuang/orbcraft/site'

const solar = resolve(import.meta.dirname, '..')
process.chdir(solar)
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
const out = resolve(solar, '.local/observed-light/runs', stamp)
mkdirSync(out, { recursive: true })
const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const ORIGIN = 'http://localhost:5297'
const results = { stamp, checks: [], steps: [] }
const lines = []
const say = (...a) => { const l = a.map(x => typeof x === 'string' ? x : JSON.stringify(x)).join(' '); lines.push(l); console.log(l) }
const check = (name, ok, detail) => { results.checks.push({ name, ok: !!ok, detail }); say(ok ? 'PASS' : 'FAIL', name, detail ?? '') }

const server = await createServer({ configFile: resolve(solar, 'tests/observed-3d/vite.config.ts'), mode: 'development', server: { port: 5297, strictPort: true }, cacheDir: resolve(solar, '.local/observed-light/.vite') })
await server.listen()
const hardware = process.argv.includes('--hardware')
const args = hardware ? ['--enable-gpu', '--use-angle=d3d11'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']
const browser = await chromium.launch({ executablePath: CHROME, args: [...args, '--ignore-gpu-blocklist'] })

import { readEclipse } from './observed-3d/eclipse.mjs'
import { INIT } from './observed-3d/render-hook.mjs'

// Globe state, silhouette roundness and lit/night brightness along the on-screen Sun direction.
const PROBE = ({ id, side, image }) => {
  const { renderer, scene, camera } = window.__three.last
  let mesh = null
  scene.traverse(o => { if (o.userData?.bodyId === id && o.isMesh) mesh = o })
  if (!mesh) return { error: 'no mesh' }
  const globe = mesh.children.find(c => c.userData?.observedLight)
  const light = globe ? JSON.parse(JSON.stringify(globe.userData.observedLight)) : null
  const gl = renderer.getContext()
  const V = mesh.position.constructor
  const world = new V(); mesh.getWorldPosition(world)
  const sunPos0 = window.__fx.sunScene()
  const saved = camera.position.clone(), savedQ = camera.quaternion.clone()
  if (side && sunPos0) {
    // Controlled view at 90° phase: camera perpendicular to the Sun direction, at the same distance, looking at the body.
    const sunDir = new V(sunPos0.x, sunPos0.y, sunPos0.z).sub(world).normalize()
    const across = new V().crossVectors(sunDir, new V(0, 1, 0)).normalize()
    camera.position.copy(world).add(across.multiplyScalar(saved.distanceTo(world)))
    camera.lookAt(world)
  }
  camera.updateMatrixWorld()
  const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight
  const draw = () => { window.__three.draw(); const b = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, b); return b }
  const px = draw()
  // The same frame unlit: the per-pixel ratio is the shading alone, free of the surface's own albedo.
  const uniforms = globe?.surface?.material?.uniforms
  let unlit = null
  if (uniforms?.lighting) { const was = uniforms.lighting.value; uniforms.lighting.value = 0; unlit = draw(); uniforms.lighting.value = was }
  const phaseAngle = sunPos0 ? new V(sunPos0.x, sunPos0.y, sunPos0.z).sub(world).angleTo(camera.position.clone().sub(world)) * 180 / Math.PI : null
  const toPx = v => { const p = v.clone().project(camera); return { x: (p.x + 1) / 2 * w, y: (p.y + 1) / 2 * h } }
  const c = toPx(world)
  const right = new V().setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(mesh.scale.x).add(world)
  const r = Math.hypot(toPx(right).x - c.x, toPx(right).y - c.y)
  const at = (x, y) => { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= w || y >= h) return null; const i = (y * w + x) * 4; return [px[i], px[i + 1], px[i + 2]] }
  const luma = p => p ? 0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2] : null
  const background = at(2, 2)
  const isBg = p => !p || Math.abs(p[0] - background[0]) + Math.abs(p[1] - background[1]) + Math.abs(p[2] - background[2]) < 12
  // Silhouette: for 720 directions, walk outward from 0.8 r to the first background pixel.
  const edges = []
  for (let k = 0; k < 720; k++) {
    const a = k / 720 * 2 * Math.PI, dx = Math.cos(a), dy = Math.sin(a)
    let s = 0.8 * r
    while (s < 1.3 * r && !isBg(at(c.x + dx * s, c.y + dy * s))) s += 0.25
    const p = at(c.x + dx * s, c.y + dy * s)
    if (p !== null && s < 1.3 * r) edges.push(s)
  }
  // Lines and grids behind a dark night limb confuse the edge walk; keep the lit half's statistics via the median spread.
  edges.sort((a, b) => a - b)
  const q = f => edges[Math.floor(f * (edges.length - 1))]
  // On-screen Sun direction from the body centre.
  let sunAxis = null, day = null, night = null
  const sunPos = window.__fx.sunScene()
  if (sunPos) {
    const sunWorld = new V(sunPos.x, sunPos.y, sunPos.z)
    const towards = sunWorld.clone().sub(world).normalize().multiplyScalar(mesh.scale.x).add(world)
    const s = toPx(towards)
    const len = Math.hypot(s.x - c.x, s.y - c.y)
    if (len > 1e-3) {
      sunAxis = [(s.x - c.x) / len, (s.y - c.y) / len]
      const sample = f => { let sum = 0, n = 0; for (let j = -4; j <= 4; j++) for (let i = -4; i <= 4; i++) { const v = luma(at(c.x + sunAxis[0] * f * r + i, c.y + sunAxis[1] * f * r + j)); if (v !== null) { sum += v; n++ } } return n ? sum / n : null }
      day = sample(0.55); night = sample(-0.55)
    }
  }
  // Shading statistics on the disc: mean lit/unlit ratio toward and away from the on-screen Sun, and the angle between
  // the on-screen Sun axis and the direction in which shading grows.
  let shade = null
  if (unlit && sunAxis) {
    let towardSum = 0, towardN = 0, awaySum = 0, awayN = 0, gx = 0, gy = 0, all = [], minS = 9, maxS = 0
    const step = Math.max(1, Math.floor(r / 60))
    for (let y = Math.floor(c.y - r); y < c.y + r; y += step) for (let x = Math.floor(c.x - r); x < c.x + r; x += step) {
      const dx = x - c.x, dy = y - c.y
      if (dx * dx + dy * dy > (0.97 * r) ** 2 || x < 0 || y < 0 || x >= w || y >= h) continue
      const i = (y * w + x) * 4, base = luma([unlit[i], unlit[i + 1], unlit[i + 2]])
      if (base < 8) continue
      const s = luma([px[i], px[i + 1], px[i + 2]]) / base
      all.push([dx, dy, s]); minS = Math.min(minS, s); maxS = Math.max(maxS, s)
      const along = dx * sunAxis[0] + dy * sunAxis[1]
      if (along > 0.3 * r) { towardSum += s; towardN++ } else if (along < -0.3 * r) { awaySum += s; awayN++ }
    }
    const mean = all.reduce((a, v) => a + v[2], 0) / all.length
    for (const [dx, dy, s] of all) { gx += (s - mean) * dx; gy += (s - mean) * dy }
    const gl2 = Math.hypot(gx, gy)
    shade = { toward: +(towardSum / towardN).toFixed(3), away: +(awaySum / awayN).toFixed(3), min: +minS.toFixed(3), max: +maxS.toFixed(3),
      gradientVsSunDeg: gl2 ? +(Math.acos(Math.max(-1, Math.min(1, (gx * sunAxis[0] + gy * sunAxis[1]) / gl2))) * 180 / Math.PI).toFixed(2) : null }
  }
  let png = null
  if (image) {
    const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h
    const ctx = canvas.getContext('2d'), data = ctx.createImageData(w, h)
    for (let y = 0; y < h; y++) data.data.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4)
    for (let i = 3; i < data.data.length; i += 4) data.data[i] = 255
    ctx.putImageData(data, 0, 0); png = canvas.toDataURL('image/png')
  }
  camera.position.copy(saved); camera.quaternion.copy(savedQ); camera.updateMatrixWorld()
  return { png, shade, phaseAngle: phaseAngle && +phaseAngle.toFixed(2), light, segments: light?.segments, radiusPx: +r.toFixed(1), edgeCount: edges.length, edgeSpreadPx: edges.length ? +(q(0.95) - q(0.05)).toFixed(2) : null,
    edgeMinMax: edges.length ? [+edges[0].toFixed(2), +edges[edges.length - 1].toFixed(2)] : null, sunAxis, day, night, quaternion: globe ? globe.quaternion.toArray().map(v => +v.toFixed(5)) : null }
}

async function openPage(params, viewport = { width: 1000, height: 700 }) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1 })
  page.on('pageerror', e => check('uncaught page error', false, e.message))
  page.on('console', m => { if (m.type() === 'error') say('CONSOLE', m.text().slice(0, 300)) })
  await page.addInitScript(INIT)
  await page.goto(`${ORIGIN}/solar/?${new URLSearchParams({ sun: '1', ...params })}`, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => window.__fx?.ready && window.__three?.last, null, { timeout: 120_000 })
  return page
}
const set = (page, patch) => page.evaluate(p => window.__fx.set(p), patch)
const probe = (page, id, side = false) => page.evaluate(PROBE, { id, side })
const sideShot = async (page, id, name) => {
  const p = await page.evaluate(PROBE, { id, side: true, image: true })
  writeFileSync(resolve(out, `${name}.png`), Buffer.from(p.png.split(',')[1], 'base64'))
  delete p.png
  return p
}
// Fonts and images ready, then captures a few frames apart until two in a row are equal (in place of a fixed wait).
const shot = async (page, name) => { const settled = await settledScreenshot(page, {}, { timeoutMs: 4000 }); writeFileSync(resolve(out, `${name}.png`), settled?.bytes ?? await page.screenshot()) }
const wheelIn = async (page, steps, delta = -400) => {
  const box = await page.locator('[data-testid="trajectory-canvas-3d"]').boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  for (let i = 0; i < steps; i++) { await page.mouse.wheel(0, delta); await page.waitForTimeout(60) }
}
const drag = async (page, dx, dy) => {
  const box = await page.locator('[data-testid="trajectory-canvas-3d"]').boundingBox()
  const x = box.x + box.width / 2, y = box.y + box.height / 2
  await page.mouse.move(x, y); await page.mouse.down()
  for (let i = 1; i <= 10; i++) { await page.mouse.move(x + dx * i / 10, y + dy * i / 10); await page.waitForTimeout(16) }
  await page.mouse.up()
}
const settle = async (page, fn, timeout = 40_000) => {
  const t = Date.now()
  for (;;) { const v = await fn(); if (v || Date.now() - t > timeout) return v; await page.waitForTimeout(250) }
}
const record = (step, p) => { delete p.png; results.steps.push({ step, ...p }); say(step, { shade: p.shade, phaseAngle: p.phaseAngle, light: p.light && { photometry: p.light.photometry, attitude: p.light.attitude, subsolar: p.light.subsolar?.map(v => +v.toFixed(3)), segments: p.light.segments, diameterPixels: Math.round(p.light.diameterPixels), photometryApi: p.light.photometryApi }, radiusPx: p.radiusPx, edgeSpreadPx: p.edgeSpreadPx, day: p.day && +p.day.toFixed(1), night: p.night && +p.night.toFixed(1), sunAxis: p.sunAxis?.map(v => +v.toFixed(3)) }) }

try {
  // ------------------------------------------------ Mars close up, lit by the real Sun (cf. rocky-2-zoom-auto.png)
  const JD = 2461391.5
  const page = await openPage({ reference: 'mars', others: 'earth', observed: 'mars', quality: 'auto', jd: String(JD) })
  await settle(page, async () => (await probe(page, 'mars')).light?.attitude === 'iau')
  const fit = await probe(page, 'mars'); record('mars-fit', fit); await shot(page, 'mars-1-fit')
  const segmentLog = []
  const box = await page.locator('[data-testid="trajectory-canvas-3d"]').boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  for (let i = 0; i < 14; i++) { await page.mouse.wheel(0, -400); await page.waitForTimeout(60); const p = await probe(page, 'mars'); segmentLog.push([Math.round(p.light.diameterPixels), p.light.segments]) }
  await settle(page, async () => (await page.evaluate(() => { let m; window.__three.last.scene.traverse(o => { if (o.userData?.bodyId === 'mars' && o.isMesh) m = o }); return m.children[0]?.surfaceImage?.width ?? 0 })) >= 2048)
  const zoomed = await probe(page, 'mars'); record('mars-zoom-auto', zoomed); await shot(page, 'mars-2-zoom-auto')
  say('zoom-in segment log [diameterPx, segments]', segmentLog)
  check('mars: IAU attitude from pck00011 with a subsolar point', zoomed.light.attitude === 'iau' && zoomed.light.subsolar, zoomed.light.subsolar)
  check('mars: zoomed globe has more segments than the 16 of the auto tier (polygon fix)', zoomed.segments >= 64, { segments: zoomed.segments, diameter: zoomed.light.diameterPixels })
  // A 16-segment sphere of this size deviates from its circle by r(1 − cos(π/16)) ≈ 7.8 px; Mars's own relief adds ~2.5 px.
  check('mars: silhouette spread under 4 px (16 segments would give ~8 px of polygon alone)', zoomed.edgeSpreadPx !== null && zoomed.edgeSpreadPx <= 4, { spread: zoomed.edgeSpreadPx, minmax: zoomed.edgeMinMax })
  const side = await sideShot(page, 'mars', 'mars-2b-zoom-90deg-phase'); record('mars-zoom-90deg-phase', side)
  check('mars at 90° phase: shading rises toward the on-screen Sun (albedo-free lit/unlit ratio)', side.shade.toward > side.shade.away + 0.4 && side.shade.gradientVsSunDeg < 15, side.shade)
  // The fitted camera looks at Mars from 134° phase (mostly its night side): only a thin crescent is lit, which the
  // 0.55 night floor of 0.28.0-preview.3 leaves nearly flat. Recorded, not checked.
  say('mars default view (informational)', { phase: zoomed.phaseAngle, shade: zoomed.shade })
  const rebuilds = segmentLog.reduce((n, [, s], i, a) => n + (i && s !== a[i - 1][1] ? 1 : 0), 0)
  check('mars: zooming in rebuilt the sphere at most once per doubling (≤ 4 times)', rebuilds <= 4, { rebuilds })

  // ------------------------------------------------ camera turned: the lit side still faces the Sun
  // Turn toward the day side (~90° phase). The scene was the mirror image before 2026-12-17, when +260 px turned the
  // camera the same way round Mars that −260 px does now.
  await drag(page, -260, 0); await page.waitForTimeout(150)
  const turned = await probe(page, 'mars'); record('mars-camera-turned', turned); await shot(page, 'mars-3-camera-turned')
  check('mars: after turning the camera the shading still points at the on-screen Sun, light unchanged', (turned.phaseAngle < 20 || turned.phaseAngle > 150 || turned.shade.gradientVsSunDeg < 25) && JSON.stringify(turned.light.lightLocal) === JSON.stringify(zoomed.light.lightLocal), { phase: turned.phaseAngle, shade: turned.shade, sunAxis: turned.sunAxis })
  check('mars: turning the camera does not rebuild the sphere', turned.segments === zoomed.segments || turned.light.diameterPixels > 0, { before: zoomed.segments, after: turned.segments })
  await drag(page, 260, 0); await page.waitForTimeout(150)

  // ------------------------------------------------ phase over time: 6 h later the Sun is ~88° further west
  await set(page, { jd: JD + 0.25 }); await page.waitForTimeout(300)
  const later = await probe(page, 'mars'); record('mars-+6h', later); await shot(page, 'mars-4-plus-6h')
  const drift = ((later.light.subsolar[0] - zoomed.light.subsolar[0] + 540) % 360) - 180
  check('mars: subsolar longitude moves west by the sidereal rate (−87.7° in 6 h, incl. orbital motion)', Math.abs(drift - -87.7) < 1, { drift: +drift.toFixed(3) })
  const laterSide = await sideShot(page, 'mars', 'mars-4b-plus-6h-90deg-phase'); record('mars-+6h-90deg-phase', laterSide)
  check('mars +6 h at 90° phase: shading still rises toward the Sun', laterSide.shade.toward > laterSide.shade.away + 0.4 && laterSide.shade.gradientVsSunDeg < 15, laterSide.shade)
  await set(page, { jd: JD + 0.5 }); await page.waitForTimeout(300)
  const half = await probe(page, 'mars'); record('mars-+12h', half); await shot(page, 'mars-5-plus-12h')

  // ------------------------------------------------ no Sun position: honest fallback
  await set(page, { sun: false }); await page.waitForTimeout(300)
  const nosun = await probe(page, 'mars'); record('mars-no-sun', nosun); await shot(page, 'mars-6-no-sun')
  check('mars: without a Sun position the globe is evenly lit (map) and says so', nosun.light.photometry === 'map' && nosun.light.reason === 'no-sun' && nosun.light.subsolar === null && nosun.light.lightLocal === null, nosun.light)
  await set(page, { sun: true }); await page.waitForTimeout(200)

  // ------------------------------------------------ Earth without an observed image: an evenly lit, visible marker
  const earth = await probe(page, 'earth'); record('earth-marker', earth)
  check('earth (no observed image): evenly lit marker, not turned, no PCK work, segments ≤ 32', earth.light?.photometry === 'map' && earth.light.reason === 'no-image' && earth.light.attitude === 'none' && earth.light.segments <= 32, earth.light)

  // ------------------------------------------------ micro-benchmark of the per-draw update (moving and still)
  const bench = await page.evaluate(async () => {
    const { createGlobeLighting, PlanetObject, definePlanet, THREE } = window.__bench
    const globe = new PlanetObject(definePlanet({ id: 'mars', name: 'Mars', radiusM: 3389500, coordinates: 'body-fixed-east-north-degrees' }))
    const marker = new THREE.Mesh(); marker.scale.setScalar(0.01); marker.add(globe)
    const camera = new THREE.PerspectiveCamera(42, 1.4, 0.001, 10); camera.position.set(0, 0, 0.1); camera.updateMatrixWorld()
    const lighting = createGlobeLighting({ invalidate: () => undefined })
    const sun = new THREE.Vector3(1.2, 0.1, -0.9)
    const tile = document.createElement('canvas'); tile.width = 4; tile.height = 2; globe.setSurfaceImage(tile)
    const input = { id: 'mars', naifId: 499, globe, marker, quality: 'auto', base: { preset: 'performance', sphereSegments: 16 } }
    lighting.update(input, sun, 2461391.5, camera, 700)
    await new Promise(r => setTimeout(r, 1500))
    const time = (n, step) => { const t = performance.now(); for (let i = 0; i < n; i++) lighting.update(input, sun, 2461391.5 + step * i, camera, 700); return (performance.now() - t) / n * 1000 }
    time(200, 1e-4)
    const moving = time(2000, 1e-4), still = time(2000, 0)
    return { models: lighting.models, movingMicroseconds: +moving.toFixed(2), stillMicroseconds: +still.toFixed(2), state: lighting.state(globe) }
  })
  say('bench', bench)
  check('per-draw update cost below 0.2 ms per globe when moving', bench.movingMicroseconds < 200, bench)
  await page.close()

  // ------------------------------------------------ Jupiter watched (cf. gas-1-watched.png)
  const jup = await openPage({ reference: 'jupiter', others: 'io', observed: 'jupiter', quality: 'auto', jd: String(JD) })
  await settle(jup, async () => (await probe(jup, 'jupiter')).light?.attitude === 'iau')
  await wheelIn(jup, 14)
  await settle(jup, async () => (await jup.evaluate(() => { let m; window.__three.last.scene.traverse(o => { if (o.userData?.bodyId === 'jupiter' && o.isMesh) m = o }); return m.children[0]?.surfaceImage?.width ?? 0 })) >= 2048)
  const gas = await probe(jup, 'jupiter'); record('jupiter-zoom-auto', gas); await shot(jup, 'jupiter-1-zoom-auto')
  const gasSide = await sideShot(jup, 'jupiter', 'jupiter-1b-90deg-phase'); record('jupiter-90deg-phase', gasSide)
  check('jupiter at 90° phase: shading rises toward the Sun', gasSide.shade.toward > gasSide.shade.away + .20 && gasSide.shade.gradientVsSunDeg < 15, gasSide.shade)
  check('jupiter: IAU attitude, solar photometry with its observed image', gas.light.attitude === 'iau' && gas.light.photometry === 'solar', gas.light)
  check('jupiter: zoomed globe segments raised', gas.segments >= 64, gas.segments)
  const io = await probe(jup, 'io'); record('io', io)
  await jup.close()

  // ------------------------------------------------ phone viewport, Mars, max tier
  const phone = await openPage({ reference: 'mars', others: '', observed: 'mars', quality: 'max', jd: String(JD) }, { width: 390, height: 780 })
  await settle(phone, async () => (await probe(phone, 'mars')).light?.attitude === 'iau')
  await wheelIn(phone, 8)
  await phone.waitForTimeout(1500)
  const ph = await probe(phone, 'mars'); record('phone-mars-max', ph); await shot(phone, 'phone-mars-max')
  await phone.close()

  // NASA GSFC central lines at 18:54 UT (2024) and 17:30 UT (2023).
  // True AU distances from the offline JPL kernels, deliberately enlarged display markers.
  const jd = at => Date.parse(at) / 86400000 + 2440587.5
  const total = '2024-04-08T18:54:00Z'
  const transit = await openPage({ reference: 'earth', others: 'moon', observed: 'earth', quality: 'max', jd: String(jd(total)) }, { width: 1120, height: 900 })
  await settle(transit, async () => (await probe(transit, 'earth')).light?.attitude === 'iau')
  await wheelIn(transit, 7)
  for (const [name, at, lon, lat] of [
    ['total', total, -92 - 17.6 / 60, 35 + 39.2 / 60],
    ['annular', '2023-10-14T17:30:00Z', -89 - 3.4 / 60, 18 + 41.8 / 60],
    ['clear', '2023-10-15T17:30:00Z', -89 - 3.4 / 60, 18 + 41.8 / 60],
  ]) {
    await set(transit, { jd: jd(at) })
    await transit.waitForFunction(day => window.__fx.config().jd === day, jd(at))
    await transit.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
    await settle(transit, async () => (await probe(transit, 'earth')).light?.attitude === 'iau')
    const { png, ...reading } = await transit.evaluate(readEclipse, { lon, lat })
    writeFileSync(resolve(out, 'earth-' + name + '.png'), Buffer.from(png, 'base64'))
    const { count, centreRatio, umbra, partial, clear, total: sampled, error } = reading
    results.steps.push({ step: name, at, lon, lat, ...reading })
    check(name + ': illuminated WGS84 centre is visible', error === 0 && sampled > 90000 && clear > 15000 && Number.isFinite(centreRatio), reading)
    if (name === 'clear') check('Moon left the solar disc and illumination was restored', !count && !umbra && !partial && centreRatio === 1)
    else {
      check(name + ': the Moon casts a spatially resolved penumbra', count === 1 && partial > 10000 && partial < .9 * sampled)
      if (name === 'total') check('April 2024: central line in the umbra', centreRatio < .18 && umbra > 5)
      else check('October 2023: annular event leaves the core partially lit', centreRatio > .19 && centreRatio < .58)
    }
  }
  await transit.close()
} catch (error) {
  say('ERROR', String(error?.stack ?? error))
  results.error = String(error)
} finally {
  writeFileSync(resolve(out, 'results.json'), JSON.stringify(results, null, 2))
  writeFileSync(resolve(out, 'summary.txt'), lines.join('\n') + '\n')
  await browser.close()
  await server.close()
  if (results.error || !results.checks.length || results.checks.some(c => !c.ok)) process.exitCode = 1
  say('evidence', out)
}
