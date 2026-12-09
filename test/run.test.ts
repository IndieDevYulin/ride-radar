// The app's whole life against the kit's fakes: a clock that moves only when told to (and can sleep, as a locked
// iPhone's page may), and glasses whose every call is recorded and can be made slow or refused. There is no network in
// this file to fake: the app as shipped has none, and the first block holds that.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { PLACES } from '../fixtures/places.ts'
import { SAVE_KEY } from '../src/app.ts'
import { CONTACT, RHYTHM, SOURCE } from '../src/config.ts'
import type { PairSend } from '../src/halves.ts'
import { checkPage, type TextBox } from '../src/kit/transport.ts'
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

function rig(o: HostOpts & { open?: { place?: string; t?: number }; rhythm?: Rhythm; source?: Source; local?: string | null } = {}) {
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
  const lens = () => glasses.page.text
  const images = (from = 0) => glasses.of('image').slice(from).map((c) => c.name)
  /** a picture's name, taken apart */
  const ticket = (t: string) => { const [place, lap, slot, radius, pick] = t.split('|'); return { place, lap: Number(lap), slot: Number(slot), radius: Number(radius), pick: pick || null } }
  return { clock, glasses, app, shown, notes, sends, on, stored, run, start, lens, images, ticket }
}
const rowsOf = (list: string) => list.split('\n')

describe('0.1.0 as it ships', () => {
  test('the switches: recorded data, no contact, the paced rhythm', () => {
    expect(SOURCE).toBe('recorded'); expect(CONTACT).toBe(''); expect(RHYTHM).toBe('paced')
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
    for (const name of TEXT_BOXES) expect(words[name]!.trim().length).toBeGreaterThan(0)
    expect(words.head).toMatch(/^Powell & Market +500m$/); expect(words.sub).toMatch(/^\d+ near you, estimated$/); expect(rowsOf(words.list!).length).toBe(4)
    expect(words.hint).toBe('Dots = timetable + delay'); expect(words.age).toBe('RECORDED - 0 s old')
    await r.clock.run(990); await attached
  })
  test('the radar follows at once: the upper half, then the lower, each 0.8 to 1.8 KB, one send at a time', async () => {
    const r = rig()
    await r.start()
    expect(r.glasses.of('image').map((c) => c.name)).toEqual(['top', 'bottom'])
    for (const c of r.glasses.of('image')) { expect(c.bytes!).toBeGreaterThan(750); expect(c.bytes!).toBeLessThan(1850) }
    expect(r.glasses.of('image')[0]!.at - T0).toBeLessThan(500)
    expect(r.glasses.mostAtOnce()).toEqual({ text: 1, image: 1 })
    expect(r.on).toEqual([true]); expect(r.glasses.of('create').length).toBe(1); expect(r.glasses.of('rebuild').length).toBe(0)
    expect(r.sends[0]).toMatchObject({ ok: true, sends: [{ half: 'top', result: 'success' }, { half: 'bottom', result: 'success' }] })
    expect(r.ticket(r.sends[0]!.ticket)).toEqual({ place: 'powell-market', lap: 0, slot: SF.answeredAt, radius: 500, pick: null })
  })
  test('every page the app ever makes is one the glasses take', async () => {
    const r = rig()
    await r.start(); await r.run(5); r.app.action('tap'); await r.run(2); r.app.place('geary-leavenworth'); await r.run(3)
    r.clock.asleep(60_000); await r.run(3)
    for (const c of [...r.glasses.of('create'), ...r.glasses.of('rebuild')]) expect(checkPage(c.page!)).toEqual([])
  })
})

