// Freeze a bounded, reproducible NASA/JPL Horizons SPK response pack.
// Responses are fetched serially and retained with raw-response and binary
// hashes before integration crops the original type-21 records.
import { freezeAsteroidPack } from './freeze-horizons-asteroid-pack-shared.mjs'

const cache = process.env.SOLAR_HORIZONS_ASTEROID_BATCH21_CACHE ?? '.cache/horizons-asteroids-batch21-20260914'
const refresh = process.env.SOLAR_HORIZONS_ASTEROID_BATCH21_REFRESH === '1'
const targets = [
  ['aw197', '2002 AW197', '55565', 20055565],
  ['ms4', '2002 MS4', '307261', 20307261],
  ['az84', '2003 AZ84', '208996', 20208996],
  ['gv9', '2004 GV9', '120132', 20120132],
  ['tx300', '2002 TX300', '55636', 20055636],
]

await freezeAsteroidPack(cache, targets, refresh, { logPath: true })
