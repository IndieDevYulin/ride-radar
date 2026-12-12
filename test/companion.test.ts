// What the phone page draws from core's page (src/companion.ts), without a browser: the ride under a touch, the row
// that stands for a ride, and the words of the chips, the count and the rows.
import { describe, expect, test } from 'bun:test'
import { page, setFilter, start, tick, type State } from '../core/app.ts'
import { nearbyRoutes, nearbyStations } from '../core/nearby.ts'
import { CROSSHAIR_ICON, EYE_ICON, NAV_ICON, STATIONS_ICON, activeStationMarker, chipsHtml, countHtml, emptyHtml, oldHtml, rideAt, routesHtml, rowHtml, rowOf, stationMapsUrl, stationsHtml, youMarker } from '../src/companion.ts'
import { recorded, STRETCHED } from './load.ts'

const sf = await recorded('powell-market')
const at = (dt: number, s: State = start(sf.place, 'ft'), place = sf.place) => tick(s, place, sf.segs, place.answeredAt + dt)

describe('a touch on the phone\'s radar', () => {
  test('finds the ride under a dot or its name, and nothing far from every dot', () => {
    for (const dt of [0, 40, 120]) {
      const p = page(at(dt), sf.place, sf.segs)
      for (const d of p.scene.dots) {
        const hit = rideAt(p, d.x, d.y)!
        const there = p.scene.dots.find((x) => x.tripId === hit)!
        expect(Math.hypot(there.x - d.x, there.y - d.y)).toBeLessThanOrEqual(0.001 + Math.min(...p.scene.dots.map((x) => Math.hypot(x.x - d.x, x.y - d.y))))   // the dot touched, or one on top of it
      }
      for (const d of p.scene.dots.filter((x) => x.label)) expect(rideAt(p, d.align === 'left' ? d.lx + 3 : d.lx - 3, d.ly)).not.toBeNull()     // its name
      expect(rideAt(p, 4, 4)).toBeNull()                                                                  // a corner of the picture
    }
  })
  test('a ride the list joins with another of its line and stop marks that row', () => {
    let found = 0
    for (let dt = 0; dt < 180; dt += 5) {
      const p = page(at(dt), sf.place, sf.segs)
      for (const v of p.inCircle) {
        const r = rowOf(p, v.tripId), row = p.rows.find((x) => x.tripId === r)!
        expect(row).toBeDefined(); expect(row.name).toBe(v.name); expect(row.to.name).toBe(v.to.name)
        if (r !== v.tripId) found++
      }
    }
    expect(found).toBeGreaterThan(0)
  })
})

