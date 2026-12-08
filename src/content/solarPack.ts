import { useEffect, useState } from 'react'
import { parseContentPack, type ContentPack } from '@dajiaohuang/orbcraft/content'
import { fetchVerifiedJson } from '@dajiaohuang/orbcraft/data/verified'
import { solarRegistry } from './solarWorld'

export const SOLAR_PACK_URL = `${import.meta.env.BASE_URL}packs/solar.json`
export const SOLAR_PACK_MANIFEST_URL = `${import.meta.env.BASE_URL}packs/solar.manifest.json`

// One parsed pack per page session: the timeline, reference panels, comparison
// and search share a single download and validation pass.
let pending: Promise<ContentPack> | undefined

export function loadSolarPack(): Promise<ContentPack> {
  pending ??= fetchVerifiedJson<ContentPack>({ url: SOLAR_PACK_URL }, { maximumBytes: 8 * 1024 * 1024 })
    .then(pack => parseContentPack(pack, { registry: solarRegistry }))
    .catch((error: unknown) => {
      pending = undefined
      throw error
    })
  return pending
}

export type SolarPackState = { pack?: ContentPack; failed?: boolean }

export function useSolarPack(enabled = true): SolarPackState {
  const [state, setState] = useState<SolarPackState>({})
  useEffect(() => {
    if (!enabled) return
    let active = true
    loadSolarPack().then(pack => { if (active) setState({ pack }) }, () => { if (active) setState({ failed: true }) })
    return () => { active = false }
  }, [enabled])
  return state
}
