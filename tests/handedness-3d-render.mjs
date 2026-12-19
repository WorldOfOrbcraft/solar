// Real-GL handedness check of the 3D Explorer (TrajectoryCanvas3D) after the scene frame became the proper rotation
// scene = (x, z, −y) of ECLIPJ2000 (src/lib/sceneFrame3d.ts). Reuses the sunlight fixture in tests/observed-3d
// on its own port (5298, so it can run beside tests/observed-light-render.mjs on 5297 and the lead's 5296).
//   rtk proxy node tests/handedness-3d-render.mjs [--hardware]
// Evidence: .local/handedness/runs/<stamp>/ (results.json, summary.txt, PNGs).
//
// Checks: (A) every body marker sits at sceneFromEcliptic(its resolver position); (B) Earth's real positions over a year
// run counter-clockwise on screen from the default camera (ecliptic north up); (C) Saturn's ring normal and Saturn's gas
// globe north lie on Saturn's IAU pole from pck00011 (computed here in Node, independently of the page); (D) Mars seen
// from above its IAU north pole: the rendered pixels at the projected position of each (lon, lat) match the measured
// image's own pixels at (lon, lat) — directly, not mirrored — and east longitude runs counter-clockwise on screen.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createServer } from 'vite'
import { chromium } from 'playwright-core'
import { settledScreenshot } from '@dajiaohuang/orbcraft/site'

const solar = resolve(import.meta.dirname, '..')
process.chdir(solar)
const { loadPckOrientation } = await import('../src/data/loaders/pckOrientation.ts')
const { equatorialToEcliptic } = await import('@dajiaohuang/orbcraft/geodesy/obliquity')
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
const out = resolve(solar, '.local/handedness/runs', stamp)
mkdirSync(out, { recursive: true })
const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const PORT = 5298
const ORIGIN = `http://localhost:${PORT}`
const results = { stamp, checks: [], data: {} }
const lines = []
const say = (...a) => { const l = a.map(x => typeof x === 'string' ? x : JSON.stringify(x)).join(' '); lines.push(l); console.log(l) }
const check = (name, ok, detail) => { results.checks.push({ name, ok: !!ok, detail }); say(ok ? 'PASS' : 'FAIL', name, detail ?? '') }

const pckBytes = readFileSync(resolve(solar, 'src/data/pck00011.tpc'))
const pck = await loadPckOrientation(pckBytes.buffer.slice(pckBytes.byteOffset, pckBytes.byteOffset + pckBytes.byteLength))
// UTC JD → TDB seconds past J2000; TT − UTC = 69.184 s since 2017 (pole drift over that second is nil).
const etOf = jd => (jd - 2451545) * 86400 + 69.184
const sceneFromEcliptic = ([x, y, z]) => [x, z, -y]
function poleScene(naif, jd) {
  const at = pck.evaluate(naif, etOf(jd))
  const ra = at.poleRightAscensionDegrees * Math.PI / 180, dec = at.poleDeclinationDegrees * Math.PI / 180
  return sceneFromEcliptic(equatorialToEcliptic([Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)]))
}
const angleDeg = (a, b) => Math.atan2(Math.hypot(a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]), a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) * 180 / Math.PI

const server = await createServer({ configFile: resolve(solar, 'tests/observed-3d/vite.config.ts'), mode: 'development',
  server: { port: PORT, strictPort: true }, cacheDir: resolve(solar, '.local/handedness/.vite') })
await server.listen()
const hardware = process.argv.includes('--hardware')
const args = hardware ? ['--enable-gpu', '--use-angle=d3d11'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']
const browser = await chromium.launch({ executablePath: CHROME, args: [...args, '--ignore-gpu-blocklist'] })

import { INIT } from './observed-3d/render-hook.mjs'
async function openPage(params, viewport = { width: 1000, height: 700 }) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1 })
  page.on('pageerror', e => check('uncaught page error', false, e.message))
  page.on('console', m => { if (m.type() === 'error') say('CONSOLE', m.text().slice(0, 300)) })
  await page.addInitScript(INIT)
  await page.goto(`${ORIGIN}/solar/?${new URLSearchParams({ sun: '1', ...params })}`, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => window.__fx?.ready && window.__three?.last, null, { timeout: 120_000 })
  return page
}
const settle = async (page, fn, timeout = 40_000) => {
  const t = Date.now()
  for (;;) { const v = await fn(); if (v || Date.now() - t > timeout) return v; await page.waitForTimeout(250) }
}
// Fonts and images ready, then captures a few frames apart until two in a row are equal (in place of a fixed wait).
const shot = async (page, name) => { const settled = await settledScreenshot(page, {}, { timeoutMs: 4000 }); writeFileSync(resolve(out, `${name}.png`), settled?.bytes ?? await page.screenshot()) }

