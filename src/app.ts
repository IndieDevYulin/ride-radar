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
// the line under the list says so, in two wordings that take turns, so that a second press is answered too.
//
// The unit (feet and miles, or metres and kilometres) is part of the radar's state (core.unit): it decides how a distance
// is written and which radii the circle may take. It is changed from outside the ring: by a pick in the glasses' own
// menu (MENU, menuOf, menuPick) or on the phone page (setUnit), and it is saved.
//
// The radius (0.4.0): chosen by what is near ("auto", the default: core/radar.ts, nextRadius), or one the wearer chose,
// a step of the unit's ladder (State.circle: 1,500 ft, 3,000 ft, 1 mi, 2 mi, 4 mi; 500 m to 8 km). Set via a single
// "Radius: <current>" entry in the glasses' own menu — which opens an in-app lens picker (State.radiusPick) where the
// ring scrolls Auto + the 5 steps, tap sets and double tap cancels — or on the phone page, and saved.
//
// The centre (0.4.0): the wearer, as the phone says (the default), or a place pinned on the phone page (State.pin): a
// stop of the answer, or where the wearer stood when pinning. A live source then asks the phone nothing (src/live.ts).
// The glasses' menu has "Center on me" while a pin is set. The pin is saved, on the phone only.
//
// The phone page reaches the same state: a touch on a ride picks it or opens it (choose), and a chip shows only some
// lines (filterTo). The filter governs the lens too, so the lens can say "5 of 13 shown". It is not saved: a restart
// shows every ride again, so a filter set once and forgotten never hides a ride for good.
import { page, press, select, setFilter, start as coreStart, tick as coreTick, type Page, type State as Core } from '../core/app.ts'
import { cleanFilter, type Filter } from '../core/filter.ts'
import { nearbyRoutes, nearbyStations } from '../core/nearby.ts'
import { NEAR } from '../core/words.ts'
import { fmtRange, LADDERS, type Unit } from '../core/units.ts'
import { UNIT } from './config.ts'
import type { Pin, Sight, Where } from './source.ts'

export type Gesture = 'up' | 'down' | 'tap'
export interface Layers { vehicles: boolean; stops: boolean; routes: boolean }
export type LayerKey = keyof Layers
export const ALL_LAYERS: Layers = { vehicles: true, stops: true, routes: true }
export const LAYER_KEYS: readonly LayerKey[] = ['vehicles', 'stops', 'routes']
export type LensTab = 'rides' | 'routes' | 'stations'
export type ModalKind = 'radius' | 'layers'
export interface ModalState { kind: ModalKind; cursor: number }
export interface TabDetailState { kind: 'route' | 'station'; id: string; cta: number; notice?: string }
export interface State extends Where {
  /** the radar: its clock, radius, pick and view (core/app.ts) */
  core: Core
  /** which run of a replay the core state belongs to */
  lap: number
  /** set by a gesture that could change nothing: which dead end, and which of its two wordings */
  stuck: { why: 'empty' | 'one' | 'nodata'; turn: 0 | 1 } | null
  /** the wearer's radius, a step of the unit's ladder (0.4.0). Absent: auto */
  circle?: number
  /** which radar layers are drawn (vehicles, stops, routes). Absent: all on */
  layers?: Layers
  /** active lens view tab (rides, routes, stations). Absent: rides. Never persisted. */
  lensTab?: LensTab
  /** cursor index in the Routes or Stations list view. Never persisted. */
  tabCursor?: number
  /** active/expanded route name (two-way synced between lens and mobile). Never persisted. */
  pickedRoute?: string | null
  /** active/expanded station short name (two-way synced between lens and mobile). Never persisted. */
  pickedStation?: string | null
  /** open Route or Station detail view. Never persisted. */
  tabDetail?: TabDetailState
  /** route filter active on the Stations view (two-way synced between lens and mobile). */
  stationLineFilter?: string | null
  /** ride detail CTA cursor (0 = Watch/Unwatch, 1 = Back). Never persisted. */
  rideCta?: number
  /** station requested from G2 "Walk on phone" CTA so phone opens Stations tab with it expanded. */
  phoneFocusStation?: { short: string; seq: number }
  /** open full-width modal overlay (radius, layers). Never persisted. */
  modal?: ModalState
}
type Answer = Extract<Sight, { kind: 'answer' }>

