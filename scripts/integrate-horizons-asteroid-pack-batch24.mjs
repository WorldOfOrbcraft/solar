import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { validateHorizonsSource, cropHorizonsTarget, horizonsManifestFields, readProfileManifests, writeProfileManifests } from './integrate-horizons-shared.mjs'

const cache = process.env.SOLAR_HORIZONS_ASTEROID_BATCH24_CACHE ?? '.cache/horizons-asteroids-batch24-20260914'
const output = 'public/data/ephemerides'
const batch = 'horizons-asteroids-batch24-20260914'
const coreId = 'de440s-2000-01-01-2051-01-01'
const targets = [
  ['tl66', '15874 (1996 TL66)', 15874, 20015874],
  ['to66', '19308 (1996 TO66)', 19308, 20019308],
  ['ur163', '42301 (2001 UR163)', 42301, 20042301],
  ['lempo', '47171 Lempo (1999 TC36)', 47171, 20047171],
  ['silanunam', '79360 Sila-Nunam (1997 CS29)', 79360, 20079360],
  ['vs2', '84922 (2003 VS2)', 84922, 20084922],
  ['rr43', '145453 (2005 RR43)', 145453, 20145453],
  ['gkunhomdima', "229762 G!kun||'homdima (2007 UK126)", 229762, 20229762],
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
