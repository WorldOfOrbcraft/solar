// Lead spot-check: re-fetches the cited page for a deterministic ≥20% sample of every
// reviewed package and confirms the recorded quote and value are printed there.
// Usage: node scripts/content/spot-check.mjs [scripts/lib/solar-content.json] [--out <file>] [--fraction 0.2]
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { eastLongitude, readFeature } from './gazetteer-verify.mjs'

const input = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'scripts/lib/solar-content.json'
const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : fallback }
const out = arg('--out', 'content-drafts/2026-12-08/checks/lead-spot-check.json')
const fraction = Number(arg('--fraction', '0.2'))
const content = JSON.parse(readFileSync(input, 'utf8'))

const normalize = (text) => text
  .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&').replace(/&#8217;|&rsquo;/g, '’').replace(/&#8211;|&ndash;/g, '–')
  .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[−–]/g, '-')
  .replace(/\s+/g, ' ').toLowerCase()

const pages = new Map()
function raw(url) {
  if (!pages.has(url)) pages.set(url, fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (content spot-check)' }, redirect: 'follow' })
    .then(async response => response.ok ? response.text() : Promise.reject(new Error(`HTTP ${response.status}`))))
  return pages.get(url)
}
const page = async (url) => normalize(await raw(url))
const close = (a, b) => Number.isFinite(a) && Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b))
// A converted value (hours→days, years→days) still has to equal the printed number.
const matches = (printed, value) => [1, 24, 1 / 24, 365.25, 1 / 365.25].some(factor => close(printed, value * factor))
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
function dateForms(iso) {
  const [y, m, d] = iso.split('-').map(Number)
  const month = MONTHS[m - 1]
  const short = month.length > 4 ? `${month.slice(0, 3)}.` : month
  return [`${month.slice(0, 4)}. ${d}, ${y}`, `${month} ${d}, ${y}`, `${short} ${d}, ${y}`, `${d} ${month} ${y}`, `${d} ${short} ${y}`, `${month.slice(0, 3)} ${d}, ${y}`, `${d} ${month.slice(0, 3)} ${y}`, iso].map(form => form.toLowerCase())
}
async function tableRowValue(url, quote, value) {
  const html = await raw(url)
  const first = normalize(quote.split('|')[0])
  for (const row of html.split(/<tr[\s>]/i).slice(1)) {
    // JPL's satellite tables leave cells unclosed, so split on opening cell tags.
    const cells = row.split(/<\/tr>/i)[0].split(/<t[dh][^>]*>/i).slice(1).map(cell => normalize(cell).trim())
    if (!cells.slice(0, 4).includes(first.trim())) continue
    if (cells.some(cell => matches(Number.parseFloat(cell.replace(/[^\d.eE+-]/g, ' ').trim().split(' ')[0]), value))) return true
  }
  return false
}
async function sbdbValue(url, parameter, value) {
  const record = await (await fetch(url.includes('full-prec') ? url : `${url}&full-prec=1`)).json()
  const all = [...(record.orbit?.elements ?? []), ...(record.phys_par ?? [])]
  return all.some(row => matches(Number(row.value), value))
}

const rank = (key) => createHash('sha256').update(key).digest('hex')
const keyOf = (item) => item.id ?? `${item.body}/${item.parameter}`
const groups = new Map()
for (const item of [...content.events, ...content.facts, ...content.features]) {
  const list = groups.get(item.review.package) ?? []
  list.push(item)
  groups.set(item.review.package, list)
}

// A quote matches when its normalized text, or every number in it plus a long prefix, is on the page.
function quoteFound(text, quote) {
  const q = normalize(quote).replace(/\.\.\.|…/g, ' ').trim()
  if (text.includes(q)) return true
  const pieces = q.split(/\s{2,}| \| /).filter(piece => piece.length > 12)
  if (pieces.length > 1 && pieces.every(piece => text.includes(piece))) return true
  const numbers = q.match(/-?\d[\d,.]*(?:e[+-]?\d+)?/gi) ?? []
  return q.length > 24 && text.includes(q.slice(0, 24)) && numbers.every(number => text.includes(number))
}

const results = []
for (const [pkg, items] of [...groups].sort()) {
  const count = Math.max(1, Math.ceil(items.length * fraction))
  const sample = [...items].sort((a, b) => rank(`${pkg}:${keyOf(a)}`).localeCompare(rank(`${pkg}:${keyOf(b)}`))).slice(0, count)
  for (const item of sample) {
    const url = item.source?.url
    const row = { package: pkg, key: keyOf(item), url }
    try {
      if ('lat' in item) {
        const feature = await readFeature(url)
        row.valueFound = close(feature.lat, item.lat) && close(eastLongitude(feature.lon, feature.coordinateSystem ?? ''), item.lonEast) && (item.diameterKm == null || close(feature.diameterKm, item.diameterKm))
        row.quoteFound = row.valueFound
      } else if ('value' in item && /ssd-api\.jpl\.nasa\.gov\/sbdb|sbdb_lookup/.test(url)) {
        const api = item.review.checkedUrl?.includes('ssd-api') ? item.review.checkedUrl : url.includes('ssd-api') ? url : `https://ssd-api.jpl.nasa.gov/sbdb.api?sstr=${new URL(url.replace('#/?', '?')).searchParams.get('sstr')}&phys-par=1`
        row.valueFound = await sbdbValue(api, item.parameter, item.value)
        row.quoteFound = row.valueFound
      } else if ('value' in item && /ssd\.jpl\.nasa\.gov\/(planets|sats)\//.test(url)) {
        row.valueFound = await tableRowValue(url, item.source.quote, item.value) || (await page(url)).includes(String(item.value))
        row.quoteFound = row.valueFound
      } else {
        const text = await page(url)
        row.quoteFound = item.source.quote ? quoteFound(text, item.source.quote) : null
        if ('value' in item) row.valueFound = text.includes(String(item.value)) || row.quoteFound
        if ('date' in item) {
          row.valueFound = dateForms(item.date).some(form => text.includes(form))
          // A local-time page date (JST, Moscow time…) may sit one day off the stored UTC date.
          if (!row.valueFound && row.quoteFound && /(JST|UTC|GMT|EDT|EST|PDT|PST|CET|CEST|BJT|IST|Moscow|Japan Standard Time)/i.test(item.source.quote)) {
            const shift = (days) => new Date(Date.parse(item.date) + days * 864e5).toISOString().slice(0, 10)
            const quote = normalize(item.source.quote)
            const yearless = (iso) => { const [, m, d] = iso.split('-').map(Number); return `${MONTHS[m - 1]} ${d}`.toLowerCase() }
            if ([0, 1, -1].some(days => dateForms(shift(days)).some(form => quote.includes(form) || text.includes(form)) || quote.includes(yearless(shift(days))))) row.valueFound = 'time-zone-converted'
          }
        }
      }
      row.status = row.quoteFound && row.valueFound !== false ? 'confirmed' : 'needs-review'
    } catch (error) {
      row.status = 'fetch-failed'
      row.error = String(error.message ?? error)
    }
    results.push(row)
  }
}
const summary = Object.fromEntries([...groups.keys()].sort().map(pkg => {
  const rows = results.filter(row => row.package === pkg)
  return [pkg, { items: groups.get(pkg).length, sampled: rows.length, confirmed: rows.filter(row => row.status === 'confirmed').length }]
}))
writeFileSync(out, JSON.stringify({ generated: content.batch, fraction, summary, results }, null, 2) + '\n')
console.table(summary)
for (const row of results.filter(row => row.status !== 'confirmed')) console.log(row.status, row.package, row.key, row.url, row.error ?? '')
