// Freeze a bounded, reproducible NASA/JPL Horizons SPK response pack.
// Responses are fetched serially and retained with raw-response and binary
// hashes before integration crops the original type-21 records.
import { freezeAsteroidPack } from './freeze-horizons-asteroid-pack-shared.mjs'

const cache = process.env.SOLAR_HORIZONS_ASTEROID_BATCH18_CACHE ?? '.cache/horizons-asteroids-batch18-20260910'
const refresh = process.env.SOLAR_HORIZONS_ASTEROID_BATCH18_REFRESH === '1'
const targets = [
  ['pallas', 'Pallas', '2', 20000002],
  ['vesta', 'Vesta', '4', 20000004],
  ['hygiea', 'Hygiea', '10', 20000010],
  ['psyche', 'Psyche', '16', 20000016],
]

await freezeAsteroidPack(cache, targets, refresh)
