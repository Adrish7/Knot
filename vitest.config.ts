import { defineConfig } from 'vitest/config'

// `npm test` covers the merging. The tests against the real server (tests/sync.server.ts) need it
// running, which scripts/test-sync.mjs takes care of: `npm run test:sync`.
export default defineConfig({
  test: { include: process.env.KNOT_TEST_SERVER ? ['tests/sync.server.ts'] : ['tests/*.test.ts'] },
})
