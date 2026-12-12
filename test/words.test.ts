import { describe, expect, test } from 'bun:test'
import { pickRadius, within, type Placed } from '../core/radar.ts'
import { vehiclesAt } from '../core/trips.ts'
import type { Approach } from '../core/approach.ts'
import { byChars, cornerMark, clockOf, countLine, cutStop, detailLines, fmtDist, fmtEta, headline, listRows, oldLine, rowText, shortStop, shownLine, streetWords, wayLine, WIDTH } from '../core/words.ts'
import { ASCII, recorded } from './load.ts'

const stop = (name: string) => ({ name, lat: 37, lon: -122, level: 0 })
const v = (name: string, to: string, d: number, more: Partial<Placed> = {}): Placed => ({
  tripId: `${name}-${d}`, name, mode: 'BUS', lat: 37, lon: -122, frac: 0.5, from: stop('From St'), to: stop(to), toAt: 120, etaSec: 120, delaySec: 0, live: true, below: false,
  state: 'moving', later: [{ name: 'Later Ave & 3rd St', lat: 37, lon: -122, at: 0 }], path: [], x: d * 0.7071, y: d * 0.7071, d, ...more,
})

describe('small words', () => {
  test('distances and waits: metres to the nearest ten, as feet are; under half a minute is "<1 min", never "now"', () => {
    expect(fmtDist(172.4)).toBe('170m'); expect(fmtDist(176)).toBe('180m'); expect(fmtDist(4)).toBe('<10m'); expect(fmtDist(994)).toBe('990m')
    expect(fmtDist(995)).toBe('1.0km'); expect(fmtDist(1000)).toBe('1.0km'); expect(fmtDist(2449)).toBe('2.4km')
    expect(fmtEta(0)).toBe('<1 min'); expect(fmtEta(29)).toBe('<1 min'); expect(fmtEta(30)).toBe('1 min'); expect(fmtEta(150)).toBe('3 min')
  })
  test('stop names lose their street words, and a corner loses the landmark after its two streets', () => {
    expect(shortStop('Powell St & Market St')).toBe('Powell/Market'); expect(shortStop('Embarcadero BART')).toBe('Embarcadero')
    expect(shortStop('Harbor Dr & Research Park Dr')).toBe('Harbor/Research Park'); expect(shortStop('Central Station')).toBe('Central Stn')
    expect(shortStop("O'Farrell St & Powell St/Union Square")).toBe("O'Farrell/Powell"); expect(shortStop('4th St & Mission St / Moscone Center')).toBe('4th/Mission')
    expect(shortStop('Metro Montgomery Station/Downtown')).toBe('Montgomery Stn/Downtown')     // a station keeps its direction
  })
  test('a stop name is cut so that both streets stay readable: a direction word goes first, then one street alone, marked, then the first street as far as one letter, and only then both', () => {
    const at = (n: number) => byChars(n)
    expect(cutStop("O'Farrell/Powell", at(16))).toBe("O'Farrell/Powell")
    expect(cutStop("O'Farrell/Powell", at(13))).toBe("O'Far./Powell"); expect(cutStop("O'Farrell/Powell", at(12))).toBe("O'Fa./Powell"); expect(cutStop("O'Farrell/Powell", at(9))).toBe('O./Powell')
    expect(cutStop('Geary/Powell', at(10))).toBe('Geary/Pow.')                                  // the longer street gives way, marked: never "Gear/Powell"
    expect(cutStop("Powell/O'Farrell", at(12))).toBe("Powell/O'Fa."); expect(cutStop("Powell/O'Farrell", at(11))).toBe("P./O'Farre.")   // never "Powell/O'F.": a street cut alone keeps 3 letters
    expect(cutStop("O'Farrell/Grant", at(11))).toBe("O'Fa./Grant")                              // two stops on O'Farrell stay apart
    expect(cutStop("O'Farrell/Van Ness", at(12))).toBe('O./Van Ness')                            // a cut never ends in the apostrophe
    expect(cutStop('Powell/Market', at(11))).toBe('Pow./Market'); expect(cutStop('Powell/Market', at(9))).toBe('P./Market')
    expect(cutStop('Post/Leavenworth', at(13))).toBe('Post/Leavenw.'); expect(cutStop('Post/Leavenworth', at(11))).toBe('Post/Leave.')   // both streets cut only once the first is one letter
    expect(cutStop('Post/Leavenworth', at(8))).toBe('P./Leav.')                                  // never "P/Leave", a word
    expect(cutStop('Powell Stn/Outbound', at(12))).toBe('Powell Stn'); expect(cutStop('4th/Brannan Southbound', at(12))).toBe('4th/Brannan')   // a direction word goes before any street
    expect(cutStop('Powell Stn/Outbound', at(19))).toBe('Powell Stn/Outbound')                  // (when it fits, it stays)
    expect(cutStop('Chinatown - Rose Pak Stn', at(12))).toBe('Chinatown.'); expect(cutStop('Embarcadero', at(6))).toBe('Embar.')
    for (let n = 3; n < 20; n++) for (const name of ["O'Farrell/Powell", 'Post/Leavenworth', 'Montgomery Stn/Downtown', 'Embarcadero']) expect(cutStop(name, at(n)).length).toBeLessThanOrEqual(Math.max(n, 9))
  })
  test('a clock time as a rider reads it, in the place\'s own time zone', () => {
    const noon = Date.parse('2026-12-08T19:52:00Z') / 1000
    expect(clockOf(noon, 'America/Los_Angeles')).toBe('11:52am'); expect(clockOf(noon + 3600, 'America/Los_Angeles')).toBe('12:52pm'); expect(clockOf(noon, 'UTC')).toBe('7:52pm')
  })
  test('the headline is exactly one line wide: place left, radius right', () => {
    expect(headline('Powell & Market', 500)).toBe('POWELL & MARKET     500m'); expect(headline('Geary & Leavenworth', 2000)).toBe('GEARY & LEAVENWORTH  2km')
    expect(headline('A very long place name indeed', 8000)).toBe('A VERY LONG PLACE NA 8km')
    for (const r of [500, 1000, 2000, 4000, 8000]) { expect(headline('Geary & Leavenworth', r).length).toBe(WIDTH); expect(headline('Geary & Leavenworth', r)).toContain('GEARY & LEAVENWORTH ') }
  })
  test('the count line says which rows are in view when they do not all fit, and an empty circle says so', () => {
    expect(countLine(3)).toBe('3 near you'); expect(countLine(0)).toBe('Nothing moving near you')
    expect(countLine(12, 1, 4)).toBe('1-4 of 12 near you'); expect(countLine(12, 9, 12)).toBe('9-12 of 12 near you'); expect(countLine(4, 1, 4)).toBe('4 near you')
    expect(shownLine(5, 13)).toBe('5 of 13 shown'); expect(shownLine(0, 13)).toBe('0 of 13 shown: filter'); expect(shownLine(7, 13, 6, 1, 4)).toBe('1-4 of 6 (filter)')
  })
  test('the age line is the clock time of the answer, which stays true when the page stops; OLD is its own line, in minutes', () => {
    const noon = Date.parse('2026-12-08T19:52:00Z') / 1000
    expect(cornerMark('RECORDED', noon, 0, 'America/Los_Angeles')).toBe('RECORDED 11:52am'); expect(cornerMark('LIVE', noon + 3600, 179, 'America/Los_Angeles')).toBeNull()
    expect(cornerMark('LIVE', noon + 3600, 180, 'America/Los_Angeles')).toBe('12:52pm, 3 min old'); expect(cornerMark('LIVE', noon + 3600, 3599, 'America/Los_Angeles')).toBe('12:52pm, 59 min old')
    expect(oldLine(180)).toBe('OLD DATA - 3 MIN'); expect(oldLine(299)).toBe('OLD DATA - 4 MIN'); expect(oldLine(-5)).toBe('OLD DATA - 0 MIN')
  })
})

