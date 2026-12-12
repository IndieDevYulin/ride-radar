// The glasses app's state on top of core (src/app.ts): the ring, the dead ends, the lap of a replay, and what is saved.
import { describe, expect, test } from 'bun:test'
import { page } from '../core/app.ts'
import { within } from '../core/radar.ts'
import { vehiclesAt, type Segment } from '../core/trips.ts'
import { LADDERS } from '../core/units.ts'
import { type Gesture, type State, MENU, advance, back, menuOf, menuPick, restore, ring, savedUnit, setUnit, startAt, stuckLine, toSaved, unitOf } from '../src/app.ts'
import { UNIT } from '../src/config.ts'
import { checkMenu } from '../src/kit/transport.ts'
import { lensText } from '../src/lens.ts'
import { RECORDINGS } from '../src/recordings.ts'
import { type Sight, recordedSource } from '../src/source.ts'

const source = recordedSource(RECORDINGS), T0 = Date.UTC(2026, 11, 9, 18, 0, 0)
const PLACES = source.places.map((p) => p.id)
type Answer = Extract<Sight, { kind: 'answer' }>
/** the app at a place, `sec` into its replay */
function at(place: string, sec: number): { s: State; sight: Answer } {
  const s0 = startAt(place, T0), sight = source.sight(T0 + sec * 1000, s0) as Answer
  return { s: advance(s0, sight), sight }
}
const press = (s: State, sight: Sight, ...gs: Gesture[]) => gs.reduce((a, g) => ring(a, sight, g), s)
const pageOf = (s: State, sight: Answer) => page(s.core, sight.place, sight.segs)
/** everything the lens shows for a state: its words, and what its radar picture depends on */
const lens = (s: State, sight: Answer) => JSON.stringify([lensText(pageOf(s, sight), sight.place, stuckLine(s, sight), undefined, s.rideCta ?? 0), s.core.pick, s.core.radius?.radiusM])
/** a sight with only the first `n` rides of the list in it */
function only(sight: Answer, n: number): Answer {
  const keep = new Set(pageOf(advance(startAt(sight.place.id, 0), sight), sight).rows.slice(0, n).map((v) => v.tripId))
  return { ...sight, segs: sight.segs.filter((x: Segment) => keep.has(x.tripId)) }
}

describe('the ring', () => {
  test('scroll down walks the list from the nearest ride to the last, then lets go; scroll up walks it the other way', () => {
    const { s, sight } = at('powell-market', 40), rows = pageOf(s, sight).rows.map((v) => v.tripId)
    expect(rows.length).toBeGreaterThan(4)
    let cur = s; const down: (string | null)[] = []
    for (let i = 0; i <= rows.length + 1; i++) { cur = ring(cur, sight, 'down'); down.push(cur.core.pick) }
    expect(down).toEqual([...rows, null, rows[0]!])
    const up: (string | null)[] = []
    for (let i = 0; i <= rows.length + 1; i++) { cur = ring(cur, sight, 'up'); up.push(cur.core.pick) }
    expect(up).toEqual([null, ...[...rows].reverse(), null])
  })
  test('tap opens the picked ride, or the nearest one; scroll to Back and tap returns and keeps the pick', () => {
    const { s, sight } = at('powell-market', 40), rows = pageOf(s, sight).rows
    const open = ring(s, sight, 'tap')
    expect(open.core.view).toBe('detail'); expect(open.core.pick).toBe(rows[0]!.tripId); expect(open.rideCta).toBe(0)
    const third = press(s, sight, 'down', 'down', 'down', 'tap')
    expect(third.core.view).toBe('detail'); expect(third.core.pick).toBe(rows[2]!.tripId)
    const onBack = ring(third, sight, 'down')
    expect(onBack.rideCta).toBe(1)
    const shut = ring(onBack, sight, 'tap')
    expect(shut.core.view).toBe('radar'); expect(shut.core.pick).toBe(rows[2]!.tripId)
  })
  test('in a ride\'s detail, scroll toggles between Watch/Stop watching and Back CTAs, and tap executes the focused CTA', () => {
    const { s, sight } = at('geary-leavenworth', 40)
    const det = ring(s, sight, 'tap')
    expect(det.core.view).toBe('detail'); expect(det.rideCta).toBe(0)
    const watched = ring(det, sight, 'tap')
    expect(watched.core.filter?.lines.length).toBe(1); expect(watched.core.view).toBe('detail')
    const unwatched = ring(watched, sight, 'tap')
    expect(unwatched.core.filter).toBeUndefined()
    const onBack = ring(unwatched, sight, 'down')
    expect(onBack.rideCta).toBe(1)
    expect(ring(onBack, sight, 'up').rideCta).toBe(0)
    expect(ring(onBack, sight, 'tap').core.view).toBe('radar')
  })
  test('double tap: from a detail back to the list; on the radar it is the root, whatever is picked', () => {
    const { s, sight } = at('powell-market', 40), open = press(s, sight, 'down', 'tap')
    const up = back(open)!
    expect(up.core.view).toBe('radar'); expect(up.core.pick).toBe(open.core.pick)
    expect(back(up)).toBeNull(); expect(back(s)).toBeNull()
  })
  test('every gesture changes what the lens shows, at every moment of both replays, from every view', () => {
    let n = 0
    for (const place of PLACES) for (let sec = 0; sec < 360; sec += 13) {
      const { s, sight } = at(place, sec), rows = pageOf(s, sight).rows.length
      const starts = [s, press(s, sight, 'down'), press(s, sight, ...Array<Gesture>(rows).fill('down')), press(s, sight, 'tap'), press(s, sight, 'up', 'tap')]
      for (const from of starts) for (const g of ['up', 'down', 'tap'] as const) { n++; expect(lens(ring(from, sight, g), sight)).not.toBe(lens(from, sight)) }
    }
    expect(n).toBeGreaterThan(600)
  })
})

