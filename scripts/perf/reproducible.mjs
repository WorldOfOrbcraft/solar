// Reproducible-build check: runs the hosted build twice and compares the SHA-256 of
// every file in dist/. With SOURCE_DATE_EPOCH unset the build time is the HEAD commit
// time, so identical inputs must give identical bytes.
// Usage: node scripts/perf/reproducible.mjs
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'

function digests(root) {
  const result = new Map()
  const walk = (directory) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name)
      if (entry.isDirectory()) walk(path)
      else result.set(relative(root, path).replace(/\\/g, '/'), createHash('sha256').update(readFileSync(path)).digest('hex'))
    }
  }
  walk(root)
  return result
}

const build = () => execFileSync(process.execPath, ['scripts/build-hosted-app.mjs'], { stdio: 'ignore' })
build()
const first = digests('dist')
build()
const second = digests('dist')
const differing = [...new Set([...first.keys(), ...second.keys()])].filter(path => first.get(path) !== second.get(path))
const combined = createHash('sha256').update([...first].sort().map(([path, hash]) => `${hash}  ${path}`).join('\n')).digest('hex')
console.log(`${first.size} files · combined dist digest ${combined}`)
if (differing.length) {
  console.error(`${differing.length} file(s) differ between identical builds:`)
  for (const path of differing.slice(0, 20)) console.error(`  ${path}`)
  process.exit(1)
}
console.log('reproducible: two builds produced identical bytes')