describe('the list', () => {
  test('two buses of one line heading for the same stop read as one row, the nearer one', () => {
    const rows = listRows([v('38R', 'A', 100), v('38R', 'A', 200), v('38R', 'B', 300), v('5', 'A', 400)], 4)
    expect(rows.map(r => `${r.name} ${r.to.name} ${r.d}`)).toEqual(['38R A 100', '38R B 300', '5 A 400'])
    expect(listRows([v('1', 'A', 1), v('2', 'A', 2), v('3', 'A', 3)], 2).length).toBe(2)
  })
  test('a row is line, how far, next stop; the picked row starts with *; "?" when the ride has no live delay; "passed" when it has passed you', () => {
    expect(rowText(v('38R', 'Market St & Stockton St', 250))).toBe(' 38R  250m   > M./Stock.'); expect(rowText(v('38R', 'Market St & Stockton St', 250), true)).toBe('*38R  250m   > M./Stock.')
    expect(rowText(v('38R', 'Market St & Stockton St', 250, { live: false }), false, 'ft')).toBe(' 38R  820ft? > M./Stock.')
    expect(rowText(v('9R', 'Market St & 4th St', 80), false, 'ft', { kind: 'passed' })).toBe(' 9R   passed > Mark./4th')
    expect(rowText(v('Yellow-S', 'Powell St BART', 1240))).toBe(' Y-S  1.2km  > Powell')                              // the radar's short label: the direction stays
    for (const way of [{ kind: 'coming', stop: 'x', inSec: 60, stopM: 10 }, { kind: 'far' }, undefined] as (Approach | undefined)[]) expect(rowText(v('5', 'A St', 100), false, 'm', way)).toBe(' 5    100m   > A')
  })
})

