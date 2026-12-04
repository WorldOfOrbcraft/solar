import { useLayoutEffect, useState, type ComponentProps, type ReactNode } from 'react'
import { MapPopup } from '@dajiaohuang/orbcraft/react/popup'

const popupOptions = {
  placement: 'bottom', offset: [14, 12], padding: 8, position: 'fixed',
} satisfies NonNullable<ComponentProps<typeof MapPopup>['options']>

function windowViewport() {
  return { width: window.innerWidth, height: window.innerHeight }
}

export function SceneTooltip({ x, y, children }: { x: number; y: number; children: ReactNode }) {
  const [viewport, setViewport] = useState(windowViewport)
  useLayoutEffect(() => {
    const updateViewport = () => setViewport(windowViewport())
    window.addEventListener('resize', updateViewport)
    return () => window.removeEventListener('resize', updateViewport)
  }, [])
  return <MapPopup anchor={[x, y]} viewport={viewport} options={popupOptions} className="atlas-tooltip"
    style={{ maxWidth: 'min(230px, calc(100vw - 16px))', overflowWrap: 'anywhere' }}>{children}</MapPopup>
}
