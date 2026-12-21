// Integrate locally frozen NASA/JPL Horizons type-21 SPKs for named Centaurs.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { validateHorizonsSource, cropHorizonsTarget, horizonsManifestFields, readProfileManifests, writeProfileManifests } from './integrate-horizons-shared.mjs'

const cache = process.env.SOLAR_HORIZONS_ASTEROID_BATCH30_CACHE ?? '.cache/horizons-centaur-batch30-20260914'
const output = 'public/data/ephemerides'
const batch = 'horizons-centaur-batch30-20260914'
const coreId = 'de440s-2000-01-01-2051-01-01'
const targets = [
  ['narcissus', '37117 Narcissus', '37117', 20037117],
  ['crantor', '83982 Crantor', '83982', 20083982],
  ['rhiphonos', '346889 Rhiphonos', '346889', 20346889],
]
const profileWindows = { pages: ['2026-01-01', '2027-01-01'], full: ['2020-01-01', '2031-01-01'] }

await mkdir(output, { recursive: true })
const manifests = await readProfileManifests(profileWindows, coreId)
for (const [slug, name, designation, target] of targets) {
  const bytes = await readFile(join(cache, `${slug}.bsp`))
  const evidence = JSON.parse(await readFile(join(cache, `${slug}.json`), 'utf8'))
  const source = validateHorizonsSource(evidence, bytes, slug, target, designation, false)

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
        sourceSelection: `${name} frozen from one NASA/JPL Horizons SPK response; original type-21 records retained, no refitting.`,
        sourceSnapshot: { responseSha256: source.responseSha256, binarySha256: source.sha256, retrievedAt: source.retrievedAt },
        windowPolicy: `${from} to ${to} TDB`,
      },
    }
    manifest.files.push(entries[profile])
  }
  console.log(`${name}: pages ${entries.pages.bytes} bytes; full ${entries.full.bytes} bytes`)
}
await writeProfileManifests(manifests)
