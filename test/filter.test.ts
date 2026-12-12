// What a phone can ask of the radar and the ring cannot (core/filter.ts; select and setFilter in core/app.ts): show only
// some of the rides, and pick this very ride. The glasses app sets no filter: without one every page is what it was.
import { describe, expect, test } from 'bun:test'
import { page, press, select, setFilter, start, tick, type State } from '../core/app.ts'
import { chipsFor, cleanFilter, kindOf, passes, toggleKind, toggleLine, type Filter } from '../core/filter.ts'
import { LEGEND } from '../core/app.ts'
import { HIDDEN_LINES, shownLine, WIDTH } from '../core/words.ts'
import { ASCII, recorded } from './load.ts'

const sf = await recorded('powell-market'), gl = await recorded('geary-leavenworth')
type R = typeof sf
const open = (r: R, dt = 0, unit: 'ft' | 'm' = 'ft'): State => tick(start(r.place, unit), r.place, r.segs, r.place.answeredAt + dt)
const pageOf = (r: R, s: State) => page(s, r.place, r.segs)
const filtered = (r: R, s: State, f: Filter | null) => setFilter(s, r.place, r.segs, f)
const BUS: Filter = { kinds: ['bus'], lines: [] }

describe('a filter', () => {
  test('its one form: kinds in a fixed order, nothing twice, and nothing at all when it filters nothing', () => {
    expect(cleanFilter({ kinds: ['train', 'bus', 'bus'], lines: ['38', '38'] })).toEqual({ kinds: ['bus', 'train'], lines: ['38'] })
    expect(cleanFilter({ kinds: [], lines: [] })).toBeNull(); expect(cleanFilter(null)).toBeNull(); expect(cleanFilter(undefined)).toBeNull()
  })
  test('a ride passes when its kind and its line are asked for; an empty set asks for all; a cable car is a tram, a subway a train', () => {
    const bus = { mode: 'BUS', name: '38' }, cable = { mode: 'FUNICULAR', name: 'PH' }, bart = { mode: 'SUBWAY', name: 'Blue-S' }
    expect([kindOf('BUS'), kindOf('TRAM'), kindOf('FUNICULAR'), kindOf('SUBWAY'), kindOf('FERRY')]).toEqual(['bus', 'tram', 'tram', 'train', 'ferry'])
    expect([bus, cable, bart].map(v => passes(v, null))).toEqual([true, true, true])
    expect([bus, cable, bart].map(v => passes(v, { kinds: ['tram', 'train'], lines: [] }))).toEqual([false, true, true])
    expect([bus, cable, bart].map(v => passes(v, { kinds: [], lines: ['38', 'PH'] }))).toEqual([true, true, false])
    expect([bus, cable, bart].map(v => passes(v, { kinds: ['bus'], lines: ['PH'] }))).toEqual([false, false, false])      // a bus named PH: none
  })
  test('a chip is touched: a kind goes on and off and lets the lines go; a line goes on and off and keeps the kinds', () => {
    expect(toggleKind(null, 'bus')).toEqual(BUS); expect(toggleKind(BUS, 'bus')).toBeNull(); expect(toggleKind(BUS, 'tram')).toEqual({ kinds: ['bus', 'tram'], lines: [] })
    expect(toggleLine(BUS, '38')).toEqual({ kinds: ['bus'], lines: ['38'] }); expect(toggleLine({ kinds: [], lines: ['38'] }, '38')).toBeNull()
    expect(toggleLine({ kinds: [], lines: ['38'] }, '38R')).toEqual({ kinds: [], lines: ['38', '38R'] })
    expect(toggleKind({ kinds: ['bus'], lines: ['38'] }, 'tram')).toEqual({ kinds: ['bus', 'tram'], lines: [] })
  })
})

