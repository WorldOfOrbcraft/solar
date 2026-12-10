// Independent check of orbcraft 0.15.4's triaxial night against the site's subsolar points (from the
// surface map, planetocentric: the direction of the Sun, SPICE INTERCEPT) and the radii of the pinned
// pck00011 read from the kernel itself. Not adopted in the map: the pack carries no a, b, c claims.
// Usage: node triaxial-check.mjs '<json line from triaxial-subsolar.mjs>' ...
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { nightHemisphere, terminator, solarAltitude, triaxialEllipsoid } from '@dajiaohuang/orbcraft/guides'
const kernel = readFileSync('src/data/pck00011.tpc')
const evidence = JSON.parse(readFileSync('src/data/pck00011.source.json', 'utf8'))
if (createHash('sha256').update(kernel).digest('hex') !== evidence.sha256) throw new Error('PCK checksum')
const text = kernel.toString('utf8')
const radii = id => { const m = new RegExp(`BODY${id}_RADII\\s*=\\s*\\(([^)]*)\\)`).exec(text); return m[1].trim().split(/\s+/).map(Number) }
const R = Math.PI / 180, D = 180 / Math.PI
const unit = ([lon, lat]) => [Math.cos(lat * R) * Math.cos(lon * R), Math.cos(lat * R) * Math.sin(lon * R), Math.sin(lat * R)]
const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2]
const norm = v => { const l = Math.hypot(...v); return v.map(x => x / l) }
// Independent: the surface point along the planetocentric direction, its outward normal from the gradient.
const altitudeAt = ([a, b, c], position, s) => { const u = unit(position); const k = 1 / Math.sqrt(u[0] ** 2 / a ** 2 + u[1] ** 2 / b ** 2 + u[2] ** 2 / c ** 2); const p = u.map(x => x * k); const n = norm([p[0] / a ** 2, p[1] / b ** 2, p[2] / c ** 2]); return Math.asin(dot(n, s)) * D }
const sep = (p, q) => Math.acos(Math.max(-1, Math.min(1, dot(unit(p), unit(q))))) * D
for (const line of process.argv.slice(2)) {
  const { body, jd, lon, lat } = JSON.parse(line)
  const id = Number(body.split(':')[1]); const abc = radii(id); const s = unit([Number(lon), Number(lat)])
  const shape = triaxialEllipsoid({ a: abc[0] * 1000, b: abc[1] * 1000, c: abc[2] * 1000, latitude: 'planetocentric' })
  const subsolar = [Number(lon), Number(lat)]
  const line3 = terminator(subsolar, { body: shape }).coordinates
  const night = nightHemisphere(subsolar, { body: shape }).coordinates[0]
  let worstAlt = 0, worstPlane = 0, worstOff = 0, worstLib = 0
  for (const v of [...line3, ...night]) {
    worstAlt = Math.max(worstAlt, Math.abs(altitudeAt(abc, v, s)))
    const u = unit(v); worstPlane = Math.max(worstPlane, Math.abs(u[0] * s[0] / abc[0] ** 2 + u[1] * s[1] / abc[1] ** 2 + u[2] * s[2] / abc[2] ** 2) / Math.hypot(s[0] / abc[0] ** 2, s[1] / abc[1] ** 2, s[2] / abc[2] ** 2))
    worstLib = Math.max(worstLib, Math.abs(solarAltitude(subsolar, v, shape) - altitudeAt(abc, v, s)))
  }
  // How far the triaxial terminator stands from the sphere's: the great circle 90° from the subsolar point.
  for (const v of line3) worstOff = Math.max(worstOff, Math.abs(90 - sep(v, subsolar)))
  const mean = Math.cbrt(abc[0] * abc[1] * abc[2])
  console.log(`${body} jd ${jd} subsolar ${lon}, ${lat} · radii ${abc.join(' × ')} km · ${line3.length} vertices: |altitude| ≤ ${worstAlt.toExponential(1)}° (independent, gradient), conjugate plane ≤ ${worstPlane.toExponential(1)}, solarAltitude vs independent ≤ ${worstLib.toExponential(1)}° · off the sphere's terminator up to ${worstOff.toFixed(2)}° (${(worstOff * R * mean).toFixed(1)} km)`)
}
