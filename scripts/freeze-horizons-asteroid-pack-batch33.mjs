// Freeze three bounded NASA/JPL Horizons SPK responses for named TNO primaries.
import { freezeAsteroidPack } from './freeze-horizons-asteroid-pack-shared.mjs'

const cache = process.env.SOLAR_HORIZONS_ASTEROID_BATCH33_CACHE ?? '.cache/horizons-tno-batch33-20260914'
const refresh = process.env.SOLAR_HORIZONS_ASTEROID_BATCH33_REFRESH === '1'
const targets = [
  ['logos', '58534 Logos', '58534', 20058534],
  ['ceto', '65489 Ceto', '65489', 20065489],
  ['borasisi', '66652 Borasisi', '66652', 20066652],
]

await freezeAsteroidPack(cache, targets, refresh, { logPath: true })
