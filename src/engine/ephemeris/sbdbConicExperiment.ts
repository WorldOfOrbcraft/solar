import { decodeSbdbConic, splitTdbDay } from '../../data/loaders/sbdbConic'
import { DE440_DYNAMICS_SOURCE } from '../dynamics/de440Dynamics'
import { propagatePeriapsisConic } from './conicPeriapsis'
import { assertSha256 } from '@dajiaohuang/orbcraft/data/verified'

export async function sbdbConicExperiment(sourceBytes: Uint8Array, gmText: string, epochTdbText: string, signal?: AbortSignal) {
  signal?.throwIfAborted()
  const source = await decodeSbdbConic(sourceBytes, signal), target = splitTdbDay(epochTdbText)
  signal?.throwIfAborted()
  const gmBytes = new TextEncoder().encode(gmText)
  const hash = await assertSha256(gmBytes, DE440_DYNAMICS_SOURCE.gmSha256, 'adopted solar GM source', () => new Error('Adopted solar GM source checksum mismatch'))
  signal?.throwIfAborted()
  const gm = Number(gmText.match(/BODY10_GM\s*=\s*\(\s*([\d.EeDd+-]+)/)?.[1].replace(/[dD]/,'E'))
  if (!(gm > 0) || !Number.isFinite(gm)) throw new Error('Missing adopted solar GM')
  // Source bounds are UTC and can have several upstream formats. Refuse until
  // their time conversion is supported, instead of treating them as TDB.
  if (source.sourceValidity.notValidBefore !== null || source.sourceValidity.notValidAfter !== null) throw new Error('Explicit SBDB UTC validity bounds require conversion before conic propagation')
  const elapsedTdbSeconds = ((target.day-source.periapsisTdb.day)+(target.fraction-source.periapsisTdb.fraction))*86400
  const state = propagatePeriapsisConic({...source.parameters,gmKm3PerSecond2:gm},elapsedTdbSeconds)
  signal?.throwIfAborted()
  return { schemaVersion:1, model:'osculating-Newtonian-two-body-conic' as const, frame:source.frame,center:source.center,timeScale:source.timeScale,
    targetTdb:target, targetTdbText:epochTdbText, elapsedTdbSeconds, source, ...state,
    adoptedSolarGM:{km3PerSecond2:gm,sha256:hash,url:DE440_DYNAMICS_SOURCE.gmSource},
    physicalUncertainty:null, fittedModelReproduced:false, omittedSourceModelParameters:source.modelParameters,
    limitations:[...source.limitations,'The adopted DE440 solar GM is explicit, not claimed to be the source fit GM.',
      'No planetary perturbations, relativity, non-gravitational acceleration or covariance propagation.',
      'A missing source validity bound does not certify accuracy at the requested epoch.'] }
}
