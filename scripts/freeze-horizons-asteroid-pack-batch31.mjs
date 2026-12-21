// Freeze three bounded NASA/JPL Horizons SPK responses for named Centaurs.
import { freezeAsteroidPack } from './freeze-horizons-asteroid-pack-shared.mjs'

const cache = process.env.SOLAR_HORIZONS_ASTEROID_BATCH31_CACHE ?? '.cache/horizons-centaur-batch31-20260914'
const refresh = process.env.SOLAR_HORIZONS_ASTEROID_BATCH31_REFRESH === '1'
const targets = [
  ['typhon', '42355 Typhon', '42355', 20042355],
  ['orius', '330836 Orius', '330836', 20330836],
  ['eurytus', '463368 Eurytus', '463368', 20463368],
]

await freezeAsteroidPack(cache, targets, refresh, { logPath: true })
