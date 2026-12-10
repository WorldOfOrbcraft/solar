// Requests and the d3-geo chunks a route loads, for each dist: node route-count.mjs <route> <dist>...
import { spawn } from 'node:child_process'
import { chromium } from 'playwright-core'
const [route, ...dists] = process.argv.slice(2)
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let port = 47371
for (const dist of dists) {
  const child = await new Promise(r => { const c = spawn(process.execPath, ['scripts/perf/serve.mjs', '--dist', dist, '--port', String(port)], { stdio: ['ignore', 'pipe', 'inherit'] }); c.stdout.once('data', () => r(c)) })
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  await context.addInitScript(() => localStorage.setItem('solar-atlas-first-run-v1', 'complete'))
  const page = await context.newPage()
  const urls = []
  page.on('request', request => urls.push(request.url().replace(/^http:\/\/127\.0\.0\.1:\d+/, '')))
  await page.goto(`http://127.0.0.1:${port}/?page=${route}&lang=en`, { waitUntil: 'networkidle' }); await page.waitForTimeout(4000)
  const js = urls.filter(url => url.endsWith('.js'))
  console.log(`${route} ${dist.split(/[\\/]/).pop()}: ${urls.length} requests, ${js.length} JS; d3-geo chunks: ${js.filter(url => url.includes('d3-geo')).join(' ') || 'none'}`)
  child.kill(); port++; await context.close()
}
await browser.close()
