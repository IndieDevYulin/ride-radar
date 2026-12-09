// app — the glasses app's state, on top of core/app.ts, as pure functions: where the wearer is in a source (a place by
// its name, a replay by its start time), the radar's own state (core), and the answer to a ring gesture that core leaves
// unanswered. No clock, no network, no drawing: src/run.ts gives it the moment and what the source has (a Sight).
//
// The ring:
//   scroll down   the pick moves to the next ride of the list; after the last one it lets go (no ring on the radar)
//   scroll up     the other way round; from "no pick" it goes to the last ride
//   tap           opens the picked ride (or the nearest); tap again goes back to the list
//   double tap    in a ride's detail: back to the list. On the radar: null, and the kit's shell asks for the exit dialog
// So every gesture changes something on the lens. Where it cannot (nothing in the circle; one ride only, in its detail),
// the hint line says so, in two wordings that take turns, so that a second press is answered too.
import { page, press, start as coreStart, tick as coreTick, type Page, type State as Core } from '../core/app.ts'
import type { Sight, Where } from './source.ts'

export type Gesture = 'up' | 'down' | 'tap'
export interface State extends Where {
  /** the radar: its clock, radius, pick and view (core/app.ts) */
  core: Core
  /** which run of a replay the core state belongs to */
  lap: number
  /** set by a gesture that could change nothing: which dead end, and which of its two wordings */
  stuck: { why: 'empty' | 'one' | 'nodata'; turn: 0 | 1 } | null
}
type Answer = Extract<Sight, { kind: 'answer' }>

export const SAVE_KEY = 'rideradar.state.v1'
const blank = (t: number): Core => ({ t, radius: null, pick: null, view: 'radar' })

/** A fresh start at a place: its replay begins at `startedAt`. */
export const startAt = (place: string, startedAt: number): State => ({ place, startedAt, core: blank(0), lap: -1, stuck: null })

/** The state at the sight's moment: the clock moves, the radius is re-chosen, a pick that left the circle is let go.
 *  A new lap of a replay (or another place) chooses the radius afresh, as a first look would. */
export function advance(s: State, sight: Sight): State {
  if (sight.kind !== 'answer') return s
  const fresh = s.lap !== sight.lap || s.core.radius == null
  const from: Core = fresh ? { ...coreStart(sight.place), pick: s.core.pick, view: s.core.view } : s.core
  return { ...s, lap: sight.lap, core: coreTick(from, sight.place, sight.segs, sight.t) }
}
const look = (s: State, a: Answer): Page => page(s.core, a.place, a.segs)

/** A ring gesture. `s` must be at the sight's moment (advance). */
export function ring(s: State, sight: Sight, g: Gesture): State {
  if (sight.kind !== 'answer') return { ...s, stuck: { why: 'nodata', turn: s.stuck?.why === 'nodata' && s.stuck.turn === 0 ? 1 : 0 } }
  const before = look(s, sight), rows = before.rows, i = before.picked ? rows.indexOf(before.picked) : -1
  const dead = (why: 'empty' | 'one'): State => ({ ...s, core: press(s.core, sight.place, sight.segs, g), stuck: { why, turn: s.stuck?.why === why && s.stuck.turn === 0 ? 1 : 0 } })
  if (rows.length === 0) return dead('empty')        // (core closes a detail page whose ride has gone)
  let core = press(s.core, sight.place, sight.segs, g)
  if (core.pick === s.core.pick && core.view === s.core.view) {
    // core left the lens as it was: an end of the list. Go round.
    if (s.core.view === 'detail') {
      if (rows.length === 1) return dead('one')
      core = { ...core, pick: rows[g === 'down' ? 0 : rows.length - 1]!.tripId }
    } else core = { ...core, pick: g === 'down' && i === rows.length - 1 ? null : g === 'up' && i === -1 ? rows[rows.length - 1]!.tripId : core.pick }
  }
  return { ...s, core, stuck: null }
}

/** Double tap: one level up, or null at the root (the radar). */
export const back = (s: State): State | null => (s.core.view === 'detail' ? { ...s, core: { ...s.core, view: 'radar' }, stuck: null } : null)

/** The hint line's words for a gesture that could change nothing, or null when the dead end is over. */
export function stuckLine(s: State, sight: Sight): string | null {
  if (!s.stuck) return null
  if (s.stuck.why === 'nodata') return sight.kind === 'answer' ? null : ['Ring seen. No data yet.', 'No data yet. Ring seen.'][s.stuck.turn]!
  if (sight.kind !== 'answer') return null
  const rows = look(s, sight).rows
  if (s.stuck.why === 'empty') return rows.length === 0 ? ['No ride to pick yet', 'Still no ride near you'][s.stuck.turn]! : null
  return rows.length === 1 && s.core.view === 'detail' ? ['The only ride near you', 'No other ride near you'][s.stuck.turn]! : null
}

// ---------- saved ----------
// By name and by start time (KIT.md, rule 4): the place by its id, the replay by the moment it began, the pick by its
// trip. The radius is not saved: it is chosen afresh, as at a first look.

export const toSaved = (s: State): string => JSON.stringify({ v: 1, place: s.place, startedAt: s.startedAt, pick: s.core.pick, view: s.core.view })

/** A saved string back into a state. Anything missing, broken or from another version gives a fresh start at the first
 *  place; a place that is not known gives the first place; a start time in the future gives now. Never throws. */
export function restore(raw: string | null, now: number, places: string[], first = places[0] ?? 'here'): State {
  try {
    const j = JSON.parse(raw ?? 'null') as { v?: unknown; place?: unknown; startedAt?: unknown; pick?: unknown; view?: unknown } | null
    if (!j || typeof j !== 'object' || j.v !== 1) return startAt(first, now)
    const known = typeof j.place === 'string' && (places.length === 0 || places.includes(j.place))
    if (!known) return startAt(first, now)
    const startedAt = typeof j.startedAt === 'number' && Number.isFinite(j.startedAt) && j.startedAt <= now ? j.startedAt : now
    const s = startAt(j.place as string, startedAt)
    return { ...s, core: { ...s.core, pick: typeof j.pick === 'string' ? j.pick : null, view: j.view === 'detail' && typeof j.pick === 'string' ? 'detail' : 'radar' } }
  } catch { return startAt(first, now) }
}