export const SAVE_KEY = 'rideradar.state.v1'
const blank = (t: number, unit: Unit): Core => ({ t, radius: null, pick: null, view: 'radar', unit })

/** A fresh start at a place: its replay begins at `startedAt`. `unit`: the wearer's choice, or the app's (config.ts). */
export const startAt = (place: string, startedAt: number, unit: Unit = UNIT): State => ({ place, startedAt, core: blank(0, unit), lap: -1, stuck: null })

// ---------- the unit ----------

export const unitOf = (s: State): Unit => s.core.unit ?? UNIT
/** Another unit. The circle's radius is chosen afresh at the next look, from the radii of that unit (a ring is a round
 *  number in the unit it is labelled in); the pick stays if its ride is still inside. The same unit again: nothing. */
export const setUnit = (s: State, unit: Unit): State => (unitOf(s) === unit ? s : { ...s, core: { ...s.core, unit, radius: null }, stuck: null })

// ---------- the radius ----------

/** how many radii the wearer may choose: the steps of each unit's ladder */
export const STEPS = LADDERS.m.length
/** how many options are in the in-app radius picker: auto plus each ladder step */
export const RADIUS_OPTIONS = STEPS + 1
/** The wearer's radius: a step of the ladder, or null for "auto" (chosen by what is near). */
export const circleOf = (s: State): number | null => (s.circle != null && Number.isInteger(s.circle) && s.circle >= 0 && s.circle < STEPS ? s.circle : null)
/** Open a full-width modal overlay. */
export const openModal = (s: State, kind: ModalKind, cursor = 0): State => ({ ...s, modal: { kind, cursor }, stuck: null })
/** Close any open modal overlay. */
export const closeModal = (s: State): State => { if (!s.modal) return s; const { modal: _m, ...rest } = s; return { ...rest, stuck: null } }
/** Radius choices in current-first order so native ListBox index 0 lands on the active radius. */
export function radiusChoices(current: number | null): (number | null)[] {
  const all: (number | null)[] = [null, ...Array.from({ length: STEPS }, (_, i) => i)]
  return [current, ...all.filter((c) => c !== current)]
}
/** Open the in-app radius modal focused on index 0 (the current radius choice). */
export const openRadiusPicker = (s: State): State => openModal(s, 'radius', 0)
/** Another radius (null: auto). The circle takes it at the next look; a pick outside it is let go there. Closes an open modal. */
export function setCircle(s: State, step: number | null): State {
  const c = step != null && Number.isInteger(step) && step >= 0 && step < STEPS ? step : null
  if (c === circleOf(s) && !s.modal) return s
  const { circle: _old, modal: _m, ...rest } = s
  if (c === circleOf(s)) return { ...rest, ...(c != null ? { circle: c } : {}), stuck: null }
  const { fixed: _f, ...core } = s.core
  return { ...rest, ...(c != null ? { circle: c } : {}), core: { ...core, ...(c != null ? { fixed: c } : {}), radius: null }, stuck: null }
}
/** a radius choice in words, in the unit on the lens: "auto", "1,500 ft", "1 mi", "500 m", "8 km" */
export const circleName = (step: number | null, unit: Unit): string => (step == null ? 'auto' : fmtRange(LADDERS[unit][step]!, unit))

// ---------- the centre ----------

/** Pin the radar to a place (null: back to the wearer). The circle is chosen afresh around it, and the pick let go. */
export function setPin(s: State, pin: Pin | null): State {
  const p = cleanPin(pin)
  if (JSON.stringify(p) === JSON.stringify(s.pin ?? null) && !s.modal) return s
  const { pin: _old, modal: _m, ...rest } = s
  if (JSON.stringify(p) === JSON.stringify(s.pin ?? null)) return { ...rest, ...(p ? { pin: p } : {}), stuck: null }
  return { ...rest, ...(p ? { pin: p } : {}), core: { ...s.core, radius: null, pick: null, view: 'radar' }, stuck: null }
}
/** A pin as it may be kept: a name of at most 40 characters and a position on the Earth, to 5 decimals; else null. */
export function cleanPin(p: unknown): Pin | null {
  if (!p || typeof p !== 'object') return null
  const { name, lat, lon } = p as { name?: unknown; lat?: unknown; lon?: unknown }
  if (typeof name !== 'string' || !name.trim() || typeof lat !== 'number' || typeof lon !== 'number') return null
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null
  return { name: name.trim().slice(0, 40), lat: +lat.toFixed(5), lon: +lon.toFixed(5) }
}

