// Checks of the surface map's science, without a browser (node 24 strips the TypeScript types):
// 1. the subsolar point from the pinned PCK and an ECLIPJ2000 Sun direction at Earth's June
//    solstice of 2026 lies at the Tropic of Cancer and at the longitude where it is local noon;
// 2. the distance the map reports between two features is the great-circle distance on the
//    body's cited mean radius, compared with an independent haversine;
// 3. every body with IAU features in the content pack has a PCK rotation model (so day and night
//    can be drawn) and every feature position is a valid east-positive longitude and latitude.
// 4. triaxial bodies: the pack's a, b and c are the pinned PCK's radii, and the night's edge has the Sun on the horizon;
// 5. orbcraft's body presets (./geodesy/bodies, from pck00011) name the kernel Solar pins and give the same radii as
//    Solar's own reading of it, so a display default could come from either. Solar's evidence chain
//    (EphemerisRef, the SHA-256 of the pinned bytes) keeps reading the kernel itself.
// Usage: node scripts/checks/surface-map.mjs   (a step of bun run check)
import { readFile } from 'node:fs/promises'
import { sphereDistance } from '@dajiaohuang/orbcraft/geodesy'
import { bodyPresets, PCK00011 } from '@dajiaohuang/orbcraft/geodesy/bodies'
import { nightHemisphere, triaxialEllipsoid } from '@dajiaohuang/orbcraft/guides'
import { loadPckRadii } from '../../src/data/loaders/pckRadii.ts'
import { loadPckOrientation } from '../../src/data/loaders/pckOrientation.ts'
import { pckIdForBody, subsolarPoint } from '../../src/features/reference/subsolar.ts'

