// Eclipse shadows on the 2D surface map (src/features/reference/SurfaceShadow.tsx): the geometric umbra, antumbra and
// penumbra that other bodies cast on the mapped body at one UTC instant. Pure: no DOM, no ephemeris store. The browser
// side (src/lib/surfaceShadowSource.ts) supplies body-fixed positions from Solar's SPK resolver and the pinned PCK, the
// same states and attitude the 3D globes take; this file only places them and reads the library's shadow model.
//
// What is reused, not re-derived:
// - the uncovered fraction of the solar disc is Orbcraft's `eclipseVisibility` on a field from `createEclipseField`,
//   the same pair the 3D globes' shader uses (src/lib/observedShadow.ts);
// - total / annular / partial / none at one point is Solar's own `sphericalOccultation` (docs/occultation-geometry.md);
// - surface points and normals come from Orbcraft's `triaxialEllipsoid`, in the map's own latitude convention;
// - pixels go through the map's own projection: Orbcraft's map grid (`mapPixelGrid`, the closed form of d3's own
//   inverse, checked against `projection.invert` and falling back to it) holds the direction under every pixel while
//   the map stays put, and `eclipseMapPass` reads the field over it behind a conservative cone test that skips pixels
//   no shadow can reach (docs/surface-shadow.md, Orbcraft docs/eclipse-map.md). A bare inverse is still accepted: it
//   is called per pixel, as before (the reference path).
//
// Units: km for positions and radii, body-fixed axes (x 0° E, y 90° E, z north), east-positive degrees.
import { createEclipseField, eclipseVisibility, type EclipseField } from '@dajiaohuang/orbcraft/gpu/planet-discs'
import { eclipseCones, eclipseMapPass, eclipseMapPoint, mapGridFromInvert, type EclipseCone, type EclipseMapScratch, type MapPixelGrid } from '@dajiaohuang/orbcraft/gpu/eclipse-map'
import { triaxialEllipsoid, type TriaxialEllipsoid } from '@dajiaohuang/orbcraft/guides'
import { WGS84 } from '@dajiaohuang/orbcraft/geodesy'
import { sphericalOccultation } from '../engine/events/sphericalOccultation.ts'

export type Vec3 = readonly [number, number, number]

/** One shadow-casting body at the instant: centre relative to the mapped body's centre, body-fixed km. */
export type ShadowCaster = { id: string; positionKm: Vec3; radiusKm: number }

/** Everything the map's shadows are drawn from; built by surfaceShadowSource.ts from the site's ephemerides. */
export type ShadowGeometry = {
  /** UTC Julian day of the states. */
  epochUtcJd: number
  receiverId: string
  /** Radius the 3D globe uses for this body (observedGlobeRadius), km: the unit of the eclipse field. */
  receiverRadiusKm: number
  /** The Sun's centre relative to the body, body-fixed km, and its radius. */
  sunKm: Vec3
  sunRadiusKm: number
  casters: readonly ShadowCaster[]
  /** Where the states came from: the JPL SPK kernels, or Solar's segmented fit of them. */
  source: 'jpl-spk' | 'segmented'
  /** Whether the Sun and casters are at their light-time retarded states (surfaceShadowSource does this); false for
   * instantaneous geometric states, which put the Moon's shadow on Earth about 30 km off. */
  lightTime: boolean
}

/** A pixel with less than a millionth of the disc covered is drawn as unshaded: Float32 rounding at the cone's edge. */
export const SHADE_THRESHOLD = 1 - 1e-6

/** The surface the map's coordinates refer to. */
export type ShadowShape = { kind: 'sphere' | 'wgs84' | 'triaxial'; body: TriaxialEllipsoid }

/**
 * The map's surface: Earth's map is drawn in WGS 84 geodetic coordinates (the surface pack's datum), a body with a cited
 * triaxial ellipsoid in that ellipsoid's latitude kind, every other body as the sphere of its cited mean radius.
 */
export function shadowShape(bodyId: string, sphereKm: number, ellipsoid?: { a: number; b: number; c: number; latitude: 'planetocentric' | 'planetographic' } | null): ShadowShape {
  if (ellipsoid) return { kind: 'triaxial', body: triaxialEllipsoid({ a: ellipsoid.a * 1000, b: ellipsoid.b * 1000, c: ellipsoid.c * 1000, latitude: ellipsoid.latitude }) }
  if (bodyId === 'earth') return { kind: 'wgs84', body: triaxialEllipsoid({ a: WGS84.a, b: WGS84.a, c: WGS84.a * (1 - WGS84.f), latitude: 'planetographic' }) }
  const m = sphereKm * 1000
  return { kind: 'sphere', body: triaxialEllipsoid({ a: m, b: m, c: m, latitude: 'planetocentric' }) }
}

