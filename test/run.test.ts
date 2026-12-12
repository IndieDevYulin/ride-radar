// The app's whole life against the kit's fakes: a clock that moves only when told to (and can sleep, as a locked
// iPhone's page may), and glasses whose every call is recorded and can be made slow or refused. There is no network in
// this file to fake: the app as shipped has none, and the first block holds that.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { LEGEND } from '../core/app.ts'
import { PLACES } from '../fixtures/places.ts'
import { MENU, SAVE_KEY } from '../src/app.ts'
import { CONTACT, RHYTHM, SOURCE } from '../src/config.ts'
import type { PairSend } from '../src/halves.ts'
import { checkMenu, checkPage, type TextBox } from '../src/kit/transport.ts'
import { TEXT_BOXES } from '../src/lens.ts'
import { liveSource } from '../src/live.ts'
import type { Rhythm } from '../src/pace.ts'
import { RECORDINGS } from '../src/recordings.ts'
import { type Shown, createRideRadar } from '../src/run.ts'
import { type Source, recordedSource } from '../src/source.ts'
import { fakeClock, fakeHost, type HostOpts } from './kit/fakes.ts'
import { STRETCHED, rawAnswer } from './load.ts'

const T0 = Date.UTC(2026, 11, 9, 18, 0, 0), SF = PLACES[0]!
// any network call made while this file runs is counted, and refused
let network = 0
const realFetch = globalThis.fetch
beforeAll(() => { globalThis.fetch = (() => { network++; throw new Error('the app must not use the network') }) as unknown as typeof fetch })
afterAll(() => { globalThis.fetch = realFetch })

function rig(o: HostOpts & { open?: { place?: string; t?: number; unit?: 'ft' | 'm'; filter?: string[] }; rhythm?: Rhythm; source?: Source; local?: string | null } = {}) {
  const clock = fakeClock(T0), glasses = fakeHost(clock, o)
  const shown: Shown[] = [], notes: string[] = [], sends: PairSend[] = [], on: boolean[] = [], stored = { v: o.local ?? null }
  const app = createRideRadar({
    now: clock.now, sleep: clock.sleep, source: o.source ?? recordedSource(RECORDINGS), rhythm: o.rhythm ?? 'paced', open: o.open,
    local: { read: () => stored.v, write: (v) => { stored.v = v } },
    ui: { show: (m) => shown.push(m), note: (s) => notes.push(s), glasses: (g) => on.push(g), sent: (r) => sends.push(r) },
  })
  /** The app starts on the glasses, and one second passes: the first screen is up and the first picture has been taken. */
  const start = async () => { const p = app.attach(glasses.host); await clock.run(1000); await p }
  /** `sec` more seconds pass, with a clock tick at the start of each. After start() and run(n) the last tick was n seconds
   *  after the start, and everything it sent has arrived. */
  const run = async (sec: number) => { for (let i = 0; i < sec; i++) { app.tick(); await clock.run(1000) } }
  const lens = (): Record<string, string> => ({ ...glasses.page.text, ...(glasses.page.list.list ? { list: glasses.page.list.list.join('\n') } : {}) })
  const images = (from = 0) => glasses.of('image').slice(from).map((c) => c.name)
  /** a picture's name, taken apart */
  const ticket = (t: string) => { const [place, lap, slot, radius, pick, mark] = t.split('|'); return { place, lap: Number(lap), slot: Number(slot), radius: Number(radius), pick: pick || null, mark } }
  /** the second of the replay the app stands at (its clock; the lens shows the answer's clock time, which does not move) */
  const sec = () => { const m = shown.at(-1)!.sight; if (m.kind !== 'answer') throw new Error(`no answer: ${m.kind}`); return Math.round((app.state().core.t || m.t) - m.place.answeredAt) }
  return { clock, glasses, app, shown, notes, sends, on, stored, run, start, lens, images, ticket, sec }
}
const rowsOf = (list: string) => list.split('\n')

describe('the app as it ships', () => {
  test('the switches as shipped: live data, the app\'s public repository as the contact, the paced rhythm (the tests below run the recorded source by hand)', () => {
    expect(SOURCE).toBe('live'); expect(CONTACT).toBe('https://github.com/IndieDevYulin/ride-radar'); expect(RHYTHM).toBe('paced')
  })
  test('a life of ten minutes, with the ring, a place change, a sleep and a return, makes no network call', async () => {
    const before = network, r = rig()
    await r.start(); await r.run(30)
    for (const a of ['down', 'down', 'tap', 'down', 'tap', 'up', 'up', 'up', 'back'] as const) { r.app.action(a); await r.run(1) }
    r.app.place('geary-leavenworth'); await r.run(200)
    r.app.visible(false); r.clock.asleep(240_000); r.app.visible(true); await r.run(20)
    r.app.action('background'); r.app.action('foreground'); await r.run(100)
    expect(network).toBe(before)
    expect(r.notes.filter((n) => !n.startsWith('slept '))).toEqual([])
    expect(r.glasses.of('image').length).toBeGreaterThan(60)
  })
})

describe('the first screen', () => {
  test('goes up before anything else, with words in every box: the first page of the recording, marked RECORDED', async () => {
    const r = rig()
    const attached = r.app.attach(r.glasses.host)
    await r.clock.run(10)
    const first = r.glasses.calls[0]!
    expect(first.what).toBe('create'); expect(first.at).toBe(T0); expect(checkPage(first.page!)).toEqual([])
    const words = Object.fromEntries(first.page!.filter((b): b is TextBox => b.kind === 'text' && !b.capture).map((b) => [b.name, b.content]))
    expect(Object.keys(words)).toEqual([...TEXT_BOXES])
    for (const name of TEXT_BOXES) if (name !== 'hint') expect(words[name]!.trim().length).toBeGreaterThan(0)
    expect(words.head).toBe('Powell & Market'); expect(words.sub).toMatch(/^1-5 of \d+ near you$/); expect(rowsOf(words.list!).length).toBe(5)
    for (const row of rowsOf(words.list!)) expect(row).toMatch(/ (\d+0ft|<10ft|\d\.\dmi)\?? +> | passed +> /)      // feet and miles, unless the wearer chose otherwise
    expect(rowsOf(words.list!).some((row) => /\dft|\dmi/.test(row))).toBe(true)
    expect(words.hint!.trim()).toBe(LEGEND); expect(words.age).toBeUndefined()
    await r.clock.run(990); await attached
  })
  test('the radar follows at once: the upper half, then the lower, each 0.8 to 1.8 KB, one send at a time', async () => {
    const r = rig()
    await r.start()
    expect(r.glasses.of('image').map((c) => c.name)).toEqual(['top', 'bottom'])
    for (const c of r.glasses.of('image')) { expect(c.bytes!).toBeGreaterThan(750); expect(c.bytes!).toBeLessThan(2100) }
    expect(r.glasses.of('image')[0]!.at - T0).toBeLessThan(500)
    expect(r.glasses.mostAtOnce()).toEqual({ text: 1, image: 1 })
    expect(r.on).toEqual([true]); expect(r.glasses.of('create').length).toBe(1); expect(r.glasses.of('rebuild').length).toBe(0)
    expect(r.sends[0]).toMatchObject({ ok: true, sends: [{ half: 'top', result: 'success' }, { half: 'bottom', result: 'success' }] })
    expect(r.ticket(r.sends[0]!.ticket)).toEqual({ place: 'powell-market', lap: 0, slot: SF.answeredAt, radius: 457.2, pick: null, mark: 'RECORDED 11:52am' })      // 1,500 ft
  })
  test('every page the app ever makes is one the glasses take', async () => {
    const r = rig()
    await r.start(); await r.run(5); r.app.action('tap'); await r.run(2); r.app.place('geary-leavenworth'); await r.run(3)
    r.clock.asleep(60_000); await r.run(3)
    for (const c of [...r.glasses.of('create'), ...r.glasses.of('rebuild')]) expect(checkPage(c.page!)).toEqual([])
  })
})

