import { describe, expect, test } from 'bun:test'
import { LENS, page, press, ROWS, start, tick, type Input, type State } from '../core/app.ts'
import { WIDTH } from '../core/words.ts'
import { ASCII, recorded } from './load.ts'

const sf = await recorded('powell-market'), gl = await recorded('geary-leavenworth')
const open = (r: typeof sf, dt = 0): State => tick(start(r.place), r.place, r.segs, r.place.answeredAt + dt)
const go = (r: typeof sf, s: State, ...inputs: Input[]): State => inputs.reduce((a, i) => press(a, r.place, r.segs, i), s)

describe('the lens page keeps the limits of the glasses', () => {
  test('2 image containers of 288 x 144 and at most 8 text lines of 24 plain characters, in both views, all through both replays', () => {
    let pages = 0
    for (const r of [sf, gl]) {
      let s = start(r.place)
      for (let t = r.place.answeredAt; t < r.place.until; t += 10) {
        s = tick(s, r.place, r.segs, t)
        for (const view of [s, go(r, s, 'tap'), go(r, s, 'down', 'down', 'down', 'down', 'down', 'down')]) {
          const p = page(view, r.place, r.segs); pages++
          expect(p.images).toEqual([{ x: 0, y: 0, w: 288, h: 144 }, { x: 0, y: 144, w: 288, h: 144 }])
          expect(p.texts.length).toBeLessThanOrEqual(8); expect(p.texts.length).toBeGreaterThanOrEqual(5)
          for (const b of p.texts) {
            expect(b.text.length).toBeLessThanOrEqual(WIDTH); expect(b.text).toMatch(ASCII)
            expect(b.x).toBeGreaterThanOrEqual(288); expect(b.x + b.w).toBeLessThanOrEqual(LENS.W); expect(b.y + b.h).toBeLessThanOrEqual(LENS.H)
          }
          const ys = p.texts.map(b => b.y); expect([...ys].sort((a, b) => a - b)).toEqual(ys)
          for (let i = 1; i < p.texts.length; i++) expect(p.texts[i]!.y - p.texts[i - 1]!.y).toBeGreaterThanOrEqual(p.texts[i - 1]!.h)
        }
      }
    }
    expect(pages).toBeGreaterThan(100)
  })
})

describe('the first screen', () => {
  test('Powell and Market opens at 500 m with the count, four rows nearest first, the estimate line and the age', () => {
    const p = page(open(sf), sf.place, sf.segs), t = p.texts.map(b => b.text)
    expect(t[0]).toBe('POWELL & MARKET     500m'); expect(t[1]).toMatch(/^\d+ near you, estimated$/); expect(t.length).toBe(8)
    expect(t[6]).toBe('Dots = timetable + delay'); expect(t[7]).toBe('Transitous - 0 s old')
    expect(p.rows.slice(0, ROWS).map(v => v.d)).toEqual([...p.rows.slice(0, ROWS).map(v => v.d)].sort((a, b) => a - b))
    expect(p.picked).toBeNull(); expect(p.scene.dots.length).toBe(p.placed.length)
  })
  test('Geary and Leavenworth, six blocks west, has few vehicles near: the circle widens to 1 km by itself and narrows again', () => {
    let s = start(gl.place); const radii: number[] = []
    for (let t = gl.place.answeredAt; t < gl.place.until; t += 5) {
      s = tick(s, gl.place, gl.segs, t)
      const p = page(s, gl.place, gl.segs); radii.push(p.radiusM)
      expect(p.placed.length).toBeGreaterThanOrEqual(3); expect(p.texts[0]!.text).toMatch(/^GEARY & LEAVENWORTH +(500m|1km)$/)
    }
    expect(radii[0]).toBe(500); expect(radii.at(-1)).toBe(500); expect(new Set(radii)).toEqual(new Set([500, 1000]))
    const wide = radii.filter((r) => r === 1000).length * 5
    expect(wide).toBeGreaterThanOrEqual(20); expect(wide).toBeLessThanOrEqual(60)      // 1 km for about half a minute: the radius narrows only at a re-check
  })
  test('the age on the lens grows with the clock and turns into a warning at three minutes', () => {
    expect(page(open(sf, 75), sf.place, sf.segs).texts.at(-1)!.text).toBe('Transitous - 75 s old')
    expect(page(open(sf, 179), sf.place, sf.segs).texts.at(-1)!.text).toBe('Transitous - 3 min old')
    // the answer covers three minutes. Past them the file places fewer and fewer vehicles, but the line is about the clock
    expect(page(open(sf, 200), sf.place, sf.segs).texts.at(-1)!.text).toBe('OLD: Transitous 3 min')
  })
})

