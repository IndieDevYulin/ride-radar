// live — the second source behind the seam (src/source.ts): Transitous "map/trips" around the wearer's position.
//
// IN THE BUILT APP from 0.3.0 (src/config.ts: SOURCE 'live', CONTACT the app's public repository; app.json: the network
// permission for https://api.transitous.org, and location). Until 0.2.0 SOURCE was 'recorded' and the build left this
// file out. Transitous is run by volunteers, and its terms come first (README, "Before a live mode").
// Of this way of asking they said: "Sounds like this is very clearly within our usage policy" (2026-12-10). Three things
// still keep it from asking: no website in CONTACT; the app not on the lens; no position from the phone.
//
// HOW IT ASKS (Transitous's usage page, https://transitous.org/api/, read 2026-12-08: it counts more than 720 requests
// in 24 hours as many, and names automated requests and many users as what loads the service)
//   - one answer covers WINDOW_SEC of timetable, so the dots move from it without another request;
//   - a new answer is asked only when the last one is ASK_AGAIN_SEC old, or the wearer has left the middle of the
//     area it covers;
//   - never two requests closer than GAP_SEC, whatever the reason: a wearer who moves fast, a request that failed
//     (the waits then double), a page that woke. That is the worst case: WORST_PER_HOUR requests an hour for one wearer;
//   - nothing is asked while the app is not on the lens (src/run.ts says when it is), and nothing without a position.
//
// THE CENTRE AND THE BOX (0.4.0). The box is centred on the wearer, as the phone says, or on a place the wearer pinned
// on the phone page (Where.pin). While a pin is set the phone is never asked where it is. Either way the centre is
// snapped to the ~100 m grid before it goes into a request. The box's half side is LIVE.boxM's first step, doubled while
// too few rides are inside ("auto"), or, when the wearer chose a radius (Where.circle), the smallest step that covers it
// (coverStep), kept as long as that choice. The rhythm above holds in every case.
//
// WHAT GOES WITH A REQUEST. The usage page asks for a User-Agent that names the application, its version and a way of
// contact, and accepts a browser's Referer instead when the website it names carries the contact. This app is a page
// in the Even app's web view. What such a page can do (README, "What a request can carry"):
//   - it can ask for a User-Agent of its own (identity() below). The Fetch standard allows that, browsers differ in
//     whether they honour it, and where they do the service must permit the header to pages of other sites (CORS);
//   - it cannot choose the Referer: the web view sets it from the page's own address, which is the Even app's.
// The service permits the header to pages of other sites (checked 2026-12-10: a preflight for "user-agent" was answered
// with access-control-allow-origin "*" and access-control-allow-headers "*"). Which of the two reaches Transitous from
// the Even app's web view is still NOT VERIFIED: only a request from the glasses shows it.
//
// VERIFIED with real requests from a Mac on 2026-12-10 (README, "Before a live mode", has the numbers):
//   - the request: /api/v5/map/trips with zoom, min ("lat,lon" of the lower right corner), max (upper left corner),
//     startTime, endTime answers 200 with a list of trip pieces of the same shape as the recording. /api/v6 gives the
//     same pieces and leaves a stop's "level" out when it is 0, which core reads as 0; v5 is kept;
//   - ZOOM 15 brings every kind (bus, tram, cable car, subway, ferry, rail, coach). So does 13; at 10 the cable cars
//     are missing;
//   - a missing parameter is answered 400 with {"error": "..."}, which readAnswer refuses as "not a list".
// The numbers in LIVE are this app's own rule (README, "How a live version would ask"); Transitous's answer is quoted above.
import { MIN_VEHICLES, within as inside } from '../core/radar.ts'
import { LADDERS } from '../core/units.ts'
import { parseSegments, vehiclesAt, type Segment } from '../core/trips.ts'
import { dist, toXY, type LatLon } from '../core/geo.ts'
import { clockOf, fit } from '../core/words.ts'
import { fetchJson, keep, noData, type Kept } from './kit/net.ts'
import type { Sleep } from './kit/transport.ts'
import type { Sight, Source, Where } from './source.ts'

export const TRANSITOUS = 'https://api.transitous.org'
export const TRIPS_PATH = '/api/v5/map/trips'
/** the header Transitous's usage page asks for */
export const IDENTITY_HEADER = 'User-Agent'
const ZOOM = 15

