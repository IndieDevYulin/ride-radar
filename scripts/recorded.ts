// Writes the recorded answer as the app ships it: src/recorded/<name>.json, holding only the fields core/trips.ts reads.
// The file in fixtures/ stays as Transitous sent it. test/source.test.ts fails when the shipped file is no longer what
// this script writes, or when core reads anything different from it than from the full answer.
// Run: bun run recorded
import { PLACES } from '../fixtures/places.ts'

const root = new URL('..', import.meta.url).pathname

/** Only the fields core/trips.ts reads, so the app does not carry what it never uses. Values are not rounded. */
export function slim(raw: any[]): unknown[] {
  const stop = (s: any) => ({ name: s.name, lat: s.lat, lon: s.lon, level: s.level })
  return raw.map(r => ({
    trips: [{ tripId: r.trips[0].tripId, displayName: r.trips[0].displayName }], mode: r.mode, from: stop(r.from), to: stop(r.to),
    departure: r.departure, arrival: r.arrival, scheduledDeparture: r.scheduledDeparture, scheduledArrival: r.scheduledArrival, realTime: r.realTime, polyline: r.polyline,
  }))
}

/** the answers the places stand on (two places may share one), by file name in fixtures/ */
export const FILES: string[] = [...new Set(PLACES.map(p => p.file))]
/** fixtures/transitous-trips-powell-market.json is shipped as src/recorded/powell-market.json */
export const shippedPath = (file: string): string => `${root}src/recorded/${file.replace(/^transitous-trips-/, '')}`
export async function shippedText(file: string): Promise<string> {
  if (!FILES.includes(file)) throw new Error(`no place stands on ${file}`)
  return JSON.stringify(slim(await Bun.file(`${root}fixtures/${file}`).json())) + '\n'
}

if (import.meta.main) {
  for (const f of FILES) {
    const text = await shippedText(f)
    await Bun.write(shippedPath(f), text)
    console.log(`${shippedPath(f).slice(root.length)}  ${text.length} bytes (fixtures/${f}: ${Bun.file(`${root}fixtures/${f}`).size} bytes)`)
  }
}