describe('the clock', () => {
  test('the words follow each second; in the smallest circle a new picture goes every 2 s, and never one from ahead of the clock', async () => {
    const r = rig()
    await r.start(); await r.run(20)
    // the rows follow the clock: each second the lens says what core says for that second, and a row whose distance
    // changed is sent. The answer's clock time is in the picture's corner (0.4.0): it does not move
    const lists = r.glasses.of('text').filter((c) => c.name === 'list').map((c) => c.at - T0)
    expect(new Set(lists.map((ms) => Math.floor(ms / 1000))).size).toBeGreaterThanOrEqual(10)       // (13 of these 20 seconds: in a second where no distance crosses a ten, nothing is sent)
    for (let i = 0; i < 5; i++) { await r.run(1); const m = r.shown.at(-1)!; expect(r.sec()).toBe(21 + i); for (const k of ['head', 'list', 'sub', 'hint'] as const) expect(r.lens()[k]!.trim()).toBe(m.text[k].trim()) }
    expect(r.glasses.of('text').filter((c) => c.name === 'age').length).toBe(0)
    expect(new Set(r.shown.map((m) => m.picture.split('|').at(-1)))).toEqual(new Set(['RECORDED 11:52am']))
    expect(r.sec()).toBe(25)
    const slots = [...new Set(r.sends.map((s) => r.ticket(s.ticket).slot - SF.answeredAt))]
    expect(slots).toEqual([0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24])
    for (const m of r.shown) if (m.sight.kind === 'answer') expect(r.ticket(m.picture).slot).toBeLessThanOrEqual(m.sight.t)   // a picture shows a moment that has passed
    expect(r.sends.every((s) => s.ok)).toBe(true)
    for (const [i, c] of r.glasses.of('image').entries()) if (i > 1) expect(c.at - T0).toBeGreaterThanOrEqual(2000)
    expect(r.glasses.mostAtOnce()).toEqual({ text: 1, image: 1 })
    expect(r.shown.at(-1)!.periodSec).toBe(2)
  })
  test('a half in which nothing changed is not sent: a ring press that moves the pick inside one half sends that half only', async () => {
    const r = rig({ open: { place: 'geary-leavenworth' } }); await r.start(); await r.run(2)
    const before = r.sends.length
    for (const g of ['down', 'down', 'down'] as const) { r.app.action(g); await r.clock.run(150) }     // three presses inside half a second, so no dot moves between them
    const mine = r.sends.slice(before).map((s) => s.sends.map((h) => h.half).join('+'))
    // the first press comes two seconds after the last picture, so dots have moved in both halves; the second moves the
    // pick from a ride in the upper half to one in the lower; the third moves it between two rides of the lower half
    expect(mine).toEqual(['top+bottom', 'top+bottom', 'bottom'])
    expect(r.sends.slice(before).every((s) => s.ok)).toBe(true)
  })
  test('where few vehicles are near, the circle widens by itself, and the wider circle waits longer between pictures: in feet and in metres', async () => {
    // in feet the circle is a little smaller (1,500 ft is 457 m), so it runs out of rides earlier and for longer:
    // 62 s to 152 s into the replay, where the 500 m circle does from 86 s to 146 s
    for (const c of [
      { unit: 'ft' as const, t: 50, run: 115, radii: [457.2, 914.4, 457.2], heads: ['1500ft', '3000ft', '1500ft'], wait: { 457.2: 2, 914.4: 3 } as Record<number, number> },
      { unit: 'm' as const, t: 75, run: 75, radii: [500, 1000, 500], heads: ['500m', '1km', '500m'], wait: { 500: 2, 1000: 3 } as Record<number, number> },
    ]) {
      const r = rig({ open: { place: 'geary-leavenworth', t: c.t, unit: c.unit } })
      await r.start(); await r.run(c.run)
      for (const m of r.shown) expect(m.periodSec).toBe(c.wait[r.ticket(m.picture).radius]!)
      expect(r.sends.map((s) => r.ticket(s.ticket).radius).filter((x, i, a) => x !== a[i - 1])).toEqual(c.radii)     // widened at once, narrowed at a re-check
      expect(r.lens().head).toBe('Geary & Leavenworth')
      const wide = r.sends.map((s) => r.ticket(s.ticket)).filter((t) => t.radius > c.radii[0]! && t.pick == null).filter((t, i, a) => i === 0 || t.slot !== a[i - 1]!.slot)
      expect(wide.length).toBeGreaterThan(4)
      for (let i = 1; i < wide.length; i++) if (wide[i]!.radius === wide[i - 1]!.radius) expect(wide[i]!.slot - wide[i - 1]!.slot).toBeGreaterThanOrEqual(c.wait[wide[i]!.radius]!)
      expect(r.notes).toEqual([])
    }
  })
  test('glasses that take long over a picture are given a rest: the pace stretches by itself, and nothing piles up', async () => {
    const r = rig({ ms: { image: 800 } })                // 0.8 s a half, the figure assumed before the measurement
    await r.start(); await r.run(90)
    expect(r.app.took().slice(-3).every((ms) => ms >= 800 && ms <= 1700)).toBe(true)
    expect(r.shown.at(-1)!.periodSec).toBe(5)
    const late = [...new Set(r.sends.filter((s) => r.ticket(s.ticket).slot - SF.answeredAt > 30).map((s) => r.ticket(s.ticket).slot))]
    for (let i = 1; i < late.length; i++) expect(late[i]! - late[i - 1]!).toBeGreaterThanOrEqual(5)
    expect(r.glasses.mostAtOnce().image).toBe(1); expect(r.notes).toEqual([])
  })
  test('the steady and the fastest rhythm are one switch away', async () => {
    const steady = rig({ rhythm: 'steady' }); await steady.start(); await steady.run(21)
    expect([...new Set(steady.sends.map((s) => steady.ticket(s.ticket).slot - SF.answeredAt))]).toEqual([0, 5, 10, 15, 20])
    const fastest = rig({ rhythm: 'fastest' }); await fastest.start(); await fastest.run(10)
    expect(fastest.sends.length).toBeGreaterThanOrEqual(10)
  })
  test('the replay starts over at its end: its clock is small again and the pictures go on', async () => {
    const r = rig({ open: { place: 'powell-market', t: 170 } })
    await r.start(); await r.run(5)
    expect(r.sec()).toBe(175)
    await r.run(10)
    expect(r.sec()).toBeGreaterThanOrEqual(4); expect(r.sec()).toBeLessThanOrEqual(7)
    expect(r.ticket(r.sends.at(-1)!.ticket).lap).toBe(1); expect(r.ticket(r.sends.at(-1)!.ticket).mark).toBe('RECORDED 11:52am')
  })
  test('the two replays are three minutes long: the replay starts over before the answer would turn OLD, so OLD is never on the lens', async () => {
    for (const ms of [0, 300, 700]) {       // wherever in the second the clock ticks
      const r = rig({ open: { place: 'geary-leavenworth', t: 170 } })
      await r.start(); await r.clock.run(ms); await r.run(30)
      expect(r.sec()).toBeGreaterThanOrEqual(19); expect(r.sec()).toBeLessThanOrEqual(21)
      expect(r.glasses.of('text').filter((c) => /OLD/.test(c.content ?? ''))).toEqual([])
    }
  })
  test('in a longer replay the picture\'s corner turns to "3 min old" by itself at three minutes, the list keeps its rides, and the radar stops (a replay stretched for this test)', async () => {
    const r = rig({ source: recordedSource([{ place: { ...STRETCHED, note: '' }, raw: await rawAnswer(STRETCHED.file) }]), open: { t: 170 } })
    await r.start()
    expect(r.lens().head).toBe('Stretched replay'); expect(rowsOf(r.lens().list!)[0]).not.toMatch(/OLD/)
    await r.run(12)
    expect(r.lens().list).not.toMatch(/OLD/); expect(rowsOf(r.lens().list!).length).toBeGreaterThanOrEqual(5); expect(r.ticket(r.sends.at(-1)!.ticket).mark).toBe('11:52am, 3 min old')
    const sent = r.sends.length; await r.run(15)
    expect(r.sends.length).toBe(sent)                                                       // the dots stand still: no new picture goes
  })
})

