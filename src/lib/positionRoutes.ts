import type { AppRoute } from '../state/ui-store'

/** Routes that draw ephemeris positions; other pages defer the ephemeris downloads and code. */
export const POSITION_ROUTES: ReadonlySet<AppRoute> = new Set<AppRoute>(['home', 'explorer', 'events', 'mission', 'elements'])
