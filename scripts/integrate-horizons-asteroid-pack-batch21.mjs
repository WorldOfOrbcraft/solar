import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { validateHorizonsSource, cropHorizonsTarget, horizonsManifestFields, readProfileManifests, writeProfileManifests } from './integrate-horizons-shared.mjs'

const cache = process.env.SOLAR_HORIZONS_ASTEROID_BATCH21_CACHE ?? '.cache/horizons-asteroids-batch21-20260914'
const output = 'public/data/ephemerides'
const batch = 'horizons-asteroids-batch21-20260914'
const coreId = 'de440s-2000-01-01-2051-01-01'
const targets = [
  ['aw197', '2002 AW197', 55565, 20055565],
  ['ms4', '2002 MS4', 307261, 20307261],
  ['az84', '2003 AZ84', 208996, 20208996],
  ['gv9', '2004 GV9', 120132, 20120132],
  ['tx300', '2002 TX300', 55636, 20055636],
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
    if (manifest.files.some((file) => file.targets?.includes(target))) throw new Error(`Target ${target} already exists in ${profile}`)
    const result = await cropHorizonsTarget(bytes, source, target, from, to, source.sha256)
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
      },
    }
    manifest.files.push(entries[profile])
  }
  console.log(`${name}: pages ${entries.pages.bytes} bytes; full ${entries.full.bytes} bytes`)
}

await writeProfileManifests(manifests)
