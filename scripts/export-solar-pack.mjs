import { mkdir, readFile, writeFile } from 'node:fs/promises'
import {
  claimFromSources, contentPackDigest, CONTENT_PACK_FORMAT, dispersalFeatures, fromDate, makeRef,
  portalEndpoints, serializeContentPack, validateContentPack, worldPackFields,
} from '@dajiaohuang/orbcraft/content'
import { majorBodies } from '../src/data/majorBodies.ts'
import { bodyNaifId } from '../src/data/ephemerisTargets.ts'
import { loadPckRadii, PCK_RADII_SOURCE } from '../src/data/loaders/pckRadii.ts'
import { SPACECRAFT_IDENTITIES, SPACECRAFT_IDENTITY_SOURCE } from '../src/data/spacecraftIdentities.ts'
import ephemerisBodies from '../src/data/ephemerisBodies.json' with { type: 'json' }
import satelliteCatalog from '../src/data/satelliteCatalog.json' with { type: 'json' }
import { bodyDisplayName } from '../src/lib/bodyNames.ts'
import { defineSolarWorld, label } from '../src/content/solarWorld.ts'
import { addedEntities, apolloSites, historySources, milestones, missions } from './lib/solar-history.mjs'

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

for (const body of majorBodies) {
  if (body.source === 'schematic' || body.kind === 'sourceRecord') continue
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
    frames.push({ id: body.id, label: entity.name, shape: 'sphere', radiusM, nature: 'measured', claims: [claim] })
  }
}

for (const body of majorBodies) {
  const entity = entities.get(body.id)
  if (!entity || body.kind === 'star' || body.kind === 'spacecraft' || body.orbitClassCode === 'HYP') continue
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
for (const [id, type, name, source] of addedEntities) addEntity(id, type, name, [source])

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
    // 0.12 requires an intermediate waypoint or line for evidenced-waypoints, even across frames.
    mode: 'space', routeStatus: 'inferred', claims: [travelClaim],
  }],
}]

const world = defineSolarWorld(frames)
const pack = {
  format: CONTENT_PACK_FORMAT, id: 'solar', producer: 'solar', version: '1.0.0',
  generatedAt: '2026-12-07T00:00:00.000Z', title: world.title, ...worldPackFields(world),
  entities: [...entities.values()], relations, events, dispersals, sources: [...sources.values()], claims,
}

const problems = validateContentPack(pack, { world })
if (problems.length) throw new AggregateError(problems.map(({ path, message }) => new Error(`${path}: ${message}`)), 'Invalid Solar pack')
if (dispersalFeatures(dispersals).length || portalEndpoints(dispersals, dispersals[0].legs[0].time.younger).length !== 1) {
  throw new Error('Apollo 11 must expose cross-frame endpoints without a route line')
}
const output = new URL('../public/packs/', import.meta.url)
const packFile = new URL('solar.json', output)
const manifestFile = new URL('solar.manifest.json', output)
const json = serializeContentPack(pack) + '\n'
const manifest = JSON.stringify({
  contentPackDigest: await contentPackDigest(pack), entities: pack.entities.length,
  relations: relations.length, events: events.length, frames: frames.length, dispersals: dispersals.length,
}, null, 2) + '\n'
if (process.argv.includes('--check')) {
  const readGenerated = async (path) => (await readFile(path, 'utf8')).replaceAll('\r\n', '\n')
  if (await readGenerated(packFile) !== json || await readGenerated(manifestFile) !== manifest) {
    throw new Error('Solar world pack is stale. Run npm run data:solar-world.')
  }
} else {
  await mkdir(output, { recursive: true })
  await writeFile(packFile, json)
  await writeFile(manifestFile, manifest)
}
process.stdout.write(manifest)
