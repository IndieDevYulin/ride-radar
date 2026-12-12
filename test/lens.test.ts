// The page as the glasses take it (src/lens.ts): its boxes, and core's words set for the lens's own font.
import { describe, expect, test } from 'bun:test'
import { LEGEND, page, press, start, tick, type Input, type State } from '../core/app.ts'
import { fmtDist, type Unit } from '../core/units.ts'
import { detailLines, shortStop } from '../core/words.ts'
import { textW } from '../src/kit/textw.ts'
import { checkPage, type TextBox } from '../src/kit/transport.ts'
import { BOTTOM, BRIGHT, COL, FIT_PX, LENS_BOXES, MODAL, TEXT_BOXES, TOP, detailLayout, fitPx, fitsPx, lensHead, lensRow, lensText, modalContent, modalLayout, noteText, padPx, plain, radarLayout, routeDetailContent, routesListText, stationDetailContent, stationsListText } from '../src/lens.ts'
import { ASCII, recorded, STRETCHED } from './load.ts'

const sf = await recorded('powell-market'), gl = await recorded('geary-leavenworth')
const go = (r: typeof sf, s: State, ...inputs: Input[]): State => inputs.reduce((a, i) => press(a, r.place, r.segs, i), s)
const UNITS: Unit[] = ['ft', 'm']
/** every page the tests look at: both replays (and a stretched one, for OLD), in feet and in metres, every 5 s, with no
 *  pick, a pick far down the list, and a detail */
function* pages() {
  for (const unit of UNITS) for (const r of [sf, gl, { place: STRETCHED, segs: sf.segs }]) {
    let s = start(r.place, unit)
    for (let t = r.place.answeredAt; t <= r.place.until; t += 5) {
      s = tick(s, r.place, r.segs, t)
      for (const view of [s, go(r, s, 'down'), go(r, s, 'down', 'down', 'down', 'down', 'down', 'down'), go(r, s, 'tap'), go(r, s, 'down', 'down', 'tap')]) yield { r, s: view, p: page(view, r.place, r.segs) }
    }
  }
}

describe('the boxes', () => {
  test('2 image boxes of 288 x 144, borderless high-density right column with cap capture, plus full-width modal layout', () => {
    const spec = radarLayout({ head: 'a', sub: 'b', list: 'c', hint: 'd' })
    expect(checkPage(spec)).toEqual([])
    const images = spec.filter((b) => b.kind === 'image'), texts = spec.filter((b): b is TextBox => b.kind === 'text')
    expect(images.map(({ x, y, w, h }) => ({ x, y, w, h }))).toEqual([{ x: 0, y: 0, w: 288, h: 144 }, { x: 0, y: 144, w: 288, h: 144 }])
    expect(images.map((b) => [b.id, b.name])).toEqual([[TOP.id, 'top'], [BOTTOM.id, 'bottom']])
    expect(texts.filter((t) => t.capture).length).toBe(1)
    expect(texts.filter((t) => !t.capture).every((t) => !t.borderWidth)).toBe(true)
    const mSpec = modalLayout({ head: 'Nearby Routes', hint: 'Tap: watch   2x: close' }, ['38R  Bus  3 active  2 min'])
    expect(checkPage(mSpec)).toEqual([])
    expect(mSpec.find((b) => b.kind === 'list')!.w).toBe(MODAL.w)
  })
  test('the words stand beside the radar, inside the lens, one box under the other', () => {
    const boxes = radarLayout({}).filter((b): b is TextBox => b.kind === 'text' && !b.capture)
    for (const b of boxes) { expect(b.x).toBe(COL.x); expect(b.x).toBeGreaterThanOrEqual(288); expect(b.x + b.w).toBeLessThanOrEqual(576); expect(b.y + b.h).toBeLessThanOrEqual(288) }
    for (let i = 1; i < boxes.length; i++) expect(boxes[i]!.y).toBeGreaterThanOrEqual(boxes[i - 1]!.y + boxes[i - 1]!.h)
    expect(boxes.find((b) => b.name === 'list')!.h).toBeGreaterThanOrEqual(5 * 27)
    expect(boxes.map((b) => b.name)).toEqual(['head', 'list', 'sub', 'hint'])
  })
  test('brightness: four steps, brightest first: the rides, the place, the line under the list, then the legend; nothing darker than 1', () => {
    const level = Object.fromEntries(radarLayout({}).filter((b): b is TextBox => b.kind === 'text' && !b.capture).map((b) => [b.name, b.colour]))
    expect(level).toEqual({ list: 4, head: 3, sub: 2, hint: 1 })
    expect(BRIGHT).toEqual({ rides: 4, place: 3, frame: 2, legend: 1 })
    expect(Math.min(...Object.values(level) as number[])).toBe(1)
    expect(radarLayout({}).find((b) => b.kind === 'text' && b.capture)).toMatchObject({ colour: 0, content: ' ' })
    expect(Object.fromEntries(LENS_BOXES.map((b) => [b.name, b.colour as number | undefined]))).toEqual(level)
  })
  test('a box with no words holds one space, never nothing', () => {
    for (const b of radarLayout({})) if (b.kind === 'text') expect(b.content).toBe(' ')
  })
})

