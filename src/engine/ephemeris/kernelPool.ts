import { isSha256Hex } from '@dajiaohuang/orbcraft/data/verified'
import { memoMap } from '@dajiaohuang/orbcraft/data/cache'
import type { SpkKernel, SpkSegment } from './spk'
import type { Vector3 } from '../../types'

export type GeometricState = { position: Vector3; velocity: Vector3 }
export type LoadedKernel = {
  id: string; kernel: SpkKernel;
  /** Manifest digest of the exact bytes parsed into this kernel. */
  sha256?: string;
  /** Ordered, complete dependency pool; the root itself is appended last. */
  solutionKernelIds?: readonly string[];
  /** Available inside explicit pools, never an implicit root override. */
  dependencyOnly?: boolean;
}
export type SourceChainSegment = {
  kernelId: string; kernelSha256: string; target: number; center: number;
  frame: number; type: number; startEt: number; endEt: number;
}
/** A scan must not acquire/drop a kernel halfway through a curve or event
 * bracket: that discontinuity can manufacture an extremum. Each target must
 * have gap-free coverage for the whole interval, including adjacent original
 * backward/forward integration segments. The file set stays fixed throughout. */
export function kernelsCoveringInterval(kernels: readonly LoadedKernel[], startEt: number, endEt: number) {
  if (!Number.isFinite(startEt) || !Number.isFinite(endEt) || endEt < startEt) return []
  return kernels.filter(({ kernel }) => {
    if (kernel.coversAllTargetsForInterval) return kernel.coversAllTargetsForInterval(startEt, endEt)
    // Group once rather than rescanning every segment for every target. Sort
    // only these private arrays for lightweight structural kernel adapters.
    const byTarget = new Map<number, SpkSegment[]>()
    for (const segment of kernel.segments) {
      const group = byTarget.get(segment.target)
      if (group) group.push(segment)
      else byTarget.set(segment.target, [segment])
    }
    if (!byTarget.size) return false
    for (const segments of byTarget.values()) {
      segments.sort((a, b) => a.startEt - b.startEt)
      let coveredUntil = startEt
      let started = false
      for (const segment of segments) {
        if (segment.endEt < startEt) continue
        if (segment.startEt > coveredUntil) break
        started = true
        coveredUntil = Math.max(coveredUntil, segment.endEt)
        if (coveredUntil >= endEt) break
      }
      if (!(started && coveredUntil >= endEt)) return false
    }
    return true
  })
}
const ZERO = Object.freeze({ x: 0, y: 0, z: 0 })
const OBLIQUITY = 84381.448 / 3600 * Math.PI / 180
const add = (a: Vector3, b: Vector3): Vector3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z })
const subtract = (a: Vector3, b: Vector3): Vector3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z })
const coversTargetAt = (kernel: SpkKernel, target: number, et: number) =>
  kernel.coversTargetAt?.(target, et) ?? kernel.segments.some(segment => segment.target === target && segment.startEt <= et && segment.endEt >= et)

/** J2000 equatorial -> ECLIPJ2000, the fixed NAIF frame 17 rotation. */
export function toEcliptic(vector: Vector3, frame: number): Vector3 {
  if (frame === 17) return vector
  if (frame !== 1) throw new Error(`Unsupported SPK reference frame ${frame}`)
  return {
    x: vector.x,
    y: Math.cos(OBLIQUITY) * vector.y + Math.sin(OBLIQUITY) * vector.z,
    z: -Math.sin(OBLIQUITY) * vector.y + Math.cos(OBLIQUITY) * vector.z,
  }
}

