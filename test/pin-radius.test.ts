// 0.4.0: the wearer's radius (auto, or a step of the ladder) and the pin (the radar centred on a stop or a spot, not on
// the wearer). Both in the app's state, in the glasses' own menu, on the phone page, saved, and in what the live source
// asks. No request leaves this machine: `fetch` here is a function of this file.
import { describe, expect, test } from 'bun:test'
import { page, start, tick } from '../core/app.ts'
import { dist, toXY, type LatLon } from '../core/geo.ts'
import { LADDERS } from '../core/units.ts'
import { countLine, wayLine, WIDTH } from '../core/words.ts'
import { PLACES } from '../fixtures/places.ts'
import { ALL_LAYERS, MENU, advance, back, circleName, circleOf, cleanPin, layersLabel, layersOf, menuOf, menuPick, restore, ring, savedChoices, setCircle, setLayers, setPin, setUnit, startAt, toSaved, toggleLayer, unitOf } from '../src/app.ts'
import { countHtml, emptyHtml, NAMED_WITHIN_M, pinHere, stopsOf } from '../src/companion.ts'
import { checkMenu } from '../src/kit/transport.ts'
import { MODAL, lensText, modalContent } from '../src/lens.ts'
import { textW } from '../src/kit/textw.ts'
import { LIVE, WORST_PER_HOUR, coverStep, liveSource, snapCentre } from '../src/live.ts'
import type { Pin, Sight, Where } from '../src/source.ts'
import { fakeClock } from './kit/fakes.ts'
import { recorded } from './load.ts'

type Answer = Extract<Sight, { kind: 'answer' }>
const SF = await Bun.file(new URL(`../fixtures/${PLACES.find((p) => p.id === 'powell-market')!.file}`, import.meta.url)).json()
const sf = await recorded('powell-market')
const SITE = 'https://example.org/ride-radar', T0 = sf.place.answeredAt * 1000
const metres = (a: LatLon, b: LatLon) => dist(toXY(a, b))
const east = (p: LatLon, m: number): LatLon => ({ lat: p.lat, lon: p.lon + m / (111_320 * Math.cos((p.lat * Math.PI) / 180)) })
/** a stop of the recorded answer about 350 m from Powell & Market */
const GEARY: Pin = (() => { const c = stopsOf(sf.segs, sf.place.centre, 'Geary St & Powell', 1)[0]!; return cleanPin({ name: c.short, lat: c.lat, lon: c.lon })! })()

/** the live source with a fake phone and a fake network; `where` is the app's state as the source sees it */
function rig(where: Where = { place: 'here', startedAt: 0 }) {
  const clock = fakeClock(T0)
  const net = { mode: 'ok' as 'ok' | 'offline', calls: [] as { url: string; at: number }[] }
  const phone = { centre: sf.place.centre as LatLon | null, asked: 0 }
  const source = liveSource({
    contact: SITE, version: '0.4.0', sleep: clock.sleep, now: clock.now,
    where: async () => { phone.asked++; return phone.centre },
    fetch: async (url) => { net.calls.push({ url, at: clock.now() }); await clock.sleep(50); if (net.mode === 'offline') throw new TypeError('Failed to fetch'); return { ok: true, status: 200, json: async () => SF } },
  })
  source.onLens(true)
  const w = { ...where }
  const step = async (why: 'tick' | 'gesture' = 'tick') => { const p = source.step(clock.now(), why, w); await clock.run(100); return p }
  const live = async (sec: number, each?: (s: number) => void) => { for (let s = 0; s < sec; s++) { each?.(s); await step(); clock.asleep(900) } }
  const gaps = () => net.calls.slice(1).map((c, i) => Math.round((c.at - net.calls[i]!.at) / 1000))
  const box = (url: string) => { const u = new URL(url), [s, e] = u.searchParams.get('min')!.split(',').map(Number), [n, wst] = u.searchParams.get('max')!.split(',').map(Number); return { centre: { lat: (s! + n!) / 2, lon: (e! + wst!) / 2 }, half: Math.round(((n! - s!) * 110_540) / 2 / 100) * 100 } }
  return { clock, net, phone, source, w, step, live, gaps, box, sight: () => source.sight(clock.now(), w) }
}