describe('the ring', () => {
  test('scroll down picks the nearest row, and the next picture carries the ring: at once, in the same slot', async () => {
    const r = rig()
    await r.start(); await r.run(3)
    const before = r.sends.length, at = r.clock.now()
    r.app.action('down'); await r.clock.run(300)
    expect(rowsOf(r.lens().list!)[0]!.startsWith('>')).toBe(true)
    expect(r.sends.length).toBe(before + 1)
    const now = r.ticket(r.sends.at(-1)!.ticket), was = r.ticket(r.sends.at(-2)!.ticket)
    expect(now.pick).not.toBeNull(); expect(now.slot).toBe(was.slot)
    expect(r.glasses.of('image').at(-1)!.at - at).toBeLessThan(300)
    expect(JSON.parse(r.glasses.storage[SAVE_KEY]!).pick).toBe(now.pick)
  })
  test('tap opens the ride detail card with Watch / Back CTA; scroll to Back and tap returns to list', async () => {
    const r = rig()
    await r.start(); r.app.action('down'); r.app.action('tap'); await r.run(1)
    expect(r.lens().hint).toMatch(/^> Watch .+   Back$/); expect(rowsOf(r.lens().list!)[0]).toMatch(/ - (bus|tram|train|cable car|ferry)/); expect(rowsOf(r.lens().list!).length).toBe(4)
    expect(rowsOf(r.lens().list!)[1]).toMatch(/^(At your stop (in .+|now)|Passed you|No stop near you yet)$/)                  // whose stop it is, first
    expect(r.lens().sub).toMatch(/^on .+, .+ > .+|^.+ > .+|^at /); expect(r.lens().sub).not.toMatch(/ of you$/)      // where it is, in street words: the line under the list
    r.app.action('down'); r.app.action('tap'); await r.run(1)
    expect(r.lens().hint!.trim()).toBe(LEGEND); expect(r.app.state().core.view).toBe('radar'); expect(r.app.state().core.pick).not.toBeNull()
  })
  test('double tap: from a ride back to the list; on the radar the system is asked for its exit dialog', async () => {
    const r = rig()
    await r.start(); r.app.action('tap'); await r.run(1)
    r.app.action('back'); await r.run(1)
    expect(r.glasses.of('exit').length).toBe(0); expect(r.lens().hint!.trim()).toBe(LEGEND)
    r.app.action('back'); await r.run(1)
    expect(r.glasses.of('exit').length).toBe(1)
    await r.run(3)
    expect(r.sec()).toBe(6); expect(r.lens().hint!.trim()).toBe(LEGEND)                                // the app runs on until the host says it has exited: "cancel" needs nothing
  })
  test('after the host says the app has exited, nothing more is sent', async () => {
    const r = rig()
    await r.start(); await r.run(3)
    r.app.action('exit'); await r.clock.run(500)
    const calls = r.glasses.calls.length
    await r.run(10); r.app.action('down'); await r.run(2)
    expect(r.glasses.calls.length).toBe(calls)
  })
})

describe('saved, and a restart', () => {
  test('the place and the pick are saved on the glasses, by name; a restart comes back to them', async () => {
    const a = rig()
    await a.start(); a.app.place('geary-leavenworth'); await a.run(2); a.app.action('down'); a.app.action('down'); await a.run(2)
    const saved = JSON.parse(a.glasses.storage[SAVE_KEY]!)
    expect(saved.v).toBe(1); expect(saved.place).toBe('geary-leavenworth'); expect(typeof saved.pick).toBe('string'); expect(saved.view).toBe('radar'); expect(saved.startedAt).toBe(T0 + 1000)
    const b = rig({ storage: { ...a.glasses.storage } })
    await b.start()
    expect(b.lens().head).toMatch(/^Geary & Leavenworth/); expect(b.app.state().place).toBe('geary-leavenworth')
    expect(b.app.state().core.pick).toBe(saved.pick); expect(b.ticket(b.sends.at(-1)!.ticket).pick).toBe(saved.pick)
  })
  test('a broken save is a fresh start at the first place, not a crash', async () => {
    const r = rig({ storage: { [SAVE_KEY]: '{"v":1,"place":' } })
    await r.start()
    expect(r.lens().head).toMatch(/^Powell & Market/); expect(r.notes).toEqual([])
  })
  test('the address can name a recording and a moment in it, whatever was saved', async () => {
    const r = rig({ open: { place: 'geary-leavenworth', t: 60 }, storage: { [SAVE_KEY]: JSON.stringify({ v: 1, place: 'powell-market', startedAt: T0 - 5000, pick: null, view: 'radar' }) } })
    await r.start()
    expect(r.lens().head).toMatch(/^Geary & Leavenworth/); expect(r.sec()).toBe(60)
    const odd = rig({ open: { place: 'atlantis', t: -5 } }); await odd.start()
    expect(odd.lens().head).toMatch(/^Powell & Market/); expect(odd.sec()).toBe(0)
  })
  test('the phone page\'s picker starts the other recording from its first second; a place that is not offered is ignored', async () => {
    const r = rig()
    await r.start(); await r.run(40)
    r.app.place('geary-leavenworth'); await r.run(2)
    expect(r.lens().head).toMatch(/^Geary & Leavenworth/); expect(r.sec()).toBe(1)
    expect(r.ticket(r.sends.at(-1)!.ticket).place).toBe('geary-leavenworth'); expect(r.shown.at(-1)!.state.place).toBe('geary-leavenworth')
    r.app.place('atlantis'); await r.run(1)
    expect(r.lens().head).toMatch(/^Geary & Leavenworth/)
  })
})

