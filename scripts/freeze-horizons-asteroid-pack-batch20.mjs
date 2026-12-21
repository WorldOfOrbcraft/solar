// Freeze a bounded, reproducible NASA/JPL Horizons SPK response pack.
// Responses are fetched serially and retained with raw-response and binary
// hashes before integration crops the original type-21 records.
import { freezeAsteroidPack } from './freeze-horizons-asteroid-pack-shared.mjs'

const cache = process.env.SOLAR_HORIZONS_ASTEROID_BATCH20_CACHE ?? '.cache/horizons-asteroids-batch20-20260914'
const refresh = process.env.SOLAR_HORIZONS_ASTEROID_BATCH20_REFRESH === '1'
const targets = [
  ['makemake', 'Makemake', '136472', 20136472],
  ['ux25', '2002 UX25', '55637', 20055637],
  ['tc302', '2002 TC302', '84522', 20084522],
  ['rm43', '2005 RM43', '145451', 20145451],
  ['rn43', '2005 RN43', '145452', 20145452],
]

await freezeAsteroidPack(cache, targets, refresh, { logPath: true })