describe('where nothing can change, the line under the list answers, and answers a second press too', () => {
  test('one ride only, in its detail: scroll toggles CTA between Watch and Back, and tap on Back closes', () => {
    const base = at('geary-leavenworth', 40), sight = only(base.sight, 1), s = ring(advance(startAt('geary-leavenworth', T0), sight), sight, 'tap')
    expect(pageOf(s, sight).rows.length).toBe(1); expect(s.core.view).toBe('detail'); expect(s.rideCta).toBe(0)
    const a = ring(s, sight, 'down'), b = ring(a, sight, 'up'), c = ring(b, sight, 'down')
    expect([a.rideCta, b.rideCta, c.rideCta]).toEqual([1, 0, 1])
    for (const [x, y] of [[s, a], [a, b], [b, c]] as const) expect(lens(y, sight)).not.toBe(lens(x, sight))
    const shut = ring(c, sight, 'tap')
    expect(shut.core.view).toBe('radar')
  })
  test('nothing in the circle: every gesture is answered in turn', () => {
    const base = at('geary-leavenworth', 40), sight = only(base.sight, 0), s = advance(startAt('geary-leavenworth', T0), sight)
    expect(pageOf(s, sight).rows.length).toBe(0)
    let cur = s; const said: (string | null)[] = []
    for (const g of ['down', 'tap', 'up', 'down'] as const) { const next = ring(cur, sight, g); expect(lens(next, sight)).not.toBe(lens(cur, sight)); cur = next; said.push(stuckLine(cur, sight)) }
    expect(said).toEqual(['No ride to pick yet', 'Still no ride near you', 'No ride to pick yet', 'Still no ride near you'])
    expect(cur.core.pick).toBeNull(); expect(cur.core.view).toBe('radar')
    expect(stuckLine(cur, base.sight)).toBeNull()                                               // rides are back: the line is the hint again
  })
  test('a source with nothing to draw: the ring is seen, in two wordings', () => {
    const none: Sight = { kind: 'none', lines: ['Asking Transitous for', 'rides near you...'] }, s = startAt('here', T0)
    const a = ring(s, none, 'tap'), b = ring(a, none, 'down')
    expect(stuckLine(a, none)).toBe('Ring seen. No data yet.'); expect(stuckLine(b, none)).toBe('No data yet. Ring seen.')
    expect(advance(b, none)).toBe(b); expect(back(b)).toBeNull()
    expect(stuckLine(b, at('powell-market', 0).sight)).toBeNull()
  })
})

