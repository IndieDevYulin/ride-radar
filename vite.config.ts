import { defineConfig } from 'vite'

export default defineConfig({
  // Relative paths for everything the build writes into index.html, as Even's "your first app" page asks ("so packaged
  // assets resolve relative to index.html"). scripts/kit/check-dist.mjs checks the result.
  base: './',
  server: { host: true, port: 5240, strictPort: true },
  // No module-preload helper: the app is one script, and the helper is the only code in the build that would call the
  // network (it fetches the page's own module links). Without it the built app holds no network call at all, which
  // test/build.test.ts checks.
  // A JSON module does nothing but hold its value, so it is dropped when nothing reads it: a build with the live source
  // (src/config.ts, SOURCE 'live') then leaves the recorded answer out (its JSON.parse would otherwise keep it).
  build: { target: 'esnext', modulePreload: { polyfill: false }, rollupOptions: { treeshake: { moduleSideEffects: (id: string) => !id.endsWith('.json') } } },
  // the recorded answer is imported as JSON: one string to parse is faster to load than an object literal
  json: { stringify: true },
})
