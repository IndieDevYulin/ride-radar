// Ride Radar: every bus, tram and train near you as a dot on a north-up radar, for the Even G2. This file is the thin
// outside: the kit's bridge and clock, the browser's storage, the phone page, and the choice of the data's source.
// Everything that decides something is in core/ (the estimate, the radar, the words), src/app.ts (the ring), src/run.ts
// (the page and its pictures) and src/source.ts (the data), which have tests.
import { waitForEvenAppBridge } from '@evenrealities/even_hub_sdk'
import { SAVE_KEY } from './app.ts'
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

// The one place where the source is chosen (src/config.ts). With SOURCE = 'recorded' the first branch is dead code: the
// build drops it, and with it the live source, the position call and the only network call this app could make.
const source = SOURCE === 'live'
  ? liveSource({ contact: CONTACT, version: VERSION, fetch: (url, init) => fetch(url, init), sleep: clock.sleep, now: () => Date.now(), where: phonePosition(() => waitForEvenAppBridge(), clock.sleep) })
  : recordedSource(RECORDINGS)

// The address may name a place and a moment of its replay: "?place=geary-leavenworth&t=75" opens Geary and Leavenworth
// 75 s into the replay, whatever was saved. The simulator walk and the store pictures use it; the Even app opens the page without.
const asked = new URLSearchParams(window.location.search)
const open = asked.has('place') || asked.has('t') ? { place: asked.get('place') ?? undefined, t: Number(asked.get('t')) || 0 } : undefined

const page = mountPhone(source.places, (id) => app.place(id))
const app = createRideRadar({
  now: () => Date.now(), sleep: clock.sleep, source, rhythm: RHYTHM, open,
  local: { read: () => { try { return window.localStorage.getItem(SAVE_KEY) } catch { return null } }, write: (v) => { try { window.localStorage.setItem(SAVE_KEY, v) } catch { /* a private window */ } } },
  ui: {
    note,
    // true only when the glasses have taken the page. A bridge alone is not glasses: a desktop browser has one too.
    glasses: (on) => { glasses = on; page.mode(on ? 'Glasses connected. Recorded data, not live.' : 'No glasses took the page: this page alone (arrow keys, Enter and Esc stand in for the ring). Recorded data, not live.') },
    sent: (r) => { page.sent(r); say('sent', r) },
    show: (m) => {
      page.show(m)
      // one console line whenever the lens changes its words or its picture: the simulator walk reads it
      const line = JSON.stringify({ view: m.state.core.view, pick: m.state.core.pick, picture: m.picture, ...m.text })
      if (line !== lastLens) { lastLens = line; say('lens', line) }
    },
  },
})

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
  if (!a || glasses || (e.target as HTMLElement).tagName === 'BUTTON') return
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
connect(app, { sleep: clock.sleep, note, onEvent: (a) => { page.event(a); if (a === 'foreground' || a === 'background' || a === 'exit') note(a) } })