describe('the radius: auto, or a step the wearer chose', () => {
  test('a chosen step keeps the circle at that radius, whatever is near; auto chooses as before', () => {
    for (const unit of ['ft', 'm'] as const) for (let step = 0; step < 5; step++) {
      let s: ReturnType<typeof start> = { ...start(sf.place, unit), fixed: step }
      for (let dt = 0; dt < 120; dt += 7) { s = tick(s, sf.place, sf.segs, sf.place.answeredAt + dt); expect(s.radius!.radiusM).toBe(LADDERS[unit][step]!) }
    }
    const auto = tick(start(sf.place, 'ft'), sf.place, sf.segs, sf.place.answeredAt + 20)
    expect(auto.radius!.radiusM).toBe(LADDERS.ft[0]!)                                          // a busy corner: the smallest
  })
  test('a picked ride that is outside a chosen circle is let go; the circle never widens for it', () => {
    let s = tick({ ...start(sf.place, 'ft'), fixed: 4 }, sf.place, sf.segs, sf.place.answeredAt + 20)
    const far = page(s, sf.place, sf.segs).rows.find((v) => v.d > LADDERS.ft[0]! + 50)!
    s = { ...s, pick: far.tripId }
    s = tick({ ...s, fixed: 0, radius: null }, sf.place, sf.segs, sf.place.answeredAt + 21)
    expect(s.radius!.radiusM).toBe(LADDERS.ft[0]!); expect(s.pick).toBeNull()
  })
  test('setCircle: a step from 0 to 4 or null for auto; anything else is auto; the same choice again changes nothing', () => {
    const s = startAt('here', T0, 'ft')
    expect(circleOf(s)).toBeNull()
    const two = setCircle(s, 2); expect(circleOf(two)).toBe(2); expect(two.core.fixed).toBe(2); expect(two.core.radius).toBeNull()
    expect(setCircle(two, 2)).toBe(two); expect(circleOf(setCircle(two, null))).toBeNull(); expect(setCircle(two, null).core.fixed).toBeUndefined()
    for (const bad of [5, -1, 1.5, NaN]) expect(circleOf(setCircle(two, bad))).toBeNull()
    expect(['auto', 0, 1, 2, 3, 4].map((x) => circleName(x === 'auto' ? null : (x as number), 'ft'))).toEqual(['auto', '1,500 ft', '3,000 ft', '1 mi', '2 mi', '4 mi'])
    expect([0, 1, 2, 3, 4].map((x) => circleName(x, 'm'))).toEqual(['500 m', '1 km', '2 km', '4 km', '8 km'])
  })
})

