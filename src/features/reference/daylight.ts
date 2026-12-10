// Loaded only when a reader turns on day and night in the surface map: the pinned PCK
// text kernel and its orientation evaluator are about 30 KiB brotli.
// A query of its own keeps this copy out of a chunk shared with the about page's PCK panel.
import pckText from '../../data/pck00011.tpc?raw&daylight'
import { loadPckOrientation } from '../../data/loaders/pckOrientation'
import { pckIdForBody, subsolarPoint, type Vec3 } from './subsolar'

let models: ReturnType<typeof loadPckOrientation> | null = null

export type Daylight = { subsolar: [number, number]; pckId: number }

export async function daylightAt(bodyId: string, sunFromBodyEcliptic: Vec3, etSeconds: number): Promise<Daylight | null> {
  const pckId = pckIdForBody(bodyId)
  if (pckId === undefined) return null
  models ??= loadPckOrientation(new TextEncoder().encode(pckText).buffer)
  const orientation = (await models).evaluate(pckId, etSeconds)
  if (!orientation) return null
  const subsolar = subsolarPoint(sunFromBodyEcliptic, orientation.j2000ToBodyFixed)
  return subsolar ? { subsolar, pckId } : null
}