// Scene state of the drawn frame: marker positions, screen positions, ring and gas-globe orientation.
const SCENE = () => {
  const { scene, camera } = window.__three.last
  const V = camera.position.constructor
  const bodies = {}
  let ring = null
  for (const [pass] of window.__three.last.calls) pass.traverse(o => {
    if (o.isMesh && o.userData?.bodyId !== undefined) {
      const p = o.position.clone().project(camera)
      const globe = o.children[0]
      bodies[o.userData.bodyId] = { position: o.position.toArray(), scale: o.scale.x, screen: [p.x, p.y, p.z],
        globeNorth: globe ? new V(0, 1, 0).applyQuaternion(globe.quaternion).toArray() : null, globeType: globe?.constructor?.name ?? null }
    }
    if (o.isMesh && o.geometry?.type === 'RingGeometry') ring = { visible: o.visible, position: o.position.toArray(), scale: o.scale.x,
      normal: new V(0, 0, 1).applyQuaternion(o.quaternion).toArray(), inner: o.geometry.parameters.innerRadius, outer: o.geometry.parameters.outerRadius }
  })
  return { bodies, ring, positions: window.__fx.positions(), camera: camera.position.toArray() }
}

// Equatorial silhouette and full-colour, inclined view of the same observed
// globe. The light vector and body orientation stay at the fixture epoch.
const SATURN = () => {
  const { renderer, scene, camera, guides, calls } = window.__three.last
  const gl = renderer.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight
  const debug = gl.getExtension('WEBGL_debug_renderer_info')
  const device = debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)
  let mesh, ring
  scene.traverse(o => { if (o.userData?.bodyId === 'saturn' && o.isMesh) mesh = o })
  for (const [pass] of calls) pass.traverse(o => { if (o.name === 'planet-rings') ring = o })
  const globe = mesh.children[0], u = globe.surface.material.uniforms
  const V = camera.position.constructor
  const centre = mesh.getWorldPosition(new V()), pole = new V(0,1,0).applyQuaternion(globe.quaternion)
  const solar = window.__fx.sunScene()
  const sun = new V(solar.x,solar.y,solar.z).sub(centre).normalize()
  const equator = sun.clone().addScaledVector(pole,-sun.dot(pole)).normalize()
  const saved = { p:camera.position.clone(), q:camera.quaternion.clone(), up:camera.up.clone(), fov:camera.fov }
  const view = (axis, radii, roll) => {
    camera.position.copy(centre).addScaledVector(axis,mesh.scale.x*radii)
    camera.up.copy(pole)
    camera.lookAt(centre)
    camera.rotateZ(roll)
    camera.updateMatrixWorld()
  }
  const frame = () => {
    window.__three.draw()
    const bytes = new Uint8Array(w*h*4)
    gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,bytes)
    return bytes
  }
  const guide = guides[0], visible = guide.children.map(o => o.visible)
  guide.children.forEach(o => { o.visible = false })
  const range = u.ocRingRange.value.clone()
  const lighting = u.lighting.value
  ring.visible = false
  u.lighting.value = 0
  // At exactly zero elevation the projected polar/equatorial ratio equals c/a
  // even at finite distance. Read the two centre lines from the GPU.
  view(equator, 4.8, 0)
  const flat = frame()
  const span = (n, step, offset) => {
    const bright = i => {
      const k = 4*(offset+i*step)
      return Math.max(flat[k], flat[k+1], flat[k+2]) > 44
    }
    let from = Math.floor(n/2), to = from
    if (!bright(from)) return 0
    while (from > 0 && bright(from-1)) from--
    while (to < n-1 && bright(to+1)) to++
    return to-from+1
  }
  const equatorialPx = span(w,1,Math.floor(h/2)*w), polarPx = span(h,w,Math.floor(w/2))
  u.lighting.value = lighting
  const eye = equator.clone().applyAxisAngle(pole,-.64).addScaledVector(pole,Math.sign(sun.dot(pole))*.29).normalize()
  // A narrow field avoids exaggerating the separation of the near/far
  // edges. This view must see the front ansa projected across the globe.
  camera.fov = 12
  camera.updateProjectionMatrix()
  const f = h*.5/Math.tan(camera.fov * Math.PI/360)
  view(eye, 5.4*f/w, -.21)
  const shadow = frame()
  u.ocRingRange.value.x = 0
  const noShadow = frame()
  u.ocRingRange.value.copy(range)
  ring.visible = true
  const lit = frame()
  let ringPixels=0, shadowPixels=0, foreground=0
  for (let k=0;k<lit.length;k+=4) {
    if (Math.abs(lit[k]-shadow[k])>12) {
      ringPixels++
      // Ring-free colour is bright only on the disc in this isolated scene.
      if (shadow[k]>50 && noShadow[k]>50) foreground++
    }
    if (noShadow[k]-shadow[k]>20) shadowPixels++
  }
  const png = renderer.domElement.toDataURL()
  camera.fov = saved.fov; camera.updateProjectionMatrix()
  camera.position.copy(saved.p); camera.quaternion.copy(saved.q); camera.up.copy(saved.up)
  camera.updateMatrixWorld()
  guide.children.forEach((o,i) => { o.visible = visible[i] })
  window.__three.draw()
  return { device, equatorialPx, polarPx, ratio:polarPx/equatorialPx, shadowPixels, ringPixels, foreground, png }
}

