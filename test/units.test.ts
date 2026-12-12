// Feet and miles, or metres and kilometres (core/units.ts): how a distance is written, and which radii the radar's
// circle may take in each.
import { describe, expect, test } from 'bun:test'
import { page, start, tick } from '../core/app.ts'
import { toXY } from '../core/geo.ts'
import { LADDER, nextRadius, pickRadius, radarScene, within } from '../core/radar.ts'
import { vehiclesAt, type Vehicle } from '../core/trips.ts'
import { FEET_UNTIL, FT, LADDERS, MI, fmtDist, fmtRange, metricStep } from '../core/units.ts'
import { detailLines, headline, rowText } from '../core/words.ts'
import { ASCII, recorded } from './load.ts'

describe('the conversions', () => {
  test('are the exact ones: 1 ft = 0.3048 m, 1 mi = 1609.344 m = 5280 ft', () => {
    expect(FT).toBe(0.3048); expect(MI).toBe(1609.344); expect(MI / FT).toBeCloseTo(5280, 9)
  })
})

describe('the radii', () => {
  test('in metres as before; in feet and miles round numbers: 1,500 ft, 3,000 ft, 1 mi, 2 mi, 4 mi', () => {
    expect([...LADDERS.m]).toEqual([500, 1000, 2000, 4000, 8000]); expect(LADDER).toBe(LADDERS.m)
    expect([...LADDERS.ft]).toEqual([457.2, 914.4, 1609.344, 3218.688, 6437.376])
    const exact = [1500 * FT, 3000 * FT, MI, 2 * MI, 4 * MI]
    LADDERS.ft.forEach((r, i) => expect(Math.abs(r - exact[i]!)).toBeLessThan(1e-9))
  })
  test('a circle in feet or miles is never larger than the metric circle at its step, and not much smaller', () => {
    expect(LADDERS.ft.length).toBe(LADDERS.m.length)
    LADDERS.ft.forEach((r, i) => { expect(r).toBeLessThanOrEqual(LADDERS.m[i]!); expect(r).toBeGreaterThan(LADDERS.m[i]! * 0.8); expect(metricStep(r)).toBe(LADDERS.m[i]!) })
    for (const r of LADDERS.m) expect(metricStep(r)).toBe(r)
    expect(metricStep(123)).toBe(123)
    // the next rounder radius would be too large: 2,000 ft > 500 m, 5 mi > 8 km
    expect(2000 * FT).toBeGreaterThan(500); expect(5 * MI).toBeGreaterThan(8000)
  })
  test('each ring is a round number in the unit it is labelled in: the rim and the half-way ring', () => {
    expect(LADDERS.ft.map((r) => fmtRange(r, 'ft'))).toEqual(['1,500 ft', '3,000 ft', '1 mi', '2 mi', '4 mi'])
    expect(LADDERS.ft.map((r) => fmtRange(r / 2, 'ft'))).toEqual(['750 ft', '1,500 ft', '0.5 mi', '1 mi', '2 mi'])
    expect(LADDERS.m.map((r) => fmtRange(r, 'm'))).toEqual(['500 m', '1 km', '2 km', '4 km', '8 km'])
    expect(LADDERS.m.map((r) => fmtRange(r / 2))).toEqual(['250 m', '500 m', '1 km', '2 km', '4 km'])
    for (const unit of ['ft', 'm'] as const) for (const r of LADDERS[unit]) {
      const s = radarScene([], { lat: 37, lon: -122 }, r, null, 12, unit)
      expect(s.rimLabel).toBe(fmtRange(r, unit)); expect(s.scaleLabel).toBe(fmtRange(r / 2, unit)); expect(s.rimLabel.length).toBeLessThanOrEqual(8)
    }
    expect(radarScene([], { lat: 37, lon: -122 }, 500).rimLabel).toBe('500 m')       // metres unless told otherwise: the web demo
  })
  test('the radius is chosen from the ladder of the unit, and a radius of the other unit counts as none', () => {
    const C = { lat: 37, lon: -122 }, stop = { name: 'S', lat: 37, lon: -122, level: 0 }
    const veh = (id: string, north: number): Vehicle => ({ tripId: id, name: id, mode: 'BUS', lat: 37 + north / 110_540, lon: -122, frac: 0.5, from: stop, to: stop, etaSec: 60, toAt: 0, delaySec: 0, live: true, below: false, state: 'moving', later: [], path: [C, C] })
    const v = [veh('a', 100), veh('b', 200), veh('c', 480)]                             // the third is inside 500 m and outside 1,500 ft (457 m)
    expect(pickRadius(v, C)).toBe(500); expect(pickRadius(v, C, LADDERS.ft)).toBe(914.4)
    expect(nextRadius(null, v, C, 100, 30, LADDERS.ft)).toEqual({ radiusM: 914.4, pickedAt: 100 })
    expect(nextRadius({ radiusM: 500, pickedAt: 99 }, v, C, 100, 30, LADDERS.ft)).toEqual({ radiusM: 914.4, pickedAt: 100 })     // the unit was changed a second ago: afresh, not at the next re-check
    expect(nextRadius({ radiusM: 914.4, pickedAt: 99 }, v, C, 100)).toEqual({ radiusM: 500, pickedAt: 100 })
    const kept = { radiusM: 914.4, pickedAt: 99 }; expect(nextRadius(kept, v, C, 100, 30, LADDERS.ft)).toBe(kept)
  })
})