let failures = 0
const check = (name, ok, detail) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`); if (!ok) failures++ }
const wrap = degrees => ((degrees + 540) % 360) - 180

// 1. June solstice 2026: 2026-06-21 08:24 UTC (IMCCE/USNO). The Sun's apparent ecliptic longitude
// is 90° of date; in ECLIPJ2000 it is 90° less the precession since J2000 (50.29″ a year).
const pck = await readFile(new URL('../../src/data/pck00011.tpc', import.meta.url))
const models = await loadPckOrientation(pck.buffer.slice(pck.byteOffset, pck.byteOffset + pck.byteLength))
const utcJd = 2461212.85, deltaT = 69.184 // TT − UTC since 2017; TDB − TT is below 2 ms
const et = (utcJd - 2451545) * 86400 + deltaT
const sunLongitudeJ2000 = (90 - 50.29 * 26.47 / 3600) * Math.PI / 180
const earth = models.evaluate(399, et)
const subsolar = subsolarPoint([Math.cos(sunLongitudeJ2000), Math.sin(sunLongitudeJ2000), 0], earth.j2000ToBodyFixed)
// Local apparent noon: UTC + longitude/15 + the equation of time (−1.6 min on 21 June) = 12 h. The
// tolerance covers the minute the solstice is given to (0.25°) and UT1 against TDB (69 s, 0.29°).
const noonLongitude = (12 - 8.4 - (-1.6 / 60)) * 15
check('subsolar latitude at the June solstice', Math.abs(subsolar[1] - 23.436) < 0.05, `${subsolar[1].toFixed(3)}° (obliquity 23.436°)`)
check('subsolar longitude at the June solstice', Math.abs(wrap(subsolar[0] - noonLongitude)) < 0.5, `${subsolar[0].toFixed(2)}°E, local noon at ${noonLongitude.toFixed(2)}°E`)

// 2. Distances on the cited mean radius (the map's own sphereDistance against a haversine).
const pack = JSON.parse(await readFile(new URL('../../public/packs/solar.json', import.meta.url), 'utf8'))
const byRef = new Map(pack.entities.map(entity => [entity.ref, entity]))
const featuresByBody = new Map()
for (const relation of pack.relations) {
  if (relation.type !== 'feature-of') continue
  const feature = byRef.get(relation.from), body = byRef.get(relation.to)
  const list = featuresByBody.get(body.id) ?? []
  list.push({ id: feature.id, position: feature.places[0].position })
  featuresByBody.set(body.id, list)
}
const haversine = ([lon1, lat1], [lon2, lat2], r) => {
  const rad = Math.PI / 180, dlat = (lat2 - lat1) * rad, dlon = (lon2 - lon1) * rad
  const h = Math.sin(dlat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dlon / 2) ** 2
  return 2 * r * Math.asin(Math.min(1, Math.sqrt(h)))
}
let pairs = 0, worst = 0
for (const [bodyId, features] of featuresByBody) {
  const radiusKm = byRef.get(`solar:${bodyId}`)?.attributes?.meanRadius ?? pack.entities.find(entity => entity.id === bodyId)?.attributes?.meanRadius
  if (typeof radiusKm !== 'number') { console.log(`     ${bodyId}: no cited mean radius, the map gives no distances`); continue }
  for (const a of features) for (const b of features) {
    if (a === b) continue
    const metres = sphereDistance(a.position, b.position, radiusKm * 1000), reference = haversine(a.position, b.position, radiusKm * 1000)
    worst = Math.max(worst, Math.abs(metres - reference)); pairs++
  }
}
check('great-circle distances against a haversine', worst < 0.01, `${pairs} pairs, largest difference ${(worst * 1000).toFixed(3)} mm`)

// 3. Rotation models and positions.
for (const [bodyId, features] of featuresByBody) {
  const id = pckIdForBody(bodyId)
  check(`${bodyId}: PCK rotation model`, id !== undefined && models.evaluate(id, 0) !== null, `NAIF ${id}`)
  check(`${bodyId}: ${features.length} feature positions in range`, features.every(({ position: [lon, lat] }) => lon >= -180 && lon <= 360 && lat >= -90 && lat <= 90))
}

// 4. Triaxial bodies: the pack's a, b and c equal the pinned PCK's BODYnnn_RADII, and every vertex of the night the map
// draws (orbcraft's nightHemisphere on triaxialEllipsoid) sees the Sun at an altitude of 0, computed here
// independently from the gradient of x²/a² + y²/b² + z²/c² at the point, for Sun directions round the sky.
const radii = await loadPckRadii(pck.buffer.slice(pck.byteOffset, pck.byteOffset + pck.byteLength))
const unit = ([lon, lat]) => { const l = lon * Math.PI / 180, p = lat * Math.PI / 180; return [Math.cos(p) * Math.cos(l), Math.cos(p) * Math.sin(l), Math.sin(p)] }
for (const entity of pack.entities.filter(entity => typeof entity.attributes?.ellipsoidRadiusA === 'number')) {
  const { ellipsoidRadiusA: a, ellipsoidRadiusB: b, ellipsoidRadiusC: c, gazetteerLatitude: latitude } = entity.attributes
  const pckId = pckIdForBody(entity.id)
  check(`${entity.id}: a, b, c are BODY${pckId}_RADII`, JSON.stringify(radii.get(pckId)?.radiiKm) === JSON.stringify([a, b, c]), `${a} ${b} ${c} km, ${latitude}`)
  const body = triaxialEllipsoid({ a: a * 1000, b: b * 1000, c: c * 1000, latitude })
  let worstAltitude = 0
  for (let i = 0; i < 24; i++) {
    const sun = [i * 37 % 360 - 180, (i * 23 % 170) - 85]
    for (const vertex of nightHemisphere(sun, { body }).coordinates[0]) {
      const point = latitude === 'planetocentric' ? unit(vertex).map((u, k, v) => u / Math.hypot(v[0] / a, v[1] / b, v[2] / c)) : null
      // Planetocentric: the surface point on the ray; the normal is the gradient there. Planetographic: the coordinates are the normal.
      const n = point ? [point[0] / a / a, point[1] / b / b, point[2] / c / c] : unit(vertex)
      const s = unit(sun), dot = (n[0] * s[0] + n[1] * s[1] + n[2] * s[2]) / Math.hypot(...n)
      worstAltitude = Math.max(worstAltitude, Math.abs(Math.asin(dot)) * 180 / Math.PI)
    }
  }
  check(`${entity.id}: the triaxial night's edge has the Sun on the horizon`, worstAltitude < 1e-9, `largest |altitude| ${worstAltitude.toExponential(1)}° over 24 Sun directions`)
}

// 5. The library's presets against the pinned kernel.
const pinned = JSON.parse(await readFile(new URL('../../src/data/pck00011.source.json', import.meta.url), 'utf8'))
check('orbcraft presets name the pinned pck00011', PCK00011.sha256 === pinned.sha256 && PCK00011.url === pinned.url, PCK00011.sha256.slice(0, 12))
const presets = bodyPresets()
const differing = presets.filter(preset => { const own = radii.get(preset.naif)?.radiiKm; return !own || own.some((km, i) => Math.abs(km * 1000 - preset.radii[i]) > 1e-12 * preset.radii[i]) })
check(`orbcraft presets: ${presets.length} bodies have the radii of the pinned kernel`, presets.length > 0 && differing.length === 0, differing.map(preset => `${preset.id} (NAIF ${preset.naif})`).join(', '))

if (failures) { console.error(`${failures} surface map check(s) failed`); process.exit(1) }
console.log('surface map checks OK')