/** The proposal for how the app would ask. */
export const LIVE = {
  /** an answer this old is asked again. Ten seconds before the lens would call it OLD (core/words.ts: 180 s), so OLD
   *  is seen only when a request failed */
  askAgainSec: 170,
  /** never two requests closer than this, from start to start */
  gapSec: 120,
  /** the timetable span one answer covers. Past it the answer places nothing, and the lens says so */
  windowSec: 300,
  /** half the side of the box asked for, in metres. It starts at the first and doubles only while fewer than
   *  MIN_VEHICLES vehicles are inside; it is kept for the session */
  boxM: [1000, 2000, 4000, 8000],
  /** the wearer has left the middle of an answer's area when farther from its centre than this share of the box's
   *  half side. The radar's circle then comes near the edge of what was asked for */
  leaveShare: 0.5,
  /** after a request that failed, the gap is this many times as long: 2, 4, 8 and 16 minutes. Never at once */
  backoff: [1, 2, 4, 8],
  /** a request with no answer after this long is given up */
  timeoutMs: 8000,
  /** the phone is asked where it is this often (no request to Transitous: the phone answers by itself) */
  positionSec: 20,
} as const
/** the most requests one wearer can cause in an hour, in any case: one every GAP_SEC */
export const WORST_PER_HOUR = Math.ceil(3600 / LIVE.gapSec)
/** …and for a wearer who stands or walks with the app on the lens the whole hour: one every ASK_AGAIN_SEC */
export const USUAL_PER_HOUR = Math.ceil(3600 / LIVE.askAgainSec)

const iso = (sec: number) => new Date(Math.round(sec) * 1000).toISOString().replace('.000Z', 'Z')
const deg = (n: number) => n.toFixed(5)

/** The side of the grid a request's box is centred on, in metres. The wearer's position is moved to the nearest point of
 *  this grid before it goes into a request, so Transitous learns where the wearer is to about 100 m, not to a few
 *  metres. The lens is still centred on the true position: the box reaches 1 km or more each way, and the nearest grid
 *  point is never more than about 71 m away (half the cell's diagonal). */
export const GRID_M = 100
/** The point of the ~100 m grid nearest to `p`: latitude in steps of GRID_M metres, then longitude in steps of GRID_M
 *  metres at that latitude. Two positions in one cell give the same request. */
export function snapCentre(p: LatLon): LatLon {
  const dLat = GRID_M / 110_540, lat = Math.round(p.lat / dLat) * dLat
  const dLon = GRID_M / (111_320 * Math.cos((lat * Math.PI) / 180)), lon = Math.round(p.lon / dLon) * dLon
  return { lat: +lat.toFixed(5), lon: +lon.toFixed(5) }
}

/** The address of one request: every trip piece that touches the box around `centre` in the given span of time. The app
 *  passes a centre already snapped to the grid (snapCentre). */
export function tripsUrl(centre: LatLon, halfM: number, fromSec: number, toSec: number): string {
  const dLat = halfM / 110_540, dLon = halfM / (111_320 * Math.cos((centre.lat * Math.PI) / 180))
  const q = new URLSearchParams({
    zoom: String(ZOOM),
    min: `${deg(centre.lat - dLat)},${deg(centre.lon + dLon)}`,    // the lower right corner
    max: `${deg(centre.lat + dLat)},${deg(centre.lon - dLon)}`,    // the upper left corner
    startTime: iso(fromSec), endTime: iso(toSec),
  })
  return `${TRANSITOUS}${TRIPS_PATH}?${q}`
}
/** The box for a radius the wearer chose (a step of the ladder, core/units.ts): the smallest of LIVE.boxM whose half side
 *  is at least the metric radius of that step (which is never smaller than the feet one). 500 m and 1 km: 1 km; 2 km: 2
 *  km; 4 km: 4 km; 8 km: 8 km. */
export function coverStep(circle: number): number {
  const r = LADDERS.m[Math.max(0, Math.min(LADDERS.m.length - 1, circle))]!, i = LIVE.boxM.findIndex((h) => h >= r)
  return i < 0 ? LIVE.boxM.length - 1 : i
}

/** The contact as Transitous can use it: the address of a public website that says who runs the app. null for
 *  anything else: empty, an e-mail address (it would ship in the app for everyone to read), a plain host name. */
export function websiteOf(contact: string): string | null {
  const c = contact.trim()
  return /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)+(\/[^\s@]*)?$/i.test(c) ? c : null
}
/** How the app names itself: the application, the version of the client, a way of contact. */
export const identity = (website: string, version: string): string => `RideRadar/${version} (+${website})`
/** What goes with every request. */
export const requestHeaders = (website: string, version: string): Record<string, string> => ({ [IDENTITY_HEADER]: identity(website, version) })

