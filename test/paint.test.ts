// The radar picture: what src/paint.ts draws from core's shapes, and how large a half is once encoded.
import { describe, expect, test } from 'bun:test'
import { page, press, start, tick, type State } from '../core/app.ts'
import { CORNER, radarScene, type Scene } from '../core/radar.ts'
import { headingOn } from '../core/trips.ts'
import type { Unit } from '../core/units.ts'
import { glyph, textWidth } from '../src/font.ts'
import { GLYPH_H } from '../src/font.ts'
import { LEVEL, Picture, TIER, halves, paintRadar, rimSpot, scaleSpot } from '../src/paint.ts'
import { encodePng } from '../src/png.ts'
import { recorded } from './load.ts'

const sf = await recorded('powell-market'), gl = await recorded('geary-leavenworth')
const at = (r: typeof sf, dt: number, unit?: Unit): State => tick(start(r.place, unit), r.place, r.segs, r.place.answeredAt + dt)
const count = (px: Uint8Array, level: number) => px.reduce((n, v) => n + (v === level ? 1 : 0), 0)
const rows = (px: Uint8Array, w: number, x: number, y: number, len: number, h: number) => Array.from({ length: h }, (_, r) => Array.from(px.subarray((y + r) * w + x, (y + r) * w + x + len), (v) => (v ? '#' : '.')).join(''))

describe('the letters inside the picture', () => {
  test('a glyph is 5 columns of 7 rows; N, 5 and R have their shapes', () => {
    const p = new Picture(40, 12)
    p.text('N5R', 2, 6, 15)
    expect(rows(p.levels(), 40, 2, 3, 17, 7)).toEqual([
      '#...#.#####.####.',
      '#...#.#.....#...#',
      '##..#.####..#...#',
      '#.#.#.....#.####.',
      '#..##.....#.#.#..',
      '#...#.#...#.#..#.',
      '#...#..###..#...#',
    ])
    expect(textWidth('N5R')).toBe(17); expect(textWidth('')).toBe(0)
  })
  test('every printable character has a glyph with something in it; an accented letter is its plain letter; anything else is a question mark', () => {
    for (let c = 0x21; c <= 0x7e; c++) expect(glyph(String.fromCharCode(c)).some((col) => col > 0)).toBe(true)
    expect(glyph(' ')).toEqual([0, 0, 0, 0, 0])
    expect(glyph(String.fromCharCode(0xe9))).toEqual(glyph('e')); expect(glyph(String.fromCharCode(0xdc))).toEqual(glyph('U'))
    for (const odd of [String.fromCharCode(0x4e2d), String.fromCharCode(0x2192), '\n', '']) expect(glyph(odd)).toEqual(glyph('?'))
  })
  test('text can be set from its left, its middle or its right, and clears the ground under it', () => {
    const p = new Picture(60, 20)
    p.rect(0, 0, 60, 20, 4)
    const box = p.text('38R', 58, 10, 15, 'right')
    expect(box).toEqual({ x: 40, y: 6, w: 19, h: 9 })
    const px = p.levels()
    expect(px[6 * 60 + 40]).toBe(0); expect(px[5 * 60 + 40]).toBe(4); expect(px[6 * 60 + 39]).toBe(4)   // the ground is cleared one pixel around, no further
    expect(count(px, 15)).toBeGreaterThan(30)
  })
})

