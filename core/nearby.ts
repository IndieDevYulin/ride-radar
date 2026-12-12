// nearby — pure extractors for the Nearby Routes and Nearby Stations full-width modals.
import { dist, toXY, type LatLon } from './geo.ts'
import { glyphOf, type Placed } from './radar.ts'
import type { Segment } from './trips.ts'
import { fmtDist, type Unit } from './units.ts'
import { fmtEta, placeName } from './words.ts'

export interface NearbyRoute {
  name: string
  kind: string
  active: number
  soonSec: number | null
}
export interface NearbyStation {
  name: string
  short: string
  lat: number
  lon: number
  d: number
  lines: string[]
}

const KIND_LABEL: Record<string, string> = { dot: 'Bus', square: 'Tram', ring: 'Train', diamond: 'Ferry' }
const kindLabel = (mode: string): string => (mode === 'FUNICULAR' ? 'Cable car' : KIND_LABEL[glyphOf(mode)] ?? 'Bus')

/** Unique active routes in the circle, sorted by soonest arrival, then active vehicle count, then name. */
export function nearbyRoutes(segs: Segment[], inCircle: Placed[], centre: LatLon, radiusM: number, max = 19): NearbyRoute[] {
  const byName = new Map<string, { name: string; kind: string; trips: Set<string>; soonSec: number | null }>()
  for (const v of inCircle) {
    let r = byName.get(v.name)
    if (!r) { r = { name: v.name, kind: kindLabel(v.mode), trips: new Set(), soonSec: null }; byName.set(v.name, r) }
    r.trips.add(v.tripId)
    if (Number.isFinite(v.etaSec) && (r.soonSec == null || v.etaSec < r.soonSec)) r.soonSec = v.etaSec
  }
  for (const g of segs) {
    if (byName.has(g.name)) continue
    const near = dist(toXY(g.from, centre)) <= radiusM || dist(toXY(g.to, centre)) <= radiusM
    if (!near) continue
    byName.set(g.name, { name: g.name, kind: kindLabel(g.mode), trips: new Set(), soonSec: null })
  }
  return [...byName.values()]
    .map((r) => ({ name: r.name, kind: r.kind, active: r.trips.size, soonSec: r.soonSec }))
    .sort((a, b) => (a.soonSec ?? Infinity) - (b.soonSec ?? Infinity) || b.active - a.active || a.name.localeCompare(b.name))
    .slice(0, max)
}

/** Unique stations/stops inside `radiusM`, deduplicated by short name, sorted nearest first, with serving lines. */
export function nearbyStations(segs: Segment[], centre: LatLon, radiusM: number, max = 19): NearbyStation[] {
  const seen = new Map<string, { name: string; short: string; lat: number; lon: number; d: number; lines: Set<string> }>()
  for (const g of segs) {
    for (const st of [g.from, g.to]) {
      if (!st?.name || !Number.isFinite(st.lat) || !Number.isFinite(st.lon)) continue
      const d = dist(toXY(st, centre))
      if (d > radiusM) continue
      const short = placeName(st.name), had = seen.get(short)
      if (!had) {
        seen.set(short, { name: st.name, short, lat: st.lat, lon: st.lon, d, lines: new Set([g.name]) })
      } else {
        had.lines.add(g.name)
        if (d < had.d) { had.name = st.name; had.lat = st.lat; had.lon = st.lon; had.d = d }
      }
    }
  }
  return [...seen.values()]
    .map((s) => ({ name: s.name, short: s.short, lat: s.lat, lon: s.lon, d: s.d, lines: [...s.lines].sort() }))
    .sort((a, b) => a.d - b.d || a.short.localeCompare(b.short))
    .slice(0, max)
}

/** One formatted row for the Nearby Routes modal (540 px wide). */
export function routeModalRow(r: NearbyRoute): string {
  const active = r.active > 0 ? `${r.active} active` : 'scheduled'
  const eta = r.soonSec != null ? `  ${fmtEta(r.soonSec)}` : ''
  return `${r.name}  ${r.kind}  ${active}${eta}`
}

/** One formatted row for the Nearby Stations modal (540 px wide). */
export function stationModalRow(s: NearbyStation, unit: Unit): string {
  const distStr = fmtDist(s.d, unit)
  const lines = s.lines.slice(0, 3).join(', ')
  return `${s.short}  ${distStr}${lines ? `  ${lines}` : ''}`
}
