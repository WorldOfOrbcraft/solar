// The pinned text PCK (pck00011, checked against its recorded size and SHA-256) and its IAU orientation evaluator,
// loaded only once a 3D globe needs its pole and prime meridian. The raw text shares the surface map's day/night
// import, so the kernel is one asset whichever view asks for it first.
import pckText from '../data/pck00011.tpc?raw&daylight'
import { loadPckOrientation } from '../data/loaders/pckOrientation'
import { pckIdForBody } from '../features/reference/subsolar'

export type AttitudeModels = {
  /** Row-major J2000 → IAU body-fixed rotation at the TDB instant, or null when the PCK has no model for the body or
   * the instant lies outside the evaluator's ±100 Julian years. */
  j2000ToBodyFixed(bodyId: string, naifId: number | undefined, etSeconds: number): readonly number[] | null
  source: { url?: string; sha256?: string }
}

export async function loadAttitudeModels(): Promise<AttitudeModels> {
  const models = await loadPckOrientation(new TextEncoder().encode(pckText).buffer)
  return {
    source: models.source as AttitudeModels['source'],
    j2000ToBodyFixed(bodyId, naifId, etSeconds) {
      const pckId = pckIdForBody(bodyId) ?? (naifId !== undefined && naifId >= 100 && naifId < 1000 && naifId % 100 !== 0 ? naifId : undefined)
      if (pckId === undefined) return null
      try { return models.evaluate(pckId, etSeconds)?.j2000ToBodyFixed ?? null } catch { return null }
    },
  }
}
