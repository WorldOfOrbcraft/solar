// Freeze a bounded, reproducible NASA/JPL Horizons SPK response pack.
// Responses are fetched serially and retained with raw-response and binary
// hashes before integration crops the original type-21 records.
import { freezeAsteroidPack } from './freeze-horizons-asteroid-pack-shared.mjs'

const cache = process.env.SOLAR_HORIZONS_ASTEROID_BATCH22_CACHE ?? '.cache/horizons-asteroids-batch22-20260914'
const refresh = process.env.SOLAR_HORIZONS_ASTEROID_BATCH22_REFRESH === '1'
const targets = [
  ['albion', '15760 Albion', '15760', 20015760],
  ['chaos', '19521 Chaos', '19521', 20019521],
  ['rhadamanthus', '38083 Rhadamanthus', '38083', 20038083],
  ['huya', '38628 Huya', '38628', 20038628],
  ['deucalion', '53311 Deucalion', '53311', 20053311],
]

await freezeAsteroidPack(cache, targets, refresh, { logPath: true })
