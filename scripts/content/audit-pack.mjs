// Audits the exported Solar pack: validateContentPack and auditContentPack (references,
// bilingual text, duplicates, evidence), frame labels, duplicate real-world records, and
// that every reviewed claim carries a source quote. Exits non-zero on any problem.
// Usage: node scripts/content/audit-pack.mjs [public/packs/solar.json]
import { readFileSync } from 'node:fs'
import { auditContentPack, validateContentPack } from '@dajiaohuang/orbcraft/content'
import { defineSolarWorld } from '../../src/content/solarWorld.ts'

const pack = JSON.parse(readFileSync(process.argv[2] ?? 'public/packs/solar.json', 'utf8'))
const problems = []
const warn = (message) => problems.push(message)

// Legality (duplicate ids, unknown claims, sources and frames, vocabulary) and completeness
// (dangling entity refs, missing or blank English and Chinese text, duplicate names, items
// without evidence, unused sources and claims) come from the library. Informational findings
// (an entity nothing links to) are printed, not failed.
for (const { path, message } of validateContentPack(pack, { world: defineSolarWorld(pack.frames) })) warn(`${path}: ${message}`)
const audit = auditContentPack(pack, { languages: ['en', 'zh'] })
for (const issue of audit.issues) {
  if (issue.severity === 'info') console.log(`note: ${issue.message}`)
  else warn(issue.message)
}
for (const [code, count] of Object.entries(audit.issueCounts)) if (count > audit.issues.filter(issue => issue.code === code).length) warn(`${count} ${code} issues (only the first are listed)`)
// The library does not audit frame labels.
for (const frame of pack.frames) {
  if (typeof frame.label === 'string') warn(`frame ${frame.id} label is not localized`)
  else if (!frame.label?.en?.trim() || !frame.label?.zh?.trim()) warn(`frame ${frame.id} label lacks ${frame.label?.en?.trim() ? 'zh' : 'en'}`)
}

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
