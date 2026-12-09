// The page as the glasses take it (src/lens.ts): its boxes, and core's words set for the lens's own font.
import { describe, expect, test } from 'bun:test'
import { page, press, start, tick, type Input, type State } from '../core/app.ts'
import { fmtRange } from '../core/radar.ts'
import { fmtDist, shortStop } from '../core/words.ts'
import { textW } from '../src/kit/textw.ts'
import { LIMITS, checkPage, type TextBox } from '../src/kit/transport.ts'
import { BOTTOM, COL, FIT_PX, TEXT_BOXES, TOP, fitPx, lensHead, lensRow, lensText, noteText, padPx, plain, radarLayout } from '../src/lens.ts'
import { ASCII, recorded } from './load.ts'

const sf = await recorded('powell-market'), gl = await recorded('geary-leavenworth')
const go = (r: typeof sf, s: State, ...inputs: Input[]): State => inputs.reduce((a, i) => press(a, r.place, r.segs, i), s)
/** every page the tests look at: both replays, every 5 s, with no pick, a pick far down the list, and a detail */
function* pages() {
  for (const r of [sf, gl]) {
    let s = start(r.place)
    for (let t = r.place.answeredAt; t <= r.place.until; t += 5) {
      s = tick(s, r.place, r.segs, t)
      for (const view of [s, go(r, s, 'down'), go(r, s, 'down', 'down', 'down', 'down', 'down', 'down'), go(r, s, 'tap'), go(r, s, 'down', 'down', 'tap')]) yield { r, s: view, p: page(view, r.place, r.segs) }
    }
  }
}

