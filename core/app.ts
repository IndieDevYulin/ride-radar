// The app as a state and three functions: the clock moves (tick), the ring is pressed (press), the lens page is laid out (page).
// Pure: the caller owns the clock, the data and the drawing.
// Two more for a hand that can point (the phone page): pick this very ride (select), and show only some of the rides
// (setFilter). The lens obeys both.
//
// The list (0.2.0, from a rider's review of 0.1.1):
//   - rides that come to a stop near you stand first, then the rest, and rides that have passed you last (core/approach.ts);
//     nearest first inside each group;
//   - its order holds for HOLD_SEC, counted from the last press too, so a row does not change places while it is read;
//     when the circle widens or narrows the list is a new one, and its order is chosen afresh at once;
//   - a picked ride keeps the circle wide enough to hold it;
//   - when the answer is OLD (words.ts, OLD_SEC) the dots stop where they were, and the picture's corner says how old
//     it is (cornerMark: "5:45am, 4 min old"). Until 0.4.0 the list's first row said OLD DATA, a whole line.
//
// One lens page holds at most 4 image containers (each at most 288 x 144) and 8 text containers (one line each).
// This page uses 2 + 8: the radar picture is 288 x 288, cut into an upper and a lower half, and the column beside it is text.

import { approach, RANK, type Approach } from './approach.ts'
import { dist, toXY, type LatLon } from './geo.ts'
import { vehiclesAt, type Segment } from './trips.ts'
import { nextRadius, radarScene, within, type Placed, type Scene } from './radar.ts'
import { countLine, detailLines, headline, HIDDEN_LINES, listRows, OLD_SEC, rowText, shownLine, WIDTH, type Who } from './words.ts'
import { cleanFilter, passes, type Filter } from './filter.ts'
import { LADDERS, type Unit } from './units.ts'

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
  /** the time zone the answer's clock time is written in ("LIVE 11:52am"), an IANA name. Absent: the device's own */
  zone?: string
  /** the centre is a place the wearer pinned, not the wearer: the words that measure from it say "pin" ("near pin",
   *  "At pin's stop in 4 min"). Absent: the wearer */
  pinned?: boolean
}

export interface State {
  t: number
  radius: { radiusM: number; pickedAt: number } | null
  /** the trip the wearer has picked with the ring, or null */
  pick: string | null
  view: 'radar' | 'detail'
  /** how distances are written and which radii the circle may take (core/units.ts). Absent: metres */
  unit?: Unit
  /** show only these rides (core/filter.ts). Absent: every ride. The radius is chosen without it */
  filter?: Filter
  /** a radius the wearer chose: a step of the unit's ladder (core/units.ts, LADDERS: 0 is 1,500 ft or 500 m, 4 is 4 mi
   *  or 8 km). The circle then keeps it, whatever is inside, and a picked ride that leaves it is let go. Absent: the
   *  radius is chosen by what is near (radar.ts, nextRadius) */
  fixed?: number
  /** the order of the list as it was last chosen (every ride in the circle, by trip), and when: it holds for HOLD_SEC,
   *  counted from the last press too. Absent: chosen afresh */
  order?: { ids: string[]; at: number }
}

export type Input = 'up' | 'down' | 'tap' | 'double'

export const LENS = { W: 576, H: 288 } as const
/** rows of the list that fit beside the radar */
export const ROWS = 5
/** seconds the order of the list holds before it is chosen again */
export const HOLD_SEC = 10
/** the bottom hint line on the healthy radar view: kept quiet/blank so the HUD stays uncluttered (disclosure stays in EST. and on the phone page) */
export const LEGEND = ''
const COL_X = 298, COL_W = LENS.W - COL_X, LINE_H = 26
const Y = [6, 40, 70, 97, 124, 151, 178, 230] as const // the 8 text containers, top to bottom: head, count, five rows, legend

export interface TextBox { x: number; y: number; w: number; h: number; text: string }
export interface ImageBox { x: number; y: number; w: number; h: number }
export interface Page {
  images: ImageBox[]
  texts: TextBox[]
  scene: Scene
  /** every vehicle inside the circle that passes the filter (all of them when there is none), in the list's order:
   *  coming to a stop near you first, passed last, nearest first inside each, as held (State.order) */
  placed: Placed[]
  /** every vehicle inside the circle, filter or not, in the same order */
  inCircle: Placed[]
  /** how each ride in the circle stands to the wearer, by trip: coming, here, passed, far (core/approach.ts) */
  ways: Record<string, Approach>
  /** the filter in force, or null */
  filter: Filter | null
  /** the rides the lens's words show now: the rows of the list in view, or the one ride of the detail */
  onLens: Placed[]
  /** the list after joining buses of one line that head for the same stop */
  rows: Placed[]
  picked: Placed | null
  /** what the words show: 'detail' only while the picked vehicle is inside the circle */
  view: 'radar' | 'detail'
  unit: Unit
  radiusM: number
  /** whom the circle is centred on: the wearer, or a pinned place (Place.pinned) */
  who: Who
  ageSec: number
  /** the answer is OLD: its dots stand still where they were at OLD_SEC, and the picture's corner says how old (cornerMark) */
  old: boolean
}