describe('the glasses\' own menu and in-app radius picker', () => {
  const names = (s: ReturnType<typeof startAt>) => menuOf(s).map((e) => `${e.id} ${e.name}`)
  const noData: Sight = { kind: 'none', lines: ['Waiting'] }
  test('the menu has 6 entries normally (max 8 when watching + pinned), all <= 20 chars', () => {
    const s = startAt('here', T0, 'ft')
    expect(names(s)).toEqual(['9 Rides (now)', '6 Routes', '7 Stations', '4 Radius: auto', '5 Layers: all', '1 Units: use meters'])
    const one = setCircle(s, 2)
    expect(names(one)).toEqual(['9 Rides (now)', '6 Routes', '7 Stations', '4 Radius: 1 mi', '5 Layers: all', '1 Units: use meters'])
    const m = setUnit(setPin(toggleLayer(one, 'stops'), GEARY), 'm')
    expect(names(m)).toEqual(['9 Rides (now)', '6 Routes', '7 Stations', '4 Radius: 2 km', '5 Layers: 2 of 3', '2 Units: use feet', '3 Center on me'])
    expect(menuPick(m, MENU.me.id).pin).toBeUndefined()
    expect(menuPick(s, MENU.me.id)).toBe(s)
    for (const id of [0, 10, 13, 77, -1, NaN]) expect(menuPick(m, id)).toBe(m)
    const allOff = setLayers(s, { vehicles: false, stops: false, routes: false })
    expect(layersLabel(layersOf(allOff))).toBe('Layers: off')
    const watched = { ...m, core: { ...m.core, filter: { kinds: [], lines: ['38R'] } } }
    expect(names(watched)).toContain('8 Stop watching')
    expect(menuPick(watched, MENU.unwatch.id).core.filter).toBeUndefined()
    for (const x of [s, one, m, watched, setPin(s, GEARY), setCircle(s, 0), allOff]) {
      expect(checkMenu(menuOf(x))).toEqual([]); expect(menuOf(x).length).toBeLessThanOrEqual(8)
      for (const e of menuOf(x)) expect(e.name.length).toBeLessThanOrEqual(20)
    }
  })
  test('picking Radius opens the full-width modal; ring scrolls with wrap, tap sets and closes, double tap cancels without exiting', () => {
    const s = startAt('here', T0, 'ft')
    const open = menuPick(s, MENU.radius)
    expect(open.modal).toEqual({ kind: 'radius', cursor: 0 })
    let p = ring(open, noData, 'down')
    expect(p.modal?.cursor).toBe(1)
    p = ring(ring(p, noData, 'down'), noData, 'down')
    expect(p.modal?.cursor).toBe(3)
    const set = ring(p, noData, 'tap')
    expect(set.modal).toBeUndefined(); expect(circleOf(set)).toBe(2)
    expect(names(set)).toContain('4 Radius: 1 mi')
    const reopen = menuPick(set, MENU.radius)
    expect(reopen.modal).toEqual({ kind: 'radius', cursor: 0 })
    const wrapped = ring(reopen, noData, 'up')
    expect(wrapped.modal?.cursor).toBe(5)
    expect(ring(wrapped, noData, 'down').modal?.cursor).toBe(0)
    const cancelled = back(wrapped)
    expect(cancelled).not.toBeNull()
    expect(cancelled!.modal).toBeUndefined(); expect(circleOf(cancelled!)).toBe(2)
    const same = ring(reopen, noData, 'tap')
    expect(same.modal).toBeUndefined(); expect(circleOf(same)).toBe(2)
    expect(JSON.parse(toSaved(open)).modal).toBeUndefined()
  })
  test('picking Layers opens the full-width modal; scroll wraps, tap toggles live and stays open, double tap closes without exiting', () => {
    const s = startAt('here', T0, 'ft')
    const open = menuPick(s, MENU.layers)
    expect(open.modal).toEqual({ kind: 'layers', cursor: 0 }); expect(layersOf(open)).toEqual(ALL_LAYERS)
    expect(JSON.parse(toSaved(open)).modal).toBeUndefined()
    const onStops = ring(open, noData, 'down'); expect(onStops.modal?.cursor).toBe(1)
    const onRoutes = ring(onStops, noData, 'down'); expect(onRoutes.modal?.cursor).toBe(2)
    expect(ring(onRoutes, noData, 'down').modal?.cursor).toBe(0)
    expect(ring(open, noData, 'up').modal?.cursor).toBe(2)
    const toggled = ring(onStops, noData, 'tap')
    expect(toggled.modal).toEqual({ kind: 'layers', cursor: 1 }); expect(layersOf(toggled)).toEqual({ vehicles: true, stops: false, routes: true })
    expect(names(toggled)).toContain('5 Layers: 2 of 3')
    const lt = modalContent('layers', { unit: 'ft', circle: null, layers: layersOf(toggled) })
    expect(lt.head).toBe('Layers'); expect(lt.hint).toBe('Tap: toggle   2x: done')
    expect(lt.items).toEqual(['Vehicles: ON', 'Stops: OFF', 'Routes: ON'])
    const closed = back(toggled)
    expect(closed).not.toBeNull(); expect(closed!.modal).toBeUndefined()
    expect(layersOf(closed!)).toEqual({ vehicles: true, stops: false, routes: true })
  })
  test('3-view lens flow: Routes list -> Route detail (Watch / Stop watching / Nearby stations) -> Stations list -> Station detail (Pin / Unpin / Walk on phone), plus unwatch from Ride detail and Even menu', () => {
    const sight: Answer = { kind: 'answer', place: sf.place, segs: sf.segs, t: sf.place.answeredAt + 40, lap: 0 }
    const s0 = startAt('powell-market', T0, 'ft')
    // 1. Switch to Routes view via Even menu -> scroll -> tap opens Route detail
    const inRoutes = menuPick(s0, MENU.routes.id)
    expect(inRoutes.lensTab).toBe('routes'); expect(names(inRoutes)).toContain('6 Routes (now)')
    const scrolled = ring(inRoutes, sight, 'down')
    expect(scrolled.tabCursor).toBe(1)
    const routeDet = ring(scrolled, sight, 'tap')
    expect(routeDet.tabDetail?.kind).toBe('route'); const line = routeDet.tabDetail!.id
    // CTA 0: Watch <line>
    const watched = ring(routeDet, sight, 'tap', 0)
    expect(watched.core.filter?.lines).toEqual([line])
    expect(names(watched)).toContain('8 Stop watching')
    // Unwatch entry point #1: Route detail CTA 0 ("Stop watching")
    const unwatchedFromRoute = ring(watched, sight, 'tap', 0)
    expect(unwatchedFromRoute.core.filter).toBeUndefined()
    // Re-watch, then test unwatch entry point #2: Even menu ("Stop watching") from any view
    const watchedAgain = ring(unwatchedFromRoute, sight, 'tap', 0)
    expect(menuPick(watchedAgain, MENU.unwatch.id).core.filter).toBeUndefined()
    // CTA 1: Nearby stations -> switches to Stations view filtered by that line
    const filteredStations = ring(watchedAgain, sight, 'tap', 1)
    expect(filteredStations.lensTab).toBe('stations'); expect(filteredStations.stationLineFilter).toBe(line)
    expect(names(filteredStations)).toContain('7 Stations (now)'); expect(names(filteredStations)).toContain('8 Stop watching')
    // Tap opens Station detail
    const stDet = ring(filteredStations, sight, 'tap')
    expect(stDet.tabDetail?.kind).toBe('station'); const stName = stDet.tabDetail!.id
    // Station detail CTA 0: Pin radar here, then tap again -> Center on me (unpin)
    const pinned = ring(stDet, sight, 'tap', 0)
    expect(pinned.pin?.name).toBe(stName)
    const unpinned = ring(pinned, sight, 'tap', 0)
    expect(unpinned.pin).toBeUndefined()
    // Station detail CTA 1: Walk on phone -> sets phoneFocusStation and notice
    const walk = ring(stDet, sight, 'tap', 1)
    expect(walk.phoneFocusStation?.short).toBe(stName); expect(walk.tabDetail?.notice).toBe('Operate on phone')
    // Double-tap unwinds: Station detail -> filtered Stations -> all Stations -> Rides
    const backToFiltered = back(walk)!
    expect(backToFiltered.tabDetail).toBeUndefined(); expect(backToFiltered.stationLineFilter).toBe(line)
    const backToAll = back(backToFiltered)!
    expect(backToAll.lensTab).toBe('stations'); expect(backToAll.stationLineFilter).toBeNull()
    const backToRides = back(backToAll)!
    expect(backToRides.lensTab).toBe('rides')
    // Unwatch entry point #3: Ride detail CTA 0 ("Watch <line>" / "Stop watching")
    const sReady = advance(s0, sight)
    const rideDet = ring(ring(sReady, sight, 'down'), sight, 'tap')
    expect(rideDet.core.view).toBe('detail'); expect(rideDet.rideCta).toBe(0)
    const rideWatched = ring(rideDet, sight, 'tap')
    expect(rideWatched.core.filter?.lines.length).toBe(1)
    const rideUnwatched = ring(rideWatched, sight, 'tap')
    expect(rideUnwatched.core.filter).toBeUndefined()
    // Scroll to Back CTA (1) and tap -> back to Rides list
    const onBack = ring(rideUnwatched, sight, 'down')
    expect(onBack.rideCta).toBe(1)
    expect(ring(onBack, sight, 'tap').core.view).toBe('radar')
  })
  test('modalContent for radius: 6 items, active at index 0 marked (current), fits within modal width', () => {
    const top = modalContent('radius', { unit: 'ft', circle: null, layers: ALL_LAYERS })
    expect(top.head).toBe('Radius')
    expect(top.items).toEqual(['Auto (current)', '1,500 ft', '3,000 ft', '1 mi', '2 mi', '4 mi'])
    for (const unit of ['ft', 'm'] as const) for (const now of [null, 0, 2, 4]) {
      const m = modalContent('radius', { unit, circle: now, layers: ALL_LAYERS })
      expect(m.items.length).toBe(6); expect(m.items[0]).toMatch(/ \(current\)$/)
      for (const line of [m.head, ...m.items, m.hint]) expect(textW(line)).toBeLessThanOrEqual(MODAL.fitPx)
    }
  })
})

