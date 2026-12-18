import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import {
  claimFromSources, comparePackContents, contentPackDigest, contentPackManifest, CONTENT_PACK_FORMAT, convertInstant, dispersalFeatures,
  fillContentOutline, frameDistanceM, frameRadiusM, fromDate, makeRef, outlineContentPack, portalEndpoints, serializeContentPack,
  splitContentPack, validateContentPack, worldPackFields,
} from '@dajiaohuang/orbcraft/content'
import { majorBodies } from '../src/data/majorBodies.ts'
import { bodyNaifId } from '../src/data/ephemerisTargets.ts'
import { loadPckRadii, PCK_RADII_SOURCE, readPinnedPckData } from '../src/data/loaders/pckRadii.ts'
import { SPACECRAFT_IDENTITIES, SPACECRAFT_IDENTITY_SOURCE } from '../src/data/spacecraftIdentities.ts'
import ephemerisBodies from '../src/data/ephemerisBodies.json' with { type: 'json' }
import satelliteCatalog from '../src/data/satelliteCatalog.json' with { type: 'json' }
import { bodyDisplayName } from '../src/lib/bodyNames.ts'
import { defineSolarWorld, label } from '../src/content/solarWorld.ts'
import { addedEntities, apolloSites, historySources, milestones, missions } from './lib/solar-history.mjs'
import { missionEphemerides } from './lib/solar-mission-ephemerides.mjs'
import { addReviewedContent, reviewedContent, reviewedCsvFiles } from './lib/solar-reviewed-content.mjs'

const ref = (type, id) => makeRef('solar', type, id)
const entityRef = (id) => {
  const entity = entities.get(id)
  if (!entity) throw new RangeError(`Missing Solar entity ${id}`)
  return entity.ref
}
const sources = new Map(Object.entries({
  ...historySources,
  'naif-ids': ['JPL NAIF body and spacecraft IDs', SPACECRAFT_IDENTITY_SOURCE],
  'pck00011': ['JPL NAIF pck00011 text kernel', PCK_RADII_SOURCE.url],
  'planet-orbits': ['JPL approximate positions of the planets', 'https://ssd.jpl.nasa.gov/planets/approx_pos.html'],
  'satellite-discovery': ['JPL planetary satellite discovery circumstances', satelliteCatalog.source.discovery.url],
  'satellite-inventory': ['Solar Atlas pinned satellite identity catalog', 'https://github.com/WorldOfOrbcraft/solar/blob/main/src/data/satelliteCatalog.json'],
  'small-body': ['JPL Small-Body Database Lookup', 'https://ssd.jpl.nasa.gov/tools/sbdb_lookup.html'],
  'eris-radius': ['Sicardy et al. (2011) · Eris stellar occultation', 'https://doi.org/10.1038/nature10550'],
  'haumea-radius': ['Ortiz et al. (2017) · Haumea stellar occultation', 'https://doi.org/10.1038/nature24051'],
  'makemake-radius': ['Ortiz et al. (2012) · Makemake stellar occultation', 'https://doi.org/10.1038/nature11597'],
}).map(([id, [title, url]]) => [id, { id, title, url }]))
sources.get('pck00011').locator = `SHA-256 ${PCK_RADII_SOURCE.sha256}`
const claims = []
const entities = new Map()
const relations = []
const frames = []
const events = []

function cite(subject, id, statement, sourceIds) {
  const claim = claimFromSources(subject, statement, sourceIds, { id, nature: 'scientific' })
  claims.push(claim)
  return claim.id
}

function addEntity(id, type, name, sourceIds, details = {}) {
  const reference = ref(type, id)
  const claim = cite(reference, `identity-${type}-${id}`, label(`Identity: ${name.en}.`, `身份：${name.zh ?? name.en}。`), sourceIds)
  const entity = { id, ref: reference, type, name, claims: [claim], ...details }
  entities.set(id, entity)
  return entity
}

