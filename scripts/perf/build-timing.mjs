// Times each step of the hosted (Vercel segmented) build, the same steps as
// scripts/build-hosted-app.mjs. Usage: node scripts/perf/build-timing.mjs [--out file.json]
import { execFileSync } from 'node:child_process'
import { writeFile } from 'node:fs/promises'

const env = { ...process.env, SOLAR_ATLAS_WEB_EXECUTION: 'segmented', SOLAR_ATLAS_PRODUCT_PROFILE: 'full', SOLAR_ATLAS_EPHEMERIS_PROFILE: 'full', SOLAR_ATLAS_BUILD_ENV: 'vercel' }
const steps = [
  ['solar-pack check', ['scripts/export-solar-pack.mjs', '--check']],
  ['artifacts prepare', ['scripts/build-artifacts.mjs', 'prepare']],
  ['tsc -b', ['node_modules/typescript/bin/tsc', '-b']],
  ['vite build', ['node_modules/vite/bin/vite.js', 'build', '--logLevel', 'warn']],
  ['artifacts finalize-hosted', ['scripts/build-artifacts.mjs', 'finalize-hosted']],
]
const results = []
const started = performance.now()
for (const [name, args] of steps) {
  const start = performance.now()
  execFileSync(process.execPath, args, { env, stdio: ['ignore', 'ignore', 'inherit'] })
  results.push({ step: name, ms: Math.round(performance.now() - start) })
}
const total = Math.round(performance.now() - started)
for (const { step, ms } of results) console.log(`${step.padEnd(28)} ${String(ms).padStart(7)} ms`)
console.log(`${'total'.padEnd(28)} ${String(total).padStart(7)} ms`)
const out = process.argv.indexOf('--out')
if (out >= 0) await writeFile(process.argv[out + 1], JSON.stringify({ steps: results, total }, null, 2) + '\n')