/** One epoch, one pool snapshot. Units remain km and km/s until the app boundary. */
export function createKernelResolver(sourceKernels: readonly LoadedKernel[], et: number) {
  if (!Number.isFinite(et)) throw new RangeError('Ephemeris time must be finite')
  // Own selection metadata for this epoch. Caller list edits or dependency
  // changes must not make the lazy contexts disagree with already cached states.
  const kernels = sourceKernels.map(({ id, kernel, sha256, solutionKernelIds, dependencyOnly }) => ({
    id, kernel, sha256, solutionKernelIds: solutionKernelIds?.slice(), dependencyOnly,
  }))
  const byId = new Map(kernels.map(kernel => [kernel.id, kernel]))
  if (byId.size !== kernels.length) throw new Error('Duplicate SPK kernel identity')
  // Legacy unbound sources cannot acquire new dependency-only cores or new
  // explicitly bound satellite solutions merely because another body loaded.
  const legacy = kernels.filter(kernel => !kernel.dependencyOnly && kernel.solutionKernelIds === undefined)
  // Every memo below lives for this one epoch and pool snapshot.
  // A context is 'legacy' or `root:<id>`; its pool is built on first use.
  const contexts = memoMap((context: string): readonly LoadedKernel[] | null => {
    if (context === 'legacy') return legacy
    const root = byId.get(context.slice(5))!
    const ids = root.solutionKernelIds!
    if (ids.includes(root.id) || new Set(ids).size !== ids.length) throw new Error('Invalid explicit SPK dependency pool')
    return ids.every(id => byId.has(id)) ? [...ids.map(id => byId.get(id)!), root] : null
  })
  const visiting = new Set<string>()
  const chainVisiting = new Set<string>()
  const contextFor = memoMap((target: number): string => {
    for (let index = kernels.length - 1; index >= 0; index--) {
      const root = kernels[index]
      if (root.dependencyOnly || !coversTargetAt(root.kernel, target, et)) continue
      if (root.solutionKernelIds === undefined) return 'legacy'
      const key = `root:${root.id}`
      // Validate the explicit pool when the target first selects it.
      contexts(key)
      return key
    }
    return 'legacy'
  })
  const observerCoverage = memoMap((context: string) => memoMap((observer: number) =>
    contexts(context)?.some(({ kernel }) => coversTargetAt(kernel, observer, et)) ?? false))
  const resolveIn = (target: number, context: string): GeometricState | null => {
    if (target === 0) return { position: ZERO, velocity: ZERO }
    if (!contexts(context)) return null
    return states(context)(target)
  }
  const states = memoMap((context: string) => memoMap((target: number): GeometricState | null => {
    const pool = contexts(context)!
    const key = `${context}/${target}`
    if (visiting.has(key) || visiting.size > 32) throw new Error('Cyclic or excessively deep SPK center chain')
    visiting.add(key)
    try {
      for (let index = pool.length - 1; index >= 0; index--) {
        const state = pool[index].kernel.evaluate(target, et)
        if (!state) continue
        const center = resolveIn(state.center, context)
        // A higher-priority segment with a missing center is not permission to
        // silently substitute a different model or an older kernel.
        return center ? {
          position: add(center.position, toEcliptic(state.position, state.frame)),
          velocity: add(center.velocity, toEcliptic(state.velocity, state.frame)),
        } : null
      }
      return null
    } finally { visiting.delete(key) }
  }))
  const resolveChainIn = (target: number, context: string): readonly SourceChainSegment[] | null => {
    if (target === 0) return Object.freeze([])
    if (!contexts(context)) return null
    return chains(context)(target)
  }
  const chains = memoMap((context: string) => memoMap((target: number): readonly SourceChainSegment[] | null => {
    const pool = contexts(context)!
    const key = `${context}/${target}`
    if (chainVisiting.has(key) || chainVisiting.size > 32) throw new Error('Cyclic or excessively deep SPK source chain')
    chainVisiting.add(key)
    try {
      for (let index = pool.length - 1; index >= 0; index--) {
        const loaded = pool[index]
        const state = loaded.kernel.evaluate(target, et)
        if (!state) continue
        // evaluate() follows DAF's last-covering-segment precedence. Match that
        // returned center/frame while scanning backward to retain the selected
        // descriptor, including its type and exact interval.
        let selected: SpkSegment | undefined
        for (let n = loaded.kernel.segments.length - 1; n >= 0; n--) {
          const segment = loaded.kernel.segments[n]
          if (segment.target === target && segment.center === state.center && segment.frame === state.frame && segment.startEt <= et && segment.endEt >= et) {
            selected = segment
            break
          }
        }
        if (!selected || !loaded.sha256 || !isSha256Hex(loaded.sha256)) return null
        const parent = resolveChainIn(state.center, context)
        if (!parent) return null
        return Object.freeze([{ kernelId: loaded.id, kernelSha256: loaded.sha256, target,
          center: selected.center, frame: selected.frame, type: selected.type,
          startEt: selected.startEt, endEt: selected.endEt }, ...parent])
      }
      return null
    } finally { chainVisiting.delete(key) }
  }))
  const barycentric = (target: number): GeometricState | null => {
    const state = resolveIn(target, contextFor(target))
    // Public results are caller-owned; internal center-chain cache entries stay
    // private, including the shared SSB origin.
    return state ? { position: { ...state.position }, velocity: { ...state.velocity } } : null
  }
  return {
    barycentric,
    /** Actual recursively selected segment lineage for this same epoch/pool. */
    sourceChain(target: number): readonly SourceChainSegment[] | null {
      return resolveChainIn(target, contextFor(target))
    },
    /** The observer lineage chosen by relative(), including source-local centers. */
    relativeSourceChains(target: number, observer: number) {
      const context = contextFor(target)
      const observerInPool = observerCoverage(context)(observer)
      return { target: resolveChainIn(target, context),
        observer: resolveChainIn(observer, observer === 0 || observerInPool ? context : contextFor(observer)) }
    },
    relative(target: number, observer: number): GeometricState | null {
      const context = contextFor(target)
      const body = resolveIn(target, context)
      // Sun and included parent centers use the exact same source pool. An
      // unrelated observer may require its independently declared solution;
      // that comparison is not a claim of a single global dynamical fit.
      const observerInPool = observerCoverage(context)(observer)
      const center = observer === 0 || observerInPool ? resolveIn(observer, context) : resolveIn(observer, contextFor(observer))
      if (!body || !center) return null
      return { position: subtract(body.position, center.position), velocity: subtract(body.velocity, center.velocity) }
    },
  }
}
