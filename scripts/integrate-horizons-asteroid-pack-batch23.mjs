import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { validateHorizonsSource, cropHorizonsTarget, horizonsManifestFields, readProfileManifests, writeProfileManifests } from './integrate-horizons-shared.mjs'

const cache = process.env.SOLAR_HORIZONS_ASTEROID_BATCH23_CACHE ?? '.cache/horizons-asteroids-batch23-20260914'
const output = 'public/data/ephemerides'
const batch = 'horizons-asteroids-batch23-20260914'
const coreId = 'de440s-2000-01-01-2051-01-01'
const targets = [
  ['rr245', '523794 2015 RR245', 523794, 20523794],
  ['vp113', '2012 VP113', 'DES=50666516', 50666516],
  ['uz224', '2014 UZ224', 'DES=50760674', 50760674],
  ['chiminigagua', '532037 Chiminigagua (2013 FY27)', 'DES=20532037', 20532037],
  ['leleakuhonua', '541132 Leleakuhonua (2015 TG387)', 'DES=20541132', 20541132],
  ['sy99', '2013 SY99', 'DES=50773852', 50773852],
  ['xr190', '612911 (2004 XR190)', 'DES=20612911', 20612911],
  ['dziewanna', '471143 Dziewanna (2010 EK139)', 'DES=20471143', 20471143],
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