describe('the words of the phone page', () => {
  test('chips: All with its count, then the lines; the count line with and without a filter', () => {
    const s = at(40), p = page(s, sf.place, sf.segs)
    expect(chipsHtml(p)).toMatch(new RegExp(`^<button data-all aria-pressed="true">All<span class="n">${p.inCircle.length}</span>`))
    expect(countHtml(p)).toContain(`<b>${p.rows.length} near you</b>`); expect(countHtml(p)).toContain('1,500 ft')
    const line = p.rows[0]!.name, f = page(setFilter(s, sf.place, sf.segs, { kinds: [], lines: [line] }), sf.place, sf.segs)
    expect(chipsHtml(f)).toContain(`data-line="${line}" aria-pressed="true"`); expect(countHtml(f)).toContain(`of ${p.inCircle.length} shown`); expect(countHtml(f)).toContain('data-all')
    expect(emptyHtml(page(setFilter(s, sf.place, sf.segs, { kinds: [], lines: ['no such line'] }), sf.place, sf.segs))).toContain(`Show all ${p.inCircle.length}`)
  })
  test('a row: the line and its next stop, how far or "passed", whose stop it is, tracked or not; opened, its stops with clock times', () => {
    const p = page(at(40), sf.place, sf.segs)
    for (const v of p.rows) {
      const html = rowHtml(v, p, false, 'America/Los_Angeles'), way = p.ways[v.tripId]!.kind
      expect(html).toContain(`<b>${v.name}</b>`)
      expect(html).toMatch(way === 'passed' ? /class="dist">passed</ : /class="dist">(\d+0 ft|<10 ft|\d\.\d mi)</)
      expect(html).toMatch(way === 'coming' ? /At your stop in / : way === 'here' ? /At your stop now/ : way === 'passed' ? /Passed you/ : /No stop near you yet/)
      expect(html).toMatch(v.live ? /on time|min late|min early/ : /scheduled, not tracked/)
      expect(html.includes('on lens')).toBe(p.onLens.includes(v)); expect(html).not.toContain('class="more"')
      const open = rowHtml(v, p, true, 'America/Los_Angeles')
      expect(open).toContain('class="more"'); expect(open).toMatch(/\d{1,2}:\d\d[ap]m/); expect(open).not.toMatch(/ of you/)
      if (way === 'coming') expect(open).toContain('your stop')
    }
    expect(p.rows.some((v) => p.ways[v.tripId]!.kind === 'passed')).toBe(true); expect(p.rows.some((v) => !v.live)).toBe(true)
  })
  test('OLD: the same words as the lens\'s first row (a replay stretched for this test)', () => {
    const p = page(at(200, start(STRETCHED, 'ft'), STRETCHED), STRETCHED, sf.segs)
    expect(p.old).toBe(true); expect(oldHtml(p)).toContain('<b>OLD DATA - 3 MIN</b>')
  })
})

