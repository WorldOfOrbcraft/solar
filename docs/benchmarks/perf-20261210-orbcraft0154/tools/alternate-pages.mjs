// Alternating perf:pages runs of two dists, one run each slot, appended to <out>.jsonl.
// Usage: node alternate-pages.mjs <out.jsonl> <labelA>=<distA> <labelB>=<distB> [order, e.g. ABBAABBAABBA] [pages.mjs options]
import { spawn, execFileSync } from 'node:child_process'
import { readFileSync, appendFileSync, rmSync } from 'node:fs'
const [out, a, b, order = 'ABBAABBAABBA', ...extra] = process.argv.slice(2)
const builds = { A: a.split('='), B: b.split('=') }
const ports = { A: '47401', B: '47402' }
const servers = []
for (const key of ['A', 'B']) servers.push(await new Promise(r => { const c = spawn(process.execPath, ['scripts/perf/serve.mjs', '--dist', builds[key][1], '--port', ports[key]], { stdio: ['ignore', 'pipe', 'inherit'] }); c.stdout.once('data', () => r(c)) }))
const count = { A: 0, B: 0 }
for (const key of order) {
  const tmp = `${out}.tmp.json`
  execFileSync(process.execPath, ['scripts/perf/pages.mjs', '--url', `http://127.0.0.1:${ports[key]}`, '--runs', '1', '--out', tmp, ...extra], { stdio: ['ignore', 'ignore', 'inherit'] })
  const { results } = JSON.parse(readFileSync(tmp, 'utf8')); rmSync(tmp)
  appendFileSync(out, JSON.stringify({ build: builds[key][0], run: ++count[key], results }) + '\n')
  console.log(new Date().toISOString(), builds[key][0], count[key])
}
for (const s of servers) s.kill()
