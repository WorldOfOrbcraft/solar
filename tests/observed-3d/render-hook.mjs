// In-page frame capture for all three GL regressions. Respect the depth-preserving gas and ring passes.
export const INIT = () => {
  const hook = new EventTarget()
  const three = { scenes: [], renderers: [], last: null }
  window.__THREE_DEVTOOLS__ = hook
  window.__three = three
  three.draw = () => {
    const { renderer, calls } = three.last
    const auto = renderer.autoClear
    three.replaying = true
    try {
      for (const [scene, camera, clear] of three.last.guides ? [three.last.guides, ...calls] : calls) {
        renderer.autoClear = clear
        renderer.render(scene, camera)
      }
    } finally { renderer.autoClear = auto; three.replaying = false }
  }
  hook.addEventListener('observe', event => {
    const o = event.detail
    if (o?.isScene) three.scenes.push(o)
    if (o?.isWebGLRenderer && !o.__wrapped) {
      o.__wrapped = true
      three.renderers.push(o)
      let guides = null
      const render = o.render.bind(o)
      // The canvas draws its main scene, then (for procedural gas giants) the gas renderer's own scene. Keep the frame's
      // calls so a probe can replay the whole frame; the main scene is the one holding the body meshes.
      o.render = (scene, camera) => {
        render(scene, camera)
        // The gas renderer builds offscreen colour and depth textures first.
        // Replaying their clear pass to the screen would erase the selected moon.
        if (!scene?.isScene || !camera?.isCamera || three.replaying || o.getRenderTarget() !== null) return
        if (scene.name === 'reference-guides') { guides = [scene, camera, o.autoClear]; return }
        const main = scene.children.some(c => c.userData?.bodyId !== undefined) || scene.getObjectByProperty?.('isInstancedMesh', true)
        if (main) three.last = { renderer: o, scene, camera, guides, calls: [[scene, camera, o.autoClear]] }
        else if (three.last) three.last.calls.push([scene, camera, o.autoClear])
      }
    }
  })
}
