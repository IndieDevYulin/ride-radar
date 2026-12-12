import { describe, expect, test } from 'bun:test'
import { RANK } from '../core/approach.ts'
import { HOLD_SEC, LEGEND, LENS, page, press, ROWS, select, start, tick, type Input, type State } from '../core/app.ts'
import { LADDERS } from '../core/units.ts'
import { cornerMark, OLD_SEC, rowText, WIDTH } from '../core/words.ts'
import { ASCII, recorded, STRETCHED } from './load.ts'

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
  test('Powell and Market opens at 500 m with which rows are in view, five rows and the legend (0.4.0: no age line; the time is in the picture\'s corner)', () => {
    const p = page(open(sf), sf.place, sf.segs), t = p.texts.map(b => b.text)
    expect(t[0]).toBe('POWELL & MARKET     500m'); expect(t[1]).toBe(`1-5 of ${p.rows.length} near you`); expect(t.length).toBe(8)
    expect(p.onLens.length).toBe(5); expect(t[7]).toBe(LEGEND); expect(t.join('\n')).not.toMatch(/as of/)
    expect(p.picked).toBeNull(); expect(p.scene.dots.length).toBe(p.placed.length); expect(p.old).toBe(false)
  })
  test('the list: rides coming to a stop near you first, then the rest, rides that have passed you last; nearest first inside each', () => {
    for (const r of [sf, gl]) for (let dt = 0; dt < 180; dt += 10) {
      const p = page(open(r, dt), r.place, r.segs), rank = (v: (typeof p.placed)[number]) => RANK[p.ways[v.tripId]!.kind]
      for (let i = 1; i < p.placed.length; i++) {
        const a = p.placed[i - 1]!, b = p.placed[i]!
        expect(rank(a) < rank(b) || (rank(a) === rank(b) && a.d <= b.d)).toBe(true)
      }
      for (const v of p.inCircle) expect(p.ways[v.tripId]).toBeDefined()
      const rows = p.texts.slice(2, 6).map(b => b.text)
      for (const v of p.onLens) expect(rows.some(t => t.includes(p.ways[v.tripId]!.kind === 'passed' ? 'passed' : '> '))).toBe(true)
    }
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
  test('the corner of the picture says what the data is and the clock time of the answer; once OLD, how old: the same place, never a line of the list', () => {
    expect(cornerMark('LIVE', sf.place.answeredAt, 0, sf.place.zone)).toBeNull(); expect(cornerMark('RECORDED', sf.place.answeredAt, OLD_SEC - 1, sf.place.zone)).toBe('RECORDED 11:52am')
    expect(cornerMark('LIVE', sf.place.answeredAt, OLD_SEC, sf.place.zone)).toBe('11:52am, 3 min old'); expect(cornerMark('LIVE', sf.place.answeredAt, 59 * 60 + 30, sf.place.zone)).toBe('11:52am, 59 min old')
    for (const dt of [0, 75, 179, 200, 400]) expect(page(open(sf, dt), sf.place, sf.segs).texts.at(-1)!.text).toBe(LEGEND)
  })
  test('OLD from three minutes: the dots stop where they were, and the list keeps its five rides, in the overview and in a ride\'s detail (a replay stretched for this test)', () => {
    const at = (dt: number, view: 'radar' | 'detail' = 'radar') => { const s = open({ place: STRETCHED, segs: sf.segs }, dt); return page(view === 'detail' ? press(s, STRETCHED, sf.segs, 'tap') : s, STRETCHED, sf.segs) }
    const young = at(OLD_SEC - 1); expect(young.old).toBe(false); expect(young.texts.map(b => b.text).join('\n')).not.toMatch(/OLD/)
    const old = at(OLD_SEC), later = at(OLD_SEC + 100)
    expect(old.old).toBe(true); expect(later.old).toBe(true); expect(old.texts.map(b => b.text).join('\n')).not.toMatch(/OLD/)
    expect(old.onLens.length).toBe(ROWS); expect(old.texts[1]!.text).toMatch(/^1-5 of \d+ near you$/); expect(old.texts[2]!.text).toBe(rowText(old.onLens[0]!, false, 'm', old.ways[old.onLens[0]!.tripId]))
    expect(later.scene.dots).toEqual(old.scene.dots)                                                   // nothing glides on old data
    expect(at(OLD_SEC - 10).scene.dots).not.toEqual(at(OLD_SEC - 1).scene.dots)                         // until then it does
    const d = at(OLD_SEC + 30, 'detail').texts.map(b => b.text)
    expect(d[1]).toMatch(/ - (bus|tram|train|cable car|ferry)/); expect(d.length).toBe(7); expect(d.join('\n')).not.toMatch(/OLD/)
  })
})

