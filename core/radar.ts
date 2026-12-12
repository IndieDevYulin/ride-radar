// The radar: a north-up circle around a point, wide enough to hold a few vehicles. Pure geometry: the result is a list of
// shapes in picture pixels, which the page (and later the app) paints and turns into 16 grey levels.
//
// North-up on purpose: the glasses have no compass and the iPhone's web view gives no heading, so the picture cannot turn
// to face the wearer while they stand still. The list beside it names each vehicle's next stop instead.

import { dist, toXY, type LatLon, type XY } from './geo.ts'
import type { Segment, Vehicle } from './trips.ts'
import { fmtRange, LADDERS, type Unit } from './units.ts'

export { fmtRange }

/** the radii the radar may use when it is labelled in metres, smallest first. In feet and miles the radii are other,
 *  rounder ones (core/units.ts, LADDERS) */
export const LADDER = LADDERS.m
export const MIN_VEHICLES = 3

export interface Placed extends Vehicle {
  /** metres east and north of the centre */
  x: number
  y: number
  /** metres from the centre */
  d: number
}

/** The vehicles inside a radius, nearest first, with their offsets from the centre. */
export function within(vehicles: Vehicle[], centre: LatLon, radiusM: number): Placed[] {
  return vehicles
    .map(v => { const p = toXY(v, centre); return { ...v, x: p.x, y: p.y, d: dist(p) } })
    .filter(v => v.d <= radiusM)
    .sort((a, b) => a.d - b.d || (a.tripId < b.tripId ? -1 : 1))
}

/** The smallest radius of the ladder that holds at least `min` vehicles. The widest one when none does. */
export function pickRadius(vehicles: Vehicle[], centre: LatLon, ladder: readonly number[] = LADDER, min = MIN_VEHICLES): number {
  const ds = vehicles.map(v => dist(toXY(v, centre)))
  for (const r of ladder) if (ds.filter(d => d <= r).length >= min) return r
  return ladder[ladder.length - 1]!
}

/**
 * The radius to show now, given the one shown before. It widens at once when the circle holds fewer than `min` vehicles.
 * It narrows only at a re-check (every `recheckSec`), so the picture does not jump each time one bus crosses the edge.
 * A radius that is not on the ladder (the unit was changed) counts as none: the radius is chosen afresh.
 * `holdM`: a distance the circle must hold, the picked ride's: the circle is never narrower than the smallest radius of
 * the ladder that holds it, so a ride the wearer watches does not drop off the lens when the circle narrows by itself.
 */
export function nextRadius(prev: { radiusM: number; pickedAt: number } | null, vehicles: Vehicle[], centre: LatLon, t: number, recheckSec = 30, ladder: readonly number[] = LADDER, holdM = 0): { radiusM: number; pickedAt: number } {
  const best = Math.max(pickRadius(vehicles, centre, ladder), ladder.find((r) => r >= holdM) ?? ladder[ladder.length - 1]!)
  if (!prev || !ladder.includes(prev.radiusM)) return { radiusM: best, pickedAt: t }
  if (best > prev.radiusM) return { radiusM: best, pickedAt: t } // too few inside: widen now
  if (t - prev.pickedAt >= recheckSec || t < prev.pickedAt) return { radiusM: best, pickedAt: t }
  return prev
}

// ---------------------------------------------------------------- the picture, as shapes

export const PIC = 288 // the radar picture is 288 x 288: two image containers of 288 x 144, one above the other
/** The picture's lower left corner, kept for the words written there (src/paint.ts): what the data is and the time of the
 *  answer, "LIVE 5:45am", or how old it is, "12:45pm, 59 min old" at the widest (113 pixels of the picture's font, from
 *  x 2, rows 277 to 285). Under the ring, whose lowest point is row 272; no vehicle's name is placed in it. */
export const CORNER = { x0: 0, y0: PIC - 12, x1: 118, y1: PIC } as const
export const R_PX = 128 // the circle's radius in pixels
const C = PIC / 2

export type Glyph = 'dot' | 'square' | 'ring' | 'diamond'
/** how a vehicle is drawn: buses as dots, trams and cable cars as squares, trains as rings, ferries as diamonds */
export function glyphOf(mode: string): Glyph {
  if (mode === 'TRAM' || mode === 'FUNICULAR' || mode === 'CABLE_CAR') return 'square'
  if (mode === 'SUBWAY' || mode === 'METRO' || mode.includes('RAIL')) return 'ring'
  if (mode === 'FERRY') return 'diamond'
  return 'dot'
}

/** A short name for the label beside a dot: "38R" stays, "Yellow-S" becomes "Y-S". At most 4 characters. */
export function shortLabel(name: string): string {
  const n = name.trim()
  if (n.length <= 4) return n
  const m = /^([A-Za-z])[A-Za-z]+-([A-Za-z0-9]{1,2})$/.exec(n)
  if (m) return `${m[1]!.toUpperCase()}-${m[2]!.toUpperCase()}`
  return n.slice(0, 4)
}

