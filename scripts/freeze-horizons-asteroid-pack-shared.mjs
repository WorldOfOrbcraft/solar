import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fetchHorizonsSpk } from './lib/horizons-spk.mjs'

export async function freezeAsteroidPack(cache, targets, refresh, { logPath = false, logSolution = false } = {}) {
  await mkdir(cache, { recursive: true })
  for (const [slug, name, designation, target] of targets) {
    const binaryPath = join(cache, `${slug}.bsp`)
    const evidencePath = join(cache, `${slug}.json`)
    if (!refresh) {
      try {
        await readFile(binaryPath)
        await readFile(evidencePath)
        console.log(logPath ? `${name}: retained ${binaryPath}` : `${name}: retained existing frozen response`)
        continue
      } catch {}
    }
    const result = await fetchHorizonsSpk({ designation, target, from: '2020-01-01', to: '2031-01-01' })
    await writeFile(binaryPath, result.buffer)
    await writeFile(evidencePath, `${JSON.stringify({ source: result.source }, null, 2)}\n`)
    console.log(`${name}: ${result.source.bytes} bytes; binary ${result.source.sha256}; response ${result.source.responseSha256}`)
    if (logSolution) console.log(result.source.solution?.slice(0, 1200) ?? 'no solution metadata')
  }
}
