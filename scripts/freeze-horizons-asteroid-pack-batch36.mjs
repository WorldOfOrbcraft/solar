// Freeze two bounded NASA/JPL Horizons SPK responses for named TNO primaries.
import { freezeAsteroidPack } from './freeze-horizons-asteroid-pack-shared.mjs'

const cache = process.env.SOLAR_HORIZONS_ASTEROID_BATCH36_CACHE ?? '.cache/horizons-tno-batch36-20260915'
const refresh = process.env.SOLAR_HORIZONS_ASTEROID_BATCH36_REFRESH === '1'
const targets = [
  ['altjira', '148780 Altjira', '148780', 20148780],
  ['mbabamwanawaresa', '184314 Mbabamwanawaresa', '184314', 20184314],
]

await freezeAsteroidPack(cache, targets, refresh, { logPath: true, logSolution: true })