const pckBytes = Uint8Array.from(await readFile(new URL('../src/data/pck00011.tpc', import.meta.url)))
const pck = await loadPckRadii(pckBytes.buffer)
const fallbacks = new Map(ephemerisBodies.bodies.map((body) => [body.id, body]))
const satelliteRecords = new Map([...satelliteCatalog.bodies, ...satelliteCatalog.sourceOnlyBodies].map((body) => [body.id, body]))
const pckRadiusOverrides = new Map([
  ['eris', [1163000, 'eris-radius', 'Occultation spherical fit (±6 km)', '掩星球体拟合（±6 千米）']],
  ['haumea', [Math.round(Math.cbrt(1161 * 852 * 513)) * 1000, 'haumea-radius', 'Volume-equivalent sphere from the 2017 occultation ellipsoid', '由 2017 年掩星椭球模型推导的等体积球']],
  ['makemake', [715000, 'makemake-radius', 'Spherical approximation using half the occultation’s shorter projected diameter (1,430 km)', '球面近似采用掩星投影短轴直径（1,430 千米）的一半']],
])
const realBodies = majorBodies.filter(body => body.kind !== 'spacecraft' && body.kind !== 'sourceRecord' && body.source !== 'schematic')

for (const body of realBodies) {
  const type = body.kind === 'dwarfPlanet' ? 'dwarf-planet' : body.kind
  const naif = bodyNaifId(body)
  const satellite = satelliteRecords.get(body.id)
  const fallback = fallbacks.get(body.id)
  const sourceIds = body.kind === 'moon' || body.source === 'jpl-satellite-inventory'
    ? ['satellite-inventory', 'satellite-discovery']
    : body.kind === 'star' || body.kind === 'planet' ? ['naif-ids'] : ['small-body']
  if (fallback?.sourceUrl) {
    const id = `ephemeris-${body.id}`
    sources.set(id, { id, title: `JPL ephemeris source · ${fallback.name}`, url: fallback.sourceUrl, locator: fallback.sourceKernelId })
    sourceIds.push(id)
  }
  const entity = addEntity(body.id, type, label(bodyDisplayName(body, 'en'), bodyDisplayName(body, 'zh')), sourceIds, {
    ...(naif === undefined ? {} : { sameAs: { naif } }),
    ...(satellite && 'aliases' in satellite ? { aliases: satellite.aliases.map(en => ({ en })) } : {}),
  })
  const radii = pck.get(naif)
  const radius = pckRadiusOverrides.get(body.id) ?? (radii && [
    Math.round(Math.cbrt(radii.radiiKm.reduce((volume, axis) => volume * axis, 1)) * 1000),
    'pck00011', `Volume-equivalent sphere from BODY${naif}_RADII`, `由 BODY${naif}_RADII 导出的等体积球`,
  ])
  if (radius) {
    const [radiusM, source, method, methodZh] = radius
    const claim = cite(entity.ref, `radius-${body.id}`, label(`${method}: ${radiusM} m.`, `${methodZh}，半径 ${radiusM} 米。`), [source])
    entity.claims.push(claim)
    frames.push({ id: body.id, label: entity.name, shape: 'sphere', radiusM, radiusStatus: 'known', nature: 'measured', claims: [claim] })
  } else {
    frames.push({ id: body.id, label: entity.name, shape: 'sphere', radiusStatus: 'unknown', nature: 'editorial', claims: [entity.claims[0]] })
  }
}

