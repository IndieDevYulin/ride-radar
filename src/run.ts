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
//   the corner    (0.4.0) the picture's lower left corner says what the data is and when it was answered, "LIVE
//                 5:45am", and once the answer is OLD how old it was at the picture's slot, "5:45am, 4 min old"
//                 (core/words.ts, cornerMark). It is part of the picture's name, so a new minute of age is a new picture.
//   a ring press  moves the pick, so it is another picture at once, in the same slot: the dots stay and only the ring
//                 moves, which is often one half only.
// The picture's name is all the shell sees of it (src/halves.ts): the app keeps the last few pictures itself.
//
// SAVED          the place by name, the replay by its start time, the pick by its trip, the view, the unit, the wearer's
//                radius and the pin: by the shell.
//
// RADIUS, PIN    (0.4.0) the radius is auto or a step the wearer chose; the centre is the wearer or a pinned place
//                (src/app.ts). Both are set on the phone page (circle(), pin() below) or in the glasses' own menu, and
//                both go to the source with the state (Where), which sizes and centres its requests by them.
//
// THE UNIT       feet and miles, or metres and kilometres (core/units.ts). It is changed on the phone page (unit()
//                below) or in the glasses' own menu, and every word and ring follows at the next look. The app's entry
//                in that menu says what a pick does now (src/app.ts, MENU), so it changes with the unit, and the kit's
//                shell then makes the page again with the new entry: the one time this app's page is rebuilt. Both
//                halves of the radar go again after it, because a page that is made again has empty image boxes.
import { page, type Page } from '../core/app.ts'
import type { Filter } from '../core/filter.ts'
import { toXY } from '../core/geo.ts'
import { nearbyRoutes, nearbyStations } from '../core/nearby.ts'
import { R_PX, radarScene, type Scene } from '../core/radar.ts'
import { LADDERS, type Unit } from '../core/units.ts'
import { cornerMark } from '../core/words.ts'
import { type Gesture, type LayerKey, type Layers, type LensTab, type State, SAVE_KEY, advance, back, choose, circleOf, filterTo, layersOf, lensTabOf, menuOf, menuPick, restore, ring, routeIndex, savedChoices, savedUnit, selectRoute, selectStation, setCircle, setLayers, setLensTab, setPin, setUnit, startAt, stationIndex, stuckLine, toSaved, toggleLayer, unitOf, watchedLine, withChoices, withFilter } from './app.ts'
import { type PairSend, type Pair, ticketBytes, twoHalves } from './halves.ts'
import { type Action, type View, WAKE_MS, createShell } from './kit/shell.ts'
import type { Host, MenuItem, Sleep } from './kit/transport.ts'
import { type LensText, BOTTOM, TOP, detailLayout, lensText, modalContent, modalLayout, noteText, radarLayout, routeDetailContent, routesListText, stationDetailContent, stationsListText } from './lens.ts'
import { type Rhythm, periodSec } from './pace.ts'
import { halves, paintRadar } from './paint.ts'
import { encodePng } from './png.ts'
import type { Pin, Sight, Source, Why } from './source.ts'

/** how many pictures the app keeps: the one on the lens, the one on its way, and a few a retry may still ask for */
const KEEP = 6
const EMPTY = 'empty'