describe('the pin', () => {
  test('setPin: a clean place, or null for the wearer; the pick is let go and the circle chosen afresh', () => {
    const s = { ...startAt('here', T0, 'ft'), core: { ...startAt('here', T0, 'ft').core, pick: 'x', view: 'detail' as const, radius: { radiusM: 457.2, pickedAt: 1 } } }
    const p = setPin(s, GEARY)
    expect(p.pin).toEqual(GEARY); expect(p.core.pick).toBeNull(); expect(p.core.view).toBe('radar'); expect(p.core.radius).toBeNull()
    expect(setPin(p, { ...GEARY })).toBe(p); expect(setPin(p, null).pin).toBeUndefined()
    for (const bad of [{ name: '', lat: 1, lon: 1 }, { name: 'x', lat: 91, lon: 0 }, { name: 'x', lat: 0, lon: NaN }, { lat: 1, lon: 1 }, 'x', null]) expect(cleanPin(bad)).toBeNull()
    expect(cleanPin({ name: '  A very long name of a place that goes on and on and on  ', lat: 37.123456789, lon: -122.987654321 })).toEqual({ name: 'A very long name of a place that goes on', lat: 37.12346, lon: -122.98765 })
  })
  test('the words measure from the pin: "near pin", "At pin\'s stop in 4 min", "Passed the pin"; the head says where', () => {
    expect(countLine(15, 1, 4, 'pin')).toBe('1-4 of 15 near pin'); expect(countLine(0, 1, 0, 'pin')).toBe('Nothing moving near pin')
    expect(wayLine({ kind: 'coming', stop: 'x', inSec: 250, stopM: 30 }, 'pin')).toBe("At pin's stop in 4 min"); expect(wayLine({ kind: 'here', stop: 'x', leavesSec: 30, stopM: 3 }, 'pin')).toBe("At pin's stop now")
    expect(wayLine({ kind: 'passed' }, 'pin')).toBe('Passed the pin'); expect(wayLine({ kind: 'far' }, 'pin')).toBe('No stop near pin yet')
    for (const w of ['coming', 'here', 'passed', 'far'] as const) expect(wayLine({ kind: w, stop: 'x', inSec: 600, stopM: 1 } as never, 'pin').length).toBeLessThanOrEqual(WIDTH)
    const place = { ...sf.place, name: `Near ${GEARY.name}`, centre: GEARY, pinned: true }
    const s = tick(start(place, 'ft'), place, sf.segs, sf.place.answeredAt + 20), p = page(s, place, sf.segs)
    expect(p.who).toBe('pin')
    const t = lensText(p, place)
    expect(t.head).toBe('Near Geary/Powell'); expect(t.sub).toMatch(/near pin$/)
    expect(countHtml(p)).toContain('near the pin'); expect(emptyHtml({ ...p, inCircle: [] })).toContain('of the pin')
    expect(lensText(page(tick(start(sf.place, 'ft'), sf.place, sf.segs, sf.place.answeredAt + 20), sf.place, sf.segs), sf.place).sub).toMatch(/near you$/)
  })
  test('the stops of the answer, nearest the centre first, found by any part of their name; "Pin where I am now" takes the nearest stop\'s name', () => {
    const all = stopsOf(sf.segs, sf.place.centre, '', 500)
    expect(new Set(all.map((c) => c.name)).size).toBe(all.length); expect(all.length).toBeGreaterThan(100)
    expect(all.map((c) => c.d)).toEqual([...all.map((c) => c.d)].sort((a, b) => a - b))
    expect(stopsOf(sf.segs, sf.place.centre).length).toBe(8)
    const g = stopsOf(sf.segs, sf.place.centre, 'geary powell')
    expect(g.length).toBeGreaterThan(0); for (const c of g) expect(`${c.name} ${c.short}`.toLowerCase()).toMatch(/geary.*powell|powell.*geary/)
    expect(stopsOf(sf.segs, sf.place.centre, 'no such stop at all')).toEqual([])
    const here = pinHere(sf.place.centre, sf.segs), near = all[0]!
    expect(here.name).toBe(near.d <= NAMED_WITHIN_M ? near.short : 'pinned spot'); expect(here.lat).toBe(+sf.place.centre.lat.toFixed(5))
    expect(pinHere({ lat: 37.9, lon: -122.2 }, sf.segs).name).toBe('pinned spot')
  })
})