describe('feet and miles, or metres and kilometres', () => {
  // every row has its distance in the unit, or says the ride has passed you (no distance); at least one row has a distance
  const unitRows = (re: RegExp) => (list: string) => rowsOf(list).every((row) => re.test(row) || / passed +> /.test(row)) && rowsOf(list).some((row) => re.test(row))
  const metres = unitRows(/ (\d+0m|<10m|\d\.\dkm)\?? +> /), feet = unitRows(/ (\d+0ft|<10ft|\d\.\dmi)\?? +> /)
  test('feet for someone who never chose. The phone page\'s switch changes the head, every distance and both rings at once, on the same page, and the choice is saved', async () => {
    const r = rig()
    await r.start(); await r.run(3); await r.clock.run(300)                   // 4.3 s in: the picture of this slot (4 s to 6 s) is not sent yet
    expect(r.lens().head).toBe('Powell & Market'); expect(feet(r.lens().list!)).toBe(true); expect(r.shown.at(-1)!.state.core.unit).toBe('ft')
    const before = r.sends.length
    r.app.unit('m'); await r.clock.run(500)                                   // no tick is waited for: the switch is answered at once
    expect(r.lens().head).toBe('Powell & Market'); expect(metres(r.lens().list!)).toBe(true); expect(r.lens().sub).toMatch(/^1-5 of \d+ near you$/)
    const pic = r.sends.at(-1)!
    expect(r.sends.length).toBe(before + 1); expect(r.ticket(pic.ticket).radius).toBe(500); expect(pic.sends.map((h) => h.half)).toEqual(['top', 'bottom'])    // other rings, other ranges: both halves
    expect(JSON.parse(r.glasses.storage[SAVE_KEY]!).unit).toBe('m')
    expect(r.glasses.of('create').length).toBe(1); expect(r.notes).toEqual([])
    r.app.unit('m'); await r.clock.run(500)                                   // the same choice again, in the same slot: nothing is sent
    expect(r.sends.length).toBe(before + 1)
    r.app.unit('ft'); await r.clock.run(500)
    expect(r.sends.length).toBe(before + 2); expect(r.ticket(r.sends.at(-1)!.ticket)).toMatchObject({ radius: 457.2, slot: r.ticket(pic.ticket).slot })      // back, in the same slot: the feet picture again
    expect(r.lens().head).toBe('Powell & Market'); expect(feet(r.lens().list!)).toBe(true); expect(JSON.parse(r.glasses.storage[SAVE_KEY]!).unit).toBe('ft')
  })
  test('the choice survives a restart: the first screen goes up in feet before anything is read, then the saved unit is there, with the saved place and pick', async () => {
    const a = rig()
    await a.start(); a.app.place('geary-leavenworth'); a.app.unit('m'); await a.run(2); a.app.action('down'); await a.run(1)
    const saved = JSON.parse(a.glasses.storage[SAVE_KEY]!)
    expect(saved).toMatchObject({ v: 1, place: 'geary-leavenworth', unit: 'm', view: 'radar' }); expect(typeof saved.pick).toBe('string')
    const b = rig({ storage: { ...a.glasses.storage } })
    await b.start()
    const first = Object.fromEntries(b.glasses.of('create')[0]!.page!.filter((x): x is TextBox => x.kind === 'text' && !x.capture).map((x) => [x.name, x.content]))
    expect(first.head).toBe('Powell & Market')
    expect(b.lens().head).toBe('Geary & Leavenworth'); expect(metres(b.lens().list!)).toBe(true); expect(b.app.state().core.pick).toBe(saved.pick)
    await b.run(5); expect(b.lens().head).toBe('Geary & Leavenworth'); expect(b.notes).toEqual([])
    // a state saved by 0.1.0 names no unit: feet
    const c = rig({ storage: { [SAVE_KEY]: JSON.stringify({ v: 1, place: 'geary-leavenworth', startedAt: T0 - 5000, pick: null, view: 'radar' }) } })
    await c.start(); expect(c.lens().head).toBe('Geary & Leavenworth'); expect(feet(c.lens().list!)).toBe(true)
  })
  test('the address can name the unit, whatever was saved; an address that names a place and a moment keeps the saved unit', async () => {
    const savedM = { [SAVE_KEY]: JSON.stringify({ v: 1, place: 'powell-market', startedAt: T0 - 5000, pick: null, view: 'radar', unit: 'm' }) }
    const a = rig({ open: { unit: 'ft' }, storage: savedM }); await a.start()
    expect(a.lens().head).toBe('Powell & Market'); expect(feet(a.lens().list!)).toBe(true); expect(a.sec()).toBe(5)
    const b = rig({ open: { place: 'geary-leavenworth', t: 60 }, storage: savedM }); await b.start()
    expect(b.lens().head).toBe('Geary & Leavenworth'); expect(metres(b.lens().list!)).toBe(true); expect(b.sec()).toBe(60)
    const c = rig({ open: { place: 'geary-leavenworth', t: 100, unit: 'm' } }); await c.start()
    expect(c.lens().head).toBe('Geary & Leavenworth'); expect(metres(c.lens().list!)).toBe(true)
  })
  test('in a ride\'s detail the switch changes the circle and keeps the ride open (the detail itself names no distance)', async () => {
    const r = rig()
    await r.start(); r.app.action('down'); r.app.action('tap'); await r.run(1)
    expect(r.lens().head).toBe('Powell & Market'); const pick = r.app.state().core.pick, kind = rowsOf(r.lens().list!)[0]
    r.app.unit('m'); await r.clock.run(600)
    expect(r.lens().head).toBe('Powell & Market'); expect(rowsOf(r.lens().list!)[0]).toBe(kind); expect(r.lens().hint).toMatch(/^> Watch .+   Back$/); expect(r.app.state().core.pick).toBe(pick); expect(r.app.state().core.view).toBe('detail')
  })
})

