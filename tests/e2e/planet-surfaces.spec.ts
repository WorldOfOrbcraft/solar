import { expect, test } from './fixtures'

test('Orbcraft surfaces share the active solar scene and preserve picking and camera controls', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => {
    if (message.type() === 'error' && message.text().includes('THREE.WebGLProgram')) errors.push(message.text())
  })
  await page.addInitScript(() => localStorage.setItem('solar-atlas-first-run-v1', 'complete'))
  await page.goto('?v=4&lang=en&view=3d&bodies=earth,mars&ref=earth&focused=mars&jd=2461287.5&history=1&samples=24&speed=0')
  const scene = page.getByTestId('trajectory-canvas-3d')
  await expect(scene).toHaveAttribute('data-planet-surface-count', '2')
  const canvas = scene.locator('canvas')
  await expect(canvas).toHaveCount(1)
  await expect(page.locator('.inspector-toggle')).toContainText('Mars')
  await canvas.click()
  await expect(page.locator('.inspector-toggle')).toContainText('Earth')

  await page.locator('.control-drawer summary').filter({ hasText: 'Advanced controls' }).click()
  const surface = page.getByLabel('Planet surface', { exact: true })
  const quality = page.getByLabel('3D performance profile', { exact: true })
  const cameraBefore = await scene.getAttribute('data-camera-position')
  for (const profile of ['balanced', 'max', 'auto']) {
    await quality.selectOption(profile)
    await expect(scene).toHaveAttribute('data-planet-surface-count', '2')
  }
  await surface.selectOption('marker')
  await expect(scene).toHaveAttribute('data-planet-surface-count', '0')
  await surface.selectOption('orbcraft')
  await expect(scene).toHaveAttribute('data-planet-surface-count', '2')
  expect(await scene.getAttribute('data-camera-position')).toBe(cameraBefore)
  await expect(canvas).toHaveCount(1)

  await canvas.scrollIntoViewIfNeeded()
  const box = await canvas.boundingBox()
  if (!box) throw new Error('Solar canvas is unavailable')
  const x = box.x + box.width / 2, y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 50, y + 25, { steps: 4 })
  await page.mouse.up()
  await expect(scene).not.toHaveAttribute('data-camera-position', cameraBefore!)
  const distance = await scene.getAttribute('data-camera-distance')
  await page.mouse.wheel(0, -120)
  await expect(scene).not.toHaveAttribute('data-camera-distance', distance!)
  expect(errors).toEqual([])
})

test('the Solar view renders a gas giant with the Sun off-selection', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => {
    if (message.type() === 'error' && message.text().includes('THREE.WebGLProgram')) errors.push(message.text())
  })
  await page.addInitScript(() => localStorage.setItem('solar-atlas-first-run-v1', 'complete'))
  await page.goto('?v=4&lang=en&view=3d&bodies=jupiter,earth&ref=jupiter&focused=earth&jd=2461287.5&history=1&samples=24&speed=0')
  const scene = page.getByTestId('trajectory-canvas-3d')
  await expect(scene).toHaveAttribute('data-gas-surface-count', '1')
  await expect(scene).toHaveAttribute('data-gas-surface-pending', '0')
  await scene.locator('canvas').click()
  await expect(page.locator('.inspector-toggle')).toContainText('Jupiter')

  await page.locator('.control-drawer summary').filter({ hasText: 'Advanced controls' }).click()
  const surface = page.getByLabel('Planet surface', { exact: true })
  await surface.selectOption('marker')
  await expect(scene).toHaveAttribute('data-gas-surface-count', '0')
  await surface.selectOption('orbcraft')
  await expect(scene).toHaveAttribute('data-gas-surface-count', '1')
  await expect(scene).toHaveAttribute('data-gas-surface-pending', '0')
  expect(errors).toEqual([])
})