describe('the clock', () => {
  test('a first look chooses the radius; the next looks keep it for 30 s', () => {
    const s0 = startAt('geary-leavenworth', T0)
    const a = advance(s0, source.sight(T0, s0)), b = advance(a, source.sight(T0 + 5000, a))
    expect(a.core.radius).not.toBeNull(); expect(a.lap).toBe(0); expect(b.core.radius!.pickedAt).toBe(a.core.radius!.pickedAt); expect(b.core.t).toBe(a.core.t + 5)
  })
  test('when the replay starts over, the radius is chosen afresh and a pick whose ride is not there is let go', () => {
    const { s, sight } = at('geary-leavenworth', 170), picked = press(s, sight, 'down', 'tap')
    expect(picked.lap).toBe(0); expect(picked.core.view).toBe('detail')
    const later = source.sight(T0 + 185 * 1000, picked) as Answer, next = advance(picked, later)
    expect(later.lap).toBe(1); expect(next.lap).toBe(1); expect(next.core.t).toBe(later.t); expect(next.core.radius!.pickedAt).toBe(later.t)
    const still = pageOf(next, later).placed.some((v) => v.tripId === picked.core.pick)
    expect(next.core.pick).toBe(still ? picked.core.pick : null); expect(next.core.view).toBe(still ? 'detail' : 'radar')
  })
  test('a picked ride keeps the circle wide enough to hold it; it is let go, and its detail closes, only when the answer no longer places it', () => {
    const { s, sight } = at('powell-market', 0), rows = pageOf(s, sight).rows.map((v) => v.tripId)
    const end = at('powell-market', 170), stays = new Set(pageOf(end.s, end.sight).placed.map((v) => v.tripId))
    const leaves = rows.findIndex((id) => !stays.has(id))
    expect(leaves).toBeGreaterThanOrEqual(0)                                                    // some ride of the first list is not in the circle 170 s later
    let cur = press(s, sight, ...Array<Gesture>(leaves + 1).fill('down'), 'tap')
    expect(cur.core.pick).toBe(rows[leaves]!); expect(cur.core.view).toBe('detail')
    const radii = new Set<number>()
    for (let sec = 1; sec <= 170 && cur.core.pick; sec++) {
      const here = source.sight(T0 + sec * 1000, cur) as Answer; cur = advance(cur, here); radii.add(cur.core.radius!.radiusM)
      if (cur.core.pick) { const p = pageOf(cur, here); expect(p.picked!.tripId).toBe(rows[leaves]!); expect(p.view).toBe('detail') }
      else expect(vehiclesAt(here.segs, here.t).some((v) => v.tripId === rows[leaves]) && within(vehiclesAt(here.segs, here.t), here.place.centre, LADDERS.ft.at(-1)!).some((v) => v.tripId === rows[leaves])).toBe(false)
    }
    expect(cur.core.pick === null || radii.size > 1).toBe(true)                                  // let go when the answer lost it, or held by a wider circle
    if (cur.core.pick === null) expect(cur.core.view).toBe('radar')
  })
})

describe('saved', () => {
  test('by name and by start time: the place, when its replay began, the pick, the view, the unit. Not the clock, not the radius', () => {
    const { s, sight } = at('geary-leavenworth', 40), open = press(s, sight, 'down', 'tap')
    const saved = JSON.parse(toSaved(open))
    expect(saved).toEqual({ v: 1, place: 'geary-leavenworth', startedAt: T0, pick: open.core.pick, view: 'detail', unit: 'ft', circle: 'auto', layers: { vehicles: true, stops: true, routes: true } })
    expect(toSaved(advance(open, source.sight(T0 + 41000, open)))).toBe(toSaved(open))            // a second later: nothing new to save
    const back = restore(toSaved(open), T0 + 60000, PLACES)
    expect(back.place).toBe('geary-leavenworth'); expect(back.startedAt).toBe(T0); expect(back.core.pick).toBe(open.core.pick); expect(back.core.view).toBe('detail'); expect(back.core.radius).toBeNull()
  })
  test('anything missing, broken, from another version, or about a place that is not known gives a fresh start', () => {
    const now = T0 + 5000
    for (const raw of [null, '', 'not json', '[]', '42', '{}', '{"v":2,"place":"geary-leavenworth","startedAt":1}', '{"v":1}', '{"v":1,"place":"atlantis","startedAt":1}', '{"v":1,"place":7}']) {
      const s = restore(raw, now, PLACES)
      expect(s).toEqual(startAt('powell-market', now))
    }
    expect(restore('{"v":1,"place":"geary-leavenworth","startedAt":"soon","pick":5,"view":"detail"}', now, PLACES)).toEqual(startAt('geary-leavenworth', now))   // a detail needs a pick
    expect(restore(`{"v":1,"place":"geary-leavenworth","startedAt":${now + 60000}}`, now, PLACES).startedAt).toBe(now)                                    // a start in the future: the clock was set back
    expect(restore(null, now, PLACES, 'geary-leavenworth').place).toBe('geary-leavenworth'); expect(restore(null, now, []).place).toBe('here')
  })
})

