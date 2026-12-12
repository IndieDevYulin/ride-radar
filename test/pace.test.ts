// When a new radar picture is due (src/pace.ts).
import { describe, expect, test } from 'bun:test'
import { page, start, tick } from '../core/app.ts'
import { LADDER } from '../core/radar.ts'
import { LADDERS } from '../core/units.ts'
import { LONGEST_SEC, PACED_SEC, periodSec } from '../src/pace.ts'
import { recorded } from './load.ts'

describe('paced', () => {
  test('every radius of the ladder has its wait, and a wider circle never a shorter one', () => {
    const waits = LADDER.map((r) => periodSec('paced', r))
    expect(waits).toEqual([2, 3, 4, 6, 8])
    expect(Object.keys(PACED_SEC).map(Number)).toEqual([...LADDER])
    expect([...waits].sort((a, b) => a - b)).toEqual(waits)
  })
  test('a circle in feet or miles waits as the metric circle at its step does: 1,500 ft as 500 m, 4 mi as 8 km', () => {
    expect(LADDERS.ft.map((r) => periodSec('paced', r))).toEqual([2, 3, 4, 6, 8])
    expect(periodSec('paced', 457.2, [1600, 1600, 1600])).toBe(5); expect(periodSec('paced', 3218.688, [900, 950, 1000])).toBe(6)
  })
  test('pictures that go through fast leave the wait as it is', () => {
    expect(periodSec('paced', 500, [745, 316, 320, 300, 330])).toBe(2)      // two halves at the 158 ms measured for small pictures
    expect(periodSec('paced', 500, [600])).toBe(2)
  })
  test('pictures that take long stretch it: the radio rests three times as long as a picture took', () => {
    expect(periodSec('paced', 500, [1600, 1600, 1600])).toBe(5)             // 0.8 s a half, the figure assumed before the measurement
    expect(periodSec('paced', 500, [900, 950, 1000])).toBe(3)
    expect(periodSec('paced', 4000, [900, 950, 1000])).toBe(6)              // a wide circle waits longer anyway
  })
  test('one slow picture among fast ones does not change the pace, and old ones are forgotten', () => {
    expect(periodSec('paced', 500, [300, 300, 4000, 300, 300])).toBe(2)
    expect(periodSec('paced', 500, [4000, 4000, 4000, 300, 300, 300, 300, 300])).toBe(2)
  })
  test('no wait is longer than 20 s, and it is always a whole number of seconds', () => {
    expect(periodSec('paced', 500, [30000, 30000, 30000])).toBe(LONGEST_SEC)
    for (const ms of [0, 1, 333, 999, 1001, 2500, 7000]) expect(Number.isInteger(periodSec('paced', 1000, [ms]))).toBe(true)
  })
  test('a radius outside the ladder still gets a wait', () => {
    expect(periodSec('paced', 300)).toBe(2); expect(periodSec('paced', 16000)).toBe(8)
  })
})

describe('the other rhythms', () => {
  test('steady is 5 s and fastest is every second, whatever the circle and the glasses', () => {
    for (const r of LADDER) { expect(periodSec('steady', r, [3000])).toBe(5); expect(periodSec('fastest', r, [3000])).toBe(1) }
  })
})

describe('what the pace means for the dots', () => {
  test('at Powell and Market, 2 s apart, a dot moves a median of about a pixel and rarely more than three', async () => {
    const r = await recorded('powell-market'), hops: number[] = []
    let s = start(r.place), before = new Map<string, { x: number; y: number }>()
    for (let t = r.place.answeredAt; t <= r.place.until; t += periodSec('paced', 500)) {
      s = tick(s, r.place, r.segs, t)
      const dots = page(s, r.place, r.segs).scene.dots
      for (const d of dots) { const b = before.get(d.tripId); if (b) hops.push(Math.hypot(d.x - b.x, d.y - b.y)) }
      before = new Map(dots.map((d) => [d.tripId, d]))
    }
    hops.sort((a, b) => a - b)
    const median = hops[Math.floor(hops.length / 2)]!, ninth = hops[Math.floor(hops.length * 0.9)]!
    expect(hops.length).toBeGreaterThan(1000)
    expect(median).toBeGreaterThan(0.8); expect(median).toBeLessThan(1.8)
    expect(ninth).toBeLessThan(3.6)
  })
})