/** An answer of the service read into trip pieces. Throws on anything that is not a list, and on a list of which no
 *  piece can be read: an error page must never be taken for an empty street. */
export function readAnswer(json: unknown): Segment[] {
  if (!Array.isArray(json)) throw new Error('not a list of trip pieces')
  const segs = parseSegments(json)
  if (json.length > 0 && segs.length === 0) throw new Error('no trip piece could be read')
  return segs
}

interface Answer { centre: LatLon; segs: Segment[]; fromSec: number; untilSec: number; halfM: number }
export interface LiveDeps {
  /** from src/config.ts: the address of the app's public website. Anything else: nothing is ever asked */
  contact: string
  version: string
  fetch: (url: string, init: { signal?: AbortSignal; headers: Record<string, string> }) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>
  sleep: Sleep
  now: () => number
  /** the phone's position, or null when it gives none (no permission, no fix). Must not throw */
  where: () => Promise<LatLon | null>
}
/** What the picture's corner says the data is, before the clock time of the answer ("LIVE 12:25pm"; core/words.ts,
 *  cornerMark): the word that stood there in the recorded build was RECORDED. */
export const LIVE_MARK = 'LIVE'
/** the pin's position, or null when the radar is centred on the wearer */
const pinOf = (where?: Where): LatLon | null => (where?.pin ? { lat: where.pin.lat, lon: where.pin.lon } : null)
/** a moment as the lens writes clock times ("12:31pm"), in the phone's own time zone */
const clock = (ms: number) => clockOf(ms / 1000)
const metres = (a: LatLon, b: LatLon) => dist(toXY(a, b))