describe('the switch in the glasses\' own menu', () => {
  // 6-entry Even menu: Rides, Routes, Stations, Radius, Layers, Units
  const TO_M = [{ id: 9, name: 'Rides (now)' }, { id: 6, name: 'Routes' }, { id: 7, name: 'Stations' }, { id: 4, name: 'Radius: auto' }, { id: 5, name: 'Layers: all' }, { id: 1, name: 'Units: use meters' }]
  const TO_FT = [{ id: 9, name: 'Rides (now)' }, { id: 6, name: 'Routes' }, { id: 7, name: 'Stations' }, { id: 4, name: 'Radius: auto' }, { id: 5, name: 'Layers: all' }, { id: 2, name: 'Units: use feet' }]
  test('the first page comes with the app\'s entry, which says what a pick does; every page that is ever made has an entry the glasses take', async () => {
    const r = rig()
    await r.start(); await r.run(3)
    expect(r.glasses.of('create')[0]!.menu).toEqual(TO_M); expect(r.glasses.page.menu).toEqual(TO_M); expect(r.shown.at(-1)!.menu).toEqual(TO_M)
    r.app.menu(1); await r.run(2); r.app.place('geary-leavenworth'); await r.run(2); r.clock.asleep(60_000); await r.run(3); r.app.menu(2); await r.run(2)
    for (const c of [...r.glasses.of('create'), ...r.glasses.of('rebuild')]) { expect(c.menu!.length).toBeGreaterThanOrEqual(6); expect(c.menu!.length).toBeLessThanOrEqual(8); expect(checkMenu(c.menu)).toEqual([]); expect(checkPage(c.page!, c.menu)).toEqual([]) }
    expect(r.notes.filter((n) => !n.startsWith('slept '))).toEqual([])
  })
  test('a pick changes the unit as the phone page\'s switch does; the page is made again once, with the entry for the way back, and the whole radar is sent again', async () => {
    const r = rig()
    await r.start(); await r.run(3); await r.clock.run(300)
    const images = r.glasses.of('image').length, sends = r.sends.length
    r.app.menu(MENU.toMetres.id); await r.clock.run(500)
    expect(r.lens().head).toBe('Powell & Market'); expect(r.lens().list).toMatch(/ \d+m +> /); expect(JSON.parse(r.glasses.storage[SAVE_KEY]!).unit).toBe('m')
    expect(r.glasses.of('rebuild').length).toBe(1); expect(r.glasses.of('rebuild')[0]!.menu).toEqual(TO_FT); expect(r.glasses.page.menu).toEqual(TO_FT); expect(r.glasses.of('create').length).toBe(1)
    expect(r.images(images)).toEqual(['top', 'bottom']); expect(r.sends.length).toBe(sends + 1); expect(r.ticket(r.sends.at(-1)!.ticket).radius).toBe(500)
    expect(r.glasses.page.images.top != null && r.glasses.page.images.bottom != null).toBe(true)
    expect(r.shown.at(-1)!.menu).toEqual(TO_FT)
    r.app.menu(MENU.toMetres.id); await r.clock.run(300)
    expect(r.glasses.of('rebuild').length).toBe(1)
    r.app.menu(9); await r.clock.run(300)
    expect(r.glasses.of('rebuild').length).toBe(1)
    r.app.menu(MENU.toFeet.id); await r.clock.run(500)
    expect(r.lens().list).toMatch(/ \d+ft +> /); expect(r.glasses.of('rebuild').length).toBe(2); expect(r.glasses.page.menu).toEqual(TO_M); expect(JSON.parse(r.glasses.storage[SAVE_KEY]!).unit).toBe('ft')
    await r.run(10)
    expect(r.sends.at(-1)!.ok).toBe(true); expect(r.notes).toEqual([]); expect(r.glasses.mostAtOnce()).toEqual({ text: 1, image: 1 })
  })
  test('as the simulator sends it: "foreground" when the menu opens, the pick, "background" when it closes. The radar is whole afterwards and goes on', async () => {
    const r = rig()
    await r.start(); await r.run(4)
    r.app.action('foreground'); await r.clock.run(700)
    r.app.menu(1); r.app.action('background'); await r.clock.run(300)
    expect(r.lens().list).toMatch(/ \d+m +> /); expect(r.glasses.page.menu).toEqual(TO_FT); expect(r.glasses.page.images.top != null && r.glasses.page.images.bottom != null).toBe(true)
    const n = r.sends.length; await r.run(6)
    expect(r.sends.length).toBeGreaterThanOrEqual(n + 2); expect(r.sends.every((s) => s.ok)).toBe(true); expect(r.notes).toEqual([])
    expect(r.sec()).toBeGreaterThanOrEqual(10); expect(r.sec()).toBeLessThan(20)
  })
  test('picking Radius opens the full-width modal; scroll and tap sets the radius and updates the menu; double tap cancels without exiting', async () => {
    const r = rig()
    await r.start(); await r.run(2)
    const beforeRebuilds = r.glasses.of('rebuild').length
    r.app.menu(MENU.radius); await r.clock.run(200)
    expect(r.glasses.of('rebuild').length).toBe(beforeRebuilds + 1)
    expect(r.lens().head).toBe('Radius'); expect(r.glasses.page.list.list![0]).toBe('Auto (current)')
    r.app.action('down'); r.app.action('down'); r.app.action('down'); await r.clock.run(200)
    r.app.action('tap'); await r.clock.run(500)
    expect(r.app.state().circle).toBe(2); expect(r.app.state().modal).toBeUndefined()
    expect(r.glasses.page.menu).toContainEqual({ id: 4, name: 'Radius: 1 mi' })
    // reopen and verify current-first index 0 is 1 mi (current); cancel with double tap: stays at 1 mi, does not ask to exit
    r.app.menu(MENU.radius); await r.clock.run(200)
    expect(r.lens().head).toBe('Radius'); expect(r.glasses.page.list.list![0]).toBe('1 mi (current)')
    expect(r.glasses.page.list.list![1]).toBe('Auto')
    r.app.action('down'); await r.clock.run(100)
    r.app.action('back'); await r.clock.run(200)
    expect(r.app.state().modal).toBeUndefined(); expect(r.app.state().circle).toBe(2)
    expect(r.glasses.of('exit').length).toBe(0); expect(r.notes).toEqual([])
    // reopen and tap index 0: keeps 1 mi and closes cleanly
    r.app.menu(MENU.radius); await r.clock.run(200)
    r.app.action('tap', 0); await r.clock.run(200)
    expect(r.app.state().modal).toBeUndefined(); expect(r.app.state().circle).toBe(2)
  })
  test('picking Layers opens the full-width modal; tap toggles live and updates the menu; double tap closes without exiting', async () => {
    const r = rig()
    await r.start(); await r.run(2)
    const picBefore = r.shown.at(-1)!.picture
    r.app.menu(MENU.layers); await r.clock.run(200)
    expect(r.lens().head).toBe('Layers'); expect(r.glasses.page.list.list).toEqual(['Vehicles: ON', 'Stops: ON', 'Routes: ON'])
    r.app.action('down'); await r.clock.run(100)
    r.app.action('tap'); await r.clock.run(500)
    expect(r.glasses.page.list.list).toEqual(['Vehicles: ON', 'Stops: OFF', 'Routes: ON'])
    expect(r.shown.at(-1)!.picture).not.toBe(picBefore)
    expect(r.glasses.page.menu).toContainEqual({ id: 5, name: 'Layers: 2 of 3' })
    r.app.action('back'); await r.clock.run(200)
    expect(r.app.state().modal).toBeUndefined()
    expect(r.lens().head).toBe('Powell & Market')
    expect(r.glasses.of('exit').length).toBe(0)
  })
  test('the phone page\'s switch changes the entry too, and a ride that is open stays open through a pick', async () => {
    const r = rig()
    await r.start(); await r.run(2)
    r.app.unit('m'); await r.clock.run(500)
    expect(r.glasses.page.menu).toEqual(TO_FT); expect(r.glasses.of('rebuild').length).toBe(1)
    r.app.action('down'); r.app.action('tap'); await r.run(1)
    const pick = r.app.state().core.pick; expect(r.lens().head).toBe('Powell & Market'); expect(r.lens().hint).toMatch(/^> Watch .+   Back$/)
    r.app.menu(2); await r.clock.run(500)
    expect(r.lens().head).toBe('Powell & Market'); expect(r.lens().hint).toMatch(/^> Watch .+   Back$/); expect(r.app.state().core.view).toBe('detail'); expect(r.app.state().core.pick).toBe(pick); expect(r.glasses.page.menu).toEqual(TO_M)
  })
  test('a wearer who chose metres: at the next start the first page has the feet entry for a moment, then the page is made again once with the saved unit and its entry', async () => {
    const r = rig({ storage: { [SAVE_KEY]: JSON.stringify({ v: 1, place: 'powell-market', startedAt: T0 - 5000, pick: null, view: 'radar', unit: 'm' }) } })
    await r.start()
    expect(r.glasses.of('create')[0]!.menu).toEqual(TO_M); expect(r.glasses.of('rebuild').length).toBe(1); expect(r.glasses.of('rebuild')[0]!.menu).toEqual(TO_FT)
    expect(r.lens().list).toMatch(/ \d+m +> /); expect(r.glasses.of('image').map((c) => c.name)).toEqual(['top', 'bottom'])
    await r.run(5); expect(r.notes).toEqual([])
  })
  test('after the host says the app has exited, a pick changes nothing; glasses that refuse the rebuild get it again by the clock', async () => {
    const a = rig(); await a.start(); a.app.action('exit'); a.app.menu(1); await a.run(2)
    expect(a.app.state().core.unit).toBe('ft'); expect(a.glasses.of('rebuild').length).toBe(0)
    const r = rig(); await r.start(); await r.run(2)
    let refuse = true; r.glasses.plan.rebuild = () => (refuse ? false : undefined); r.glasses.plan.create = () => (refuse ? 1 : undefined)
    r.app.menu(1); await r.run(3)
    expect(r.app.state().core.unit).toBe('m'); expect(r.notes.some((n) => n.includes('the lens page was not made'))).toBe(true)
    refuse = false; await r.run(8)
    expect(r.glasses.page.menu).toEqual(TO_FT); expect(r.lens().list).toMatch(/ \d+m +> /); expect(r.glasses.page.images.top != null && r.glasses.page.images.bottom != null).toBe(true)
  })
})

