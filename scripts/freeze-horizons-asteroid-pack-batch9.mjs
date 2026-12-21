// Freeze a bounded, reproducible NASA/JPL Horizons SPK response pack.
// Responses are fetched serially and retained with raw-response and binary
// hashes before the integration script crops the original type-21 records.
import { freezeAsteroidPack } from './freeze-horizons-asteroid-pack-shared.mjs'

const cache = process.env.SOLAR_HORIZONS_ASTEROID_BATCH9_CACHE ?? '.cache/horizons-asteroids-batch9-20260909'
const refresh = process.env.SOLAR_HORIZONS_ASTEROID_BATCH9_REFRESH === '1'
const targets = [
  ['kalliope', 'Kalliope', '22', 20000022],
  ['eugenia', 'Eugenia', '45', 20000045],
  ['minerva', 'Minerva', '93', 20000093],
  ['hermione', 'Hermione', '121', 20000121],
  ['elektra', 'Elektra', '130', 20000130],
]

await freezeAsteroidPack(cache, targets, refresh)
