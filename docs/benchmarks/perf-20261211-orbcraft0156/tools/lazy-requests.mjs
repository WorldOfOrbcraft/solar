// Requests and brotli bytes to load a lazy chunk (its static import closure, minus what the first screen and
// an optional set of already loaded chunks hold). Usage: node lazy-requests.mjs <dist> <chunk name prefix>... [--after <prefix>]
import { readFileSync, readdirSync } from 'node:fs'
import { brotliCompressSync, constants } from 'node:zlib'
const [dist, ...rest] = process.argv.slice(2)
const after = rest.includes('--after') ? rest.splice(rest.indexOf('--after'), 2)[1].split(',') : []
const files = readdirSync(`${dist}/assets`).filter(f => f.endsWith('.js'))
const imports = f => [...readFileSync(`${dist}/assets/${f}`, 'utf8').matchAll(/(?:from|import)\s*["']\.\/([^"']+\.js)["']/g)].map(m => m[1])
const closure = (roots, seen = new Set()) => { const stack = [...roots]; while (stack.length) { const f = stack.pop(); if (seen.has(f)) continue; seen.add(f); stack.push(...imports(f)) } return seen }
const html = readFileSync(`${dist}/index.html`, 'utf8')
const entry = [...html.matchAll(/assets\/([^"']+\.js)/g)].map(m => m[1])
const loaded = closure([...entry, ...after.map(p => files.find(f => f.startsWith(p + '-')))])
const br = f => brotliCompressSync(readFileSync(`${dist}/assets/${f}`), { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length
for (const prefix of rest) {
  const file = files.find(f => f.startsWith(prefix + '-'))
  if (!file) { console.log(prefix, 'not found'); continue }
  const need = [...closure([file])].filter(f => !loaded.has(f))
  console.log(`${prefix}: ${need.length} requests, ${need.reduce((s, f) => s + br(f), 0)} B brotli — ${need.join(' ')}`)
}
