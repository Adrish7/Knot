import { useEffect } from 'react'
import { createPortal } from 'react-dom'

// A panel that comes up from the bottom, above the keyboard. Tapping outside it closes it.
export function Sheet({ title, onClose, className = '', children }: { title: string; onClose: () => void; className?: string; children: React.ReactNode }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return createPortal(
    <div className="sheet-ground" onClick={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <div className={`sheet ${className}`} role="dialog" aria-modal="true" aria-label={title}>
        <h2>{title}</h2>
        {children}
      </div>
    </div>,
    document.body,
  )
}
