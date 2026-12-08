// Lead review aid: re-reads every Gazetteer Feature page cited by the G* drafts and
// extracts the page-default control network and coordinate system values (the
// values the Gazetteer shows a visitor), then compares them with the drafts.
// Usage: node scripts/content/gazetteer-verify.mjs <batch-dir> [--out file.json]
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const batch = process.argv[2] ?? 'content-drafts/2026-12-08'
const outIndex = process.argv.indexOf('--out')
const text = (html) => html.replace(/<[^>]*>/g, ' ').replace(/&deg;/g, '°').replace(/\s+/g, ' ').trim()

export async function readFeature(url) {
  const response = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; solar-atlas-content-review)' } })
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`)
  const html = await response.text()
  const name = /<th>\s*Feature Name\s*<\/th>\s*<td[^>]*>([\s\S]*?)<\/td>/i.exec(html)?.[1]
  const target = /<th>\s*Target\s*<\/th>\s*<td[^>]*>([\s\S]*?)<\/td>/i.exec(html)?.[1]
  const system = /id="selected_coordinate_system" type="hidden" value="(\d+)"[\s\S]*?id="coordinate_system_name"[^>]*>([^<]*)</i.exec(html)
  const cnet = /<option label="([^"]+)" value="(\d+)"\s*selected/i.exec(html)
  const rowClass = cnet ? `geom-${cnet[2]} cs-${system[1]}` : `cs-${system?.[1]}`
  const rows = [...html.matchAll(/<tr class="geometry ([^"]+)">\s*<th>([^<]+)<\/th>\s*<td[^>]*>([\s\S]*?)<\/td>/g)]
    .filter(([, classes]) => classes.includes(rowClass))
  const field = (label) => {
    const row = rows.find(([, , heading]) => heading.trim() === label)
    return row ? text(row[3]) : null
  }
  const approval = /<th>\s*Approval Date\s*<\/th>\s*<td[^>]*>([\s\S]*?)<\/td>/i.exec(html)?.[1]
  const number = (value) => value === null ? null : Number.parseFloat(value)
  return {
    url, name: name && text(name), target: target && text(target), controlNetwork: cnet?.[1] ?? null,
    coordinateSystem: system?.[2]?.trim() ?? null,
    lat: number(field('Center Latitude')), lon: number(field('Center Longitude')), diameterKm: number(field('Diameter')),
    approval: approval ? text(approval) : null,
    quote: `Center Latitude ${field('Center Latitude')} Center Longitude ${field('Center Longitude')}`,
  }
}

export function eastLongitude(lon, system) {
  if (/\+West/i.test(system)) return Number(((360 - lon) % 360).toFixed(4))
  return lon
}

if (process.argv[1].endsWith('gazetteer-verify.mjs')) {
  const report = []
  for (const file of readdirSync(join(batch, 'drafts')).filter(name => name.startsWith('G'))) {
    const draft = JSON.parse(readFileSync(join(batch, 'drafts', file), 'utf8'))
    for (const item of draft.items) {
      try {
        const page = await readFeature(item.source.url)
        const lonEast = eastLongitude(page.lon, page.coordinateSystem ?? '')
        const same = page.lat === item.lat && lonEast === item.lonEast && page.diameterKm === item.diameterKm
        report.push({ package: draft.package, id: item.id, same, draft: { lat: item.lat, lonEast: item.lonEast, diameterKm: item.diameterKm }, page: { ...page, lonEast } })
        console.log(`${same ? 'same' : 'DIFF'} ${item.id}: page ${page.name} (${page.target}) ${page.lat}, ${page.lon} ${page.coordinateSystem} [${page.controlNetwork}] Ø${page.diameterKm} · draft ${item.lat}, ${item.lonEast}, Ø${item.diameterKm}`)
      } catch (error) {
        report.push({ package: draft.package, id: item.id, error: String(error) })
        console.log(`ERROR ${item.id}: ${error}`)
      }
    }
  }
  if (outIndex >= 0) writeFileSync(process.argv[outIndex + 1], JSON.stringify(report, null, 2) + '\n')
}
