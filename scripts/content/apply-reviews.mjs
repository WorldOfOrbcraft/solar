// Builds the reviewed Solar content dataset from writer drafts, independent checker
// results and the lead's final review decisions. Unverifiable items and lead
// exclusions are dropped and recorded as gaps; raw drafts never ship directly.
// Usage: node scripts/content/apply-reviews.mjs <batch-dir> [--out scripts/lib/solar-content.json]
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'

const batch = process.argv[2] ?? 'content-drafts/2026-12-08'
const outIndex = process.argv.indexOf('--out')
const out = outIndex >= 0 ? process.argv[outIndex + 1] : 'scripts/lib/solar-content.json'
const lead = JSON.parse(readFileSync(join(batch, 'lead-review.json'), 'utf8'))
const gazetteer = lead.gazetteerReport
  ? new Map(JSON.parse(readFileSync(join(batch, lead.gazetteerReport), 'utf8')).filter(row => !row.error).map(row => [row.id, row.page]))
  : new Map()
const sbdb = lead.sbdbReport
  ? new Map(JSON.parse(readFileSync(join(batch, lead.sbdbReport), 'utf8')).filter(row => !row.error).map(row => [row.key, row]))
  : new Map()
const keyOf = (item) => item.id ?? `${item.body}/${item.parameter}`

function setPath(target, path, value) {
  const parts = path.split('.')
  let node = target
  for (const part of parts.slice(0, -1)) node = node[part] ??= {}
  node[parts.at(-1)] = value
}

const result = { batch: lead.batch, events: [], facts: [], features: [], gaps: [], review: [] }
for (const file of readdirSync(join(batch, 'drafts')).filter(name => name.endsWith('.json')).sort()) {
  const draft = JSON.parse(readFileSync(join(batch, 'drafts', file), 'utf8'))
  const pkg = draft.package
  const checkPath = join(batch, 'checks', `${pkg}-check.json`)
  if (!existsSync(checkPath)) throw new Error(`Package ${pkg} has no checker result`)
  const checks = new Map(JSON.parse(readFileSync(checkPath, 'utf8')).results.map(row => [row.key, row]))
  for (const gap of draft.gaps ?? []) result.gaps.push({ package: pkg, ...gap })
  const kind = pkg.startsWith('T') ? 'events' : pkg.startsWith('F') ? 'facts' : 'features'
  for (const raw of draft.items) {
    const key = keyOf(raw)
    const check = checks.get(key)
    if (!check) throw new Error(`${pkg}: no checker verdict for ${key}`)
    const decision = lead.decisions[`${pkg}:${key}`] ?? {}
    const item = structuredClone(raw)
    if (check.verdict === 'corrected') for (const [path, value] of Object.entries(check.corrections ?? {})) setPath(item, path, value)
    for (const [path, value] of Object.entries(decision.set ?? {})) setPath(item, path, value)
    // The lead's machine re-read of each Gazetteer page (page-default control network
    // and coordinate system) replaces hand-copied coordinates for every feature.
    const page = pkg.startsWith('G') && gazetteer.get(key)
    if (page) {
      Object.assign(item, { lat: page.lat, lonEast: page.lonEast, diameterKm: page.diameterKm })
      item.coordinateSystem = /\+West/i.test(page.coordinateSystem) ? `${page.coordinateSystem}; converted to +East` : page.coordinateSystem
      item.controlNetwork = page.controlNetwork
      item.source.quote = page.quote
    }
    // SBDB orbital elements are re-read at full precision (the API rounds them to three
    // significant figures by default) so the value matches its printed sigma and epoch.
    const element = pkg.startsWith('F') && sbdb.get(key)
    if (element) {
      Object.assign(item, { value: element.value, uncertainty: element.sigma, epoch: `JD ${element.epoch} TDB` })
      item.source.url = element.url
      item.source.quote = `${element.quote} epoch JD ${element.epoch} TDB`
    }
    // Lead-standardized names keep one spelling per mission and spacecraft across packages.
    for (const role of ['mission', 'spacecraft', 'discoverer']) {
      const name = item[role] && lead.names?.[`${role}:${item[role].id}`]
      if (name) Object.assign(item[role], name)
    }
    // A lead re-read of a primary page (recorded with its URL) may settle an item a checker could not.
    const excluded = (check.verdict === 'unverifiable' && !decision.leadVerified) || decision.exclude
    result.review.push({ package: pkg, key, verdict: check.verdict, lead: decision.exclude ? 'excluded' : decision.leadVerified ? 'lead-verified' : decision.set ? 'amended' : 'accepted', reason: decision.reason ?? null })
    if (excluded) {
      result.gaps.push({ package: pkg, item: key, reason: decision.reason ?? `Checker could not verify: ${check.comment}` })
      continue
    }
    if ((kind === 'events' && !/^\d{4}-\d{2}-\d{2}$/.test(item.date ?? '')) || (kind === 'facts' && typeof item.value !== 'number') || (kind === 'features' && (typeof item.lonEast !== 'number' || typeof item.lat !== 'number'))) {
      result.gaps.push({ package: pkg, item: key, reason: 'No printed value usable on the site after review.' })
      continue
    }
    item.review = { package: pkg, verdict: decision.leadVerified ? 'lead-verified' : check.verdict, checkedUrl: decision.leadVerified?.checkedUrl ?? check.checkedUrl ?? null }
    delete item.notes
    result[kind].push(item)
  }
}
const ids = new Set()
for (const item of [...result.events, ...result.features]) {
  if (ids.has(item.id)) throw new Error(`Duplicate id ${item.id}`)
  ids.add(item.id)
}
const factKeys = new Set()
for (const fact of result.facts) {
  const key = `${fact.body}/${fact.parameter}`
  if (factKeys.has(key)) throw new Error(`Duplicate fact ${key}`)
  factKeys.add(key)
}
writeFileSync(out, JSON.stringify(result, null, 2) + '\n')
const count = (verdict) => result.review.filter(row => row.verdict === verdict).length
console.log(`events ${result.events.length} · facts ${result.facts.length} · features ${result.features.length} · gaps ${result.gaps.length}`)
console.log(`checker pass ${count('pass')} · corrected ${count('corrected')} · unverifiable ${count('unverifiable')} · lead excluded ${result.review.filter(row => row.lead === 'excluded').length}`)
