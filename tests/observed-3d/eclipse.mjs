// Same real trajectory renderer, same frame and camera. Only the second read
// disables occlusion, so texture colour, clouds and solar phase cancel out.
export function readEclipse({ lon, lat }) {
  const { renderer, scene, camera } = window.__three.last
  const earth = scene.children.find(o => o.userData?.bodyId === 'earth')
  const globe = earth.children.find(c => c.userData?.observedLight)
  const u = globe.surface.material.uniforms
  const gl = renderer.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight
  const V = earth.position.constructor, p = Math.PI / 180
  const phi = Math.atan((1 - 1 / 298.257223563) ** 2 * Math.tan(lat * p))
  const outward = new V(Math.sin(lon * p) * Math.cos(phi), Math.sin(phi), Math.cos(lon * p) * Math.cos(phi)).applyQuaternion(globe.quaternion)
  const north = new V(0, 1, 0).applyQuaternion(globe.quaternion)
  const saved = camera.clone(), count = u.ocCasterCount.value
  const draw = () => {
    window.__three.draw()
    const pixels = new Uint8Array(w * h * 4)
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
    return pixels
  }
  try {
    const d = earth.scale.x * Math.sqrt(1 + (1 / (.9 * Math.tan(camera.fov * p / 2))) ** 2)
    camera.position.copy(earth.position).addScaledVector(outward, d)
    camera.up.copy(north)
    camera.lookAt(earth.position)
    camera.near = d / 100
    camera.far = d * 2
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    const shaded = draw()
    const png = renderer.domElement.toDataURL('image/png').split(',')[1]
    u.ocCasterCount.value = 0
    const open = draw()
    let umbra = 0, partial = 0, total = 0, clear = 0, centreA = 0, centreB = 0, minimum = 1, minOffset = null
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = 4 * (x + w * y)
      const a = shaded[i] + shaded[i + 1] + shaded[i + 2]
      const b = open[i] + open[i + 1] + open[i + 2]
      if (b < 65) continue
      const ratio = a / b
      const dx = x + .5 - w / 2, dy = y + .5 - h / 2
      if (dx * dx + dy * dy <= 9) { centreA += a; centreB += b }
      if (ratio < minimum) { minimum = ratio; minOffset = [dx, dy] }
      if (ratio < .2) umbra++
      else if (ratio < .96) partial++
      else clear++
      total++
    }
    return { count, centreRatio: centreA / centreB, umbra, partial, clear, total, minimum, minOffset,
      light: globe.userData.observedLight, png, error: gl.getError() }
  } finally {
    u.ocCasterCount.value = count
    camera.copy(saved)
    camera.updateMatrixWorld()
    window.__three.draw()
  }
}