describe('saved, on the phone only', () => {
  test('the radius by its step and the pin by its name and position; a state saved before 0.4.0 is auto with no pin', () => {
    const s = toggleLayer(setPin(setCircle(startAt('here', T0, 'm'), 3), GEARY), 'routes'), raw = toSaved(s)
    expect(JSON.parse(raw)).toMatchObject({ circle: 3, pin: GEARY, layers: { vehicles: true, stops: true, routes: false } })
    expect(JSON.parse(toSaved(startAt('here', T0))).circle).toBe('auto'); expect(JSON.parse(toSaved(startAt('here', T0))).pin).toBeUndefined()
    const back = restore(raw, T0 + 1000, [])
    expect(circleOf(back)).toBe(3); expect(back.core.fixed).toBe(3); expect(back.pin).toEqual(GEARY); expect(unitOf(back)).toBe('m')
    expect(layersOf(back)).toEqual({ vehicles: true, stops: true, routes: false })
    const old = '{"v":1,"place":"here","startedAt":1,"pick":"t1","view":"detail","unit":"ft"}'
    expect(savedChoices(old)).toEqual({ circle: null, pin: null, layers: ALL_LAYERS }); expect(restore(old, T0, []).core.pick).toBe('t1')
    expect(layersOf(restore(old, T0, []))).toEqual(ALL_LAYERS)
    expect(savedChoices('{"circle":9,"pin":{"name":"x","lat":200,"lon":0}}')).toEqual({ circle: null, pin: null, layers: ALL_LAYERS }); expect(savedChoices('not json')).toEqual({ circle: null, pin: null, layers: ALL_LAYERS })
    const pickedPinned = JSON.stringify({ ...JSON.parse(raw), pick: 't1', view: 'detail' })
    expect(restore(pickedPinned, T0, []).core.pick).toBe('t1')                                // a restored pin keeps the restored pick
  })
})

