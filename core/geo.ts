// Plain geometry for the radar. Pure: no network, no clock, no canvas.

export interface LatLon { lat: number; lon: number }
/** metres east (x) and north (y) of a centre */
export interface XY { x: number; y: number }

/** Flat-earth offset in metres. Good to well under 1% inside the radar's widest radius (8 km). */
export function toXY(p: LatLon, c: LatLon): XY {
  return { x: (p.lon - c.lon) * 111_320 * Math.cos((c.lat * Math.PI) / 180), y: (p.lat - c.lat) * 110_540 }
}

export const dist = (a: XY, b: XY = { x: 0, y: 0 }): number => Math.hypot(a.x - b.x, a.y - b.y)

/** Google's encoded polyline. Transitous sends precision 5 in the answers recorded here; `detectPrecision` checks it. */
export function decodePolyline(s: string, precision = 5): LatLon[] {
  const out: LatLon[] = []
  const f = 10 ** precision
  let i = 0, lat = 0, lon = 0
  while (i < s.length) {
    for (let which = 0; which < 2; which++) {
      let shift = 0, result = 0, b: number
      do {
        if (i >= s.length) return out // a cut-off string: keep what decoded cleanly
        b = s.charCodeAt(i++) - 63
        result |= (b & 0x1f) << shift
        shift += 5
      } while (b >= 0x20)
      const d = result & 1 ? ~(result >> 1) : result >> 1
      if (which === 0) lat += d; else lon += d
    }
    out.push({ lat: lat / f, lon: lon / f })
  }
  return out
}

/** The precision (5, 6 or 7) at which a polyline's first point lands on the stop it leaves from. null when none does. */
export function detectPrecision(polyline: string, from: LatLon): number | null {
  for (const p of [5, 6, 7]) {
    const a = decodePolyline(polyline, p)[0]
    if (a && Math.abs(a.lat - from.lat) < 0.01 && Math.abs(a.lon - from.lon) < 0.01) return p
  }
  return null
}

export function pathLength(pts: XY[]): number {
  let n = 0
  for (let i = 1; i < pts.length; i++) n += dist(pts[i]!, pts[i - 1]!)
  return n
}

/** The point at a fraction (0..1) of a path's length, with the heading there in degrees clockwise from north. */
export function along(pts: XY[], frac: number): XY & { heading: number } {
  if (pts.length === 0) return { x: 0, y: 0, heading: 0 }
  if (pts.length === 1) return { ...pts[0]!, heading: 0 }
  const f = Math.max(0, Math.min(1, frac))
  const want = f * pathLength(pts)
  let acc = 0
  let heading = 0
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]!, b = pts[i + 1]!, len = dist(a, b)
    if (len > 0) heading = ((Math.atan2(b.x - a.x, b.y - a.y) * 180) / Math.PI + 360) % 360
    if (acc + len >= want || i === pts.length - 2) {
      const k = len > 0 ? Math.min(1, (want - acc) / len) : 0
      return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, heading }
    }
    acc += len
  }
  return { ...pts[pts.length - 1]!, heading }
}

const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const
/** Which way a point lies from the centre, as one of eight compass points. North-up: this needs no compass in the phone. */
export function compass8(p: XY): (typeof POINTS)[number] {
  const deg = ((Math.atan2(p.x, p.y) * 180) / Math.PI + 360) % 360
  return POINTS[Math.round(deg / 45) % 8]!
}
