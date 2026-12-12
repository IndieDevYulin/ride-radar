import { describe, expect, test } from 'bun:test'
import { fmtRange, glyphOf, LADDER, nextRadius, PIC, pickRadius, R_PX, radarScene, shortLabel, within } from '../core/radar.ts'
import { vehiclesAt, type Vehicle } from '../core/trips.ts'
import { toXY } from '../core/geo.ts'
import { recorded } from './load.ts'

const C = { lat: 37, lon: -122 }
const stop = { name: 'S', lat: 37, lon: -122, level: 0 }
/** a vehicle `north` metres north and `east` metres east of the centre */
const veh = (id: string, north: number, east = 0, more: Partial<Vehicle> = {}): Vehicle => {
  const lat = 37 + north / 110_540, lon = -122 + east / (111_320 * Math.cos((37 * Math.PI) / 180))
  return { tripId: id, name: id, mode: 'BUS', lat, lon, frac: 0.5, from: stop, to: stop, etaSec: 60, toAt: 0, delaySec: 0, live: true, below: false, state: 'moving', later: [], path: [{ lat: 37, lon: -122 }, { lat, lon }], ...more }
}

describe('who is inside the circle', () => {
  test('nearest first, with metres east and north, and the edge counts as inside', () => {
    const got = within([veh('far', 900), veh('near', 0, 100), veh('edge', -500), veh('out', 501)], C, 500)
    expect(got.map(v => v.tripId)).toEqual(['near', 'edge'])
    expect(got[0]!.x).toBeCloseTo(100, 3); expect(got[0]!.d).toBeCloseTo(100, 3); expect(got[1]!.y).toBeCloseTo(-500, 3)
  })
})

describe('the radius widens by itself', () => {
  test('the smallest step of the ladder that holds three vehicles', () => {
    expect(pickRadius([veh('a', 100), veh('b', 200), veh('c', 300)], C)).toBe(500)
    expect(pickRadius([veh('a', 100), veh('b', 200), veh('c', 1500)], C)).toBe(2000)
    expect(pickRadius([veh('a', 100), veh('b', 200), veh('c', 3900)], C)).toBe(4000)
  })
  test('with fewer than three anywhere it stops at the widest step and does not grow without end', () => {
    expect(pickRadius([veh('a', 100), veh('b', 90_000)], C)).toBe(LADDER[LADDER.length - 1]!); expect(pickRadius([], C)).toBe(8000)
  })
  test('it widens at once, and narrows only at a re-check, so one bus crossing the edge does not make the picture jump', () => {
    const three = [veh('a', 100), veh('b', 200), veh('c', 300)], two = [veh('a', 100), veh('b', 200), veh('c', 700)]
    const r0 = nextRadius(null, two, C, 1000); expect(r0).toEqual({ radiusM: 1000, pickedAt: 1000 })
    const r1 = nextRadius(r0, three, C, 1010); expect(r1).toBe(r0) // could be 500 now, but it was picked 10 s ago
    const r2 = nextRadius(r1, three, C, 1030); expect(r2).toEqual({ radiusM: 500, pickedAt: 1030 })
    const r3 = nextRadius(r2, two, C, 1031); expect(r3).toEqual({ radiusM: 1000, pickedAt: 1031 }) // too few inside: now
  })
  test('a picked ride sets a floor: the circle never narrows past it at a re-check, and widens at once to hold it', () => {
    const three = [veh('a', 100), veh('b', 200), veh('c', 300)]
    const wide = { radiusM: 1000, pickedAt: 1000 }
    expect(nextRadius(wide, three, C, 1030, 30, LADDER, 700)).toEqual({ radiusM: 1000, pickedAt: 1030 })     // would narrow to 500; the pick at 700 m holds it at the re-check
    expect(nextRadius(wide, three, C, 1030, 30, LADDER, 400)).toEqual({ radiusM: 500, pickedAt: 1030 })      // a pick inside 500 m lets it narrow
    expect(nextRadius({ radiusM: 500, pickedAt: 1029 }, three, C, 1030, 30, LADDER, 1500)).toEqual({ radiusM: 2000, pickedAt: 1030 })   // widens at once, not at the re-check
    expect(nextRadius({ radiusM: 500, pickedAt: 1029 }, three, C, 1030, 30, LADDER, 99_000)).toEqual({ radiusM: 8000, pickedAt: 1030 })  // no wider than the widest step
  })
  test('a clock that jumps back (the replay starts over) picks afresh', () => {
    expect(nextRadius({ radiusM: 4000, pickedAt: 5000 }, [veh('a', 100), veh('b', 200), veh('c', 300)], C, 100)).toEqual({ radiusM: 500, pickedAt: 100 })
  })
})

