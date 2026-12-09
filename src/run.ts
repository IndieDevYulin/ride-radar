// run — Ride Radar on the kit's shell (src/kit/shell.ts, which owns the app's life on the glasses: the first screen,
// attach, the page, send everything again, save, repair, waking, the root double tap). What is here is what only Ride
// Radar has: its one page (a radar picture in two halves beside five boxes of words), when a new picture is due, and the
// source of its data. No SDK and no DOM in this file: main.ts gives it the bridge, the clock and the phone page;
// test/run.test.ts gives it fakes and walks the app's life.
//
// WORDS AND PICTURE
//   the words     follow the clock: every tick that changes a line sends that line (the age each second, a row when a
//                 distance changes). The glasses draw them, so they cost little.
//   the picture   is drawn for a slot of time, not for the moment: slots are periodSec long (src/pace.ts), and a
//                 picture shows the vehicles where they were when its slot began. So within a slot the picture's name
//                 stays the same and nothing is sent; a new slot, another pick, another radius or another place is
//                 another picture. A picture is never ahead of the clock.
//   a ring press  moves the pick, so it is another picture at once, in the same slot: the dots stay and only the ring
//                 moves, which is often one half only.
// The picture's name is all the shell sees of it (src/halves.ts): the app keeps the last few pictures itself.
//
// SAVED          the place by name, the replay by its start time, the pick by its trip, the view: by the shell.
import { page } from '../core/app.ts'
import { radarScene, type Scene } from '../core/radar.ts'
import { type Gesture, type State, SAVE_KEY, advance, back, restore, ring, startAt, stuckLine, toSaved } from './app.ts'
import { type PairSend, type Pair, ticketBytes, twoHalves } from './halves.ts'
import { type Action, type View, WAKE_MS, createShell } from './kit/shell.ts'
import type { Host, Sleep } from './kit/transport.ts'
import { type LensText, BOTTOM, TOP, lensText, noteText, radarLayout } from './lens.ts'
import { type Rhythm, periodSec } from './pace.ts'
import { halves, paintRadar } from './paint.ts'
import { encodePng } from './png.ts'
import type { Sight, Source, Why } from './source.ts'

/** how many pictures the app keeps: the one on the lens, the one on its way, and a few a retry may still ask for */
const KEEP = 6
const EMPTY = 'empty'

/** What the phone page draws from. */
export interface Shown {
  state: State
  sight: Sight
  text: LensText
  /** the radar picture the lens should show now: 288 × 288 levels, 0 to 15 */
  levels: Uint8Array
  picture: string
  /** seconds between two pictures now, or null when there is nothing to draw */
  periodSec: number | null
  now: number
}
export interface Deps {
  now: () => number
  /** a wait that ends by whichever of the page's and the worker's timer fires first (kit/glasses.ts) */
  sleep: Sleep
  source: Source
  rhythm: Rhythm
  /** where the state is kept when there are no glasses (a plain browser) */
  local: { read: () => string | null; write: (v: string) => void }
  /** start at this place, this many seconds into its replay, whatever was saved (the address's ?place= and ?t=) */
  open?: { place?: string; t?: number }
  /** the phone page. `glasses`: true when the glasses have taken the page, false when the phone page runs alone */
  ui: { show: (m: Shown) => void; note: (s: string) => void; glasses?: (on: boolean) => void; sent?: (r: PairSend) => void }
}