// ---------- the layers ----------

export const layersOf = (s: State): Layers => ({
  vehicles: s.layers?.vehicles !== false,
  stops: s.layers?.stops !== false,
  routes: s.layers?.routes !== false,
})
export function cleanLayers(v: unknown): Layers {
  if (!v || typeof v !== 'object') return { ...ALL_LAYERS }
  const o = v as Partial<Record<LayerKey, unknown>>
  return {
    vehicles: typeof o.vehicles === 'boolean' ? o.vehicles : true,
    stops: typeof o.stops === 'boolean' ? o.stops : true,
    routes: typeof o.routes === 'boolean' ? o.routes : true,
  }
}
export function setLayers(s: State, patch: Partial<Layers>): State {
  const cur = layersOf(s), next: Layers = { ...cur, ...patch }
  if (next.vehicles === cur.vehicles && next.stops === cur.stops && next.routes === cur.routes) return s
  return { ...s, layers: next, stuck: null }
}
export const toggleLayer = (s: State, key: LayerKey): State => setLayers(s, { [key]: !layersOf(s)[key] })
export const openLayersPicker = (s: State): State => openModal(s, 'layers', 0)
export function layersLabel(l: Layers): string {
  const n = Number(l.vehicles) + Number(l.stops) + Number(l.routes)
  return n === 3 ? 'Layers: all' : n === 0 ? 'Layers: off' : `Layers: ${n} of 3`
}
/** The watched route name when a single line filter is active, else null. */
export const watchedLine = (s: State): string | null => (s.core.filter?.lines.length === 1 ? s.core.filter.lines[0]! : null)

/** Active lens view tab (default 'rides'). */
export const lensTabOf = (s: State): LensTab => s.lensTab ?? 'rides'
/** Resolve the active index in a list of routes, preferring `pickedRoute` when present. */
export function routeIndex(routes: readonly { name: string }[], s: State): number {
  if (routes.length === 0) return 0
  if (s.pickedRoute) { const i = routes.findIndex((r) => r.name === s.pickedRoute); if (i >= 0) return i }
  return (((s.tabCursor ?? 0) % routes.length) + routes.length) % routes.length
}
/** Resolve the active index in a list of stations, preferring `pickedStation` when present. */
export function stationIndex(stations: readonly { short: string }[], s: State): number {
  if (stations.length === 0) return 0
  if (s.pickedStation) { const i = stations.findIndex((st) => st.short === s.pickedStation); if (i >= 0) return i }
  return (((s.tabCursor ?? 0) % stations.length) + stations.length) % stations.length
}
/** Switch lens view tab (closes any open modal or detail; two-way synced with mobile). */
export function setLensTab(s: State, tab: LensTab, stationLineFilter: string | null = null): State {
  const { modal: _m, tabDetail: _d, rideCta: _r, ...rest } = s
  const core = tab === 'rides' ? s.core : { ...s.core, view: 'radar' as const }
  const nextFilter = tab === 'stations' ? stationLineFilter : null
  const keepStation = tab === 'stations' && nextFilter === (s.stationLineFilter ?? null) ? s.pickedStation : null
  return {
    ...rest, core, lensTab: tab, tabCursor: 0,
    pickedRoute: tab === 'routes' ? (s.pickedRoute ?? null) : null,
    pickedStation: keepStation ?? null,
    stationLineFilter: nextFilter, stuck: null,
  }
}
/** Select or clear the active route (from mobile Routes tab; two-way synced with lens). */
export function selectRoute(s: State, line: string | null): State {
  const { modal: _m, tabDetail: _d, rideCta: _r, ...rest } = s
  return { ...rest, lensTab: 'routes', pickedRoute: line, stuck: null }
}
/** Select or clear the active station (from mobile Stations tab; two-way synced with lens). */
export function selectStation(s: State, short: string | null): State {
  const { modal: _m, tabDetail: _d, rideCta: _r, ...rest } = s
  return { ...rest, lensTab: 'stations', pickedStation: short, stuck: null }
}

