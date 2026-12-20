import type { KeplerianOrbit } from '../types'

/**
 * The element set used at `julianDay`: of the orbit and its `alternates`, the one whose epoch is nearest the date.
 * A fixed two-body ellipse drifts from the real path as perturbations accumulate, so the set fitted nearest the
 * date is the better fallback. The UTC/TDB difference (about 69 s) cannot change the choice in practice and is
 * ignored here. Ties keep the orbit's own set.
 */
export function keplerianSetAt(orbit: KeplerianOrbit, julianDay: number): KeplerianOrbit {
  if (!orbit.alternates?.length || !Number.isFinite(julianDay)) return orbit
  let best = orbit, distance = Math.abs(julianDay - orbit.epochJd)
  for (const set of orbit.alternates) {
    const d = Math.abs(julianDay - set.epochJd)
    if (d < distance) { best = set; distance = d }
  }
  return best
}