for (const body of realBodies) {
  const entity = entities.get(body.id)
  if (body.kind === 'star' || body.orbitClassCode === 'HYP') continue
  const parentId = body.parentId ?? fallbacks.get(body.id)?.parentId ?? (body.kind === 'moon' ? undefined : 'sun')
  if (!parentId) throw new RangeError(`Missing primary for ${body.id}`)
  const parent = entities.get(parentId)
  if (!parent) throw new RangeError(`Missing primary ${parentId} for ${body.id}`)
  const sourceIds = body.kind === 'moon' ? ['satellite-inventory', 'satellite-discovery']
    : body.kind === 'planet' ? ['planet-orbits'] : ['small-body']
  const id = `orbit-${body.id}`
  const claim = cite(entity.ref, id, label(`${entity.name.en} orbits ${parent.name.en}.`, `${entity.name.zh}环绕${parent.name.zh}。`), sourceIds)
  relations.push({ id, type: 'orbits', from: entity.ref, to: parent.ref, claims: [claim] })
}

for (const { id, name, naifId } of SPACECRAFT_IDENTITIES) {
  const chinese = { voyager1: '旅行者 1 号', voyager2: '旅行者 2 号', cassini: '卡西尼号', juno: '朱诺号', newhorizons: '新视野号', messenger: '信使号' }
  addEntity(id, 'spacecraft', label(name, chinese[id]), ['naif-ids'], { sameAs: { naif: naifId } })
}
for (const [id, type, name, source, naif] of addedEntities) {
  addEntity(id, type, name, naif === undefined ? [source] : [source, 'naif-ids'],
    naif === undefined ? undefined : { sameAs: { naif } })
}

// Namespaced lookup keys keep same-name missions and spacecraft distinct.
for (const [id, name, source, spacecraft] of missions) {
  const mission = addEntity(`mission-${id}`, 'mission', name, [source])
  for (const craft of spacecraft) {
    relations.push({ id: `mission-${id}-${craft}`, type: 'carries-out', from: entityRef(craft), to: mission.ref, claims: mission.claims })
  }
}

const frameIds = new Set(frames.map(frame => frame.id))
for (const [id, day, kind, title, target, mission, actor, source = mission ?? id] of milestones) {
  const reference = ref('event', id)
  const time = fromDate(day)
  const claim = cite(reference, `event-${id}`, title, [source])
  const targetRef = entityRef(target)
  const actorRef = entityRef(actor)
  const participants = [{ ref: targetRef, role: 'target' }, { ref: actorRef, role: 'source' }]
  if (mission) participants.push({ ref: entityRef(`mission-${mission}`), role: 'context' })
  events.push({ id, ref: reference, time, kind, title, ...(frameIds.has(target) ? { frame: target } : {}), participants, claims: [claim] })
  if (kind !== 'launch') {
    const type = kind === 'discovery' ? 'discovered-by' : 'visited-by'
    relations.push({ id, type, from: targetRef, to: actorRef, time, claims: [claim] })
  }
}

addReviewedContent({ ref, entities, addEntity, entityRef, cite, claims, sources, relations, events, frames })