// ---------- the glasses' own menu ----------

/** The app's entries in the glasses' own menu (6 normally, max 8 of 10 SDK slots). All names stay <= 20 characters. */
export const MENU = {
  toMetres: { id: 1, name: 'Units: use meters' },
  toFeet: { id: 2, name: 'Units: use feet' },
  me: { id: 3, name: 'Center on me' },
  radius: 4,
  layers: 5,
  routes: { id: 6, name: 'Routes' },
  stations: { id: 7, name: 'Stations' },
  unwatch: { id: 8, name: 'Stop watching' },
  rides: { id: 9, name: 'Rides' },
} as const
export function menuOf(s: State): { id: number; name: string }[] {
  const unit = unitOf(s), tab = lensTabOf(s)
  const out: { id: number; name: string }[] = [
    { id: MENU.rides.id, name: tab === 'rides' ? 'Rides (now)' : 'Rides' },
    { id: MENU.routes.id, name: tab === 'routes' ? 'Routes (now)' : 'Routes' },
    { id: MENU.stations.id, name: tab === 'stations' ? 'Stations (now)' : 'Stations' },
    { id: MENU.radius, name: `Radius: ${circleName(circleOf(s), unit)}` },
    { id: MENU.layers, name: layersLabel(layersOf(s)) },
    unit === 'ft' ? MENU.toMetres : MENU.toFeet,
  ]
  if (s.core.filter?.lines.length) out.push(MENU.unwatch)
  if (s.pin) out.push(MENU.me)
  return out
}
/** A pick in that menu. An id the app never gave changes nothing. */
export function menuPick(s: State, id: number): State {
  if (id === MENU.toMetres.id) return setUnit(s, 'm')
  if (id === MENU.toFeet.id) return setUnit(s, 'ft')
  if (id === MENU.me.id) return setPin(s, null)
  if (id === MENU.radius) return openRadiusPicker(s)
  if (id === MENU.layers) return openLayersPicker(s)
  if (id === MENU.rides.id) return setLensTab(s, 'rides')
  if (id === MENU.routes.id) return setLensTab(s, 'routes')
  if (id === MENU.stations.id) return setLensTab(s, 'stations')
  if (id === MENU.unwatch.id) return s.core.filter?.lines.length ? { ...closeModal(s), core: withFilter(s.core, null), stuck: null } : s
  return s
}

/** The state at the sight's moment: the clock moves, the radius is re-chosen, a pick that left the circle is let go.
 *  A new lap of a replay (or another place) chooses the radius afresh, as a first look would. */
export function advance(s: State, sight: Sight): State {
  if (sight.kind !== 'answer') return s
  const fresh = s.lap !== sight.lap || s.core.radius == null
  const c = circleOf(s)
  const from: Core = fresh ? { ...coreStart(sight.place, unitOf(s)), pick: s.core.pick, view: s.core.view, ...(s.core.filter ? { filter: s.core.filter } : {}), ...(c != null ? { fixed: c } : {}) } : s.core
  return { ...s, lap: sight.lap, core: coreTick(from, sight.place, sight.segs, sight.t) }
}
const look = (s: State, a: Answer): Page => page(s.core, a.place, a.segs)

