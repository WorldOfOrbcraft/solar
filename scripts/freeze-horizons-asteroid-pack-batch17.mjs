// Freeze a bounded, reproducible NASA/JPL Horizons SPK response pack.
// Responses are fetched serially and retained with raw-response and binary
// hashes before integration crops the original type-21 records.
import { freezeAsteroidPack } from './freeze-horizons-asteroid-pack-shared.mjs'

const cache = process.env.SOLAR_HORIZONS_ASTEROID_BATCH17_CACHE ?? '.cache/horizons-asteroids-batch17-20260910'
const refresh = process.env.SOLAR_HORIZONS_ASTEROID_BATCH17_REFRESH === '1'
const targets = [
  ['daphne', 'Daphne', '41', 20000041],
  ['hestia', 'Hestia', '46', 20000046],
  ['doris', 'Doris', '48', 20000048],
  ['pales', 'Pales', '49', 20000049],
]

await freezeAsteroidPack(cache, targets, refresh)
