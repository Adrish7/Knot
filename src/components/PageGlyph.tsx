// A page's mark: a sheet with a folded corner in the list's colour that fills from the bottom as
// the tasks on it get done, the way a list's ring fills. Finished, it carries a tick.
export function PageGlyph({ progress = 0, done = false, className = '' }: { progress?: number; done?: boolean; className?: string }) {
  const filled = done ? 1 : Math.max(0, Math.min(1, progress))
  return (
    <svg className={`page-glyph ${className}`} viewBox="0 0 20 24" aria-hidden="true">
      <path className="glyph-sheet" d={SHEET} />
      {filled > 0 && <path className="glyph-fill" d={SHEET} style={{ clipPath: `inset(${(1 - filled) * 100}% 0 0 0)` }} />}
      <path className="glyph-fold" d="M12.2 1.4V6a2 2 0 0 0 2 2h4.4" />
      {done && <path className="glyph-tick" d="M6.2 14.6l2.8 2.8 5-5.6" />}
    </svg>
  )
}

const SHEET = 'M12.2 1.4H4.4a3 3 0 0 0-3 3v15.2a3 3 0 0 0 3 3h11.2a3 3 0 0 0 3-3V8z'
