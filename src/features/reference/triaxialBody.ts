// The triaxial body of the surface map, for a body whose pack cites a, b and c (Mimas, Miranda).
import { triaxialEllipsoid, type TriaxialEllipsoid } from '@dajiaohuang/orbcraft/guides'
import type { CitedEllipsoid } from './SurfaceMap'

export type TriaxialBody = {
  body: TriaxialEllipsoid
  /**
   * Where the Sun stands at the zenith, in the body's coordinates. In planetographic coordinates (the direction of
   * the normal) that is the Sun's direction itself; in planetocentric coordinates it is the direction from the
   * centre of the surface point whose normal points at the Sun.
   */
  overhead(sun: [number, number]): [number, number]
}

export function triaxialBody({ a, b, c, latitude }: CitedEllipsoid): TriaxialBody {
  const shape = { a: a * 1000, b: b * 1000, c: c * 1000 }
  const body = triaxialEllipsoid({ ...shape, latitude })
  if (latitude === 'planetographic') return { body, overhead: sun => sun }
  const normals = triaxialEllipsoid({ ...shape, latitude: 'planetographic' })
  return { body, overhead: sun => body.position(normals.surfacePoint(sun)) as [number, number] }
}