describe('the live source with a pin', () => {
  test('while pinned the phone is never asked where it is; the request is the pin\'s, snapped to the grid', async () => {
    const r = rig({ place: 'here', startedAt: 0, pin: GEARY })
    await r.live(1200)
    expect(r.phone.asked).toBe(0); expect(r.net.calls.length).toBeGreaterThan(1)
    for (const c of r.net.calls) { const b = r.box(c.url); expect(metres(b.centre, snapCentre(GEARY))).toBeLessThan(2); expect(metres(b.centre, GEARY)).toBeLessThan(72) }
    const a = r.sight() as Answer
    expect(a.kind).toBe('answer'); expect(a.place.centre).toEqual({ lat: GEARY.lat, lon: GEARY.lon }); expect(a.place.name).toBe(`Near ${GEARY.name}`); expect(a.place.pinned).toBe(true)
    for (const g of r.gaps()) expect(g).toBeGreaterThanOrEqual(LIVE.gapSec)
  })
  test('pinned with no answer yet: the lens says it asks for rides near the pin, never that it waits for the position', async () => {
    const r = rig({ place: 'here', startedAt: 0, pin: GEARY }); r.net.mode = 'offline'
    expect((r.sight() as { lines: string[] }).lines.join(' ')).toBe(`Asking Transitous for rides near ${GEARY.name}...`)
    r.phone.centre = null; await r.live(5)
    expect(r.phone.asked).toBe(0); expect((r.sight() as { lines: string[] }).lines.join(' ')).toMatch(/^Cannot load transit data\./)
  })
  test('back to the wearer: the phone is asked at the next step; a pin far from the last answer waits for the two minutes', async () => {
    const r = rig({ place: 'here', startedAt: 0, pin: GEARY })
    await r.live(30); expect(r.net.calls.length).toBe(1)
    const far = east(GEARY, 3000); r.w.pin = { name: 'Far', ...far }
    await r.live(30)
    expect(r.net.calls.length).toBe(1); expect((r.sight() as { lines: string[] }).lines[0]).toBe('The pin is outside the')
    await r.live(80); expect(r.net.calls.length).toBe(2); expect(metres(r.box(r.net.calls[1]!.url).centre, far)).toBeLessThan(72)
    delete r.w.pin; await r.step(); expect(r.phone.asked).toBe(1)
    expect(r.sight().kind).toBe('none'); expect((r.sight() as { lines: string[] }).lines[0]).toBe('You have left the area')   // the wearer is outside that answer: nothing from it…
    await r.live(130); expect((r.sight() as Answer).place.name).toBe('Near you')            // …until the next request around the wearer
  })
})