describe('words for the lens', () => {
  test('plain ASCII: accents go, anything else becomes a question mark', () => {
    expect(plain('Zürich HB')).toBe('Zurich HB'); expect(plain('Café → 東京')).toBe('Cafe ? ??'); expect(plain('a\nb')).toBe('a\nb')
  })
  test('a line is cut at its end until it fits, and padded to a width by spaces', () => {
    expect(fitPx('Market/4th')).toBe('Market/4th')
    const cut = fitPx('A very long stop name that goes on and on and on', 120)
    expect(textW(cut)).toBeLessThanOrEqual(120); expect('A very long stop name that goes on and on and on'.startsWith(cut)).toBe(true); expect(cut.length).toBeGreaterThan(8)
    expect(Math.abs(textW(padPx('38R', 66)) - 66)).toBeLessThanOrEqual(2.5); expect(padPx('MMMMMMMM', 20)).toBe('MMMMMMMM ')
  })
  test('the columns of the list start at the same place in every row, to within half a space: a "?" or "passed" does not push the stop', () => {
    const rows = [{ name: '38R', d: 172, to: { name: 'Market St & 4th St' } }, { name: '1', d: 1234, to: { name: 'Central Station' }, live: false }, { name: 'Y-S', d: 8, to: { name: 'X' } }, { name: '14R', d: 300, to: { name: 'Y' } }]
    for (const unit of UNITS) {
      const starts = rows.map((v, i) => { const t = lensRow(v, i === 1, unit, i === 3 ? { kind: 'passed' } : undefined), dist = i === 3 ? 'passed' : fmtDist(v.d, unit); return [textW(t.slice(0, t.indexOf(dist))), textW(t.slice(0, t.indexOf('> ', 1)))] })
      for (const s of starts) { expect(Math.abs(s[0]! - starts[0]![0]!)).toBeLessThanOrEqual(5); expect(Math.abs(s[1]! - starts[0]![1]!)).toBeLessThanOrEqual(5) }
    }
    expect(lensRow(rows[0]!, false, 'ft')).toContain(' 560ft '); expect(lensRow(rows[1]!, false, 'ft')).toContain(' 0.8mi? '); expect(lensRow(rows[2]!, false, 'ft')).toContain(' 30ft ')
    expect(lensRow(rows[3]!, false, 'ft', { kind: 'passed' })).toContain(' passed '); expect(lensRow(rows[3]!, false, 'ft', { kind: 'passed' })).not.toContain('ft')
    expect(lensRow(rows[1]!, true).startsWith('>1 ')).toBe(true); expect(lensRow(rows[0]!, false).startsWith('  38R ')).toBe(true)
    expect(lensRow({ name: '38R', d: 172, to: { name: "O'Farrell St & Powell St/Union Square" } }, false, 'ft')).toMatch(/> O['\w]*\.\/Pow/)
    // every stop of the recorded answer, in the lens's own column: both streets are cut only where the first street is
    // down to one letter, every cut is marked, and a direction word goes before any street
    let crossCut = 0
    for (const g of sf.segs) for (const unit of UNITS) {
      const row = lensRow({ name: '38R', d: 172, to: { name: g.to.name }, live: false }, false, unit), stop = row.slice(row.indexOf('> ') + 2), i = stop.indexOf('/')
      if (i > 0 && stop.endsWith('.') && stop.slice(0, i).endsWith('.')) { crossCut++; expect(i).toBe(2) }     // both cut: the first is one letter
      if (i > 0) expect(stop.slice(0, i)).toMatch(/^[^.]*\.?$/)
      if (stop !== shortStop(g.to.name)) expect(stop).not.toMatch(/(Outbound|Inbound|Northbound|Southbound|Downtown|Downtn|Outbd)\.?$/)
    }
    expect(crossCut).toBeLessThan(sf.segs.length / 4)                                           // the lens's column rarely cuts both streets
  })
  test('the head line: the place name (no redundant radius), plus optional WATCH <line> badge', () => {
    expect(lensHead('Geary & Leavenworth')).toBe('Geary & Leavenworth')
    expect(textW(lensHead('Geary & Leavenworth'))).toBeLessThanOrEqual(FIT_PX + 2.5)
    const watched = lensHead('Near you', '38R')
    expect(watched.startsWith('Near you ')).toBe(true); expect(watched.endsWith(' WATCH 38R')).toBe(true)
    expect(textW(watched)).toBeLessThanOrEqual(FIT_PX + 2.5)
    const long = lensHead('A very long place name that cannot fit the line', '38R')
    expect(long.endsWith(' WATCH 38R')).toBe(true); expect(textW(long)).toBeLessThanOrEqual(FIT_PX + 2.5)
  })
})

describe('every page of both replays', () => {
  test('fits its boxes by the width table, in plain ASCII, at most 5 list rows', () => {
    let n = 0
    for (const { r, p } of pages()) {
      const t = lensText(p, r.place); n++
      expect(checkPage(radarLayout(t))).toEqual([])
      for (const name of TEXT_BOXES) for (const line of t[name].split('\n')) { expect(textW(line)).toBeLessThanOrEqual(FIT_PX + 2.5); expect(line).toMatch(ASCII) }
      expect(t.list.split('\n').length).toBeLessThanOrEqual(5)
      for (const one of ['head', 'sub', 'hint'] as const) { expect(t[one]).not.toContain('\n'); if (one !== 'hint') expect(t[one].trim().length).toBeGreaterThan(0) }
    }
    expect(n).toBeGreaterThan(600)
  })
  test('says what core says: 5-row sliding window with ">" pick mark, and detail lines with Watch / Back CTA', () => {
    let olds = 0
    for (const { r, s, p } of pages()) {
      const t = lensText(p, r.place), core = p.texts.map((b) => b.text)
      const detail = s.view === 'detail' && p.picked != null
      expect(p.view).toBe(detail ? 'detail' : 'radar')
      expect(t.hint).toBe(detail ? fitPx(`> Watch ${plain(p.picked!.name)}   Back`) : core.at(-1)!)
      expect(t.head.toUpperCase().startsWith(r.place.name.toUpperCase())).toBe(true)
      const mine = t.list.split('\n').filter(Boolean)
      if (p.old) { olds++; expect(t.list).not.toMatch(/OLD/) }
      if (detail) {
        const d = detailLines(p.picked!, p.ways[p.picked!.tripId], fitsPx())
        expect(mine).toEqual(d.slice(0, 4).map((x) => fitPx(x))); expect(t.sub).toBe(fitPx(d[4]!))
        expect(mine[0]).toMatch(/ - (bus|tram|train|cable car|ferry)/); expect(t.sub).not.toMatch(/ of you$/)
        continue
      }
      expect(t.sub).toBe(core[1]!.trimEnd()); expect(t.sub).toMatch(/near you|shown|filter/)
      expect(t.list).toMatch(p.unit === 'ft' ? /^(?![\s\S]*\d(m|km)\?? )/ : /^(?![\s\S]*\d(ft|mi)\?? )/)
      expect(mine.length).toBe(core.slice(2, -1).length)
      expect(mine.filter((l) => l.startsWith('>')).length).toBe(p.picked ? 1 : 0)
    }
    expect(olds).toBeGreaterThan(50)
  })
  test('a row names its ride in the words core uses', () => {
    const p = page(tick(start(sf.place), sf.place, sf.segs, sf.place.answeredAt + 40), sf.place, sf.segs), v = p.rows[0]!
    const row = lensText(p, sf.place).list.split('\n')[0]!
    expect(row).toContain(fmtDist(v.d)); expect(row).toContain(`> ${shortStop(v.to.name).slice(0, 3)}`); expect(row).toContain(v.name.slice(0, 3))
  })
  test('words that answer a ring press take the line under the list for a moment, never the legend, and are cut to fit too', () => {
    const p = page(tick(start(sf.place), sf.place, sf.segs, sf.place.answeredAt), sf.place, sf.segs)
    const t = lensText(p, sf.place, 'No ride to pick yet')
    expect(t.sub).toBe('No ride to pick yet'); expect(t.hint).toBe(LEGEND)      // the legend is the dimmest line: an answer must not stand there
    expect(textW(lensText(p, sf.place, 'W'.repeat(60)).sub)).toBeLessThanOrEqual(FIT_PX)
  })
})

describe('a source with nothing to draw', () => {
  test('its lines fill the page, every box has words, and long lines are cut', () => {
    const t = noteText(['No position from the', 'phone. Allow location', 'for Ride Radar in the', 'Even app.', 'a fifth line', 'a sixth line that is not shown'])
    expect(checkPage(radarLayout(t))).toEqual([])
    expect(t.head).toBe('Ride Radar'); expect(t.list.split('\n')).toEqual(['No position from the', 'phone. Allow location', 'for Ride Radar in the', 'Even app.', 'a fifth line']); expect(t.sub).toBe('No rides to show yet')
    for (const name of TEXT_BOXES) if (name !== 'hint') expect(t[name].trim().length).toBeGreaterThan(0)
    expect(textW(noteText(['W'.repeat(60)]).list)).toBeLessThanOrEqual(FIT_PX)
    for (const name of TEXT_BOXES) { if (name !== 'hint') expect(noteText([])[name].trim().length).toBeGreaterThan(0); expect(textW(noteText([])[name])).toBeLessThanOrEqual(FIT_PX) }
    expect(noteText(['a'], 'Ring seen. No data yet.').sub).toBe('Ring seen. No data yet.'); expect(noteText(['a'], 'x').hint).toBe(LEGEND)
  })
})

describe('current-first Radius modal and 3-view Routes/Stations list & detail layouts', () => {
  test('Radius modal places active radius at index 0 followed by remaining options in ascending order', () => {
    const auto = modalContent('radius', { unit: 'ft', circle: null, layers: { vehicles: true, stops: true, routes: true } })
    expect(auto.items).toEqual(['Auto (current)', '1,500 ft', '3,000 ft', '1 mi', '2 mi', '4 mi'])
    const fixed = modalContent('radius', { unit: 'ft', circle: 2, layers: { vehicles: true, stops: true, routes: true } })
    expect(fixed.items).toEqual(['1 mi (current)', 'Auto', '1,500 ft', '3,000 ft', '2 mi', '4 mi'])
  })
  test('Routes and Stations list views use ">" active marker and fit radarLayout; detail views fit detailLayout', () => {
    const rt = routesListText([{ name: '38R', kind: 'Bus', active: 2, soonSec: 120 }, { name: '14', kind: 'Bus', active: 1, soonSec: 60 }], 0, '38R')
    expect(checkPage(radarLayout(rt))).toEqual([])
    expect(rt.list.split('\n')[0]!.startsWith('>38R')).toBe(true)
    expect(rt.list.split('\n')[0]!).toContain('[W]')
    const st = stationsListText([{ name: 'Powell St & Market St', short: 'Powell/Market', lat: 37.78, lon: -122.4, d: 12, lines: ['38R'] }], 0, 'ft', 'Powell/Market', '38R')
    expect(checkPage(radarLayout(st))).toEqual([])
    expect(st.head).toBe('38R stations'); expect(st.list.startsWith('>')).toBe(true)
    const rd = routeDetailContent({ name: '38R', kind: 'Bus', active: 2, soonSec: 120 }, '38R', 4, true)
    expect(rd.items).toEqual(['Stop watching', 'Nearby stations (4)'])
    expect(checkPage(detailLayout({ head: rd.head, sub: rd.info, hint: rd.hint }, rd.items))).toEqual([])
    const sd = stationDetailContent({ name: 'Powell St & Market St', short: 'Powell/Market', lat: 37.78, lon: -122.4, d: 12, lines: ['38R', 'F'] }, 'Powell/Market', 'ft', false, 'Operate on phone')
    expect(sd.items).toEqual(['Pin radar here', 'Walk on phone'])
    expect(sd.hint).toContain('Operate on phone')
    expect(checkPage(detailLayout({ head: sd.head, sub: sd.info, hint: sd.hint }, sd.items))).toEqual([])
  })
})