describe('the ring', () => {
  test('scroll down picks the nearest row, then the next; scroll up goes back and, from the first row, lets go', () => {
    const s0 = open(sf), rows = page(s0, sf.place, sf.segs).rows
    const s1 = go(sf, s0, 'down'); expect(s1.pick).toBe(rows[0]!.tripId)
    const s2 = go(sf, s1, 'down'); expect(s2.pick).toBe(rows[1]!.tripId)
    expect(go(sf, s2, 'up').pick).toBe(rows[0]!.tripId); expect(go(sf, s2, 'up', 'up').pick).toBeNull()
    const p = page(s2, sf.place, sf.segs)
    expect(p.texts[3]!.text.startsWith('*')).toBe(true); expect(p.texts[2]!.text.startsWith(' ')).toBe(true)
    expect(p.scene.dots.filter(d => d.picked).map(d => d.tripId)).toEqual([rows[1]!.tripId])
  })
  test('scrolling past the fifth row moves the list, and stops at the last row', () => {
    const s0 = open(sf), rows = page(s0, sf.place, sf.segs).rows
    expect(rows.length).toBeGreaterThan(ROWS)
    const s = go(sf, s0, ...Array<Input>(rows.length + 5).fill('down'))
    expect(s.pick).toBe(rows[rows.length - 1]!.tripId)
    const t = page(s, sf.place, sf.segs).texts
    expect(t[6]!.text.startsWith('*')).toBe(true); expect(t.length).toBe(8)
    expect(t[1]!.text).toBe(`${rows.length - 4}-${rows.length} of ${rows.length} near you`)          // the window, and that the list ends there
  })
  test('tap opens the picked vehicle; with nothing picked, the nearest one. Tap or double tap goes back', () => {
    const s0 = open(sf), rows = page(s0, sf.place, sf.segs).rows
    const d = go(sf, s0, 'tap'); expect(d.view).toBe('detail'); expect(d.pick).toBe(rows[0]!.tripId)
    const t = page(d, sf.place, sf.segs).texts.map(b => b.text)
    expect(t[0]).toBe('POWELL & MARKET     500m'); expect(t[1]).toContain(rows[0]!.name.slice(0, 3)); expect(t[2]).toMatch(/^(At your stop (in .+|now)|Passed you|No stop near you yet)$/)
    expect(t[3]).toMatch(/^(<1|\d+) min > |^Leaves in /); expect(t[5]).toMatch(/^on .+, .+ > .+|^.+ > .+|^at /); expect(t[5]).not.toMatch(/ of you$/)
    expect(t[6]).toBe('Tap: back to the list'); expect(t.length).toBe(7)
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
      expect(p.picked!.tripId).toBe(id); expect(p.rows).toContain(p.picked!); expect(p.texts.filter(b => b.text.startsWith('*')).length).toBe(1)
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
    expect(p.texts.map(b => b.text)).toEqual(['POWELL & MARKET      8km', 'Nothing moving near you', LEGEND])
    expect(p.scene.dots).toEqual([]); expect(press(s, sf.place, [], 'tap')).toBe(s); expect(press(s, sf.place, [], 'down')).toBe(s)
  })
})