describe('the live source with a chosen radius: the box covers it, the rhythm holds', () => {
  test('each step asks for the smallest box that covers it, and keeps it', async () => {
    expect([0, 1, 2, 3, 4].map(coverStep).map((i) => LIVE.boxM[i])).toEqual([1000, 1000, 2000, 4000, 8000])
    for (let step = 0; step < 5; step++) {
      const r = rig({ place: 'here', startedAt: 0, circle: step }); await r.live(400)
      expect(r.net.calls.map((c) => r.box(c.url).half)).toEqual(r.net.calls.map(() => LIVE.boxM[coverStep(step)]!))
      for (const unit of ['ft', 'm'] as const) expect(LIVE.boxM[coverStep(step)]!).toBeGreaterThanOrEqual(LADDERS[unit][step]!)
    }
  })
  test('choosing a wider radius than the last box covers asks again, as soon as the two minutes allow, never sooner', async () => {
    const r = rig({ place: 'here', startedAt: 0 }); await r.live(30)
    r.w.circle = 4; await r.live(60)
    expect(r.net.calls.length).toBe(1)
    await r.live(40); expect(r.net.calls.length).toBe(2); expect(r.box(r.net.calls[1]!.url).half).toBe(8000); expect(r.gaps()).toEqual([LIVE.gapSec])
  })
  test('riding fast for an hour at 4 mi: never two requests within two minutes, so at most 30; a failing service backs off as before', async () => {
    const r = rig({ place: 'here', startedAt: 0, circle: 4 }); let p = sf.place.centre
    await r.live(3600, (s) => { if (s % 20 === 0) { p = east(p, 600); r.phone.centre = p } })
    expect(r.net.calls.length).toBeLessThanOrEqual(WORST_PER_HOUR); for (const g of r.gaps()) expect(g).toBeGreaterThanOrEqual(LIVE.gapSec)
    const f = rig({ place: 'here', startedAt: 0, circle: 1 }); f.net.mode = 'offline'; await f.live(3600)
    expect(f.gaps()).toEqual([120, 240, 480, 960, 960])
  })
  test('off the lens nothing is asked, whatever the radius or the pin', async () => {
    const r = rig({ place: 'here', startedAt: 0, circle: 3, pin: GEARY }); r.source.onLens(false)
    await r.live(900); expect(r.net.calls.length).toBe(0); expect(r.phone.asked).toBe(0)
  })
})
