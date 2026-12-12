import { describe, expect, test } from 'bun:test'
import { parseSegments, span, vehiclesAt } from '../core/trips.ts'
import { recorded } from './load.ts'

const T = Date.parse('2026-12-08T20:00:00Z') / 1000
const iso = (s: number) => new Date(s * 1000).toISOString().replace('.000', '')
const stop = (name: string, lat: number, lon: number, level = 0) => ({ name, lat, lon, level })
const A = stop('A St', 37, -122), B = stop('B St', 37.01, -122), C = stop('C St', 37.02, -122)
/** a piece of trip `id` from one stop to another, leaving at T+dep and arriving at T+arr, `late` seconds behind the timetable */
const piece = (id: string, from: any, to: any, dep: number, arr: number, late = 0, extra: any = {}) => ({
  trips: [{ tripId: id, displayName: '38R' }], mode: 'BUS', from, to,
  departure: iso(T + dep + late), arrival: iso(T + arr + late), scheduledDeparture: iso(T + dep), scheduledArrival: iso(T + arr), realTime: late !== 0, ...extra,
})

describe('reading an answer', () => {
  test('pieces without a trip, a stop or a time are left out, and anything that is not a list is no pieces', () => {
    const ok = piece('t1', A, B, 0, 120)
    const raw = [ok, { ...ok, trips: [] }, { ...ok, from: { name: 'x' } }, { ...ok, departure: 'soon' }, { ...ok, arrival: iso(T - 60) }, null, 7]
    expect(parseSegments(raw).length).toBe(1)
    expect(parseSegments({ error: 'no' })).toEqual([]); expect(parseSegments(null)).toEqual([])
  })
  test('pieces come out by trip, then by time, with the delay kept apart from the timetable', () => {
    const segs = parseSegments([piece('t2', B, C, 120, 240), piece('t1', B, C, 130, 250, 60), piece('t1', A, B, 0, 120, 60)])
    expect(segs.map(s => `${s.tripId} ${s.from.name}`)).toEqual(['t1 A St', 't1 B St', 't2 B St'])
    expect(segs[0]!.dep - segs[0]!.schedDep).toBe(60); expect(segs[0]!.live).toBe(true); expect(segs[2]!.live).toBe(false)
  })
  test('without a path the piece runs straight between its two stops', () => {
    expect(parseSegments([piece('t1', A, B, 0, 120)])[0]!.path).toEqual([A, B])
  })
})

