// Serve the hosted build's scripts and stylesheets compressed at Brotli quality 11.
// Run after build-hosted-app.mjs, as Vercel's build command does (vercel.json); local builds,
// perf:bundle and perf:check keep dist/assets/ as built.
//
// Vercel compresses static files itself at a level where Brotli is larger than its own gzip: the
// live first screen transferred 159,726 bytes of script (q11: 130,791) and 17,336 of stylesheet
// (q11: 13,361), PERFORMANCE.md "orbcraft 0.15.6 pass". It does not serve precompressed copies on
// its own, and a rewrite does not apply where a file exists, so the files move out of assets/:
// assets-br/ holds each at quality 11 and assets-identity/ as built, both under its own name.
// vercel.json rewrites /assets/<file> to the first, with Content-Encoding: br, for clients that
// accept Brotli and to the second for the rest, which the CDN compresses as before.
// The recipe is Evo's (scripts/precompress-assets.mjs there, its thirteenth round).
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { brotliCompressSync, brotliDecompressSync, constants } from 'node:zlib'

const root = process.argv[2] ?? 'dist'
const source = `${root}/assets`
const files = await readdir(source)
const other = files.filter(file => !/\.(?:js|css)$/.test(file))
if (!files.length || other.length) throw new Error(`precompress: assets/ holds files other than scripts and stylesheets: ${other.join(', ')}`)
for (const dir of ['assets-br', 'assets-identity']) { await rm(`${root}/${dir}`, { recursive: true, force: true }); await mkdir(`${root}/${dir}`) }
let before = 0, after = 0
for (const file of files) {
  const bytes = await readFile(`${source}/${file}`)
  const encoded = brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: bytes.length } })
  if (!brotliDecompressSync(encoded).equals(bytes)) throw new Error(`precompress: ${file} does not round-trip`)
  await writeFile(`${root}/assets-br/${file}`, encoded)
  await rename(`${source}/${file}`, `${root}/assets-identity/${file}`)
  before += bytes.length; after += encoded.length
}
await rm(source, { recursive: true })
console.log(`Precompressed ${files.length} scripts and stylesheets · ${before} → ${after} bytes`)
