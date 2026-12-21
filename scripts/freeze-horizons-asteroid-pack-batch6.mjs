// Freeze a bounded, reproducible NASA/JPL Horizons SPK response pack.
// Responses are retained with raw-response and binary hashes before the
// integration script crops the original type-21 records.
import { freezeAsteroidPack } from './freeze-horizons-asteroid-pack-shared.mjs'

const cache = process.env.SOLAR_HORIZONS_ASTEROID_BATCH6_CACHE ?? '.cache/horizons-asteroids-batch6-20260909'
const refresh = process.env.SOLAR_HORIZONS_ASTEROID_BATCH6_REFRESH === '1'
const targets = [
  ['sn263-2001', '2001 SN263', '153591', 20153591],
  ['yu55-2005', '2005 YU55', '308635', 20308635],
  ['sd220-2003', '2003 SD220', '163899', 20163899],
  ['bl86-2004', '2004 BL86', '357439', 20357439],
  ['duende', 'Duende', '367943', 20367943],
]

await freezeAsteroidPack(cache, targets, refresh)