// Mars from above its north pole, evenly lit: rendered pixels at projected (lon, lat) against the image's own pixels.
const CHIRALITY = ({ id, pole, latitudes }) => {
  const { renderer, scene, camera } = window.__three.last
  let mesh = null
  scene.traverse(o => { if (o.userData?.bodyId === id && o.isMesh) mesh = o })
  const globe = mesh?.children[0]
  const image = globe?.surfaceImage
  if (!image) return { error: 'no surface image' }
  const V = camera.position.constructor
  const world = new V(); mesh.getWorldPosition(world)
  const saved = { p: camera.position.clone(), q: camera.quaternion.clone(), up: camera.up.clone() }
  const axis = new V(...pole).normalize()
  camera.position.copy(world).add(axis.clone().multiplyScalar(mesh.scale.x * 8))
  camera.up.set(0, 1, 0)
  camera.lookAt(world)
  camera.updateMatrixWorld()
  const gl = renderer.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight
  window.__three.draw()
  const px = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px)
  const tex = document.createElement('canvas'); tex.width = image.width; tex.height = image.height
  const tctx = tex.getContext('2d'); tctx.drawImage(image, 0, 0)
  const tpx = tctx.getImageData(0, 0, tex.width, tex.height).data
  const luma = (a, i) => 0.2126 * a[i] + 0.7152 * a[i + 1] + 0.0722 * a[i + 2]
  const D = Math.PI / 180
  const screenAt = (lon, lat) => {
    // Orbcraft globe-local: X toward 90° E, Y north, Z toward 0° E.
    const local = new V(Math.cos(lat * D) * Math.sin(lon * D), Math.sin(lat * D), Math.cos(lat * D) * Math.cos(lon * D))
    const p = globe.localToWorld(local).project(camera)
    return [(p.x + 1) / 2 * w, (p.y + 1) / 2 * h]
  }
  const rendered = (lon, lat) => { const [x, y] = screenAt(lon, lat); const i = (Math.round(y) * w + Math.round(x)) * 4; return luma(px, i) }
  // Equirectangular image, east-positive; u = 0 at 180° W (as Orbcraft's body-fixed-east-north maps are laid out).
  const texel = (lon, lat) => {
    const u = ((lon + 180) % 360 + 360) % 360 / 360, v = (90 - lat) / 180
    const x = Math.min(tex.width - 1, Math.floor(u * tex.width)), y = Math.min(tex.height - 1, Math.floor(v * tex.height))
    return luma(tpx, (y * tex.width + x) * 4)
  }
  const corr = (a, b) => { const n = a.length, ma = a.reduce((s, v) => s + v, 0) / n, mb = b.reduce((s, v) => s + v, 0) / n
    let sab = 0, saa = 0, sbb = 0; for (let i = 0; i < n; i++) { sab += (a[i] - ma) * (b[i] - mb); saa += (a[i] - ma) ** 2; sbb += (b[i] - mb) ** 2 }
    return sab / Math.sqrt(saa * sbb) }
  const lons = Array.from({ length: 360 }, (_, k) => k - 180)
  const out = {}
  for (const lat of latitudes) {
    const screen = lons.map(lon => rendered(lon, lat))
    const direct = lons.map(lon => texel(lon, lat)), mirrored = lons.map(lon => texel(-lon, lat))
    let bestShift = 0, best = -2
    for (let s = -180; s < 180; s += 2) { const c = corr(screen, lons.map(lon => texel(lon + s, lat))); if (c > best) { best = c; bestShift = s } }
    // Screen angle of increasing longitude around the projected pole (screen y up): positive = counter-clockwise.
    const centre = screenAt(0, 90)
    const ang = lon => { const [x, y] = screenAt(lon, lat); return Math.atan2(y - centre[1], x - centre[0]) }
    let turn = 0; for (let k = 0; k < 36; k++) { let d = ang(k * 10 + 10) - ang(k * 10); d = (d + 3 * Math.PI) % (2 * Math.PI) - Math.PI; turn += d }
    out[lat] = { direct: +corr(screen, direct).toFixed(3), mirrored: +corr(screen, mirrored).toFixed(3), bestShiftDeg: bestShift, bestCorr: +best.toFixed(3),
      eastTurnDeg: +(turn * 180 / Math.PI).toFixed(1) }
  }
  const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h
  const ctx = canvas.getContext('2d'), data = ctx.createImageData(w, h)
  for (let y = 0; y < h; y++) data.data.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4)
  for (let i = 3; i < data.data.length; i += 4) data.data[i] = 255
  ctx.putImageData(data, 0, 0)
  camera.position.copy(saved.p); camera.quaternion.copy(saved.q); camera.up.copy(saved.up); camera.updateMatrixWorld()
  return { png: canvas.toDataURL('image/png'), image: [image.width, image.height], latitudes: out }
}

