// Before deploying: every file under assets/ of a local dist whose name the live deployment also serves must have the
// same bytes there (a bundler plugin that changes a chunk after hashing would otherwise reuse a name for other
// content). Fetches each such file from the live origin and compares SHA-256. Usage: node live-name-check.mjs <dist> <origin>
import { readFileSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
const [dist, origin] = process.argv.slice(2)
const manifest = await (await fetch(`${origin}/asset-manifest.json`)).json()
const live = new Set((JSON.stringify(manifest).match(/assets\/[^"]+?\.(?:js|css)/g) ?? []))
const local = readdirSync(`${dist}/assets`).map(f => `assets/${f}`)
const shared = local.filter(f => live.has(f))
let differ = 0
for (const f of shared) {
  const response = await fetch(`${origin}/${f}`)
  const remote = Buffer.from(await response.arrayBuffer())
  const a = createHash('sha256').update(readFileSync(`${dist}/${f}`)).digest('hex'), b = createHash('sha256').update(remote).digest('hex')
  if (a !== b) { differ++; console.log(`DIFFERENT CONTENT ${f} (local ${a.slice(0, 12)}, live ${b.slice(0, 12)}, ${response.headers.get('cache-control')})`) }
}
console.log(`live names ${live.size}, local names ${local.length}, shared names ${shared.length}, shared with other content ${differ}`)
process.exit(differ ? 1 : 0)
