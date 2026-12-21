// Integrate a separately frozen, bounded NASA/JPL Horizons SPK pack.
// Original type-21 records are retained; no refit, extrapolation or N-body
// model is introduced. These direct asteroid targets are primary heliocentric
// states only; this pack does not claim companion/system-center coverage.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { validateHorizonsSource, cropHorizonsTarget, horizonsManifestFields, readProfileManifests, writeProfileManifests } from './integrate-horizons-shared.mjs'

const cache = process.env.SOLAR_HORIZONS_ASTEROID_BATCH18_CACHE ?? '.cache/horizons-asteroids-batch18-20260910'
const output = 'public/data/ephemerides'
const batch = 'horizons-asteroids-batch18-20260910'
const coreId = 'de440s-2000-01-01-2051-01-01'
const targets = [
  ['pallas', 'Pallas', 2, 20000002, 2000002],
  ['vesta', 'Vesta', 4, 20000004, 2000004],
  ['hygiea', 'Hygiea', 10, 20000010, 2000010],
  ['psyche', 'Psyche', 16, 20000016, 2000016],
]
const profileWindows = {
  pages: ['2026-01-01', '2027-01-01'],
  full: ['2020-01-01', '2031-01-01'],
}

await mkdir(output, { recursive: true })
const manifests = await readProfileManifests(profileWindows, coreId)

for (const [slug, name, designation, target, legacyTarget] of targets) {
  const bytes = await readFile(join(cache, `${slug}.bsp`))
  const evidence = JSON.parse(await readFile(join(cache, `${slug}.json`), 'utf8'))
  const source = validateHorizonsSource(evidence, bytes, slug, target, String(designation), true)

  const entries = {}
  for (const [profile, [from, to]] of Object.entries(profileWindows)) {
    const manifest = manifests[profile]
    const existing = manifest.files.filter(file => file.targets?.includes(target) || file.targets?.includes(legacyTarget))
    const result = await cropHorizonsTarget(bytes, source, target, from, to)
    const id = `${batch}-${slug}-${from}-${to}`
    const path = `${id}.bsp`
    await writeFile(join(output, path), result.buffer)
    entries[profile] = {
      ...horizonsManifestFields(result, id, path, source),
      solution: 'HORIZONS type-21 heliocentric state', integrationBatch: batch,
      selectionEvidence: {
        sourceSelection: `${name} (${designation}) frozen from one NASA/JPL Horizons SPK response; original type-21 records retained, no refitting.`,
        sourceSnapshot: { responseSha256: source.responseSha256, binarySha256: source.sha256, retrievedAt: source.retrievedAt },
        windowPolicy: `${from} to ${to} TDB`,
        stateBoundary: 'Primary heliocentric state only; companion/system-center coverage is not included.',
      },
    }
    for (const oldFile of existing) manifest.files.splice(manifest.files.indexOf(oldFile), 1)
    manifest.files.push(entries[profile])
  }
  console.log(`${name}: pages ${entries.pages.bytes} bytes; full ${entries.full.bytes} bytes`)
}

await writeProfileManifests(manifests)
