// Freeze a bounded, reproducible NASA/JPL Horizons SPK response pack.
// Responses are fetched serially and retained with raw-response and binary
// hashes before the integration script crops the original type-21 records.
import { freezeAsteroidPack } from './freeze-horizons-asteroid-pack-shared.mjs'

const cache = process.env.SOLAR_HORIZONS_ASTEROID_BATCH5_CACHE ?? '.cache/horizons-asteroids-batch5-20260909'
const refresh = process.env.SOLAR_HORIZONS_ASTEROID_BATCH5_REFRESH === '1'
const targets = [
  ['arrokoth', 'Arrokoth', '486958', 20486958],
  ['apl', 'APL', '132524', 20132524],
  ['dinkinesh', 'Dinkinesh', '152830', 20152830],
  ['ev5-2008', '2008 EV5', '341843', 20341843],
  ['kamo-oalewa', 'Kamoʻoalewa', '469219', 20469219],
  ['et70-2000', '2000 ET70', '162421', 20162421],
]

await freezeAsteroidPack(cache, targets, refresh)