/** Orbcraft's culling cone of one caster (penumbra widened 2 %), with the caster's id. */
type Cone = EclipseCone & { id: string }

export type PreparedShadow = {
  geometry: ShadowGeometry
  shape: ShadowShape
  /** Undefined when no candidate can shade any part of the body (no eclipse at this instant). */
  field: EclipseField | undefined
  cones: readonly Cone[]
  /** sin of the Sun's angular radius at the body's distance: the horizon allowance for 'sunlit'. */
  sunSine: number
}

const sub = (a: Vec3, b: Vec3): [number, number, number] => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const norm = (a: Vec3) => Math.hypot(a[0], a[1], a[2])

/** Builds the field and the culling cones once per instant. Throws on non-finite input. */
export function prepareShadow(geometry: ShadowGeometry, shape: ShadowShape): PreparedShadow {
  const { receiverRadiusKm: radius, sunKm, sunRadiusKm } = geometry
  if (!(radius > 0) || !sunKm.every(Number.isFinite) || !(sunRadiusKm > 0)) throw new RangeError('Invalid shadow geometry')
  const sunDistance = norm(sunKm)
  const casters = geometry.casters.filter(caster => caster.radiusKm > 0 && caster.positionKm.every(Number.isFinite))
  const field = sunDistance > sunRadiusKm + radius
    ? createEclipseField(radius, { x: sunKm[0], y: sunKm[1], z: sunKm[2], radius: sunRadiusKm },
      casters.map(caster => ({ x: caster.positionKm[0], y: caster.positionKm[1], z: caster.positionKm[2], radius: caster.radiusKm })))
    : undefined
  const cones: Cone[] = eclipseCones({ x: sunKm[0], y: sunKm[1], z: sunKm[2], radius: sunRadiusKm },
    casters.map(caster => ({ x: caster.positionKm[0], y: caster.positionKm[1], z: caster.positionKm[2], radius: caster.radiusKm })))
    .map(cone => ({ ...cone, id: casters[cone.index].id }))
  return { geometry, shape, field, cones, sunSine: sunRadiusKm / sunDistance }
}

export type ShadowContact = { id: string; classification: 'none' | 'partial' | 'annular' | 'total'; separationDeg: number; casterRadiusDeg: number; sunRadiusDeg: number }

export type ShadowReading = {
  longitude: number
  latitude: number
  /** The Sun's centre above the local horizon (the surface normal), degrees, without refraction. */
  sunAltitudeDeg: number
  /** Uncovered fraction of the solar disc (Orbcraft's display model, uniform disc), or null when the whole disc has set. */
  visibility: number | null
  /** Deepest contact among the casters: what an observer there would call the eclipse. */
  kind: 'night' | 'none' | 'partial' | 'annular' | 'total'
  contacts: ShadowContact[]
}

const KIND_ORDER = { none: 0, partial: 1, annular: 2, total: 3 } as const
const DEG = 180 / Math.PI

function surfaceKm(shape: ShadowShape, longitude: number, latitude: number): [number, number, number] {
  const p = shape.body.surfacePoint([longitude, latitude])
  return [p[0] / 1000, p[1] / 1000, p[2] / 1000]
}

/** The probe: visibility of the solar disc and each caster's contact at one map position. */
export function shadowAt(prepared: PreparedShadow, longitude: number, latitude: number): ShadowReading | null {
  if (!Number.isFinite(longitude) || !Number.isFinite(latitude) || Math.abs(latitude) > 90) return null
  const lon = ((longitude + 180) % 360 + 360) % 360 - 180
  const { geometry, shape, field } = prepared
  const x = surfaceKm(shape, lon, latitude)
  const normal = shape.body.normal([lon, latitude])
  const toSun = sub(geometry.sunKm, x)
  const sunAltitudeDeg = Math.asin(Math.max(-1, Math.min(1, dot(normal, toSun) / norm(toSun)))) * DEG
  const set = dot(normal, toSun) / norm(toSun) < -prepared.sunSine
  const contacts: ShadowContact[] = []
  let kind: ShadowReading['kind'] = set ? 'night' : 'none'
  for (const caster of geometry.casters) {
    try {
      const result = sphericalOccultation({ positionKm: sub(caster.positionKm, x), radiusKm: caster.radiusKm }, { positionKm: toSun, radiusKm: geometry.sunRadiusKm })
      const classification = result.classification as ShadowContact['classification']
      contacts.push({ id: caster.id, classification, separationDeg: result.separationRadians * DEG,
        casterRadiusDeg: result.foregroundAngularRadiusRadians * DEG, sunRadiusDeg: result.backgroundAngularRadiusRadians * DEG })
      if (!set && KIND_ORDER[classification] > KIND_ORDER[kind as keyof typeof KIND_ORDER]) kind = classification
    } catch {
      // Behind the Sun or the body, or overlapping the observer: no shadow from this caster here.
    }
  }
  const radius = geometry.receiverRadiusKm
  const visibility = set ? null : field ? eclipseVisibility(field, x[0] / radius, x[1] / radius, x[2] / radius) : 1
  return { longitude: lon === -180 ? 180 : lon, latitude, sunAltitudeDeg, visibility, kind, contacts }
}