describe('the phone page: a touch picks or opens a ride, a chip shows only some lines; the glasses follow at once', () => {
  test('what the phone draws from is the page the lens\'s words come from: the same rides in the same order', async () => {
    const r = rig(); await r.start(); await r.run(3)
    const m = r.shown.at(-1)!, p = m.page!
    expect(p).not.toBeNull(); expect(p.texts.at(-1)!.text).toBe(m.text.hint); expect(p.rows.length).toBeGreaterThan(5)
    const lensRows = rowsOf(r.lens().list!).map((l) => l.trim().split(/\s+/)[0])
    expect(lensRows.slice(0, 5)).toEqual(p.onLens.map((v) => v.name))
    expect(p.onLens).toEqual(p.rows.slice(0, 5))
  })
  test('a touch on a ride picks it; a touch on a row opens it on the lens; letting go closes it. No tick is waited for', async () => {
    const r = rig(); await r.start(); await r.run(2)
    const p = r.shown.at(-1)!.page!, third = p.rows[2]!
    const before = r.sends.length
    r.app.pick(third.tripId, 'radar'); await r.clock.run(300)
    expect(r.app.state().core.pick).toBe(third.tripId); expect(r.app.state().core.view).toBe('radar')
    expect(r.sends.length).toBe(before + 1)
    expect(r.ticket(r.sends.at(-1)!.ticket).pick).toBe(third.tripId)
    r.app.pick(third.tripId, 'detail'); await r.clock.run(300)
    expect(r.lens().hint).toMatch(/^> Watch .+   Back$/); expect(rowsOf(r.lens().list!)[0]).toMatch(new RegExp(`^${third.name.slice(0, 2)}`))
    r.app.pick(null); await r.clock.run(300)
    expect(r.app.state().core.pick).toBeNull(); expect(r.app.state().core.view).toBe('radar'); expect(r.lens().hint!.trim()).toBe(LEGEND)
    r.app.pick('no-such-trip', 'detail'); await r.clock.run(300)
    expect(r.app.state().core.pick).toBeNull(); expect(r.notes).toEqual([])
    expect(JSON.parse(r.glasses.storage[SAVE_KEY]!).pick).toBeNull()
  })
  test('a chip shows only its line, on the lens too ("5 of 13 shown"); the filter holds through a unit change and the replay starting over, and is not saved', async () => {
    const r = rig({ open: { place: 'powell-market', t: 150 } }); await r.start(); await r.run(1)
    const p = r.shown.at(-1)!.page!, line = p.rows.find((v) => p.rows.filter((w) => w.name === v.name).length === 1)!.name
    r.app.filter({ kinds: [], lines: [line] }); await r.clock.run(300)
    expect(r.lens().head).toContain(`WATCH ${line}`)
    expect(r.lens().sub).toMatch(/^\d+ of \d+ shown$/); expect(r.lens().sub).toBe(`${r.shown.at(-1)!.page!.placed.length} of ${r.shown.at(-1)!.page!.inCircle.length} shown`); expect(rowsOf(r.lens().list!).every((l) => l.trim().startsWith(line))).toBe(true)
    r.app.unit('m'); await r.clock.run(500)
    expect(r.app.state().core.filter?.lines).toEqual([line]); expect(r.lens().sub).toMatch(/ shown$/)
    await r.run(40)
    expect(r.ticket(r.sends.at(-1)!.ticket).lap).toBe(1); expect(r.app.state().core.filter?.lines).toEqual([line])
    expect(JSON.parse(r.glasses.storage[SAVE_KEY]!).filter).toBeUndefined()
    const b = rig({ storage: { ...r.glasses.storage } }); await b.start()
    expect(b.app.state().core.filter).toBeUndefined(); expect(b.lens().sub).toMatch(/near you$/)
    r.app.filter(null); await r.clock.run(300)
    expect(r.app.state().core.filter).toBeUndefined(); expect(r.lens().sub).toMatch(/near you$/)
  })
  test('the address can name the lines to show (?filter=38,38R), for a picture', async () => {
    const r = rig({ open: { filter: ['38', '38R'] } }); await r.start()
    expect(r.app.state().core.filter).toEqual({ kinds: [], lines: ['38', '38R'] }); expect(r.lens().sub).toMatch(/ shown$|\(filter\)$/)
    for (const l of rowsOf(r.lens().list!)) expect(l.trim()).toMatch(/^38R? /)
  })
  test('two-way binding across Rides, Routes, and Stations: lens <-> phone sync for tab, active route, active station, and stationLineFilter', async () => {
    const r = rig(); await r.start(); await r.run(2)
    // 1. Phone -> Lens: switch to Routes tab and pick a route (zero extra rebuilds on pickRoute)
    r.app.tab('routes'); await r.clock.run(400)
    expect(r.lens().head).toBe('Routes'); expect(r.shown.at(-1)!.state.lensTab).toBe('routes')
    const routeRows = rowsOf(r.lens().list!).map((l) => l.replace(/^>/, '').trim().split(/\s+/)[0]!)
    expect(routeRows.length).toBeGreaterThan(2)
    const targetRoute = routeRows[2]!
    const rebuildsBefore = r.glasses.of('rebuild').length
    r.app.pickRoute(targetRoute); await r.clock.run(200)
    expect(r.glasses.of('rebuild').length).toBe(rebuildsBefore)
    expect(r.shown.at(-1)!.state.pickedRoute).toBe(targetRoute)
    expect(rowsOf(r.lens().list!).some((l) => l.startsWith(`>${targetRoute}`))).toBe(true)
    // 2. Lens -> Phone: scroll down on glasses Routes list updates pickedRoute in Shown state
    r.app.action('down'); await r.clock.run(200)
    expect(r.shown.at(-1)!.state.pickedRoute).not.toBe(targetRoute)
    expect(r.shown.at(-1)!.state.pickedRoute).toBeTruthy()
    // 3. Phone -> Lens: switch to Stations filtered by a route, then pick a station (updates > cursor + radar stopMark key, zero rebuilds)
    r.app.tab('stations', targetRoute); await r.clock.run(400)
    expect(r.lens().head).toBe(`${targetRoute} stations`)
    expect(r.shown.at(-1)!.state.lensTab).toBe('stations')
    expect(r.shown.at(-1)!.state.stationLineFilter).toBe(targetRoute)
    // Clear filter back to all stations, pick 3rd station from phone
    r.app.tab('stations', null); await r.clock.run(400)
    expect(r.lens().head).toBe('Stations')
    const stRebuilds = r.glasses.of('rebuild').length
    r.app.action('down'); await r.clock.run(200)
    const secondStation = r.shown.at(-1)!.state.pickedStation!
    expect(secondStation).toBeTruthy()
    expect(r.shown.at(-1)!.picture).toContain(`st:${secondStation}`)
    r.app.action('down'); await r.clock.run(200)
    const thirdStation = r.shown.at(-1)!.state.pickedStation!
    expect(thirdStation).not.toBe(secondStation)
    // Phone picks secondStation back -> glasses > cursor and radar picture follow with 0 rebuilds
    r.app.pickStation(secondStation); await r.clock.run(200)
    expect(r.glasses.of('rebuild').length).toBe(stRebuilds)
    expect(r.shown.at(-1)!.state.pickedStation).toBe(secondStation)
    expect(r.shown.at(-1)!.picture).toContain(`st:${secondStation}`)
    // Lens Even menu switches back to Rides -> phone state reflects lensTab 'rides'
    r.app.menu(MENU.rides.id); await r.clock.run(400)
    expect(r.shown.at(-1)!.state.lensTab).toBe('rides')
    expect(r.lens().head).toBe('Powell & Market')
  })
})

