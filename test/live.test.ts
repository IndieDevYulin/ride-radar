// The live source (src/live.ts), against the recorded answer and a fake network. No request leaves this machine:
// `fetch` here is a function of this file. Nothing in the repository has ever asked Transitous with this code.
import { describe, expect, test } from 'bun:test'
import { page, start, tick } from '../core/app.ts'
import { dist, toXY, type LatLon } from '../core/geo.ts'
import { within } from '../core/radar.ts'
import { vehiclesAt } from '../core/trips.ts'
import { clockOf, cornerMark } from '../core/words.ts'
import { PLACES } from '../fixtures/places.ts'
import { GRID_M, IDENTITY_HEADER, LIVE, LIVE_MARK, TRANSITOUS, snapCentre, TRIPS_PATH, USUAL_PER_HOUR, WORST_PER_HOUR, identity, liveSource, readAnswer, requestHeaders, tripsUrl, websiteOf } from '../src/live.ts'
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
/** a moment as the lens writes it ("12:31pm"), in this machine's time zone as the phone's */
const at = (ms: number) => clockOf(ms / 1000)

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

describe('Transitous learns the position to about 100 m, the lens keeps the true one', () => {
  const metres = (a: LatLon, b: LatLon) => dist(toXY(a, b))
  test('a centre goes to the nearest point of the grid: never more than half a cell\'s diagonal away, and a grid point stays put', () => {
    expect(GRID_M).toBe(100)
    for (let i = 0; i < 2000; i++) {
      const p = { lat: -60 + ((i * 7.31) % 120), lon: -180 + ((i * 13.7) % 360) }, g = snapCentre(p)
      expect(metres(g, p)).toBeLessThanOrEqual((GRID_M / 2) * Math.SQRT2 + 1)
      expect(snapCentre(g)).toEqual(g)
    }
  })
  test('two wearers 30 m apart in one cell send the same request; the box is still 2 km wide around the grid point', () => {
    const g = snapCentre(sf.place.centre), a = { lat: g.lat + 10 / 110_540, lon: g.lon }, b = east(a, 20)
    expect(snapCentre(a)).toEqual(g); expect(snapCentre(b)).toEqual(g)
    const ra = rig({ centre: a }), rb = rig({ centre: b })
    return Promise.all([ra.step(), rb.step()]).then(() => {
      expect(ra.net.calls[0]!.url).toBe(rb.net.calls[0]!.url)
      expect(metres(ra.centreOf(ra.net.calls[0]!.url), g)).toBeLessThan(2); expect(ra.halfOf(ra.net.calls[0]!.url)).toBe(1000)
    })
  })
  test('what the request carries is the grid point, what the lens is centred on is the phone\'s position', async () => {
    const p = east(sf.place.centre, 37), r = rig({ centre: p }); await r.step()
    const sent = r.centreOf(r.net.calls[0]!.url)
    expect(metres(sent, p)).toBeGreaterThan(1); expect(metres(sent, p)).toBeLessThan(72)
    expect((r.sight() as Answer).place.centre).toEqual(p)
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
    expect(r.sight()).toEqual({ kind: 'none', lines: ['Waiting for your', 'position from the', 'phone...'] })
    expect(await r.step()).toBe(true)
    expect(r.phone.asked).toBe(1); expect(r.net.calls.length).toBe(1)
    const t0 = sf.place.answeredAt
    expect(r.net.calls[0]!.url).toBe(tripsUrl(snapCentre(sf.place.centre), 1000, t0, t0 + LIVE.windowSec))
    expect(r.net.calls[0]!.headers).toEqual({ 'User-Agent': 'RideRadar/0.1.0 (+https://example.org/ride-radar)' })
    expect(r.source.asked()).toEqual([r.net.calls[0]!.url])
  })
  test('the answer is a sight like a recording\'s: the place is where the wearer stands, the clock is the wall clock', async () => {
    const r = rig(); await r.step()
    const s = r.sight() as Answer, t0 = sf.place.answeredAt
    expect(s.kind).toBe('answer'); expect(s.lap).toBe(0); expect(s.t).toBe(r.clock.now() / 1000); expect(s.segs).toEqual(sf.segs)
    expect(s.place).toEqual({ id: 'here', name: 'Near you', centre: sf.place.centre, source: 'LIVE', answeredAt: t0, until: t0 + 300 }); expect(s.note).toBeUndefined()
    const p = page(tick(start(s.place), s.place, s.segs, s.t), s.place, s.segs)
    expect(p.placed.length).toBeGreaterThanOrEqual(3); expect(cornerMark(s.place.source, s.place.answeredAt, p.ageSec, s.place.zone)).toBeNull(); expect(p.old).toBe(false)
    expect(r.source.kind).toBe('live'); expect(r.source.mark).toBe('LIVE'); expect(LIVE_MARK).toBe('LIVE'); expect(r.source.places).toEqual([])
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
    const r = rig(); const ages: number[] = []
    for (let s = 0; s < 400; s++) {
      await r.step(); const x = r.sight() as Answer, p = page(tick(start(x.place), x.place, x.segs, x.t), x.place, x.segs)
      expect(p.old).toBe(false); expect(p.texts.map((b) => b.text).join(' ')).not.toMatch(/OLD/); ages.push(x.t - x.place.answeredAt); r.clock.asleep(900)
    }
    expect(Math.max(...ages)).toBeGreaterThanOrEqual(150); expect(r.net.calls.length).toBe(3)      // an answer is used until it is nearly three minutes old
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
    expect(dist(toXY(r.centreOf(r.net.calls[1]!.url), east(sf.place.centre, 600)))).toBeLessThan(72)       // the grid: ~100 m
  })
  test('outside the answer\'s area altogether, nothing is drawn from it: the lens says so', async () => {
    const r = rig(); await r.live(5)
    r.net.mode = 'offline'; r.phone.centre = east(sf.place.centre, 1500)
    await r.live(40)
    expect(r.sight().kind).toBe('none'); expect(lines(r.sight()).slice(0, 2)).toEqual(['You have left the area', 'of the last answer.']); expect(lines(r.sight())[2]).toMatch(/^Next try \d{1,2}:\d\d[ap]m\.$/)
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
    const p = page(tick(start(s.place), s.place, s.segs, s.t), s.place, s.segs)
    expect(p.old).toBe(true); expect(cornerMark(s.place.source, s.place.answeredAt, p.ageSec, s.place.zone)).toBe(`${clockOf(sf.place.answeredAt)}, 3 min old`); expect(p.texts.map((b) => b.text).join('\n')).not.toMatch(/OLD/)
    // and the line under the list says the update failed, and when the next try is: two minutes after this one
    expect(s.note).toBe(`No update. Retry ${at(r.net.calls[1]!.at + 120_000)}`); expect(s.note!.length).toBeLessThanOrEqual(24)
  })
  test('each failed try names the next one, 2, 4, 8, then 16 minutes later; a good answer takes the note away', async () => {
    const r = rig(); await r.step()
    r.net.mode = 503; const tries: number[] = []
    r.clock.asleep(LIVE.askAgainSec * 1000)
    for (let s = 0; s < 3600 && r.net.calls.length < 6; s++) {
      const n = r.net.calls.length; await r.step('tick', 100)
      if (r.net.calls.length > n) tries.push(r.net.calls.at(-1)!.at)
      r.clock.asleep(900)
    }
    const waits = [2, 4, 8, 16, 16]
    expect(tries.slice(1).map((t, i) => Math.round((t - tries[i]!) / 60_000))).toEqual(waits.slice(0, tries.length - 1))
    // the words at the last failure: nothing is drawn any more (the answer's span is over), and the next try is named
    const last = tries.at(-1)!, wait = waits[Math.min(tries.length - 1, waits.length - 1)]!
    expect(lines(r.sight())).toEqual(['Live feed offline.', 'Check phone internet.', `Last update ${at(sf.place.answeredAt * 1000 + 50)}.`, `Retrying at ${at(last + wait * 60_000)}.`])
    r.net.mode = 'ok'; r.clock.asleep(wait * 60_000); await r.step()
    expect(r.sight().kind).toBe('answer'); expect((r.sight() as Answer).note).toBeUndefined()
  })
  test('off the lens with an answer: the radar stays, and the line under the list tells the wearer how to resume', async () => {
    const r = rig(); await r.step()
    r.source.onLens(false, 'no glasses'); expect((r.sight() as Answer).note).toBe('Paused. Check glasses.')
    r.source.onLens(false, 'app exited'); expect((r.sight() as Answer).note).toBe('Paused. Reopen app.')
    r.source.onLens(true); expect((r.sight() as Answer).note).toBeUndefined()
    // and once the answer's five minutes are over while nothing is asked: clear troubleshooting instructions
    r.source.onLens(false, 'no glasses'); r.clock.asleep((LIVE.windowSec + 5) * 1000)
    expect(lines(r.sight())).toEqual(['Glasses disconnected.', 'Check Bluetooth in the', 'Even app, then reopen', 'Ride Radar to resume.'])
    for (const l of lines(r.sight())) expect(l.length).toBeLessThanOrEqual(24)
    r.source.onLens(false, 'app exited')
    expect(lines(r.sight())).toEqual(['Ride Radar closed.', 'Reopen Ride Radar in', 'the Even app to', 'resume live updates.'])
    for (const l of lines(r.sight())) expect(l.length).toBeLessThanOrEqual(24)
  })
  test('off the lens with nothing yet: the lens tells the wearer how to connect; at the very start it says it waits for the position', async () => {
    const fresh = rig({ lens: false })
    expect(lines(fresh.sight())).toEqual(['Waiting for your', 'position from the', 'phone...'])
    fresh.source.onLens(false, 'no glasses')
    expect(lines(fresh.sight())).toEqual(['Connect your glasses.', 'Open Ride Radar on', 'your G2 glasses to', 'start live updates.'])
    for (const l of lines(fresh.sight())) expect(l.length).toBeLessThanOrEqual(24)
    fresh.source.onLens(false, 'app exited')
    expect(lines(fresh.sight())).toEqual(['Ride Radar closed.', 'Reopen Ride Radar in', 'the Even app to', 'resume live updates.'])
    for (const l of lines(fresh.sight())) expect(l.length).toBeLessThanOrEqual(24)
  })
  test('past the answer\'s span nothing is drawn from it: the lens says offline, when last updated, and when the next try is', async () => {
    const r = rig(); await r.step()
    r.net.mode = 'offline'
    r.clock.asleep((LIVE.windowSec + 5) * 1000); await r.step()
    const s = r.sight()
    expect(s.kind).toBe('none')
    expect(lines(s)).toEqual(['Live feed offline.', 'Check phone internet.', `Last update ${at(r.net.calls[0]!.at + 50)}.`, `Retrying at ${at(r.net.calls[1]!.at + 120_000)}.`])
    for (const l of lines(s)) expect(l.length).toBeLessThanOrEqual(24)
  })
  test('with no answer ever, the lens gives clear troubleshooting steps and names the next try', async () => {
    const r = rig(); r.net.mode = 'offline'
    expect(await r.step()).toBe(true)
    expect(lines(r.sight())).toEqual(['Cannot load transit', 'data. Check phone', 'internet connection.', `Retrying at ${at(r.net.calls[0]!.at + 120_000)}.`])
    for (const l of lines(r.sight())) expect(l.length).toBeLessThanOrEqual(24)
  })
  test('a request that hangs is given up after 8 s and counts as a failure', async () => {
    const r = rig(); r.net.mode = 'hang'
    const asking = r.source.step(r.clock.now(), 'tick')
    await r.clock.run(LIVE.timeoutMs - 100); expect(r.sight()).toEqual({ kind: 'none', lines: ['Asking Transitous for', 'rides near you...'] })
    await r.clock.run(200); expect(await asking).toBe(true)
    expect(r.net.calls.length).toBe(1); expect(lines(r.sight())[0]).toBe('Cannot load transit')
    r.clock.asleep(60_000); await r.step(); expect(r.net.calls.length).toBe(1)             // not before two minutes have passed
  })
  test('a refusal (429) and an error page are failures, never an empty street; the lens gives calm troubleshooting steps', async () => {
    const limited = rig(); limited.net.mode = 429
    await limited.step(); expect(limited.sight().kind).toBe('none'); expect(limited.net.calls.length).toBe(1); expect(lines(limited.sight()).slice(0, 3)).toEqual(['Cannot load transit', 'data. Check phone', 'internet connection.'])
    // the shape of Transitous's own error answer (seen 2026-12-10, a request without "max": 400 and this body)
    const bad = rig({ answer: { error: 'missing parameter: max' } })
    await bad.step(); expect(bad.sight().kind).toBe('none'); expect(lines(bad.sight()).slice(0, 3)).toEqual(['Cannot load transit', 'data. Check phone', 'internet connection.'])
    const page = rig({ answer: { error: 'maintenance' } })
    await page.step(); expect(page.sight().kind).toBe('none'); expect(page.net.calls.length).toBe(1)
  })
})

