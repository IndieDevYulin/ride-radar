// phone — the app's phone page: the phone's own view of the rides near you, beside the glasses, not a copy of the lens.
//   top       the place, the source's mark (LIVE, or RECORDED), the clock time of the answer, whether glasses took the
//             page, and the settings button. Over the list, the source's note while it has one ("No update. Retry 12:31pm")
//   radar     the lens's scene, larger: touch a ride (or its name) to pick it, touch it again to let go
//   chips     "All" and one chip for each line in view: show only those lines, here and on the glasses
//   list      every row, in the lens's order (coming to you first, passed last): touch a row to open it (its next stops
//             with their clock times, and where it is), touch it again to close it
//   settings  units, the radius (auto or a step of the ladder), the centre (a live source only: you, or a pin on a stop
//             of the answer or where you stand), the recorded places (a live source has none, and the section is
//             hidden), about the data, how to test, sources, your data, status for testing
// A pick, an opened ride or a filter set here is the app's one state, so the glasses follow at once; a ring press there
// shows here. Dark only. It draws from one value (Shown, src/run.ts) and reports touches; it decides nothing. No
// outside links: inside the Even app a tapped link would take the app's own page away. The page's fixed words are in
// index.html.
import type { Page } from '../core/app.ts'
import { toggleLine, type Filter } from '../core/filter.ts'
import type { LatLon } from '../core/geo.ts'
import { nearbyRoutes, nearbyStations, type NearbyStation } from '../core/nearby.ts'
import type { Unit } from '../core/units.ts'
import { clockOf, placeName } from '../core/words.ts'
import { circleName, circleOf, LAYER_KEYS, layersOf, lensTabOf, STEPS, unitOf, watchedLine, type LayerKey, type LensTab } from './app.ts'
import { CROSSHAIR_ICON, MAPS_KEY, chipsHtml, countHtml, drawRadar, emptyHtml, esc, oldHtml, pinHere, rideAt, routesHtml, rowHtml, rowOf, spaced, stationsHtml, stopsOf, type ActiveStation, type MapsApp } from './companion.ts'
import type { PairSend } from './halves.ts'
import { EV_ICONS } from './kit/ui.ts'
import type { Shown } from './run.ts'
import type { Pin, Source } from './source.ts'

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const stamp = () => new Date().toTimeString().slice(0, 8)
/** the day a recording was made, in the time of the place it was made in (both are in California). The clock time
 *  of its answer is in the top line ("as of 11:52am") */
const recordedOn = (sec: number) => new Date(sec * 1000).toLocaleDateString('en-US', { timeZone: 'America/Los_Angeles', year: 'numeric', month: 'long', day: 'numeric' })
const RADAR_PX = 300

/** the two choices of the unit switch, in the order they stand on the page */
export const UNITS: { unit: Unit; name: string }[] = [{ unit: 'ft', name: 'Feet and miles' }, { unit: 'm', name: 'Meters and kilometers' }]

export interface PhoneActs {
  place: (id: string) => void
  unit: (unit: Unit) => void
  /** pick a ride ('radar'), open it ('detail'), or let go (null) */
  pick: (tripId: string | null, view?: 'radar' | 'detail') => void
  filter: (f: Filter | null) => void
  /** the radius: a step of the ladder, or null for auto */
  circle: (step: number | null) => void
  /** pin the radar to a place, or null to centre on the wearer again */
  pin: (p: Pin | null) => void
  /** toggle a radar layer (vehicles, stops, routes) */
  toggleLayer: (key: LayerKey) => void
  /** switch active view tab (rides, routes, stations) and optional station line filter */
  tab: (next: LensTab, stationLineFilter?: string | null) => void
  /** select or clear the active route on the Routes tab */
  pickRoute: (line: string | null) => void
  /** select or clear the active station on the Stations tab */
  pickStation: (short: string | null) => void
}

