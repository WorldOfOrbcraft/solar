// Freeze a bounded, reproducible NASA/JPL Horizons SPK response pack.
// Responses are fetched serially and retained with raw-response and binary
// hashes before integration crops the original type-21 records.
import { freezeAsteroidPack } from './freeze-horizons-asteroid-pack-shared.mjs'

const cache = process.env.SOLAR_HORIZONS_ASTEROID_BATCH14_CACHE ?? '.cache/horizons-asteroids-batch14-20260909'
const refresh = process.env.SOLAR_HORIZONS_ASTEROID_BATCH14_REFRESH === '1'
const targets = [
  ['nemausa', 'Nemausa', '51', 20000051],
  ['chiron', 'Chiron', '2060', 20002060],
  ['pholus', 'Pholus', '5145', 20005145],
  ['chariklo', 'Chariklo', '10199', 20010199],
  ['varuna', 'Varuna', '20000', 20020000],
]

await freezeAsteroidPack(cache, targets, refresh)
