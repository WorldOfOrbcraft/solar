// Freeze a bounded, reproducible NASA/JPL Horizons SPK response pack.
// Responses are fetched serially and retained with raw-response and binary
// hashes before the integration script crops the original type-21 records.
import { freezeAsteroidPack } from './freeze-horizons-asteroid-pack-shared.mjs'

const cache = process.env.SOLAR_HORIZONS_ASTEROID_BATCH11_CACHE ?? '.cache/horizons-asteroids-batch11-20260909'
const refresh = process.env.SOLAR_HORIZONS_ASTEROID_BATCH11_REFRESH === '1'
const targets = [
  ['phocaea', 'Phocaea', '25', 20000025],
  ['euterpe', 'Euterpe', '27', 20000027],
  ['urania', 'Urania', '30', 20000030],
  ['circe', 'Circe', '34', 20000034],
  ['fides', 'Fides', '37', 20000037],
]

await freezeAsteroidPack(cache, targets, refresh)
