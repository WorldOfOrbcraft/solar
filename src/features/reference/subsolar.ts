import { fromUnitVector } from '@dajiaohuang/orbcraft'
// The subsolar point of a body: the direction from the body to the Sun, turned from the
// ECLIPJ2000 frame of the position resolver into the J2000 equatorial frame and then into
// the body-fixed frame of the pinned text PCK (IAU rotation model). Returns planetocentric
// east longitude and latitude in degrees. No light time or aberration: over the Sun's
// light time the direction from a planet to the Sun turns by far less than the 0.1° a map
// can show.
const OBLIQUITY = 84381.448 / 3600 * Math.PI / 180

export type Vec3 = readonly [number, number, number]

/** ECLIPJ2000 → J2000 equatorial (the inverse of kernelPool's toEcliptic). */
export function eclipticToEquatorial([x, y, z]: Vec3): Vec3 {
  const c = Math.cos(OBLIQUITY), s = Math.sin(OBLIQUITY)
  return [x, c * y - s * z, s * y + c * z]
}

/** `j2000ToBodyFixed` is row-major; body-fixed vector = matrix · J2000 vector. */
export function subsolarPoint(sunFromBodyEcliptic: Vec3, j2000ToBodyFixed: readonly number[]): [number, number] | null {
  const [x, y, z] = eclipticToEquatorial(sunFromBodyEcliptic)
  const m = j2000ToBodyFixed
  const bx = m[0] * x + m[1] * y + m[2] * z
  const by = m[3] * x + m[4] * y + m[5] * z
  const bz = m[6] * x + m[7] * y + m[8] * z
  if (!(Math.hypot(bx, by, bz) > 0)) return null
  // Planetocentric east longitude in (-180, 180] and latitude; the library's form takes any length.
  return fromUnitVector([bx, by, bz])
}

/** NAIF ids of the body-fixed models in pck00011 for the bodies that have IAU features here. */
const PCK_IDS: Record<string, number> = {
  mercury: 199, venus: 299, earth: 399, moon: 301, mars: 499, jupiter: 599, saturn: 699, uranus: 799, neptune: 899, pluto: 999,
  io: 501, europa: 502, ganymede: 503, callisto: 504, titan: 606,
}

export function pckIdForBody(bodyId: string): number | undefined {
  if (PCK_IDS[bodyId] !== undefined) return PCK_IDS[bodyId]
  const naif = /^naif:(\d{3})$/.exec(bodyId)
  return naif ? Number(naif[1]) : undefined
}