describe('the boxes', () => {
  test('2 image boxes of 288 x 144 one above the other, 6 text boxes, one of them blank over the whole lens for the ring', () => {
    const spec = radarLayout({ head: 'a', sub: 'b', list: 'c', hint: 'd', age: 'e' })
    expect(checkPage(spec)).toEqual([])
    const images = spec.filter((b) => b.kind === 'image'), texts = spec.filter((b): b is TextBox => b.kind === 'text')
    expect(images.map(({ x, y, w, h }) => ({ x, y, w, h }))).toEqual([{ x: 0, y: 0, w: 288, h: 144 }, { x: 0, y: 144, w: 288, h: 144 }])
    expect(images.map((b) => [b.id, b.name])).toEqual([[TOP.id, 'top'], [BOTTOM.id, 'bottom']])
    expect(images.length).toBeLessThanOrEqual(LIMITS.images); expect(texts.length).toBe(6); expect(texts.length).toBeLessThanOrEqual(LIMITS.others)
    const cap = texts.filter((t) => t.capture)
    expect(cap.length).toBe(1); expect(cap[0]!.content).toBe(' '); expect([cap[0]!.x, cap[0]!.y, cap[0]!.w, cap[0]!.h]).toEqual([0, 0, 576, 288])
    expect(texts.filter((t) => !t.capture).map((t) => t.name)).toEqual([...TEXT_BOXES])
  })
  test('the words stand beside the radar, inside the lens, one box under the other', () => {
    const boxes = radarLayout({}).filter((b): b is TextBox => b.kind === 'text' && !b.capture)
    for (const b of boxes) { expect(b.x).toBe(COL.x); expect(b.x).toBeGreaterThanOrEqual(288); expect(b.x + b.w).toBeLessThanOrEqual(576); expect(b.y + b.h).toBeLessThanOrEqual(288) }
    for (let i = 1; i < boxes.length; i++) expect(boxes[i]!.y).toBeGreaterThanOrEqual(boxes[i - 1]!.y + boxes[i - 1]!.h)
    expect(boxes.find((b) => b.name === 'list')!.h).toBeGreaterThanOrEqual(4 * 27)        // four lines of 27 px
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
  test('the columns of the list start at the same place in every row, to within half a space', () => {
    const rows = [{ name: '38R', d: 172, to: { name: 'Market St & 4th St' } }, { name: '1', d: 1234, to: { name: 'Central Station' } }, { name: 'N38X', d: 8, to: { name: 'X' } }]      // (four letters as wide as W would push their row's columns to the right: no line is named so)
    const starts = rows.map((v, i) => { const t = lensRow(v, i === 1), dist = fmtDist(v.d); return [textW(t.slice(0, t.indexOf(dist))), textW(t.slice(0, t.indexOf('> ', 1)))] })
    for (const s of starts) { expect(Math.abs(s[0]! - starts[0]![0]!)).toBeLessThanOrEqual(5); expect(Math.abs(s[1]! - starts[0]![1]!)).toBeLessThanOrEqual(5) }
    expect(lensRow(rows[1]!, true).startsWith('>1 ')).toBe(true); expect(lensRow(rows[0]!, false).startsWith('  38R ')).toBe(true)
    expect(textW('  ')).toBe(textW('>'))                                                    // an unmarked row starts where a marked one does
  })
  test('the head line: the place on the left, the radius at the right end', () => {
    for (const r of [500, 1000, 2000, 4000, 8000]) {
      const h = lensHead('Geary & Leavenworth', r)
      expect(h.startsWith('Geary & Leavenworth ')).toBe(true); expect(h.endsWith(fmtRange(r).replace(' ', ''))).toBe(true)
      expect(textW(h)).toBeLessThanOrEqual(FIT_PX + 2.5); expect(textW(h)).toBeGreaterThan(FIT_PX - 6)
    }
    const long = lensHead('A very long place name that cannot fit the line', 8000)
    expect(long.endsWith(' 8km')).toBe(true); expect(textW(long)).toBeLessThanOrEqual(FIT_PX + 2.5)
  })
})

describe('every page of both replays', () => {
  test('fits its boxes by the width table, in plain ASCII, with at most four rows', () => {
    let n = 0
    for (const { r, p } of pages()) {
      const t = lensText(p, r.place); n++
      expect(checkPage(radarLayout(t))).toEqual([])
      for (const name of TEXT_BOXES) for (const line of t[name].split('\n')) { expect(textW(line)).toBeLessThanOrEqual(FIT_PX + 2.5); expect(line).toMatch(ASCII) }
      expect(t.list.split('\n').length).toBeLessThanOrEqual(4)
      for (const one of ['head', 'sub', 'hint', 'age'] as const) { expect(t[one]).not.toContain('\n'); expect(t[one].trim().length).toBeGreaterThan(0) }
    }
    expect(n).toBeGreaterThan(300)
  })
  test('says what core says: the same lines, the same rides in the same rows, the same words in each row', () => {
    for (const { r, s, p } of pages()) {
      const t = lensText(p, r.place), core = p.texts.map((b) => b.text), words = (x: string) => x.split(/\s+/).filter(Boolean)
      expect(t.age).toBe(core.at(-1)!); expect(t.hint).toBe(core.at(-2)!); expect(t.sub).toBe(core[1]!)
      expect(t.head.toUpperCase().startsWith(r.place.name.toUpperCase())).toBe(true); expect(words(t.head).at(-1)).toBe(words(core[0]!).at(-1)!)
      const mine = t.list.split('\n'), theirs = core.slice(2, -2)
      expect(mine.length).toBe(theirs.length)
      for (let i = 0; i < mine.length; i++) {
        if (s.view === 'detail') { expect(mine[i]).toBe(theirs[i]!.trimEnd()); continue }
        // a row: the mark, the line, the distance, then the stop, of which the lens may show more or fewer letters than core's 24 characters
        const a = words(mine[i]!), b = words(theirs[i]!), marked = theirs[i]!.startsWith('>')
        expect(mine[i]!.startsWith('>')).toBe(marked)
        expect(a[0]!.replace(/^>/, '')).toBe(b[0]!.replace(/^>/, '')); expect(a[1]).toBe(b[1]!); expect(a[2]).toBe('>')
        const stopMine = a.slice(3).join(' '), stopTheirs = b.slice(3).join(' ')
        expect(stopMine.startsWith(stopTheirs) || stopTheirs.startsWith(stopMine)).toBe(true); expect(stopMine.length).toBeGreaterThanOrEqual(4)
      }
      if (s.view !== 'detail' && p.picked) expect(mine.filter((l) => l.startsWith('>')).length).toBe(1)
    }
  })
  test('a row names its ride in the words core uses', () => {
    const p = page(tick(start(sf.place), sf.place, sf.segs, sf.place.answeredAt + 40), sf.place, sf.segs), v = p.rows[0]!
    const row = lensText(p, sf.place).list.split('\n')[0]!
    expect(row).toContain(fmtDist(v.d)); expect(row).toContain(`> ${shortStop(v.to.name).slice(0, 6)}`); expect(row).toContain(v.name.slice(0, 4))
  })
  test('words that take the hint line for a moment are cut to fit too', () => {
    const p = page(tick(start(sf.place), sf.place, sf.segs, sf.place.answeredAt), sf.place, sf.segs)
    expect(lensText(p, sf.place, 'No ride to pick yet').hint).toBe('No ride to pick yet')
    expect(textW(lensText(p, sf.place, 'W'.repeat(60)).hint)).toBeLessThanOrEqual(FIT_PX)
  })
})

describe('a source with nothing to draw', () => {
  test('its lines fill the page, every box has words, and long lines are cut', () => {
    const t = noteText(['No position from the', 'phone. Allow location', 'for Ride Radar in the', 'Even app.', 'a fifth line', 'a sixth line that is not shown'])
    expect(checkPage(radarLayout(t))).toEqual([])
    expect(t.head).toBe('Ride Radar'); expect(t.sub).toBe('No position from the'); expect(t.list.split('\n')).toEqual(['phone. Allow location', 'for Ride Radar in the', 'Even app.', 'a fifth line'])
    for (const name of TEXT_BOXES) expect(t[name].trim().length).toBeGreaterThan(0)
    expect(textW(noteText(['W'.repeat(60)]).sub)).toBeLessThanOrEqual(FIT_PX)
    expect(noteText([]).sub.length).toBeGreaterThan(0)
  })
})
