// How far the date being inspected lies from the epoch of a body's fixed osculating elements. A two-body ellipse fitted
// at one epoch drifts from the real path as planetary perturbations accumulate, and more so the further the date is
// from that epoch; this reports only the distance in time (days, years, revolutions), not an error bound. The inspected
// date is UTC and the elements' epoch is TDB or TT; their 69 s difference is far below the precision shown.
import type { KeplerianOrbit } from '../types'

export type ElementEpochAge = {
  /** Inspected date minus element epoch, in days (positive: after the epoch). */
  offsetDays: number
  offsetYears: number
  /** Revolutions of the ellipse between the epoch and the date (signed); null when the period is unknown. */
  revolutions: number | null
  direction: 'after' | 'before' | 'at'
}

const JULIAN_YEAR_DAYS = 365.25

export function elementEpochAge(orbit: Pick<KeplerianOrbit, 'epochJd'>, julianDay: number, periodDays: number | null): ElementEpochAge | null {
  if (!Number.isFinite(orbit.epochJd) || !Number.isFinite(julianDay)) return null
  const offsetDays = julianDay - orbit.epochJd
  const revolutions = periodDays !== null && Number.isFinite(periodDays) && periodDays > 0 ? offsetDays / periodDays : null
  return {
    offsetDays,
    offsetYears: offsetDays / JULIAN_YEAR_DAYS,
    revolutions,
    direction: Math.abs(offsetDays) < 0.5 ? 'at' : offsetDays > 0 ? 'after' : 'before',
  }
}
