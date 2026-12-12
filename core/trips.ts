// From a Transitous "map/trips" answer to vehicles at a moment.
//
// What the answer is: one piece per vehicle per pair of stops. Each piece says when the vehicle leaves the first stop and
// reaches the second (the timetable, moved by the live delay when the operator publishes one) and the path between them.
// What it is not: a GPS fix. So every position this file returns is an ESTIMATE: the timetable, plus the delay, spread
// evenly along the path. One answer covers a few minutes, so the app can move the dots for that long without asking again.

import { decodePolyline, detectPrecision, type LatLon } from './geo.ts'

export interface Stop extends LatLon { name: string; level: number }

export interface Segment {
  tripId: string
  /** the line as riders know it: "38R", "PH", "Yellow-S" */
  name: string
  /** BUS, TRAM, SUBWAY, FUNICULAR, FERRY, ... as Transitous names them */
  mode: string
  from: Stop
  to: Stop
  /** seconds since 1970 */
  dep: number
  arr: number
  schedDep: number
  schedArr: number
  /** true when the times carry a live delay; false = timetable only */
  live: boolean
  path: LatLon[]
}

const sec = (iso: unknown): number => (typeof iso === 'string' ? Date.parse(iso) / 1000 : NaN)

function stop(s: any): Stop | null {
  if (!s || typeof s.lat !== 'number' || typeof s.lon !== 'number') return null
  return { name: typeof s.name === 'string' ? s.name : '?', lat: s.lat, lon: s.lon, level: typeof s.level === 'number' ? s.level : 0 }
}

/** Reads an answer. Pieces that lack a trip, a stop or a time are left out, never guessed. Sorted by trip, then time. */
export function parseSegments(raw: unknown): Segment[] {
  if (!Array.isArray(raw)) return []
  let precision: number | null = null
  const out: Segment[] = []
  for (const r of raw as any[]) {
    const from = stop(r?.from), to = stop(r?.to), trip = r?.trips?.[0]
    const dep = sec(r?.departure), arr = sec(r?.arrival)
    if (!from || !to || !trip || typeof trip.tripId !== 'string' || !Number.isFinite(dep) || !Number.isFinite(arr) || arr < dep) continue
    let path: LatLon[] = [from, to]
    if (typeof r.polyline === 'string' && r.polyline.length > 0) {
      if (precision === null) precision = detectPrecision(r.polyline, from)
      const p = decodePolyline(r.polyline, precision ?? 5)
      if (p.length >= 2) path = p
    }
    const schedDep = sec(r.scheduledDeparture), schedArr = sec(r.scheduledArrival)
    out.push({
      tripId: trip.tripId, name: typeof trip.displayName === 'string' && trip.displayName ? trip.displayName : '?', mode: typeof r.mode === 'string' ? r.mode : 'BUS',
      from, to, dep, arr, schedDep: Number.isFinite(schedDep) ? schedDep : dep, schedArr: Number.isFinite(schedArr) ? schedArr : arr,
      live: r.realTime === true, path,
    })
  }
  return out.sort((a, b) => (a.tripId < b.tripId ? -1 : a.tripId > b.tripId ? 1 : a.dep - b.dep))
}

export interface Vehicle {
  tripId: string
  name: string
  mode: string
  /** the estimate: where the timetable plus the delay puts it at this moment */
  lat: number
  lon: number
  /** share of the way from `from` to `to`, 0..1 */
  frac: number
  from: Stop
  to: Stop
  /** seconds until it reaches `to` (moving) or leaves `from` again (waiting at a stop) */
  etaSec: number
  /** seconds behind (+) or ahead of (-) the timetable at the next stop */
  delaySec: number
  live: boolean
  /** under the street: the stop it left is below ground level */
  below: boolean
  state: 'moving' | 'at stop'
  /** when it reaches `to` (seconds since 1970) */
  toAt: number
  /** the stops after `to` that this answer knows, where they are, and when it reaches them */
  later: { name: string; lat: number; lon: number; at: number }[]
  /** the path it is on right now, for drawing its track */
  path: LatLon[]
  /** instantaneous unit travel direction in screen coords (+x east, +y south); omitted if degenerate */
  heading?: { dx: number; dy: number }
}

/** Unit travel direction vector in screen coordinates (+x east, +y south) along `path` at `frac`,
 *  falling back to `from -> to` when `path` is absent or degenerate. Returns undefined if zero-length. */