describe('the picture as shapes', () => {
  test('the centre is the wearer, north is up, and the edge of the radius is the edge of the circle', () => {
    const placed = within([veh('n', 500), veh('e', 0, 250), veh('s', -250)], C, 500)
    const s = radarScene(placed, C, 500)
    const at = (id: string) => s.dots.find(d => d.tripId === id)!
    expect(at('n').x).toBeCloseTo(PIC / 2, 3); expect(at('n').y).toBeCloseTo(PIC / 2 - R_PX, 3)
    expect(at('e').x).toBeCloseTo(PIC / 2 + R_PX / 2, 1); expect(at('s').y).toBeCloseTo(PIC / 2 + R_PX / 2, 3)
    expect(s.rings).toEqual([R_PX, R_PX / 2]); expect(s.scaleLabel).toBe('250 m'); expect(s.size).toBe(288)
  })
  test('buses are dots, trams and cable cars squares, trains rings, ferries diamonds; timetable-only is kept apart', () => {
    expect(['BUS', 'TRAM', 'FUNICULAR', 'SUBWAY', 'REGIONAL_RAIL', 'FERRY', 'COACH'].map(glyphOf)).toEqual(['dot', 'square', 'square', 'ring', 'ring', 'diamond', 'dot'])
    const s = radarScene(within([veh('a', 100, 0, { live: false })], C, 500), C, 500)
    expect(s.dots[0]!.live).toBe(false)
  })
  test('labels stay short, inside the picture, and never cover each other', () => {
    const crowd = Array.from({ length: 30 }, (_, i) => veh(`L${i}`, 40 * Math.sin(i), 40 * Math.cos(i * 1.7)))
    const s = radarScene(within(crowd, C, 500), C, 500)
    const boxes = s.dots.filter(d => d.label).map(d => { const w = d.label!.length * 7 + 2; return { x0: d.align === 'left' ? d.lx : d.lx - w, x1: d.align === 'left' ? d.lx + w : d.lx, y0: d.ly - 6, y1: d.ly + 6 } })
    expect(boxes.length).toBeGreaterThan(0); expect(boxes.length).toBeLessThanOrEqual(12)
    for (const b of boxes) { expect(b.x0).toBeGreaterThanOrEqual(0); expect(b.x1).toBeLessThanOrEqual(PIC) }
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i]!, b = boxes[j]!
      expect(a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0).toBe(false)
    }
  })
  test('the picked vehicle always gets its label, and its next stop is marked when it is inside the circle', () => {
    const crowd = Array.from({ length: 30 }, (_, i) => veh(`L${i}`, 40 * Math.sin(i), 40 * Math.cos(i * 1.7)))
    const placed = within(crowd, C, 500), last = placed[placed.length - 1]!
    const s = radarScene(placed, C, 500, last.tripId)
    const d = s.dots.find(x => x.tripId === last.tripId)!
    expect(d.picked).toBe(true); expect(d.label).toBe(shortLabel(last.name)); expect(s.stopMark).toEqual({ x: PIC / 2, y: PIC / 2 })
    expect(radarScene(placed, C, 500).stopMark).toBeNull()
  })
  test('short names for labels and ranges', () => {
    expect(shortLabel('38R')).toBe('38R'); expect(shortLabel('Yellow-S')).toBe('Y-S'); expect(shortLabel('Powell-Hyde')).toBe('Powe'); expect(shortLabel(' KT ')).toBe('KT')
    expect(fmtRange(250)).toBe('250 m'); expect(fmtRange(1000)).toBe('1 km'); expect(fmtRange(2500)).toBe('2.5 km')
  })
})

