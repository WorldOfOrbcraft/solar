// The measured surface pack as a static, same-origin resource of the site: `<base>packs/solar/surfaces/manifest.json`
// and the level files it lists (checksum-pinned there). Orbcraft's `solar/surface` reader and the manifest are loaded
// only when a body that has a measured surface is first looked at, never with the first screen.
//
// One reader per pack URL and cache budget is shared by every view that shows the pack (the 3D globes and the 2D surface
// map), so a level read for one is not downloaded or decoded again for the other. Each view holds a reference. When the
// last one lets go the reader is kept for a short idle time (`OBSERVED_IDLE_MS`), so that closing a layer and opening it
// again, or a map closing while a globe opens, reuses the levels already read; after that the reader and its caches are
// dropped. A view that is replaced by one with another cache budget (a quality change) lets go at once.
import type { ObservedBudget } from './observedSurface.ts'
import type { ObservedPack, ObservedReader } from './observedSurfaceLoader.ts'

/** `<BASE_URL>packs/solar/surfaces`, without a trailing slash. */
export function observedPackUrl(baseUrl: string) {
  return `${baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`}packs/solar/surfaces`
}

/** How long an unused reader (and the levels it holds) stays after its last view let go. */
export const OBSERVED_IDLE_MS = 30_000

type Shared = {
  key: string
  packUrl: string
  pack: Promise<ObservedPack>
  users: number
  abort: AbortController
  settled: ObservedPack | null
  idle: ReturnType<typeof setTimeout> | null
  /** Levels this reader has returned (`kind:body:width`, oldest first); a hint for jumping straight to a held level. */
  resolved: { image: Set<string>; elevation: Set<string> }
}
const shared = new Map<string, Shared>()

/** The number of views holding a shared reader of a pack (0 when none is open; a reader waiting out its idle time has none). For checks. */
export function observedPackUsers(packUrl: string) {
  let users = 0
  for (const entry of shared.values()) if (entry.packUrl === packUrl) users += entry.users
  return users
}
/** The number of readers of a pack that are alive: held by a view or waiting out the idle time. For checks. */
export function observedPackReaders(packUrl: string) {
  let readers = 0
  for (const entry of shared.values()) if (entry.packUrl === packUrl) readers++
  return readers
}

function retire(entry: Shared) {
  if (entry.idle) { clearTimeout(entry.idle); entry.idle = null }
  if (shared.get(entry.key) === entry) shared.delete(entry.key)
  entry.abort.abort()
  entry.settled?.reader.dispose()
}

function release(entry: Shared, immediate: boolean, idleMs: number) {
  entry.users--
  if (entry.users > 0 || shared.get(entry.key) !== entry) return
  if (immediate || !(idleMs > 0)) { retire(entry); return }
  entry.idle = setTimeout(() => retire(entry), idleMs)
  // A waiting reader must not keep a Node process (the checks) alive.
  ;(entry.idle as { unref?: () => void }).unref?.()
}

/** A claim of "held" must not outlive an eviction: with fewer entries cached than claims, the oldest claims go. */
function prune(claims: Set<string>, cached: number | undefined) {
  if (cached === undefined) return
  for (const key of claims) { if (claims.size <= cached) break; claims.delete(key) }
}

/**
 * A loader for `ObservedSurfaceManager` over the shared reader of `packUrl`. The first view of a cache budget sizes the
 * reader's download caches from it (later views of the same budget share it as it is); each returned pack's
 * `reader.dispose()` only releases that view's hold. A failed manifest is forgotten, so the next request tries again.
 */
export function observedPackLoader(packUrl: string, fetchManifest: typeof fetch = (...args) => fetch(...args),
  importReader: () => Promise<typeof import('@dajiaohuang/orbcraft/solar/surface')> = () => import('@dajiaohuang/orbcraft/solar/surface'),
  { idleMs = OBSERVED_IDLE_MS }: { idleMs?: number } = {}) {
  return async (budget: ObservedBudget, signal: AbortSignal): Promise<ObservedPack> => {
    const key = `${packUrl}\n${budget.imageCacheBytes}\n${budget.terrainCacheBytes}`
    let entry = shared.get(key)
    if (!entry) {
      const abort = new AbortController()
      const created = { key, packUrl, users: 0, abort, settled: null, idle: null, resolved: { image: new Set(), elevation: new Set() } } as unknown as Shared
      created.pack = (async () => {
        const [api, response] = await Promise.all([importReader(), fetchManifest(`${packUrl}/manifest.json`, { signal: abort.signal })])
        if (!response.ok) throw new Error(`The measured surface manifest is unavailable (HTTP ${response.status})`)
        const manifest = await response.json() as Parameters<typeof api.createSolarSurfaces>[0]
        abort.signal.throwIfAborted()
        const reader = api.createSolarSurfaces(manifest, { baseUrl: packUrl, polarWaterCorrection: true, imageBytes: budget.imageCacheBytes, terrainBytes: budget.terrainCacheBytes })
        const pack = { reader, elevationGrid: api.surfaceElevationGrid }
        created.settled = pack
        if (abort.signal.aborted) reader.dispose()
        return pack
      })()
      created.pack.catch(() => { if (shared.get(key) === created) shared.delete(key) })
      shared.set(key, created)
      entry = created
    }
    const held = entry
    if (held.idle) { clearTimeout(held.idle); held.idle = null }
    held.users++
    let released = false
    const drop = (immediate = false) => { if (!released) { released = true; release(held, immediate, idleMs) } }
    const onAbort = () => drop(true)
    signal.addEventListener('abort', onAbort, { once: true })
    try {
      const pack = await held.pack
      signal.throwIfAborted()
      signal.removeEventListener('abort', onAbort)
      const surfaceId = (body: number | string) => pack.reader.surface(body)?.id ?? String(body)
      const water = pack.reader.waterMask
      const reader: ObservedReader = {
        surface: body => pack.reader.surface(body),
        cloudImage: pack.reader.cloudImage,
        image: async (body, width, readSignal, limit) => {
          const image = await pack.reader.image(body, width, readSignal, limit)
          if (image && !released) {
            const read = 'naturalWidth' in image ? image.naturalWidth : image.width
            held.resolved.image.delete(`${surfaceId(body)}:${read}`)
            held.resolved.image.add(`${surfaceId(body)}:${read}`)
            prune(held.resolved.image, (pack.reader as { stats?: { images?: { entries?: number } } }).stats?.images?.entries)
          }
          return image
        },
        elevation: async (body, width, readSignal, limit) => {
          const elevation = await pack.reader.elevation(body, width, readSignal, limit)
          if (elevation && !released) {
            held.resolved.elevation.delete(`${surfaceId(body)}:${elevation.level.width}`)
            held.resolved.elevation.add(`${surfaceId(body)}:${elevation.level.width}`)
            prune(held.resolved.elevation, (pack.reader as { stats?: { terrain?: { entries?: number } } }).stats?.terrain?.entries)
          }
          return elevation
        },
        // Static water coverage: only read when a view asks for it (the compare discs, the 3D globe's glint); exact widths only.
        ...(water ? { waterMask: (body: number | string, width: number, readSignal?: AbortSignal) => water.call(pack.reader, body, width, readSignal) } : {}),
        cached: (body, kind, width) => !released && held.resolved[kind].has(`${surfaceId(body)}:${width}`),
        dispose: (immediate = false) => drop(immediate),
      }
      return { reader, elevationGrid: pack.elevationGrid }
    } catch (error) {
      drop(true)
      throw error
    }
  }
}
