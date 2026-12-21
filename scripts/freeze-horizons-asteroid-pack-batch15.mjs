// Freeze a bounded, reproducible NASA/JPL Horizons SPK response pack.
// Responses are fetched serially and retained with raw-response and binary
// hashes before integration crops the original type-21 records.
import { freezeAsteroidPack } from './freeze-horizons-asteroid-pack-shared.mjs'

const cache = process.env.SOLAR_HORIZONS_ASTEROID_BATCH15_CACHE ?? '.cache/horizons-asteroids-batch15-20260909'
const refresh = process.env.SOLAR_HORIZONS_ASTEROID_BATCH15_REFRESH === '1'
const targets = [
  ['eunomia', 'Eunomia', '15', 20000015],
  ['thisbe', 'Thisbe', '88', 20000088],
  ['hektor', 'Hektor', '624', 20000624],
  ['agamemnon', 'Agamemnon', '911', 20000911],
]

await freezeAsteroidPack(cache, targets, refresh)
