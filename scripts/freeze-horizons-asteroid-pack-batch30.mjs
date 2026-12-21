// Freeze three bounded NASA/JPL Horizons SPK responses for named Centaurs.
import { freezeAsteroidPack } from './freeze-horizons-asteroid-pack-shared.mjs'

const cache = process.env.SOLAR_HORIZONS_ASTEROID_BATCH30_CACHE ?? '.cache/horizons-centaur-batch30-20260914'
const refresh = process.env.SOLAR_HORIZONS_ASTEROID_BATCH30_REFRESH === '1'
const targets = [
  ['narcissus', '37117 Narcissus', '37117', 20037117],
  ['crantor', '83982 Crantor', '83982', 20083982],
  ['rhiphonos', '346889 Rhiphonos', '346889', 20346889],
]

await freezeAsteroidPack(cache, targets, refresh, { logPath: true })
