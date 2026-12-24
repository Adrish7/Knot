import { defineConfig } from 'vite'

// Builds Knot's connector for Claude (mcp/server.ts) into one file, dist/mcp/server.cjs.
export default defineConfig({
  publicDir: false,
  ssr: { noExternal: true },
  build: {
    ssr: 'mcp/server.ts',
    outDir: 'dist/mcp',
    emptyOutDir: true,
    target: 'node20',
    rollupOptions: { output: { format: 'cjs', entryFileNames: 'server.cjs' } },
  },
})