describe('the page under a filter', () => {
  test('no filter: the page is what it was, and says so (every ride in the circle is shown, the count line is the old one)', () => {
    for (const r of [sf, gl]) for (const dt of [0, 40, 100, 170]) {
      const s = open(r, dt), p = pageOf(r, s)
      expect(p.filter).toBeNull(); expect(p.inCircle).toEqual(p.placed); expect(p.texts[1]!.text).toMatch(/^(\d+-\d+ of )?\d+ near you$/)
      expect(pageOf(r, filtered(r, s, null))).toEqual(p); expect(pageOf(r, filtered(r, s, { kinds: [], lines: [] }))).toEqual(p)
      expect('filter' in filtered(r, filtered(r, s, BUS), null)).toBe(false)                    // turned off, the state is the old one
    }
  })
  test('a filter hides rides and never changes the circle: the same radius, the same count of all, "5 of 13 shown"', () => {
    let seen = 0
    for (const r of [sf, gl]) for (const unit of ['ft', 'm'] as const) for (let dt = 0; dt < 180; dt += 15) {
      const s = open(r, dt, unit), all = pageOf(r, s)
      for (const f of [BUS, { kinds: ['tram', 'train'], lines: [] }, { kinds: [], lines: [all.placed[0]!.name] }] as Filter[]) {
        const p = pageOf(r, filtered(r, s, f)); seen++
        expect(p.radiusM).toBe(all.radiusM); expect(p.inCircle).toEqual(all.placed); expect(p.filter).toEqual(f)
        expect(p.placed).toEqual(all.placed.filter(v => passes(v, f)))
        expect(p.scene.dots.map(d => d.tripId)).toEqual(p.placed.map(v => v.tripId))               // the radar draws what passes, and its routes only
        expect(p.scene.tracks.length).toBeLessThanOrEqual(all.scene.tracks.length)
        expect(p.texts[1]!.text).toBe(!p.placed.length ? `0 of ${all.placed.length} shown: filter` : p.rows.length <= 5 ? `${p.placed.length} of ${all.placed.length} shown` : `1-5 of ${p.rows.length} (filter)`)
        for (const v of [...p.rows, ...p.onLens]) expect(passes(v, f)).toBe(true)
        for (const b of p.texts) { expect(b.text.length).toBeLessThanOrEqual(WIDTH); expect(b.text).toMatch(ASCII) }
      }
    }
    expect(seen).toBeGreaterThan(100)
  })
  test('a filter that hides everything says that it is the filter, in the count line and where the rows stood: never an empty street', () => {
    const s = filtered(sf, open(sf, 40), { kinds: ['ferry'], lines: [] }), p = pageOf(sf, s)
    expect(p.inCircle.length).toBeGreaterThan(9); expect(p.placed).toEqual([]); expect(p.scene.dots).toEqual([])
    expect(p.texts.map(b => b.text)).toEqual([expect.stringMatching(/^POWELL & MARKET +1,500ft$/), `0 of ${p.inCircle.length} shown: filter`, ...HIDDEN_LINES, LEGEND])
    expect(p.texts.map(b => b.text).join(' ')).not.toMatch(/Nothing moving/)
    for (const t of HIDDEN_LINES) { expect(t.length).toBeLessThanOrEqual(WIDTH); expect(t).toMatch(ASCII) }
    // the ring changes nothing there, and a tap opens nothing
    for (const i of ['up', 'down', 'tap', 'double'] as const) expect(press(s, sf.place, sf.segs, i)).toEqual(s)
    // a street that is empty with or without the filter says the old words
    expect(shownLine(0, 0)).toBe('Nothing moving near you'); expect(shownLine(5, 13)).toBe('5 of 13 shown'); expect(shownLine(0, 13)).toBe('0 of 13 shown: filter')
  })
  test('the ring moves through the rides that pass, and a pick the filter hides is let go, as one that left the circle is', () => {
    const s0 = open(sf, 40), all = pageOf(sf, s0), bus = all.placed.find(v => kindOf(v.mode) === 'bus')!, other = all.placed.find(v => kindOf(v.mode) !== 'bus')!
    let s = filtered(sf, s0, BUS)
    for (let i = 0; i < 12; i++) { s = press(s, sf.place, sf.segs, 'down'); expect(kindOf(pageOf(sf, s).picked!.mode)).toBe('bus') }
    const kept = filtered(sf, select(s0, sf.place, sf.segs, bus.tripId, 'detail'), BUS)
    expect([kept.pick, kept.view]).toEqual([bus.tripId, 'detail'])
    const gone = filtered(sf, select(s0, sf.place, sf.segs, other.tripId, 'detail'), BUS)
    expect([gone.pick, gone.view]).toEqual([null, 'radar']); expect(gone.filter).toEqual(BUS)
    // the clock goes on under a filter: the radius is still chosen from every ride
    let t = filtered(gl, open(gl, 0), { kinds: ['tram'], lines: [] })
    const radii = new Set<number>(); for (let dt = 0; dt < 180; dt += 2) { t = tick(t, gl.place, gl.segs, gl.place.answeredAt + dt); radii.add(t.radius!.radiusM) }
    expect([...radii].sort((a, b) => a - b)).toEqual([457.2, 914.4])
  })
})

