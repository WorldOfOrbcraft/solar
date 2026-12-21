// Freeze a bounded, reproducible NASA/JPL Horizons SPK response pack.
// Responses are fetched serially and retained with raw-response and binary
// hashes before integration crops the original type-21 records.
import { freezeAsteroidPack } from './freeze-horizons-asteroid-pack-shared.mjs'

const cache = process.env.SOLAR_HORIZONS_ASTEROID_BATCH16_CACHE ?? '.cache/horizons-asteroids-batch16-20260910'
const refresh = process.env.SOLAR_HORIZONS_ASTEROID_BATCH16_REFRESH === '1'
const targets = [
  ['polyhymnia', 'Polyhymnia', '33', 20000033],
  ['leukothea', 'Leukothea', '35', 20000035],
  ['atalante', 'Atalante', '36', 20000036],
  ['leda', 'Leda', '38', 20000038],
]

await freezeAsteroidPack(cache, targets, refresh)