export function createRideRadar(d: Deps) {
  const places = d.source.places.map((p) => p.id)
  const firstPlace = d.open?.place && places.includes(d.open.place) ? d.open.place : (places[0] ?? 'here')
  const opened = d.open && (d.open.place != null || d.open.t != null)
  const fresh = (now: number): State => startAt(firstPlace, now - Math.max(0, d.open?.t ?? 0) * 1000)

  // ---------- the pictures the app keeps, by name ----------
  const pictures = new Map<string, { levels: Uint8Array; pair: Pair | null }>()
  function keepPicture(key: string, scene: () => Scene): Uint8Array {
    let p = pictures.get(key)
    if (p) pictures.delete(key); else p = { levels: paintRadar(scene(), d.source.mark), pair: null }
    pictures.set(key, p)                                           // newest last
    for (const old of pictures.keys()) { if (pictures.size <= KEEP) break; pictures.delete(old) }
    return p.levels
  }
  function pairOf(key: string): Pair | null {
    const p = pictures.get(key)
    if (!p) return null
    if (!p.pair) { const h = halves(p.levels, TOP.w); p.pair = { top: encodePng(h.top, TOP.w, TOP.h), bottom: encodePng(h.bottom, BOTTOM.w, BOTTOM.h) } }
    return p.pair
  }
  const took: number[] = []      // how long the latest pictures took to send, for the pace

  // ---------- what the lens shows for a state at a moment ----------
  interface Look { state: State; sight: Sight; text: LensText; key: string; scene: () => Scene; periodSec: number | null }
  function look(s: State, now: number): Look {
    const sight = d.source.sight(now, s), state = advance(s, sight)
    if (sight.kind !== 'answer') return { state, sight, text: noteText(sight.lines, stuckLine(state, sight)), key: EMPTY, scene: () => radarScene([], { lat: 0, lon: 0 }, 500), periodSec: null }
    const p = page(state.core, sight.place, sight.segs)
    const period = periodSec(d.rhythm, p.radiusM, took), slot = Math.max(sight.place.answeredAt, Math.floor(sight.t / period) * period)
    return {
      state, sight, periodSec: period,
      text: lensText(p, sight.place, stuckLine(state, sight)),
      key: [sight.place.id, sight.lap, slot, p.radiusM, state.core.pick ?? ''].join('|'),
      scene: () => page({ ...state.core, t: slot }, sight.place, sight.segs).scene,
    }
  }
  const viewOf = (l: Look): View => ({ layout: 'radar', text: { ...l.text }, picture: { key: l.key, file: l.key } })

  let wrapped: ReturnType<typeof twoHalves> | null = null
  let shownAs = '', tickedAt = 0
  // Is the app on the lens? Only then may a live source ask for data. It is when the glasses have taken the page, the
  // phone page is awake, and the host has not said the app exited. ("background" says nothing: the host also sends it
  // when its own menu closes.) A plain browser with no glasses is never "on the lens": a live source asks nothing there.
  const lens = { glasses: false, shown: true, exited: false }
  const onLens = () => d.source.onLens(lens.glasses && lens.shown && !lens.exited)
  const shell = createShell<State>({
    layouts: { radar: radarLayout },
    // the first screen is the first page's own words: a recording is in the app, so nothing has to be waited for
    first: viewOf(look(fresh(d.now()), d.now())),
    saveKeys: [SAVE_KEY],
    start: () => fresh(d.now()),
    restore: (raw, now) => (opened ? fresh(now) : restore(raw, now, places, firstPlace)),
    save: toSaved,
    gesture: (s, g, now) => { const sight = d.source.sight(now, s); return ring(advance(s, sight), sight, g as Gesture) },
    // double tap: from a ride's detail back to the list; on the radar null, and the shell asks for the system's exit dialog
    back: (s, now) => back(advance(s, d.source.sight(now, s))),
    tick: (s, now) => { const l = look(s, now), as = `${l.key}\n${JSON.stringify(l.text)}`, changed = as !== shownAs; shownAs = as; return { state: l.state, changed } },
    // the lens has no word for a sleep: the age line is read from the wall clock, so it is true again at the first tick
    wake: (s) => s,
    view: (s, now) => { const l = look(s, now); keepPicture(l.key, l.scene); return viewOf(l) },
  }, {
    now: d.now, sleep: d.sleep,
    png: async (name) => ticketBytes(name),                        // the picture's name; src/halves.ts turns it into the two halves
    local: d.local,
    ui: { lens: () => show(), preview: () => {}, note: d.ui.note, sent: () => {}, glasses: (on) => { lens.glasses = on; onLens(); d.ui.glasses?.(on) } },
  })
  function show(): void {
    const now = d.now(), l = look(shell.state(), now)
    d.ui.show({ state: l.state, sight: l.sight, text: l.text, levels: keepPicture(l.key, l.scene), picture: l.key, periodSec: l.periodSec, now })
  }
  /** Let the source do what is due (a recording: nothing). When it has something new, the lens follows. */
  function due(why: Why): void {
    void d.source.step(d.now(), why).then((changed) => { if (changed) shell.update((s) => s) }, (e) => d.ui.note(`source: ${String(e).slice(0, 80)}`))
  }

  return {
    /** A bridge is there (at launch, or later). The first screen goes up at once, with the first page's words. */
    async attach(h: Host): Promise<void> {
      wrapped = twoHalves(h, { top: TOP, bottom: BOTTOM, resolve: pairOf, now: d.now, onSend: (r) => {
        if (r.ok && r.sends.length) { took.push(r.ms); if (took.length > 20) took.shift() }
        if (r.sends.length || !r.ok) d.ui.sent?.(r)
      } })
      lens.exited = false
      await shell.attach(wrapped)
      due('wake')
    },
    /** No glasses after the wait (a plain browser): the phone page alone, with the browser's storage. */
    async noGlasses(): Promise<void> { await shell.noGlasses(); due('wake') },
    /** An event from the ring, the glasses or the host. */
    action(a: Action): void {
      if (a === 'foreground') wrapped?.forget()                   // what the two image boxes hold is not known any more
      if (a === 'exit') { lens.exited = true; onLens() }          // the shell stops there too, until a bridge attaches again
      shell.action(a)
      if (a === 'foreground') due('wake')
      else if (a === 'up' || a === 'down' || a === 'tap' || a === 'back') due('gesture')
    },
    /** The phone page was hidden or shown. */
    visible(v: boolean): void {
      if (v) wrapped?.forget()
      lens.shown = v; onLens()
      shell.visible(v)
      if (v) due('wake')
    },
    /** The clock, about once a second, from either timer. */
    tick(): void {
      const now = d.now(), slept = tickedAt > 0 && now - tickedAt >= WAKE_MS
      tickedAt = now
      if (slept) wrapped?.forget()                                // the shell sends everything again; so must the halves
      shell.tick()
      due(slept ? 'wake' : 'tick')
    },
    /** The phone page's place picker: another recording, from its start. */
    place(id: string): void { if (places.includes(id)) shell.update(() => startAt(id, d.now())) },
    state: () => shell.state(),
    /** how long the latest pictures took to send, newest last (the pace reads the last five) */
    took: () => [...took],
    /** resolves when nothing is on its way to the glasses (tests) */
    idle: () => shell.idle(),
  }
}
export type RideRadar = ReturnType<typeof createRideRadar>