describe('a locked phone, and coming back', () => {
  test('a page that slept five minutes wakes at the right moment of the replay and sends everything again, both halves too', async () => {
    const r = rig({ open: { place: 'geary-leavenworth' } })
    await r.start(); await r.run(10)
    const texts = r.glasses.of('text').length, images = r.glasses.of('image').length
    r.clock.asleep(300_000)
    await r.run(1)
    expect(r.notes.some((n) => n.startsWith('slept 5 min'))).toBe(true)
    await r.run(1)
    expect(new Set(r.glasses.of('text').slice(texts).map((c) => c.name))).toEqual(new Set(TEXT_BOXES))
    expect(r.images(images).slice(0, 2)).toEqual(['top', 'bottom'])
    expect(r.sec()).toBe(132)             // 312 s after the start of a replay of 3 minutes is 132 s into its second run: read from the wall clock, not counted
  })
  test('back in front (the host says so, or the page is shown again): both halves go again, even unchanged', async () => {
    const r = rig({ rhythm: 'steady' })
    await r.start(); await r.run(1)
    let n = r.glasses.of('image').length
    r.app.action('foreground'); await r.clock.run(300)
    expect(r.images(n)).toEqual(['top', 'bottom'])
    n = r.glasses.of('image').length
    r.app.visible(false); r.app.visible(true); await r.clock.run(300)
    expect(r.images(n)).toEqual(['top', 'bottom'])
    expect(r.notes).toEqual([])
  })
  test('the host\'s "background" only saves: the radar goes on', async () => {
    const r = rig()
    await r.start(); r.app.action('background'); await r.run(6)
    expect(r.sec()).toBe(6); expect(r.sends.length).toBeGreaterThanOrEqual(3)
  })
})

describe('glasses that do not take what is sent', () => {
  test('a half that is refused once is sent again by itself; nothing is reported', async () => {
    const r = rig({ rhythm: 'steady' })
    r.glasses.plan.image = (_c, nth) => (nth === 2 ? 'sendFailed' : undefined)
    await r.start(); await r.clock.run(2000)
    expect(r.images()).toEqual(['top', 'bottom', 'bottom'])
    expect(r.sends.map((s) => s.ok)).toEqual([false, true]); expect(r.notes).toEqual([])
  })
  test('a half that is refused again and again is reported, and tried again until the glasses take it', async () => {
    const r = rig({ rhythm: 'steady' })
    r.glasses.plan.image = (c) => (c.name === 'bottom' && c.at - T0 < 4500 ? 'sendFailed' : undefined)
    await r.start(); await r.run(4)
    expect(r.notes.some((n) => n.startsWith('picture ') && n.includes('sendFailed'))).toBe(true)
    expect(r.sends.some((s) => s.ok)).toBe(false)
    await r.run(8)
    expect(r.sends.at(-1)!.ok).toBe(true); expect(r.glasses.page.image).not.toBeNull()
    expect(r.images().filter((n) => n === 'top').length).toBeLessThan(r.images().filter((n) => n === 'bottom').length)     // the upper half was not sent again each time
  })
  test('a bridge that takes no page (a desktop browser): the phone page runs alone, on the browser\'s storage, and says so', async () => {
    const r = rig()
    r.glasses.plan.create = () => 1; r.glasses.plan.rebuild = () => false
    await r.start(); r.app.action('down'); await r.run(3)
    expect(r.on).toEqual([false]); expect(r.glasses.of('image').length).toBe(0); expect(r.glasses.of('write').length).toBe(0)
    expect(r.sec()).toBe(3); expect(r.shown.at(-1)!.picture.split('|').at(-1)).toBe('RECORDED 11:52am'); expect(r.shown.at(-1)!.state.core.pick).not.toBeNull()
    expect(JSON.parse(r.stored.v!).pick).toBe(r.shown.at(-1)!.state.core.pick)
    expect(r.notes.length).toBe(1); expect(r.notes[0]).toContain('No glasses took it')
  })
  test('no bridge at all: the same, and the phone page gets the radar to draw', async () => {
    const r = rig()
    await r.app.noGlasses(); await r.run(3)
    const m = r.shown.at(-1)!
    expect(m.levels.length).toBe(288 * 288); expect(m.levels.some((v) => v > 0)).toBe(true); expect(m.picture).toMatch(/^powell-market\|0\|\d+\|457\.2\|\|RECORDED 11:52am$/)
    expect(m.text.head).toMatch(/^Powell & Market/); expect(m.periodSec).toBe(2); expect(m.sight.kind).toBe('answer')
    expect(r.on).toEqual([false])
  })
})