/** What the phone page draws from. */
export interface Shown {
  state: State
  sight: Sight
  /** core's page at this moment, the one the lens's words come from (null while there is no answer): the phone page's
   *  radar, chips and list draw from it, so the two show the same rides in the same order */
  page: Page | null
  text: LensText
  /** the radar picture the lens should show now: 288 × 288 levels, 0 to 15 */
  levels: Uint8Array
  picture: string
  /** the words in the picture's lower left corner: "LIVE 5:45am", or once the answer is OLD "5:45am, 4 min old" */
  mark: string | null
  /** seconds between two pictures now, or null when there is nothing to draw */
  periodSec: number | null
  /** the app's entries in the glasses' own menu now */
  menu: MenuItem[]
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
  /** start at this place, this many seconds into its replay, whatever was saved (the address's ?place= and ?t=);
   *  `unit`: in this unit, whatever was saved (?unit=ft or ?unit=m). Without it the saved unit is kept. `filter`: show
   *  only these lines from the start (?filter=38,38R; a filter is never saved). `circle` and `pin`: this radius (a step,
   *  or null for auto) and this pin, whatever was saved (?radius=2, ?pin=37.78744,-122.40854,Geary/Powell) */
  open?: { place?: string; t?: number; unit?: Unit; filter?: string[]; circle?: number | null; pin?: Pin | null }
  /** the phone page. `glasses`: true when the glasses have taken the page, false when the phone page runs alone */
  ui: { show: (m: Shown) => void; note: (s: string) => void; glasses?: (on: boolean) => void; sent?: (r: PairSend) => void }
}