describe('where a vehicle is', () => {
  const segs = parseSegments([piece('t1', A, B, 0, 120), piece('t1', B, C, 150, 270)])
  test('half-way through the time it is half-way along the path', () => {
    const [v] = vehiclesAt(segs, T + 60)
    expect(v!.lat).toBeCloseTo(37.005, 6); expect(v!.frac).toBe(0.5); expect(v!.state).toBe('moving'); expect(v!.etaSec).toBe(60)
    expect(v!.to.name).toBe('B St'); expect(v!.toAt).toBe(T + 120); expect(v!.later).toEqual([{ name: 'C St', lat: C.lat, lon: C.lon, at: T + 270 }])
    const [w] = vehiclesAt(segs, T + 130)                                                       // waiting at B: it reaches C next, at its own time
    expect(w!.state).toBe('at stop'); expect(w!.to.name).toBe('C St'); expect(w!.toAt).toBe(T + 270); expect(w!.later).toEqual([])
  })
  test('a live delay moves the estimate: 60 s late, the same clock time finds it further back', () => {
    const late = parseSegments([piece('t1', A, B, 0, 120, 60)])
    const [v] = vehiclesAt(late, T + 90)
    expect(v!.frac).toBe(0.25); expect(v!.lat).toBeCloseTo(37.0025, 6); expect(v!.delaySec).toBe(60); expect(v!.live).toBe(true)
    expect(vehiclesAt(late, T + 30)).toEqual([]) // by the timetable it had left; with the delay it has not
  })
  test('between two pieces it waits at the stop, and the time left is until it leaves', () => {
    const [v] = vehiclesAt(segs, T + 130)
    expect(v!.state).toBe('at stop'); expect(v!.lat).toBe(B.lat); expect(v!.etaSec).toBe(20); expect(v!.from.name).toBe('B St'); expect(v!.to.name).toBe('C St')
  })
  test('one vehicle per trip, none before its first piece or after its last', () => {
    const two = parseSegments([piece('t1', A, B, 0, 120), piece('t1', B, C, 120, 240), piece('t2', C, B, 0, 240)])
    expect(vehiclesAt(two, T + 120).map(v => v.tripId)).toEqual(['t1', 't2'])
    expect(vehiclesAt(two, T - 1)).toEqual([]); expect(vehiclesAt(two, T + 241)).toEqual([])
  })
  test('a stop below street level marks the vehicle as under the street', () => {
    const under = parseSegments([piece('t1', stop('Powell', 37, -122, -2), B, 0, 120)])
    expect(vehiclesAt(under, T + 10)[0]!.below).toBe(true); expect(vehiclesAt(segs, T + 10)[0]!.below).toBe(false)
  })
  test('the position follows the bends of the path, not the straight line between the stops', () => {
    // north 0.01 degree, then east: half the time is spent on each leg, so at 3/4 it is on the east leg at the far latitude
    const k = Math.cos((37 * Math.PI) / 180), bend = [{ lat: 37, lon: -122 }, { lat: 37.01, lon: -122 }, { lat: 37.01, lon: -122 + 0.01 / k }]
    const p = parseSegments([piece('t1', A, stop('D', 37.01, -122 + 0.01 / k), 0, 200)])[0]!
    const [v] = vehiclesAt([{ ...p, path: bend }], T + 150)
    expect(v!.lat).toBeCloseTo(37.01, 6); expect(v!.lon).toBeCloseTo(-122 + 0.005 / k, 6)
  })
})

describe('the recording', () => {
  test('it parses whole, at polyline precision 5, and says when it speaks', async () => {
    const sf = await recorded('powell-market')
    expect(sf.segs.length).toBe(291)
    expect(new Set(sf.segs.map(s => s.tripId)).size).toBe(148)
    for (const { segs } of [sf]) for (const s of segs) {
      expect(Math.abs(s.path[0]!.lat - s.from.lat)).toBeLessThan(0.01); expect(Math.abs(s.path[0]!.lon - s.from.lon)).toBeLessThan(0.01)
    }
    const [a, b] = span(sf.segs); expect(b - a).toBeGreaterThan(600)
  })
  test('inside the replay span the count of placed vehicles holds: the recording is thick enough to replay', async () => {
    for (const id of ['powell-market', 'geary-leavenworth']) {
      const { place, segs } = await recorded(id)
      const counts: number[] = []
      for (let t = place.answeredAt; t < place.until; t += 15) counts.push(vehiclesAt(segs, t).length)
      expect(place.until - place.answeredAt).toBeGreaterThanOrEqual(180)
      expect(Math.min(...counts)).toBeGreaterThanOrEqual(0.8 * Math.max(...counts))
      expect(place.fetchedAt).toBeGreaterThanOrEqual(place.answeredAt); expect(place.fetchedAt).toBeLessThan(place.until)
    }
  })
  test('the vehicles move: over one minute most of them are somewhere else', async () => {
    for (const id of ['powell-market']) {
      const { place, segs } = await recorded(id)
      const a = new Map(vehiclesAt(segs, place.answeredAt + 30).map(v => [v.tripId, v]))
      let same = 0, moved = 0
      for (const v of vehiclesAt(segs, place.answeredAt + 90)) {
        const was = a.get(v.tripId); if (!was) continue
        if (Math.hypot(v.lat - was.lat, v.lon - was.lon) > 0.0003) moved++; else same++ // about 30 m
      }
      expect(moved).toBeGreaterThan(same)
    }
  })
})
