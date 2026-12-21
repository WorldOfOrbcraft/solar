// Freeze a bounded, reproducible NASA/JPL Horizons SPK response pack.
// Responses are fetched serially and retained with raw-response and binary
// hashes before integration crops the original type-21 records.
import { freezeAsteroidPack } from './freeze-horizons-asteroid-pack-shared.mjs'

const cache = process.env.SOLAR_HORIZONS_ASTEROID_BATCH26_CACHE ?? '.cache/horizons-centaur-batch26-20260914'
const refresh = process.env.SOLAR_HORIZONS_ASTEROID_BATCH26_REFRESH === '1'
const targets = [
  ['hidalgo', '944 Hidalgo (A920 UB)', '944', 20000944],
  ['echeclus', '60558 Echeclus (2000 EC98)', '60558', 20060558],
  ['bienor', '54598 Bienor (2000 QC243)', '54598', 20054598],
]

await freezeAsteroidPack(cache, targets, refresh, { logPath: true })