export function headingOn(path: LatLon[], frac: number, from: LatLon, to: LatLon): { dx: number; dy: number } | undefined {
  const unit = (a: LatLon, b: LatLon): { dx: number; dy: number } | undefined => {
    const k = Math.cos(((a.lat + b.lat) * Math.PI) / 360)
    const ex = (b.lon - a.lon) * k, ey = -(b.lat - a.lat)
    const l = Math.hypot(ex, ey)
    return l > 1e-9 ? { dx: ex / l, dy: ey / l } : undefined
  }
  if (path.length >= 2) {
    const k = Math.cos((path[0]!.lat * Math.PI) / 180)
    const len = (a: LatLon, b: LatLon) => Math.hypot((b.lon - a.lon) * k, b.lat - a.lat)
    let total = 0
    for (let i = 1; i < path.length; i++) total += len(path[i - 1]!, path[i]!)
    if (total > 1e-9) {
      const want = Math.max(0, Math.min(1, frac)) * total
      let acc = 0
      for (let i = 0; i < path.length - 1; i++) {
        const a = path[i]!, b = path[i + 1]!, l = len(a, b)
        if (l > 1e-9 && (acc + l >= want || i === path.length - 2)) {
          const u = unit(a, b)
          if (u) return u
        }
        acc += l
      }
      // fallback to last non-zero edge of path
      for (let i = path.length - 2; i >= 0; i--) {
        const u = unit(path[i]!, path[i + 1]!)
        if (u) return u
      }
    }
  }
  return unit(from, to)
}

function pointOn(path: LatLon[], frac: number): LatLon {
  // even spread by path length, measured in degrees scaled to metres at the path's own latitude
  if (path.length < 2) return path[0] ?? { lat: 0, lon: 0 }
  const k = Math.cos((path[0]!.lat * Math.PI) / 180)
  const len = (a: LatLon, b: LatLon) => Math.hypot((b.lon - a.lon) * k, b.lat - a.lat)
  let total = 0
  for (let i = 1; i < path.length; i++) total += len(path[i - 1]!, path[i]!)
  const want = Math.max(0, Math.min(1, frac)) * total
  let acc = 0
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i]!, b = path[i + 1]!, l = len(a, b)
    if (acc + l >= want || i === path.length - 2) {
      const f = l > 0 ? Math.min(1, (want - acc) / l) : 0
      return { lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f }
    }
    acc += l
  }
  return path[path.length - 1]!
}

/** Every vehicle the answer can place at time t (seconds since 1970). One per trip. */
export function vehiclesAt(segs: Segment[], t: number): Vehicle[] {
  const out: Vehicle[] = []
  let i = 0
  while (i < segs.length) {
    let j = i
    while (j < segs.length && segs[j]!.tripId === segs[i]!.tripId) j++
    const trip = segs.slice(i, j) // already in time order
    i = j
    let found: Vehicle | null = null
    for (let k = 0; k < trip.length && !found; k++) {
      const s = trip[k]!, next = trip[k + 1]
      const ahead = (from: number) => trip.slice(from).map(x => ({ name: x.to.name, lat: x.to.lat, lon: x.to.lon, at: x.arr }))
      const later = ahead(k + 1)
      const base = { tripId: s.tripId, name: s.name, mode: s.mode, live: s.live, below: s.from.level < 0 || s.to.level < 0, later }
      if (t >= s.dep && t < s.arr) {
        const frac = (t - s.dep) / (s.arr - s.dep)
        const heading = headingOn(s.path, frac, s.from, s.to)
        found = { ...base, ...pointOn(s.path, frac), frac, from: s.from, to: s.to, toAt: s.arr, etaSec: s.arr - t, delaySec: s.arr - s.schedArr, state: 'moving', path: s.path, ...(heading ? { heading } : {}) }
      } else if (next && t >= s.arr && t < next.dep) {
        // it has reached a stop and the answer says when it leaves again
        const heading = headingOn(next.path, 0, next.from, next.to)
        found = { ...base, lat: s.to.lat, lon: s.to.lon, frac: 0, from: next.from, to: next.to, toAt: next.arr, etaSec: next.dep - t, delaySec: next.dep - next.schedDep, state: 'at stop', path: next.path, later: ahead(k + 2), ...(heading ? { heading } : {}) }
      } else if (!next && t === s.arr) {
        const heading = headingOn(s.path, 1, s.from, s.to)
        found = { ...base, lat: s.to.lat, lon: s.to.lon, frac: 1, from: s.from, to: s.to, toAt: s.arr, etaSec: 0, delaySec: s.arr - s.schedArr, state: 'at stop', path: s.path, ...(heading ? { heading } : {}) }
      }
    }
    if (found) out.push(found)
  }
  return out
}

/** The span of time in which the answer has anything to say: [first departure, last arrival]. */
export function span(segs: Segment[]): [number, number] {
  let a = Infinity, b = -Infinity
  for (const s of segs) { a = Math.min(a, s.dep); b = Math.max(b, s.arr) }
  return [a, b]
}