// Triaxial shapes for the bodies whose surface map draws the night and the scale bar on the ellipsoid. a, b and c
// are read from the pinned pck00011 (its SHA-256 checked by the loader), each a claim quoting the kernel's
// assignment: BODYnnn_RADII lists the largest equatorial radius, the smaller equatorial radius and the polar
// radius (NAIF PCK Required Reading, "Shape models in Text PCK Kernels"), in km, along the x (0° E), y (90° E) and
// z axes of the body-fixed frame of the same kernel. The kind of latitude is the one the gazetteer states for every
// feature of the body in this pack (planetographic coordinates are those of the normal to the ellipsoid).
const TRIAXIAL_MAPS = ['naif:601', 'naif:705']
const pckData = await readPinnedPckData(pckBytes.buffer)
const AXES = [
  ['ellipsoidRadiusA', 'a', 'largest equatorial, along the body-fixed x axis toward 0° E', '最长赤道半轴，沿本体固连坐标 x 轴指向 0°E'],
  ['ellipsoidRadiusB', 'b', 'smaller equatorial, along the y axis toward 90° E', '较短赤道半轴，沿 y 轴指向 90°E'],
  ['ellipsoidRadiusC', 'c', 'polar, along the z axis', '极半轴，沿 z 轴'],
]
for (const id of TRIAXIAL_MAPS) {
  const entity = entities.get(id)
  const naif = Number(/^naif:(\d+)$/.exec(id)?.[1])
  const lines = pckData.split('\n').filter(line => new RegExp(`^\\s*BODY${naif}_RADII\\s*=`).test(line))
  const radii = pck.get(naif)
  assert.equal(lines.length, 1, `one BODY${naif}_RADII assignment in pck00011`)
  assert.ok(entity && radii && radii.representation === 'triaxial-ellipsoid', `${id} is triaxial in pck00011`)
  const quote = lines[0].trim()
  assert.deepEqual(quote.slice(quote.indexOf('(') + 1, quote.indexOf(')')).trim().split(/\s+/).map(Number), radii.radiiKm, `${quote} against the loader`)
  const [a, b, c] = radii.radiiKm
  assert.ok(a >= b && b >= c, `${id}: a ≥ b ≥ c`)
  entity.attributes ??= {}
  AXES.forEach(([parameter, axis, en, zh], index) => {
    const value = radii.radiiKm[index]
    const claimId = cite(entity.ref, `fact-${id}-${parameter}`, label(
      `Ellipsoid radius ${axis} (${en}): ${value} km, from BODY${naif}_RADII of pck00011.tpc (NAIF, 27 December 2022).`,
      `三轴椭球半径 ${axis}（${zh}）：${value} 千米，取自 pck00011.tpc（NAIF，2022 年 12 月 27 日）的 BODY${naif}_RADII。`,
    ), ['pck00011'])
    claims.at(-1).links[0].quote = quote
    entity.attributes[parameter] = value
    entity.claims.push(claimId)
  })
  const features = reviewedContent.features.filter(feature => feature.body === id)
  const kinds = new Set(features.map(feature => /^(Planetocentric|Planetographic),/.exec(feature.coordinateSystem)?.[1]?.toLowerCase()))
  assert.ok(features.length && kinds.size === 1 && !kinds.has(undefined), `${id}: one stated latitude kind for its features`)
  const [kind] = kinds
  const featureClaims = features.map(feature => claims.find(claim => claim.id === `coordinates-${feature.id}`))
  const claimId = cite(entity.ref, `gazetteer-latitude-${id}`, label(
    `The gazetteer gives the coordinates of ${entity.name.en}'s features in this pack as ${kind} (${features[0].coordinateSystem}).`,
    `本包中${entity.name.zh}的地名，辞典坐标为${kind === 'planetographic' ? '行星面（planetographic）' : '行星中心（planetocentric）'}坐标（${features[0].coordinateSystem}）。`,
  ), [...new Set(featureClaims.flatMap(claim => claim.links.map(link => link.sourceId)))])
  entity.attributes.gazetteerLatitude = kind
  entity.claims.push(claimId)
}

const [from, to] = apolloSites.map(({ id, frame, name, position, source }) => {
  const place = { kind: 'place', position, frame, label: name, ref: ref('feature', id) }
  const claim = cite(place.ref, `coordinates-${id}`, label(`${name.en}: ${position.join(', ')} (longitude, latitude).`, `${name.zh}坐标为 ${position.join(', ')}（经度、纬度）。`), [source])
  addEntity(id, 'feature', name, [source], { places: [{ ...place, claims: [claim] }] })
  return place
})
const travelRef = ref('dispersal', 'apollo-11-earth-moon')
const travelClaim = cite(travelRef, 'apollo-11-endpoints', label('Apollo 11 launched from Pad 39A and Eagle landed at Tranquility Base.', '阿波罗 11 号从 39A 发射台升空，鹰号登月舱在静海基地着陆。'), ['apollo-11', 'apollo-pad', 'apollo-site'])
const dispersals = [{
  id: 'apollo-11-earth-moon', ref: travelRef, title: label('Apollo 11: Earth to Moon', '阿波罗 11 号从地球到月球'),
  subject: entityRef('mission-apollo-11'), subjectKind: 'mission', claims: [travelClaim],
  legs: [{
    id: 'outbound', from, to, time: fromDate('1969-07-16', '1969-07-20'), frame: { world: 'earth' },
    mode: 'space', routeStatus: 'endpoints-only', claims: [travelClaim],
  }],
}]

