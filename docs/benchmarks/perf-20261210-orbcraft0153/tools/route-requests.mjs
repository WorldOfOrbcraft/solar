import { spawn } from 'node:child_process'
import { chromium } from 'playwright-core'
const [route, ...dists] = process.argv.slice(2)
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let port = 47361; const lists = []
for (const dist of dists) {
  const child = await new Promise(r => { const c = spawn(process.execPath, ['scripts/perf/serve.mjs', '--dist', dist, '--port', String(port)], { stdio: ['ignore', 'pipe', 'inherit'] }); c.stdout.once('data', () => r(c)) })
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  await context.addInitScript(() => localStorage.setItem('solar-atlas-first-run-v1', 'complete'))
  const page = await context.newPage(); const cdp = await context.newCDPSession(page); await cdp.send('Network.enable')
  const urls = new Map(), sizes = new Map()
  cdp.on('Network.requestWillBeSent', e => urls.set(e.requestId, e.request.url.replace(/^http:\/\/127\.0\.0\.1:\d+/, '')))
  cdp.on('Network.loadingFinished', e => sizes.set(e.requestId, e.encodedDataLength))
  await page.goto(`http://127.0.0.1:${port}/?page=${route}&lang=en`, { waitUntil: 'networkidle' }); await page.waitForTimeout(3000)
  const list = new Map(); for (const [id, url] of urls) list.set(url.replace(/-[A-Za-z0-9_-]{8}\.(js|css)$/, '.$1'), sizes.get(id) ?? 0)
  lists.push(list); child.kill(); port++; await context.close()
}
const [a, b] = lists
for (const k of new Set([...a.keys(), ...b.keys()])) if (a.get(k) !== b.get(k)) console.log(k, a.get(k) ?? '-', b.get(k) ?? '-')
await browser.close()
