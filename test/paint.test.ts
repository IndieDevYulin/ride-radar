// The radar picture: what src/paint.ts draws from core's shapes, and how large a half is once encoded.
import { describe, expect, test } from 'bun:test'
import { page, press, start, tick, type State } from '../core/app.ts'
import { radarScene } from '../core/radar.ts'
import { glyph, textWidth } from '../src/font.ts'
import { LEVEL, Picture, halves, paintRadar, scaleSpot } from '../src/paint.ts'
import { encodePng } from '../src/png.ts'
import { recorded } from './load.ts'

const sf = await recorded('powell-market'), gl = await recorded('geary-leavenworth')
const at = (r: typeof sf, dt: number): State => tick(start(r.place), r.place, r.segs, r.place.answeredAt + dt)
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
  test('what the picture is, is said inside it: EST. always, RECORDED when the data is a recording', () => {
    const scene = radarScene([], sf.place.centre, 500)
    const bare = paintRadar(scene), marked = paintRadar(scene, 'RECORDED')
    const corner = (px: Uint8Array, x0: number, x1: number) => { let n = 0; for (let y = 272; y < 288; y++) for (let x = x0; x < x1; x++) n += px[y * 288 + x] ? 1 : 0; return n }
    expect(corner(bare, 240, 288)).toBeGreaterThan(20); expect(corner(marked, 240, 288)).toBe(corner(bare, 240, 288))   // EST., lower right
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
    for (const r of [sf, gl]) for (let dt = 0; dt <= r.place.until - r.place.answeredAt; dt += 3) {
      const scene = page(press(at(r, dt), r.place, r.segs, 'down'), r.place, r.segs).scene, c = scaleSpot(scene), w = scene.scaleLabel.length * 6 + 1
      n++; if (c.y !== 209) elsewhere++
      // no vehicle stands on the words (unless all seven places are taken, which neither recording has)
      for (const d of scene.dots) expect(Math.abs(d.x - c.x) > w / 2 + 3 || Math.abs(d.y - c.y) > 7).toBe(true)
    }
    expect(n).toBeGreaterThan(100); expect(elsewhere).toBeGreaterThan(0); expect(elsewhere).toBeLessThan(n / 2)
  })
  test('a picked vehicle gets its ring, a brighter label and its next stop; a vehicle with no live delay is hollow', () => {
    const s0 = at(sf, 40), s1 = press(s0, sf.place, sf.segs, 'down')
    const p0 = page(s0, sf.place, sf.segs), p1 = page(s1, sf.place, sf.segs), a = paintRadar(p0.scene), b = paintRadar(p1.scene)
    const d = p1.scene.dots.find((x) => x.picked)!
    expect(a[Math.round(d.y - 0.5) * 288 + Math.round(d.x + 9 - 0.5)]).not.toBe(LEVEL.pickRing)
    expect(b[Math.round(d.y - 0.5) * 288 + Math.round(d.x + 9 - 0.5)]).toBe(LEVEL.pickRing)
    expect(count(b, LEVEL.pickRing)).toBeGreaterThan(count(a, LEVEL.pickRing) + 40)
    const hollow = p0.scene.dots.find((x) => !x.live && x.glyph === 'dot')
    if (hollow) expect(a[Math.floor(hollow.y) * 288 + Math.floor(hollow.x)]).toBe(0)
    const solid = p0.scene.dots.filter((x) => x.live && x.glyph === 'dot').at(-1)!     // the farthest: nothing is drawn over it
    expect(a[Math.floor(solid.y) * 288 + Math.floor(solid.x)]).toBe(LEVEL.live)
  })
})

describe('how large a radar half is', () => {
  // The glasses took pictures of 120 to 310 bytes in a median of 158 ms (2026-12-08). A radar half is several times that.
  test('between 0.8 and 2.0 KB as a PNG, all through both replays, with and without a pick', () => {
    const sizes: Record<string, number[]> = {}
    for (const r of [sf, gl]) {
      let s = start(r.place)
      for (let t = r.place.answeredAt; t <= r.place.until; t += 3) {
        s = tick(s, r.place, r.segs, t)
        for (const view of [s, press(s, r.place, r.segs, 'down')]) {
          const h = halves(paintRadar(page(view, r.place, r.segs).scene, 'RECORDED'), 288)
          expect(h.top.length).toBe(288 * 144); expect(h.bottom.length).toBe(288 * 144)
          ;(sizes[`${r.place.id} upper`] ??= []).push(encodePng(h.top, 288, 144).length)
          ;(sizes[`${r.place.id} lower`] ??= []).push(encodePng(h.bottom, 288, 144).length)
        }
      }
    }
    const median = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)]!
    for (const [what, v] of Object.entries(sizes)) {
      console.log(`a radar half, ${what}: ${Math.min(...v)} to ${Math.max(...v)} bytes, median ${median(v)}`)
      expect(Math.min(...v)).toBeGreaterThan(750); expect(Math.max(...v)).toBeLessThan(2050)
    }
    expect(median(sizes['powell-market upper']!)).toBeGreaterThan(1400); expect(median(sizes['powell-market upper']!)).toBeLessThan(1700)
    expect(median(sizes['geary-leavenworth lower']!)).toBeGreaterThan(900); expect(median(sizes['geary-leavenworth lower']!)).toBeLessThan(1200)
  })
})