try {
  const JD = 2461391.5
  // ------------------------------------------------ (A, B, C) Sun-centred system
  const page = await openPage({ reference: 'sun', others: 'mercury,venus,earth,mars,jupiter,saturn', observed: '', quality: 'auto', jd: String(JD) })
  await settle(page, async () => (await page.evaluate(SCENE)).ring?.visible)
  const first = await page.evaluate(SCENE)
  await shot(page, 'sun-1-default')
  let worst = 0
  for (const [id, ecliptic] of Object.entries(first.positions)) {
    const expected = sceneFromEcliptic(ecliptic), got = first.bodies[id]?.position
    if (got) worst = Math.max(worst, Math.hypot(got[0] - expected[0], got[1] - expected[1], got[2] - expected[2]))
  }
  check('A: every marker at sceneFromEcliptic(resolver position)', worst < 1e-9, { worstAU: worst, bodies: Object.keys(first.positions) })
  // Ecliptic north up on screen and +x to the right, as on the 2D map.
  const north = await page.evaluate(() => { const { camera } = window.__three.last; const V = camera.position.constructor
    const o = new V(0, 0, 0).project(camera), n = new V(0, 1, 0).project(camera), x = new V(1, 0, 0).project(camera), y = new V(0, 0, -1).project(camera)
    return { north: n.y - o.y, xRight: x.x - o.x, yUp: y.y - o.y } })
  check('B: default camera — ecliptic north up, +x right, +y up the screen', north.north > 0 && north.xRight > 0 && north.yUp > 0, north)
  const track = []
  for (let k = 0; k <= 12; k++) {
    await page.evaluate(jd => window.__fx.set({ jd }), JD + k * 30.5)
    await page.waitForTimeout(250)
    const s = await page.evaluate(SCENE)
    track.push({ jd: JD + k * 30.5, screen: s.bodies.earth.screen.slice(0, 2), ecliptic: s.positions.earth, camera: s.camera })
  }
  let area = 0
  for (let k = 0; k + 1 < track.length; k++) area += track[k].screen[0] * track[k + 1].screen[1] - track[k + 1].screen[0] * track[k].screen[1]
  const cameraFixed = track.every(t => JSON.stringify(t.camera) === JSON.stringify(track[0].camera))
  check('B: Earth over one year runs counter-clockwise on screen (signed area > 0, camera not refit)', area > 0 && cameraFixed, { area: +area.toFixed(4), cameraFixed })
  results.data.earthTrack = track
  await page.evaluate(jd => window.__fx.set({ jd }), JD); await page.waitForTimeout(300)
  const s = await page.evaluate(SCENE)
  const expectedPole = poleScene(699, JD)
  check('C: Saturn ring visible, centred and scaled with Saturn', s.ring.visible && Math.hypot(...s.ring.position.map((v, i) => v - s.bodies.saturn.position[i])) < 1e-12 && s.ring.scale === s.bodies.saturn.scale, s.ring)
  check('C: ring normal on Saturn\'s IAU pole (pck00011, computed in Node)', angleDeg(s.ring.normal, expectedPole) < 0.01, { angleDeg: angleDeg(s.ring.normal, expectedPole), tiltToEclipticDeg: angleDeg(s.ring.normal, [0, 1, 0]) })
  check('C: ring radii = C-ring inner / A-ring outer edges in Saturn radii', Math.abs(s.ring.inner - 74658 / 60268) < 1e-9 && Math.abs(s.ring.outer - 136780 / 60268) < 1e-9, { inner: s.ring.inner, outer: s.ring.outer })
  if (s.bodies.saturn.globeNorth) check('C: Saturn\'s gas globe north on the same pole (bands in the ring plane)', angleDeg(s.bodies.saturn.globeNorth, expectedPole) < 0.01, { angleDeg: angleDeg(s.bodies.saturn.globeNorth, expectedPole), globe: s.bodies.saturn.globeType })
  await page.close()

  // ------------------------------------------------ Saturn close-up for the eye
  const sat = await openPage({ reference: 'saturn', others: '', observed: '', quality: 'balanced', jd: String(JD), zoom: '6' })
  await settle(sat, async () => (await sat.evaluate(SCENE)).ring?.visible)
  await shot(sat, 'saturn-1-ring')
  await sat.evaluate(() => window.__fx.set({observed: ['saturn']}))
  await settle(sat, async () => sat.evaluate(() => {
    let image = 0
    window.__three.last.scene.traverse(o => {if(o.userData?.bodyId === 'saturn') image = o.children[0]?.surfaceImage?.width ?? 0})
    return image >= 1800
  }))
  await shot(sat,'saturn-2-measured')
  const {png, ...saturn} = await sat.evaluate(SATURN)
  writeFileSync(resolve(out,'saturn-inclined.png'),Buffer.from(png.split(',')[1],'base64'))
  results.data.saturn = saturn
  check('C: Saturn silhouette matches the PCK polar to equatorial semiaxis ratio', saturn.equatorialPx > 210 && Math.abs(saturn.ratio-54364/60268)<.012, saturn)
  check('C: near side of rings crosses the lit disc', saturn.foreground > 500, saturn)
  check('C: rings and their shadow each affect the rendered frame', saturn.ringPixels > 4000 && saturn.shadowPixels > 500, saturn)
  if (hardware) check('C: physical GPU requested', !!saturn.device && !/swiftshader|llvmpipe|software|basic render|microsoft warp/i.test(saturn.device), saturn.device)
  await sat.close()

  // ------------------------------------------------ (D) Mars image chirality from above its IAU north pole
  const mars = await openPage({ reference: 'mars', others: '', observed: 'mars', quality: 'auto', jd: String(JD), sun: '0' })
  await settle(mars, async () => (await mars.evaluate(() => { let m; window.__three.last.scene.traverse(o => { if (o.userData?.bodyId === 'mars' && o.isMesh) m = o }); return m?.children[0]?.surfaceImage?.width ?? 0 })) >= 512)
  await settle(mars, async () => (await mars.evaluate(() => { let m; window.__three.last.scene.traverse(o => { if (o.userData?.bodyId === 'mars' && o.isMesh) m = o }); return m?.children[0]?.userData.observedLight?.attitude })) === 'iau')
  const marsPole = poleScene(499, JD)
  const globeNorth = (await mars.evaluate(SCENE)).bodies.mars.globeNorth
  check('D: Mars globe north on its IAU pole (pck00011, computed in Node)', angleDeg(globeNorth, marsPole) < 0.01, { angleDeg: angleDeg(globeNorth, marsPole) })
  const chirality = await mars.evaluate(CHIRALITY, { id: 'mars', pole: marsPole, latitudes: [70, 60, 50, 40] })
  if (chirality.png) writeFileSync(resolve(out, 'mars-1-from-north-pole.png'), Buffer.from(chirality.png.split(',')[1], 'base64'))
  delete chirality.png
  results.data.chirality = chirality
  const rows = Object.values(chirality.latitudes ?? {})
  check('D: rendered pixels match the image at the same (lon, lat), not its mirror', rows.length && rows.every(r => r.direct > 0.6 && r.direct > r.mirrored + 0.3 && Math.abs(r.bestShiftDeg) <= 2), chirality)
  check('D: from above the north pole, east longitude turns counter-clockwise (+360°)', rows.length && rows.every(r => Math.abs(r.eastTurnDeg - 360) < 1), rows.map(r => r.eastTurnDeg))
  await mars.close()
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