export interface Dot { tripId: string; x: number; y: number; glyph: Glyph; live: boolean; picked: boolean; heading?: { dx: number; dy: number }; label: string | null; lx: number; ly: number; align: 'left' | 'right' }
export interface Scene {
  size: number
  cx: number
  cy: number
  rPx: number
  radiusM: number
  /** range rings, as pixel radii */
  rings: number[]
  /** the half-way ring's label: "250 m", "1 km"; "750 ft", "0.5 mi" */
  scaleLabel: string
  /** the outer ring's label, the circle's radius: "500 m", "1,500 ft" */
  rimLabel: string
  /** persistent transit routes in view, dim, deduplicated across all trips */
  tracks: [number, number][][]
  /** all unique stops inside the circle, drawn as small dim open squares */
  stops: { x: number; y: number }[]
  /** the next stop of the picked vehicle */
  stopMark: { x: number; y: number } | null
  dots: Dot[]
}

const px = (p: XY, k: number): [number, number] => [C + p.x * k, C - p.y * k]

/** Lays the radar out. `placed` must be the vehicles inside `radiusM` (from `within`). `maxLabels` keeps a busy corner readable.
 *  `unit`: how the two rings are labelled. `segs`: when given, persistent routes and all stops are extracted from all
 *  segments (respecting any active filter applied by the caller); when omitted, falls back to `placed`. */
export function radarScene(placed: Placed[], centre: LatLon, radiusM: number, pickedTripId: string | null = null, maxLabels = 12, unit: Unit = 'm', segs?: Segment[]): Scene {
  const k = R_PX / radiusM
  const trackSrc = segs ?? placed
  const tracks: [number, number][][] = []
  const seenTracks = new Set<string>()
  for (const v of trackSrc) {
    const line = v.path.map(p => px(toXY(p, centre), k)).filter(([x, y]) => Math.hypot(x - C, y - C) <= R_PX * 1.12)
    if (line.length < 2) continue
    // Deduplicate overlapping route polylines (both directions) on a 2 px grid
    const pts = line.map(([x, y]) => `${Math.round(x / 2)},${Math.round(y / 2)}`)
    const fwd = pts.join(';'), rev = [...pts].reverse().join(';')
    const key = fwd < rev ? fwd : rev
    if (seenTracks.has(key)) continue
    seenTracks.add(key)
    tracks.push(line)
  }
  const stops: { x: number; y: number }[] = []
  const seenStops = new Set<string>()
  for (const v of trackSrc) {
    for (const st of [v.from, v.to]) {
      const [sx, sy] = px(toXY(st, centre), k)
      if (Math.hypot(sx - C, sy - C) > R_PX - 4) continue
      // Deduplicate opposite-side / nearby stops on a 6 px grid so they stay crisp open squares, never blobs
      const sk = `${Math.round((sx - C) / 6)},${Math.round((sy - C) / 6)}`
      if (seenStops.has(sk)) continue
      seenStops.add(sk)
      stops.push({ x: sx, y: sy })
    }
  }
  const taken: { x0: number; y0: number; x1: number; y1: number }[] = [CORNER]
  const dots: Dot[] = placed.map(v => {
    const [x, y] = px(v, k)
    return { tripId: v.tripId, x, y, glyph: glyphOf(v.mode), live: v.live, picked: v.tripId === pickedTripId, ...(v.heading ? { heading: v.heading } : {}), label: null, lx: 0, ly: 0, align: 'left' as const }
  })
  // labels: the picked vehicle first, then nearest first. A label goes where it covers no other label and no other dot.
  const order = [...dots.keys()].sort((a, b) => Number(dots[b]!.picked) - Number(dots[a]!.picked) || a - b)
  let n = 0
  for (const i of order) {
    const d = dots[i]!, text = shortLabel(placed[i]!.name), w = text.length * 7 + 2, h = 12
    if (n >= maxLabels && !d.picked) continue
    const spots: [number, number, 'left' | 'right'][] = [[d.x + 8, d.y - 7, 'left'], [d.x - 8, d.y - 7, 'right'], [d.x + 8, d.y + 8, 'left'], [d.x - 8, d.y + 8, 'right']]
    for (const [lx, ly, align] of spots) {
      const box = { x0: align === 'left' ? lx : lx - w, y0: ly - h / 2, x1: align === 'left' ? lx + w : lx, y1: ly + h / 2 }
      if (box.x0 < 0 || box.x1 > PIC || box.y0 < 0 || box.y1 > PIC) continue
      const hitsLabel = taken.some(t => box.x0 < t.x1 && box.x1 > t.x0 && box.y0 < t.y1 && box.y1 > t.y0)
      const hitsDot = dots.some((o, j) => j !== i && o.x > box.x0 - 4 && o.x < box.x1 + 4 && o.y > box.y0 - 4 && o.y < box.y1 + 4)
      if (hitsLabel || (hitsDot && !d.picked)) continue
      d.label = text; d.lx = lx; d.ly = ly; d.align = align; taken.push(box); n++
      break
    }
  }
  const pick = placed.find(v => v.tripId === pickedTripId)
  let stopMark: Scene['stopMark'] = null
  if (pick) {
    const [sx, sy] = px(toXY(pick.to, centre), k)
    if (Math.hypot(sx - C, sy - C) <= R_PX) stopMark = { x: sx, y: sy }
  }
  return { size: PIC, cx: C, cy: C, rPx: R_PX, radiusM, rings: [R_PX, R_PX / 2], scaleLabel: fmtRange(radiusM / 2, unit), rimLabel: fmtRange(radiusM, unit), tracks, stops, stopMark, dots }
}
