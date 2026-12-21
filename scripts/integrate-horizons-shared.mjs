import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { cropSpk } from './crop-spk.mjs'

const manifestPath = profile => profile === 'pages' ? 'src/data/ephemeris-manifest.json' : 'src/data/ephemeris-manifest-full.json'
const toEt = (date) => (Date.parse(`${date}T00:00:00Z`) / 86400000 + 2440587.5 - 2451545) * 86400

export async function readProfileManifests(profileWindows, coreId) {
  const manifests = {}
  for (const profile of Object.keys(profileWindows)) {
    const path = manifestPath(profile)
    manifests[profile] = JSON.parse(await readFile(path, 'utf8'))
    if (!manifests[profile].files.some(file => file.id === coreId)) throw new Error(`Missing DE440 core in ${profile} manifest`)
  }
  return manifests
}

export async function writeProfileManifests(manifests) {
  for (const [profile, manifest] of Object.entries(manifests)) {
    const path = manifestPath(profile)
    await writeFile(path, `${JSON.stringify(manifest, null, 2)}\n`)
    console.log(`${profile}: ${manifest.files.length} files, ${manifest.files.reduce((sum, file) => sum + file.bytes, 0)} bytes`)
  }
}

export function cropHorizonsTarget(bytes, source, target, from, to, sourceHash) {
  const input = { size: bytes.length, identity: source, read: async (start, length) => bytes.subarray(start, start + length) }
  if (sourceHash !== undefined) input.sha256 = sourceHash
  return cropSpk(input, { startEt: toEt(from), endEt: toEt(to), targets: [target] })
}

export function horizonsManifestFields(result, id, path, source) {
  return {
    id, path, sha256: result.sha256, bytes: result.buffer.length,
    targets: [...new Set(result.segments.map(segment => segment.target))],
    startEt: Math.min(...result.segments.map(segment => segment.startEt)),
    endEt: Math.max(...result.segments.map(segment => segment.endEt)),
    source: source.source, sourceIdentity: source, core: false,
  }
}

// Older frozen manifests omit timeScale. Each batch specifies its original contract.
export function validateHorizonsSource(evidence, bytes, slug, target, designation, requireTdb) {
  const source = evidence.source
  if (source.source?.startsWith('https://') !== true || source.target !== target || source.designation !== designation
    || source.from !== '2020-01-01' || source.to !== '2031-01-01' || (requireTdb && source.timeScale !== 'TDB')
    || !source.responseSha256 || !source.retrievedAt) throw new Error(`Incomplete Horizons provenance for ${slug}`)
  if (bytes.length !== source.bytes || createHash('sha256').update(bytes).digest('hex') !== source.sha256)
    throw new Error(`Horizons checksum mismatch for ${slug}`)
  return source
}
