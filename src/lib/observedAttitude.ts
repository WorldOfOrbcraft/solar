// Where the Sun stands over a globe in the 3D Explorer, and how the globe is turned in the scene. Pure arithmetic, no
// three.js, so that the frame conventions can be tested on their own (tests/observed-light.test.ts,
// tests/handedness-3d.test.ts).
//
// Frames, all right-handed:
// - Solar ECLIPJ2000: the position resolver's frame (kernelPool.toEcliptic, IAU 1976 obliquity), AU.
// - J2000 equatorial: the frame of the pinned text PCK (pck00011); `j2000ToBodyFixed` is row-major, body = M · j2000.
// - IAU body-fixed: x toward 0° E on the equator, y toward 90° E, z the IAU north pole (planetocentric, east positive).
// - Orbcraft globe-local (PlanetObject, `unitPosition`): X toward 90° E, Y north, Z toward 0° E. Local = (y, z, x) of
//   IAU body-fixed, a cyclic permutation and so a proper rotation.
// - Scene (sceneFrame3d): (x, y, z) of ECLIPJ2000 drawn as three.js (x, z, −y), a proper rotation.
// Every link is a rotation, so a globe is turned by their exact composition, scene ∘ ECLIPJ2000 ← J2000 ← body-fixed ←
// local: its pole, prime meridian, subsolar point and the view from any camera are those of the real body (up to the
// PCK model), and the image is never mirrored (see docs/observed-light.md).
import { eclipticToEquatorial, equatorialToEcliptic } from '@dajiaohuang/orbcraft/geodesy/obliquity'
import { eclipticFromScene, sceneFromEcliptic } from './sceneFrame3d.ts'

export type Vec3 = readonly [number, number, number]
/** Quaternion x, y, z, w (three.js order). */
export type Quat = readonly [number, number, number, number]

export { eclipticFromScene, sceneFromEcliptic }

/** IAU body-fixed vector to Orbcraft globe-local coordinates. */
export function localFromBodyFixed([x, y, z]: Vec3): Vec3 { return [y, z, x] }
/** Orbcraft globe-local vector to IAU body-fixed coordinates. */
export function bodyFixedFromLocal([x, y, z]: Vec3): Vec3 { return [z, x, y] }

const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const length = (a: Vec3) => Math.hypot(a[0], a[1], a[2])
function unit(a: Vec3): Vec3 | null {
  const l = length(a)
  return l > 0 && Number.isFinite(l) ? [a[0] / l, a[1] / l, a[2] / l] : null
}
function apply(m: readonly number[], [x, y, z]: Vec3): Vec3 {
  return [m[0] * x + m[1] * y + m[2] * z, m[3] * x + m[4] * y + m[5] * z, m[6] * x + m[7] * y + m[8] * z]
}
function applyTransposed(m: readonly number[], [x, y, z]: Vec3): Vec3 {
  return [m[0] * x + m[3] * y + m[6] * z, m[1] * x + m[4] * y + m[7] * z, m[2] * x + m[5] * y + m[8] * z]
}

/** ECLIPJ2000 vector into IAU body-fixed coordinates through the PCK rotation. */
export function bodyFixedFromEcliptic(vector: Vec3, j2000ToBodyFixed: readonly number[]): Vec3 {
  return apply(j2000ToBodyFixed, eclipticToEquatorial(vector))
}
/** IAU body-fixed vector into ECLIPJ2000. */
export function eclipticFromBodyFixed(vector: Vec3, j2000ToBodyFixed: readonly number[]): Vec3 {
  return equatorialToEcliptic(applyTransposed(j2000ToBodyFixed, vector))
}

/** Planetocentric east longitude in (−180, 180] and latitude, degrees, of an IAU body-fixed direction. */
export function lonLatOf([x, y, z]: Vec3): [number, number] {
  const l = Math.hypot(x, y, z)
  const lon = Math.atan2(y, x) * 180 / Math.PI
  return [lon === -180 ? 180 : lon, Math.asin(Math.max(-1, Math.min(1, z / l))) * 180 / Math.PI]
}