describe('the two places', () => {
  test('Powell and Market is dense: the smallest circle holds well over three', async () => {
    const { place, segs } = await recorded('powell-market')
    for (let t = place.answeredAt; t < place.until; t += 30) {
      const v = vehiclesAt(segs, t)
      expect(pickRadius(v, place.centre)).toBe(500); expect(within(v, place.centre, 500).length).toBeGreaterThanOrEqual(8)
    }
  })
  test('Geary and Leavenworth is thin: the circle has to widen for a while, and then it holds at least three all through the replay', async () => {
    const { place, segs } = await recorded('geary-leavenworth')
    const radii = new Set<number>()
    for (let t = place.answeredAt; t < place.until; t += 5) {
      const v = vehiclesAt(segs, t), r = pickRadius(v, place.centre)
      radii.add(r); expect(within(v, place.centre, r).length).toBeGreaterThanOrEqual(3)
    }
    expect([...radii].sort((a, b) => a - b)).toEqual([500, 1000])
  })
  test('the 1 km circle at Geary and Leavenworth stays inside what the answer covers, but for a sliver at its western edge', async () => {
    // Every trip piece of the answer but two long-distance ones comes within 1.57 km of Powell and Market (east-west or
    // north-south, whichever is larger), and pieces are found as far as 1.45 km to the west, 1.49 km to the east and
    // 1.56 km to the south: the box that was asked for reaches at least that far.
    const sf = await recorded('powell-market'), { place } = await recorded('geary-leavenworth')
    const reach = sf.segs.map((s) => Math.min(...s.path.map((p) => { const q = toXY(p, sf.place.centre); return Math.max(Math.abs(q.x), Math.abs(q.y)) }))).sort((a, b) => b - a)
    expect(reach[2]!).toBeLessThan(1600); expect(reach[2]!).toBeGreaterThan(1450)
    const at = toXY(place.centre, sf.place.centre)
    expect(Math.abs(at.y) + 1000).toBeLessThan(1450)                                         // north and south: inside
    expect(at.x + 1000).toBeLessThan(1450)                                                   // east: inside
    expect(-at.x + 1000 - 1450).toBeGreaterThan(100); expect(-at.x + 1000 - 1450).toBeLessThan(180)   // west: up to about 170 m past it
  })
  test('every dot of both recordings lands inside the circle of the picture', async () => {
    for (const id of ['powell-market', 'geary-leavenworth']) {
      const { place, segs } = await recorded(id)
      for (let t = place.answeredAt; t < place.until; t += 20) {
        const v = vehiclesAt(segs, t), r = pickRadius(v, place.centre), s = radarScene(within(v, place.centre, r), place.centre, r)
        for (const d of s.dots) expect(Math.hypot(d.x - s.cx, d.y - s.cy)).toBeLessThanOrEqual(s.rPx + 0.001)
      }
    }
  })
  test('persistent routes and deduplicated stops are extracted from all segments and stay inside the circle', async () => {
    const { place, segs } = await recorded('powell-market')
    const t = place.answeredAt + 40, v = vehiclesAt(segs, t), placed = within(v, place.centre, 500)
    const fromSegs = radarScene(placed, place.centre, 500, null, 12, 'm', segs)
    const fromPlaced = radarScene(placed, place.centre, 500)
    expect(fromSegs.tracks.length).toBeGreaterThan(fromPlaced.tracks.length)
    expect(fromSegs.stops.length).toBeGreaterThan(0)
    for (const st of fromSegs.stops) expect(Math.hypot(st.x - fromSegs.cx, st.y - fromSegs.cy)).toBeLessThanOrEqual(R_PX - 4)
  })
})