describe('what a tap shows', () => {
  const coming: Approach = { kind: 'coming', stop: 'Market St & Stockton St', inSec: 250, stopM: 30 }
  test('five lines: line and kind, whose stop it is, the next stop with its time first, lateness, where it is in street words', () => {
    expect(detailLines(v('38R', 'Market St & Stockton St', 172, { delaySec: 130, from: stop('Market St & Powell St') }), coming))
      .toEqual(['38R - bus', 'At your stop in 4 min', '2 min > Market/Stockton', '2 min late', 'on Mar., Powell > Stock.'])
  })
  test('whose stop: coming, waiting at it, passed, or far; never "not stopping", which the answer cannot know', () => {
    expect(wayLine(coming)).toBe('At your stop in 4 min'); expect(wayLine({ ...coming, inSec: 10 })).toBe('At your stop in <1 min')
    expect(wayLine({ kind: 'here', stop: 'A', leavesSec: 40, stopM: 5 })).toBe('At your stop now'); expect(wayLine({ kind: 'passed' })).toBe('Passed you'); expect(wayLine({ kind: 'far' })).toBe('No stop near you yet')
  })
  test('scheduled and not tracked, early, underground, waiting at a stop, and the end of what the answer knows', () => {
    expect(detailLines(v('5', 'A', 10, { live: false }))[3]).toBe('Scheduled, not tracked'); expect(detailLines(v('5', 'A', 10, { delaySec: -70 }))[3]).toBe('1 min early')
    expect(detailLines(v('5', 'A', 10, { delaySec: 20 }))[3]).toBe('On time')
    expect(detailLines(v('Blue-S', 'A', 10, { mode: 'SUBWAY', below: true }))[0]).toBe('Blue-S - train, underground'.slice(0, 0) + 'B-S - train, underground'); expect(detailLines(v('PH', 'A', 10, { mode: 'FUNICULAR' }))[0]).toBe('PH - cable car')
    expect(detailLines(v('N', 'A', 10, { mode: 'TRAM', below: true }))[0]).toBe('N - tram, underground')
    const waiting = detailLines(v('5', 'B St', 10, { state: 'at stop', etaSec: 45 })); expect(waiting[2]).toBe('Leaves in 1 min'); expect(waiting[4]).toBe('at From')
    expect(detailLines(v('5', 'B St', 10, { state: 'at stop', etaSec: 5 }))[2]).toBe('Leaves in <1 min'); expect(detailLines(v('5', 'B St', 10, { state: 'at stop', frac: 1, etaSec: 0 }))[2]).toBe('The answer ends here')
  })
  test('street words: the shared street and the two cross streets, or the two stops; cut to fit', () => {
    expect(streetWords(stop('Market St & Powell St'), stop('Market St & 4th St'))).toBe('on Market, Powell > 4th')
    expect(streetWords(stop("O'Farrell St & Powell St/Union Square"), stop("O'Farrell St & Grant Ave"))).toBe("on O'Fa., Powell > Grant")      // 28 letters whole: the street it runs on is cut first, marked
    expect(streetWords(stop("O'Farrell St & Powell St/Union Square"), stop("O'Farrell St & Grant Ave"), byChars(40))).toBe("on O'Farrell, Powell > Grant")
    expect(streetWords(stop('Geary Blvd & Van Ness Ave'), stop('Geary Blvd & Leavenworth St'))).toBe('on Gea., Van N. > Leave.')
    expect(streetWords(stop('Powell St & Market St'), stop('Geary St & Powell St/Union Square'))).toBe('on Powe., Market > Geary')
    expect(streetWords(stop('Metro Powell Station/Outbound'), stop('Metro Civic Center Station/Outbd'))).toBe('Powell > Civic Center')
    for (const [a, b] of [['Geary St & Powell St', 'Post St & Leavenworth St'], ['Van Ness Ave & Geary Blvd', 'Mcallister St & Van Ness Ave'], ['Metro Montgomery Station/Downtown', 'Metro Embarcadero Station']] as const) {
      const w = streetWords(stop(a), stop(b)); expect(w.length).toBeLessThanOrEqual(WIDTH); expect(w).toContain(' > ')
    }
  })
})

