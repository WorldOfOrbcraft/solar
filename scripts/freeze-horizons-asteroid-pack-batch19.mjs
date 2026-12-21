// Freeze a bounded, reproducible NASA/JPL Horizons SPK response pack.
// Responses are fetched serially and retained with raw-response and binary
// hashes before integration crops the original type-21 records.
import { freezeAsteroidPack } from './freeze-horizons-asteroid-pack-shared.mjs'

const cache = process.env.SOLAR_HORIZONS_ASTEROID_BATCH19_CACHE ?? '.cache/horizons-asteroids-batch19-20260914'
const refresh = process.env.SOLAR_HORIZONS_ASTEROID_BATCH19_REFRESH === '1'
const targets = [
  ['sedna', 'Sedna', '90377', 20090377],
  ['arawn', 'Arawn', '15810', 20015810],
  ['ixion', 'Ixion', '28978', 20028978],
  ['gonggong', 'Gonggong', '225088', 20225088],
  ['varda', 'Varda', '174567', 20174567],
]

await freezeAsteroidPack(cache, targets, refresh, { logPath: true })
