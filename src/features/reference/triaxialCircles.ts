// The gazetteer's circles on a triaxial body: points at the geodesic distance of half the diameter from the centre,
// every 5° of azimuth, on the same ellipsoid and in the same coordinates as the map's night and scale bar. Loaded
// only for such a body, with the ellipsoid itself (the geodesic integrator is 4.9 kB that no other map needs).
import { geoArea } from 'd3-geo'
import { triaxialGeodesicDirect } from '@dajiaohuang/orbcraft/geodesy'
import type { TriaxialEllipsoid } from '@dajiaohuang/orbcraft/guides'

export { triaxialBody } from './triaxialBody'

export function triaxialCircle(body: TriaxialEllipsoid, centre: [number, number], radiusM: number, steps = 72): GeoJSON.Polygon {
  const ring = Array.from({ length: steps }, (_, i) => triaxialGeodesicDirect(body, centre, i * 360 / steps, radiusM).position as [number, number])
  ring.push(ring[0])
  const polygon: GeoJSON.Polygon = { type: 'Polygon', coordinates: [ring] }
  // d3 takes the side the ring winds round clockwise as the inside: keep the small cap.
  if (geoArea(polygon) > 2 * Math.PI) ring.reverse()
  return polygon
}
