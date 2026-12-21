import { spawn } from 'node:child_process'

export const serve = (dist, port) => new Promise((resolve, reject) => {
  const child = spawn(process.execPath, ['scripts/perf/serve.mjs', '--dist', dist, '--port', port], { stdio: ['ignore', 'pipe', 'inherit'] })
  child.stdout.once('data', () => resolve(child))
  child.once('error', reject)
})
