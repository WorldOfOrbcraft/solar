// Freeze a bounded, reproducible NASA/JPL Horizons SPK response pack.
// Responses are fetched serially and retained with raw-response and binary
// hashes before the integration script crops the original type-21 records.
import { freezeAsteroidPack } from './freeze-horizons-asteroid-pack-shared.mjs'

const cache = process.env.SOLAR_HORIZONS_ASTEROID_BATCH10_CACHE ?? '.cache/horizons-asteroids-batch10-20260909'
const refresh = process.env.SOLAR_HORIZONS_ASTEROID_BATCH10_REFRESH === '1'
const targets = [
  ['juno', 'Juno', '3', 20000003],
  ['iris', 'Iris', '7', 20000007],
  ['euphrosyne', 'Euphrosyne', '31', 20000031],
  ['europa', 'Europa', '52', 20000052],
  ['cybele', 'Cybele', '65', 20000065],
]

await freezeAsteroidPack(cache, targets, refresh)