export function mountPhone(places: Source['places'], mark: string | null, act: PhoneActs, pinnable = false) {
  let last: Page | null = null, zone: string | undefined, pick: string | null = null, view: 'radar' | 'detail' = 'radar', filter: Filter | null = null

  // ---- top bar and sheet pixel-stepped icons from kit/ui.ts
  $('gear').innerHTML = EV_ICONS.settings
  const closeBtn = document.querySelector<HTMLButtonElement>('#sheet-settings [data-close]')
  if (closeBtn) closeBtn.innerHTML = EV_ICONS.close

  // ---- settings: the place picker and the unit switch, built once, so a touch is never lost to a redraw
  const placeButtons = new Map<string, HTMLButtonElement>()
  $('where').hidden = places.length === 0
  const markChip = $('p-mark'); markChip.textContent = mark ?? 'LIVE'; markChip.classList.toggle('amber', mark === 'RECORDED'); markChip.classList.toggle('live', mark !== 'RECORDED')
  for (const p of places) {
    const b = document.createElement('button'), body = document.createElement('span'), name = document.createElement('span'), note = document.createElement('span')
    b.type = 'button'; b.className = 'ev-row'; body.className = 'ev-row-body'
    name.className = 'ev-row-title name'; name.textContent = p.name
    note.className = 'ev-row-sub small'; note.textContent = `${p.note} Recorded ${recordedOn(p.recordedAt)}.`
    body.append(name, note); b.append(body); b.onclick = () => { act.place(p.id); open(false) }
    $('places').append(b); placeButtons.set(p.id, b)
  }
  const unitButtons = new Map<Unit, HTMLButtonElement>()
  for (const u of UNITS) {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = u.name; b.onclick = () => act.unit(u.unit)
    $('units').append(b); unitButtons.set(u.unit, b)
  }
  // ---- the radius: auto, then each step of the ladder, named in the unit in use
  const radiusButtons: HTMLButtonElement[] = []
  for (let i = -1; i < STEPS; i++) {
    const b = document.createElement('button'), step = i < 0 ? null : i; b.type = 'button'; b.onclick = () => act.circle(step)
    $('radii').append(b); radiusButtons.push(b)
  }
  // ---- the radar layers: Vehicles, Stops, Routes (Even rounded-rectangle .ev-switch rows)
  const layerNames: Record<LayerKey, string> = { vehicles: 'Vehicles', stops: 'Stops', routes: 'Routes' }
  const layerSwitches = new Map<LayerKey, { row: HTMLButtonElement; sw: HTMLSpanElement }>()
  for (const k of LAYER_KEYS) {
    const row = document.createElement('button'), body = document.createElement('span'), title = document.createElement('span'), sw = document.createElement('span')
    row.type = 'button'; row.className = 'ev-row'
    body.className = 'ev-row-body'; title.className = 'ev-row-title'; title.textContent = layerNames[k]
    sw.className = 'ev-switch'; sw.setAttribute('role', 'switch'); sw.setAttribute('aria-checked', 'true')
    body.append(title); row.append(body, sw); row.onclick = () => act.toggleLayer(k)
    $('layers').append(row); layerSwitches.set(k, { row, sw })
  }
  // ---- maps preference (Google Maps default, or Apple Maps), kept in localStorage on this phone
  const readMapsApp = (): MapsApp => { try { return window.localStorage.getItem(MAPS_KEY) === 'apple' ? 'apple' : 'google' } catch { return 'google' } }
  let mapsApp: MapsApp = readMapsApp()
  const mapsButtons = new Map<MapsApp, HTMLButtonElement>()
  const setMapsApp = (next: MapsApp): void => {
    mapsApp = next
    try { window.localStorage.setItem(MAPS_KEY, next) } catch { /* private window */ }
    for (const [k, b] of mapsButtons) b.setAttribute('aria-pressed', String(k === mapsApp))
    if (seen) drawNearby(seen, true)
  }
  for (const m of [{ key: 'google' as const, name: 'Google' }, { key: 'apple' as const, name: 'Apple' }]) {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = m.name
    b.setAttribute('aria-pressed', String(m.key === mapsApp)); b.onclick = () => setMapsApp(m.key)
    $('maps-app').append(b); mapsButtons.set(m.key, b)
  }
  // ---- the centre (a live source only): you, or a pin. The stop list is made again only when it is asked for (a key,
  // the sheet opening, a new answer), so a touch is never lost to a redraw
  $('centre').hidden = !pinnable
  let seen: Shown | null = null, stopsKey = ''
  const find = $<HTMLInputElement>('pin-find'), stopList = $('pin-stops')
  function drawStops(force = false): void {
    const m = seen
    if (!m || m.sight.kind !== 'answer') { stopList.textContent = ''; stopsKey = ''; return }
    const unit = unitOf(m.state), key = `${m.sight.place.answeredAt}|${find.value}|${unit}`
    if (!force && key === stopsKey) return
    stopsKey = key
    const found = stopsOf(m.sight.segs, m.sight.place.centre, find.value)
    stopList.innerHTML = found.length ? found.map((c, i) => `<button type="button" class="ev-row" data-i="${i}"><span class="ev-row-body"><span class="ev-row-title name">${esc(c.name)}</span><span class="ev-row-sub small">${esc(c.short)} - ${spaced(c.d, unit)} from the center now</span></span></button>`).join('')
      : `<p class="ev-caption" style="padding: 10px 14px; margin: 0;">${find.value ? 'No stop of this answer has that name.' : 'No stops in this answer.'}</p>`
    stopList.onclick = (e) => { const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-i]'); const c = b ? found[Number(b.dataset.i)] : undefined; if (c) { act.pin({ name: c.short, lat: c.lat, lon: c.lon }); find.value = ''; open(false) } }
  }
  find.addEventListener('input', () => drawStops())
  $('pin-me').addEventListener('click', () => act.pin(null))
  $('pin-here').addEventListener('click', () => { const m = seen; if (m && !m.state.pin && m.sight.kind === 'answer') { act.pin(pinHere(m.sight.place.centre, m.sight.segs)); open(false) } })
  const sheet = $('sheet-settings')
  function open(on: boolean): void { sheet.hidden = !on; sheet.classList.toggle('open', on); sheet.setAttribute('aria-hidden', String(!on)); if (on) drawStops(true) }
  $('gear').addEventListener('click', () => open(true))
  sheet.addEventListener('click', (e) => { const t = e.target as HTMLElement; if (t === sheet || t.closest('[data-close]')) open(false) })

  // ---- the radar: a touch picks the ride under it, a touch on the picked ride lets go
  const radar = $<HTMLCanvasElement>('p-radar')
  radar.addEventListener('click', (e) => {
    if (!last) return
    const r = radar.getBoundingClientRect(), id = rideAt(last, ((e.clientX - r.left) / r.width) * 288, ((e.clientY - r.top) / r.height) * 288)
    if (!id) return
    const row = rowOf(last, id)
    act.pick(row === pick && view === 'radar' ? null : row, 'radar')
  })
  // ---- the chips: "All", or a line on and off
  let chipsKey = ''
  $('chips').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button'); if (!b) return
    if ('all' in b.dataset) act.filter(null)
    else if (b.dataset.line) act.filter(toggleLine(filter, b.dataset.line))
  })
  // ---- the list: a touch opens a row, a touch on the opened row closes it; "Show all" anywhere clears the filter
  const list = $<HTMLUListElement>('p-list'), rows = new Map<string, { li: HTMLLIElement; html: string }>()
  list.addEventListener('click', (e) => {
    const t = e.target as HTMLElement
    if (t.closest('.more')) return                                             // the opened part is for reading
    const id = t.closest<HTMLLIElement>('#p-list > li')?.dataset.id; if (!id) return
    act.pick(id, pick === id && view === 'detail' ? 'radar' : 'detail')
  })
  // ---- tabs: Rides, Routes, Stations (pure projection of m.state — zero echo loops)
  let tab: LensTab = 'rides', openRoute: string | null = null, openStation: string | null = null, stationRouteFilter: string | null = null
  let lastMe: LatLon | null = null
  let lastStations: NearbyStation[] = [], routesKey = '', stationsKey = ''
  const tabsEl = $('p-tabs'), routesList = $<HTMLUListElement>('p-routes'), stationsList = $<HTMLUListElement>('p-stations')
  function redrawRadar(m: Shown): void {
    if (m.sight.kind !== 'answer' || !m.page) return
    const p = m.page, place = m.sight.place, layers = layersOf(m.state)
    const you = m.state.pin && lastMe ? { pos: lastMe, centre: place.centre } : null
    let active: ActiveStation | null = null
    if (tab === 'stations' && openStation) {
      const st = lastStations.find((s) => s.short === openStation)
      if (st) active = { lat: st.lat, lon: st.lon, short: st.short }
    } else if (p.picked) {
      active = { lat: p.picked.to.lat, lon: p.picked.to.lon, short: placeName(p.picked.to.name) }
    }
    drawRadar(radar, p, mark, RADAR_PX, '#1f1f1f', layers, you, active ? { station: active, centre: place.centre } : null)
  }

  function applyTabUi(next: LensTab): void {
    tab = next
    for (const b of tabsEl.querySelectorAll<HTMLButtonElement>('button[data-tab]')) b.setAttribute('aria-selected', String(b.dataset.tab === tab))
    $('chips').hidden = tab !== 'rides'
    $('tab-rides').hidden = tab !== 'rides'
    $('tab-routes').hidden = tab !== 'routes'
    $('tab-stations').hidden = tab !== 'stations'
  }
  tabsEl.addEventListener('click', (e) => {
    const t = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-tab]')?.dataset.tab as LensTab | undefined
    if (t) act.tab(t, null)
  })
  routesList.addEventListener('click', (e) => {
    const el = e.target as HTMLElement
    const watchBtn = el.closest<HTMLButtonElement>('[data-watch-route]')
    if (watchBtn?.dataset.watchRoute) { act.filter({ kinds: [], lines: [watchBtn.dataset.watchRoute] }); return }
    if (el.closest('[data-unwatch-route]')) { act.filter(null); return }
    const stBtn = el.closest<HTMLButtonElement>('[data-route-stations]')
    if (stBtn?.dataset.routeStations) {
      act.tab('stations', stBtn.dataset.routeStations)
      return
    }
    const line = el.closest<HTMLLIElement>('#p-routes > li')?.dataset.route
    if (!line) return
    act.pickRoute(openRoute === line ? null : line)
  })
  stationsList.addEventListener('click', (e) => {
    const el = e.target as HTMLElement
    if (el.closest('[data-nav-station]')) return                              // native Maps anchor link opens directly
    const pinBtn = el.closest<HTMLButtonElement>('[data-pin-station]')
    if (pinBtn) {
      const st = lastStations.find((s) => s.short === pinBtn.dataset.pinStation)
      if (st) act.pin({ name: st.short, lat: st.lat, lon: st.lon })
      return
    }
    if (el.closest('[data-unpin-station]')) { act.pin(null); return }
    const short = el.closest<HTMLLIElement>('#p-stations > li')?.dataset.station
    if (!short) return
    act.pickStation(openStation === short ? null : short)
  })
  $('p-body').addEventListener('click', (e) => {
    const t = e.target as HTMLElement
    if (t.closest('[data-all]')) act.filter(null)
    if (t.closest('[data-unpin]')) act.pin(null)
    if (t.closest('[data-clear-station-route]')) act.tab('stations', null)
  })

  function drawNearby(m: Shown, force = false): void {
    if (m.sight.kind !== 'answer' || !m.page) {
      $('p-routes-count').textContent = ''; routesList.replaceChildren(); routesKey = ''
      $('p-stations-count').textContent = ''; stationsList.replaceChildren(); stationsKey = ''; lastStations = []
      return
    }
    const p = m.page, unit = unitOf(m.state), watched = watchedLine(m.state), pinnedShort = m.state.pin?.name ?? null
    const allStations = nearbyStations(m.sight.segs, m.sight.place.centre, p.radiusM, 40)
    const stationCounts: Record<string, number> = {}
    for (const st of allStations) for (const ln of st.lines) stationCounts[ln] = (stationCounts[ln] ?? 0) + 1
    const routes = nearbyRoutes(m.sight.segs, p.inCircle, m.sight.place.centre, p.radiusM, 40)
    if (openRoute && !routes.some((r) => r.name === openRoute)) openRoute = null
    const rHtml = routesHtml(routes, { watchedLine: watched, openRoute, stationCounts })
    if (force || rHtml !== routesKey) {
      routesKey = rHtml
      routesList.innerHTML = rHtml
      $('p-routes-count').innerHTML = watched
        ? `<div class="count-text"><b>Watching ${esc(watched)}</b><span>${routes.length} routes</span></div><button type="button" data-all>Stop watching</button>`
        : `<div class="count-text"><b>${routes.length} ${routes.length === 1 ? 'route' : 'routes'} nearby</b><span>tap a route to watch or view stops</span></div>`
    }
    const stations = stationRouteFilter ? allStations.filter((s) => s.lines.includes(stationRouteFilter!)) : allStations
    lastStations = stations
    if (openStation && !stations.some((s) => s.short === openStation)) openStation = null
    const sHtml = stationsHtml(stations, unit, { pinnedShort, openShort: openStation, pinnable, mapsApp })
    if (force || sHtml !== stationsKey) {
      stationsKey = sHtml
      stationsList.innerHTML = sHtml
      const unpinBtn = pinnedShort
        ? `<button type="button" class="icon-action" data-unpin aria-label="Center on me" title="Center on me">${CROSSHAIR_ICON}</button>`
        : ''
      if (stationRouteFilter) {
        $('p-stations-count').innerHTML = `<div class="count-text"><b>Stations on ${esc(stationRouteFilter)}</b><span>${stations.length} ${stations.length === 1 ? 'stop' : 'stops'}</span></div><button type="button" data-clear-station-route>All</button>${unpinBtn}`
      } else if (pinnedShort) {
        $('p-stations-count').innerHTML = `<div class="count-text"><b>Pinned to ${esc(pinnedShort)}</b><span>${stations.length} stations</span></div>${unpinBtn}`
      } else {
        $('p-stations-count').innerHTML = `<div class="count-text"><b>${stations.length} ${stations.length === 1 ? 'station' : 'stations'} nearby</b><span>tap a station to pin or walk</span></div>`
      }
    }
  }
  let scrolledTo = ''

  /** The list, changed in place: a row keeps its element while its ride is in view, so a touch is never lost to a
   *  redraw, and the list does not jump under a finger. */
  function drawList(p: Page): void {
    const seen = new Set<string>()
    let before: Element | null = list.firstElementChild
    for (const v of p.rows) {
      seen.add(v.tripId)
      const html = rowHtml(v, p, p.view === 'detail' && p.picked === v, zone)
      let row = rows.get(v.tripId)
      if (!row) { const li = document.createElement('li'); li.dataset.id = v.tripId; row = { li, html: '' }; rows.set(v.tripId, row) }
      if (row.html !== html) { row.li.innerHTML = html; row.html = html }
      row.li.classList.toggle('picked', p.picked === v)
      if (row.li !== before) list.insertBefore(row.li, before); else before = before.nextElementSibling
    }
    for (const [id, row] of rows) if (!seen.has(id)) { row.li.remove(); rows.delete(id) }
    // a pick made anywhere (the ring, the radar, a row) is brought into view once
    const key = p.picked ? `${p.picked.tripId}|${p.view}` : ''
    const li = p.picked ? rows.get(p.picked.tripId)?.li : undefined
    if (key && key !== scrolledTo && li) {
      const body = $('p-body'), top = li.offsetTop - body.offsetTop, bottom = top + li.offsetHeight
      if (top < body.scrollTop) body.scrollTop = top; else if (bottom > body.scrollTop + body.clientHeight) body.scrollTop = Math.min(top, bottom - body.clientHeight)
    }
    scrolledTo = key
    $('p-count').innerHTML = countHtml(p)
    const empty = $('p-empty'); empty.hidden = p.rows.length > 0
    if (!p.rows.length) empty.innerHTML = emptyHtml(p)
  }

  const notes: string[] = [], sends: string[] = [], ms: number[] = []
  return {
    /** Draw the page from what the app holds now. */
    show(m: Shown): void {
      const p = m.page
      last = p; pick = m.state.core.pick; view = m.state.core.view; filter = m.state.core.filter ?? null
      for (const [id, b] of placeButtons) b.setAttribute('aria-pressed', String(id === m.state.place))
      for (const [unit, b] of unitButtons) b.setAttribute('aria-pressed', String(unit === unitOf(m.state)))
      const circle = circleOf(m.state)
      radiusButtons.forEach((b, k) => { const step = k === 0 ? null : k - 1, name = circleName(step, unitOf(m.state)); b.textContent = step == null ? 'Auto' : name; b.setAttribute('aria-pressed', String(step === circle)) })
      const layers = layersOf(m.state)
      for (const [k, { row, sw }] of layerSwitches) {
        const on = layers[k]
        row.setAttribute('aria-pressed', String(on))
        sw.setAttribute('aria-checked', String(on))
        sw.classList.toggle('is-on', on)
      }
      seen = m
      if (pinnable) {
        const pin = m.state.pin
        $('centre-now').textContent = pin ? `Pinned to ${pin.name}. Your phone's position is not asked.` : "Centered on you: your phone's position."
        $<HTMLButtonElement>('pin-me').disabled = !pin
        $<HTMLButtonElement>('pin-here').disabled = !!pin || m.sight.kind !== 'answer'
        drawStops()
      }
      $('menu').textContent = `entry in the glasses' menu now: ${m.menu.map((e) => `"${e.name}" (id ${e.id})`).join(', ') || 'none'}`
      const note = $('p-note'), said = m.sight.kind === 'answer' ? m.sight.note : undefined
      note.hidden = !said; if (said && note.textContent !== said) note.textContent = said
      if (m.sight.kind !== 'answer' || !p) {
        $('p-place').textContent = 'Ride Radar'; $('p-asof').textContent = 'no data yet'
        $('p-count').textContent = ''; $('p-old').hidden = true; list.replaceChildren(); rows.clear()
        drawNearby(m)
        const empty = $('p-empty'); empty.hidden = false; empty.textContent = m.sight.kind === 'answer' ? '' : m.sight.lines.join(' ')
        return
      }
      const place = m.sight.place
      zone = place.zone
      if (!m.state.pin) lastMe = place.centre
      $('p-place').textContent = place.name
      $('p-asof').textContent = `as of ${clockOf(place.answeredAt, zone)}`
      const key = chipsHtml(p); if (key !== chipsKey) { chipsKey = key; $('chips').innerHTML = key }
      const old = $('p-old'); old.hidden = !p.old; if (p.old) old.innerHTML = oldHtml(p)
      // sync mobile tab, active route, active station, and station line filter from shared app state
      const stateTab = lensTabOf(m.state)
      if (stateTab !== tab) applyTabUi(stateTab)
      openRoute = m.state.pickedRoute ?? null
      openStation = m.state.pickedStation ?? null
      stationRouteFilter = m.state.stationLineFilter ?? null
      drawList(p)
      drawNearby(m)
      redrawRadar(m)
    },
    /** Switch mobile tab (rides, routes, stations; ?tab=routes|stations for pictures or testing). */
    tab(next: LensTab): void { applyTabUi(next) },
    /** whether glasses took the page: the chip in the top line, and the longer words for a tester */
    glasses(on: boolean, words: string): void {
      const chip = $('p-glasses'); chip.textContent = on ? 'Glasses connected' : 'No glasses'; chip.classList.toggle('off', !on)
      $('mode').textContent = words
    },
    /** Open or close the settings sheet (the address's ?sheet=settings opens it, for a picture). */
    settings(on: boolean): void { open(on) },
    /** One radar picture as the glasses took it: which halves went, how large, how long. */
    sent(r: PairSend): void {
      if (r.ok && r.sends.length) { ms.push(r.ms); if (ms.length > 40) ms.shift() }
      sends.push(`${stamp()}  ${r.sends.map((s) => `${s.half} ${s.bytes} B ${Math.round(s.ms)} ms${s.result === 'success' ? '' : ` ${s.result}`}`).join(', ') || 'nothing sent'}${r.ok ? '' : '  FAILED'}`)
      if (sends.length > 10) sends.shift()
      const sorted = [...ms].sort((a, b) => a - b)
      $('sends').textContent = `radar pictures sent: median ${Math.round(sorted[Math.floor(sorted.length / 2)] ?? 0)} ms a picture over ${ms.length} (a half that did not change is not sent)\n${sends.join('\n')}`
    },
    /** Something did not go as it should (a failed send, a refused save), or the page slept: kept for the tester. */
    note(text: string): void { notes.push(`${stamp()} ${text}`); if (notes.length > 12) notes.shift(); $('notes').textContent = notes.join('\n') },
    event(what: string): void { $('event').textContent = `last event: ${what} at ${stamp()}` },
    clock(text: string): void { $('clock').textContent = text },
    /** What this page is to a server, were it to ask one: the address it is served from, and the name the web view
     *  gives itself. This version asks no server; the line is there so that a test on the glasses says what a live
     *  version's requests would carry by themselves (README, "What a request can carry"). */
    self(origin: string, agent: string): void { $('self').textContent = `this page: origin ${origin || 'none'} | user agent ${agent || 'none'}` },
  }
}