describe('mobile nearby routes, stations, and native map navigation', () => {
  test('stationMapsUrl: defaults to Google Maps walking link, supports Apple Maps preference', () => {
    const st = { lat: 37.78446, lon: -122.40797, name: 'Powell St & Market St' }
    const googleDefault = stationMapsUrl(st)
    const googleExplicit = stationMapsUrl(st, 'google')
    expect(googleDefault).toBe('https://www.google.com/maps/dir/?api=1&destination=37.78446,-122.40797&travelmode=walking')
    expect(googleExplicit).toBe(googleDefault)
    const apple = stationMapsUrl(st, 'apple')
    expect(apple).toBe('https://maps.apple.com/?daddr=37.78446,-122.40797&dirflg=w&q=Powell%20St%20%26%20Market%20St')
  })
  test('pixel-stepped mobile icons are valid pure-ASCII SVGs', () => {
    for (const svg of [CROSSHAIR_ICON, NAV_ICON, EYE_ICON, STATIONS_ICON]) {
      expect(/^[\x00-\x7f]*$/.test(svg)).toBe(true)
      expect(svg).toMatch(/^<svg\b[^>]*shape-rendering="crispEdges"[^>]*>.*<rect\b.*<\/svg>$/)
    }
  })
  test('activeStationMarker: projects selected station inside radius with clamped short label and omits outside radius', () => {
    const centre = { lat: 37.7845, lon: -122.408 }
    const inside = activeStationMarker({ lat: 37.78675, lon: -122.408, short: 'Powell/Market' }, centre, 500)!
    expect(inside).not.toBeNull()
    expect(Math.abs(inside.x - 144)).toBeLessThan(2)
    expect(inside.y).toBeLessThan(100)
    expect(inside.label).toBe('Powell/Market')
    expect(inside.lx).toBeGreaterThanOrEqual(20); expect(inside.lx).toBeLessThanOrEqual(268)
    const outside = activeStationMarker({ lat: 37.7845, lon: -122.385, short: 'Far Station' }, centre, 500)
    expect(outside).toBeNull()
  })
  test('youMarker: projects user position inside radius, clamps to outer rim outside radius, and omits when < 5 m', () => {
    const centre = { lat: 37.7845, lon: -122.408 }
    expect(youMarker(centre, centre, 500)).toBeNull()
    // ~250 m north of pinned centre -> inside 500 m radius
    const inside = youMarker({ lat: 37.78675, lon: -122.408 }, centre, 500)!
    expect(inside).not.toBeNull()
    expect(inside.clamped).toBe(false)
    expect(Math.abs(inside.x - 144)).toBeLessThan(2)
    expect(inside.y).toBeLessThan(144 - 40)
    expect(inside.y).toBeGreaterThan(20)
    // ~2 km east of pinned centre -> clamped to outer rim at east edge
    const outside = youMarker({ lat: 37.7845, lon: -122.385 }, centre, 500)!
    expect(outside).not.toBeNull()
    expect(outside.clamped).toBe(true)
    expect(Math.hypot(outside.x - 144, outside.y - 144)).toBeCloseTo(122, 0)
    expect(outside.x).toBeGreaterThan(260)
    expect(outside.lx).toBeGreaterThan(144); expect(outside.lx).toBeLessThan(280)
  })
  test('routesHtml: tap-to-expand shows balanced Watch/Unwatch + Stations CTAs and handles empty list', () => {
    const p = page(at(40), sf.place, sf.segs)
    const routes = nearbyRoutes(sf.segs, p.inCircle, sf.place.centre, p.radiusM, 40)
    expect(routes.length).toBeGreaterThan(3)
    const first = routes[0]!
    const collapsed = routesHtml(routes, { watchedLine: null, openRoute: null, stationCounts: { [first.name]: 4 } })
    expect(collapsed).toContain(`data-route="${first.name}"`)
    expect(collapsed).toContain('4 stops')
    expect(collapsed).not.toContain('data-watch-route')
    const expanded = routesHtml(routes, { watchedLine: null, openRoute: first.name, stationCounts: { [first.name]: 4 } })
    expect(expanded).toContain(`data-watch-route="${first.name}"`)
    expect(expanded).toContain('<span>Watch</span>')
    expect(expanded).toContain(`data-route-stations="${first.name}"`)
    expect(expanded).toContain('<span>Stations (4)</span>')
    const watching = routesHtml(routes, { watchedLine: first.name, openRoute: first.name, stationCounts: { [first.name]: 4 } })
    expect(watching).toContain('pin-badge">Watching<')
    expect(watching).toContain('data-unwatch-route')
    expect(watching).toContain('<span>Unwatch</span>')
    expect(routesHtml([], { watchedLine: null, openRoute: null })).toContain('No active routes nearby.')
  })
  test('stationsHtml: lists nearby stations, shows balanced Pin here/Unpin + Walk CTAs with chosen mapsApp when expanded', () => {
    const p = page(at(40), sf.place, sf.segs)
    const stations = nearbyStations(sf.segs, sf.place.centre, p.radiusM, 40)
    expect(stations.length).toBeGreaterThan(3)
    const first = stations[0]!
    const collapsed = stationsHtml(stations, 'ft', { pinnedShort: null, openShort: null, pinnable: true })
    expect(collapsed).toContain(`data-station="${first.short}"`)
    expect(collapsed).not.toContain('data-nav-station')
    const expanded = stationsHtml(stations, 'ft', { pinnedShort: null, openShort: first.short, pinnable: true, mapsApp: 'google' })
    expect(expanded).toContain(`data-pin-station="${first.short}"`)
    expect(expanded).toContain('<span>Pin here</span>')
    expect(expanded).toContain('<span>Walk</span>')
    expect(expanded).toContain('href="https://www.google.com/maps/dir/?api=1&amp;destination=')
    expect(expanded).toContain('target="_blank" rel="noopener noreferrer"')
    const pinnedApple = stationsHtml(stations, 'm', { pinnedShort: first.short, openShort: first.short, pinnable: true, mapsApp: 'apple' })
    expect(pinnedApple).toContain('pin-badge">Pinned<')
    expect(pinnedApple).toContain('data-unpin-station')
    expect(pinnedApple).toContain('aria-label="Center on me"')
    expect(pinnedApple).toContain('<span>Unpin</span>')
    expect(pinnedApple).toContain('href="https://maps.apple.com/?daddr=')
    expect(stationsHtml([], 'ft', { pinnedShort: null, openShort: null, pinnable: true })).toContain('No stations nearby.')
  })
})
