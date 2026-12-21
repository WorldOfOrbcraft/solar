export async function openInteractionPage(browser, origin, path, mobile = false) {
  const context = await browser.newContext(mobile ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: 1280, height: 860 } })
  await context.addInitScript(() => localStorage.setItem('solar-atlas-first-run-v1', 'complete'))
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(String(error)))
  await page.goto(`${origin}${path}`, { waitUntil: 'load' })
  return { page, context, errors }
}
