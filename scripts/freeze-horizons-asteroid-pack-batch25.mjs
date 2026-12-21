// Freeze a bounded, reproducible NASA/JPL Horizons SPK response pack.
// Responses are fetched serially and retained with raw-response and binary
// hashes before integration crops the original type-21 records.
import { freezeAsteroidPack } from './freeze-horizons-asteroid-pack-shared.mjs'

const cache = process.env.SOLAR_HORIZONS_ASTEROID_BATCH25_CACHE ?? '.cache/horizons-asteroids-batch25-20260914'
const refresh = process.env.SOLAR_HORIZONS_ASTEROID_BATCH25_REFRESH === '1'
const targets = [
  ['nessus', '7066 Nessus (1993 HA2)', '7066', 20007066],
  ['asbolus', '8405 Asbolus (1995 GO)', '8405', 20008405],
  ['hylonome', '10370 Hylonome (1995 DW2)', '10370', 20010370],
]

await freezeAsteroidPack(cache, targets, refresh, { logPath: true })