export function liveSource(d: LiveDeps): Source & { asked: () => string[] } {
  let kept: Kept<Answer> = noData()
  let box = 0                    // index into LIVE.boxM, while the radius is auto
  let pinKey = ''                // the pin the box was grown for ('' for the wearer): a new centre starts the box again
  let nextAt = 0                 // no request before this moment
  let positionAt = 0             // the phone is not asked before this moment
  let here: LatLon | null = null // the wearer, as the phone last said
  let failures = 0, busy = false, lens = false, noPosition = false
  let offWhy: string | null = null   // why the app is not on the lens, once the app has said (null: at the start, not said yet)
  const asked: string[] = []
  const site = websiteOf(d.contact)

  /** has the wearer left the middle of the answer's area? */
  const left = (a: Answer, p: LatLon, share: number) => metres(p, a.centre) > a.halfM * share
  /** is a new answer wanted at `now`? Also when the wearer chose a radius the last box does not cover */
  const wanted = (now: number, p: LatLon, circle: number | null) => {
    const a = kept.data
    return !a || now / 1000 - a.fromSec >= LIVE.askAgainSec || left(a, p, LIVE.leaveShare) || (circle != null && a.halfM < LIVE.boxM[coverStep(circle)]!)
  }

  async function ask(here: LatLon, now: number, circle: number | null): Promise<void> {
    const centre = snapCentre(here)                                  // what Transitous is told: the box's centre, to ~100 m
    const halfM = LIVE.boxM[circle != null ? coverStep(circle) : box]!, fromSec = Math.floor(now / 1000), untilSec = fromSec + LIVE.windowSec, url = tripsUrl(centre, halfM, fromSec, untilSec)
    asked.push(url); if (asked.length > 100) asked.shift()
    nextAt = now + LIVE.gapSec * 1000                                // whatever happens to this request
    const got = await fetchJson(url, { fetch: (u, i) => d.fetch(u, { ...i, headers: requestHeaders(site!, d.version) }), sleep: d.sleep, now: d.now, timeoutMs: LIVE.timeoutMs, retries: 0 }, readAnswer)
    kept = keep(kept, got.ok ? { ...got, data: { centre, segs: got.data, fromSec, untilSec, halfM } } : got)
    if (!got.ok) { nextAt = now + LIVE.gapSec * 1000 * LIVE.backoff[Math.min(failures, LIVE.backoff.length - 1)]!; failures++; return }
    failures = 0
    // too few inside the box: the next request, whenever it is due, asks for a wider one
    if (circle != null) return                                       // a radius the wearer chose: the box stays as it is
    const near = inside(vehiclesAt(got.data, fromSec), here, halfM).length        // counted around the centre, as the radar sees them
    if (near < MIN_VEHICLES && box < LIVE.boxM.length - 1) box++
  }

  return {
    kind: 'live',
    mark: LIVE_MARK,
    places: [],
    asked: () => asked,
    // Every state has its own words. While an answer is drawn, a line under the list says what the lens cannot see by
    // itself: the last try failed (and when the next one is), or nothing is being asked (and why). When nothing can be
    // drawn, up to five lines say why and what happens next. No line is longer than core's 24 characters.
    sight(now, where): Sight {
      const pin = pinOf(where), a = kept.data, t = now / 1000, at = pin ?? here ?? a?.centre ?? null
      const covers = a != null && at != null && t <= a.untilSec && !left(a, at, 1)
      if (a && at && covers) {
        const note = kept.error ? `No update. Retry ${clock(nextAt)}` : !lens ? (offWhy === 'app exited' ? 'Paused. Reopen app.' : 'Paused. Check glasses.') : undefined
        const place = pin ? { id: `pin ${pin.lat},${pin.lon}`, name: `Near ${where!.pin!.name}`, pinned: true } : { id: 'here', name: 'Near you' }
        return { kind: 'answer', t, lap: 0, segs: a.segs, place: { ...place, centre: at, source: LIVE_MARK, answeredAt: a.fromSec, until: a.untilSec }, ...(note ? { note } : {}) }
      }
      if (!site) return { kind: 'none', lines: ['Live data is not set up.', 'Nothing is asked.'] }
      if (noPosition && !pin) return { kind: 'none', lines: ['Location is off.', 'Allow location for', 'Ride Radar in the Even', 'app, or pin a stop on', 'your phone.'] }
      // off the lens nothing is asked, so no "next try" is promised: tell the wearer how to resume
      if (!lens && offWhy) return {
        kind: 'none',
        lines: offWhy === 'app exited'
          ? ['Ride Radar closed.', 'Reopen Ride Radar in', 'the Even app to', 'resume live updates.']
          : offWhy === 'no glasses' && !a
            ? ['Connect your glasses.', 'Open Ride Radar on', 'your G2 glasses to', 'start live updates.']
            : ['Glasses disconnected.', 'Check Bluetooth in the', 'Even app, then reopen', 'Ride Radar to resume.'],
      }
      if (!at) return { kind: 'none', lines: ['Waiting for your', 'position from the', 'phone...'] }
      if (a && left(a, at, 1)) return { kind: 'none', lines: pin ? ['The pin is outside the', 'area of the last answer.', `Next try ${clock(nextAt)}.`] : ['You have left the area', 'of the last answer.', `Next try ${clock(nextAt)}.`] }
      if (a) return { kind: 'none', lines: ['Live feed offline.', 'Check phone internet.', `Last update ${clock(kept.at!)}.`, `Retrying at ${clock(nextAt)}.`] }
      if (kept.error) return { kind: 'none', lines: ['Cannot load transit', 'data. Check phone', 'internet connection.', `Retrying at ${clock(nextAt)}.`] }
      return { kind: 'none', lines: pin ? ['Asking Transitous for', 'rides near', fit(`${where!.pin!.name}...`)] : ['Asking Transitous for', 'rides near you...'] }
    },
    async step(now, _why, where): Promise<boolean> {
      if (!site || !lens || busy) return false
      const pin = pinOf(where), key = pin ? `${pin.lat},${pin.lon}` : ''
      if (key !== pinKey) { pinKey = key; box = 0; if (!pin) positionAt = 0 }     // back to the wearer: ask the phone at once
      let changed = false
      busy = true
      try {
        if (!pin && now >= positionAt) {                               // while pinned, the phone is never asked where it is
          positionAt = now + LIVE.positionSec * 1000
          let p: LatLon | null = null
          try { p = await d.where() } catch { p = null }
          if (p) { changed = !here || noPosition || metres(p, here) >= 5; here = p; noPosition = false }
          else if (!here && !noPosition) { noPosition = true; changed = true }        // a wearer once found stays where they were last seen
        }
        const t = d.now(), centre = pin ?? here, circle = where?.circle != null && Number.isInteger(where.circle) ? where.circle : null
        if (centre && t >= nextAt && wanted(t, centre, circle)) { changed = true; await ask(centre, t, circle) }
      } catch { nextAt = Math.max(nextAt, d.now() + LIVE.gapSec * 1000) } finally { busy = false }
      return changed
    },
    onLens(on, why) { lens = on; if (!on) offWhy = why ?? 'not on the lens' },
  }
}
