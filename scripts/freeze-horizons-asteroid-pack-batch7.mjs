// Freeze a bounded, reproducible NASA/JPL Horizons SPK response pack.
// Responses are fetched serially and retained with raw-response and binary
// hashes before the integration script crops the original type-21 records.
import { freezeAsteroidPack } from './freeze-horizons-asteroid-pack-shared.mjs'

const cache = process.env.SOLAR_HORIZONS_ASTEROID_BATCH7_CACHE ?? '.cache/horizons-asteroids-batch7-20260909'
const refresh = process.env.SOLAR_HORIZONS_ASTEROID_BATCH7_REFRESH === '1'
const targets = [
  ['astraea', 'Astraea', '5', 20000005],
  ['flora', 'Flora', '8', 20000008],
  ['victoria', 'Victoria', '12', 20000012],
  ['massalia', 'Massalia', '20', 20000020],
  ['harmonia', 'Harmonia', '40', 20000040],
]

await freezeAsteroidPack(cache, targets, refresh)
