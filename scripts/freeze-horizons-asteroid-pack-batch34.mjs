// Freeze two bounded NASA/JPL Horizons SPK responses for named TNO primaries.
import { freezeAsteroidPack } from './freeze-horizons-asteroid-pack-shared.mjs'

const cache = process.env.SOLAR_HORIZONS_ASTEROID_BATCH34_CACHE ?? '.cache/horizons-tno-batch34-20260914'
const refresh = process.env.SOLAR_HORIZONS_ASTEROID_BATCH34_REFRESH === '1'
const targets = [
  ['teharonhiawako', '88611 Teharonhiawako', '88611', 20088611],
  ['mors-somnus', '341520 Mors-Somnus', '341520', 20341520],
]

await freezeAsteroidPack(cache, targets, refresh, { logPath: true })
