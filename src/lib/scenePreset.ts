import { type ScenePreset,type ScenePresetCatalogSelection } from '../data/presets'
import type { SimulationState } from '../state/simulation-store'
import type { BodyId } from '../types'
import type { AppUrlState } from './urlState'

export type ScenePresetApplication = {
  julianDay: number
  selectedIds: BodyId[]
  focusedId: BodyId | null
  route: ScenePreset['route']
  elementPlot: ScenePreset['elementPlot']
  catalogSelection?: ScenePresetCatalogSelection
  simulation: Pick<SimulationState, 'referenceId' | 'comparisonEnabled' | 'historyDays' | 'viewMode' | 'zoom' | 'viewOffset'>
}

export function buildScenePresetApplication(preset: ScenePreset): ScenePresetApplication {
  const selectedIds = [...preset.selectedMajorBodyIds]
  return {
    julianDay: preset.julianDay,
    selectedIds,
    focusedId: selectedIds.includes('earth') ? 'earth' : selectedIds[0] ?? null,
    route: preset.route,
    elementPlot: preset.elementPlot,
    ...(preset.catalogSelection ? { catalogSelection: {
      ...preset.catalogSelection,
      filters: structuredClone(preset.catalogSelection.filters),
    } } : {}),
    simulation: {
      referenceId: preset.referenceId,
      comparisonEnabled: false,
      historyDays: preset.historyDays,
      viewMode: preset.viewMode,
      zoom: preset.zoomLevel,
      viewOffset: { x: 0, y: 0 },
    },
  }
}

export function buildScenePresetUrlState(preset: ScenePreset, lang: 'zh' | 'en'): AppUrlState {
  const catalog = preset.catalogSelection
  return {
    route: preset.route ?? 'explorer',
    ...(catalog ? {
      dataset: catalog.datasetVersion,
      mode: catalog.datasetMode,
      catalogSample: catalog.sampleProfile,
      catalogSampleCount: catalog.sampleCount,
      filter: catalog.filters.orbitClass,
      search: catalog.filters.query,
      aRange: [...catalog.filters.semiMajorAxis] as [number, number],
      eRange: [...catalog.filters.eccentricity] as [number, number],
      iRange: [...catalog.filters.inclination] as [number, number],
      hRange: [...catalog.filters.absoluteMagnitude] as [number, number],
      hStatus: catalog.filters.magnitudeStatus,
      qRange: [...catalog.filters.perihelion] as [number, number],
    } : {}),
    ref: preset.referenceId,
    bodies: [...preset.selectedMajorBodyIds],
    jd: preset.julianDay,
    zoom: preset.zoomLevel,
    history: preset.historyDays,
    view: preset.viewMode,
    preset: preset.id,
    plot: preset.elementPlot,
    lang,
  }
}