describe('a hand that can point', () => {
  test('picks this very ride, wherever it is in the list; the lens\'s rows move so that it is among them', () => {
    const s0 = open(sf, 40), all = pageOf(sf, s0), far = all.placed.at(-1)!
    expect(all.onLens.length).toBe(5); expect(all.onLens).toEqual(all.rows.slice(0, 5))
    const s = select(s0, sf.place, sf.segs, far.tripId), p = pageOf(sf, s)
    expect([s.pick, s.view]).toEqual([far.tripId, 'radar']); expect(p.picked!.tripId).toBe(far.tripId)
    expect(p.onLens).toContain(p.picked!); expect(p.texts.filter(b => b.text.startsWith('*')).length).toBe(1)
    expect(p.scene.dots.find(d => d.picked)!.tripId).toBe(far.tripId)
  })
  test('opens it ("detail"), closes it ("radar") with the pick kept, and lets go (null)', () => {
    const s0 = open(sf, 40), v = pageOf(sf, s0).placed[2]!
    const opened = select(s0, sf.place, sf.segs, v.tripId, 'detail'), p = pageOf(sf, opened)
    expect([p.view, p.onLens]).toEqual(['detail', [p.picked!]]); expect(p.texts[1]!.text.startsWith(v.name.slice(0, 4))).toBe(true)
    const closed = select(opened, sf.place, sf.segs, v.tripId, 'radar'); expect([closed.pick, closed.view]).toEqual([v.tripId, 'radar'])
    expect(select(opened, sf.place, sf.segs, pageOf(sf, s0).placed[5]!.tripId).view).toBe('detail')       // the view stays unless it is named
    expect(select(opened, sf.place, sf.segs, null)).toEqual({ ...opened, pick: null, view: 'radar' })
  })
  test('a ride that is not in the circle, or that the filter hides, changes nothing; the ring goes on from a pointed pick', () => {
    const s0 = open(sf, 40), all = pageOf(sf, s0)
    expect(select(s0, sf.place, sf.segs, 'no-such-trip', 'detail')).toBe(s0)
    const f = filtered(sf, s0, BUS), hidden = all.placed.find(v => kindOf(v.mode) !== 'bus')!
    expect(select(f, sf.place, sf.segs, hidden.tripId, 'detail')).toBe(f)
    const third = pageOf(sf, f).rows[2]!, s = press(select(f, sf.place, sf.segs, third.tripId), sf.place, sf.segs, 'down')
    expect(s.pick).toBe(pageOf(sf, f).rows[3]!.tripId)
  })
})

describe('the chips a phone offers', () => {
  test('each kind that is in the circle, then each line, nearest first, with how many rides it stands for', () => {
    const p = pageOf(sf, open(sf, 40)), c = chipsFor(p.inCircle, null)
    expect(c.kinds.map(k => k.kind)).toEqual(['bus', 'tram', 'train'].filter(k => p.inCircle.some(v => kindOf(v.mode) === k)) as never)
    expect(c.kinds.reduce((n, k) => n + k.n, 0)).toBe(p.inCircle.length); expect(c.kinds.every(k => !k.on)).toBe(true)
    expect(c.lines.map(l => l.line)).toEqual([...new Set(p.inCircle.map(v => v.name))]); expect(c.lines.reduce((n, l) => n + l.n, 0)).toBe(p.inCircle.length)
  })
  test('under a kind, only that kind\'s lines; a chip that is on stays offered when its rides have left, so that it can be turned off', () => {
    const p = pageOf(sf, open(sf, 40)), c = chipsFor(p.inCircle, BUS)
    expect(c.kinds.find(k => k.kind === 'bus')!.on).toBe(true)
    expect(c.lines.map(l => l.line)).toEqual([...new Set(p.inCircle.filter(v => kindOf(v.mode) === 'bus').map(v => v.name))])
    const gone = chipsFor(p.inCircle, { kinds: ['ferry'], lines: ['ZZ'] })
    expect(gone.kinds.find(k => k.kind === 'ferry')).toEqual({ kind: 'ferry', n: 0, on: true }); expect(gone.lines).toEqual([{ line: 'ZZ', n: 0, on: true }])
  })
})
