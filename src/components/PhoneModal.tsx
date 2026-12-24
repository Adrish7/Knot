import { Check, Copy, X } from 'lucide-react'
import qrcode from 'qrcode-generator'
import { useEffect, useMemo, useState } from 'react'
import { syncLabel } from '../useSync'
import type { SyncConfig, SyncStatus } from '../sync/client'

// The way onto the phone: a code that opens Knot there with the key it needs. The key sits after the
// link's #, which browsers never send to the server.
export const pairingLink = ({ server, secret }: SyncConfig) => `${new URL(server).origin}/#pair=${secret}`

export function PhoneModal({ config, status, onClose }: { config: SyncConfig; status: SyncStatus; onClose: () => void }) {
  const [copied, setCopied] = useState(false)
  const link = pairingLink(config)
  const code = useMemo(() => {
    const qr = qrcode(0, 'M')
    qr.addData(link)
    qr.make()
    const size = qr.getModuleCount()
    let path = ''
    for (let row = 0; row < size; row += 1) for (let column = 0; column < size; column += 1) if (qr.isDark(row, column)) path += `M${column} ${row}h1v1h-1z`
    return { size, path }
  }, [link])
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <div className="modal-card phone-modal" role="dialog" aria-modal="true" aria-labelledby="phone-title">
        <button type="button" className="modal-close icon-button" onClick={onClose} aria-label="Close"><X size={17} /></button>
        <h2 id="phone-title">Knot on your iPhone</h2>
        <div className="phone-pair">
          <svg className="phone-code" viewBox={`-3 -3 ${code.size + 6} ${code.size + 6}`} shapeRendering="crispEdges" role="img" aria-label="Code to scan with your iPhone"><rect x="-3" y="-3" width={code.size + 6} height={code.size + 6} fill="#fff" /><path d={code.path} fill="#1c1c1e" /></svg>
          <ol>
            <li>Scan this with your iPhone’s camera and open the link in Safari.</li>
            <li>Tap Share, then Add to Home Screen.</li>
            <li>Open Knot from your Home Screen.</li>
          </ol>
        </div>
        <p className="phone-note">Anyone with this code can see and change your tasks, so keep it to yourself.</p>
        <div className="modal-actions phone-actions">
          <span className={`phone-status is-${status.phase}`}><i />{syncLabel(status)}</span>
          <button type="button" className="secondary-button" onClick={() => { void navigator.clipboard.writeText(link).then(() => setCopied(true)) }}>{copied ? <Check size={14} /> : <Copy size={14} />}{copied ? 'Copied' : 'Copy link'}</button>
          <button type="button" className="primary-button" autoFocus onClick={onClose}>Done</button>
        </div>
      </div>
    </div>
  )
}
