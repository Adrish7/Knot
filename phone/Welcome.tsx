import { Check, Copy, Share, SquarePlus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { secretIn } from './link'

export function InstallPage({ secret }: { secret: string }) {
  const link = `${location.origin}/#pair=${secret}`
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    // Written here rather than served, because it carries the key and the server must never see that.
    const manifest = {
      id: `${location.origin}/`, name: 'Knot', short_name: 'Knot', display: 'standalone', start_url: link, scope: `${location.origin}/`,
      background_color: '#232326', theme_color: '#232326',
      icons: [{ src: `${location.origin}/icon-512.png`, sizes: '512x512', type: 'image/png' }],
    }
    const element = document.createElement('link')
    element.rel = 'manifest'
    element.href = `data:application/manifest+json,${encodeURIComponent(JSON.stringify(manifest))}`
    document.head.append(element)
    return () => element.remove()
  }, [link])
  return (
    <main className="welcome">
      <img src="/icon-180.png" alt="" />
      <h1>Add Knot to your Home Screen</h1>
      <ol>
        <li><Share /><span>Tap <b>Share</b> in Safari. It may be in the menu next to the address.</span></li>
        <li><SquarePlus /><span>Choose <b>Add to Home Screen</b></span></li>
        <li><Check /><span>Open Knot from there. Your tasks will be in it.</span></li>
      </ol>
      <p>If Knot asks for a link when it opens, copy this and paste it there.</p>
      <button type="button" className="phone-button" onClick={() => { void navigator.clipboard.writeText(link).then(() => setCopied(true)) }}>{copied ? <Check /> : <Copy />}{copied ? 'Copied' : 'Copy link'}</button>
    </main>
  )
}

export function PairPage({ standalone, onPair }: { standalone: boolean; onPair: (secret: string) => Promise<void> }) {
  const [link, setLink] = useState('')
  const [wrong, setWrong] = useState(false)
  const connect = (value: string) => {
    const secret = secretIn(value.trim())
    if (secret) void onPair(secret)
    else setWrong(true)
  }
  return (
    <main className="welcome">
      <img src="/icon-180.png" alt="" />
      <h1>Connect to your Mac</h1>
      <p>{standalone ? 'Paste the link you copied in Safari. You can also copy it in Knot on your Mac, under Settings, iPhone.' : 'In Knot on your Mac, open Settings, then iPhone, and scan the code.'}</p>
      <form onSubmit={(event) => { event.preventDefault(); connect(link) }}>
        <input value={link} onChange={(event) => { setLink(event.target.value); setWrong(false) }} onPaste={(event) => { const text = event.clipboardData.getData('text/plain'); if (secretIn(text.trim())) { event.preventDefault(); connect(text) } }} placeholder="Link from your Mac" aria-label="Link from your Mac" autoComplete="off" autoCapitalize="off" spellCheck={false} />
        {wrong && <p className="welcome-wrong" role="alert">That isn’t the link from Knot. Copy it again and paste all of it.</p>}
        <button type="submit" className="phone-button" disabled={!link.trim()}>Connect</button>
      </form>
    </main>
  )
}
