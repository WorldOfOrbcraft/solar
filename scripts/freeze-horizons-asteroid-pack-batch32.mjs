// Freeze three bounded NASA/JPL Horizons SPK responses for named Centaurs.
import { freezeAsteroidPack } from './freeze-horizons-asteroid-pack-shared.mjs'

const cache = process.env.SOLAR_HORIZONS_ASTEROID_BATCH32_CACHE ?? '.cache/horizons-centaur-batch32-20260914'
const refresh = process.env.SOLAR_HORIZONS_ASTEROID_BATCH32_REFRESH === '1'
const targets = [
  ['petraios', '696315 Petraios', '696315', 20696315],
  ['xewioso', '78799 Xewioso', '78799', 20078799],
  ['goibniu', '90568 Goibniu', '90568', 20090568],
]

await freezeAsteroidPack(cache, targets, refresh, { logPath: true })
