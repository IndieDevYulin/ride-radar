import { describe, expect, test } from 'bun:test'
import { pickRadius, within, type Placed } from '../core/radar.ts'
import { vehiclesAt } from '../core/trips.ts'
import { ageLine, countLine, detailLines, fmtDist, fmtEta, headline, listRows, rowText, shortStop, WIDTH } from '../core/words.ts'
import { ASCII, recorded } from './load.ts'

const stop = (name: string) => ({ name, lat: 37, lon: -122, level: 0 })
const v = (name: string, to: string, d: number, more: Partial<Placed> = {}): Placed => ({
  tripId: `${name}-${d}`, name, mode: 'BUS', lat: 37, lon: -122, frac: 0.5, from: stop('From St'), to: stop(to), etaSec: 120, delaySec: 0, live: true, below: false,
  state: 'moving', later: [{ name: 'Later Ave & 3rd St', at: 0 }], path: [], x: d * 0.7071, y: d * 0.7071, d, ...more,
})

describe('small words', () => {
  test('distances and waits', () => {
    expect(fmtDist(172.4)).toBe('172m'); expect(fmtDist(999.6)).toBe('1000m'); expect(fmtDist(1000)).toBe('1.0km'); expect(fmtDist(2449)).toBe('2.4km')
    expect(fmtEta(0)).toBe('now'); expect(fmtEta(29)).toBe('now'); expect(fmtEta(30)).toBe('1 min'); expect(fmtEta(150)).toBe('3 min')
  })
  test('stop names lose their street words', () => {
    expect(shortStop('Powell St & Market St')).toBe('Powell/Market'); expect(shortStop('Embarcadero BART')).toBe('Embarcadero')
    expect(shortStop('Harbor Dr & Research Park Dr')).toBe('Harbor/Research Park'); expect(shortStop('Central Station')).toBe('Central Stn')
  })
  test('the headline is exactly one line wide: place left, radius right', () => {
    expect(headline('Powell & Market', 500)).toBe('POWELL & MARKET     500m'); expect(headline('Geary & Leavenworth', 2000)).toBe('GEARY & LEAVENWORTH  2km')
    expect(headline('A very long place name indeed', 8000)).toBe('A VERY LONG PLACE NA 8km')
    for (const r of [500, 1000, 2000, 4000, 8000]) { expect(headline('Geary & Leavenworth', r).length).toBe(WIDTH); expect(headline('Geary & Leavenworth', r)).toContain('GEARY & LEAVENWORTH ') }
  })
  test('the count says the dots are estimates, and an empty circle says so', () => {
    expect(countLine(17)).toBe('17 near you, estimated'); expect(countLine(0)).toBe('Nothing moving near you')
  })
  test('the age of the answer: seconds, then minutes, then a warning', () => {
    expect(ageLine('Transitous', 0)).toBe('Transitous - 0 s old'); expect(ageLine('Transitous', 89)).toBe('Transitous - 89 s old')
    expect(ageLine('Transitous', 90)).toBe('Transitous - 2 min old'); expect(ageLine('Transitous', 179)).toBe('Transitous - 3 min old')
    expect(ageLine('Transitous', 180)).toBe('OLD: Transitous 3 min'); expect(ageLine('Transitous', -5)).toBe('Transitous - 0 s old')
  })
})

describe('the list', () => {
  test('two buses of one line heading for the same stop read as one row, the nearer one', () => {
    const rows = listRows([v('38R', 'A', 100), v('38R', 'A', 200), v('38R', 'B', 300), v('5', 'A', 400)], 4)
    expect(rows.map(r => `${r.name} ${r.to.name} ${r.d}`)).toEqual(['38R A 100', '38R B 300', '5 A 400'])
    expect(listRows([v('1', 'A', 1), v('2', 'A', 2), v('3', 'A', 3)], 2).length).toBe(2)
  })
  test('a row is line, distance, next stop; the picked row starts with >', () => {
    expect(rowText(v('38R', 'Market St & Stockton St', 250))).toBe(' 38R  250m  > Market/Sto'); expect(rowText(v('38R', 'Market St & Stockton St', 250), true)).toBe('>38R  250m  > Market/Sto')
    expect(rowText(v('Yellow-S', 'Powell St BART', 1240))).toBe(' Yell 1.2km > Powell')
  })
})

describe('what a tap shows', () => {
  test('five lines: line and kind, next stop and wait, the stop after, lateness, where the estimate puts it', () => {
    expect(detailLines(v('38R', 'Market St & Stockton St', 172, { delaySec: 130 }))).toEqual(['38R - bus', '> Market/Stockton 2 min', 'then Later/3rd', '2 min late (live)', 'Est. 172m NE of you'])
  })
  test('timetable only, early, under the street, waiting at a stop, and the end of what the answer knows', () => {
    expect(detailLines(v('5', 'A', 10, { live: false }))[3]).toBe('Timetable only, no live'); expect(detailLines(v('5', 'A', 10, { delaySec: -70 }))[3]).toBe('1 min early (live)')
    expect(detailLines(v('5', 'A', 10, { delaySec: 20 }))[3]).toBe('On time (live)')
    expect(detailLines(v('Blue-S', 'A', 10, { mode: 'SUBWAY', below: true }))[0]).toBe('Blue-S - train, below'); expect(detailLines(v('PH', 'A', 10, { mode: 'FUNICULAR' }))[0]).toBe('PH - cable car')
    const waiting = detailLines(v('5', 'B St', 10, { state: 'at stop', etaSec: 45 })); expect(waiting[1]).toBe('At From'); expect(waiting[2]).toBe('Leaves in 1 min')
    expect(detailLines(v('5', 'B St', 10, { state: 'at stop', etaSec: 5 }))[2]).toBe('Leaves now'); expect(detailLines(v('5', 'A', 10, { later: [] }))[2]).toBe('then: not in this answer')
  })
})

describe('every line of both replays fits the column', () => {
  test('at most 24 characters, plain ASCII, through the whole replay', async () => {
    let lines = 0
    for (const id of ['powell-market', 'geary-leavenworth']) {
      const { place, segs } = await recorded(id)
      for (let t = place.answeredAt; t < place.until; t += 20) {
        const all = vehiclesAt(segs, t), r = pickRadius(all, place.centre), placed = within(all, place.centre, r)
        const out = [headline(place.name, r), countLine(placed.length), ageLine(place.source, t - place.answeredAt), ...placed.flatMap(p => [rowText(p), rowText(p, true), ...detailLines(p)])]
        for (const s of out) { expect(s.length).toBeLessThanOrEqual(WIDTH); expect(s).toMatch(ASCII); expect(s.trim().length).toBeGreaterThan(0); lines++ }
      }
    }
    expect(lines).toBeGreaterThan(700)
  })
})