export type ShadowRasterStats = {
  /** Pixels on the body (the inverse answered). */
  pixels: number
  /** Pixels the cone test let through to the shadow model. */
  evaluated: number
  /** Pixels with any part of the solar disc covered (visibility < 1, Sun up). */
  shaded: number
  /** Pixels inside the umbra (total) or antumbra (annular). */
  central: number
  /** Lowest visibility drawn, 1 when nothing is shaded. */
  minimum: number
}

export type ShadowRasterScratch = { pass: EclipseMapScratch; central: Uint8Array }

/** A map's inverse at each device pixel centre: the map's own `projection.invert` (CSS pixels → [longitude, latitude],
 * null or non-finite where the map shows nothing), or Orbcraft's grid of it (`mapPixelGrid`). */
export type ShadowPixels = ((pixel: [number, number]) => readonly [number, number] | null | undefined) | MapPixelGrid

/**
 * Fills `out` (device pixels, `ratio` per CSS pixel) with the shadow at each pixel centre. `pixels` is the map's own
 * inverse or Orbcraft's grid of it at this size and ratio; the caller still clips to the outline. Pixels at night (the
 * whole solar disc below the horizon) stay clear: the map's night layer shows them.
 * The penumbra is shaded by the covered fraction, with contours at 25, 50 and 75 % covered; its outer edge and the
 * umbra/antumbra edge are outlined.
 */
export function rasterizeShadow(prepared: PreparedShadow, out: { width: number; height: number; data: Uint8ClampedArray | Uint8Array }, ratio: number,
  pixels: ShadowPixels, scratch?: ShadowRasterScratch): ShadowRasterStats & { scratch: ShadowRasterScratch } {
  const { width: w, height: h, data } = out
  const n = w * h
  if (data.length < n * 4 || !(ratio > 0)) throw new RangeError('Mismatched raster sizes')
  const grid = typeof pixels === 'function' ? mapGridFromInvert(pixels, { width: w, height: h, ratio }) : pixels
  if (grid.width !== w || grid.height !== h || grid.ratio !== ratio) throw new RangeError('The grid is not this raster\'s')
  const { field, cones, shape, geometry } = prepared
  const central = scratch && scratch.central.length === n ? scratch.central : new Uint8Array(n)
  central.fill(0)
  if (!field) {
    // No eclipse at this instant: nothing to shade.
    data.fill(0, 0, n * 4)
    const pass = scratch?.pass ?? { visibility: new Float32Array(n), core: new Uint8Array(n) }
    return { pixels: grid.count, evaluated: 0, shaded: 0, central: 0, minimum: 1, scratch: { pass, central } }
  }
  const sun = geometry.sunKm
  const result = eclipseMapPass(field, grid, shape.body, { receiverRadius: geometry.receiverRadiusKm, unitMetres: 1000, threshold: SHADE_THRESHOLD,
    light: { x: sun[0], y: sun[1], z: sun[2], radius: geometry.sunRadiusKm }, cones }, scratch?.pass)
  const vis = result.scratch.visibility, core = result.scratch.core
  const stats: ShadowRasterStats = { pixels: result.pixels, evaluated: result.evaluated, shaded: result.shaded, central: 0, minimum: result.minimum }
  // Inside a widened umbra or antumbra cone and shaded: what an observer there would call it (Solar's occultation).
  if (result.cores) for (let i = 0; i < n; i++) {
    if (!core[i]) continue
    const reading = classifyAt(prepared, eclipseMapPoint(grid, shape.body, i, 1000)!)
    if (reading === 'total' || reading === 'annular') { central[i] = reading === 'total' ? 2 : 1; stats.central++ }
  }
  paintShadow(vis, central, w, h, data)
  return { ...stats, scratch: { pass: result.scratch, central } }
}

const band = (v: number) => Math.min(3, Math.floor((1 - v) * 4))