describe('the clock', () => {
  test('the words follow each second; at 500 m a new picture goes every 2 s, and never one from ahead of the clock', async () => {
    const r = rig()
    await r.start(); await r.run(20)
    const ages = r.glasses.of('text').filter((c) => c.name === 'age').map((c) => c.content)
    expect(ages.slice(0, 6)).toEqual(['RECORDED - 0 s old', 'RECORDED - 1 s old', 'RECORDED - 2 s old', 'RECORDED - 3 s old', 'RECORDED - 4 s old', 'RECORDED - 5 s old'])   // (the first is sent twice: with the page, and again once the glasses have taken it)
    expect(r.lens().age).toBe('RECORDED - 20 s old')
    const slots = r.sends.map((s) => r.ticket(s.ticket).slot - SF.answeredAt)
    expect(slots).toEqual([0, 2, 4, 6, 8, 10, 12, 14, 16, 18])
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
  test('where few vehicles are near, the circle widens by itself, and the wider circle waits longer between pictures', async () => {
    const r = rig({ open: { place: 'geary-leavenworth', t: 75 } })
    await r.start(); await r.run(75)
    const wait: Record<number, number> = { 500: 2, 1000: 3, 2000: 4 }
    for (const m of r.shown) expect(m.periodSec).toBe(wait[r.ticket(m.picture).radius]!)
    expect(r.sends.map((s) => r.ticket(s.ticket).radius).filter((x, i, a) => x !== a[i - 1])).toEqual([500, 1000, 500])     // widened at once, narrowed at a re-check
    expect(r.glasses.of('text').filter((c) => c.name === 'head').map((c) => c.content!.replace(/ +/g, ' ')).filter((x, i, a) => x !== a[i - 1])).toEqual(['Geary & Leavenworth 500m', 'Geary & Leavenworth 1km', 'Geary & Leavenworth 500m'])
    const wide = r.sends.map((s) => r.ticket(s.ticket)).filter((t) => t.radius > 500 && t.pick == null)
    expect(wide.length).toBeGreaterThan(4)
    for (let i = 1; i < wide.length; i++) if (wide[i]!.radius === wide[i - 1]!.radius) expect(wide[i]!.slot - wide[i - 1]!.slot).toBeGreaterThanOrEqual(wait[wide[i]!.radius]!)
  })
  test('glasses that take long over a picture are given a rest: the pace stretches by itself, and nothing piles up', async () => {
    const r = rig({ ms: { image: 800 } })                // 0.8 s a half, the figure assumed before the measurement
    await r.start(); await r.run(90)
    expect(r.app.took().slice(-3).every((ms) => ms >= 800 && ms <= 1700)).toBe(true)
    expect(r.shown.at(-1)!.periodSec).toBe(5)
    const late = r.sends.filter((s) => r.ticket(s.ticket).slot - SF.answeredAt > 30).map((s) => r.ticket(s.ticket).slot)
    for (let i = 1; i < late.length; i++) expect(late[i]! - late[i - 1]!).toBeGreaterThanOrEqual(5)
    expect(r.glasses.mostAtOnce().image).toBe(1); expect(r.notes).toEqual([])
  })
  test('the steady and the fastest rhythm are one switch away', async () => {
    const steady = rig({ rhythm: 'steady' }); await steady.start(); await steady.run(21)
    expect(steady.sends.map((s) => steady.ticket(s.ticket).slot - SF.answeredAt)).toEqual([0, 5, 10, 15, 20])
    const fastest = rig({ rhythm: 'fastest' }); await fastest.start(); await fastest.run(10)
    expect(fastest.sends.length).toBeGreaterThanOrEqual(10)
  })
  test('the replay starts over at its end: the age is small again and the pictures go on', async () => {
    const r = rig({ open: { place: 'powell-market', t: 170 } })
    await r.start(); await r.run(5)
    expect(r.lens().age).toBe('RECORDED - 3 min old')
    await r.run(10)
    expect(r.lens().age).toMatch(/^RECORDED - [4-7] s old$/)
    expect(r.ticket(r.sends.at(-1)!.ticket).lap).toBe(1)
  })
  test('the two replays of 0.1.0 are three minutes long: the bottom line reaches "3 min old", reads OLD for its last half second, and the replay starts over', async () => {
    for (const ms of [0, 300, 700]) {       // wherever in the second the clock ticks
      const r = rig({ open: { place: 'geary-leavenworth', t: 170 } })
      await r.start(); await r.clock.run(ms); await r.run(30)
      const ages = r.glasses.of('text').filter((c) => c.name === 'age').map((c) => c.content!)
      expect(ages).toContain('RECORDED - 3 min old'); expect(ages.at(-1)).toMatch(/^RECORDED - (1\d|2\d) s old$/)
      const old = ages.filter((a) => a.startsWith('OLD'))
      expect(old.length).toBeLessThanOrEqual(1); if (old.length) expect(old[0]).toBe('OLD: RECORDED 3 min')     // 179.5 s and more round to three minutes
    }
  })
  test('in a longer replay the bottom line turns to OLD by itself at three minutes (a replay stretched for this test)', async () => {
    const r = rig({ source: recordedSource([{ place: { ...STRETCHED, note: '' }, raw: await rawAnswer(STRETCHED.file) }]), open: { t: 170 } })
    await r.start()
    expect(r.lens().head).toMatch(/^Stretched replay +(500m|[1248]km)$/); expect(r.lens().age).toBe('RECORDED - 3 min old')
    await r.run(12)
    expect(r.lens().age).toBe('OLD: RECORDED 3 min')
  })
})

describe('the ring', () => {
  test('scroll down marks the nearest row, and the next picture carries the ring: at once, in the same slot', async () => {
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
  test('tap opens the ride on the same page (no page is made again), tap again goes back', async () => {
    const r = rig()
    await r.start(); r.app.action('down'); r.app.action('tap'); await r.run(1)
    expect(r.lens().hint).toBe('Tap: back to the list'); expect(r.lens().sub).toMatch(/ - (bus|tram|train|cable car|ferry)/); expect(rowsOf(r.lens().list!).at(-1)).toMatch(/^Est\. \d/)
    r.app.action('tap'); await r.run(1)
    expect(r.lens().hint).toBe('Dots = timetable + delay'); expect(rowsOf(r.lens().list!).some((l) => l.startsWith('>'))).toBe(true)
    expect(r.glasses.of('create').length + r.glasses.of('rebuild').length).toBe(1)
  })
  test('double tap: from a ride back to the list; on the radar the system is asked for its exit dialog', async () => {
    const r = rig()
    await r.start(); r.app.action('tap'); await r.run(1)
    r.app.action('back'); await r.run(1)
    expect(r.glasses.of('exit').length).toBe(0); expect(r.lens().hint).toBe('Dots = timetable + delay')
    r.app.action('back'); await r.run(1)
    expect(r.glasses.of('exit').length).toBe(1)
    await r.run(3)
    expect(r.lens().age).toBe('RECORDED - 6 s old')              // the app runs on until the host says it has exited: "cancel" needs nothing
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
    expect(b.app.state().core.pick).toBe(saved.pick); expect(rowsOf(b.lens().list!).some((l) => l.startsWith('>'))).toBe(true)
  })
  test('a broken save is a fresh start at the first place, not a crash', async () => {
    const r = rig({ storage: { [SAVE_KEY]: '{"v":1,"place":' } })
    await r.start()
    expect(r.lens().head).toMatch(/^Powell & Market/); expect(r.notes).toEqual([])
  })
  test('the address can name a recording and a moment in it, whatever was saved', async () => {
    const r = rig({ open: { place: 'geary-leavenworth', t: 60 }, storage: { [SAVE_KEY]: JSON.stringify({ v: 1, place: 'powell-market', startedAt: T0 - 5000, pick: null, view: 'radar' }) } })
    await r.start()
    expect(r.lens().head).toMatch(/^Geary & Leavenworth/); expect(r.lens().age).toBe('RECORDED - 60 s old')
    const odd = rig({ open: { place: 'atlantis', t: -5 } }); await odd.start()
    expect(odd.lens().head).toMatch(/^Powell & Market/); expect(odd.lens().age).toBe('RECORDED - 0 s old')
  })
  test('the phone page\'s picker starts the other recording from its first second; a place that is not offered is ignored', async () => {
    const r = rig()
    await r.start(); await r.run(40)
    r.app.place('geary-leavenworth'); await r.run(2)
    expect(r.lens().head).toMatch(/^Geary & Leavenworth/); expect(r.lens().age).toBe('RECORDED - 1 s old')
    expect(r.ticket(r.sends.at(-1)!.ticket).place).toBe('geary-leavenworth'); expect(r.shown.at(-1)!.state.place).toBe('geary-leavenworth')
    r.app.place('atlantis'); await r.run(1)
    expect(r.lens().head).toMatch(/^Geary & Leavenworth/)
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
    expect(r.lens().age).toBe('RECORDED - 2 min old')             // 312 s after the start of a replay of 3 minutes is 132 s into its second run: read from the wall clock, not counted
    expect(r.glasses.of('create').length + r.glasses.of('rebuild').length).toBe(1)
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
    expect(r.lens().age).toBe('RECORDED - 6 s old'); expect(r.sends.length).toBeGreaterThanOrEqual(3)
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
    expect(r.shown.at(-1)!.text.age).toBe('RECORDED - 3 s old'); expect(r.shown.at(-1)!.state.core.pick).not.toBeNull()
    expect(JSON.parse(r.stored.v!).pick).toBe(r.shown.at(-1)!.state.core.pick)
    expect(r.notes.length).toBe(1); expect(r.notes[0]).toContain('No glasses took it')
  })
  test('no bridge at all: the same, and the phone page gets the radar to draw', async () => {
    const r = rig()
    await r.app.noGlasses(); await r.run(3)
    const m = r.shown.at(-1)!
    expect(m.levels.length).toBe(288 * 288); expect(m.levels.some((v) => v > 0)).toBe(true); expect(m.picture).toMatch(/^powell-market\|0\|\d+\|500\|$/)
    expect(m.text.head).toMatch(/^Powell & Market/); expect(m.periodSec).toBe(2); expect(m.sight.kind).toBe('answer')
    expect(r.on).toEqual([false])
  })
})

describe('the same app on the live source (a fake network: not in 0.1.0)', () => {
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
  test('first the lens says it is asking, then the radar is there, named for where the wearer is, with the service\'s name and no RECORDED', async () => {
    const r = await live(SITE)
    const attached = r.app.attach(r.glasses.host); await r.clock.run(10)
    const first = Object.fromEntries(r.glasses.calls[0]!.page!.filter((b): b is TextBox => b.kind === 'text' && !b.capture).map((b) => [b.name, b.content]))
    expect(first.head).toBe('Ride Radar'); expect(first.sub).toBe('Asking Transitous for'); expect(first.list).toBe('rides near you...')
    await r.clock.run(990); await attached; await r.run(3)
    expect(r.asked.length).toBe(1)
    expect(r.glasses.page.text.head).toMatch(/^Near you +500m$/); expect(r.glasses.page.text.age).toMatch(/^Transitous - \d s old$/)
    const m = r.shown.at(-1)!
    let corner = 0; for (let y = 272; y < 288; y++) for (let x = 0; x < 60; x++) corner += m.levels[y * 288 + x]! ? 1 : 0
    expect(corner).toBe(0)
    await r.run(180)
    expect(r.asked.length).toBe(2)
  })
  test('with no website to name, the same app asks nothing and says so; the ring is still answered', async () => {
    for (const contact of ['', 'radar@example.org']) {
      const r = await live(contact)
      await r.start(); await r.run(5)
      r.app.action('tap'); await r.run(1)
      expect(r.asked).toEqual([]); expect(r.phone.asked).toBe(0)
      expect(r.glasses.page.text.sub).toBe('Live data is not set up.'); expect(r.glasses.page.text.hint).toBe('Ring seen. No data yet.')
      r.app.action('back'); await r.run(1)
      expect(r.glasses.of('exit').length).toBe(1)
    }
  })
  test('nothing is asked while the app is not on the lens: no glasses, a hidden page, after the host says the app exited', async () => {
    const alone = await live(SITE)
    await alone.app.noGlasses(); await alone.run(400)
    for (const a of ['down', 'tap', 'foreground'] as const) { alone.app.action(a); await alone.run(1) }
    expect(alone.asked).toEqual([]); expect(alone.phone.asked).toBe(0)                    // a plain browser: the phone page alone

    const hidden = await live(SITE)
    await hidden.start(); await hidden.run(5)
    expect(hidden.asked.length).toBe(1)
    hidden.app.visible(false); const looks = hidden.phone.asked
    await hidden.run(600)
    expect(hidden.asked.length).toBe(1); expect(hidden.phone.asked).toBe(looks)
    hidden.app.visible(true); await hidden.run(2)
    expect(hidden.asked.length).toBe(2)                                                   // the answer is old by now: one request

    const gone = await live(SITE)
    await gone.start(); await gone.run(5)
    gone.app.action('exit'); const seen = gone.phone.asked
    await gone.run(600); gone.app.action('down'); await gone.run(5)
    expect(gone.asked.length).toBe(1); expect(gone.phone.asked).toBe(seen)
  })
  test('the host\'s "background" alone stops nothing: it is also sent when the host\'s own menu closes', async () => {
    const r = await live(SITE)
    await r.start(); r.app.action('background'); await r.run(200)
    expect(r.asked.length).toBe(2)
  })
})
