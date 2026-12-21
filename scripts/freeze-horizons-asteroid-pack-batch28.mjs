// Freeze one bounded NASA/JPL Horizons SPK response per target.
// The raw response and binary hashes are retained as integration inputs.
import { freezeAsteroidPack } from './freeze-horizons-asteroid-pack-shared.mjs'

const cache = process.env.SOLAR_HORIZONS_ASTEROID_BATCH28_CACHE ?? '.cache/horizons-centaur-batch28-20260914'
const refresh = process.env.SOLAR_HORIZONS_ASTEROID_BATCH28_REFRESH === '1'
const targets = [
  ['29981', '29981 (1999 TD10)', '29981', 20029981],
  ['okyrhoe', '52872 Okyrhoe (1998 SG35)', '52872', 20052872],
  ['cyllarus', '52975 Cyllarus (1998 TF35)', '52975', 20052975],
]

await freezeAsteroidPack(cache, targets, refresh, { logPath: true })
