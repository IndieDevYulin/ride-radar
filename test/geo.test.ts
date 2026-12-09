import { describe, expect, test } from 'bun:test'
import { along, compass8, decodePolyline, detectPrecision, dist, pathLength, toXY } from '../core/geo.ts'

describe('decodePolyline', () => {
  test("Google's own example decodes to its three points", () => {
    const p = decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@', 5)
    expect(p).toEqual([{ lat: 38.5, lon: -120.2 }, { lat: 40.7, lon: -120.95 }, { lat: 43.252, lon: -126.453 }])
  })
  test('an empty string is no points, and a cut-off string keeps the points before the cut', () => {
    expect(decodePolyline('')).toEqual([])
    expect(decodePolyline('_p~iF~ps|U_ulL', 5)).toEqual([{ lat: 38.5, lon: -120.2 }])
  })
  test('the precision is the one that lands the first point on the stop', () => {
    expect(detectPrecision('_p~iF~ps|U_ulLnnqC', { lat: 38.5, lon: -120.2 })).toBe(5)
    expect(detectPrecision('_p~iF~ps|U_ulLnnqC', { lat: 3.85, lon: -12.02 })).toBe(6)
    expect(detectPrecision('_p~iF~ps|U_ulLnnqC', { lat: 10, lon: 10 })).toBeNull()
  })
})

describe('metres around a centre', () => {
  const c = { lat: 37.7847, lon: -122.4079 }
  test('north is +y, east is +x, and a hundredth of a degree is about 1.1 km north', () => {
    const n = toXY({ lat: c.lat + 0.01, lon: c.lon }, c), e = toXY({ lat: c.lat, lon: c.lon + 0.01 }, c)
    expect(n.x).toBeCloseTo(0, 6); expect(n.y).toBeCloseTo(1105.4, 1)
    expect(e.y).toBeCloseTo(0, 6); expect(e.x).toBeGreaterThan(870); expect(e.x).toBeLessThan(890)
    expect(dist(n)).toBeCloseTo(1105.4, 1)
  })
  test('eight compass points, clockwise from north', () => {
    expect(compass8({ x: 0, y: 10 })).toBe('N'); expect(compass8({ x: 10, y: 10 })).toBe('NE'); expect(compass8({ x: 10, y: 0 })).toBe('E')
    expect(compass8({ x: 0, y: -10 })).toBe('S'); expect(compass8({ x: -10, y: 0 })).toBe('W'); expect(compass8({ x: -1, y: 10 })).toBe('N')
  })
})

describe('along a path', () => {
  const L = [{ x: 0, y: 0 }, { x: 0, y: 100 }, { x: 100, y: 100 }] // 100 m north, then 100 m east
  test('length, and the point at a share of it', () => {
    expect(pathLength(L)).toBe(200)
    expect(along(L, 0.25)).toEqual({ x: 0, y: 50, heading: 0 })
    expect(along(L, 0.75)).toEqual({ x: 50, y: 100, heading: 90 })
    expect(along(L, 1)).toEqual({ x: 100, y: 100, heading: 90 })
  })
  test('a share outside 0..1 is held at the ends, and a path of one point stays there', () => {
    expect(along(L, -1)).toMatchObject({ x: 0, y: 0 }); expect(along(L, 9)).toMatchObject({ x: 100, y: 100 })
    expect(along([{ x: 3, y: 4 }], 0.5)).toEqual({ x: 3, y: 4, heading: 0 }); expect(along([], 0.5)).toEqual({ x: 0, y: 0, heading: 0 })
  })
  test('two points on the same spot do not divide by zero', () => {
    expect(along([{ x: 1, y: 1 }, { x: 1, y: 1 }], 0.5)).toEqual({ x: 1, y: 1, heading: 0 })
  })
})
