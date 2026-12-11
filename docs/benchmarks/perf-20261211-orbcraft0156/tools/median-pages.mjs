// Medians of the alternating runs per build: node median-pages.mjs <runs.jsonl> <build> <out.json>
import { readFileSync, writeFileSync } from 'node:fs'
const [file, build, out] = process.argv.slice(2)
const runs = readFileSync(file, 'utf8').trim().split('\n').map(line => JSON.parse(line)).filter(run => run.build === build)
const median = values => { const s = values.filter(v => v !== undefined).sort((a, b) => a - b); if (!s.length) return undefined; const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2 }
const results = runs[0].results.map(row => {
  const rows = runs.map(run => run.results.find(r => r.route === row.route && r.profile === row.profile))
  const result = { route: row.route, profile: row.profile, runs: rows.length }
  for (const key of Object.keys(row)) if (typeof row[key] === 'number' && key !== 'runs') result[key] = median(rows.map(r => r[key]))
  return result
})
writeFileSync(out, JSON.stringify({ build, runs: runs.length, results }, null, 2) + '\n')
