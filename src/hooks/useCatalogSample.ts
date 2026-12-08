import { useEffect, useState } from 'react'
import { yieldToEventLoop } from '@dajiaohuang/orbcraft/data/concurrency'
import { loadAsteroidSample, loadCatalogSummary } from '../lib/catalogLoader'
import { resolveCatalogSampleProfile } from '../lib/catalogSampleProfile'
import { classifyRenderDevice } from '../lib/renderBudget'
import { catalogActions, catalogStore } from '../state/catalog-store'
import type { AsteroidManifest, CatalogSampleProfile } from '../types'
import { PRODUCT_PROFILE, PREVIEW_PROFILE } from '../lib/productAvailability'
import { SEGMENTED_WEB } from '../lib/webExecution'

export function catalogSampleSize(): CatalogSampleProfile {
  if (PRODUCT_PROFILE === 'preview') return PREVIEW_PROFILE.catalog.profile as CatalogSampleProfile
  if (SEGMENTED_WEB) return 'mobile'
  return classifyRenderDevice(
    window.innerWidth,
    window.matchMedia('(pointer: coarse) and (max-width: 1180px)').matches,
  )
}

/**
 * Starts the sample and summary loads the catalog's first screen will ask for, so that they run
 * while the dataset provenance is still loading; the hook then joins the same cached loads.
 */
export function preloadCatalogSample(manifest: AsteroidManifest) {
  const state = catalogStore.getState()
  const resolution = resolveCatalogSampleProfile(manifest, {
    profile: state.requestedSampleProfile,
    count: state.requestedSampleCount,
    countRaw: state.requestedSampleCountRaw,
    invalid: state.requestedSampleInvalid,
  }, catalogSampleSize())
  if (!resolution.sample) return
  void loadAsteroidSample(manifest, resolution.sample.profile).catch(() => undefined)
  void loadCatalogSummary(manifest).catch(() => undefined)
}

export function useCatalogSample(enabled = true) {
  const [viewportProfile, setViewportProfile] = useState<CatalogSampleProfile>(() =>
    typeof window === 'undefined' && PRODUCT_PROFILE !== 'preview' ? 'desktop' : catalogSampleSize())
  const manifest = catalogStore.useStore((state) => state.manifest)
  const baseSampleKey = catalogStore.useStore((state) => state.baseSampleKey)
  const requestedSampleProfile = catalogStore.useStore((state) => state.requestedSampleProfile)
  const requestedSampleCount = catalogStore.useStore((state) => state.requestedSampleCount)
  const requestedSampleCountRaw = catalogStore.useStore((state) => state.requestedSampleCountRaw)
  const requestedSampleInvalid = catalogStore.useStore((state) => state.requestedSampleInvalid)

  useEffect(() => {
    if (PRODUCT_PROFILE === 'preview') return undefined
    const coarseLandscape = window.matchMedia('(pointer: coarse) and (max-width: 1180px)')
    const updateProfile = () => setViewportProfile(catalogSampleSize())
    window.addEventListener('resize', updateProfile)
    coarseLandscape.addEventListener('change', updateProfile)
    updateProfile()
    return () => {
      window.removeEventListener('resize', updateProfile)
      coarseLandscape.removeEventListener('change', updateProfile)
    }
  }, [])

  useEffect(() => {
    if (!enabled || !manifest) return
    const resolution = resolveCatalogSampleProfile(manifest, {
      profile: requestedSampleProfile,
      count: requestedSampleCount,
      countRaw: requestedSampleCountRaw,
      invalid: requestedSampleInvalid,
    }, viewportProfile)
    if (resolution.error) {
      catalogActions.patch({
        baseSampleKey: null,
        baseSampleProfile: null,
        baseSampleRecords: [],
        sampleLoading: false,
        sampleLoadError: null,
        sampleError: resolution.error,
      })
      return
    }
    if (!resolution.sample) {
      catalogActions.patch({ sampleError: null })
      return
    }
    const { profile, key } = resolution.sample
    if (baseSampleKey === key) {
      if (catalogStore.getState().sampleError) catalogActions.patch({ sampleError: null })
      return
    }
    const controller = new AbortController()
    // Sample transport must not finish or clear errors from independent search,
    // paging or exact-scan work in the catalog workspace.
    catalogActions.patch({ sampleLoading: true, sampleLoadError: null, sampleError: null })
    const summaryLoad = loadCatalogSummary(manifest, controller.signal)
    // The summary is small and the dataset card's largest text: show it once it is in,
    // without waiting for the sample rows.
    void summaryLoad.then(summary => {
      if (!controller.signal.aborted && catalogStore.getState().manifest?.version === manifest.version) catalogActions.patch({ summary })
    }, () => undefined)
    void Promise.all([loadAsteroidSample(manifest, profile, controller.signal), summaryLoad]).then(async ([records, summary]) => {
      // Decoding the rows and rendering them are two long tasks, not one.
      await yieldToEventLoop()
      if (controller.signal.aborted || catalogStore.getState().manifest?.version !== manifest.version) return
      catalogActions.setBaseSample(profile, key, records, summary)
      catalogActions.patch({ sampleLoading: false })
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) catalogActions.patch({
        sampleLoading: false,
        sampleLoadError: error instanceof Error ? error.message : String(error),
      })
      controller.abort()
    })
    return () => { controller.abort(); catalogActions.patch({ sampleLoading: false }) }
  }, [baseSampleKey, enabled, manifest, requestedSampleCount, requestedSampleCountRaw, requestedSampleInvalid, requestedSampleProfile, viewportProfile])
}