/** IAU body-fixed vector into the scene (an exact rotation). */
export function sceneFromBodyFixed(vector: Vec3, j2000ToBodyFixed: readonly number[]): Vec3 {
  return sceneFromEcliptic(eclipticFromBodyFixed(vector, j2000ToBodyFixed))
}

/** Row-major matrix whose columns are a, b, c. */
function fromColumns(a: Vec3, b: Vec3, c: Vec3): number[] {
  return [a[0], b[0], c[0], a[1], b[1], c[1], a[2], b[2], c[2]]
}

/** Quaternion (x, y, z, w) of a row-major proper rotation matrix. */
export function quaternionFromMatrix(m: readonly number[]): Quat {
  const [m11, m12, m13, m21, m22, m23, m31, m32, m33] = m
  const trace = m11 + m22 + m33
  if (trace > 0) {
    const s = 0.5 / Math.sqrt(trace + 1)
    return [(m32 - m23) * s, (m13 - m31) * s, (m21 - m12) * s, 0.25 / s]
  }
  if (m11 > m22 && m11 > m33) {
    const s = 2 * Math.sqrt(1 + m11 - m22 - m33)
    return [0.25 * s, (m12 + m21) / s, (m13 + m31) / s, (m32 - m23) / s]
  }
  if (m22 > m33) {
    const s = 2 * Math.sqrt(1 + m22 - m11 - m33)
    return [(m12 + m21) / s, 0.25 * s, (m23 + m32) / s, (m13 - m31) / s]
  }
  const s = 2 * Math.sqrt(1 + m33 - m11 - m22)
  return [(m13 + m31) / s, (m23 + m32) / s, 0.25 * s, (m21 - m12) / s]
}

export type GlobeAttitude = {
  /**
   * 'iau': the pinned PCK gives the body's pole and prime meridian at this epoch; the subsolar point and the globe's
   * turn are exact up to the PCK model. 'sun-only': no orientation model for this body or epoch; the light comes
   * from the real Sun direction but the globe keeps its untilted frame (north = ecliptic north, 0° E toward the
   * scene's +Z), so where on its surface the Sun stands is not known and is not claimed.
   */
  attitude: 'iau' | 'sun-only'
  /** Unit direction toward the Sun in globe-local coordinates (PlanetObject.setLightDirection). */
  lightLocal: Vec3
  /** Globe-local → scene rotation (identity for 'sun-only'). */
  quaternion: Quat
  /** Subsolar point, planetocentric east longitude and latitude in degrees; null for 'sun-only'. */
  subsolar: [number, number] | null
}

export const IDENTITY_QUATERNION: Quat = [0, 0, 0, 1]

/** IAU body-fixed → scene turn: x on the scene image of 0° E, y of 90° E, z of the IAU north pole. Null if degenerate. */
export function bodyFixedOrientation(j2000ToBodyFixed: readonly number[]): Quat | null {
  const x = unit(sceneFromBodyFixed([1, 0, 0], j2000ToBodyFixed)), y = unit(sceneFromBodyFixed([0, 1, 0], j2000ToBodyFixed))
  const z = x && y && unit(cross(x, y))
  return z ? quaternionFromMatrix(fromColumns(x, unit(cross(z, x))!, z)) : null
}

/**
 * Globe-local → scene turn from the PCK: the exact composition of the frames, local X (90° E), Y (north) and Z (0° E)
 * onto their scene images. Null if the rotation is degenerate.
 */
export function globeOrientation(j2000ToBodyFixed: readonly number[]): Quat | null {
  const east = unit(sceneFromBodyFixed(bodyFixedFromLocal([1, 0, 0]), j2000ToBodyFixed))
  const north = unit(sceneFromBodyFixed(bodyFixedFromLocal([0, 1, 0]), j2000ToBodyFixed))
  const prime = east && north && unit(cross(east, north))
  return prime ? quaternionFromMatrix(fromColumns(east, unit(cross(prime, east))!, prime)) : null
}

