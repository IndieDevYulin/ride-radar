// The recorded source behind the seam (src/source.ts), and the answer as the app ships it.
import { describe, expect, test } from 'bun:test'
import { page, start, tick } from '../core/app.ts'
import { parseSegments } from '../core/trips.ts'
import { cornerMark } from '../core/words.ts'
import { PLACES } from '../fixtures/places.ts'
import { FILES, shippedPath, shippedText } from '../scripts/recorded.ts'
import { RECORDINGS } from '../src/recordings.ts'
import { type Sight, RECORDED, recordedSource, replayAt } from '../src/source.ts'
import { STRETCHED, rawAnswer, recorded } from './load.ts'

const T0 = Date.UTC(2026, 11, 9, 18, 0, 0)
type Answer = Extract<Sight, { kind: 'answer' }>

describe('the shipped answer', () => {
  test('is what scripts/recorded.ts writes from fixtures/ (run "bun run recorded" after a change there), and the only one', async () => {
    expect(FILES).toEqual(['transitous-trips-powell-market.json'])
    for (const f of FILES) expect(await Bun.file(shippedPath(f)).text()).toBe(await shippedText(f))
  })
  test('core reads the same from a shipped answer as from the full one: nothing it uses was left out', async () => {
    for (const r of RECORDINGS) {
      const full = await recorded(r.place.id), mine = parseSegments(r.raw)
      expect(mine.length).toBe(full.segs.length); expect(mine.length).toBeGreaterThan(100)
      expect(mine).toEqual(full.segs)
    }
  })
  test('is smaller than the answer as Transitous sent it, and under 170 KB', async () => {
    let shipped = 0
    for (const f of FILES) {
      const a = Bun.file(shippedPath(f)).size, b = Bun.file(new URL(`../fixtures/${f}`, import.meta.url)).size
      expect(a).toBeLessThan(b * 0.7); shipped += a
    }
    console.log(`the recorded answer as shipped: ${shipped} bytes`)
    expect(shipped).toBeLessThan(170_000)
  })
  test('the app stands at the two public points of fixtures/places.ts, both inside the one answer, and at no other place', () => {
    expect(RECORDINGS.map((r) => r.place.id)).toEqual(['powell-market', 'geary-leavenworth'])
    expect(RECORDINGS.map((r) => r.place.name)).toEqual(['Powell & Market', 'Geary & Leavenworth'])
    expect(RECORDINGS[1]!.raw).toBe(RECORDINGS[0]!.raw)
    for (const r of RECORDINGS) expect(r.place.until).toBeGreaterThan(r.place.answeredAt + 120)
  })
})

describe('a replay runs on the wall clock', () => {
  const place = STRETCHED, span = place.until - place.answeredAt
  test('it starts at the answer\'s first moment, runs to its last and starts over', () => {
    expect(span).toBe(360)
    expect(replayAt(place, T0, T0)).toEqual({ t: place.answeredAt, lap: 0 })
    expect(replayAt(place, T0, T0 + 42_500)).toEqual({ t: place.answeredAt + 42.5, lap: 0 })
    expect(replayAt(place, T0, T0 + (span - 1) * 1000)).toEqual({ t: place.until - 1, lap: 0 })
    expect(replayAt(place, T0, T0 + span * 1000)).toEqual({ t: place.answeredAt, lap: 1 })
    expect(replayAt(place, T0, T0 + (3 * span + 10) * 1000)).toEqual({ t: place.answeredAt + 10, lap: 3 })
  })
  test('a page that slept for hours comes back at the right moment, and a start in the future counts as now', () => {
    expect(replayAt(place, T0, T0 + (100 * span + 7) * 1000)).toEqual({ t: place.answeredAt + 7, lap: 100 })
    expect(replayAt(place, T0 + 60_000, T0)).toEqual({ t: place.answeredAt, lap: 0 })
  })
})

