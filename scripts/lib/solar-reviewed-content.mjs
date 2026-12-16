// Adds the reviewed mission events, body parameters and IAU surface features
// (scripts/lib/solar-content.json, produced by scripts/content/apply-reviews.mjs)
// to the Solar content pack. Every value carries its source and verbatim excerpt.
import { fromDate } from '@dajiaohuang/orbcraft/content'
import { label } from '../../src/content/solarWorld.ts'
import { FACT_PARAMETERS } from '../../src/content/bodyFacts.ts'
import content from './solar-content.json' with { type: 'json' }

export const reviewedContent = content

const sourceIdFor = (url) => {
  const clean = url.replace(/^https?:\/\//, '').replace(/[#?].*$/, '').replace(/\/$/, '')
  return 'web-' + clean.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 96)
}

const formatNumber = (value) => String(value)

/**
 * @param {object} context exporter state and helpers
 */
export function addReviewedContent({ ref, entities, addEntity, entityRef, cite, claims, sources, relations, events, frames }) {
  const frameRadius = new Map(frames.map(frame => [frame.id, frame.radiusStatus === 'known']))
  const ensureSource = (source) => {
    const id = sourceIdFor(source.url)
    if (!sources.has(id)) sources.set(id, { id, title: source.title, url: source.url })
    return id
  }
  const quoted = (claimId, sourceId, quote) => {
    const claim = claims.at(-1)
    if (claim.id !== claimId) throw new Error(`Unexpected claim ${claim.id}`)
    for (const link of claim.links) if (link.sourceId === sourceId && quote) link.quote = quote
    return claimId
  }

  // Targets introduced by events (comets and asteroids not in the ephemeris registry).
  for (const event of content.events.filter(event => event.target === 'new')) {
    const target = event.newTarget
    if (entities.has(target.id)) continue
    const sbdb = { title: `JPL Small-Body Database · ${target.designation}`, url: `https://ssd.jpl.nasa.gov/tools/sbdb_lookup.html#/?sstr=${encodeURIComponent(target.designation)}` }
    const id = `sbdb-${target.id}`
    sources.set(id, { id, ...sbdb })
    addEntity(target.id, target.type, label(target.designation, target.zh), [id], { aliases: [label(target.en, target.zh)] })
  }

  const craftMissions = new Set()
  for (const event of content.events) {
    const { mission, spacecraft, discoverer } = event
    if (discoverer) {
      if (!entities.has(discoverer.id)) addEntity(discoverer.id, 'discoverer', label(discoverer.en, discoverer.zh), [ensureSource(event.source)])
      continue
    }
    const missionId = `mission-${mission.id}`
    if (!entities.has(missionId)) addEntity(missionId, 'mission', label(mission.en, mission.zh), [ensureSource(event.source)])
    if (!entities.has(spacecraft.id)) addEntity(spacecraft.id, 'spacecraft', label(spacecraft.en, spacecraft.zh), [ensureSource(event.source)])
    const id = `${missionId}-${spacecraft.id}`
    if (!craftMissions.has(id) && !relations.some(relation => relation.id === id)) {
      craftMissions.add(id)
      const missionEntity = entities.get(missionId)
      relations.push({ id, type: 'carries-out', from: entityRef(spacecraft.id), to: missionEntity.ref, claims: missionEntity.claims })
    }
  }

  for (const event of content.events) {
    const target = event.target === 'new' ? event.newTarget.id : event.target
    const reference = ref('event', event.id)
    const sourceId = ensureSource(event.source)
    const claimId = quoted(cite(reference, `event-${event.id}`, event.title, [sourceId]), sourceId, event.source.quote)
    const targetRef = entityRef(target)
    const actorRef = entityRef((event.discoverer ?? event.spacecraft).id)
    const time = fromDate(event.date)
    const participants = [{ ref: targetRef, role: 'target' }, { ref: actorRef, role: 'source' }]
    if (event.mission) participants.push({ ref: entityRef(`mission-${event.mission.id}`), role: 'context' })
    events.push({
      id: event.id, ref: reference, time, kind: event.kind, title: event.title,
      ...(frameRadius.has(target) ? { frame: target } : {}), participants, claims: [claimId],
    })
    if (event.kind === 'discovery') relations.push({ id: event.id, type: 'discovered-by', from: targetRef, to: actorRef, time, claims: [claimId] })
    else if (event.kind !== 'launch') relations.push({ id: event.id, type: 'visited-by', from: targetRef, to: actorRef, time, claims: [claimId] })
  }

  for (const fact of content.facts) {
    const definition = FACT_PARAMETERS[fact.parameter]
    if (!definition) throw new RangeError(`Unknown parameter ${fact.parameter}`)
    const entity = entities.get(fact.body)
    if (!entity) throw new RangeError(`Missing body ${fact.body}`)
    const unit = fact.unit === 'au' || fact.unit === 'km' ? fact.unit : definition.unit
    if (fact.parameter !== 'semiMajorAxis' && fact.unit !== definition.unit) throw new RangeError(`${fact.body}/${fact.parameter}: unit ${fact.unit}`)
    const sourceId = ensureSource(fact.source)
    const sigma = typeof fact.uncertainty === 'number' ? ` ± ${formatNumber(fact.uncertainty)}` : ''
    const unitText = unit === '1' ? '' : ` ${unit}`
    const claimId = quoted(cite(entity.ref, `fact-${fact.body}-${fact.parameter}`, label(
      `${definition.label.en}: ${formatNumber(fact.value)}${sigma}${unitText}.`,
      `${definition.label.zh}：${formatNumber(fact.value)}${sigma}${unitText}。`,
    ), [sourceId]), sourceId, fact.source.quote)
    entity.attributes ??= {}
    entity.attributes[fact.parameter] = fact.value
    if (sigma) entity.attributes[`${fact.parameter}Sigma`] = fact.uncertainty
    if (fact.parameter === 'semiMajorAxis') entity.attributes.semiMajorAxisUnit = unit
    entity.claims.push(claimId)
  }

  for (const feature of content.features) {
    const body = entities.get(feature.body)
    if (!body) throw new RangeError(`Missing body ${feature.body}`)
    if (!frameRadius.get(feature.body)) throw new RangeError(`Feature ${feature.id} needs a known-radius frame for ${feature.body}`)
    const longitude = ((feature.lonEast + 540) % 360) - 180
    const position = [Number(longitude.toFixed(6)), feature.lat]
    const sourceId = ensureSource(feature.source)
    const featureRef = ref('feature', feature.id)
    const coordinateClaim = quoted(cite(featureRef, `coordinates-${feature.id}`, label(
      `${feature.name.en}: centre ${feature.lat}° N, ${feature.lonEast}° E (${feature.coordinateSystem}).`,
      `${feature.name.zh}：中心 ${feature.lat}°N，${feature.lonEast}°E（${feature.coordinateSystem}）。`,
    ), [sourceId]), sourceId, feature.source.quote)
    const entity = addEntity(feature.id, 'feature', feature.name, [sourceId], {
      ...(feature.minimumMapZoom !== undefined ? { summary: label(
        `${feature.featureType} on ${body.name.en}. IAU approval: ${feature.approvalYear}. Gazetteer centre: ${Math.abs(feature.lat)}? ${feature.lat < 0 ? 'S' : 'N'}, ${feature.lonEast}? E.`,
        `${body.name.zh}地貌（IAU 类型：${feature.featureType}）。IAU 于 ${feature.approvalYear} 年批准此名。辞典中心：${Math.abs(feature.lat)}? ${feature.lat < 0 ? 'S' : 'N'}，${feature.lonEast}? E。`,
      ) } : {}),
      places: [{ kind: 'place', frame: feature.body, position, label: feature.name, ref: featureRef, claims: [coordinateClaim] }],
      attributes: {
        featureType: feature.featureType,
        ...(feature.minimumMapZoom !== undefined ? { minimumMapZoom: feature.minimumMapZoom } : {}),
        ...(typeof feature.diameterKm === 'number' && feature.diameterKm > 0 ? { diameterKm: feature.diameterKm } : {}),
        ...(typeof feature.approvalYear === 'number' ? { approvalYear: feature.approvalYear } : {}),
      },
    })
    entity.claims.push(coordinateClaim)
    relations.push({ id: `feature-${feature.id}`, type: 'feature-of', from: entity.ref, to: body.ref, claims: [coordinateClaim] })
  }
}

