import { useEffect, useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'

// A panel that comes up from the bottom, together with the keyboard. Tapping outside it closes it.
export function Sheet({ title, onClose, className = '', children }: { title: string; onClose: () => void; className?: string; children: React.ReactNode }) {
  const ground = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  useLayoutEffect(() => {
    const node = ground.current!
    return () => leave(node)
  }, [])
  return createPortal(
    <div ref={ground} className="sheet-ground" onClick={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <div className="sheet-rise">
        <div className={`sheet ${className}`} role="dialog" aria-modal="true" aria-label={title}>
          <h2>{title}</h2>
          {children}
        </div>
      </div>
    </div>,
    document.body,
  )
}

// However a sheet is closed, React takes it off the page at once. It is put back, as a picture only,
// to go down from where it was.
function leave(node: HTMLElement) {
  const rise = node.querySelector<HTMLElement>('.sheet-rise')!
  const from = getComputedStyle(rise).transform
  const scrolled = [...node.querySelectorAll('*')].filter((element) => element.scrollLeft || element.scrollTop).map((element) => ({ element, left: element.scrollLeft, top: element.scrollTop }))
  queueMicrotask(() => {
    if (node.isConnected) return // still there: only React's double mounting while developing
    node.inert = true
    node.classList.add('is-leaving')
    rise.style.setProperty('--from', from)
    document.body.append(node)
    for (const { element, left, top } of scrolled) element.scrollTo({ left, top, behavior: 'instant' })
    rise.addEventListener('animationend', (event) => { if (event.target === rise) node.remove() })
    window.setTimeout(() => node.remove(), 1200)
  })
}
