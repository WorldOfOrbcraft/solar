// One command for every repository check, in the order a failure is cheapest to fix:
// lint → strict type check → content pack freshness → catalog fallback orbits → pack audit → surface map science → hosted build →
// performance report (prints sizes; no budget fails).
// Usage: bun scripts/check.mjs [--skip-build]   (bun run check)
import { execFileSync } from 'node:child_process'

const skipBuild = process.argv.includes('--skip-build')
const steps = [
  ['lint', ['node_modules/eslint/bin/eslint.js', '.']],
  ['type check (strict)', ['node_modules/typescript/bin/tsc', '-b']],
  ['content pack is current', ['scripts/export-solar-pack.mjs', '--check']],
  ['catalog fallback orbits are current', ['scripts/generate-catalog-osculation.mjs', '--check']],
  ['content pack audit', ['scripts/content/audit-pack.mjs']],
  ['surface map science', ['scripts/checks/surface-map.mjs']],
  ...(skipBuild ? [] : [['hosted build', ['scripts/build-hosted-app.mjs']]]),
  ['performance report', ['scripts/perf/check.mjs']],
]
for (const [name, args] of steps) {
  const started = performance.now()
  process.stdout.write(`\n▶ ${name}\n`)
  try {
    execFileSync(process.execPath, args, { stdio: 'inherit' })
  } catch {
    console.error(`\n✗ ${name} failed`)
    process.exit(1)
  }
  console.log(`✓ ${name} (${((performance.now() - started) / 1000).toFixed(1)} s)`)
}
console.log('\nAll checks passed.')