export function createRideRadar(d: Deps) {
  const places = d.source.places.map((p) => p.id)
  const firstPlace = d.open?.place && places.includes(d.open.place) ? d.open.place : (places[0] ?? 'here')
  const opened = d.open && (d.open.place != null || d.open.t != null)
  const asked = d.open?.filter?.length ? { kinds: [], lines: d.open.filter } : null
  const filtered = (s: State): State => (asked ? { ...s, core: withFilter(s.core, asked) } : s)
  const fresh = (now: number, unit?: Unit): State => asOpened(filtered(startAt(firstPlace, now - Math.max(0, d.open?.t ?? 0) * 1000, d.open?.unit ?? unit)))
  /** the address's radius and pin, over whatever was saved */
  const asOpened = (s: State): State => { let t = s; if (d.open?.circle !== undefined) t = setCircle(t, d.open.circle); if (d.open?.pin !== undefined) t = setPin(t, d.open.pin); return t }

  // ---------- the pictures the app keeps, by name ----------
  const pictures = new Map<string, { levels: Uint8Array; pair: Pair | null }>()
  function keepPicture(key: string, scene: () => Scene, mark: string | null, layers: Layers): Uint8Array {
    let p = pictures.get(key)
    if (p) pictures.delete(key); else p = { levels: paintRadar(scene(), mark, layers), pair: null }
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
  interface Look { state: State; sight: Sight; page: Page | null; layout: 'radar' | 'modal' | 'detail'; text: LensText; list?: string[]; listKey: string; key: string; scene: () => Scene; mark: string | null; layers: Layers; periodSec: number | null }
  function look(s: State, now: number): Look {
    const sight = d.source.sight(now, s), state = advance(s, sight), layers = layersOf(state)
    const layerTag = `${layers.vehicles ? 'v' : '-'}${layers.stops ? 's' : '-'}${layers.routes ? 'r' : '-'}`
    const p = sight.kind === 'answer' ? page(state.core, sight.place, sight.segs) : null
    const unit = unitOf(state), tab = lensTabOf(state)
    const period = p ? periodSec(d.rhythm, p.radiusM, took) : null
    const slot = sight.kind === 'answer' && p && period ? Math.max(sight.place.answeredAt, Math.floor(sight.t / period) * period) : 0
    const mark = sight.kind === 'answer' && p ? cornerMark(sight.place.source, sight.place.answeredAt, slot - sight.place.answeredAt, sight.place.zone) : d.source.mark
    // When browsing Stations list, highlight the focused station on the radar with the bold 10x10 stopMark square
    let focusStation: { short: string; lat: number; lon: number } | null = null
    let allStations: ReturnType<typeof nearbyStations> = []
    if (sight.kind === 'answer' && p && (tab === 'stations' || state.tabDetail)) {
      allStations = nearbyStations(sight.segs, sight.place.centre, p.radiusM, 40)
      if (tab === 'stations' && !state.tabDetail) {
        const filtered = state.stationLineFilter ? allStations.filter((st) => st.lines.includes(state.stationLineFilter!)) : allStations
        if (filtered.length > 0) focusStation = filtered[stationIndex(filtered, state)]!
      }
    }
    const key = sight.kind === 'answer' && p
      ? [sight.place.id, sight.lap, slot, p.radiusM, state.core.pick ?? '', ...(focusStation ? [`st:${focusStation.short}`] : []), ...(layerTag === 'vsr' ? [] : [layerTag]), mark ?? ''].join('|')
      : `${EMPTY}|${unit}`
    const scene = sight.kind === 'answer' && p
      ? () => {
        const sc = page({ ...state.core, t: slot }, sight.place, sight.segs).scene
        if (!focusStation) return sc
        const xy = toXY(focusStation, sight.place.centre), k = R_PX / p.radiusM
        const sx = sc.cx + xy.x * k, sy = sc.cy - xy.y * k
        return Math.hypot(sx - sc.cx, sy - sc.cy) <= sc.rPx ? { ...sc, stopMark: { x: sx, y: sy } } : sc
      }
      : () => radarScene([], { lat: 0, lon: 0 }, LADDERS[unit][0]!, null, 0, unit)
    if (state.modal) {
      const m = modalContent(state.modal.kind, { unit, circle: circleOf(state), layers })
      return {
        state, sight, page: p, layout: 'modal',
        text: { head: m.head, list: m.items.join('\n'), sub: '', hint: m.hint },
        list: m.items, listKey: JSON.stringify([state.modal.kind, m.items]),
        key, scene, mark, layers, periodSec: period,
      }
    }
    if (sight.kind !== 'answer' || !p) {
      return { state, sight, page: null, layout: 'radar', text: noteText(sight.kind === 'none' ? sight.lines : [], stuckLine(state, sight)), listKey: '', key, scene, mark, layers, periodSec: null }
    }
    if (state.tabDetail) {
      const det = state.tabDetail
      if (det.kind === 'route') {
        const routes = nearbyRoutes(sight.segs, p.inCircle, sight.place.centre, p.radiusM, 40)
        const route = routes.find((r) => r.name === det.id)
        const stopCount = allStations.filter((st) => st.lines.includes(det.id)).length
        const dc = routeDetailContent(route, det.id, stopCount, watchedLine(state) === det.id)
        return {
          state, sight, page: p, layout: 'detail',
          text: { head: dc.head, list: dc.items.join('\n'), sub: dc.info, hint: dc.hint },
          list: dc.items, listKey: JSON.stringify(['route', det.id, dc.items]),
          key, scene, mark, layers, periodSec: period,
        }
      }
      const st = allStations.find((x) => x.short === det.id)
      const dc = stationDetailContent(st, det.id, unit, state.pin?.name === det.id, det.notice)
      return {
        state, sight, page: p, layout: 'detail',
        text: { head: dc.head, list: dc.items.join('\n'), sub: dc.info, hint: dc.hint },
        list: dc.items, listKey: JSON.stringify(['station', det.id, dc.items]),
        key, scene, mark, layers, periodSec: period,
      }
    }
    if (tab === 'routes') {
      const routes = nearbyRoutes(sight.segs, p.inCircle, sight.place.centre, p.radiusM, 40)
      const text = routesListText(routes, routeIndex(routes, state), watchedLine(state), stuckLine(state, sight), sight.note)
      return { state, sight, page: p, layout: 'radar', text, listKey: '', key, scene, mark, layers, periodSec: period }
    }
    if (tab === 'stations') {
      const stations = state.stationLineFilter ? allStations.filter((st) => st.lines.includes(state.stationLineFilter!)) : allStations
      const text = stationsListText(stations, stationIndex(stations, state), unit, state.pin?.name ?? null, state.stationLineFilter ?? null, stuckLine(state, sight), sight.note)
      return { state, sight, page: p, layout: 'radar', text, listKey: '', key, scene, mark, layers, periodSec: period }
    }
    const text = lensText(p, sight.place, stuckLine(state, sight), sight.note, state.rideCta ?? 0)
    return { state, sight, page: p, layout: 'radar', text, listKey: '', key, scene, mark, layers, periodSec: period }
  }
  const viewOf = (l: Look): View => {
    if (l.layout === 'modal') return { layout: 'modal', text: { head: l.text.head, hint: l.text.hint }, list: l.list, listKey: l.listKey }
    if (l.layout === 'detail') return { layout: 'detail', text: { head: l.text.head, sub: l.text.sub, hint: l.text.hint }, list: l.list, listKey: l.listKey }
    return { layout: 'radar', text: { ...l.text }, picture: { key: l.key, file: l.key } }
  }

  let wrapped: ReturnType<typeof twoHalves> | null = null
  let shownAs = '', tickedAt = 0
  // Is the app on the lens? Only then may a live source ask for data. It is when the glasses have taken the page and
  // the host has not said the app exited. A hidden phone page does NOT pause live data: locking an iPhone in a pocket
  // fires visibilityState === 'hidden' while the app is still live on the glasses. ("background" says nothing either:
  // the host also sends it when its own menu closes.) A plain browser with no glasses is never "on the lens": a live
  // source asks nothing there.
  const lens = { glasses: false, exited: false }
  const onLens = () => d.source.onLens(lens.glasses && !lens.exited, lens.exited ? 'app exited' : !lens.glasses ? 'no glasses' : undefined)
  const shell = createShell<State>({
    layouts: { radar: radarLayout, modal: modalLayout, detail: detailLayout },
    // the first screen is the first page's own words: a recording is in the app, so nothing has to be waited for
    first: viewOf(look(fresh(d.now()), d.now())),
    saveKeys: [SAVE_KEY],
    start: () => fresh(d.now()),
    // the address's place and moment win over what was saved; the saved unit is kept unless the address names one too
    restore: (raw, now) => { const s = opened ? asOpened(withChoices(fresh(now, savedUnit(raw)), savedChoices(raw))) : asOpened(filtered(restore(raw, now, places, firstPlace))); return d.open?.unit ? setUnit(s, d.open.unit) : s },
    save: toSaved,
    gesture: (s, g, now, index) => { const sight = d.source.sight(now, s); return ring(advance(s, sight), sight, g as Gesture, index) },
    // double tap: closes modal, or from a ride's detail back to the list; on the radar null, and the shell asks for the system's exit dialog
    back: (s, now) => back(advance(s, d.source.sight(now, s))),
    tick: (s, now) => { const l = look(s, now), as = `${l.layout}\n${l.listKey}\n${l.key}\n${JSON.stringify(l.text)}`, changed = as !== shownAs; shownAs = as; return { state: l.state, changed } },
    // the lens has no word for a sleep: the age line is read from the wall clock, so it is true again at the first tick
    wake: (s) => s,
    view: (s, now) => { const l = look(s, now); if (l.layout === 'radar') keepPicture(l.key, l.scene, l.mark, l.layers); return viewOf(l) },
    // the glasses' own menu: the other unit, "Center on me" while a pin is set, and each radius that is not the present one
    menu: (s) => menuOf(s),
    menuPick: (s, id) => menuPick(s, id),
  }, {
    now: d.now, sleep: d.sleep,
    png: async (name) => ticketBytes(name),                        // the picture's name; src/halves.ts turns it into the two halves
    local: d.local,
    ui: { lens: () => show(), preview: () => {}, note: d.ui.note, sent: () => {}, glasses: (on) => { lens.glasses = on; onLens(); d.ui.glasses?.(on) } },
  })
  function show(): void {
    const now = d.now(), l = look(shell.state(), now)
    d.ui.show({ state: l.state, sight: l.sight, page: l.page, text: l.text, levels: keepPicture(l.key, l.scene, l.mark, l.layers), picture: l.key, mark: l.mark, periodSec: l.periodSec, menu: menuOf(l.state), now })
  }
  /** Let the source do what is due (a recording: nothing). When it has something new, the lens follows. */
  function due(why: Why): void {
    void d.source.step(d.now(), why, shell.state()).then((changed) => { if (changed) shell.update((s) => s) }, (e) => d.ui.note(`source: ${String(e).slice(0, 80)}`))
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
    action(a: Action, index?: number): void {
      if (a === 'foreground') wrapped?.forget()                   // what the two image boxes hold is not known any more
      if (a === 'exit') { lens.exited = true; onLens() }          // the shell stops there too, until a bridge attaches again
      shell.action(a, index)
      if (a === 'foreground') due('wake')
      else if (a === 'up' || a === 'down' || a === 'tap' || a === 'back') due('gesture')
    },
    /** The wearer picked the app's entry in the glasses' own menu (the kit's connect() calls this with the entry's id). */
    menu(id: number): void { shell.menu(id) },
    /** The phone page was hidden or shown. Locking the phone hides the web view without leaving the glasses, so live
     *  data stays active; on wake we still resend the picture halves and ask the source if a fresh answer is due. */
    visible(v: boolean): void {
      if (v) wrapped?.forget()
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
    place(id: string): void { if (places.includes(id)) shell.update((s) => startAt(id, d.now(), unitOf(s))) },
    /** The phone page's unit switch. The same choice is in the glasses' own menu. */
    unit(unit: Unit): void { shell.update((s) => setUnit(s, unit)) },
    /** The phone page's radius: a step of the ladder, or null for auto. The same choices are in the glasses' own menu.
     *  The source hears of it at once, so a wider box is asked as soon as the rhythm allows. */
    circle(step: number | null): void { shell.update((s) => setCircle(s, step)); due('gesture') },
    /** The phone page's pin: a place, or null to centre on the wearer again ("Center on me" is in the glasses' menu too). */
    pin(p: Pin | null): void { shell.update((s) => setPin(s, p)); due('gesture') },
    /** Toggle a radar layer (vehicles, stops, routes) from the phone page. The glasses follow at once. */
    toggleLayer(key: LayerKey): void { shell.update((s) => toggleLayer(s, key)) },
    /** Set radar layers directly. */
    layers(patch: Partial<Layers>): void { shell.update((s) => setLayers(s, patch)) },
    /** A touch on the phone page: pick a ride (view 'radar'), open it ('detail'), or let go (null). The lens follows. */
    pick(tripId: string | null, view?: 'radar' | 'detail'): void { shell.update((s) => { const sight = d.source.sight(d.now(), s); return choose(advance(s, sight), sight, tripId, view) }) },
    /** A chip on the phone page: only these lines, on the phone and on the lens (null: every ride). */
    filter(f: Filter | null): void { shell.update((s) => { const sight = d.source.sight(d.now(), s); return filterTo(advance(s, sight), sight, f) }) },
    /** Switch active view tab (rides, routes, stations) and optional station line filter (two-way synced with glasses). */
    tab(t: LensTab, stationLineFilter: string | null = null): void { shell.update((s) => setLensTab(s, t, stationLineFilter)) },
    /** Select or clear the active route on the Routes view (two-way synced with glasses). */
    pickRoute(line: string | null): void { shell.update((s) => selectRoute(s, line)) },
    /** Select or clear the active station on the Stations view (two-way synced with glasses). */
    pickStation(short: string | null): void { shell.update((s) => selectStation(s, short)) },
    state: () => shell.state(),
    /** how long the latest pictures took to send, newest last (the pace reads the last five) */
    took: () => [...took],
    /** resolves when nothing is on its way to the glasses (tests) */
    idle: () => shell.idle(),
  }
}
export type RideRadar = ReturnType<typeof createRideRadar>
