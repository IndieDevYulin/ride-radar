// The live source (src/live.ts), against the recorded answer and a fake network. No request leaves this machine:
// `fetch` here is a function of this file. Nothing in the repository has ever asked Transitous with this code.
import { describe, expect, test } from 'bun:test'
import { page, start, tick } from '../core/app.ts'
import { dist, toXY, type LatLon } from '../core/geo.ts'
import { within } from '../core/radar.ts'
import { vehiclesAt } from '../core/trips.ts'
import { PLACES } from '../fixtures/places.ts'
import { IDENTITY_HEADER, LIVE, TRANSITOUS, TRIPS_PATH, USUAL_PER_HOUR, WORST_PER_HOUR, identity, liveSource, readAnswer, requestHeaders, tripsUrl, websiteOf } from '../src/live.ts'
import type { Sight } from '../src/source.ts'
import { fakeClock } from './kit/fakes.ts'
import { recorded } from './load.ts'

type Answer = Extract<Sight, { kind: 'answer' }>
const raw = async (id: string) => Bun.file(new URL(`../fixtures/${PLACES.find((p) => p.id === id)!.file}`, import.meta.url)).json()
const SF = await raw('powell-market'), sf = await recorded('powell-market')
const WHERE = { place: 'here', startedAt: 0 }, SITE = 'https://example.org/ride-radar'
/** a point `m` metres east of another */
const east = (p: LatLon, m: number): LatLon => ({ lat: p.lat, lon: p.lon + m / (111_320 * Math.cos((p.lat * Math.PI) / 180)) })
const lines = (s: Sight) => (s as { lines: string[] }).lines

function rig(o: { contact?: string; answer?: unknown; at?: number; centre?: LatLon | null; lens?: boolean } = {}) {
  const clock = fakeClock((o.at ?? sf.place.answeredAt) * 1000)
  const net = { mode: 'ok' as 'ok' | 'offline' | 'hang' | number, answer: o.answer ?? SF, calls: [] as { url: string; headers: Record<string, string>; at: number }[] }
  const phone = { centre: o.centre === undefined ? sf.place.centre : o.centre, asked: 0, breaks: false }
  const source = liveSource({
    contact: o.contact ?? SITE, version: '0.1.0', sleep: clock.sleep, now: clock.now,
    where: async () => { phone.asked++; if (phone.breaks) throw new Error('bridge gone'); return phone.centre },
    fetch: async (url, init) => {
      net.calls.push({ url, headers: init.headers, at: clock.now() })
      await clock.sleep(50)
      if (net.mode === 'hang') return new Promise<never>(() => {})
      if (net.mode === 'offline') throw new TypeError('Failed to fetch')
      if (typeof net.mode === 'number') return { ok: false, status: net.mode, json: async () => ({}) }
      return { ok: true, status: 200, json: async () => net.answer }
    },
  })
  if (o.lens !== false) source.onLens(true)
  /** one step at the clock's moment; the clock then runs for `ms` (a request here takes 50 ms) */
  const step = async (why: 'tick' | 'wake' | 'gesture' = 'tick', ms = 100) => { const p = source.step(clock.now(), why); await clock.run(ms); return p }
  /** `sec` seconds of an app on the lens: a step each second */
  const live = async (sec: number) => { for (let i = 0; i < sec; i++) { await step('tick', 100); clock.asleep(900) } }
  const sight = () => source.sight(clock.now(), WHERE)
  /** the seconds between each request and the one before it */
  const gaps = () => net.calls.slice(1).map((c, i) => Math.round((c.at - net.calls[i]!.at) / 1000))
  const centreOf = (url: string): LatLon => { const u = new URL(url), [s, e] = u.searchParams.get('min')!.split(',').map(Number), [n, w] = u.searchParams.get('max')!.split(',').map(Number); return { lat: (s! + n!) / 2, lon: (e! + w!) / 2 } }
  const halfOf = (url: string) => { const u = new URL(url), s = Number(u.searchParams.get('min')!.split(',')[0]), n = Number(u.searchParams.get('max')!.split(',')[0]); return Math.round(((n - s) * 110_540) / 2 / 100) * 100 }
  return { clock, net, phone, source, step, live, sight, gaps, centreOf, halfOf }
}

