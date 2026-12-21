// Freeze three bounded NASA/JPL Horizons SPK responses for high-diameter TNO primaries.
import { freezeAsteroidPack } from './freeze-horizons-asteroid-pack-shared.mjs'

const cache = process.env.SOLAR_HORIZONS_ASTEROID_BATCH35_CACHE ?? '.cache/horizons-tno-batch35-20260914'
const refresh = process.env.SOLAR_HORIZONS_ASTEROID_BATCH35_REFRESH === '1'
const targets = [
  ['1993-sb', '15789 (1993 SB)', '15789', 20015789],
  ['2002-xu93', '127546 (2002 XU93)', '127546', 20127546],
  ['2010-wg9', '762135 (2010 WG9)', '762135', 20762135],
]

await freezeAsteroidPack(cache, targets, refresh, { logPath: true })
