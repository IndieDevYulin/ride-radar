// Serves the demo on this machine. The page replays the recorded answer in fixtures/: there is no live mode, and
// nothing here asks Transitous anything.
// Run: bun run demo     then open http://localhost:5220
import { buildPage } from '../scripts/artifact.ts'

const port = Number(process.env.PORT) || 5220
Bun.serve({
  port,
  async fetch(req) {
    const url = new URL(req.url)
    try {
      if (url.pathname === '/') return new Response(await buildPage(false), { headers: { 'content-type': 'text/html; charset=utf-8' } })
    } catch (e) { return new Response(String(e), { status: 500 }) }
    return new Response('not found', { status: 404 })
  },
})
console.log(`Ride Radar demo, recorded data: http://localhost:${port}`)
