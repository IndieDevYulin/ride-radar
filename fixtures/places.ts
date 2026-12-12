// The recorded answer and the public points the app and the demo stand on.
//
// The file is one answer of Transitous (https://transitous.org, a community-run MOTIS server) to "map/trips" for a box
// around Powell and Market in San Francisco, fetched once on 2026-12-08. Nothing in this repository asks Transitous
// anything. Read from the answer itself, the box reaches at least 1.45 km from that corner to the west, east and south.
//
// Two standing points share the answer: the corner it was asked for, and a bus stop six blocks to the west where few
// vehicles are near, so that the circle has to widen. There the 1 km circle reaches up to about 170 m past the western
// edge of what the answer covers: a vehicle in that sliver would be missing from the radar.
//
// `answeredAt` .. `until` is the span in which the file still places every vehicle it knows: an answer only holds the trip
// pieces that touch the minutes asked for, so outside that span vehicles vanish because the file ends, not because they left.
// The replay runs inside it. test/trips.test.ts checks that the count holds across it.
import type { Place } from '../core/app.ts'

const at = (iso: string): number => Date.parse(iso) / 1000

export interface Recorded extends Place {
  file: string
  /** when the answer was really fetched */
  fetchedAt: number
  /** one line for the page: what this place shows */
  note: string
}

export const PLACES: Recorded[] = [
  {
    id: 'powell-market', name: 'Powell & Market', centre: { lat: 37.7847, lon: -122.4079 }, source: 'Transitous', zone: 'America/Los_Angeles',
    file: 'transitous-trips-powell-market.json',
    fetchedAt: at('2026-12-08T19:53:45Z'), answeredAt: at('2026-12-08T19:52:00Z'), until: at('2026-12-08T19:55:00Z'),
    note: 'Downtown San Francisco, the dense case: buses, streetcars, cable cars and BART under the street.',
  },
  {
    id: 'geary-leavenworth', name: 'Geary & Leavenworth', centre: { lat: 37.786556, lon: -122.41497 }, source: 'Transitous', zone: 'America/Los_Angeles',
    file: 'transitous-trips-powell-market.json',
    fetchedAt: at('2026-12-08T19:53:45Z'), answeredAt: at('2026-12-08T19:52:00Z'), until: at('2026-12-08T19:55:00Z'),
    note: 'Six blocks west, at a bus stop with three or four vehicles near: the circle widens by itself and narrows again.',
  },
]
