// The radar: a north-up circle around a point, wide enough to hold a few vehicles. Pure geometry: the result is a list of
// shapes in picture pixels, which the page (and later the app) paints and turns into 16 grey levels.
//
// North-up on purpose: the glasses have no compass and the iPhone's web view gives no heading, so the picture cannot turn
// to face the wearer while they stand still. The list beside it names each vehicle's next stop instead.

import { dist, toXY, type LatLon, type XY } from './geo.ts'
import type { Vehicle } from './trips.ts'

/** the radii the radar may use, in metres, smallest first */
export const LADDER = [500, 1000, 2000, 4000, 8000] as const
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
 */
export function nextRadius(prev: { radiusM: number; pickedAt: number } | null, vehicles: Vehicle[], centre: LatLon, t: number, recheckSec = 30): { radiusM: number; pickedAt: number } {
  const best = pickRadius(vehicles, centre)
  if (!prev) return { radiusM: best, pickedAt: t }
  if (best > prev.radiusM) return { radiusM: best, pickedAt: t } // too few inside: widen now
  if (t - prev.pickedAt >= recheckSec || t < prev.pickedAt) return { radiusM: best, pickedAt: t }
  return prev
}

// ---------------------------------------------------------------- the picture, as shapes

export const PIC = 288 // the radar picture is 288 x 288: two image containers of 288 x 144, one above the other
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

export interface Dot { tripId: string; x: number; y: number; glyph: Glyph; live: boolean; picked: boolean; label: string | null; lx: number; ly: number; align: 'left' | 'right' }
export interface Scene {
  size: number
  cx: number
  cy: number
  rPx: number
  radiusM: number
  /** range rings, as pixel radii */
  rings: number[]
  /** the half-way ring's label: "250 m", "1 km" */
  scaleLabel: string
  /** paths of the vehicles in view, dim, so a dot is seen to sit on a route between two stops */
  tracks: [number, number][][]
  /** the next stop of the picked vehicle */
  stopMark: { x: number; y: number } | null
  dots: Dot[]
}

export const fmtRange = (m: number): string => (m >= 1000 ? `${+(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`)

const px = (p: XY, k: number): [number, number] => [C + p.x * k, C - p.y * k]

/** Lays the radar out. `placed` must be the vehicles inside `radiusM` (from `within`). `maxLabels` keeps a busy corner readable. */
export function radarScene(placed: Placed[], centre: LatLon, radiusM: number, pickedTripId: string | null = null, maxLabels = 12): Scene {
  const k = R_PX / radiusM
  const tracks: [number, number][][] = []
  for (const v of placed) {
    const line = v.path.map(p => px(toXY(p, centre), k)).filter(([x, y]) => Math.hypot(x - C, y - C) <= R_PX * 1.12)
    if (line.length >= 2) tracks.push(line)
  }
  const taken: { x0: number; y0: number; x1: number; y1: number }[] = []
  const dots: Dot[] = placed.map(v => {
    const [x, y] = px(v, k)
    return { tripId: v.tripId, x, y, glyph: glyphOf(v.mode), live: v.live, picked: v.tripId === pickedTripId, label: null, lx: 0, ly: 0, align: 'left' as const }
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
  return { size: PIC, cx: C, cy: C, rPx: R_PX, radiusM, rings: [R_PX, R_PX / 2], scaleLabel: fmtRange(radiusM / 2), tracks, stopMark, dots }
}