/** A ring gesture. `s` must be at the sight's moment (advance). `index`: 0-based selected index from a native ListBox event. */
export function ring(s: State, sight: Sight, g: Gesture, index?: number): State {
  if (s.modal) {
    const { kind, cursor } = s.modal
    if (kind === 'radius') {
      const choices = radiusChoices(circleOf(s))
      const n = choices.length, cur = index != null && index >= 0 && index < n ? index : ((cursor % n) + n) % n
      if (g === 'down') return { ...s, modal: { kind, cursor: index != null ? cur : (cur + 1) % n }, stuck: null }
      if (g === 'up') return { ...s, modal: { kind, cursor: index != null ? cur : (cur + n - 1) % n }, stuck: null }
      return setCircle(s, choices[cur] ?? null)
    }
    if (kind === 'layers') {
      const n = LAYER_KEYS.length, cur = index != null && index >= 0 && index < n ? index : ((cursor % n) + n) % n
      if (g === 'down') return { ...s, modal: { kind, cursor: index != null ? cur : (cur + 1) % n }, stuck: null }
      if (g === 'up') return { ...s, modal: { kind, cursor: index != null ? cur : (cur + n - 1) % n }, stuck: null }
      return toggleLayer({ ...s, modal: { kind, cursor: cur } }, LAYER_KEYS[cur]!)
    }
  }
  if (sight.kind !== 'answer') return { ...s, stuck: { why: 'nodata', turn: s.stuck?.why === 'nodata' && s.stuck.turn === 0 ? 1 : 0 } }
  const before = look(s, sight), tab = lensTabOf(s)
  // ---- Route detail or Station detail view (full-width detailLayout with 2 native ListBox CTAs)
  if (s.tabDetail) {
    const det = s.tabDetail, n = 2
    const cur = index != null && index >= 0 && index < n ? index : ((det.cta % n) + n) % n
    if (g === 'down') return { ...s, tabDetail: { ...det, cta: index != null ? cur : (cur + 1) % n }, stuck: null }
    if (g === 'up') return { ...s, tabDetail: { ...det, cta: index != null ? cur : (cur + n - 1) % n }, stuck: null }
    if (det.kind === 'route') {
      if (cur === 0) {
        const watching = watchedLine(s) === det.id
        return filterTo(s, sight, watching ? null : { kinds: [], lines: [det.id] })
      }
      return setLensTab(s, 'stations', det.id)
    }
    // det.kind === 'station'
    const stations = nearbyStations(sight.segs, sight.place.centre, before.radiusM, 40)
    const st = stations.find((x) => x.short === det.id)
    if (cur === 0) {
      if (s.pin?.name === det.id) return setPin(s, null)
      return st ? setPin(s, { name: st.short, lat: st.lat, lon: st.lon }) : s
    }
    const seq = (s.phoneFocusStation?.seq ?? 0) + 1
    return { ...s, pickedStation: det.id, tabDetail: { ...det, cta: cur, notice: 'Operate on phone' }, phoneFocusStation: { short: det.id, seq }, stuck: null }
  }
  // ---- Routes list view
  if (tab === 'routes') {
    const routes = nearbyRoutes(sight.segs, before.inCircle, sight.place.centre, before.radiusM, 40)
    if (routes.length === 0) return { ...s, stuck: { why: 'empty', turn: s.stuck?.why === 'empty' && s.stuck.turn === 0 ? 1 : 0 } }
    const n = routes.length, cur = routeIndex(routes, s)
    if (g === 'down') { const next = (cur + 1) % n; return { ...s, tabCursor: next, pickedRoute: routes[next]!.name, stuck: null } }
    if (g === 'up') { const next = (cur + n - 1) % n; return { ...s, tabCursor: next, pickedRoute: routes[next]!.name, stuck: null } }
    return { ...s, tabCursor: cur, pickedRoute: routes[cur]!.name, tabDetail: { kind: 'route', id: routes[cur]!.name, cta: 0 }, stuck: null }
  }
  // ---- Stations list view
  if (tab === 'stations') {
    const all = nearbyStations(sight.segs, sight.place.centre, before.radiusM, 40)
    const stations = s.stationLineFilter ? all.filter((st) => st.lines.includes(s.stationLineFilter!)) : all
    if (stations.length === 0) return { ...s, stuck: { why: 'empty', turn: s.stuck?.why === 'empty' && s.stuck.turn === 0 ? 1 : 0 } }
    const n = stations.length, cur = stationIndex(stations, s)
    if (g === 'down') { const next = (cur + 1) % n; return { ...s, tabCursor: next, pickedStation: stations[next]!.short, stuck: null } }
    if (g === 'up') { const next = (cur + n - 1) % n; return { ...s, tabCursor: next, pickedStation: stations[next]!.short, stuck: null } }
    return { ...s, tabCursor: cur, pickedStation: stations[cur]!.short, tabDetail: { kind: 'station', id: stations[cur]!.short, cta: 0 }, stuck: null }
  }
  // ---- Rides view (list + detail with Watch / Back CTA)
  const rows = before.rows, i = before.picked ? rows.indexOf(before.picked) : -1
  const dead = (why: 'empty' | 'one'): State => ({ ...s, core: press(s.core, sight.place, sight.segs, g), stuck: { why, turn: s.stuck?.why === why && s.stuck.turn === 0 ? 1 : 0 } })
  if (rows.length === 0) return dead('empty')        // (core closes a detail page whose ride has gone)
  if (s.core.view === 'detail' && before.picked) {
    const cta = s.rideCta ?? 0
    if (g === 'down' || g === 'up') return { ...s, rideCta: cta === 0 ? 1 : 0, stuck: null }
    // tap on Ride Detail CTA: 0 = Watch/Unwatch line, 1 = Back to list
    if (cta === 0) {
      const line = before.picked.name, watching = watchedLine(s) === line
      return filterTo(s, sight, watching ? null : { kinds: [], lines: [line] })
    }
    return { ...s, core: { ...s.core, view: 'radar' }, rideCta: 0, stuck: null }
  }
  let core = press(s.core, sight.place, sight.segs, g)
  if (core.pick === s.core.pick && core.view === s.core.view) {
    core = { ...core, pick: g === 'down' && i === rows.length - 1 ? null : g === 'up' && i === -1 ? rows[rows.length - 1]!.tripId : core.pick }
  }
  return { ...s, core, ...(core.view === 'detail' ? { rideCta: 0 } : {}), stuck: null }
}