describe('a distance in a row', () => {
  test('metres to the nearest ten under a kilometre, as feet are, then kilometres with one decimal', () => {
    expect(fmtDist(172.4)).toBe('170m'); expect(fmtDist(4.9, 'm')).toBe('<10m'); expect(fmtDist(994.9, 'm')).toBe('990m'); expect(fmtDist(999.6, 'm')).toBe('1.0km'); expect(fmtDist(1000, 'm')).toBe('1.0km'); expect(fmtDist(2449, 'm')).toBe('2.4km')
    let last = -1
    for (let m = 0; m <= 9000; m += 0.7) {
      const s = fmtDist(m, 'm'), n = s === '<10m' ? 0 : s.endsWith('km') ? Number(s.slice(0, -2)) * 1000 : Number(s.slice(0, -1))
      expect(s).toMatch(/^(<10m|\d{2,3}m|\d+\.\dkm)$/); expect(n).toBeGreaterThanOrEqual(last - 1e-6); last = Math.max(last, n)
    }
  })
  test('feet to the nearest ten under 1,000 ft, then miles with one decimal; never a single foot, never "0ft"', () => {
    expect(FEET_UNTIL).toBe(1000)
    expect(fmtDist(172.4, 'ft')).toBe('570ft')        // 565.6 ft
    expect(fmtDist(30.48, 'ft')).toBe('100ft'); expect(fmtDist(28, 'ft')).toBe('90ft'); expect(fmtDist(3.05, 'ft')).toBe('10ft')
    expect(fmtDist(1.5, 'ft')).toBe('<10ft'); expect(fmtDist(0, 'ft')).toBe('<10ft')         // 4.9 ft rounds to nothing
    expect(fmtDist(303, 'ft')).toBe('990ft')          // 994 ft
    expect(fmtDist(303.3, 'ft')).toBe('0.2mi')        // 995.1 ft is written as 1,000 ft, so in miles: 0.19 mi
    expect(fmtDist(304.8, 'ft')).toBe('0.2mi'); expect(fmtDist(457.2, 'ft')).toBe('0.3mi'); expect(fmtDist(MI, 'ft')).toBe('1.0mi'); expect(fmtDist(4000, 'ft')).toBe('2.5mi')
    // farther is never written as nearer, and every form is short enough for its column
    let last = -1
    for (let m = 0; m <= 9000; m += 0.7) {
      const s = fmtDist(m, 'ft'), n = s === '<10ft' ? 0 : s.endsWith('ft') ? Number(s.slice(0, -2)) : Number(s.slice(0, -2)) * 5280
      expect(s).toMatch(/^(<10ft|\d{2,3}ft|\d\.\dmi)$/); expect(n).toBeGreaterThanOrEqual(last - 1e-6); last = Math.max(last, n)
      if (s.endsWith('ft') && s !== '<10ft') { expect(n % 10).toBe(0); expect(n).toBeLessThan(1000) }
    }
  })
  test('the words carry the unit: a row, the headline; a ride\'s detail names no distance (its place is in street words)', async () => {
    const { place, segs } = await recorded('powell-market'), t = place.answeredAt + 40
    const placed = within(vehiclesAt(segs, t), place.centre, 457.2), v = placed[0]!
    expect(rowText(v, false, 'ft')).toContain(fmtDist(v.d, 'ft')); expect(rowText(v)).toContain(fmtDist(v.d, 'm')); expect(rowText(v, true, 'ft').length).toBeLessThanOrEqual(24)
    expect(headline('Powell & Market', 457.2, 'ft')).toBe('POWELL & MARKET  1,500ft'); expect(headline('Powell & Market', 1609.344, 'ft')).toBe('POWELL & MARKET      1mi'); expect(headline('Powell & Market', 500)).toBe('POWELL & MARKET     500m')
    expect(detailLines(v).join(' ')).not.toMatch(/\d(ft|mi|m|km)\b/); expect(detailLines(v).at(-1)).not.toMatch(/ of you$/)
    for (const line of [...detailLines(v), rowText(v, true, 'ft'), headline(place.name, 914.4, 'ft')]) { expect(line.length).toBeLessThanOrEqual(24); expect(line).toMatch(ASCII) }
  })
})

describe('the two places, in feet', () => {
  test('Powell and Market stays in the 1,500 ft circle; Geary and Leavenworth widens to 3,000 ft at 62 s and narrows at 152 s', async () => {
    for (const [id, want] of [['powell-market', ['0:457.2']], ['geary-leavenworth', ['0:457.2', '62:914.4', '152:457.2']]] as const) {
      const { place, segs } = await recorded(id)
      let s = start(place, 'ft'); const changes: string[] = []; let last = -1
      for (let t = place.answeredAt; t < place.until; t++) {
        s = tick(s, place, segs, t)
        if (s.radius!.radiusM !== last) { last = s.radius!.radiusM; changes.push(`${t - place.answeredAt}:${last}`) }
        const p = page(s, place, segs)
        expect(p.unit).toBe('ft'); expect(p.radiusM).toBe(last); expect(p.placed.length).toBeGreaterThanOrEqual(3)
        for (const v of p.placed) expect(v.d).toBeLessThanOrEqual(metricStep(last))          // every dot is inside the metric circle of the step too
        expect(p.texts[0]!.text).toMatch(/(1,500ft|3,000ft)$/)
      }
      expect(changes).toEqual([...want])
    }
  })
  test('the 3,000 ft circle at Geary and Leavenworth reaches less far past what the answer covers than the 1 km circle does: under 90 m, where that one reaches 170 m', async () => {
    const sf = await recorded('powell-market'), { place } = await recorded('geary-leavenworth'), at = toXY(place.centre, sf.place.centre)
    expect(-at.x + 914.4 - 1450).toBeGreaterThan(60); expect(-at.x + 914.4 - 1450).toBeLessThan(90)        // west (test/radar.test.ts has the 1,450 m and the metric circle)
    expect(Math.abs(at.y) + 914.4).toBeLessThan(1450); expect(at.x + 914.4).toBeLessThan(1450)
  })
})
