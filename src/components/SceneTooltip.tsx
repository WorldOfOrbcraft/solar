import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { applyMapOverlay } from '@dajiaohuang/orbcraft/view'

export function SceneTooltip({ x, y, children }: { x: number; y: number; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const place = () => {
      const element = ref.current
      if (!element) return
      applyMapOverlay(element, [x, y], { width: window.innerWidth, height: window.innerHeight }, { placement: 'bottom', offset: [14, 12], padding: 8, position: 'fixed' })
    }
    place(); window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [x, y, children])
  return <div ref={ref} className="atlas-tooltip" style={{
    maxWidth: 'min(230px, calc(100vw - 16px))', overflowWrap: 'anywhere' }}>{children}</div>
}
