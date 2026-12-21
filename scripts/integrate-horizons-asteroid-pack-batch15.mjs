// Integrate a separately frozen, bounded NASA/JPL Horizons SPK pack.
// Original type-21 records are retained; no refit, extrapolation or N-body
// model is introduced. Hektor and Agamemnon are primary heliocentric states;
// this pack does not claim companion/system-center coverage.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { validateHorizonsSource, cropHorizonsTarget, horizonsManifestFields, readProfileManifests, writeProfileManifests } from './integrate-horizons-shared.mjs'

const cache = process.env.SOLAR_HORIZONS_ASTEROID_BATCH15_CACHE ?? '.cache/horizons-asteroids-batch15-20260909'
const output = 'public/data/ephemerides'
const batch = 'horizons-asteroids-batch15-20260909'
const coreId = 'de440s-2000-01-01-2051-01-01'
const targets = [
  ['eunomia', 'Eunomia', 15, 20000015],
  ['thisbe', 'Thisbe', 88, 20000088],
  ['hektor', 'Hektor', 624, 20000624],
  ['agamemnon', 'Agamemnon', 911, 20000911],
]
const profileWindows = {
  pages: ['2026-01-01', '2027-01-01'],
  full: ['2020-01-01', '2031-01-01'],
}

await mkdir(output, { recursive: true })
const manifests = await readProfileManifests(profileWindows, coreId)

for (const [slug, name, designation, target] of targets) {
  const bytes = await readFile(join(cache, `${slug}.bsp`))
  const evidence = JSON.parse(await readFile(join(cache, `${slug}.json`), 'utf8'))
  const source = validateHorizonsSource(evidence, bytes, slug, target, String(designation), true)

  const entries = {}
  for (const [profile, [from, to]] of Object.entries(profileWindows)) {
    const manifest = manifests[profile]
    if (manifest.files.some(file => file.targets?.includes(target))) throw new Error(`Target ${target} already exists in ${profile}`)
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
        stateBoundary: (name === 'Hektor' || name === 'Agamemnon')
          ? 'Primary heliocentric state only; companion/system-center coverage is not included.'
          : undefined,
      },
    }
    manifest.files.push(entries[profile])
  }
  console.log(`${name}: pages ${entries.pages.bytes} bytes; full ${entries.full.bytes} bytes`)
}

await writeProfileManifests(manifests)