/** Shade by covered fraction; outline the penumbra's outer edge and the central zone's edge; contours at the quarters. */
function paintShadow(vis: Float32Array, central: Uint8Array, w: number, h: number, data: Uint8ClampedArray | Uint8Array) {
  const n = w * h
  // A neighbour counts as outside the penumbra when it is sunlit and unshaded or at night; off the map it does not.
  const clear = (j: number) => vis[j] >= SHADE_THRESHOLD || vis[j] === -2
  const shaded = (j: number) => vis[j] >= 0 && vis[j] < SHADE_THRESHOLD
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, o = i * 4
    const v = vis[i]
    if (!(v >= 0) || v >= SHADE_THRESHOLD) { data[o] = data[o + 1] = data[o + 2] = data[o + 3] = 0; continue }
    const left = x > 0 ? i - 1 : -1, right = x < w - 1 ? i + 1 : -1, up = i - w, down = i + w
    const penumbraEdge = (left >= 0 && clear(left)) || (right >= 0 && clear(right)) || (up >= 0 && clear(up)) || (down < n && clear(down))
    const c = central[i]
    const centralEdge = c > 0 && ((left >= 0 && central[left] === 0 && vis[left] >= 0) || (right >= 0 && central[right] === 0 && vis[right] >= 0)
      || (up >= 0 && central[up] === 0 && vis[up] >= 0) || (down < n && central[down] === 0 && vis[down] >= 0))
    // Obscuration contours at a quarter, half and three quarters of the disc covered.
    const b = band(v)
    const contour = (right >= 0 && shaded(right) && band(vis[right]) !== b) || (down < n && shaded(down) && band(vis[down]) !== b)
    if (centralEdge) { data[o] = 255; data[o + 1] = c === 2 ? 96 : 170; data[o + 2] = 64; data[o + 3] = 240 }
    else if (penumbraEdge) { data[o] = 255; data[o + 1] = 207; data[o + 2] = 90; data[o + 3] = 200 }
    else if (contour) { data[o] = 255; data[o + 1] = 207; data[o + 2] = 90; data[o + 3] = 120 }
    // Shade grows faster than the covered fraction, so that the deep penumbra reads on a bright image.
    else { data[o] = 4; data[o + 1] = 6; data[o + 2] = 16; data[o + 3] = Math.round(255 * (0.14 + 0.8 * Math.pow(1 - v, 0.6))) }
  }
}

function classifyAt(prepared: PreparedShadow, x: Vec3): 'none' | 'partial' | 'annular' | 'total' {
  const { geometry } = prepared
  const toSun = sub(geometry.sunKm, x)
  let kind: ShadowContact['classification'] = 'none'
  for (const caster of geometry.casters) {
    try {
      const result = sphericalOccultation({ positionKm: sub(caster.positionKm, x), radiusKm: caster.radiusKm }, { positionKm: toSun, radiusKm: geometry.sunRadiusKm })
      const classification = result.classification as ShadowContact['classification']
      if (KIND_ORDER[classification] > KIND_ORDER[kind]) kind = classification
    } catch { /* not in front of the Sun from here */ }
  }
  return kind
}

/**
 * Where the axis of a caster's shadow (the line from the Sun's centre through the caster's) meets the map's surface,
 * nearest the caster: [longitude, latitude] in the map's convention, or null when the axis misses the body. Used by
 * the probe and the tests to compare against published central lines.
 */
export function shadowAxisPoint(prepared: PreparedShadow, casterId: string): [number, number] | null {
  const cone = prepared.cones.find(item => item.id === casterId)
  if (!cone) return null
  const body = prepared.shape.body
  // Scale to the unit sphere along the ellipsoid's axes, intersect the line, scale back.
  const s: Vec3 = [body.a / 1000, body.b / 1000, body.c / 1000]
  const o: Vec3 = [cone.c[0] / s[0], cone.c[1] / s[1], cone.c[2] / s[2]]
  const d: Vec3 = [cone.u[0] / s[0], cone.u[1] / s[1], cone.u[2] / s[2]]
  const a = dot(d, d), b = 2 * dot(o, d), c = dot(o, o) - 1
  const disc = b * b - 4 * a * c
  if (disc < 0) return null
  const t = (-b - Math.sqrt(disc)) / (2 * a)
  if (!(t > 0)) return null
  const hit: [number, number, number] = [(cone.c[0] + t * cone.u[0]) * 1000, (cone.c[1] + t * cone.u[1]) * 1000, (cone.c[2] + t * cone.u[2]) * 1000]
  return body.position(hit) as [number, number]
}

/** Turns a J2000 equatorial vector into the body-fixed frame of a row-major J2000 → body-fixed matrix (as subsolar.ts). */
export function bodyFixedFromEquatorial(v: Vec3, j2000ToBodyFixed: readonly number[]): [number, number, number] {
  const m = j2000ToBodyFixed
  return [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]]
}