describe('the request', () => {
  test('one address: the box around the wearer, a span of time, a zoom, on Transitous', () => {
    const url = new URL(tripsUrl({ lat: 37.7847, lon: -122.4079 }, 1000, 1796759520, 1796759820))
    expect(url.origin).toBe(TRANSITOUS); expect(url.origin).toBe('https://api.transitous.org'); expect(url.pathname).toBe(TRIPS_PATH); expect(url.pathname).toBe('/api/v5/map/trips')
    expect([...url.searchParams.keys()].sort()).toEqual(['endTime', 'max', 'min', 'startTime', 'zoom'])
    const [south, east] = url.searchParams.get('min')!.split(',').map(Number), [north, west] = url.searchParams.get('max')!.split(',').map(Number)
    expect(south).toBeLessThan(37.7847); expect(north).toBeGreaterThan(37.7847); expect(east).toBeGreaterThan(-122.4079); expect(west).toBeLessThan(-122.4079)     // min: the lower right corner, max: the upper left one
    expect(Math.abs((north! - south!) * 110_540 - 2000)).toBeLessThan(3)
    expect(Math.abs((east! - west!) * 111_320 * Math.cos((37.7847 * Math.PI) / 180) - 2000)).toBeLessThan(3)
    expect(url.searchParams.get('startTime')).toBe('2026-12-08T19:52:00Z'); expect(url.searchParams.get('endTime')).toBe('2026-12-08T19:57:00Z')
    expect(Number(url.searchParams.get('zoom'))).toBeGreaterThanOrEqual(13)
  })
  test('the app names itself as the usage page asks: the application, the version, a way of contact', () => {
    expect(identity(SITE, '0.1.0')).toBe('RideRadar/0.1.0 (+https://example.org/ride-radar)')
    expect(IDENTITY_HEADER).toBe('User-Agent')
    expect(requestHeaders(SITE, '0.1.0')).toEqual({ 'User-Agent': 'RideRadar/0.1.0 (+https://example.org/ride-radar)' })
  })
  test('the contact is the address of a public website, never an e-mail address', () => {
    for (const ok of ['https://example.org', 'https://example.org/ride-radar', ' https://code.example.org/someone/ride-radar ']) expect(websiteOf(ok)).toBe(ok.trim())
    for (const no of ['', '   ', 'radar@example.org', 'mailto:radar@example.org', 'https://someone@example.org/', 'https://example.org/?mail=a@b.org', 'http://example.org', 'example.org', 'https://localhost', 'https://example.org/a b']) expect(websiteOf(no)).toBeNull()
  })
  test('an answer is read as core reads it; anything that is not a list of trip pieces is refused', () => {
    expect(readAnswer(SF)).toEqual(sf.segs); expect(readAnswer([])).toEqual([])
    for (const junk of [null, {}, { error: 'Too Many Requests' }, 'busy', 42]) expect(() => readAnswer(junk)).toThrow('not a list')
    expect(() => readAnswer([{ hello: 1 }, { hello: 2 }])).toThrow('no trip piece')
  })
})

describe('without a website to name, nothing is asked', () => {
  test('an empty contact, an e-mail address, a plain host: no request, no question to the phone, and the lens says so', async () => {
    for (const contact of ['', '   ', 'radar@example.org', 'mailto:radar@example.org', 'example.org', 'http://example.org']) {
      const r = rig({ contact })
      for (const why of ['tick', 'wake', 'gesture'] as const) { expect(await r.step(why)).toBe(false); r.clock.asleep(600_000) }
      r.source.onLens(false); r.source.onLens(true); expect(await r.step('wake')).toBe(false)
      expect(r.net.calls).toEqual([]); expect(r.phone.asked).toBe(0); expect(r.source.asked()).toEqual([])
      expect(r.sight()).toEqual({ kind: 'none', lines: ['Live data is not set up.', 'Nothing is asked.'] })
    }
  })
})