// Plain CSV downloads of the reviewed records, one row per record, with the source
// URL and the quoted source text so every value can be traced without the pack.
const csvCell = (value) => {
  if (value === null || value === undefined) return ''
  const text = String(value)
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}
const csv = (columns, rows) => [columns.join(','), ...rows.map(row => columns.map(column => csvCell(row[column])).join(','))].join('\n') + '\n'

export function reviewedCsvFiles() {
  return {
    'solar-events.csv': csv(
      ['id', 'date_utc', 'kind', 'title_en', 'title_zh', 'target', 'mission', 'spacecraft', 'discoverer', 'time_basis', 'source_title', 'source_url', 'source_quote', 'review_package', 'review_verdict'],
      content.events.map(event => ({
        id: event.id, date_utc: event.date, kind: event.kind, title_en: event.title.en, title_zh: event.title.zh,
        target: event.target === 'new' ? event.newTarget?.id : event.target, mission: event.mission?.id, spacecraft: event.spacecraft?.id,
        discoverer: event.discoverer?.en, time_basis: event.timeBasis, source_title: event.source.title, source_url: event.source.url,
        source_quote: event.source.quote, review_package: event.review.package, review_verdict: event.review.verdict,
      }))),
    'solar-facts.csv': csv(
      ['body', 'parameter', 'value', 'uncertainty', 'unit', 'epoch', 'source_title', 'source_url', 'source_quote', 'review_package', 'review_verdict'],
      content.facts.map(fact => ({
        body: fact.body, parameter: fact.parameter, value: fact.value, uncertainty: fact.uncertainty, unit: fact.unit, epoch: fact.epoch,
        source_title: fact.source.title, source_url: fact.source.url, source_quote: fact.source.quote,
        review_package: fact.review.package, review_verdict: fact.review.verdict,
      }))),
    'solar-features.csv': csv(
      ['id', 'body', 'name_en', 'name_zh', 'feature_type', 'lat_deg', 'lon_east_deg', 'diameter_km', 'approval_year', 'coordinate_system', 'control_network', 'source_url', 'source_quote', 'review_package', 'review_verdict'],
      content.features.map(feature => ({
        id: feature.id, body: feature.body, name_en: feature.name.en, name_zh: feature.name.zh, feature_type: feature.featureType,
        lat_deg: feature.lat, lon_east_deg: feature.lonEast, diameter_km: feature.diameterKm, approval_year: feature.approvalYear,
        coordinate_system: feature.coordinateSystem, control_network: feature.controlNetwork, source_url: feature.source.url,
        source_quote: feature.source.quote, review_package: feature.review.package, review_verdict: feature.review.verdict,
      }))),
  }
}
