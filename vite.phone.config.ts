import { createHash } from 'node:crypto'
import { readdirSync } from 'node:fs'
import path from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

// Builds the phone app (phone/) into dist-phone, which the sync server serves.

// The service worker keeps the whole app on the phone, so it opens without a connection. It needs to
// know every file by name, and to be a different file whenever any of them changes.
function offlineList(): Plugin {
  return {
    name: 'knot-offline-list',
    apply: 'build',
    generateBundle(_options, bundle) {
      const worker = bundle['sw.js']
      if (worker?.type !== 'chunk') this.error('The service worker was not built.')
      const files = ['/', ...Object.keys(bundle).filter((name) => name !== 'sw.js' && name !== 'index.html').map((name) => `/${name}`),
        ...readdirSync(path.join(import.meta.dirname, 'phone/public')).filter((name) => !name.startsWith('_')).map((name) => `/${name}`)].sort()
      const hash = createHash('sha256')
      for (const item of Object.values(bundle)) hash.update(item.type === 'chunk' ? item.code : item.source)
      worker.code = worker.code.replace('__KNOT_FILES__', JSON.stringify(files).replace(/"/g, '\\"')).replace('__KNOT_VERSION__', hash.digest('hex').slice(0, 12))
    },
  }
}

export default defineConfig({
  root: path.join(import.meta.dirname, 'phone'),
  plugins: [react(), offlineList()],
  build: {
    outDir: path.join(import.meta.dirname, 'dist-phone'),
    emptyOutDir: true,
    target: 'safari17',
    rollupOptions: {
      input: { main: path.join(import.meta.dirname, 'phone/index.html'), sw: path.join(import.meta.dirname, 'phone/sw.ts') },
      output: { entryFileNames: (chunk) => chunk.name === 'sw' ? 'sw.js' : 'assets/[name]-[hash].js' },
    },
  },
})