describe('every line of both replays fits the column', () => {
  test('at most 24 characters, plain ASCII, through the whole replay', async () => {
    let lines = 0
    for (const id of ['powell-market', 'geary-leavenworth']) {
      const { place, segs } = await recorded(id)
      for (let t = place.answeredAt; t < place.until; t += 20) {
        const all = vehiclesAt(segs, t), r = pickRadius(all, place.centre), placed = within(all, place.centre, r)
        const ways: Approach[] = [{ kind: 'passed' }, { kind: 'far' }, { kind: 'coming', stop: 'x', inSec: 200, stopM: 9 }, { kind: 'here', stop: 'x', leavesSec: 9, stopM: 9 }]
        const out = [headline(place.name, r), countLine(placed.length, 1, 4), oldLine(t - place.answeredAt), ...placed.flatMap(p => [rowText(p), rowText(p, true, 'ft', ways[0]), ...ways.flatMap(w => detailLines(p, w))])]
        for (const s of out) { expect(s.length).toBeLessThanOrEqual(WIDTH); expect(s).toMatch(ASCII); expect(s.trim().length).toBeGreaterThan(0); lines++ }
      }
    }
    expect(lines).toBeGreaterThan(700)
  })
})

describe('the stops of the recorded answer, cut', () => {
  test('every cut is marked, one street is cut alone while it keeps 3 letters, and a direction word goes before any street', async () => {
    const { segs } = await recorded('powell-market'), names = new Set<string>()
    for (const g of segs) { names.add(shortStop(g.from.name)); names.add(shortStop(g.to.name)) }
    expect(names.size).toBeGreaterThan(150)
    const DIR = /\s*\b(Outbound|Inbound|Northbound|Southbound|Eastbound|Westbound|Downtown|Downtn|Outbd|Inbd)$/i
    let cuts = 0, alone = 0, both = 0
    for (const name of names) for (let n = 4; n <= 30; n++) {
      const got = cutStop(name, byChars(n))
      if (got === name) continue
      cuts++
      expect(got).not.toMatch(/(Outbound|Inbound|Northbound|Southbound|Downtown|Downtn|Outbd)\.?$/)      // the direction went first
      const i = got.indexOf('/'), k = name.indexOf('/')
      if (i < 0 || k < 0) continue
      const [A, B] = [name.slice(0, k), name.slice(k + 1).replace(DIR, '')], [a, b] = [got.slice(0, i), got.slice(i + 1)]
      for (const [part, street] of [[a, A], [b, B]] as const) {
        if (part === street) continue
        expect(part).toMatch(/[A-Za-z0-9]\.$/)                                                           // a cut street ends in a letter and a period: never "Gear", never "O'."
        expect(street.startsWith(part.slice(0, -1))).toBe(true)
      }
      const cutA = a !== A, cutB = b !== B
      if (cutA && cutB) { both++; expect(a.length).toBe(2) }                                             // both cut: the first street is down to one letter
      else if (cutB) { alone++; expect(b.slice(0, -1).replace(/[^A-Za-z0-9]/g, '').length).toBeGreaterThanOrEqual(3) }   // the cross street alone keeps 3 letters
    }
    expect(cuts).toBeGreaterThan(500); expect(alone).toBeGreaterThan(20); expect(both).toBeGreaterThan(20)
  })
})
