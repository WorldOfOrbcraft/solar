// Lead machine re-read of JPL SBDB records at full precision. The SBDB API rounds
// orbital elements to three significant figures unless full-prec=1 is requested,
// which would pair a rounded value with a much smaller sigma.
// Usage: node scripts/content/sbdb-verify.mjs <batch-dir>  → <batch-dir>/checks/sbdb-lead.json
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const SBDB_ELEMENTS = { semiMajorAxis: 'a', eccentricity: 'e', inclination: 'i', siderealOrbitPeriod: 'per' }

export async function readSbdb(sstr) {
  const url = `https://ssd-api.jpl.nasa.gov/sbdb.api?sstr=${encodeURIComponent(sstr)}&phys-par=1&full-prec=1`
  const response = await fetch(url, { headers: { 'user-agent': 'content-verifier' } })
  if (!response.ok) throw new Error(`SBDB ${sstr}: HTTP ${response.status}`)
  const record = await response.json()
  const elements = Object.fromEntries((record.orbit?.elements ?? []).map(element => [element.name, element]))
  return { url, epoch: record.orbit?.epoch, fullname: record.object?.fullname, elements }
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
  const batch = process.argv[2] ?? 'content-drafts/2026-12-08'
  const rows = []
  const cache = new Map()
  for (const file of readdirSync(join(batch, 'drafts')).filter(name => name.endsWith('.json'))) {
    const draft = JSON.parse(readFileSync(join(batch, 'drafts', file), 'utf8'))
    for (const item of draft.items) {
      const element = SBDB_ELEMENTS[item.parameter]
      const sstr = /sbdb/.test(item.source?.url ?? '') && new URL(item.source.url.replace('#/?', '?')).searchParams.get('sstr')
      if (!element || !sstr) continue
      try {
        if (!cache.has(sstr)) cache.set(sstr, await readSbdb(sstr))
        const record = cache.get(sstr)
        const row = record.elements[element]
        if (!row?.value) throw new Error(`no ${element}`)
        rows.push({
          key: `${item.body}/${item.parameter}`, sstr, element, url: record.url, epoch: record.epoch,
          value: Number(row.value), sigma: row.sigma ? Number(row.sigma) : null, units: row.units,
          draftValue: item.value,
          quote: JSON.stringify({ name: row.name, value: row.value, sigma: row.sigma, units: row.units }),
        })
      } catch (error) {
        rows.push({ key: `${item.body}/${item.parameter}`, sstr, error: String(error.message ?? error) })
      }
    }
  }
  writeFileSync(join(batch, 'checks', 'sbdb-lead.json'), JSON.stringify(rows, null, 2) + '\n')
  for (const row of rows) {
    const drift = row.error ? row.error : Math.abs(row.value - row.draftValue) / Math.abs(row.value || 1)
    console.log(row.key.padEnd(34), row.error ? row.error : `${row.draftValue} → ${row.value} ± ${row.sigma} ${row.units ?? ''} (rel ${drift.toExponential(1)})`)
  }
}