describe('the phone\'s position', () => {
  test('no position from the phone: nothing is asked of Transitous, the lens says what to do, and the phone is asked again 20 s later', async () => {
    const r = rig({ centre: null })
    expect(await r.step()).toBe(true)
    expect(r.net.calls).toEqual([]); expect(r.phone.asked).toBe(1)
    expect(r.sight()).toEqual({ kind: 'none', lines: ['Location is off.', 'Allow location for', 'Ride Radar in the Even', 'app, or pin a stop on', 'your phone.'] })
    for (const l of lines(r.sight())) expect(l.length).toBeLessThanOrEqual(24)
    r.clock.asleep(10_000); expect(await r.step()).toBe(false); expect(r.phone.asked).toBe(1)
    r.phone.centre = sf.place.centre; r.clock.asleep(10_000)
    expect(await r.step()).toBe(true); expect(r.phone.asked).toBe(2); expect(r.net.calls.length).toBe(1); expect(r.sight().kind).toBe('answer')
  })
  test('a phone that breaks while it is asked does not break the app, and nothing is asked of Transitous', async () => {
    const r = rig(); r.phone.breaks = true
    expect(await r.step()).toBe(true); expect(r.net.calls).toEqual([]); expect(lines(r.sight())[0]).toBe('Location is off.')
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