describe('the recorded source', () => {
  const source = recordedSource(RECORDINGS)
  test('says what it is: recorded, with the word for the picture and for the age line', () => {
    expect(source.kind).toBe('recorded'); expect(source.mark).toBe('RECORDED'); expect(RECORDED).toBe('RECORDED')
    expect(source.places.map((p) => p.id)).toEqual(['powell-market', 'geary-leavenworth'])
    for (const p of source.places) { expect(p.note.length).toBeGreaterThan(20); expect(new Date(p.recordedAt * 1000).toISOString().slice(0, 10)).toBe('2026-12-08') }
  })
  test('a sight is the place at its public point, the answer, and the replay\'s clock', () => {
    const sight = source.sight(T0 + 40_000, { place: 'geary-leavenworth', startedAt: T0 }) as Answer
    expect(sight.kind).toBe('answer'); expect(sight.lap).toBe(0); expect(sight.t).toBe(PLACES[1]!.answeredAt + 40)
    expect(sight.place).toEqual({ id: 'geary-leavenworth', name: 'Geary & Leavenworth', centre: PLACES[1]!.centre, answeredAt: PLACES[1]!.answeredAt, until: PLACES[1]!.until, source: 'RECORDED', zone: 'America/Los_Angeles' })
    expect(sight.segs.length).toBe(291)
    expect((source.sight(T0 + 50_000, { place: 'geary-leavenworth', startedAt: T0 }) as Answer).segs).toBe(sight.segs)        // read once…
    expect((source.sight(T0 + 50_000, { place: 'powell-market', startedAt: T0 }) as Answer).segs).toBe(sight.segs)            // …for both places
  })
  test('a place it does not know is the first place, never nothing', () => {
    expect((source.sight(T0, { place: 'atlantis', startedAt: T0 }) as Answer).place.id).toBe('powell-market')
  })
  const pageAt = (src: typeof source, place: string) => (sec: number) => { const s = src.sight(T0 + sec * 1000, { place, startedAt: T0 }) as Answer; return page(tick(start(s.place), s.place, s.segs, s.t), s.place, s.segs) }
  test('the lens says RECORDED where the service\'s name would stand, with the clock time of the answer in its own time zone; a replay of three minutes starts over before it would turn OLD', () => {
    for (const place of ['powell-market', 'geary-leavenworth']) {
      const at = pageAt(source, place)
      for (const sec of [0, 42, 100, 179, 180]) { const s = source.sight(T0 + sec * 1000, { place, startedAt: T0 }) as Answer; expect(cornerMark(s.place.source, s.place.answeredAt, at(sec).ageSec, s.place.zone)).toBe('RECORDED 11:52am') }     // the picture's corner (0.4.0)
      for (let sec = 0; sec < 400; sec += 7) { const p = at(sec); expect(p.old).toBe(false); expect(p.texts.map((b) => b.text).join(' ')).not.toMatch(/OLD/) }     // OLD is never seen in this version: said on the phone page
    }
  })
  test('a longer replay turns to OLD at three minutes, said in the picture\'s corner, never in the list (a replay stretched for this test)', async () => {
    const at = pageAt(recordedSource([{ place: { ...STRETCHED, note: '' }, raw: await rawAnswer(STRETCHED.file) }]), 'stretched')
    expect(at(179).old).toBe(false); expect(at(180).old).toBe(true); expect(cornerMark('RECORDED', STRETCHED.answeredAt, at(180).ageSec, STRETCHED.zone)).toBe('11:52am, 3 min old')
    expect(cornerMark('RECORDED', STRETCHED.answeredAt, at(359).ageSec, STRETCHED.zone)).toBe('11:52am, 5 min old'); expect(at(360).old).toBe(false)
    for (const sec of [180, 250, 359]) expect(at(sec).texts.map((b) => b.text).join('\n')).not.toMatch(/OLD/)
  })
  test('it has nothing to do and nothing to ask: a step changes nothing, on the lens or off it', async () => {
    source.onLens(false)
    expect(await source.step(T0, 'tick')).toBe(false); expect(await source.step(T0 + 600_000, 'wake')).toBe(false); expect(await source.step(T0, 'gesture')).toBe(false)
    source.onLens(true)
  })
  test('a source without a recording is refused', () => { expect(() => recordedSource([])).toThrow() })
})
