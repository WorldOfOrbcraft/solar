// A shaded-relief picture of a body's measured elevation layer (the shared surface pack's `SolarElevation`), for the
// 2D surface map as an alternative to the measured global image. The heights are the pack's values, unchanged; the
// colours and the light are display settings, not measurements: a neutral ramp stretched over the layer's own 2nd
// to 98th percentile, and a light from the north-west 45° above the horizon (the cartographic convention), with
// Orbcraft's relief shade bounds 0.5–1.25. It is not the body's real illumination at any date. Gaps stay
// transparent. Shading: `shadeElevationGrid` of `@dajiaohuang/orbcraft/terrain/shade` (pixel-is-area registration,
// wrapped across the antimeridian).
import { hillshadeLight, shadeElevationGrid, type ElevationPalette, type HillshadeStyle } from '@dajiaohuang/orbcraft/terrain/shade'

export const RELIEF_NO_DATA = -32768
export const RELIEF_EXAGGERATIONS = [1, 3, 10] as const
export type ReliefExaggeration = typeof RELIEF_EXAGGERATIONS[number]
/** Light from azimuth 315° (north-west), 45° up; shade bounds as Orbcraft's RELIEF_HILLSHADE. A display setting. */
export const RELIEF_STYLE: Readonly<HillshadeStyle> = { light: hillshadeLight(315, 45), clamp: [0.5, 1.25] }

export type ReliefLayer = {
  width: number
  height: number
  /** Row-major RGBA, north up, column 0 at 180° W. */
  data: Uint8ClampedArray
  /** The heights the colour ramp spans (metres above the layer's datum): its 2nd and 98th percentiles. */
  lowM: number
  highM: number
  exaggeration: number
  gaps: number
}

/** Low to high: dark slate, grey, sand, pale. */
const RAMP: readonly (readonly [number, number, number])[] = [[38, 44, 56], [92, 96, 104], [150, 142, 124], [206, 198, 178], [244, 240, 230]]

/** The 2nd and 98th percentiles of the valued samples, from a fixed-size histogram of the int16 range (one-metre bins). */
export function reliefRange(samples: Int16Array): { lowM: number; highM: number; valid: number } | null {
  const counts = new Uint32Array(65536)
  let valid = 0
  for (let index = 0; index < samples.length; index++) {
    const value = samples[index]
    if (value === RELIEF_NO_DATA) continue
    counts[value + 32768]++
    valid++
  }
  if (!valid) return null
  const at = (fraction: number) => {
    const target = Math.max(1, Math.ceil(fraction * valid))
    let seen = 0
    for (let bin = 0; bin < counts.length; bin++) { seen += counts[bin]; if (seen >= target) return bin - 32768 }
    return 32767
  }
  const lowM = at(0.02), highM = at(0.98)
  return { lowM, highM: highM > lowM ? highM : lowM + 1, valid }
}

export function reliefPalette(lowM: number, highM: number): ElevationPalette {
  return RAMP.map((colour, index) => [lowM + (highM - lowM) * index / (RAMP.length - 1), colour] as const)
}

export function reliefLayer(elevation: { level: { width: number; height: number }; samples: Int16Array }, radiusM: number, exaggeration: number = 1): ReliefLayer | null {
  const { width, height } = elevation.level
  if (width < 2 || height < 2 || elevation.samples.length !== width * height || !(radiusM > 0)) return null
  const range = reliefRange(elevation.samples)
  if (!range) return null
  const data = shadeElevationGrid(
    { width, height, values: elevation.samples, bounds: [-180, -90, 180, 90], noData: RELIEF_NO_DATA },
    // Heights are coloured relative to seaLevelM; the ramp's stops are absolute, so the level is 0 and every height is shaded.
    { radiusM, registration: 'cell', wrap: true, exaggeration, style: RELIEF_STYLE, palette: reliefPalette(range.lowM, range.highM), seaLevelM: 0, shadeSea: true },
  )
  return { width, height, data, lowM: range.lowM, highM: range.highM, exaggeration, gaps: width * height - range.valid }
}