// SPK ET is TDB seconds since J2000. Round inward at the ISO millisecond boundary.
const etMillisecondsToTdbIso = (milliseconds) => new Date(Date.UTC(2000, 0, 1, 12) + milliseconds).toISOString()
const inertiaById = new Map()
const eventsById = new Map(events.map((event) => [event.id, event]))
const coveredEvents = new Set()
const apolloLanding = eventsById.get('apollo-landing')
apolloLanding.claims.push(cite(apolloLanding.ref, 'apollo-descent-publication', label(
  'NASA published a separate study reconstructing the final lunar descent.', 'NASA 另有研究报告重建登月最后下降阶段。',
), ['apollo-reconstruction']))
const huygensLanding = eventsById.get('huygens-titan')
sources.get('huygens-descent-spk').locator = '496640 bytes; SHA-256 6d22bdbaec6294580a76d570591b9440019b600ad98e4eafd7bde896be310bd5'
huygensLanding.claims.push(cite(huygensLanding.ref, 'huygens-titan-fixed-trajectory', label(
  'ESA archives a reconstruction of the probe’s descent relative to Titan in the rotating IAU_TITAN frame (SPICE 10044).',
  'ESA 归档的下降重建采用随土卫六自转的 IAU_TITAN 坐标框（SPICE 10044）。',
), ['huygens-descent-spk']))
const bodiesByNaif = new Map([...entities.values()].filter(entity => entity.sameAs?.naif !== undefined).map(entity => [entity.sameAs.naif, entity]))
const ephemerides = missionEphemerides.map(record => {
  const { id, actor, center, centerName, axes, url, sha256, bytes, startEt, endEt, eventIds, solution } = record
  const spacecraft = entities.get(actor)
  const target = spacecraft?.sameAs?.naif
  assert.equal(target, record.target, `SPK target does not match ${actor}`)
  assert.match(url, /^https:\/\/naif\.jpl\.nasa\.gov\/pub\/naif\/.+\.bsp$/)
  assert.match(sha256, /^[a-f0-9]{64}$/)
  const frame = `spk-${center}-${axes.toLowerCase()}`
  if (!inertiaById.has(frame)) {
    const centerEntity = bodiesByNaif.get(center)
    const frameLabel = label(`${centerName.en} · ${axes}`, `${centerName.zh} · ${axes}`)
    inertiaById.set(frame, { id: frame, label: frameLabel, shape: 'inertial', center: centerEntity?.ref ?? `naif:${center}`, axes, nature: 'measured', claims: [] })
  }
  const coverage = { start: etMillisecondsToTdbIso(Math.ceil(startEt * 1000)), end: etMillisecondsToTdbIso(Math.floor(endEt * 1000)), scale: 'TDB' }
  const sourceId = `spk-${id}`
  sources.set(sourceId, { id: sourceId, title: `NASA/JPL NAIF SPK · ${url.split('/').at(-1)}`, url, locator: `${bytes} bytes; SHA-256 ${sha256}` })
  const claim = cite(spacecraft.ref, sourceId, label(
    `${solution.en}. Continuous SPK descriptor coverage in ${axes}, relative to ${centerName.en} (NAIF ${center}), ${coverage.start} to ${coverage.end} TDB.`,
    `${solution.zh}。SPK 描述符在 ${axes} 中相对${centerName.zh}（NAIF ${center}）连续覆盖 ${coverage.start} 至 ${coverage.end}（TDB）。`,
  ), [sourceId])
  spacecraft.claims.push(claim)
  inertiaById.get(frame).claims.push(claim)
  const startUtc = Date.parse(convertInstant(coverage.start, 'TDB', 'UTC'))
  const endUtc = Date.parse(convertInstant(coverage.end, 'TDB', 'UTC'))
  for (const eventId of eventIds) {
    const event = eventsById.get(eventId)
    assert.ok(event?.participants.some(participant => participant.ref === spacecraft.ref), `SPK target is not a participant in ${eventId}`)
    const dayStart = Date.parse(event.time.dates.older)
    assert.ok(startUtc < dayStart + 86_400_000 && endUtc >= dayStart, `SPK coverage misses ${eventId} UTC date`)
    event.claims.push(claim)
    coveredEvents.add(eventId)
  }
  return { id, kind: 'spk', target: String(target), center: String(center), frame, url, sha256, coverage, claims: [claim] }
})