// ---------- the phone page ----------

/** A touch on the phone page: pick a ride (on the radar, or open in its detail), or let go (null). `s` must be at the
 *  sight's moment (advance). A ride that is not in view changes nothing. */
export function choose(s: State, sight: Sight, tripId: string | null, view?: Core['view']): State {
  if (sight.kind !== 'answer') return s
  const core = select(s.core, sight.place, sight.segs, tripId, view)
  return core === s.core ? s : { ...s, core, stuck: null }
}
/** A chip on the phone page: show only these lines (null: every ride). A pick the filter hides is let go. */
export function filterTo(s: State, sight: Sight, f: Filter | null): State {
  if (sight.kind !== 'answer') return { ...s, core: withFilter(s.core, f) }
  return { ...s, core: setFilter(s.core, sight.place, sight.segs, f), stuck: null }
}
/** a filter set where no ride is known yet (the address's ?filter=, at the start) */
export const withFilter = (core: Core, f: Filter | null): Core => { const { filter: _old, ...rest } = core, c = cleanFilter(f); return c ? { ...rest, filter: c } : rest }

/** Double tap: closes modal, or closes route/station/ride detail, or clears station filter, or returns to Rides, or null at root. */
export function back(s: State): State | null {
  if (s.modal) return closeModal(s)
  if (s.tabDetail) { const { tabDetail: _d, ...rest } = s; return { ...rest, stuck: null } }
  if (lensTabOf(s) === 'stations' && s.stationLineFilter) return { ...s, stationLineFilter: null, tabCursor: 0, pickedStation: null, stuck: null }
  if (lensTabOf(s) !== 'rides') return setLensTab(s, 'rides')
  return s.core.view === 'detail' ? { ...s, core: { ...s.core, view: 'radar' }, rideCta: 0, stuck: null } : null
}

/** The hint line's words for a gesture that could change nothing, or null when the dead end is over. */
export function stuckLine(s: State, sight: Sight): string | null {
  if (!s.stuck) return null
  if (s.stuck.why === 'nodata') return sight.kind === 'answer' ? null : ['Ring seen. No data yet.', 'No data yet. Ring seen.'][s.stuck.turn]!
  if (sight.kind !== 'answer') return null
  const rows = look(s, sight).rows
  const near = NEAR[sight.place.pinned ? 'pin' : 'you']
  if (s.stuck.why === 'empty') return rows.length === 0 ? ['No ride to pick yet', `Still no ride ${near}`][s.stuck.turn]! : null
  return rows.length === 1 && s.core.view === 'detail' ? [`The only ride ${near}`, `No other ride ${near}`][s.stuck.turn]! : null
}