describe('nothing is asked while the app is not on the lens', () => {
  test('a source starts off the lens: until it is told otherwise there is no request and no question to the phone', async () => {
    const r = rig({ lens: false })
    for (const why of ['tick', 'wake', 'gesture'] as const) { expect(await r.step(why)).toBe(false); r.clock.asleep(300_000) }
    expect(r.net.calls).toEqual([]); expect(r.phone.asked).toBe(0)
    r.source.onLens(true)
    expect(await r.step('wake')).toBe(true); expect(r.net.calls.length).toBe(1)
  })
  test('off the lens for a quarter of an hour: nothing. Back on it: one request, because the answer is old', async () => {
    const r = rig(); await r.live(30)
    r.source.onLens(false)
    const asked = r.phone.asked
    for (let i = 0; i < 90; i++) { r.clock.asleep(10_000); expect(await r.step(i % 2 ? 'tick' : 'wake')).toBe(false) }
    expect(r.net.calls.length).toBe(1); expect(r.phone.asked).toBe(asked)
    r.source.onLens(true)
    expect(await r.step('wake')).toBe(true); expect(r.net.calls.length).toBe(2)
  })
  test('off and on again within the answer\'s first minutes asks nothing new', async () => {
    const r = rig(); await r.live(20)
    for (let i = 0; i < 10; i++) { r.source.onLens(false); r.clock.asleep(3000); r.source.onLens(true); await r.step('wake'); r.clock.asleep(3000) }
    expect(r.net.calls.length).toBe(1)
  })
})

describe('on the lens, with a website to name', () => {
  test('the first step asks the phone where it is, then Transitous once, naming the app', async () => {
    const r = rig()
    expect(r.sight()).toEqual({ kind: 'none', lines: ['Asking Transitous for', 'rides near you...'] })
    expect(await r.step()).toBe(true)
    expect(r.phone.asked).toBe(1); expect(r.net.calls.length).toBe(1)
    const t0 = sf.place.answeredAt
    expect(r.net.calls[0]!.url).toBe(tripsUrl(sf.place.centre, 1000, t0, t0 + LIVE.windowSec))
    expect(r.net.calls[0]!.headers).toEqual({ 'User-Agent': 'RideRadar/0.1.0 (+https://example.org/ride-radar)' })
    expect(r.source.asked()).toEqual([r.net.calls[0]!.url])
  })
  test('the answer is a sight like a recording\'s: the place is where the wearer stands, the clock is the wall clock', async () => {
    const r = rig(); await r.step()
    const s = r.sight() as Answer, t0 = sf.place.answeredAt
    expect(s.kind).toBe('answer'); expect(s.lap).toBe(0); expect(s.t).toBe(r.clock.now() / 1000); expect(s.segs).toEqual(sf.segs)
    expect(s.place).toEqual({ id: 'here', name: 'Near you', centre: sf.place.centre, source: 'Transitous', answeredAt: t0, until: t0 + 300 })
    const p = page(tick(start(s.place), s.place, s.segs, s.t), s.place, s.segs)
    expect(p.placed.length).toBeGreaterThanOrEqual(3); expect(p.texts.at(-1)!.text).toMatch(/^Transitous - \d+ s old$/)
    expect(r.source.kind).toBe('live'); expect(r.source.mark).toBeNull(); expect(r.source.places).toEqual([])
  })
  test('one answer moves the dots for 170 s: no second request before, whatever the ring and the clock do', async () => {
    const r = rig(); await r.step()
    for (let s = 7; s < LIVE.askAgainSec; s += 7) { r.clock.asleep(7000 - 100); await r.step(s % 2 ? 'tick' : 'gesture') }
    expect(r.net.calls.length).toBe(1)
    expect(r.phone.asked).toBeGreaterThanOrEqual(7); expect(r.phone.asked).toBeLessThanOrEqual(10)      // the phone says where it is every 20 s: no request to anyone
    r.clock.asleep(7000); await r.step()
    expect(r.net.calls.length).toBe(2); expect(r.gaps()[0]).toBeGreaterThanOrEqual(LIVE.askAgainSec)
  })
  test('the new answer comes before the lens would call the old one OLD', async () => {
    const r = rig(); const ages: string[] = []
    for (let s = 0; s < 400; s++) { await r.step(); const x = r.sight() as Answer; ages.push(page(tick(start(x.place), x.place, x.segs, x.t), x.place, x.segs).texts.at(-1)!.text); r.clock.asleep(900) }
    expect(ages.some((a) => a.startsWith('OLD'))).toBe(false); expect(ages).toContain('Transitous - 3 min old'); expect(r.net.calls.length).toBe(3)
  })
  test('never two requests at once', async () => {
    const r = rig()
    const first = r.source.step(r.clock.now(), 'tick'), second = r.source.step(r.clock.now(), 'gesture')
    await r.clock.run(100)
    expect(await second).toBe(false); expect(await first).toBe(true); expect(r.net.calls.length).toBe(1)
  })
})