describe('the list holds still while it is read', () => {
  test('its order is chosen again only every HOLD_SEC, and a press holds it from that moment on', () => {
    for (const r of [sf, gl]) {
      let s = open(r, 0), prev = page(s, r.place, r.segs).inCircle.map(v => v.tripId), at = s.order!.at, kept = 0, chosen = 0
      for (let dt = 1; dt <= 170; dt++) {
        const circle = s.radius!.radiusM
        s = tick(s, r.place, r.segs, r.place.answeredAt + dt)
        const now = page(s, r.place, r.segs).inCircle.map(v => v.tripId)
        // chosen again after HOLD_SEC, or at once when the circle changed (the next test)
        if (s.order!.at !== at) { chosen++; if (s.radius!.radiusM === circle) expect(s.order!.at - at).toBeGreaterThanOrEqual(HOLD_SEC); at = s.order!.at }
        else { kept++; const both = now.filter(id => prev.includes(id)); expect(both).toEqual(prev.filter(id => now.includes(id))) }   // the rides seen a second ago keep their places among each other
        prev = now
      }
      expect(chosen).toBeGreaterThanOrEqual(Math.floor(170 / HOLD_SEC) - 1); expect(kept).toBeGreaterThan(chosen * (HOLD_SEC - 2))
    }
    // a press at 9 s into a hold: the order stands until 10 s after the press, not 1 s after it
    let h = open(sf, 40); const held = h.order!.at
    h = tick(h, sf.place, sf.segs, held + HOLD_SEC - 1); h = press(h, sf.place, sf.segs, 'down')
    expect(h.order!.at).toBe(held + HOLD_SEC - 1)
    h = tick(h, sf.place, sf.segs, held + HOLD_SEC + 2); expect(h.order!.at).toBe(held + HOLD_SEC - 1)
    h = tick(h, sf.place, sf.segs, held + 2 * HOLD_SEC); expect(h.order!.at).toBe(held + 2 * HOLD_SEC)
  })
  test('when the circle widens or narrows, the order is chosen afresh at once: no ride that passed you stands above one coming', () => {
    for (const unit of ['ft', 'm'] as const) {
      let s = start(gl.place, unit), changes = 0
      for (let dt = 0; dt < 180; dt++) {
        const before = s.radius?.radiusM, t = gl.place.answeredAt + dt
        s = tick(s, gl.place, gl.segs, t); if (dt > 0 && s.radius!.radiusM !== before) s = go(gl, s, 'down')   // a press at that moment too
        const p = page(s, gl.place, gl.segs), ranks = p.inCircle.map(v => RANK[p.ways[v.tripId]!.kind])
        if (dt > 0 && s.radius!.radiusM !== before) { changes++; expect(s.order!.at).toBe(t); expect(ranks).toEqual([...ranks].sort((a, b) => a - b)) }
      }
      expect(changes).toBeGreaterThanOrEqual(2)   // Geary and Leavenworth widens, then narrows
    }
  })
  test('a ride the held order does not know (it came into the circle) stands after those it knows', () => {
    const s = open(sf, 40), p = page(s, sf.place, sf.segs), first = p.inCircle[0]!.tripId
    const q = page({ ...s, order: { ids: p.inCircle.slice(1).map(v => v.tripId), at: s.t } }, sf.place, sf.segs)
    expect(q.inCircle.at(-1)!.tripId).toBe(first)
  })
})

describe('a picked ride keeps the circle wide enough to hold it', () => {
  test('the circle does not narrow under a picked ride, and widens for one that a phone picked beyond it', () => {
    // Geary and Leavenworth widens to 3,000 ft and narrows again: pick a ride far out while it is wide
    let s = start(gl.place, 'ft'), wideAt = -1
    for (let dt = 0; dt < 180 && wideAt < 0; dt++) { s = tick(s, gl.place, gl.segs, gl.place.answeredAt + dt); if (s.radius!.radiusM === LADDERS.ft[1]) wideAt = dt }
    expect(wideAt).toBeGreaterThan(0)
    const far = page(s, gl.place, gl.segs).placed.filter(v => v.d > LADDERS.ft[0]!).at(-1)!
    let picked = select(s, gl.place, gl.segs, far.tripId), unpicked = s, narrowed = false
    for (let dt = wideAt + 1; dt < 180; dt++) {
      const t = gl.place.answeredAt + dt
      picked = tick(picked, gl.place, gl.segs, t); unpicked = tick(unpicked, gl.place, gl.segs, t)
      if (unpicked.radius!.radiusM === LADDERS.ft[0]) narrowed = true
      if (!picked.pick) break                                                                       // its trip left the answer
      const p = page(picked, gl.place, gl.segs); expect(p.picked!.tripId).toBe(far.tripId); expect(p.picked!.d).toBeLessThanOrEqual(p.radiusM)
    }
    expect(narrowed).toBe(true)
  })
})