export const start = (place: Place, unit?: Unit): State => ({ t: place.answeredAt, radius: null, pick: null, view: 'radar', ...(unit ? { unit } : {}) })

interface Seen { inCircle: Placed[]; placed: Placed[]; rows: Placed[]; picked: Placed | null; ways: Record<string, Approach> }

/** The moment the dots are placed at: the clock's, until the answer is OLD. Then they stand still (a glide would say the
 *  answer still knows where the rides are). */
const placedAt = (place: Place, t: number): number => Math.min(t, place.answeredAt + OLD_SEC)

/** The rides in the list's order: as held, and those the held order does not know after them, in the fresh order
 *  (coming first, passed last, nearest first inside each). */
function ordered(near: Placed[], ways: Record<string, Approach>, order: State['order']): Placed[] {
  const fresh = (a: Placed, b: Placed) => RANK[ways[a.tripId]!.kind] - RANK[ways[b.tripId]!.kind] || a.d - b.d || (a.tripId < b.tripId ? -1 : 1)
  if (!order) return [...near].sort(fresh)
  const at = new Map(order.ids.map((id, i) => [id, i]))
  return [...near].sort((a, b) => {
    const i = at.get(a.tripId), j = at.get(b.tripId)
    return i != null && j != null ? i - j : i != null ? -1 : j != null ? 1 : fresh(a, b)
  })
}

function look(s: State, place: Place, segs: Segment[]): Seen {
  const radiusM = s.radius?.radiusM ?? 0, at = placedAt(place, s.t)
  const near = within(vehiclesAt(segs, at), place.centre, radiusM)
  const ways: Record<string, Approach> = Object.fromEntries(near.map(v => [v.tripId, approach(v, place.centre, at)]))
  const inCircle = ordered(near, ways, s.order)
  const placed = s.filter ? inCircle.filter(v => passes(v, s.filter)) : inCircle
  const picked = placed.find(v => v.tripId === s.pick) ?? null
  const rows = listRows(placed, Infinity)
  // the picked vehicle stands for its own row, even when a nearer bus of the same line heads for the same stop
  if (picked && !rows.includes(picked)) {
    const i = rows.findIndex(v => v.name === picked.name && v.to.name === picked.to.name)
    if (i >= 0) rows[i] = picked
  }
  return { inCircle, placed, rows, picked, ways }
}

/** The clock moves to t. The radius is re-chosen (never narrower than the picked ride needs), the list's order is
 *  chosen again once it has held for HOLD_SEC or when the circle changed, and a pick whose vehicle has left the circle
 *  is let go. (Held across a change of circle, the few rides of the old list would stand above every newcomer, a ride
 *  that has passed you above one coming to you.) */
export function tick(s: State, place: Place, segs: Segment[], t: number): State {
  const all = vehiclesAt(segs, placedAt(place, t)), mine = s.pick ? all.find(v => v.tripId === s.pick) : undefined
  const ladder = LADDERS[s.unit ?? 'm'], fixedM = s.fixed != null ? ladder[Math.max(0, Math.min(ladder.length - 1, s.fixed))] : undefined
  const radius = fixedM != null ? (s.radius?.radiusM === fixedM ? s.radius : { radiusM: fixedM, pickedAt: t })
    : nextRadius(s.radius, all, place.centre, t, 30, ladder, mine ? dist(toXY(mine, place.centre)) : 0)
  let next: State = { ...s, t, radius }
  if (!s.order || s.radius?.radiusM !== radius?.radiusM || t - s.order.at >= HOLD_SEC || t < s.order.at) {
    const { order: _held, ...afresh } = next
    next = { ...next, order: { ids: look(afresh, place, segs).inCircle.map(v => v.tripId), at: t } }
  } else {
    // held: a ride that came into the circle takes its place after the others now, and keeps it; one that left is forgotten
    const ids = look(next, place, segs).inCircle.map(v => v.tripId)
    if (ids.join() !== s.order.ids.join()) next = { ...next, order: { ids, at: s.order.at } }
  }
  if (next.pick && !look(next, place, segs).picked) return { ...next, pick: null, view: 'radar' }
  return next
}

