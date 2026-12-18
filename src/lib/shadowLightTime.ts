// Light time for the eclipse shadows, shared by the 2D surface map (src/lib/surfaceShadowSource.ts) and the 3D
// Explorer's globes (src/lib/observedShadow.ts). Pure: no stores, no three.js. The solver is Solar's own
// `receptionLightTime` (src/engine/ephemeris/receptionLightTime.ts): the receiver's centre is fixed at the reception
// instant, the emitter (the Sun) or the occulter (a moon, a planet) is taken where it was when the light that now
// reaches that centre left or passed it.
//
// Three outcomes, always labelled, never mixed silently:
// - 'retarded': the body's own state at the emission instant (an ephemeris evaluated again at t - τ);
// - 'velocity': no state at t - τ, but a state and a velocity at t: the straight line p(t) + v·(-τ). An estimate,
//   reported as one; the error is about ½·a·τ² (for the Moon seen from Earth, millimetres);
// - 'instantaneous': neither; the state at t, uncorrected (the Moon's shadow on Earth then lands about 30 km off).
//
// Units: positions in one length unit (`unitKm` km per unit; AU_IN_KM for Solar's AU), velocities in that unit per
// second, offsets in seconds of the caller's clock (Solar's UTC Julian day; within ±1 s of TDB seconds except when a
// leap second falls inside the light time, see docs/surface-shadow.md).
import { receptionLightTime } from '../engine/ephemeris/receptionLightTime.ts'

export type Xyz = { readonly x: number; readonly y: number; readonly z: number }
export type LightTimeMode = 'retarded' | 'velocity' | 'instantaneous'
export type LightTimeState = {
  /** Position used for the shadow (emission state for 'retarded' and 'velocity', the state at t otherwise). */
  position: Xyz
  /** Position at the reception instant t, as the scene draws it. */
  instantaneous: Xyz
  mode: LightTimeMode
  /** Centre-to-centre light time, s (for 'instantaneous', the range at t over c: what the correction would have used). */
  lightTimeSeconds: number
  /** Evaluations of `positionAt` beyond the one at t. */
  evaluations: number
}

/** Convergence of the light-time equation, s: 1 µs is 3 cm at 30 km/s, far below the shadows' other limits. */
export const LIGHT_TIME_TOLERANCE_SECONDS = 1e-6
const MAX_LIGHT_TIME_SECONDS = 86_400
const C_KM_PER_SECOND = 299_792.458

class NoState extends Error {}

/**
 * The state of one body for a shadow on `receiver` at the reception instant. `positionAt(offsetSeconds)` returns the
 * body's position at t + offset (offset ≤ 0) or null when there is none; null at offset 0 means the body is missing
 * and nothing is returned. `velocityPerSecond` (the body's velocity at t, in units per second) is used only when an
 * earlier state is unavailable.
 */
export function shadowLightTimeState(options: {
  receiver: Xyz
  positionAt: (offsetSeconds: number) => Xyz | null
  velocityPerSecond?: Xyz | null
  unitKm: number
}): LightTimeState | null {
  const { receiver, positionAt, velocityPerSecond, unitKm } = options
  if (!(unitKm > 0) || ![receiver.x, receiver.y, receiver.z].every(Number.isFinite)) throw new RangeError('Invalid light-time receiver or unit')
  const now = positionAt(0)
  if (!now || ![now.x, now.y, now.z].every(Number.isFinite)) return null
  const observerPositionKm = [receiver.x * unitKm, receiver.y * unitKm, receiver.z * unitKm] as const
  let evaluations = 0
  const solve = (at: (offset: number) => Xyz | null) => receptionLightTime({
    observerPositionKm, elapsedTdbSeconds: 0, maxLightTimeSeconds: MAX_LIGHT_TIME_SECONDS, toleranceSeconds: LIGHT_TIME_TOLERANCE_SECONDS,
    targetPositionKm: offset => {
      const p = offset === 0 ? now : at(offset)
      if (!p) throw new NoState()
      return [p.x * unitKm, p.y * unitKm, p.z * unitKm]
    },
  })
  const result = (mode: LightTimeMode, solved: ReturnType<typeof solve>): LightTimeState => ({
    position: { x: receiver.x + solved.positionKm[0] / unitKm, y: receiver.y + solved.positionKm[1] / unitKm, z: receiver.z + solved.positionKm[2] / unitKm },
    instantaneous: now, mode, lightTimeSeconds: solved.lightTimeSeconds, evaluations,
  })
  try {
    return result('retarded', solve(offset => { evaluations++; return positionAt(offset) }))
  } catch (error) {
    if (!(error instanceof NoState)) throw error
  }
  const v = velocityPerSecond
  if (v && [v.x, v.y, v.z].every(Number.isFinite)) {
    return result('velocity', solve(offset => ({ x: now.x + v.x * offset, y: now.y + v.y * offset, z: now.z + v.z * offset })))
  }
  const rangeKm = Math.hypot(now.x - receiver.x, now.y - receiver.y, now.z - receiver.z) * unitKm
  return { position: now, instantaneous: now, mode: 'instantaneous', lightTimeSeconds: rangeKm / C_KM_PER_SECOND, evaluations }
}

/** Emission minus reception position (units of the input): what light time adds to a body drawn at its state at t. */
export function lightTimeOffset(state: LightTimeState): [number, number, number] {
  return [state.position.x - state.instantaneous.x, state.position.y - state.instantaneous.y, state.position.z - state.instantaneous.z]
}
