import type { GasSettings } from '@dajiaohuang/orbcraft/procedural'
import type { CelestialBody } from '../types'

// Illustrative appearances. Solar owns the body catalog, scale, position,
// and Saturn's independently toggled ring.
const recipes = new Map<string, GasSettings>([
  ['jupiter', { preset: 'gasGiant', params: { seed: 599, gasGreatSpot: 1 } }],
  ['saturn', { preset: 'ringed', params: { seed: 699, gasRingsEnabled: false, gasStormsEnabled: false } }],
  ['uranus', { preset: 'iceGiant', params: { seed: 799, gasStormsEnabled: false, gasRingsEnabled: false, gasContrast: 0.18 } }],
  ['neptune', { preset: 'iceGiant', params: { seed: 899, gasRingsEnabled: false } }],
])

export function gasSurfaceRecipe(body: CelestialBody) {
  return body.kind === 'planet' ? recipes.get(body.id) : undefined
}