/** Unit scene direction of the IAU north pole, or null. */
export function scenePole(j2000ToBodyFixed: readonly number[]): Vec3 | null {
  return unit(sceneFromBodyFixed([0, 0, 1], j2000ToBodyFixed))
}

/**
 * The light and turn of one globe. `sunFromBodyEcliptic` is Sun minus body in ECLIPJ2000 (any length unit);
 * `j2000ToBodyFixed` is the PCK rotation at the same epoch, or null when there is none.
 * Returns null when the Sun direction is undefined (zero or non-finite).
 */
export function globeAttitude(sunFromBodyEcliptic: Vec3, j2000ToBodyFixed: readonly number[] | null): GlobeAttitude | null {
  const sunEcliptic = unit(sunFromBodyEcliptic)
  if (!sunEcliptic) return null
  const sunOnly: GlobeAttitude = { attitude: 'sun-only', lightLocal: sceneFromEcliptic(sunEcliptic), quaternion: IDENTITY_QUATERNION, subsolar: null }
  if (!j2000ToBodyFixed) return sunOnly
  const sunBody = unit(bodyFixedFromEcliptic(sunEcliptic, j2000ToBodyFixed))
  const quaternion = globeOrientation(j2000ToBodyFixed)
  if (!sunBody || !quaternion) return sunOnly
  return { attitude: 'iau', lightLocal: localFromBodyFixed(sunBody), quaternion, subsolar: lonLatOf(sunBody) }
}

/** Rotate a vector by a quaternion (x, y, z, w). */
export function rotateByQuaternion([x, y, z]: Vec3, [qx, qy, qz, qw]: Quat): Vec3 {
  const ix = qw * x + qy * z - qz * y, iy = qw * y + qz * x - qx * z, iz = qw * z + qx * y - qy * x, iw = -qx * x - qy * y - qz * z
  return [ix * qw + iw * -qx + iy * -qz - iz * -qy, iy * qw + iw * -qy + iz * -qx - ix * -qz, iz * qw + iw * -qz + ix * -qy - iy * -qx]
}

// Mesh resolution of a globe from its size on screen. The sphere's silhouette deviates from a circle by the sagitta
// of one segment, r(1 − cos(π/N)) ≈ r π² / (2N²) for a radius r in device pixels; N ≥ π √r keeps it within half a
// pixel. Segments rise in powers of two from the quality tier's own count (small globes and markers stay as cheap as
// before) up to the tier's ceiling, and fall only once the globe has shrunk to well under the next tier, so a slow
// zoom rebuilds the sphere once per doubling and never every frame.
const SEGMENT_CEILING = { auto: 128, balanced: 256, max: 384 } as const
export type GlobeQuality = keyof typeof SEGMENT_CEILING

export function segmentsForDiameter(diameterPixels: number, baseSegments: number, quality: GlobeQuality) {
  const ceiling = Math.max(baseSegments, SEGMENT_CEILING[quality])
  if (!(diameterPixels > 0)) return baseSegments
  const needed = Math.PI * Math.sqrt(diameterPixels / 2)
  let segments = baseSegments
  while (segments < needed && segments < ceiling) segments *= 2
  return Math.min(segments, ceiling)
}

/** The next mesh resolution from the current one: up at once, down only after the globe halves again. */
export function nextGlobeSegments(current: number, diameterPixels: number, baseSegments: number, quality: GlobeQuality) {
  const wanted = segmentsForDiameter(diameterPixels, baseSegments, quality)
  if (wanted >= current) return wanted
  const generous = segmentsForDiameter(diameterPixels * 2, baseSegments, quality)
  return generous < current ? generous : current
}

export type GlobePhotometry = 'map' | 'solar'
/**
 * Lit by the Sun only where both the Sun direction and a measured surface image exist. A globe without one is an
 * orbit marker in the body's catalog colour and stays evenly bright on every side, so it is never lost on its night
 * side; without a Sun direction every globe falls back to the evenly lit map.
 */
export function globePhotometry(hasSun: boolean, hasImage: boolean): GlobePhotometry {
  return hasSun && hasImage ? 'solar' : 'map'
}
