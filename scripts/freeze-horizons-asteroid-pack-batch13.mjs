// Freeze a bounded, reproducible NASA/JPL Horizons SPK response pack.
// Responses are fetched serially and retained with raw-response and binary
// hashes before integration crops the original type-21 records.
import { freezeAsteroidPack } from './freeze-horizons-asteroid-pack-shared.mjs'

const cache = process.env.SOLAR_HORIZONS_ASTEROID_BATCH13_CACHE ?? '.cache/horizons-asteroids-batch13-20260909'
const refresh = process.env.SOLAR_HORIZONS_ASTEROID_BATCH13_REFRESH === '1'
const targets = [
  ['thetis', 'Thetis', '17', 20000017],
  ['thalia', 'Thalia', '23', 20000023],
  ['proserpina', 'Proserpina', '26', 20000026],
  ['bellona', 'Bellona', '28', 20000028],
  ['pomona', 'Pomona', '32', 20000032],
]

await freezeAsteroidPack(cache, targets, refresh)