describe('shapes', () => {
  test('a pixel is taken whole or not at all: every level in a picture is one the painter names', () => {
    const named = new Set<number>([0, ...Object.values(LEVEL)])
    for (const r of [sf, gl]) for (const dt of [0, 40, 100, 170]) {
      const s = press(press(at(r, dt), r.place, r.segs, 'down'), r.place, r.segs, 'down')
      for (const v of new Set(paintRadar(page(s, r.place, r.segs).scene, 'RECORDED'))) expect(named.has(v)).toBe(true)
    }
  })
  test('a disc, a circle line, a line and a diamond land where they are asked', () => {
    const p = new Picture(40, 40)
    p.disc(20, 20, 3.8, 15)
    const px = p.levels()
    expect(px[20 * 40 + 20]).toBe(15); expect(px[20 * 40 + 23]).toBe(15); expect(px[20 * 40 + 24]).toBe(0)
    expect(count(px, 15)).toBeGreaterThan(40); expect(count(px, 15)).toBeLessThan(56)          // a circle of radius 3.8 is 45 pixels
    const q = new Picture(40, 40)
    q.circle(20, 20, 9, 1.5, 15)
    const ring = q.levels()
    expect(ring[20 * 40 + 20]).toBe(0); expect(ring[20 * 40 + 29]).toBe(15); expect(ring[20 * 40 + 10]).toBe(15); expect(ring[11 * 40 + 20]).toBe(15)
    const l = new Picture(40, 40)
    l.line(5, 5.5, 30, 5.5, 1, 4)
    expect(count(l.levels(), 4)).toBeGreaterThanOrEqual(25); expect(l.levels()[5 * 40 + 17]).toBe(4); expect(l.levels()[7 * 40 + 17]).toBe(0)
    const c = new Picture(40, 40)
    c.line(0, 20.5, 40, 20.5, 1, 4, { cx: 20, cy: 20, r: 5 })
    expect(count(c.levels(), 4)).toBeLessThanOrEqual(11); expect(c.levels()[20 * 40 + 2]).toBe(0)   // only inside the circle
    const d = new Picture(40, 40)
    d.diamond(20, 20, 5, 15)
    expect(d.levels()[20 * 40 + 24]).toBe(15); expect(d.levels()[16 * 40 + 24]).toBe(0)
    const off = new Picture(10, 10)
    off.disc(-3, -3, 2, 15); off.text('AB', 30, 30, 15); off.line(-10, -10, -5, -5, 2, 15)
    expect(count(off.levels(), 15)).toBe(0)                                                    // nothing is written outside the picture
  })
  test('a dashed circle has gaps', () => {
    const full = new Picture(140, 140), dash = new Picture(140, 140)
    full.circle(70, 70, 64, 1, 5); dash.circle(70, 70, 64, 1, 5, [3, 5])
    const a = count(full.levels(), 5), b = count(dash.levels(), 5)
    expect(b).toBeGreaterThan(a * 0.25); expect(b).toBeLessThan(a * 0.5)
  })
})

