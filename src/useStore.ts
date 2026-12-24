import { useCallback, useRef, useState } from 'react'

type Update<T> = T | ((current: T) => T)

// useState, except that the newest value can be read at any moment, not only once React has drawn
// it. Syncing depends on that: what comes from the phone is folded into exactly what is here now.
export function useStore<T>(initial: () => T): { value: T; latest: { readonly current: T }; set: (update: Update<T>) => void } {
  const [value, draw] = useState(initial)
  const latest = useRef(value)
  const set = useCallback((update: Update<T>) => {
    const next = typeof update === 'function' ? (update as (current: T) => T)(latest.current) : update
    if (Object.is(next, latest.current)) return
    latest.current = next
    draw(() => next)
  }, [])
  return { value, latest, set }
}