// ---------- saved ----------
// By name and by start time (KIT.md, rule 4): the place by its id, the replay by the moment it began, the pick by its
// trip, the unit by its name; from 0.4.0 the wearer's radius by its step ("auto" when none) and the pin by its name and
// position. The radius the circle has now is not saved: it is chosen afresh, as at a first look.

export const toSaved = (s: State): string => JSON.stringify({ v: 1, place: s.place, startedAt: s.startedAt, pick: s.core.pick, view: s.core.view, unit: unitOf(s), circle: circleOf(s) ?? 'auto', layers: layersOf(s), ...(s.pin ? { pin: s.pin } : {}) })

/** The wearer's radius, pin and layers in a saved string, whatever else is in it (older saved states: auto, no pin, all layers on). */
export function savedChoices(raw: string | null): { circle: number | null; pin: Pin | null; layers: Layers } {
  try {
    const j = JSON.parse(raw ?? 'null') as { circle?: unknown; pin?: unknown; layers?: unknown } | null
    const c = typeof j?.circle === 'number' && Number.isInteger(j.circle) && j.circle >= 0 && j.circle < STEPS ? j.circle : null
    return { circle: c, pin: cleanPin(j?.pin), layers: cleanLayers(j?.layers) }
  } catch { return { circle: null, pin: null, layers: { ...ALL_LAYERS } } }
}
/** A state with the wearer's saved radius, pin and layers, its pick and view kept (setPin would let the pick go). */
export function withChoices(s: State, c: { circle: number | null; pin: Pin | null; layers?: Layers }): State {
  const { circle: _c, pin: _p, layers: _l, ...rest } = s, { fixed: _f, ...core } = s.core
  const layers = c.layers ? cleanLayers(c.layers) : undefined
  const customLayers = layers && (!layers.vehicles || !layers.stops || !layers.routes)
  return { ...rest, ...(c.circle != null ? { circle: c.circle } : {}), ...(c.pin ? { pin: c.pin } : {}), ...(customLayers ? { layers } : {}), core: { ...core, ...(c.circle != null ? { fixed: c.circle } : {}) } }
}

/** The unit in a saved string, whatever else is in it; the app's own choice when there is none (a state saved by 0.1.0,
 *  nothing saved, something broken). */
export function savedUnit(raw: string | null): Unit {
  try { const u = (JSON.parse(raw ?? 'null') as { unit?: unknown } | null)?.unit; return u === 'ft' || u === 'm' ? u : UNIT } catch { return UNIT }
}

/** A saved string back into a state. Anything missing, broken or from another version gives a fresh start at the first
 *  place; a place that is not known gives the first place; a start time in the future gives now. The unit is kept
 *  whenever the string names one, whatever else is wrong with it. Never throws. */
export function restore(raw: string | null, now: number, places: string[], first = places[0] ?? 'here'): State {
  return withChoices(restored(raw, now, places, first), savedChoices(raw))
}
function restored(raw: string | null, now: number, places: string[], first: string): State {
  const unit = savedUnit(raw)
  try {
    const j = JSON.parse(raw ?? 'null') as { v?: unknown; place?: unknown; startedAt?: unknown; pick?: unknown; view?: unknown } | null
    if (!j || typeof j !== 'object' || j.v !== 1) return startAt(first, now, unit)
    const known = typeof j.place === 'string' && (places.length === 0 || places.includes(j.place))
    if (!known) return startAt(first, now, unit)
    const startedAt = typeof j.startedAt === 'number' && Number.isFinite(j.startedAt) && j.startedAt <= now ? j.startedAt : now
    const s = startAt(j.place as string, startedAt, unit)
    return { ...s, core: { ...s.core, pick: typeof j.pick === 'string' ? j.pick : null, view: j.view === 'detail' && typeof j.pick === 'string' ? 'detail' : 'radar' } }
  } catch { return startAt(first, now, unit) }
}
