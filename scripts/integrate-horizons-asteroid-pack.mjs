// Integrate a deliberately bounded, locally frozen NASA/JPL Horizons SPK pack.
// The API is a mutable service, so the cache is the release input: every
// source response must carry binary and response hashes before publication.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { validateHorizonsSource, cropHorizonsTarget, horizonsManifestFields, readProfileManifests, writeProfileManifests } from './integrate-horizons-shared.mjs'

const cache = process.env.SOLAR_HORIZONS_ASTEROID_CACHE ?? '.cache/horizons-asteroids-20260909'
const output = 'public/data/ephemerides'
const batch = 'horizons-asteroids-20260909'
const coreId = 'de440s-2000-01-01-2051-01-01'
const targets = [
  ['ida', 'Ida', 243, 20000243],
  ['eros', 'Eros', 433, 20000433],
  ['gaspra', 'Gaspra', 951, 20000951],
  ['itokawa', 'Itokawa', 25143, 20025143],
  ['apophis', 'Apophis', 99942, 20099942],
  ['ryugu', 'Ryugu', 162173, 20162173],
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
  const source = validateHorizonsSource(evidence, bytes, slug, target, String(designation), false)

  const entries = {}
  for (const [profile, [from, to]] of Object.entries(profileWindows)) {
    const manifest = manifests[profile]
    if (manifest.files.some(file => file.targets?.includes(target))) throw new Error(`Target ${target} already exists in ${profile}`)
    const result = await cropHorizonsTarget(bytes, source, target, from, to)
    const id = `horizons-${slug}-${from}-${to}`
    const path = `${id}.bsp`
    await writeFile(join(output, path), result.buffer)
    entries[profile] = {
      ...horizonsManifestFields(result, id, path, source),
      // These records are direct heliocentric states (center 10); they do not
      // need a second solution kernel in the dependency chain.
      solution: 'HORIZONS type-21 heliocentric state',
      integrationBatch: batch,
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
