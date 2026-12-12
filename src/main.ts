// Ride Radar: every bus, tram and train near you as a dot on a north-up radar, for the Even G2. This file is the thin
// outside: the kit's bridge and clock, the browser's storage, the phone page, and the choice of the data's source.
// Everything that decides something is in core/ (the estimate, the radar, the words), src/app.ts (the ring), src/run.ts
// (the page and its pictures) and src/source.ts (the data), which have tests.
import { waitForEvenAppBridge } from '@evenrealities/even_hub_sdk'
import './kit/ui.css'
import { SAVE_KEY, cleanPin, lensTabOf } from './app.ts'
import { CONTACT, RHYTHM, SOURCE, VERSION } from './config.ts'
import { connect, createClock } from './kit/glasses.ts'
import { liveSource } from './live.ts'
import { mountPhone } from './phone.ts'
import { phonePosition } from './position.ts'
import { RECORDINGS } from './recordings.ts'
import { createRideRadar } from './run.ts'
import { recordedSource } from './source.ts'

let glasses = false, pageTicks = 0, workerTicks = 0, clockLoggedAt = 0, lastLens = ''
const say = (what: string, value: unknown) => console.log(`[ride-radar] ${what}: ${typeof value === 'string' ? value : JSON.stringify(value)}`)
const note = (s: string) => { page.note(s); say('note', s) }
const clock = createClock((s) => note(s))

// The one place where the source is chosen (src/config.ts). With SOURCE = 'recorded' (main) the first branch is dead
// code: the build drops it, and with it the live source, the position call and the only network call this app could
// make. With SOURCE = 'live' (the built app from 0.3.0) the second branch is dead code, and the recorded answer is dropped.
//
// The store pictures only (`npm run shots:build`, Vite's mode "shots"): the live source on one saved answer of Transitous at
// a public corner, with the clock set to that answer's moment (shots/shots.ts). In every other build MODE is not "shots",
// the branch is dead code, and neither that file nor its answer is in the app (test/build.test.ts).
const shot = import.meta.env.MODE === 'shots' ? (await import('../shots/shots.ts')).shotRig(new URLSearchParams(window.location.search), VERSION, CONTACT, clock.sleep) : null
const now = shot ? shot.now : () => Date.now()
const source = shot ? shot.source : SOURCE === 'live'
  ? liveSource({ contact: CONTACT, version: VERSION, fetch: (url, init) => fetch(url, init), sleep: clock.sleep, now, where: phonePosition(() => waitForEvenAppBridge(), clock.sleep) })
  : recordedSource(RECORDINGS)

/** what the tester's status block says about the data */
const DATA = source.kind === 'live' ? 'Live data from Transitous, asked only while the glasses show the page.' : 'Recorded data, not live.'

// The address may name a place and a moment of its replay: "?place=geary-leavenworth&t=75" opens Geary and Leavenworth
// 75 s into the replay, whatever was saved; a unit, "?unit=m" or "?unit=ft", whatever was saved; lines to show,
// "?filter=38,38R"; a radius, "?radius=auto" or a step of the ladder "?radius=0" to "?radius=4"; a pin,
// "?pin=37.78744,-122.40854,Geary/Powell" or "?pin=me"; and "?sheet=settings" opens the settings sheet. The simulator
// walk and the pictures use it; the Even app opens the page without.
const asked = new URLSearchParams(window.location.search), askedUnit = asked.get('unit')
const askedLines = (asked.get('filter') ?? '').split(',').map((l) => l.trim()).filter(Boolean)
const askedRadius = asked.get('radius'), askedPin = asked.get('pin')
const radius = askedRadius === 'auto' ? { circle: null } : askedRadius != null && /^[0-4]$/.test(askedRadius) ? { circle: Number(askedRadius) } : {}
const pinned = askedPin === 'me' ? { pin: null } : askedPin ? ((p) => (p ? { pin: p } : {}))(cleanPin((([lat, lon, ...name]) => ({ lat: Number(lat), lon: Number(lon), name: name.join(',') }))(askedPin.split(',')))) : {}
const open = asked.has('place') || asked.has('t') || askedUnit === 'm' || askedUnit === 'ft' || askedLines.length || 'circle' in radius || 'pin' in pinned
  ? { ...(asked.has('place') || asked.has('t') ? { place: asked.get('place') ?? undefined, t: Number(asked.get('t')) || 0 } : {}), ...(askedUnit === 'm' || askedUnit === 'ft' ? { unit: askedUnit } as const : {}), ...(askedLines.length ? { filter: askedLines } : {}), ...radius, ...pinned }
  : undefined