describe('the unit', () => {
  test('feet and miles for someone who never chose; another unit takes the radius afresh from its own radii, and keeps the pick and the view', () => {
    expect(UNIT).toBe('ft')
    const { s, sight } = at('powell-market', 40)
    expect(unitOf(s)).toBe('ft'); expect(s.core.radius!.radiusM).toBe(457.2)
    const open = press(s, sight, 'down', 'tap'), m0 = setUnit(open, 'm')
    expect(m0.core.radius).toBeNull(); expect(unitOf(m0)).toBe('m')
    const m = advance(m0, sight)
    expect(m.core.radius!.radiusM).toBe(500); expect(m.core.pick).toBe(open.core.pick); expect(m.core.view).toBe('detail'); expect(m.place).toBe(open.place); expect(m.startedAt).toBe(open.startedAt)
    expect(setUnit(m, 'm')).toBe(m)                                                          // the unit it has already: nothing changes, nothing is sent
    const words = (x: State) => lensText(pageOf(x, sight), sight.place, stuckLine(x, sight))
    expect(words(open).head).toBe('Powell & Market'); expect(words(m).head).toBe('Powell & Market'); expect(words(m).list).toBe(words(open).list)     // a ride's detail names no distance
    const radar = (x: State) => words({ ...x, core: { ...x.core, view: 'radar' } }).list
    expect(radar(open)).toMatch(/\d0ft /); expect(radar(open)).not.toMatch(/\dm /); expect(radar(m)).toMatch(/\dm /); expect(radar(m)).not.toMatch(/ft |mi /)
    const back2 = advance(setUnit(m, 'ft'), sight)
    expect(back2.core.radius!.radiusM).toBe(457.2); expect(lens(back2, sight)).toBe(lens(open, sight))
    // a dead end's words do not outlive a change of unit
    const stuck = { ...open, stuck: { why: 'one' as const, turn: 0 as const } }; expect(setUnit(stuck, 'm').stuck).toBeNull()
  })
  test('the entry in the glasses\' menu says what a pick does now; each direction has its own id, so a late pick and an unknown id are harmless', () => {
    const { s, sight } = at('geary-leavenworth', 40)
    expect(menuOf(s)).toContainEqual({ id: 1, name: 'Units: use meters' })
    const m = menuPick(s, MENU.toMetres.id)
    expect(unitOf(m)).toBe('m'); expect(menuOf(m)).toContainEqual({ id: 2, name: 'Units: use feet' })
    expect(menuPick(m, MENU.toMetres.id)).toBe(m)                                            // the pick of the entry that was there a moment ago, arriving late
    for (const id of [0, 3, 77, -1, NaN]) { expect(menuPick(m, id)).toBe(m); expect(menuPick(s, id)).toBe(s) }
    expect(unitOf(menuPick(m, MENU.toFeet.id))).toBe('ft'); expect(menuPick(s, MENU.toFeet.id)).toBe(s)
    expect(advance(m, sight).core.radius!.radiusM).toBe(500)
    for (const x of [s, m]) { expect(checkMenu(menuOf(x))).toEqual([]); for (const e of menuOf(x)) expect(e.name.length).toBeLessThanOrEqual(20) }     // the kit's rules; and the simulator's menu cuts a name at about 21 characters
  })
  test('saved by name. A state saved by 0.1.0 has no unit and gets feet; a saved unit is kept whatever else is wrong with the string', () => {
    const now = T0 + 5000
    expect(JSON.parse(toSaved(startAt('powell-market', T0))).unit).toBe('ft'); expect(JSON.parse(toSaved(setUnit(startAt('powell-market', T0), 'm'))).unit).toBe('m')
    const old = '{"v":1,"place":"geary-leavenworth","startedAt":1,"pick":null,"view":"radar"}'                  // as 0.1.0 wrote it
    expect(unitOf(restore(old, now, PLACES))).toBe('ft'); expect(restore(old, now, PLACES).place).toBe('geary-leavenworth')
    const metres = restore(toSaved(setUnit(startAt('geary-leavenworth', T0), 'm')), now, PLACES)
    expect(unitOf(metres)).toBe('m'); expect(metres.place).toBe('geary-leavenworth'); expect(metres.core.radius).toBeNull()
    for (const raw of ['{"v":2,"unit":"m"}', '{"unit":"m"}', '{"v":1,"place":"atlantis","unit":"m"}', '{"v":1,"place":7,"unit":"m"}']) {
      expect(savedUnit(raw)).toBe('m'); expect(restore(raw, now, PLACES)).toEqual(startAt('powell-market', now, 'm'))
    }
    for (const raw of [null, '', 'not json', '[]', '42', '{}', '{"unit":"yards"}', '{"unit":7}', '{"v":1,"unit":null}']) { expect(savedUnit(raw)).toBe('ft'); expect(unitOf(restore(raw, now, PLACES))).toBe('ft') }
  })
})
