import { execFileSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'

export function requiresFullWebQuality(paths) {
  return paths.some(path => !(
    path.endsWith('.md') ||
    path.startsWith('docs/') ||
    path === 'LICENSE' ||
    path === 'CITATION.cff' ||
    path.startsWith('.github/ISSUE_TEMPLATE/') ||
    path === '.github/pull_request_template.md'
  ))
}

export function requiresNativeQuality(paths) {
  return paths.some(path => (
    path.startsWith('android/') ||
    path.startsWith('ios/') ||
    path.startsWith('resources/') ||
    /^scripts\/(android-|ios-|native-|verify-native-projects)/.test(path) ||
    path.startsWith('internal/statewire/') ||
    path.startsWith('internal/httpapi/') ||
    path.startsWith('cmd/state-tile-fixture/') ||
    path === 'tests/unit/state-tiles-golden.test.ts' ||
    path.startsWith('tests/fixtures/state-tiles') ||
    path === '.github/workflows/mobile.yml' ||
    path === '.github/workflows/pull-request-quality.yml'
  ))
}

export function requiresBackendQuality(paths) {
  return paths.some(path => path.startsWith('cmd/') || path.startsWith('internal/') ||
    path === 'go.mod' || path === 'go.sum' || path === '.github/workflows/pull-request-quality.yml')
}

export function changedPaths(baseSha, headSha, cwd = process.cwd()) {
  return execFileSync('git', ['diff', '--no-renames', '--name-only', '--diff-filter=ACDMRT', baseSha, headSha], { cwd, encoding: 'utf8' })
    .split(/\r?\n/)
    .filter(Boolean)
}

function classify(baseSha, headSha) {
  if (!baseSha || !headSha || !process.env.GITHUB_OUTPUT) throw new Error('Classification requires base SHA, head SHA, and GITHUB_OUTPUT')
  const paths = changedPaths(baseSha, headSha)
  const full = requiresFullWebQuality(paths)
  const native = requiresNativeQuality(paths)
  appendFileSync(process.env.GITHUB_OUTPUT, `full_web_quality=${full}\n`)
  appendFileSync(process.env.GITHUB_OUTPUT, `native_quality=${native}\n`)
  appendFileSync(process.env.GITHUB_OUTPUT, `backend_quality=${requiresBackendQuality(paths)}\n`)
  process.stdout.write(`Web quality ${full ? 'required' : 'skipped'}; native quality ${native ? 'required' : 'skipped'} for ${paths.length} changed path(s).\n`)
}

try {
  if (process.argv[2] === 'classify') classify(process.argv[3], process.argv[4])
  else if (process.argv[1]?.endsWith('pr-quality-contract.mjs')) throw new Error('Expected "classify <base> <head>"')
} catch (error) {
  process.stderr.write(`${error.message}\n`)
  process.exitCode = 1
}
