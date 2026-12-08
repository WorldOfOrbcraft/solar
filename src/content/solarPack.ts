import { useEffect, useState } from 'react'
import { fillContentOutline, parseContentPack, type ContentPack, type PackManifest } from '@dajiaohuang/orbcraft/content'
import { fetchVerifiedJson } from '@dajiaohuang/orbcraft/data/verified'
import { solarRegistry } from './solarWorld'

export const SOLAR_PACK_URL = `${import.meta.env.BASE_URL}packs/solar.json`
export const SOLAR_PACK_MANIFEST_URL = `${import.meta.env.BASE_URL}packs/solar.manifest.json`
const OUTLINE_URL = `${import.meta.env.BASE_URL}packs/solar.outline.json`
const CHUNKS_URL = `${import.meta.env.BASE_URL}packs/solar.chunks.json`
const LIMIT = 8 * 1024 * 1024

// One download and validation pass per page session for each file: the timeline, search,
// reference panels and comparison share them. A failed load is retried on the next call.
function once<T>(load: () => Promise<T>): () => Promise<T> {
  let pending: Promise<T> | undefined
  return () => pending ??= load().catch((error: unknown) => { pending = undefined; throw error })
}

/** The whole pack (the public download file). */
export const loadSolarPack = once(() => fetchVerifiedJson<ContentPack>({ url: SOLAR_PACK_URL }, { maximumBytes: LIMIT })
  .then(pack => parseContentPack(pack, { registry: solarRegistry })))

const loadChunkManifest = once(() => fetchVerifiedJson<PackManifest>({ url: CHUNKS_URL }, { maximumBytes: LIMIT }))

/**
 * The outline (`outlineContentPack` at build time): every item without its sources, claims
 * and long text. It says that something exists, never how well it is supported: show
 * evidence only from `useSolarItems`.
 */
export const loadSolarOutline = once(() => {
  // Every outline view asks for full items next: fetch their chunk index alongside.
  void loadChunkManifest().catch(() => undefined)
  return fetchVerifiedJson<ContentPack>({ url: OUTLINE_URL }, { maximumBytes: LIMIT })
    .then(pack => parseContentPack(pack, { registry: solarRegistry }))
})

const chunkLoads = new Map<string, () => Promise<ContentPack>>()
const loadedChunks = new Map<string, ContentPack>()

/** One chunk of `splitContentPack`, checked against the SHA-256 of the chunk manifest. */
function loadChunk(manifest: PackManifest, id: string): Promise<ContentPack> {
  let load = chunkLoads.get(id)
  if (!load) {
    const entry = manifest.chunks.find(chunk => chunk.id === id)
    if (!entry) return Promise.reject(new RangeError(`Unknown Solar pack chunk ${id}`))
    load = once(() => fetchVerifiedJson<ContentPack>(
      { url: `${import.meta.env.BASE_URL}packs/solar/${entry.id}-${entry.sha256.slice(0, 16)}.json`, sha256: entry.sha256, bytes: entry.bytes },
      { maximumBytes: LIMIT },
    ).then(pack => {
      const chunk = parseContentPack(pack, { registry: solarRegistry })
      loadedChunks.set(id, chunk)
      return chunk
    }))
    chunkLoads.set(id, load)
  }
  return load()
}

let filled: { key: string; pack: ContentPack } | undefined
/** The outline with the full items of every chunk fetched so far. */
function filledOutline(outline: ContentPack): ContentPack {
  const key = [...loadedChunks.keys()].sort().join('|')
  if (filled?.key !== key) filled = { key, pack: fillContentOutline(outline, [...loadedChunks.values()]).pack }
  return filled.pack
}

export type SolarPackState = { pack?: ContentPack; failed?: boolean }

export function useSolarPack(enabled = true): SolarPackState {
  return usePromise(enabled ? loadSolarPack : undefined)
}

export function useSolarOutline(): SolarPackState {
  return usePromise(loadSolarOutline)
}

function usePromise(load: (() => Promise<ContentPack>) | undefined): SolarPackState {
  const [state, setState] = useState<SolarPackState>({})
  useEffect(() => {
    if (!load) return
    let active = true
    load().then(pack => { if (active) setState({ pack }) }, () => { if (active) setState({ failed: true }) })
    return () => { active = false }
  }, [load])
  return state
}

/**
 * The outline with the full items behind `refs` (entities, events, dispersals): fetches
 * the chunks that hold them and returns the filled outline once all of them are in, so the
 * caller never mistakes an outline item's empty `claims` for "no evidence".
 */
export function useSolarItems(outline: ContentPack | undefined, refs: readonly string[]): SolarPackState {
  const key = JSON.stringify([...new Set(refs)].sort())
  const [state, setState] = useState<SolarPackState & { key?: string; outline?: ContentPack }>({})
  useEffect(() => {
    if (!outline) return
    let active = true
    loadChunkManifest()
      .then(manifest => Promise.all([...new Set((JSON.parse(key) as string[]).map(ref => manifest.index?.[ref]).filter((id): id is string => !!id))]
        .map(id => loadChunk(manifest, id))))
      .then(() => { if (active) setState({ key, outline, pack: filledOutline(outline) }) }, () => { if (active) setState({ key, outline, failed: true }) })
    return () => { active = false }
  }, [outline, key])
  return state.key === key && state.outline === outline ? state : {}
}

/**
 * Bodies by id with their full items and those of their IAU surface features, for the cited
 * parameter tables. `outline` lists every body with facts before the chunks arrive.
 */
export function useSolarBodies(ids: readonly string[]): SolarPackState & { outline?: ContentPack } {
  const { pack: outline, failed } = useSolarOutline()
  const refs = outline ? bodyRefs(outline, ids) : []
  const items = useSolarItems(outline, refs)
  return { outline, pack: items.pack, failed: failed || items.failed }
}

function bodyRefs(outline: ContentPack, ids: readonly string[]): string[] {
  const wanted = new Set((outline.entities ?? []).filter(entity => ids.includes(entity.id)).map(entity => entity.ref))
  const features = (outline.relations ?? []).filter(relation => relation.type === 'feature-of' && wanted.has(relation.to)).map(relation => relation.from)
  return [...wanted, ...features]
}