describe('how many requests one wearer can cause in an hour', () => {
  test('the two figures the README states', () => { expect(WORST_PER_HOUR).toBe(30); expect(USUAL_PER_HOUR).toBe(22) })
  test('standing still with the app on the lens the whole hour: one request every 170 s, 22 in the hour', async () => {
    const r = rig(); await r.live(3600)
    expect(r.net.calls.length).toBe(USUAL_PER_HOUR)
    expect(new Set(r.gaps())).toEqual(new Set([LIVE.askAgainSec]))
  })
  test('a look of five minutes: 2 requests', async () => {
    const r = rig(); await r.live(300)
    expect(r.net.calls.length).toBe(2)
  })
  test('the worst case, riding fast the whole hour (600 m further at every look of the phone): never two requests within two minutes, so at most 30', async () => {
    const r = rig(); let p = sf.place.centre
    for (let s = 0; s < 3600; s++) { if (s % 20 === 0) { p = east(p, 600); r.phone.centre = p } await r.step('tick', 100); r.clock.asleep(900) }
    expect(r.net.calls.length).toBeLessThanOrEqual(WORST_PER_HOUR); expect(r.net.calls.length).toBeGreaterThan(USUAL_PER_HOUR)
    expect(Math.min(...r.gaps())).toBe(LIVE.gapSec)                                        // the limit is reached, and held
    // (fewer than 30 here: far from the recording's streets the box holds no rides and widens, and a wider box is left later)
    expect(r.net.calls.map((c) => r.halfOf(c.url)).at(-1)).toBe(8000)
  })
  test('the same wearer with a ring that never rests and a page that wakes every second: still 30', async () => {
    const r = rig(); let p = sf.place.centre
    for (let s = 0; s < 3600; s++) {
      if (s % 20 === 0) { p = east(p, 600); r.phone.centre = p }
      void r.source.step(r.clock.now(), 'gesture'); await r.clock.run(30); r.source.onLens(false); r.source.onLens(true); await r.step('wake', 70); r.clock.asleep(900)
    }
    expect(r.net.calls.length).toBeLessThanOrEqual(WORST_PER_HOUR)
    for (const g of r.gaps()) expect(g).toBeGreaterThanOrEqual(LIVE.gapSec)
  })
  test('a service that does not answer is asked less and less: after 2, 4, 8, 16 and 16 minutes, 6 requests in the hour', async () => {
    const r = rig(); r.net.mode = 'offline'
    await r.live(3600)
    expect(r.gaps()).toEqual([120, 240, 480, 960, 960]); expect(r.net.calls.length).toBe(6)
  })
  test('a wearer on the move and a service that fails: the longer waits hold', async () => {
    const r = rig(); r.net.mode = 503; let p = sf.place.centre
    for (let s = 0; s < 3600; s++) { if (s % 20 === 0) { p = east(p, 600); r.phone.centre = p } await r.step('tick', 100); r.clock.asleep(900) }
    expect(r.gaps()).toEqual([120, 240, 480, 960, 960])
  })
})

