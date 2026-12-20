// The elevation along the great-circle route between two surface features, read from the measured elevation layer of the
// shared surface pack. The route is the arc of a sphere of the body's cited mean radius (the same arc and distance the
// map reports); each sample is the pack's cell value at that point, unchanged (pixel-is-area, metres above the layer's
// own datum). Gaps stay gaps: no value is bridged or interpolated across them. This is a reading of a gridded layer
// along a spherical arc, not a surveyed traverse and not a path over the body's ellipsoid.
import { interpolateGreatCircle, sphereDistance } from '@dajiaohuang/orbcraft/geodesy'
import { probeObservedElevation } from './observedSurface.ts'

export type ProfilePoint = {
  /** Metres from the start along the arc on the sphere of the cited mean radius. */
  distanceM: number
  lon: number
  lat: number
  /** Metres above the layer's datum; null where the layer has no data. */
  elevation: number | null
}

export type ElevationProfile = {
  points: ProfilePoint[]
  lengthM: number
  /** Metres between samples (the length over the number of steps). */
  spacingM: number
  /** Metres on the ground of one cell of the layer's equator row: samples closer than this repeat a cell. */
  cellM: number
  /** Samples with a value, and without. */
  valid: number
  gaps: number
  minM: number | null
  maxM: number | null
  /** Sum of the rises and of the falls between consecutive valued samples, in metres. Depends on the spacing. */
  riseM: number
  fallM: number
}

export type ProfileFailure = 'same-point' | 'antipodal' | 'bad-radius' | 'bad-layer'

export const MAX_PROFILE_SAMPLES = 400
export const MIN_PROFILE_SAMPLES = 2

/** Samples along the arc from `start` to `end` (east-positive degrees). One sample per cell of the layer, within 2 to 400. */
export function elevationProfile(
  start: readonly [number, number],
  end: readonly [number, number],
  radiusM: number,
  layer: { level: { width: number; height: number }; samples: Int16Array },
  maxSamples = MAX_PROFILE_SAMPLES,
): ElevationProfile | ProfileFailure {
  if (!(radiusM > 0) || !Number.isFinite(radiusM)) return 'bad-radius'
  if (layer.samples.length !== layer.level.width * layer.level.height || layer.level.width < 2) return 'bad-layer'
  const lengthM = sphereDistance([start[0], start[1]], [end[0], end[1]], radiusM)
  if (!(lengthM > 0)) return 'same-point'
  if (Number.isNaN(interpolateGreatCircle(start, end, 0.5)[0])) return 'antipodal'
  const cellM = 2 * Math.PI * radiusM / layer.level.width
  const count = Math.max(MIN_PROFILE_SAMPLES, Math.min(Math.floor(maxSamples), Math.ceil(lengthM / cellM) + 1))
  const points: ProfilePoint[] = []
  let valid = 0, minM: number | null = null, maxM: number | null = null, riseM = 0, fallM = 0
  let previous: number | null = null
  for (let index = 0; index < count; index++) {
    const t = index / (count - 1)
    const [lon, lat] = interpolateGreatCircle(start, end, t)
    const elevation = probeObservedElevation(layer.level, layer.samples, lon, lat)
    points.push({ distanceM: t * lengthM, lon, lat, elevation })
    if (elevation === null) { previous = null; continue }
    valid++
    minM = minM === null ? elevation : Math.min(minM, elevation)
    maxM = maxM === null ? elevation : Math.max(maxM, elevation)
    if (previous !== null) {
      if (elevation > previous) riseM += elevation - previous
      else fallM += previous - elevation
    }
    previous = elevation
  }
  return { points, lengthM, spacingM: lengthM / (count - 1), cellM, valid, gaps: count - valid, minM, maxM, riseM, fallM }
}