describe('the ring', () => {
  test('scroll down picks the nearest row, then the next; scroll up goes back and, from the first row, lets go', () => {
    const s0 = open(sf), rows = page(s0, sf.place, sf.segs).rows
    const s1 = go(sf, s0, 'down'); expect(s1.pick).toBe(rows[0]!.tripId)
    const s2 = go(sf, s1, 'down'); expect(s2.pick).toBe(rows[1]!.tripId)
    expect(go(sf, s2, 'up').pick).toBe(rows[0]!.tripId); expect(go(sf, s2, 'up', 'up').pick).toBeNull()
    const p = page(s2, sf.place, sf.segs)
    expect(p.texts[3]!.text.startsWith('>')).toBe(true); expect(p.texts[2]!.text.startsWith(' ')).toBe(true)
    expect(p.scene.dots.filter(d => d.picked).map(d => d.tripId)).toEqual([rows[1]!.tripId])
  })
  test('scrolling past the fourth row moves the list, and stops at the last row', () => {
    const s0 = open(sf), rows = page(s0, sf.place, sf.segs).rows
    expect(rows.length).toBeGreaterThan(ROWS)
    const s = go(sf, s0, ...Array<Input>(rows.length + 5).fill('down'))
    expect(s.pick).toBe(rows[rows.length - 1]!.tripId)
    const t = page(s, sf.place, sf.segs).texts
    expect(t[5]!.text.startsWith('>')).toBe(true); expect(t.length).toBe(8)
  })
  test('tap opens the picked vehicle; with nothing picked, the nearest one. Tap or double tap goes back', () => {
    const s0 = open(sf), rows = page(s0, sf.place, sf.segs).rows
    const d = go(sf, s0, 'tap'); expect(d.view).toBe('detail'); expect(d.pick).toBe(rows[0]!.tripId)
    const t = page(d, sf.place, sf.segs).texts.map(b => b.text)
    expect(t[0]).toBe('POWELL & MARKET     500m'); expect(t[1]).toContain(rows[0]!.name.slice(0, 4)); expect(t[5]).toMatch(/^Est\. \d+m [NESW]{1,2} of you$/)
    expect(t[6]).toBe('Tap: back to the list'); expect(t[7]).toBe('Transitous - 0 s old'); expect(t.length).toBe(8)
    expect(go(sf, d, 'tap').view).toBe('radar'); expect(go(sf, d, 'double').view).toBe('radar'); expect(go(sf, d, 'tap').pick).toBe(rows[0]!.tripId)
    expect(go(sf, s0, 'down', 'down', 'tap').pick).toBe(rows[1]!.tripId)
    expect(go(sf, s0, 'double')).toBe(s0)
  })
  test('in the detail, scroll steps to the next vehicle and stays in the detail', () => {
    const s0 = open(sf), rows = page(s0, sf.place, sf.segs).rows
    const d = go(sf, s0, 'tap', 'down'); expect(d.view).toBe('detail'); expect(d.pick).toBe(rows[1]!.tripId)
    expect(go(sf, d, 'up', 'up').pick).toBe(rows[0]!.tripId); expect(go(sf, d, 'up', 'up').view).toBe('detail')
  })
})

describe('the pick over time', () => {
  test('the pick follows its vehicle as the clock moves and the order of the list changes', () => {
    let s = go(gl, open(gl, 120), 'down', 'down')
    const id = s.pick!
    for (let dt = 125; dt < 180; dt += 5) {
      s = tick(s, gl.place, gl.segs, gl.place.answeredAt + dt)
      if (s.pick === null) break // it left the circle or its trip ended: covered by the next test
      expect(s.pick).toBe(id)
      const p = page(s, gl.place, gl.segs)
      expect(p.picked!.tripId).toBe(id); expect(p.rows).toContain(p.picked!); expect(p.texts.filter(b => b.text.startsWith('>')).length).toBe(1)
    }
  })
  test('a picked vehicle that leaves the circle or ends its trip is let go, and the detail closes', () => {
    for (const r of [sf, gl]) {
      const s0 = open(r), rows = page(s0, r.place, r.segs).rows
      let dropped = 0
      for (const row of rows) {
        let s: State = { ...s0, pick: row.tripId, view: 'detail' }
        for (let t = r.place.answeredAt + 5; t < r.place.until && s.pick; t += 5) s = tick(s, r.place, r.segs, t)
        if (s.pick === null) { dropped++; expect(s.view).toBe('radar') } else expect(page(s, r.place, r.segs).picked).not.toBeNull()
      }
      expect(dropped).toBeGreaterThan(0)
    }
  })
  test('the dots move on the picture: over 30 s several of them are more than 3 pixels away from where they were', () => {
    for (const r of [sf, gl]) {
      let s = open(r, 60)
      const a = new Map(page(s, r.place, r.segs).scene.dots.map(d => [d.tripId, d]))
      s = tick(s, r.place, r.segs, r.place.answeredAt + 90)
      let moved = 0
      for (const d of page(s, r.place, r.segs).scene.dots) { const was = a.get(d.tripId); if (was && Math.hypot(d.x - was.x, d.y - was.y) > 3) moved++ }
      expect(moved).toBeGreaterThanOrEqual(3)
    }
  })
  test('an empty answer draws an empty radar and says so; the ring does nothing', () => {
    const s = tick(start(sf.place), sf.place, [], sf.place.answeredAt), p = page(s, sf.place, [])
    expect(p.texts.map(b => b.text)).toEqual(['POWELL & MARKET      8km', 'Nothing moving near you', 'Dots = timetable + delay', 'Transitous - 0 s old'])
    expect(p.scene.dots).toEqual([]); expect(press(s, sf.place, [], 'tap')).toBe(s); expect(press(s, sf.place, [], 'down')).toBe(s)
  })
})