describe('the same app on the live source (a fake network; the built app on this branch runs it against Transitous)', () => {
  const raw = Bun.file(new URL(`../fixtures/${SF.file}`, import.meta.url)).json()
  async function live(contact: string) {
    const clock = fakeClock(SF.answeredAt * 1000), glasses = fakeHost(clock), asked: string[] = [], shown: Shown[] = [], answer = await raw, phone = { asked: 0 }
    const source = liveSource({ contact, version: '0.1.0', sleep: clock.sleep, now: clock.now, where: async () => { phone.asked++; return SF.centre }, fetch: async (url) => { asked.push(url); await clock.sleep(200); return { ok: true, status: 200, json: async () => answer } } })
    const app = createRideRadar({ now: clock.now, sleep: clock.sleep, source, rhythm: 'paced', local: { read: () => null, write: () => {} }, ui: { show: (m) => shown.push(m), note: () => {} } })
    const run = async (sec: number) => { for (let i = 0; i < sec; i++) { app.tick(); await clock.run(1000) } }
    const start = async () => { const p = app.attach(glasses.host); await clock.run(1000); await p }
    return { clock, glasses, asked, shown, app, run, start, phone }
  }
  const SITE = 'https://example.org/ride-radar'
  test('first the lens says it waits for the position, then the radar is there, named for where the wearer is, marked LIVE', async () => {
    const r = await live(SITE)
    const attached = r.app.attach(r.glasses.host); await r.clock.run(10)
    const first = Object.fromEntries(r.glasses.calls[0]!.page!.filter((b): b is TextBox => b.kind === 'text' && !b.capture).map((b) => [b.name, b.content]))
    expect(first.head).toBe('Ride Radar'); expect(first.list).toBe('Waiting for your\nposition from the\nphone...'); expect(first.sub).toBe('No rides to show yet')
    await r.clock.run(990); await attached; await r.run(3)
    expect(r.asked.length).toBe(1)
    expect(r.glasses.page.text.head).toBe('Near you'); expect(r.shown.at(-1)!.mark).toBeNull()
    const m = r.shown.at(-1)!
    let corner = 0; for (let y = 272; y < 288; y++) for (let x = 0; x < 60; x++) corner += m.levels[y * 288 + x]! ? 1 : 0
    expect(corner).toBe(0)                                                                // quiet corner when live and fresh
    await r.run(180)
    expect(r.asked.length).toBe(2)
  })
  test('with no website to name, the same app asks nothing and says so; the ring is still answered', async () => {
    for (const contact of ['', 'radar@example.org']) {
      const r = await live(contact)
      await r.start(); await r.run(5)
      r.app.action('tap'); await r.run(1)
      expect(r.asked).toEqual([]); expect(r.phone.asked).toBe(0)
      expect(r.glasses.page.text.list).toBe('Live data is not set up.\nNothing is asked.'); expect(r.glasses.page.text.sub).toBe('Ring seen. No data yet.'); expect(r.glasses.page.text.hint!.trim()).toBe(LEGEND)
      r.app.action('back'); await r.run(1)
      expect(r.glasses.of('exit').length).toBe(1)
    }
  })
  test('nothing is asked without glasses or after exit; a hidden phone page keeps live updates running', async () => {
    const alone = await live(SITE)
    await alone.app.noGlasses(); await alone.run(400)
    for (const a of ['down', 'tap', 'foreground'] as const) { alone.app.action(a); await alone.run(1) }
    expect(alone.asked).toEqual([]); expect(alone.phone.asked).toBe(0)                    // a plain browser: the phone page alone

    const hidden = await live(SITE)
    await hidden.start(); await hidden.run(5)
    expect(hidden.asked.length).toBe(1)
    hidden.app.visible(false); const looks = hidden.phone.asked
    await hidden.run(600)
    // Locking an iPhone fires visibilityState === 'hidden' while the app is still live on the glasses:
    // keep polling location and Transitous on the normal rhythm (askAgainSec / gapSec), without pausing.
    expect(hidden.asked.length).toBe(4)                                                   // 1 + 3 refreshes over 600 s at 170 s rhythm
    expect(hidden.phone.asked).toBeGreaterThan(looks)
    const allTexts = hidden.shown.map((m) => [m.text.head, m.text.list, m.text.sub, m.text.hint].join('\n')).join('\n')
    expect(allTexts).not.toContain('Paused.')
    expect(allTexts).not.toContain('Glasses disconnected')
    expect(allTexts).not.toContain('Ride Radar closed')
    hidden.app.visible(true); await hidden.run(2)
    expect(hidden.asked.length).toBe(4)                                                   // last answer is still fresh, respects gapSec

    const gone = await live(SITE)
    await gone.start(); await gone.run(5)
    gone.app.action('exit'); const seen = gone.phone.asked
    await gone.run(600); gone.app.action('down'); await gone.run(5)
    expect(gone.asked.length).toBe(1); expect(gone.phone.asked).toBe(seen)
  })
  test('where nothing moves, the lens says how far it looked; a failed update names its next try under the list', async () => {
    // A TEST CONSTRUCT: an empty answer, as Transitous gives for a box with no trip in it
    const clock = fakeClock(SF.answeredAt * 1000), glasses = fakeHost(clock), net = { mode: 'ok' as 'ok' | 503 }, calls: number[] = []
    const source = liveSource({ contact: SITE, version: '0.1.0', sleep: clock.sleep, now: clock.now, where: async () => SF.centre,
      fetch: async () => { calls.push(clock.now()); await clock.sleep(200); return net.mode === 'ok' ? { ok: true, status: 200, json: async () => [] } : { ok: false, status: 503, json: async () => ({}) } } })
    const app = createRideRadar({ now: clock.now, sleep: clock.sleep, source, rhythm: 'paced', local: { read: () => null, write: () => {} }, ui: { show: () => {}, note: () => {} } })
    const run = async (sec: number) => { for (let i = 0; i < sec; i++) { app.tick(); await clock.run(1000) } }
    const p = app.attach(glasses.host); await clock.run(1000); await p; await run(3)
    expect(glasses.page.text.head).toBe('Near you'); expect(glasses.page.text.sub).toBe('No rides within 4 mi'); expect(glasses.page.text.hint!.trim()).toBe(LEGEND)
    app.unit('m'); await run(2)
    expect(glasses.page.text.sub).toBe('No rides within 8 km')
    net.mode = 503; await run(175)
    expect(calls.length).toBe(2)
    const next = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(calls[1]! + 120_000)).replace(' ', '').toLowerCase()
    expect(glasses.page.text.hint).toBe(`No update. Retry ${next}`); expect(Object.keys(glasses.page.text)).not.toContain('age')
  })
  test('0.4.0: a radius picked in the glasses\' menu sizes the next request; a pin from the phone page centres the radar and stops the position questions; "Center on me" in the menu ends it', async () => {
    const r = await live(SITE)
    await r.start(); await r.run(3)
    expect(r.asked.length).toBe(1); expect(r.glasses.page.text.head).toBe('Near you')
    const half = (u: string) => { const q = new URL(u).searchParams, [a, b] = [q.get('min')!, q.get('max')!].map((x) => Number(x.split(',')[0])); return Math.round((Math.abs(a! - b!) * 110_540) / 2 / 100) * 100 }
    expect(half(r.asked[0]!)).toBe(1000)
    r.app.menu(MENU.radius); r.app.action('up'); r.app.action('tap'); await r.run(3)          // Radius modal -> wrap up to 4 mi -> tap
    expect(r.glasses.page.text.head).toBe('Near you'); expect(r.glasses.page.menu!.map((e) => e.name)).toContain('Radius: 4 mi')
    expect(r.asked.length).toBe(1)                                                            // two minutes have not passed
    await r.run(120); expect(r.asked.length).toBe(2); expect(half(r.asked[1]!)).toBe(8000)
    const asked = r.phone.asked, pin = { name: 'Geary/Powell', lat: 37.78744, lon: -122.40854 }
    r.app.pin(pin); await r.run(3)
    expect(r.glasses.page.text.head).toBe('Near Geary/Powell'); expect(r.glasses.page.menu!.map((e) => e.name)).toContain('Center on me')
    await r.run(400); expect(r.phone.asked).toBe(asked)                                         // no position question while pinned
    expect(JSON.parse(r.glasses.storage[SAVE_KEY]!)).toMatchObject({ circle: 4, pin })
    r.app.menu(3); await r.run(25)                                                            // "Center on me"
    expect(r.phone.asked).toBeGreaterThan(asked); expect(r.glasses.page.text.head).toBe('Near you'); expect(r.glasses.page.menu!.map((e) => e.name)).not.toContain('Center on me')
  })
  test('the host\'s "background" alone stops nothing: it is also sent when the host\'s own menu closes', async () => {
    const r = await live(SITE)
    await r.start(); r.app.action('background'); await r.run(200)
    expect(r.asked.length).toBe(2)
  })
})
