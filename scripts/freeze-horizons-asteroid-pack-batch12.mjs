// Freeze a bounded, reproducible NASA/JPL Horizons SPK response pack.
// Responses are fetched serially and retained with raw-response and binary
// hashes before the integration script crops the original type-21 records.
import { freezeAsteroidPack } from './freeze-horizons-asteroid-pack-shared.mjs'

const cache = process.env.SOLAR_HORIZONS_ASTEROID_BATCH12_CACHE ?? '.cache/horizons-asteroids-batch12-20260909'
const refresh = process.env.SOLAR_HORIZONS_ASTEROID_BATCH12_REFRESH === '1'
const targets = [
  ['sylvia', 'Sylvia', '87', 20000087],
  ['camilla', 'Camilla', '107', 20000107],
  ['davida', 'Davida', '511', 20000511],
  ['interamnia', 'Interamnia', '704', 20000704],
]

await freezeAsteroidPack(cache, targets, refresh)
