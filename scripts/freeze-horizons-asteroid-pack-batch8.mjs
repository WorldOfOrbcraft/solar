// Freeze a bounded, reproducible NASA/JPL Horizons SPK response pack.
// Responses are fetched serially and retained with raw-response and binary
// hashes before the integration script crops the original type-21 records.
import { freezeAsteroidPack } from './freeze-horizons-asteroid-pack-shared.mjs'

const cache = process.env.SOLAR_HORIZONS_ASTEROID_BATCH8_CACHE ?? '.cache/horizons-asteroids-batch8-20260909'
const refresh = process.env.SOLAR_HORIZONS_ASTEROID_BATCH8_REFRESH === '1'
const targets = [
  ['cruithne', 'Cruithne', '3753', 20003753],
  ['golevka', 'Golevka', '6489', 20006489],
  ['1986-da', '1986 DA', '6178', 20006178],
  ['besixdouze', 'Besixdouze', '46610', 20046610],
  ['torifune', 'Torifune', '98943', 20098943],
]

await freezeAsteroidPack(cache, targets, refresh)