const sphereFrames = frames.length
const unknownFrames = frames.filter(frame => frame.radiusStatus === 'unknown')
for (const frame of unknownFrames) {
  assert.equal(frameRadiusM(frame), undefined)
  assert.throws(() => frameDistanceM(frame, [0, 0], [1, 1]), RangeError)
}
assert.equal(sphereFrames, realBodies.length)
frames.push(...inertiaById.values())
const world = defineSolarWorld(frames)
// The timeline links an event to the deck when its target has a sphere frame; that must be
// exactly the bodies the deck's registry renders.
const deckIds = new Set(majorBodies.map(body => body.id))
for (const entity of entities.values()) {
  assert.equal(frameIds.has(entity.id) && frames.some(frame => frame.id === entity.id && frame.shape === 'sphere'), deckIds.has(entity.id), `Deck body and sphere frame disagree for ${entity.id}`)
}
const pack = {
  format: CONTENT_PACK_FORMAT, id: 'solar', producer: 'solar', version: '1.1.0',
  generatedAt: '2026-12-07T00:00:00.000Z', title: world.title, ...worldPackFields(world),
  entities: [...entities.values()], relations, events, dispersals, ephemerides, sources: [...sources.values()], claims,
}

const problems = validateContentPack(pack, { world })
if (problems.length) throw new AggregateError(problems.map(({ path, message }) => new Error(`${path}: ${message}`)), 'Invalid Solar pack')
if (dispersalFeatures(dispersals).length || portalEndpoints(dispersals, dispersals[0].legs[0].time.younger).length !== 1) {
  throw new Error('Apollo 11 must expose cross-frame endpoints without a route line')
}
// Delivery for the site itself (the download files above stay as they are): the timeline
// shows the outline first and fetches the full items of a chunk when it shows their
// evidence. Chunk files are content-addressed, so they can be cached forever.
const typeChunk = { mission: 'timeline', spacecraft: 'timeline', discoverer: 'timeline', moon: 'moons', feature: 'features' }
const entityChunk = new Map(pack.entities.map(entity => [entity.ref, typeChunk[entity.type] ?? 'bodies']))
const entityChunkById = new Map(pack.entities.map(entity => [entity.id, entityChunk.get(entity.ref)]))
// Claims and sources have no chunk of their own: each travels with the items that cite it.
const chunks = splitContentPack(pack, {
  chunkOf: ({ kind, ref, id, value }) => {
    switch (kind) {
      case 'entity': return entityChunk.get(ref)
      case 'relation': return entityChunk.get(value.from)
      case 'frame': return entityChunkById.get(id) ?? 'timeline'
      case 'claim': case 'source': return null
      default: return 'timeline'
    }
  },
})
const outline = outlineContentPack(pack)
for (const [name, part] of [['outline', outline], ...chunks]) {
  const partProblems = validateContentPack(part, { world })
  if (partProblems.length) throw new AggregateError(partProblems.map(({ path, message }) => new Error(`${name} ${path}: ${message}`)), 'Invalid Solar pack delivery')
}
const filled = fillContentOutline(outline, [...chunks.values()])
const differences = comparePackContents(pack, filled.pack)
if (filled.outlined || filled.conflicts.length || differences.length) throw new Error(`Solar chunks do not restore the pack: ${[...filled.conflicts, ...differences].slice(0, 5).join('; ')}`)
const delivery = await contentPackManifest(chunks, { index: true })
const chunkPath = (entry) => `solar/${entry.id}-${entry.sha256.slice(0, 16)}.json`
const deliveryFiles = new Map([
  ['solar.outline.json', serializeContentPack(outline)],
  ['solar.chunks.json', JSON.stringify(delivery)],
  ...delivery.chunks.map(entry => [chunkPath(entry), serializeContentPack(chunks.get(entry.id))]),
])