describe('the radar picture', () => {
  test('the same scene gives the same pixels, 288 x 288, and another moment gives others', () => {
    const a = paintRadar(page(at(sf, 40), sf.place, sf.segs).scene, 'RECORDED'), b = paintRadar(page(at(sf, 40), sf.place, sf.segs).scene, 'RECORDED')
    expect(a.length).toBe(288 * 288); expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true)
    expect(Buffer.from(a).equals(Buffer.from(paintRadar(page(at(sf, 50), sf.place, sf.segs).scene, 'RECORDED')))).toBe(false)
  })
  test('the corner words at their widest, "12:45pm, 59 min old", stand under the ring, clear of its range and of every vehicle\'s name', () => {
    const widest = '12:45pm, 59 min old', w = textWidth(widest)
    expect(w).toBe(113); expect(2 + w).toBeLessThanOrEqual(CORNER.x1 - 2)
    const letters = { x0: 2, x1: 2 + w, y0: 288 - 7 - GLYPH_H / 2, y1: 288 - 7 + GLYPH_H / 2 }
    expect(letters.y0).toBeGreaterThan(144 + 128 + 1)                                                    // below the ring's lowest row (272), with its 1 px edge
    let n = 0
    for (const r of [sf, gl]) for (const unit of ['m', 'ft'] as const) for (let dt = 0; dt < 180; dt += 5) for (const ring of [false, true]) {
      const s0 = at(r, dt, unit), scene = page(ring ? press(s0, r.place, r.segs, 'down') : s0, r.place, r.segs).scene; n++
      const rim = rimSpot(scene), rw = textWidth(scene.rimLabel)
      expect(rim.x - rw / 2 > letters.x1 + 1 || rim.y + GLYPH_H / 2 < letters.y0 - 1).toBe(true)          // the circle's range, wherever it stands
      for (const d of scene.dots) if (d.label) {
        const lw = textWidth(d.label), l = d.align === 'left' ? d.lx : d.lx - lw
        expect(l > CORNER.x1 || d.ly + 6 <= CORNER.y0).toBe(true)                                           // no vehicle's name in the corner
      }
      const px = paintRadar(scene, widest)
      for (let x = letters.x0; x < letters.x1; x++) for (let y = letters.y0; y < letters.y1; y++) expect([0, LEVEL.mark]).toContain(px[y * 288 + x]!)   // nothing else lit in it
    }
    expect(n).toBe(288)
  })
  test('corner mark: quiet when bare (no EST. watermark), RECORDED when the data is a recording', () => {
    const scene = radarScene([], sf.place.centre, 500)
    const bare = paintRadar(scene), marked = paintRadar(scene, 'RECORDED')
    const corner = (px: Uint8Array, x0: number, x1: number) => { let n = 0; for (let y = 272; y < 288; y++) for (let x = x0; x < x1; x++) n += px[y * 288 + x] ? 1 : 0; return n }
    expect(corner(bare, 240, 288)).toBe(0); expect(corner(marked, 240, 288)).toBe(0)   // EST. watermark removed from radar HUD
    expect(corner(bare, 0, 60)).toBe(0); expect(corner(marked, 0, 60)).toBeGreaterThan(60)                              // RECORDED, lower left
    expect(count(marked, LEVEL.mark)).toBeGreaterThan(60)
  })
  test('an empty circle still shows its rings, north, the scale and the wearer', () => {
    const px = paintRadar(radarScene([], sf.place.centre, 500))
    expect(count(px, LEVEL.ring)).toBeGreaterThan(600); expect(count(px, LEVEL.halfRing)).toBeGreaterThan(100); expect(count(px, LEVEL.north)).toBeGreaterThan(10)
    expect(px[144 * 288 + 144]).toBe(LEVEL.you); expect(px[144 * 288 + 147]).toBe(LEVEL.you); expect(px[147 * 288 + 144]).toBe(LEVEL.you)
  })
  test('the half-way ring\'s range stands at the bottom of that ring, and moves along it when a vehicle is there', () => {
    const empty = radarScene([], gl.place.centre, 1000)
    expect(empty.scaleLabel).toBe('500 m'); expect(scaleSpot(empty)).toEqual({ x: 144, y: 144 + 64 + 1 })
    const dot = { tripId: 'a', x: 150, y: 210, glyph: 'dot' as const, live: true, picked: false, label: '19', lx: 157, ly: 210, align: 'left' as const }
    const moved = scaleSpot({ ...empty, dots: [dot] })
    expect(moved.y).toBeLessThan(205); expect(Math.abs(Math.hypot(moved.x - 144, moved.y - 1 - 144) - 64)).toBeLessThan(0.01)      // still on the ring
    let n = 0, elsewhere = 0
    for (const unit of ['ft', 'm'] as const) for (const r of [sf, gl]) for (let dt = 0; dt <= r.place.until - r.place.answeredAt; dt += 3) for (const downs of [0, 1, 3]) {
      let s = at(r, dt, unit); for (let i = 0; i < downs; i++) s = press(s, r.place, r.segs, 'down')
      const scene = page(s, r.place, r.segs).scene, c = scaleSpot(scene), w = scene.scaleLabel.length * 6 + 1
      n++; if (c.y !== 209) elsewhere++
      // no vehicle stands on the words (unless all seven places are taken, which neither recording has)
      for (const d of scene.dots) expect(Math.abs(d.x - c.x) > w / 2 + 3 || Math.abs(d.y - c.y) > 7).toBe(true)
    }
    expect(n).toBeGreaterThan(100); expect(elsewhere).toBeGreaterThan(0); expect(elsewhere).toBeLessThan(n / 2)
  })
  test('the circle\'s radius is written on the outer ring: at the bottom, under the half-way ring\'s range, in the unit of the scene', () => {
    const m = radarScene([], sf.place.centre, 500), ft = radarScene([], sf.place.centre, 457.2, null, 12, 'ft')
    expect([m.rimLabel, m.scaleLabel]).toEqual(['500 m', '250 m']); expect([ft.rimLabel, ft.scaleLabel]).toEqual(['1,500 ft', '750 ft'])
    const round = (c: { x: number; y: number }) => ({ x: Math.round(c.x * 1e6) / 1e6, y: Math.round(c.y * 1e6) / 1e6 })
    expect(round(rimSpot(m))).toEqual({ x: 144, y: 144 + 128 + 1 }); expect(round(rimSpot(ft))).toEqual({ x: 144, y: 273 }); expect(round(scaleSpot(ft))).toEqual({ x: 144, y: 209 })
    // its letters are there, at the ring's brightness, and the ring's line is broken where they stand
    const px = paintRadar(ft, 'RECORDED'), lit = (x0: number, x1: number, y0: number, y1: number, level: number) => { let n = 0; for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) n += px[y * 288 + x] === level ? 1 : 0; return n }
    const w = textWidth(ft.rimLabel), left = Math.round(144 - w / 2), top = Math.round(273 - GLYPH_H / 2)
    const alone = new Picture(60, 9); alone.text(ft.rimLabel, 1, 4.5, 1)
    expect(lit(left, left + w - 1, top, top + GLYPH_H - 1, LEVEL.rim)).toBe(count(alone.levels(), 1))            // exactly the label's own pixels: no ring line runs through it
    expect(lit(left - 1, left + w, top - 1, top - 1, 0)).toBe(w + 2); expect(lit(left - 1, left + w, top + GLYPH_H, top + GLYPH_H, 0)).toBe(w + 2)      // a black line above and below
    expect(lit(left - 6, left - 6, 264, 273, LEVEL.ring)).toBe(1); expect(lit(left + w + 5, left + w + 5, 264, 273, LEVEL.ring)).toBe(1)       // the ring goes on at both sides
    // the corner words begin a row lower and 70 pixels and more to the side
    expect(top + GLYPH_H - 1).toBe(276); expect(lit(0, 287, 277, 277, 0)).toBe(288); expect(lit(52, 260, 278, 287, 0)).toBe(209 * 10)
  })
  test('the radius on the rim gives way: to a vehicle, a vehicle\'s name, the picked ride\'s stop and the half-way range; it never comes near the N; at every moment of both replays, in both units', () => {
    const empty = radarScene([], gl.place.centre, 1000)
    const dot = { tripId: 'a', x: 150, y: 270, glyph: 'dot' as const, live: true, picked: false, label: '19', lx: 157, ly: 264, align: 'left' as const }
    const moved = rimSpot({ ...empty, dots: [dot] })
    expect(moved.y).toBeLessThan(273); expect(Math.abs(Math.hypot(moved.x - 144, moved.y - 1 - 144) - 128)).toBeLessThan(0.01)       // still on the ring
    expect(moved.x).toBeLessThan(144)                                                                                          // to the side the vehicle is not on
    const stop = rimSpot({ ...empty, stopMark: { x: 144, y: 270 } }); expect(stop.y).toBeLessThan(273)
    const box = (label: string, c: { x: number; y: number }) => ({ x0: c.x - textWidth(label) / 2, x1: c.x + textWidth(label) / 2, y0: c.y - GLYPH_H / 2, y1: c.y + GLYPH_H / 2 })      // the letters, without their black edge
    const hit = (a: ReturnType<typeof box>, b: ReturnType<typeof box>) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0
    let n = 0, elsewhere = 0
    const check = (scene: Scene) => {
      const c = rimSpot(scene), mine = box(scene.rimLabel, c); n++; if (c.y !== 273) elsewhere++
      expect(Math.abs(Math.hypot(c.x - 144, c.y - 1 - 144) - 128)).toBeLessThan(0.01)                      // on the outer ring
      expect(c.y - 1).toBeGreaterThanOrEqual(144 + 128 * 0.5 - 0.01)                                        // in its lower part: at most 60 degrees from the bottom…
      expect(hit(mine, box('N', { x: 144, y: 17 }))).toBe(false); expect(mine.y0 - 22).toBeGreaterThan(180) // …so nowhere near the N at the top
      expect(mine.x0).toBeGreaterThanOrEqual(1); expect(mine.x1).toBeLessThanOrEqual(287); expect(mine.y1).toBeLessThanOrEqual(277)      // inside the picture, above the corner words' line
      expect(hit(mine, { x0: 0, x1: 118, y0: 277, y1: 288 })).toBe(false); expect(hit(mine, { x0: 261, x1: 288, y0: 277, y1: 288 })).toBe(false)  // the corner words at their widest, EST.
      expect(hit(mine, box(scene.scaleLabel, scaleSpot(scene)))).toBe(false)                                // not on the half-way range
      for (const d of scene.dots) {                                                                         // on no vehicle and on no vehicle's name (both recordings always leave one of the nine places free)
        expect(d.x < mine.x0 - 3 || d.x > mine.x1 + 3 || d.y < mine.y0 - 3 || d.y > mine.y1 + 3).toBe(true)
        if (d.label) { const lw = textWidth(d.label), l = d.align === 'left' ? d.lx : d.lx - lw; expect(hit(mine, { x0: l, x1: l + lw, y0: d.ly - GLYPH_H / 2, y1: d.ly + GLYPH_H / 2 })).toBe(false) }
      }
      if (scene.stopMark) expect(hit(mine, { x0: scene.stopMark.x - 4, x1: scene.stopMark.x + 4, y0: scene.stopMark.y - 4, y1: scene.stopMark.y + 4 })).toBe(false)
    }
    for (const unit of ['ft', 'm'] as const) for (const r of [sf, gl]) for (let dt = 0; dt <= r.place.until - r.place.answeredAt; dt += 2) {
      const s = at(r, dt, unit)
      check(page(s, r.place, r.segs).scene); check(page(press(s, r.place, r.segs, 'down'), r.place, r.segs).scene); check(page(press(press(press(s, r.place, r.segs, 'down'), r.place, r.segs, 'down'), r.place, r.segs, 'down'), r.place, r.segs).scene)
    }
    console.log(`the radius on the rim: at the bottom in ${n - elsewhere} of ${n} pictures, moved along the rim in ${elsewhere}`)
    expect(n).toBeGreaterThan(1000); expect(elsewhere).toBeGreaterThan(0); expect(elsewhere).toBeLessThan(n / 2)
  })
  test('brightness: four steps and no more, each part at its step, and nothing between black and the dimmest step', () => {
    expect(TIER).toEqual({ rides: 15, place: 11, frame: 8, legend: 5 })
    expect(LEVEL).toEqual({ live: 15, label: 15, labelPicked: 15, pickRing: 15, timetable: 11, you: 11, stop: 11, ring: 8, halfRing: 8, north: 8, scale: 8, rim: 8, track: 5, est: 5, mark: 5 })
    const steps = Object.values(TIER) as number[]
    for (let i = 1; i < steps.length; i++) expect(steps[i - 1]! - steps[i]!).toBeGreaterThanOrEqual(3)      // a step is told from the next at a glance
    expect(Math.min(...steps)).toBeGreaterThanOrEqual(4)                                                   // a quarter of full, as the dimmest words (text level 1 of 4), or brighter
    for (const unit of ['ft', 'm'] as const) for (const r of [sf, gl]) for (const dt of [0, 40, 95, 150]) {
      const s = press(at(r, dt, unit), r.place, r.segs, 'down'), px = paintRadar(page(s, r.place, r.segs).scene, 'RECORDED')
      expect([...new Set(px)].sort((a, b) => a - b)).toEqual([0, 5, 8, 11, 15])                             // every picture uses all four, and nothing else
    }
    // which part has which step, read from a picture: the cross, the rim, a route, the corner words, a vehicle, its name
    const scene = page(press(at(sf, 40, 'ft'), sf.place, sf.segs, 'down'), sf.place, sf.segs).scene, px = paintRadar(scene, 'RECORDED'), at2 = (x: number, y: number) => px[Math.floor(y) * 288 + Math.floor(x)]
    expect(at2(144, 144)).toBe(TIER.place); expect(at2(144 + 127.6, 144)).toBe(TIER.frame)
    const picked = scene.dots.find((d) => d.picked)!; expect(at2(picked.x + 9, picked.y)).toBe(TIER.rides)
    let rec = 0, routes = 0; for (let y = 278; y < 285; y++) for (let x = 0; x < 288; x++) { if (px[y * 288 + x] === TIER.legend && x < 52) rec++ }
    expect(rec).toBeGreaterThan(60); for (let y = 278; y < 285; y++) for (let x = 0; x < 288; x++) expect([0, TIER.legend]).toContain(px[y * 288 + x]!)   // the corner words, at the dimmest step
    for (let i = 0; i < px.length; i++) if (px[i] === TIER.legend && Math.floor(i / 288) < 270) routes++
    expect(routes).toBeGreaterThan(300)                                                                    // the routes under the dots
    expect(count(px, TIER.rides)).toBeGreaterThan(600)                                                     // vehicles and their names
  })
  test('orientation ticks: north has an upward triangle and N, east and west have rim ticks with E and W, and south gets a tick when clear of the rim label', () => {
    const empty = radarScene([], sf.place.centre, 500)
    const px = paintRadar(empty)
    const row = (y: number, x0 = 138, x1 = 151) => { let n = 0; for (let x = x0; x < x1; x++) n += px[y * 288 + x] === LEVEL.north ? 1 : 0; return n }
    // North: upward triangle on the rim (y = 12..15) and N directly above it (y = 2..8), centered at x = 144
    expect(row(12)).toBeLessThan(row(13)); expect(row(13)).toBeLessThan(row(15) + 1); expect(row(12)).toBeGreaterThan(0)
    expect(rows(px, 288, 142, 2, 5, 7)).toEqual(['#...#', '#...#', '##..#', '#.#.#', '#..##', '#...#', '#...#'])
    // East: outward tick (x = 273..276, y = 144) and E (x = 280..284, y = 141..147), well inside 288
    expect(px[144 * 288 + 275]).toBe(LEVEL.north)
    expect(rows(px, 288, 280, 141, 5, 7)).toEqual(['#####', '#....', '#....', '####.', '#....', '#....', '#####'])
    // West: outward tick (x = 12..15, y = 144) and W (x = 4..8, y = 141..147), well inside 0..287
    expect(px[144 * 288 + 13]).toBe(LEVEL.north)
    expect(rows(px, 288, 4, 141, 5, 7)).toEqual(['#...#', '#...#', '#...#', '#.#.#', '#.#.#', '##.##', '#...#'])
    // South: when the rim label moves aside from 180°, the south outward tick appears at (144, 273..276) without touching row 277
    const dot = { tripId: 'a', x: 144, y: 270, glyph: 'dot' as const, live: true, picked: false, label: '19', lx: 151, ly: 264, align: 'left' as const }
    const movedPx = paintRadar({ ...empty, dots: [dot] })
    expect(movedPx[275 * 288 + 144]).toBe(LEVEL.north)
    expect(movedPx[277 * 288 + 144]).toBe(0)
  })
  test('a picked vehicle gets its ring and its next stop; a vehicle with no live delay is hollow and one step dimmer', () => {
    const s0 = at(sf, 40), s1 = press(s0, sf.place, sf.segs, 'down')
    const p0 = page(s0, sf.place, sf.segs), p1 = page(s1, sf.place, sf.segs), a = paintRadar(p0.scene), b = paintRadar(p1.scene)
    const d = p1.scene.dots.find((x) => x.picked)!
    expect(a[Math.round(d.y - 0.5) * 288 + Math.round(d.x + 9 - 0.5)]).not.toBe(LEVEL.pickRing)
    expect(b[Math.round(d.y - 0.5) * 288 + Math.round(d.x + 9 - 0.5)]).toBe(LEVEL.pickRing)
    expect(count(b, LEVEL.pickRing)).toBeGreaterThan(count(a, LEVEL.pickRing) + 40)
    const hollow = p0.scene.dots.find((x) => !x.live && x.glyph === 'dot')!
    expect(a[Math.floor(hollow.y) * 288 + Math.floor(hollow.x)]).toBe(0)
    let rim = 0; for (let dy = -5; dy <= 5; dy++) for (let dx = -5; dx <= 5; dx++) { const v = a[Math.floor(hollow.y + dy) * 288 + Math.floor(hollow.x + dx)]; if (v === LEVEL.timetable) rim++; expect(v).not.toBe(LEVEL.live) }
    expect(rim).toBeGreaterThan(10)                                                                      // its outline, at the step below the tracked rides
    const solid = p0.scene.dots.filter((x) => x.live && x.glyph === 'dot').at(-1)!     // the farthest: nothing is drawn over it
    expect(a[Math.floor(solid.y) * 288 + Math.floor(solid.x)]).toBe(LEVEL.live)
  })
  test('layer toggles: turning off routes, stops, or vehicles removes only that layer from the painted radar', () => {
    const s = press(at(sf, 40), sf.place, sf.segs, 'down')
    const scene = page(s, sf.place, sf.segs).scene
    expect(scene.tracks.length).toBeGreaterThan(0); expect(scene.stops.length).toBeGreaterThan(0); expect(scene.dots.length).toBeGreaterThan(0)
    const all = paintRadar(scene, 'RECORDED')
    const noVehicles = paintRadar(scene, 'RECORDED', { vehicles: false, stops: true, routes: true })
    const noStops = paintRadar(scene, 'RECORDED', { vehicles: true, stops: false, routes: true })
    const noRoutes = paintRadar(scene, 'RECORDED', { vehicles: true, stops: true, routes: false })
    const none = paintRadar(scene, 'RECORDED', { vehicles: false, stops: false, routes: false })
    expect(count(noVehicles, LEVEL.live)).toBe(0)
    expect(count(noVehicles, LEVEL.track)).toBeGreaterThan(0)
    expect(count(noRoutes, LEVEL.track)).toBeLessThan(count(all, LEVEL.track))
    expect(count(noStops, LEVEL.track)).toBeLessThan(count(all, LEVEL.track))
    expect(count(noStops, LEVEL.stop)).toBeLessThan(count(all, LEVEL.stop))
    expect(count(none, LEVEL.live)).toBe(0)
    expect(Buffer.from(all).equals(Buffer.from(noStops))).toBe(false)
    expect(Buffer.from(all).equals(Buffer.from(noRoutes))).toBe(false)
  })
  test('headingOn: north/east/south/west along polyline, from->to fallback, and zero-length fallback', () => {
    const o = { lat: 37.78, lon: -122.41 }
    const n = { lat: 37.79, lon: -122.41 }, e = { lat: 37.78, lon: -122.40 }, s = { lat: 37.77, lon: -122.41 }, w = { lat: 37.78, lon: -122.42 }
    // L-shaped polyline: north on first half, east on second half
    const poly = [o, n, { lat: 37.79, lon: -122.40 }]
    const hN = headingOn(poly, 0.25, o, e)!
    expect(hN.dx).toBeCloseTo(0, 3); expect(hN.dy).toBeCloseTo(-1, 3)
    const hE = headingOn(poly, 0.75, o, e)!
    expect(hE.dx).toBeCloseTo(1, 3); expect(hE.dy).toBeCloseTo(0, 3)
    const hS = headingOn([o, s], 0.5, o, s)!
    expect(hS.dx).toBeCloseTo(0, 3); expect(hS.dy).toBeCloseTo(1, 3)
    const hW = headingOn([o, w], 0.5, o, w)!
    expect(hW.dx).toBeCloseTo(-1, 3); expect(hW.dy).toBeCloseTo(0, 3)
    // Empty or degenerate polyline falls back to from -> to
    const fallback = headingOn([], 0.5, o, e)!
    expect(fallback.dx).toBeCloseTo(1, 3); expect(fallback.dy).toBeCloseTo(0, 3)
    // Zero-length everywhere returns undefined
    expect(headingOn([o, o], 0.5, o, o)).toBeUndefined()
  })
  test('directional heading markers: regular dot draws forward nose along heading, picked dot draws oriented dart', () => {
    const base = radarScene([], sf.place.centre, 500)
    const regularEast = { ...base, dots: [{ tripId: 'a', x: 144, y: 100, glyph: 'dot' as const, live: true, picked: false, heading: { dx: 1, dy: 0 }, label: null, lx: 0, ly: 0, align: 'left' as const }] }
    const pxReg = paintRadar(regularEast)
    expect(pxReg[100 * 288 + 150]).toBe(LEVEL.live)       // forward nose tip 6 px east of dot center
    expect(pxReg[100 * 288 + 138]).toBe(0)                // nothing 6 px west (behind)
    const pickedNorth = { ...base, dots: [{ tripId: 'b', x: 144, y: 100, glyph: 'dot' as const, live: true, picked: true, heading: { dx: 0, dy: -1 }, label: null, lx: 0, ly: 0, align: 'left' as const }] }
    const pxPick = paintRadar(pickedNorth)
    expect(pxPick[94 * 288 + 144]).toBe(LEVEL.live)       // dart tip 6 px north of center
    expect(pxPick[104 * 288 + 144]).toBe(0)               // notch behind center is dark
  })
})

