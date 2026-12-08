// Prints Markdown before/after tables from two sets of scripts/perf outputs.
// Usage: node scripts/perf/compare.mjs docs/benchmarks/perf-20261208-orbcraft0140
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const directory = process.argv[2] ?? 'docs/benchmarks/perf-20261208'
const read = (name) => JSON.parse(readFileSync(join(directory, name), 'utf8'))
const KiB = (bytes) => bytes / 1024
const change = (before, after) => before === 0 ? (after === 0 ? '0%' : 'new') : `${after >= before ? '+' : ''}${(((after - before) / before) * 100).toFixed(1)}%`
const row = (label, before, after, digits = 1, unit = '') => `| ${label} | ${before.toFixed(digits)}${unit} | ${after.toFixed(digits)}${unit} | ${change(before, after)} |`
const header = (title) => [`#### ${title}`, '', '| Metric | Before | After | Change |', '| --- | ---: | ---: | ---: |']

const lines = []
{
  const before = read('before-bundle.json'), after = read('after-bundle.json')
  lines.push(...header('Bundle (dist/)'))
  lines.push(row('Files', before.totals.files, after.totals.files, 0))
  lines.push(row('Total raw (KiB)', KiB(before.totals.raw), KiB(after.totals.raw)))
  lines.push(row('Total gzip (KiB)', KiB(before.totals.gzip), KiB(after.totals.gzip)))
  lines.push(row('Total brotli (KiB)', KiB(before.totals.brotli), KiB(after.totals.brotli)))
  lines.push(row('JS files', before.totals.jsFiles, after.totals.jsFiles, 0))
  lines.push(row('JS brotli (KiB)', KiB(before.totals.jsBrotli), KiB(after.totals.jsBrotli)))
  lines.push(row('CSS brotli (KiB)', KiB(before.totals.cssBrotli), KiB(after.totals.cssBrotli)))
  lines.push(row('First-screen requests', before.firstScreen.requests, after.firstScreen.requests, 0))
  lines.push(row('First-screen raw (KiB)', KiB(before.firstScreen.raw), KiB(after.firstScreen.raw)))
  lines.push(row('First-screen gzip (KiB)', KiB(before.firstScreen.gzip), KiB(after.firstScreen.gzip)))
  lines.push(row('First-screen brotli (KiB)', KiB(before.firstScreen.brotli), KiB(after.firstScreen.brotli)))
  lines.push('', '20 largest files after the change (raw / brotli KiB):', '')
  lines.push(after.largest.slice(0, 20).map(file => `\`${file.name}\` ${KiB(file.raw).toFixed(1)} / ${KiB(file.brotli).toFixed(1)}`).join(' · '), '')
}
{
  const before = read('before-build.json'), after = read('after-build.json')
  lines.push(...header('Build steps (warm, ms)'))
  for (const step of before.steps) {
    const next = after.steps.find(item => item.step === step.step)
    if (next) lines.push(row(step.step, step.ms, next.ms, 0))
  }
  lines.push(row('total', before.total, after.total, 0), '')
}
{
  const before = read('before-data.json'), after = read('after-data.json')
  lines.push(...header('Data files (raw KiB · parse ms)'))
  for (const file of before.filter(item => !item.path.startsWith('dist/')).slice(0, 10)) {
    const next = after.find(item => item.path === file.path)
    if (!next) continue
    lines.push(row(`${file.path} raw KiB`, KiB(file.raw), KiB(next.raw)))
    lines.push(row(`${file.path} brotli KiB`, KiB(file.brotli), KiB(next.brotli)))
    lines.push(row(`${file.path} parse ms`, file.parseMs, next.parseMs, 2))
  }
  lines.push('')
}
{
  const before = read('before-pages.json').results, after = read('after-pages.json').results
  for (const profile of ['desktop', 'mobile']) {
    lines.push(`#### Pages — ${profile}${profile === 'mobile' ? ' (390×844, 4× CPU, 9 Mbps / 150 ms)' : ''}`, '', '| Route | LCP ms | CLS | TBT ms | Requests | Transfer KiB | Data requests | Heap MiB | Frame p50/p95/p99 ms |', '| --- | --- | --- | --- | --- | --- | --- | --- | --- |')
    for (const old of before.filter(item => item.profile === profile)) {
      const now = after.find(item => item.profile === profile && item.route === old.route)
      if (!now) continue
      const pair = (key, digits = 0) => `${(old[key] ?? 0).toFixed(digits)} → ${(now[key] ?? 0).toFixed(digits)} (${change(old[key] ?? 0, now[key] ?? 0)})`
      const frames = (item) => item.frameP50 === undefined ? '—' : `${item.frameP50.toFixed(0)}/${item.frameP95.toFixed(0)}/${item.frameP99.toFixed(0)}`
      lines.push(`| ${old.route} | ${pair('lcp')} | ${(old.cls ?? 0).toFixed(2)} → ${(now.cls ?? 0).toFixed(2)} | ${pair('tbt')} | ${pair('requests')} | ${pair('transferKiB')} | ${pair('dataRequests')} | ${pair('heapMiB', 1)} | ${frames(old)} → ${frames(now)} |`)
    }
    lines.push('')
  }
}
console.log(lines.join('\n'))
