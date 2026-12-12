// source — the one seam between the radar and its data. Two sources stand behind it:
//   recorded (this file)   the answer shipped in the app, replayed on the wall clock at its standing points. No network.
//   live (src/live.ts)     Transitous "map/trips" around the wearer's position. The source of the built app
//                          from 0.3.0 (src/config.ts, SOURCE); until 0.2.0 it was the recorded one.
// The app (src/run.ts) asks a source two things: what there is to see at this moment (sight), and to do whatever is due
// (step). It never knows which source it has.
import type { Place } from '../core/app.ts'
import { parseSegments, type Segment } from '../core/trips.ts'

/** What a source has for the radar at a moment. */
export type Sight =
  | {
      kind: 'answer'
      /** where the wearer stands, what the place is called, who answered, and the span the answer covers */
      place: Place
      segs: Segment[]
      /** the data's clock at this moment, seconds since 1970: the wall clock for live data, the replay's clock for a recording */
      t: number
      /** how many times the replay has started over (live: 0). When it changes, the radius is chosen afresh */
      lap: number
      /** one short line about the data while it is drawn ("No update. Retry 12:31pm"): it takes the legend's place on
       *  the lens and stands over the list on the phone page. Absent: nothing to say */
      note?: string
    }
  /** nothing to draw: up to five short lines for the lens that say why and what happens next */
  | { kind: 'none'; lines: string[] }

/** A place the wearer pinned the radar to (0.4.0): a stop of an answer, or where the wearer stood. Kept only in the
 *  app's saved state on the phone. */
export interface Pin { name: string; lat: number; lon: number }
/** What the app remembers about where it is in a source: a place by its name, and when its replay began; from 0.4.0
 *  the pin, when one is set (a live source then centres on it and asks the phone nothing), and the wearer's radius
 *  (a step of the unit's ladder, core/units.ts; a live source sizes its box to cover it). */
export interface Where { place: string; startedAt: number; pin?: Pin; circle?: number }
export type Why = 'tick' | 'wake' | 'gesture'

export interface Source {
  kind: 'recorded' | 'live'
  /** a word for the picture's corner that says what the data is ("RECORDED"), or null */
  mark: string | null
  /** the places the phone page offers; a live source has none (the wearer is where they are, or at a pin) */
  places: { id: string; name: string; note: string; recordedAt: number }[]
  sight(now: number, where: Where): Sight
  /** Do what is due at `now` (a live source asks again; a recording has nothing to do). Resolves true when what
   *  sight() returns has changed. Never throws. `where`: the app's state, for its pin and radius */
  step(now: number, why: Why, where?: Where): Promise<boolean>
  /** whether the app is on the lens now: the glasses hold its page and the host has not said the app exited. A live
   *  source asks nothing while it is not. It starts as not on the lens. `why`, when it is not: which of the two, in a
   *  few words ("no glasses", "app exited") */
  onLens(on: boolean, why?: string): void
}

// ---------- the recorded source ----------

/** One standing point of a recorded answer, and the answer as shipped (src/recorded/). */
export interface Recording {
  place: Place & { note: string; fetchedAt: number }
  raw: unknown
}
/** What the lens says in place of the service's name. The picture's corner then reads "RECORDED 11:52am". */
export const RECORDED = 'RECORDED'

/** The moment of the replay at wall-clock time `now`, for a replay that began at `startedAt`: it runs from the answer's
 *  first moment to its last and starts over. Read from the wall clock, never counted: a page that slept comes back at
 *  the right moment. A start time in the future (a clock that was set back) counts as now. */
export function replayAt(place: Place, startedAt: number, now: number): { t: number; lap: number } {
  const span = Math.max(1, place.until - place.answeredAt), ran = Math.max(0, (now - startedAt) / 1000)
  return { t: place.answeredAt + (ran % span), lap: Math.floor(ran / span) }
}

export function recordedSource(recordings: Recording[]): Source {
  if (!recordings.length) throw new Error('a recorded source needs at least one recording')
  // each answer is read once, when a place that stands on it is first shown (two places may share one answer)
  const read = new Map<unknown, Segment[]>()
  const segsOf = (r: Recording): Segment[] => { let s = read.get(r.raw); if (!s) { s = parseSegments(r.raw); read.set(r.raw, s) } return s }
  return {
    kind: 'recorded',
    mark: RECORDED,
    places: recordings.map((r) => ({ id: r.place.id, name: r.place.name, note: r.place.note, recordedAt: r.place.fetchedAt })),
    sight(now, where) {
      const r = recordings.find((x) => x.place.id === where.place) ?? recordings[0]!
      const { id, name, centre, answeredAt, until, zone } = r.place
      return { kind: 'answer', place: { id, name, centre, answeredAt, until, source: RECORDED, ...(zone ? { zone } : {}) }, segs: segsOf(r), ...replayAt(r.place, where.startedAt, now) }
    },
    step: async () => false,
    onLens: () => {},
  }
}
