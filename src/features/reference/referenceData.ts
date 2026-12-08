import type { Claim, ContentEntity, ContentPack, SourceRecord } from '@dajiaohuang/orbcraft/content'
import { FACT_ORDER, FACT_PARAMETERS } from '../../content/bodyFacts'

export type BodyFact = {
  name: string
  value: number
  sigma?: number
  claim?: Claim
  source?: SourceRecord
}

export type SurfaceFeature = {
  entity: ContentEntity
  lon: number
  lat: number
  featureType?: string
  diameterKm?: number
  approvalYear?: number
  source?: SourceRecord
}

export type ReferenceIndex = {
  entities: Map<string, ContentEntity>
  facts: (bodyId: string) => BodyFact[]
  features: (bodyId: string) => SurfaceFeature[]
  bodiesWithFacts: ContentEntity[]
}

const cache = new WeakMap<ContentPack, ReferenceIndex>()

/** Builds per-body fact and feature lookups once per parsed pack. */
export function referenceIndex(pack: ContentPack): ReferenceIndex {
  const cached = cache.get(pack)
  if (cached) return cached
  const entities = new Map((pack.entities ?? []).map(entity => [entity.id, entity]))
  const claims = new Map(pack.claims.map(claim => [claim.id, claim]))
  const sources = new Map(pack.sources.map(source => [source.id, source]))
  const featuresByBody = new Map<string, SurfaceFeature[]>()
  const byRef = new Map((pack.entities ?? []).map(entity => [entity.ref, entity]))
  for (const relation of pack.relations ?? []) {
    if (relation.type !== 'feature-of') continue
    const feature = byRef.get(relation.from)
    const body = byRef.get(relation.to)
    const place = feature?.places?.[0]
    if (!feature || !body || !place || !('position' in place)) continue
    const [lon, lat] = place.position as [number, number]
    const claim = claims.get(place.claims?.[0] ?? '')
    const attributes = feature.attributes ?? {}
    const list = featuresByBody.get(body.id) ?? []
    list.push({
      entity: feature, lon, lat,
      featureType: typeof attributes.featureType === 'string' ? attributes.featureType : undefined,
      diameterKm: typeof attributes.diameterKm === 'number' ? attributes.diameterKm : undefined,
      approvalYear: typeof attributes.approvalYear === 'number' ? attributes.approvalYear : undefined,
      source: sources.get(claim?.links[0]?.sourceId ?? ''),
    })
    featuresByBody.set(body.id, list)
  }
  const index: ReferenceIndex = {
    entities,
    facts(bodyId) {
      const entity = entities.get(bodyId)
      const attributes = entity?.attributes ?? {}
      return FACT_ORDER.flatMap(name => {
        const value = attributes[name]
        if (typeof value !== 'number') return []
        const sigma = attributes[`${name}Sigma`]
        const claim = claims.get(`fact-${bodyId}-${name}`)
        return [{ name, value, sigma: typeof sigma === 'number' ? sigma : undefined, claim, source: sources.get(claim?.links[0]?.sourceId ?? '') }]
      })
    },
    features: (bodyId) => featuresByBody.get(bodyId) ?? [],
    bodiesWithFacts: (pack.entities ?? []).filter(entity => FACT_ORDER.some(name => typeof entity.attributes?.[name] === 'number')),
  }
  cache.set(pack, index)
  return index
}

export const parameterLabel = (name: string, language: 'en' | 'zh') => FACT_PARAMETERS[name]?.label[language] ?? name