describe('the wearer moves', () => {
  test('the radar\'s centre follows the phone between requests', async () => {
    const r = rig(); await r.live(5)
    r.phone.centre = east(sf.place.centre, 60)
    await r.live(25)
    const s = r.sight() as Answer
    expect(s.kind).toBe('answer'); expect(s.place.centre).toEqual(east(sf.place.centre, 60)); expect(r.net.calls.length).toBe(1)
  })
  test('a walk of 300 m stays inside the answer\'s area: no request because of it', async () => {
    const r = rig(); await r.live(5)
    r.phone.centre = east(sf.place.centre, 300)
    await r.live(160)
    expect(r.net.calls.length).toBe(1)
  })
  test('600 m from where the answer was asked for, the wearer has left its middle: a new answer is asked around the new position, once two minutes have passed', async () => {
    const r = rig(); await r.live(5)
    r.phone.centre = east(sf.place.centre, 600)
    await r.live(100)
    expect(r.net.calls.length).toBe(1)                                                    // not yet: the gap
    await r.live(30)
    expect(r.net.calls.length).toBe(2); expect(r.gaps()[0]).toBeGreaterThanOrEqual(LIVE.gapSec); expect(r.gaps()[0]).toBeLessThan(LIVE.askAgainSec)
    expect(dist(toXY(r.centreOf(r.net.calls[1]!.url), east(sf.place.centre, 600)))).toBeLessThan(3)
  })
  test('outside the answer\'s area altogether, nothing is drawn from it: the lens says so', async () => {
    const r = rig(); await r.live(5)
    r.net.mode = 'offline'; r.phone.centre = east(sf.place.centre, 1500)
    await r.live(40)
    expect(r.sight().kind).toBe('none'); expect(lines(r.sight()).slice(0, 2)).toEqual(['You have left the area', 'of the last answer.']); expect(lines(r.sight())[2]).toMatch(/^Next try \d\d:\d\d\.$/)
  })
  test('a phone that loses its position for a while: the wearer stays where they were last seen', async () => {
    const r = rig(); await r.live(5)
    r.phone.centre = null
    await r.live(60)
    expect(r.sight().kind).toBe('answer'); expect((r.sight() as Answer).place.centre).toEqual(sf.place.centre)
  })
})

