// The app as a state and three functions: the clock moves (tick), the ring is pressed (press), the lens page is laid out (page).
// Pure: the caller owns the clock, the data and the drawing.
//
// One lens page holds at most 4 image containers (each at most 288 x 144) and 8 text containers (one line each).
// This page uses 2 + 8: the radar picture is 288 x 288, cut into an upper and a lower half, and the column beside it is text.

import type { LatLon } from './geo.ts'
import { vehiclesAt, type Segment } from './trips.ts'
import { nextRadius, radarScene, within, type Placed, type Scene } from './radar.ts'
import { ageLine, countLine, detailLines, headline, listRows, rowText, WIDTH } from './words.ts'

export interface Place {
  id: string
  /** shown in the headline, upper case, at most 19 characters beside the radius */
  name: string
  centre: LatLon
  /** who answered: shown in the age line */
  source: string
  /** the moment the answer counts from (seconds since 1970): its age on the lens is t minus this */
  answeredAt: number
  /** the last moment the answer still places every vehicle */
  until: number
}

export interface State {
  t: number
  radius: { radiusM: number; pickedAt: number } | null
  /** the trip the wearer has picked with the ring, or null */
  pick: string | null
  view: 'radar' | 'detail'
}

export type Input = 'up' | 'down' | 'tap' | 'double'

export const LENS = { W: 576, H: 288 } as const
/** rows of the list that fit beside the radar */
export const ROWS = 4
const COL_X = 298, COL_W = LENS.W - COL_X, LINE_H = 26
const Y = [6, 36, 76, 106, 136, 166, 214, 252] as const // the 8 text containers, top to bottom

export interface TextBox { x: number; y: number; w: number; h: number; text: string }
export interface ImageBox { x: number; y: number; w: number; h: number }
export interface Page {
  images: ImageBox[]
  texts: TextBox[]
  scene: Scene
  /** every vehicle inside the circle, nearest first */
  placed: Placed[]
  /** the list after joining buses of one line that head for the same stop */
  rows: Placed[]
  picked: Placed | null
  radiusM: number
  ageSec: number
}

export const start = (place: Place): State => ({ t: place.answeredAt, radius: null, pick: null, view: 'radar' })

interface Seen { placed: Placed[]; rows: Placed[]; picked: Placed | null }

function look(s: State, place: Place, segs: Segment[]): Seen {
  const radiusM = s.radius?.radiusM ?? 0
  const placed = within(vehiclesAt(segs, s.t), place.centre, radiusM)
  const picked = placed.find(v => v.tripId === s.pick) ?? null
  const rows = listRows(placed, Infinity)
  // the picked vehicle stands for its own row, even when a nearer bus of the same line heads for the same stop
  if (picked && !rows.includes(picked)) {
    const i = rows.findIndex(v => v.name === picked.name && v.to.name === picked.to.name)
    if (i >= 0) rows[i] = picked
  }
  return { placed, rows, picked }
}

/** The clock moves to t. The radius is re-chosen, and a pick whose vehicle has left the circle is let go. */
export function tick(s: State, place: Place, segs: Segment[], t: number): State {
  const radius = nextRadius(s.radius, vehiclesAt(segs, t), place.centre, t)
  const next: State = { ...s, t, radius }
  if (next.pick && !look(next, place, segs).picked) return { ...next, pick: null, view: 'radar' }
  return next
}

/**
 * The ring. Scroll moves the pick through the list (and its ring on the radar). Tap opens what is known about the picked
 * vehicle, or about the nearest one when nothing is picked. In the detail, tap or double tap goes back, scroll steps on.
 */
export function press(s: State, place: Place, segs: Segment[], input: Input): State {
  const { rows, picked } = look(s, place, segs)
  if (rows.length === 0) return s.view === 'detail' ? { ...s, view: 'radar' } : s
  const i = picked ? rows.indexOf(picked) : -1
  if (input === 'down') return { ...s, pick: rows[Math.min(rows.length - 1, i + 1)]!.tripId }
  if (input === 'up') {
    if (i <= 0) return s.view === 'detail' ? { ...s, pick: rows[0]!.tripId } : { ...s, pick: null }
    return { ...s, pick: rows[i - 1]!.tripId }
  }
  if (s.view === 'detail') return { ...s, view: 'radar' }
  if (input === 'tap') return { ...s, pick: (picked ?? rows[0]!).tripId, view: 'detail' }
  return s
}

const line = (i: number, text: string): TextBox => ({ x: COL_X, y: Y[i]!, w: COL_W, h: LINE_H, text: text.slice(0, WIDTH) })

/** The lens page for a state. Call tick first: a state without a radius draws an empty radar at the smallest radius. */
export function page(s: State, place: Place, segs: Segment[]): Page {
  const radiusM = s.radius?.radiusM ?? 500
  const { placed, rows, picked } = look({ ...s, radius: { radiusM, pickedAt: s.t } }, place, segs)
  const scene = radarScene(placed, place.centre, radiusM, picked?.tripId ?? null)
  const ageSec = Math.max(0, s.t - place.answeredAt)
  const texts: TextBox[] = [line(0, headline(place.name, radiusM))]
  if (s.view === 'detail' && picked) {
    detailLines(picked).forEach((t, k) => texts.push(line(k + 1, t)))
    texts.push(line(6, 'Tap: back to the list'))
  } else {
    texts.push(line(1, countLine(placed.length)))
    const i = picked ? rows.indexOf(picked) : -1
    const top = Math.max(0, Math.min(i - (ROWS - 1), rows.length - ROWS))
    rows.slice(top, top + ROWS).forEach((v, k) => texts.push(line(k + 2, rowText(v, v === picked))))
    texts.push(line(6, 'Dots = timetable + delay'))
  }
  texts.push(line(7, ageLine(place.source, ageSec)))
  return {
    images: [{ x: 0, y: 0, w: scene.size, h: scene.size / 2 }, { x: 0, y: scene.size / 2, w: scene.size, h: scene.size / 2 }],
    texts, scene, placed, rows, picked, radiusM, ageSec,
  }
}
