// Freeze one bounded NASA/JPL Horizons SPK response per target.
// The raw response and binary hashes are retained as integration inputs.
import { freezeAsteroidPack } from './freeze-horizons-asteroid-pack-shared.mjs'

const cache = process.env.SOLAR_HORIZONS_ASTEROID_BATCH27_CACHE ?? '.cache/horizons-centaur-batch27-20260914'
const refresh = process.env.SOLAR_HORIZONS_ASTEROID_BATCH27_REFRESH === '1'
const targets = [
  ['damocles', '5335 Damocles', '5335', 20005335],
  ['elatus', '31824 Elatus (1999 UG5)', '31824', 20031824],
  ['thereus', '32532 Thereus (2001 PT13)', '32532', 20032532],
]

await freezeAsteroidPack(cache, targets, refresh, { logPath: true })
