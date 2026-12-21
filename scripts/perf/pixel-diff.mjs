export function pixelDiff(comparePage, a, b, includeMax = false) {
  return comparePage.evaluate(async ([a64, b64, includeMax]) => {
    const load = async (b64) => { const image = new Image(); image.src = `data:image/png;base64,${b64}`; await image.decode(); return image }
    const [ia, ib] = await Promise.all([load(a64), load(b64)])
    if (ia.width !== ib.width || ia.height !== ib.height) return { size: `${ia.width}×${ia.height} vs ${ib.width}×${ib.height}`, pixels: -1 }
    const read = (image) => { const canvas = new OffscreenCanvas(image.width, image.height); const ctx = canvas.getContext('2d'); ctx.drawImage(image, 0, 0); return ctx.getImageData(0, 0, image.width, image.height).data }
    const da = read(ia), db = read(ib)
    if (!includeMax) {
      let pixels = 0
      for (let i = 0; i < da.length; i += 4) if (da[i] !== db[i] || da[i + 1] !== db[i + 1] || da[i + 2] !== db[i + 2] || da[i + 3] !== db[i + 3]) pixels++
      return { size: `${ia.width}×${ia.height}`, pixels }
    }
    let pixels = 0, max = 0
    for (let i = 0; i < da.length; i += 4) {
      const d = Math.max(Math.abs(da[i] - db[i]), Math.abs(da[i + 1] - db[i + 1]), Math.abs(da[i + 2] - db[i + 2]), Math.abs(da[i + 3] - db[i + 3]))
      if (d) { pixels++; max = Math.max(max, d) }
    }
    return { size: `${ia.width}×${ia.height}`, pixels, max }
  }, [a.toString('base64'), b.toString('base64'), includeMax])
}
