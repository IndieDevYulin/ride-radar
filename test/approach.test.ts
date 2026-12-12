// Coming or going: whether a ride will reach a stop near the wearer, is at one, or has passed. Made-up rides on a
// straight street running north through the wearer's corner, one stop every 200 m.
import { describe, expect, test } from 'bun:test'
import { approach, CORNER_M, NEAR_M, RANK } from '../core/approach.ts'
import { within } from '../core/radar.ts'
import type { Vehicle } from '../core/trips.ts'
import { recorded } from './load.ts'

const C = { lat: 37, lon: -122 }, T = 1_000_000
/** a point `north` metres north of the wearer */
const at = (north: number) => ({ lat: 37 + north / 110_540, lon: -122 })
const stop = (north: number) => ({ name: `Stop ${north}`, ...at(north), level: 0 })
/** a bus at `north` metres, heading north, between the stop behind it and the next; the stops after that every 200 m,
 *  60 s apart */
function bus(north: number, o: Partial<Vehicle> = {}) {
  const from = Math.floor(north / 200) * 200, to = from + 200
  const v: Vehicle = {
    tripId: `t${north}`, name: '38R', mode: 'BUS', ...at(north), frac: (north - from) / 200, from: stop(from), to: stop(to), etaSec: 30, toAt: T + 30,
    delaySec: 0, live: true, below: false, state: 'moving', path: [at(from), at(to)],
    later: [1, 2, 3].map((k) => ({ name: `Stop ${to + 200 * k}`, ...at(to + 200 * k), at: T + 30 + 60 * k })), ...o,
  }
  return within([v], C, 99_999)[0]!
}

describe('coming or going', () => {
  test('a ride south of the wearer heading north is coming, to the stop nearest the wearer, with when', () => {
    expect(approach(bus(-350), C, T)).toEqual({ kind: 'coming', stop: 'Stop 0', inSec: 90, stopM: 0 })
    expect(approach(bus(-150), C, T)).toEqual({ kind: 'coming', stop: 'Stop 0', inSec: 30, stopM: 0 })
  })
  test('a ride north of the wearer heading north has passed', () => {
    expect(approach(bus(50), C, T)).toEqual({ kind: 'passed' }); expect(approach(bus(350), C, T)).toEqual({ kind: 'passed' })
  })
  test('a stop a block past the wearer is not "coming": the ride is going away, though it stops near', () => {
    // just past the wearer's stop, its next stop (200 m) is within a quarter mile, but farther than the ride is now
    const p = bus(20); expect(p.d).toBeLessThan(200); expect(approach(p, C, T).kind).toBe('passed')
  })
  test('a ride far away whose stops near the wearer come only later is still coming, with the time of that stop', () => {
    const p = bus(-1500, { later: [{ name: 'Stop -1000', ...at(-1000), at: T + 200 }, { name: 'Stop 0', ...at(0), at: T + 500 }, { name: 'Stop 200', ...at(200), at: T + 560 }] })
    expect(approach(p, C, T)).toEqual({ kind: 'coming', stop: 'Stop 0', inSec: 500, stopM: 0 })
  })
  test('a ride whose stops all stay beyond a quarter mile is neither: far', () => {
    const across = (east: number) => ({ lat: 37, lon: -122 + east / (111_320 * Math.cos((37 * Math.PI) / 180)) })
    const v = bus(-300, { ...across(600), from: { name: 'Near', ...across(500), level: 0 }, to: { name: 'Far', ...across(650), level: 0 }, later: [{ name: 'Farther', ...across(700), at: T + 90 }] })
    expect(approach(v, C, T).kind).toBe('far'); expect(NEAR_M).toBe(402)
    // the same ride, having left a stop near the wearer: it went by, so it has passed
    expect(approach({ ...v, from: { name: 'Corner', ...across(100), level: 0 } }, C, T).kind).toBe('passed')
  })
  test('a ride waiting at the wearer\'s stop is here, with when it leaves', () => {
    const p = bus(0, { state: 'at stop', frac: 0, from: stop(0), to: stop(200), etaSec: 25 })
    expect(approach(p, C, T)).toEqual({ kind: 'here', stop: 'Stop 0', leavesSec: 25, stopM: 0 })
  })
  test('a stop at the wearer\'s own corner counts as coming even when the ride is nearer than it', () => {
    const p = bus(-30); expect(p.d).toBeLessThan(CORNER_M); expect(approach(p, C, T).kind).toBe('coming')
  })
  test('the end of the answer: a ride that has reached its last stop is far, whatever is near', () => {
    expect(approach(bus(-150, { frac: 1, later: [] }), C, T).kind).toBe('far')
  })
  test('the list\'s order: coming and here first, then far, then passed', () => {
    expect(RANK.coming).toBe(RANK.here); expect(RANK.here).toBeLessThan(RANK.far); expect(RANK.far).toBeLessThan(RANK.passed)
  })
  test('on the recording: at Powell and Market, 40 s in, both kinds are there, and no time is negative', async () => {
    const { place, segs } = await recorded('powell-market')
    const { vehiclesAt } = await import('../core/trips.ts'), t = place.answeredAt + 40
    const kinds = within(vehiclesAt(segs, t), place.centre, 457.2).map((v) => approach(v, place.centre, t))
    expect(kinds.filter((k) => k.kind === 'coming').length).toBeGreaterThanOrEqual(3); expect(kinds.filter((k) => k.kind === 'passed').length).toBeGreaterThanOrEqual(3)
    for (const k of kinds) { if (k.kind === 'coming') expect(k.inSec).toBeGreaterThanOrEqual(0); if (k.kind === 'here') expect(k.leavesSec).toBeGreaterThanOrEqual(0) }
  })
})