const output = new URL('../public/packs/', import.meta.url)
const packFile = new URL('solar.json', output)
const manifestFile = new URL('solar.manifest.json', output)
const json = serializeContentPack(pack) + '\n'
const csvFiles = reviewedCsvFiles()
// Published byte lengths and SHA-256 digests for the data download page.
const fileRecord = (path, text, format) => {
  const bytes = Buffer.from(text, 'utf8')
  return { path, format, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') }
}
const manifest = JSON.stringify({
  files: [fileRecord('packs/solar.json', json, 'orbcraft-content-pack+json'), ...Object.entries(csvFiles).map(([name, text]) => fileRecord(`packs/${name}`, text, 'text/csv'))],
  reviewed: { batch: reviewedContent.batch, events: reviewedContent.events.length, facts: reviewedContent.facts.length, features: reviewedContent.features.length, gaps: reviewedContent.gaps.length },
  contentPackDigest: await contentPackDigest(pack), entities: pack.entities.length,
  relations: relations.length, events: events.length, frames: frames.length, dispersals: dispersals.length,
  knownRadiusFrames: sphereFrames - unknownFrames.length, unknownRadiusFrames: unknownFrames.length,
  inertialFrames: inertiaById.size, ephemerides: ephemerides.length, eventsWithEphemerides: coveredEvents.size,
}, null, 2) + '\n'
const chunkDirectory = new URL('solar/', output)
// Only direct files belong to the chunk writer. The independently verified surfaces/
// tree has its own manifest and must survive a content refresh.
const listChunks = async () => (await readdir(chunkDirectory, { withFileTypes: true }).catch(() => []))
  .filter(entry => entry.isFile()).map(entry => `solar/${entry.name}`)
if (process.argv.includes('--check')) {
  const readGenerated = async (path) => (await readFile(path, 'utf8')).replaceAll('\r\n', '\n')
  const csvStale = await Promise.all(Object.entries(csvFiles).map(async ([name, text]) => await readGenerated(new URL(name, output)).catch(() => '') !== text))
  const deliveryStale = await Promise.all([...deliveryFiles].map(async ([name, text]) => await readGenerated(new URL(name, output)).catch(() => '') !== text))
  const extraChunks = (await listChunks()).filter(name => !deliveryFiles.has(name))
  if (await readGenerated(packFile) !== json || await readGenerated(manifestFile) !== manifest || csvStale.some(Boolean) || deliveryStale.some(Boolean) || extraChunks.length) {
    throw new Error('Solar world pack is stale. Run npm run data:solar-world.')
  }
} else {
  await mkdir(chunkDirectory, { recursive: true })
  for (const name of await listChunks()) if (!deliveryFiles.has(name)) await rm(new URL(name, output))
  await writeFile(packFile, json)
  await writeFile(manifestFile, manifest)
  for (const [name, text] of Object.entries(csvFiles)) await writeFile(new URL(name, output), text)
  for (const [name, text] of deliveryFiles) await writeFile(new URL(name, output), text)
}
process.stdout.write(manifest)