const page = mountPhone(source.places, source.mark, {
  place: (id) => { page.event(`phone page: place ${id}`); app.place(id) },
  unit: (unit) => { page.event(`phone page: ${unit === 'ft' ? 'feet and miles' : 'meters and kilometers'}`); app.unit(unit) },
  pick: (id, view) => { page.event(`phone page: ${id ? `${view === 'detail' ? 'open' : 'pick'} ${id}` : 'let go'}`); app.pick(id, view) },
  filter: (f) => { page.event(`phone page: ${f ? `show ${f.lines.join(', ')}` : 'show all'}`); app.filter(f) },
  circle: (step) => { page.event(`phone page: radius ${step == null ? 'auto' : `step ${step}`}`); app.circle(step) },
  pin: (p) => { page.event(`phone page: ${p ? `pin ${p.name}` : 'center on me'}`); app.pin(p) },
  toggleLayer: (k) => { page.event(`phone page: toggle ${k}`); app.toggleLayer(k) },
  tab: (t, f) => { page.event(`phone page: tab ${t}${f ? ` (${f})` : ''}`); app.tab(t, f) },
  pickRoute: (line) => { page.event(`phone page: route ${line ?? 'none'}`); app.pickRoute(line) },
  pickStation: (short) => { page.event(`phone page: station ${short ?? 'none'}`); app.pickStation(short) },
}, source.kind === 'live')
if (asked.get('sheet') === 'settings') page.settings(true)
const app = createRideRadar({
  now, sleep: clock.sleep, source, rhythm: RHYTHM, open,
  local: { read: () => { try { return window.localStorage.getItem(SAVE_KEY) } catch { return null } }, write: (v) => { try { window.localStorage.setItem(SAVE_KEY, v) } catch { /* a private window */ } } },
  ui: {
    note,
    // true only when the glasses have taken the page. A bridge alone is not glasses: a desktop browser has one too.
    glasses: (on) => { glasses = on; page.glasses(on, on ? `Glasses connected. ${DATA}` : `No glasses took the page: this page alone (arrow keys, Enter and Esc stand in for the ring). ${DATA}`) },
    sent: (r) => { page.sent(r); say('sent', r) },
    show: (m) => {
      page.show(m)
      // one console line whenever the lens changes its words or its picture: the simulator walk reads it
      const view = m.state.modal ? m.state.modal.kind : m.state.tabDetail ? `${m.state.tabDetail.kind}-detail` : lensTabOf(m.state) === 'rides' ? m.state.core.view : lensTabOf(m.state)
      const line = JSON.stringify({ view, pick: m.state.core.pick, unit: m.state.core.unit, circle: m.state.circle ?? 'auto', pin: m.state.pin?.name ?? null, menu: m.menu.map((e) => e.name), picture: m.picture, corner: m.mark, ...m.text })
      if (line !== lastLens) { lastLens = line; say('lens', line) }
    },
  },
})
const askedTab = asked.get('tab')
if (askedTab === 'routes' || askedTab === 'stations') app.tab(askedTab)

function onTick(from: 'page' | 'worker'): void {
  if (from === 'page') pageTicks++; else workerTicks++
  page.clock(`clock: page timer ${pageTicks} ticks, worker timer ${workerTicks} ticks, last at ${new Date().toTimeString().slice(0, 8)}`)
  const now = Date.now()
  if (now - clockLoggedAt >= 10000) { clockLoggedAt = now; console.debug(`[ride-radar] clock: page timer ${pageTicks} ticks, worker timer ${workerTicks} ticks`) }   // every 10 s, for the simulator walk
  app.tick()
}

/** Without the glasses (a plain browser), the keys drive the same state machine, so the page can be checked. */
window.addEventListener('keydown', (e) => {
  const a = ({ ArrowDown: 'down', ArrowUp: 'up', Enter: 'tap', Escape: 'back' } as const)[e.key]
  if (!a || glasses || (e.target as HTMLElement).tagName === 'BUTTON' || document.getElementById('sheet-settings')?.classList.contains('open')) return
  e.preventDefault()
  page.event(a); app.action(a)
})

say('start', `${VERSION}, source ${source.kind}`)
// read, never sent: what the web view would put on a request by itself (README, "What a request can carry")
page.self(window.location.origin, navigator.userAgent)
say('page', { origin: window.location.origin, agent: navigator.userAgent })
if (document.visibilityState === 'hidden') app.visible(false)   // started from the glasses with the phone locked
document.addEventListener('visibilitychange', () => note(document.visibilityState === 'visible' ? 'page shown' : 'page hidden'))
clock.start(onTick)
connect(app, { sleep: clock.sleep, note,
  onEvent: (a) => { page.event(a); if (a === 'foreground' || a === 'background' || a === 'exit') note(a) },
  // a pick in the app's entry of the glasses' own menu; the kit hands it to app.menu(id)
  onMenu: (id) => { page.event(`menu pick, entry ${id}`); say('menu', id) } })