describe('when Transitous does not answer', () => {
  test('while the old answer still covers the moment, the radar goes on from it, and says how old it is', async () => {
    const r = rig(); await r.step()
    r.net.mode = 503
    r.clock.asleep(200_000); expect(await r.step()).toBe(true)
    const s = r.sight() as Answer
    expect(s.kind).toBe('answer'); expect(s.place.answeredAt).toBe(sf.place.answeredAt)
    expect(page(tick(start(s.place), s.place, s.segs, s.t), s.place, s.segs).texts.at(-1)!.text).toBe('OLD: Transitous 3 min')
  })
  test('past the answer\'s span nothing is drawn from it: the lens says since when, and when the next try is', async () => {
    const r = rig(); await r.step()
    r.net.mode = 'offline'
    r.clock.asleep((LIVE.windowSec + 5) * 1000); await r.step()
    const s = r.sight()
    expect(s.kind).toBe('none')
    expect(lines(s)[0]).toBe('No new answer from'); expect(lines(s)[1]).toMatch(/^Transitous since \d\d:\d\d\.$/); expect(lines(s)[2]).toMatch(/^Next try \d\d:\d\d\.$/)
  })
  test('with no answer ever, the lens says so and names the next try', async () => {
    const r = rig(); r.net.mode = 'offline'
    expect(await r.step()).toBe(true)
    expect(lines(r.sight()).slice(0, 2)).toEqual(['No answer from', 'Transitous.']); expect(lines(r.sight())[2]).toMatch(/^Next try \d\d:\d\d\.$/)
  })
  test('a request that hangs is given up after 8 s and counts as a failure', async () => {
    const r = rig(); r.net.mode = 'hang'
    const asking = r.source.step(r.clock.now(), 'tick')
    await r.clock.run(LIVE.timeoutMs - 100); expect(r.sight()).toEqual({ kind: 'none', lines: ['Asking Transitous for', 'rides near you...'] })
    await r.clock.run(200); expect(await asking).toBe(true)
    expect(r.net.calls.length).toBe(1); expect(lines(r.sight())[0]).toBe('No answer from')
    r.clock.asleep(60_000); await r.step(); expect(r.net.calls.length).toBe(1)             // not before two minutes have passed
  })
  test('a refusal (429) and an error page are failures, never an empty street', async () => {
    const limited = rig(); limited.net.mode = 429
    await limited.step(); expect(limited.sight().kind).toBe('none'); expect(limited.net.calls.length).toBe(1)
    const page = rig({ answer: { error: 'maintenance' } })
    await page.step(); expect(page.sight().kind).toBe('none'); expect(page.net.calls.length).toBe(1)
  })
})

describe('the phone\'s position', () => {
  test('no position from the phone: nothing is asked of Transitous, the lens says what to do, and the phone is asked again 20 s later', async () => {
    const r = rig({ centre: null })
    expect(await r.step()).toBe(true)
    expect(r.net.calls).toEqual([]); expect(r.phone.asked).toBe(1)
    expect(r.sight()).toEqual({ kind: 'none', lines: ['No position from the', 'phone. Allow location', 'for Ride Radar in the', 'Even app.'] })
    r.clock.asleep(10_000); expect(await r.step()).toBe(false); expect(r.phone.asked).toBe(1)
    r.phone.centre = sf.place.centre; r.clock.asleep(10_000)
    expect(await r.step()).toBe(true); expect(r.phone.asked).toBe(2); expect(r.net.calls.length).toBe(1); expect(r.sight().kind).toBe('answer')
  })
  test('a phone that breaks while it is asked does not break the app, and nothing is asked of Transitous', async () => {
    const r = rig(); r.phone.breaks = true
    expect(await r.step()).toBe(true); expect(r.net.calls).toEqual([]); expect(lines(r.sight())[0]).toBe('No position from the')
    r.phone.breaks = false; r.clock.asleep(20_000)
    expect(await r.step()).toBe(true); expect(r.net.calls.length).toBe(1)
  })
  test('too few rides in the box: the next request, when it is due, asks for a wider one, and the box is kept', async () => {
    // A TEST CONSTRUCT: the recorded answer cut down to the trip pieces of the two rides nearest the corner, as a quiet
    // place would answer. Two rides are fewer than the three the radar wants, however wide the box.
    const two = within(vehiclesAt(sf.segs, sf.place.answeredAt), sf.place.centre, 500).slice(0, 2).map((v) => v.tripId)
    expect(two.length).toBe(2)
    const r = rig({ answer: (SF as { trips: { tripId: string }[] }[]).filter((p) => two.includes(p.trips[0]!.tripId)) })
    await r.live(520)
    expect(r.net.calls.map((c) => r.halfOf(c.url))).toEqual([1000, 2000, 4000, 8000])      // one step wider each time, never at once
    expect(r.gaps()).toEqual([LIVE.askAgainSec, LIVE.askAgainSec, LIVE.askAgainSec])
    expect((r.sight() as Answer).segs.length).toBeGreaterThan(0)
  })
  test('a busy corner keeps the smallest box', async () => {
    const r = rig(); await r.live(200)
    expect(r.net.calls.map((c) => r.halfOf(c.url))).toEqual([1000, 1000])
  })
})
