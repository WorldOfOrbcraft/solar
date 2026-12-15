import { useEffect, useMemo, useRef, useState } from 'react'
import { createViewportContext, mountViewport, observeContextLoss, resizeViewportCanvas } from '@dajiaohuang/orbcraft/view'
import { createCatalogPointRenderer, type CatalogPointFrame } from '../lib/catalogPointRenderer'
import { catalogPointColor, catalogPointSize } from '../lib/catalogPointAppearance'
import type { AsteroidRecord } from '../types'
import { StateMessage } from '@dajiaohuang/orbcraft/react/ui'

type Props = {
  records: AsteroidRecord[]
  positions: Float64Array
  viewRadiusAU: number
  opacity?: number
  ariaLabel?: string
  unavailableLabel?: string
  retryLabel?: string
}

export function CatalogPointCanvas({ records, positions, viewRadiusAU, opacity = 0.82, ariaLabel = 'GPU small-body catalog view', unavailableLabel = 'Catalog rendering is unavailable. The table remains usable.', retryLabel = 'Retry' }: Props) {
  // This map is heliocentric. Other panes subtract their Float64 reference
  // origin first; only GPU attributes use Float32.
  const gpuPositions = useMemo(() => new Float32Array(positions), [positions])
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const frameRef = useRef<CatalogPointFrame | null>(null)
  const drawRef = useRef<(() => void) | null>(null)
  const retryRef = useRef<(() => void) | null>(null)
  const [unavailable, setUnavailable] = useState(false)
  const appearance = useMemo(() => {
    const colors = new Float32Array(records.length * 3)
    const sizes = new Float32Array(records.length)
    records.forEach((record, index) => {
      const flags = (record.isPha ? 2 : 0) | (record.isNeo ? 1 : 0)
      colors.set(catalogPointColor(record.orbitClassCode, flags), index * 3)
      sizes[index] = catalogPointSize(flags)
    })
    return { colors, sizes }
  }, [records])

  useEffect(() => {
    frameRef.current = { positions: gpuPositions, ...appearance, radius: viewRadiusAU, opacity }
    drawRef.current?.()
  }, [appearance, gpuPositions, viewRadiusAU, opacity])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    let renderer: ReturnType<typeof createCatalogPointRenderer> | null = null
    let active = true
    const report = (failed: boolean) => queueMicrotask(() => { if (active) setUnavailable(failed) })
    // The size as last read: the viewport reads the canvas again only after it was resized.
    const draw = (frame = viewport.frame()) => {
      if (!renderer || !frameRef.current) return false
      resizeViewportCanvas(canvas, frame)
      try { renderer.draw(frameRef.current, canvas.width, canvas.height, frame.pixelRatio); return true }
      catch { renderer.dispose(); renderer = null; report(true); return false }
    }
    const initialize = () => {
      renderer?.dispose()
      renderer = null
      try {
        const gl = createViewportContext(canvas, 'webgl', { antialias: false, alpha: false })
        if (!gl) throw new Error('WebGL unavailable')
        renderer = createCatalogPointRenderer(gl)
        if (draw()) report(false)
      } catch {
        renderer?.dispose(); renderer = null
        report(true)
      }
    }
    const onLost = () => {
      renderer?.dispose(); renderer = null
      report(true)
    }
    const viewport = mountViewport(canvas, { render: frame => { draw(frame) }, pixelRatio: () => Math.min(window.devicePixelRatio, 2) })
    const stopObservingContext = observeContextLoss(canvas, { lost: onLost, restored: initialize })
    retryRef.current = initialize
    drawRef.current = draw
    initialize()
    return () => {
      active = false
      viewport.dispose()
      stopObservingContext()
      retryRef.current = null
      drawRef.current = null
      renderer?.dispose()
    }
  }, [])

  return <>
    <canvas ref={canvasRef} className="viz-canvas catalog-point-canvas" role="img" aria-hidden={unavailable || undefined} style={{ visibility: unavailable ? 'hidden' : undefined }} aria-label={`${ariaLabel}: ${records.length.toLocaleString()}`} />
    {unavailable && <StateMessage kind="error" className="empty-state catalog-render-status" action={<button type="button" onClick={() => retryRef.current?.()}>{retryLabel}</button>}><p>{unavailableLabel}</p></StateMessage>}
  </>
}
