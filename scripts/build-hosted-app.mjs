import { execFileSync } from 'node:child_process'
const env = { ...process.env, SOLAR_ATLAS_WEB_EXECUTION: 'segmented', SOLAR_ATLAS_PRODUCT_PROFILE: 'full', SOLAR_ATLAS_EPHEMERIS_PROFILE: 'full', SOLAR_ATLAS_BUILD_ENV: 'vercel', GITHUB_SHA: process.env.VERCEL_GIT_COMMIT_SHA || process.env.GITHUB_SHA || process.env.DEPLOYMENT_COMMIT_SHA }
for (const args of [
  ['scripts/export-solar-pack.mjs', '--check'],
  ['scripts/build-artifacts.mjs', 'prepare'],
  ['node_modules/typescript/bin/tsc', '-b'],
  ['node_modules/vite/bin/vite.js', 'build'],
  ['scripts/build-artifacts.mjs', 'finalize-hosted'],
]) execFileSync(process.execPath, args, { env, stdio: 'inherit' })
