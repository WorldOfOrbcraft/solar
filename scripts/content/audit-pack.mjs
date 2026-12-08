// Audits the exported Solar pack beyond validateContentPack: reference integrity,
// bilingual completeness, duplicate ids and duplicate real-world records, and that
// every reviewed claim carries a source quote. Exits non-zero on any problem.
// Usage: node scripts/content/audit-pack.mjs [public/packs/solar.json]
import { readFileSync } from 'node:fs'

const pack = JSON.parse(readFileSync(process.argv[2] ?? 'public/packs/solar.json', 'utf8'))
const problems = []
const warn = (message) => problems.push(message)

const refs = new Set()
for (const entity of pack.entities) {
  refs.add(entity.ref)
  for (const place of entity.places ?? []) if (place.ref) refs.add(place.ref)
}
for (const event of pack.events) refs.add(event.ref)
const claimIds = new Set(pack.claims.map(claim => claim.id))
const sourceIds = new Set(pack.sources.map(source => source.id))
const frameIds = new Set(pack.frames.map(frame => frame.id))

for (const [name, list] of Object.entries({ entities: pack.entities, events: pack.events, relations: pack.relations, claims: pack.claims, sources: pack.sources, frames: pack.frames })) {
  const seen = new Set()
  for (const item of list) {
    if (seen.has(item.id)) warn(`duplicate ${name} id ${item.id}`)
    seen.add(item.id)
  }
}

const cites = (owner, claims) => { for (const id of claims ?? []) if (!claimIds.has(id)) warn(`${owner} cites missing claim ${id}`) }
for (const claim of pack.claims) for (const link of claim.links ?? []) if (!sourceIds.has(link.sourceId)) warn(`claim ${claim.id} links missing source ${link.sourceId}`)
for (const relation of pack.relations) {
  if (!refs.has(relation.from)) warn(`relation ${relation.id} from unknown ${relation.from}`)
  if (!refs.has(relation.to)) warn(`relation ${relation.id} to unknown ${relation.to}`)
  cites(`relation ${relation.id}`, relation.claims)
}
for (const event of pack.events) {
  for (const participant of event.participants ?? []) if (!refs.has(participant.ref)) warn(`event ${event.id} participant unknown ${participant.ref}`)
  if (event.frame && !frameIds.has(event.frame)) warn(`event ${event.id} frame unknown ${event.frame}`)
  cites(`event ${event.id}`, event.claims)
}
for (const entity of pack.entities) {
  cites(`entity ${entity.id}`, entity.claims)
  for (const place of entity.places ?? []) {
    if (place.frame && !frameIds.has(place.frame)) warn(`place ${place.ref} frame unknown ${place.frame}`)
    cites(`place ${place.ref}`, place.claims)
  }
}

// Every visitor-facing label must exist in both site languages.
const bilingual = (owner, text) => {
  if (!text) return
  if (typeof text === 'string') return warn(`${owner} is not localized`)
  if (!text.en?.trim() || !text.zh?.trim()) warn(`${owner} lacks ${text.en?.trim() ? 'zh' : 'en'}`)
}
for (const entity of pack.entities) bilingual(`entity ${entity.id} name`, entity.name)
for (const event of pack.events) bilingual(`event ${event.id} title`, event.title)
for (const claim of pack.claims) bilingual(`claim ${claim.id} statement`, claim.statement)
for (const frame of pack.frames) bilingual(`frame ${frame.id} label`, frame.label)

// Reviewed facts, features and events must carry the source's own words; older
// hand-curated claims without a quote are counted and reported as a known gap.
const content = JSON.parse(readFileSync(new URL('../lib/solar-content.json', import.meta.url), 'utf8'))
const reviewedIds = new Set([
  ...content.events.map(item => `event-${item.id}`),
  ...content.features.map(item => `coordinates-${item.id}`),
  ...content.facts.map(item => `fact-${item.body.replace(/^naif:/, 'naif-')}-${item.parameter}`),
])
const quoted = (claim) => claim.links?.some(link => link.quote?.trim())
const reviewed = pack.claims.filter(claim => reviewedIds.has(claim.id) || /^fact-/.test(claim.id))
for (const claim of reviewed) if (!quoted(claim)) warn(`reviewed claim ${claim.id} has no source quote`)
const legacyUnquoted = pack.claims.filter(claim => !reviewed.includes(claim) && /^(event-|coordinates-)/.test(claim.id) && !quoted(claim)).map(claim => claim.id)

// The same real-world record must not appear twice under different ids.
const eventKeys = new Map()
for (const event of pack.events) {
  const target = event.participants?.find(participant => participant.role === 'target')?.ref
  const key = `${event.kind}|${event.time?.dates?.older ?? event.time?.older}|${target}`
  if (eventKeys.has(key)) warn(`events ${eventKeys.get(key)} and ${event.id} share ${key}`)
  eventKeys.set(key, event.id)
}
const featureKeys = new Map()
for (const entity of pack.entities.filter(item => item.type === 'feature')) {
  const key = `${entity.places?.[0]?.frame}|${entity.name?.en?.toLowerCase()}`
  if (featureKeys.has(key)) warn(`features ${featureKeys.get(key)} and ${entity.id} share ${key}`)
  featureKeys.set(key, entity.id)
}

if (legacyUnquoted.length) console.log(`known gap: ${legacyUnquoted.length} pre-review event/coordinate claims have no source quote`)
console.log(`entities ${pack.entities.length} · events ${pack.events.length} · relations ${pack.relations.length} · claims ${pack.claims.length} (${reviewed.length} reviewed) · sources ${pack.sources.length}`)
if (problems.length) {
  for (const problem of problems.slice(0, 50)) console.error(problem)
  console.error(`${problems.length} problem(s)`)
  process.exit(1)
}
console.log('pack audit: references, bilingual labels, quotes and duplicates OK')