describe('how large a radar half is', () => {
  // The glasses took pictures of 120 to 310 bytes in a median of 158 ms (2026-12-08). A radar half is several times that.
  test('between 0.8 and 2.5 KB as a PNG, all through both replays, with and without a pick', () => {
    const sizes: Record<string, number[]> = {}
    for (const unit of ['ft', 'm'] as const) for (const r of [sf, gl]) {
      let s = start(r.place, unit)
      for (let t = r.place.answeredAt; t <= r.place.until; t += 3) {
        s = tick(s, r.place, r.segs, t)
        for (const view of [s, press(s, r.place, r.segs, 'down')]) {
          const h = halves(paintRadar(page(view, r.place, r.segs).scene, 'RECORDED'), 288)
          expect(h.top.length).toBe(288 * 144); expect(h.bottom.length).toBe(288 * 144)
          ;(sizes[`${r.place.id} ${unit} upper`] ??= []).push(encodePng(h.top, 288, 144).length)
          ;(sizes[`${r.place.id} ${unit} lower`] ??= []).push(encodePng(h.bottom, 288, 144).length)
        }
      }
    }
    const median = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)]!
    for (const [what, v] of Object.entries(sizes)) {
      console.log(`a radar half, ${what}: ${Math.min(...v)} to ${Math.max(...v)} bytes, median ${median(v)}`)
      expect(Math.min(...v)).toBeGreaterThan(750); expect(Math.max(...v)).toBeLessThan(2500)
    }
    expect(median(sizes['powell-market m upper']!)).toBeGreaterThan(1500); expect(median(sizes['powell-market m upper']!)).toBeLessThan(2200)
    expect(median(sizes['geary-leavenworth m lower']!)).toBeGreaterThan(1000); expect(median(sizes['geary-leavenworth m lower']!)).toBeLessThan(1800)
  }, 15_000)
})