/** A press that moved the pick or the view holds the list's order from now on: the rows stay where the wearer saw them. */
const held = (s: State, next: State): State => (s.order && (next.pick !== s.pick || next.view !== s.view) ? { ...next, order: { ...s.order, at: s.t } } : next)

/**
 * The ring. Scroll moves the pick through the list (and its ring on the radar). Tap opens what is known about the picked
 * vehicle, or about the nearest one when nothing is picked. In the detail, tap or double tap goes back, scroll steps on.
 */
export function press(s: State, place: Place, segs: Segment[], input: Input): State {
  return held(s, pressed(s, place, segs, input))
}
function pressed(s: State, place: Place, segs: Segment[], input: Input): State {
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

/**
 * A hand that can point picks this very ride: a tap on a dot or on a row of a phone's list. `view`: 'detail' opens what
 * is known about it, 'radar' only marks it; left out, the view stays. Null lets the pick go. A ride that is not in the
 * circle, or that the filter hides, changes nothing.
 */
export function select(s: State, place: Place, segs: Segment[], tripId: string | null, view: State['view'] = s.view): State {
  if (tripId === null) return held(s, { ...s, pick: null, view: 'radar' })
  if (!look(s, place, segs).placed.some(v => v.tripId === tripId)) return s
  return held(s, { ...s, pick: tripId, view })
}

/** Show only some of the rides, or all again (null). A pick that the filter hides is let go, as one that left the circle is. */
export function setFilter(s: State, place: Place, segs: Segment[], filter: Filter | null): State {
  const { filter: _old, ...rest } = s, f = cleanFilter(filter)
  const next: State = f ? { ...rest, filter: f } : rest
  if (next.pick && !look(next, place, segs).picked) return { ...next, pick: null, view: 'radar' }
  return next
}

const line = (i: number, text: string): TextBox => ({ x: COL_X, y: Y[i]!, w: COL_W, h: LINE_H, text: text.slice(0, WIDTH) })

/** The lens page for a state. Call tick first: a state without a radius draws an empty radar at the smallest radius. */
export function page(s: State, place: Place, segs: Segment[]): Page {
  const unit = s.unit ?? 'm', radiusM = s.radius?.radiusM ?? LADDERS[unit][0]!, who: Who = place.pinned ? 'pin' : 'you'
  const { inCircle, placed, rows, picked, ways } = look({ ...s, radius: { radiusM, pickedAt: s.t } }, place, segs)
  let onLens: Placed[]
  const routeSegs = s.filter ? segs.filter(seg => passes(seg, s.filter)) : segs
  const scene = radarScene(placed, place.centre, radiusM, picked?.tripId ?? null, 12, unit, routeSegs)
  const ageSec = Math.max(0, s.t - place.answeredAt), old = ageSec >= OLD_SEC
  const texts: TextBox[] = [line(0, headline(place.name, radiusM, unit))]
  const view = s.view === 'detail' && picked ? 'detail' : 'radar'
  if (view === 'detail' && picked) {
    // four lines in the list's box, and where the ride is under it
    const d = detailLines(picked, ways[picked.tripId], undefined, who)
    d.slice(0, 4).forEach((t, k) => texts.push(line(k + 1, t)))
    texts.push(line(5, d[4]!))
    texts.push(line(6, 'Tap: back to the list'))
    onLens = [picked]
  } else {
    // the rows in view: the window over the list follows the pick
    const room = ROWS, i = picked ? rows.indexOf(picked) : -1
    const top = Math.max(0, Math.min(i - (room - 1), rows.length - room))
    onLens = rows.slice(top, top + room)
    const from = top + 1, to = top + onLens.length
    texts.push(line(1, s.filter ? shownLine(placed.length, inCircle.length, rows.length, from, to, who) : countLine(rows.length, from, to, who)))
    const first = 2
    onLens.forEach((v, k) => texts.push(line(k + first, rowText(v, v === picked, unit, ways[v.tripId]))))
    if (s.filter && placed.length === 0 && inCircle.length > 0) HIDDEN_LINES.forEach((t, k) => texts.push(line(k + first, t)))
    texts.push(line(7, LEGEND))
  }
  return {
    images: [{ x: 0, y: 0, w: scene.size, h: scene.size / 2 }, { x: 0, y: scene.size / 2, w: scene.size, h: scene.size / 2 }],
    texts, scene, placed, inCircle, ways, filter: s.filter ?? null, onLens, rows, picked, view, unit, radiusM, who, ageSec, old,
  }
}
