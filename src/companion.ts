// companion — what the phone page draws from core's page: its radar (larger, and touchable), the chips that show only
// some lines, and the whole list. Pure text and canvas drawing, no state: src/phone.ts (the app's phone page) and the
// web demo call it. The phone holds no copy of the lens: these are the phone's own views of the same rides, in the same
// order as the lens's list.
import type { Page } from '../core/app.ts'
import type { Approach } from '../core/approach.ts'
import { dist, toXY, type LatLon } from '../core/geo.ts'
import type { Segment } from '../core/trips.ts'
import { chipsFor, kindOf } from '../core/filter.ts'
import type { NearbyRoute, NearbyStation } from '../core/nearby.ts'
import { glyphOf, type Glyph, type Placed } from '../core/radar.ts'
import { fmtDist, fmtRange, type Unit } from '../core/units.ts'
import { byChars, clockOf, fmtEta, oldLine, placeName, streetWords, wayLine } from '../core/words.ts'
import { ALL_LAYERS, type Layers } from './app.ts'
import { rimSpot, scaleSpot, TIER } from './paint.ts'

const MONO = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace'
export const esc = (s: string): string => s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]!)
/** the lens's green at a share of full light: the one green on the phone page is the radar's */
const light = (share: number): string => `rgba(69,240,138,${share.toFixed(3)})`
/** the picture's four steps as shares of full light (src/paint.ts, TIER): rides, place, frame, legend */
const STEP = { rides: TIER.rides / 15, place: TIER.place / 15, frame: TIER.frame / 15, legend: TIER.legend / 15 } as const
/** a distance with room to breathe: "630 ft", "0.2 mi", "170 m" (the lens writes "630ft") */
export const spaced = (m: number, unit: Unit): string => fmtDist(m, unit).replace(/(\d)(ft|mi|km|m)$/, '$1 $2')

// ---------------------------------------------------------------- the radar
export interface ActiveStation { lat: number; lon: number; short: string }

/** The radar on a canvas `px` CSS pixels square: the scene of the lens's picture, larger. The rides a filter hides are
 *  faint points, so a filtered radar never looks like an empty street. `mark`: RECORDED, or null for live data.
 *  When pinned and `you` (the wearer's last known GPS fix) is provided, draws a distinct "You" marker (or rim chevron).
 *  When `activeStation` is provided (selected station on Stations tab, or picked ride's next stop), highlights it with
 *  an enlarged 12x12 bright square, focus halo, and short station-name label. */
export function drawRadar(
  canvas: HTMLCanvasElement,
  p: Page,
  mark: string | null,
  px: number,
  bg = '#0d0f12',
  layers: Layers = ALL_LAYERS,
  you?: { pos: LatLon; centre: LatLon } | null,
  activeStation?: { station: ActiveStation; centre: LatLon } | null,
): void {
  const dpr = Math.min(3, (typeof window !== 'undefined' && window.devicePixelRatio) || 1), s = p.scene, k0 = px / 288
  if (canvas.width !== Math.round(px * dpr)) { canvas.width = Math.round(px * dpr); canvas.height = Math.round(px * dpr) }
  const c = canvas.getContext('2d')
  if (!c) return
  c.setTransform(dpr * k0, 0, 0, dpr * k0, 0, 0); c.clearRect(0, 0, 288, 288); c.lineJoin = 'round'; c.lineCap = 'round'
  const words = (t: string, x: number, y: number, share: number, align: CanvasTextAlign, size = 10): void => {
    c.font = `600 ${size}px ${MONO}`; c.textAlign = align; c.textBaseline = 'middle'
    const w = c.measureText(t).width, left = align === 'left' ? x : align === 'right' ? x - w : x - w / 2
    c.fillStyle = bg; c.fillRect(left - 2, y - size / 2 - 1, w + 4, size + 2); c.fillStyle = light(share); c.fillText(t, x, y + 0.5)
  }
  // the persistent routes under the dots
  if (layers.routes) {
    c.save(); c.beginPath(); c.arc(s.cx, s.cy, s.rPx, 0, 7); c.clip(); c.strokeStyle = light(STEP.legend); c.lineWidth = 1.2
    for (const t of s.tracks) { c.beginPath(); t.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.stroke() }
    c.restore()
  }
  // both rings with their ranges, and cardinal orientation ticks (N, E, W)
  c.strokeStyle = light(STEP.frame); c.lineWidth = 1; c.beginPath(); c.arc(s.cx, s.cy, s.rPx, 0, 7); c.stroke()
  c.setLineDash([3, 5]); c.beginPath(); c.arc(s.cx, s.cy, s.rPx / 2, 0, 7); c.stroke(); c.setLineDash([])
  c.fillStyle = light(STEP.frame); c.beginPath(); c.moveTo(s.cx, s.cy - s.rPx - 5); c.lineTo(s.cx + 3.5, s.cy - s.rPx); c.lineTo(s.cx - 3.5, s.cy - s.rPx); c.closePath(); c.fill()
  words('N', s.cx, s.cy - s.rPx - 11, STEP.frame, 'center', 9)
  c.strokeStyle = light(STEP.frame); c.lineWidth = 1.5; c.beginPath()
  c.moveTo(s.cx + s.rPx, s.cy); c.lineTo(s.cx + s.rPx + 4, s.cy)
  c.moveTo(s.cx - s.rPx, s.cy); c.lineTo(s.cx - s.rPx - 4, s.cy)
  c.stroke()
  words('E', s.cx + s.rPx + 10, s.cy, STEP.frame, 'center', 9)
  words('W', s.cx - s.rPx - 10, s.cy, STEP.frame, 'center', 9)
  const at = scaleSpot(s), rim = rimSpot(s)
  words(s.scaleLabel, at.x, at.y, STEP.frame, 'center'); words(s.rimLabel, rim.x, rim.y, STEP.frame, 'center')
  const k = s.rPx / p.radiusM, shown = new Set(p.placed.map((v) => v.tripId))
  if (layers.vehicles) {
    c.fillStyle = light(STEP.legend)
    for (const v of p.inCircle) if (!shown.has(v.tripId)) { c.beginPath(); c.arc(s.cx + v.x * k, s.cy - v.y * k, 1.6, 0, 7); c.fill() }
  }
  // you, all stops (8x8 open squares), and the picked ride's next stop (10x10 bold square)
  c.strokeStyle = light(STEP.place); c.lineWidth = 2; c.beginPath(); c.moveTo(s.cx - 5, s.cy); c.lineTo(s.cx + 5, s.cy); c.moveTo(s.cx, s.cy - 5); c.lineTo(s.cx, s.cy + 5); c.stroke()
  if (layers.stops) {
    c.save(); c.beginPath(); c.arc(s.cx, s.cy, s.rPx, 0, 7); c.clip(); c.strokeStyle = light(STEP.legend); c.lineWidth = 1.5
    for (const st of s.stops) { const sx = Math.round(st.x), sy = Math.round(st.y); c.fillStyle = bg; c.fillRect(sx - 4, sy - 4, 8, 8); c.strokeRect(sx - 3.5, sy - 3.5, 7, 7) }
    c.restore()
    if (s.stopMark) { const sx = Math.round(s.stopMark.x), sy = Math.round(s.stopMark.y); c.fillStyle = bg; c.fillRect(sx - 5, sy - 5, 10, 10); c.strokeStyle = light(STEP.place); c.lineWidth = 2; c.strokeRect(sx - 4.5, sy - 4.5, 9, 9) }
  }
  // rides: far ones first, so the nearest is on top. Oriented directional chevrons when heading is known;
  // hollow and a step dimmer = scheduled, not tracked.
  if (layers.vehicles) {
    for (const d of [...s.dots].reverse()) {
      const hollow = !d.live || d.glyph === 'ring', share = d.live ? STEP.rides : STEP.place
      if (d.heading) {
        c.save()
        c.translate(d.x, d.y)
        c.rotate(Math.atan2(d.heading.dy, d.heading.dx))
        if (d.picked) {
          c.strokeStyle = 'rgba(0,255,102,0.32)'; c.lineWidth = 2.2; c.beginPath(); c.arc(0, 0, 10.5, 0, 7); c.stroke()
          c.strokeStyle = '#00ff66'; c.lineWidth = 1.4; c.beginPath(); c.arc(0, 0, 9.5, 0, 7); c.stroke()
        }
        const tip = d.picked ? 7.6 : 6.4, tail = d.picked ? 4.8 : 4.0, wing = d.picked ? 4.8 : 4.0, notch = d.picked ? 2.2 : 1.8
        c.beginPath(); c.moveTo(tip, 0); c.lineTo(-tail, -wing); c.lineTo(-notch, 0); c.lineTo(-tail, wing); c.closePath()
        if (!d.live) {
          c.fillStyle = bg; c.fill(); c.strokeStyle = light(share); c.lineWidth = 1.6; c.stroke()
        } else {
          c.fillStyle = d.picked ? '#00ff66' : light(share); c.fill()
        }
        c.restore()
      } else {
        c.fillStyle = light(share); c.strokeStyle = light(share); c.lineWidth = 1.6; c.beginPath()
        if (d.glyph === 'square') c.rect(d.x - 3.5, d.y - 3.5, 7, 7)
        else if (d.glyph === 'diamond') { c.moveTo(d.x, d.y - 5); c.lineTo(d.x + 5, d.y); c.lineTo(d.x, d.y + 5); c.lineTo(d.x - 5, d.y); c.closePath() }
        else c.arc(d.x, d.y, d.glyph === 'ring' ? 4.2 : 3.8, 0, 7)
        if (hollow) { c.fillStyle = bg; c.fill(); c.stroke() } else c.fill()
        if (d.glyph === 'ring' && d.live) { c.fillStyle = light(STEP.rides); c.beginPath(); c.arc(d.x, d.y, 1.4, 0, 7); c.fill() }
        if (d.picked) { c.strokeStyle = light(STEP.rides); c.lineWidth = 1.5; c.beginPath(); c.arc(d.x, d.y, 9, 0, 7); c.stroke() }
      }
    }
    for (const d of s.dots) if (d.label) words(d.label, d.lx, d.ly, 1, d.align, 11)
  }
  // active/selected station highlight (12x12 bright square + outer focus halo + short station label)
  if (activeStation && layers.stops) {
    const am = activeStationMarker(activeStation.station, activeStation.centre, p.radiusM, s.cx, s.cy, s.rPx)
    if (am) {
      c.save()
      const sx = Math.round(am.x), sy = Math.round(am.y)
      c.strokeStyle = 'rgba(234,234,234,0.35)'; c.lineWidth = 1.5; c.strokeRect(sx - 8.5, sy - 8.5, 17, 17)
      c.fillStyle = bg; c.fillRect(sx - 6, sy - 6, 12, 12)
      c.strokeStyle = '#eaeaea'; c.lineWidth = 2; c.strokeRect(sx - 5.5, sy - 5.5, 11, 11)
      c.font = `600 9px ${MONO}`; c.textAlign = am.labelAlign; c.textBaseline = 'middle'
      const w = c.measureText(am.label).width
      const left = am.labelAlign === 'left' ? am.lx : am.labelAlign === 'right' ? am.lx - w : am.lx - w / 2
      c.fillStyle = bg; c.fillRect(left - 2, am.ly - 5.5, w + 4, 11)
      c.fillStyle = '#eaeaea'; c.fillText(am.label, am.lx, am.ly + 0.5)
      c.restore()
    }
  }
  // user's last known GPS position when pinned to another station
  if (you) {
    const ym = youMarker(you.pos, you.centre, p.radiusM, s.cx, s.cy, s.rPx)
    if (ym) {
      c.save()
      if (!ym.clamped) {
        c.fillStyle = bg; c.beginPath(); c.arc(ym.x, ym.y, 7.5, 0, 7); c.fill()
        c.strokeStyle = '#eaeaea'; c.lineWidth = 1.5; c.beginPath(); c.arc(ym.x, ym.y, 6, 0, 7); c.stroke()
        c.fillStyle = '#eaeaea'; c.beginPath(); c.arc(ym.x, ym.y, 2.8, 0, 7); c.fill()
      } else {
        c.translate(ym.x, ym.y); c.rotate(ym.angle)
        c.fillStyle = '#eaeaea'; c.beginPath(); c.moveTo(5, 0); c.lineTo(-4, -4); c.lineTo(-2, 0); c.lineTo(-4, 4); c.closePath(); c.fill()
        c.setTransform(dpr * k0, 0, 0, dpr * k0, 0, 0)
      }
      c.font = `600 9px ${MONO}`; c.textAlign = ym.labelAlign; c.textBaseline = 'middle'
      const w = c.measureText('You').width, lx = ym.lx, ly = ym.ly
      const left = ym.labelAlign === 'left' ? lx : ym.labelAlign === 'right' ? lx - w : lx - w / 2
      c.fillStyle = bg; c.fillRect(left - 2, ly - 5.5, w + 4, 11)
      c.fillStyle = '#eaeaea'; c.fillText('You', lx, ly + 0.5)
      c.restore()
    }
  }
  words('EST.', 286, 281, STEP.legend, 'right', 8)
  if (mark) words(mark, 2, 281, STEP.legend, 'left', 8)
}

export interface YouMarker {
  x: number
  y: number
  clamped: boolean
  /** Canvas rotation angle in radians (0 = east, -PI/2 = north) pointing from centre toward user. */
  angle: number
  lx: number
  ly: number
  labelAlign: CanvasTextAlign
}

export interface ActiveStationMarker {
  x: number
  y: number
  lx: number
  ly: number
  label: string
  labelAlign: CanvasTextAlign
}

/** Project the active/selected station onto the radar canvas (null if outside the circle), with a clamped short label. */
export function activeStationMarker(
  station: ActiveStation,
  centre: LatLon,
  radiusM: number,
  cx = 144,
  cy = 144,
  rPx = 124,
): ActiveStationMarker | null {
  if (!Number.isFinite(station.lat) || !Number.isFinite(station.lon) || !Number.isFinite(centre.lat) || !Number.isFinite(centre.lon) || radiusM <= 0) return null
  const xy = toXY(station, centre), d = dist(xy)
  if (d > radiusM) return null
  const k = rPx / radiusM
  const x = cx + xy.x * k, y = cy - xy.y * k
  const label = station.short.length > 18 ? `${station.short.slice(0, 17)}.` : station.short
  const rightSide = x <= cx + 24
  const lx = rightSide ? Math.min(268, x + 11) : Math.max(20, x - 11)
  const ly = Math.max(14, Math.min(274, y))
  return { x, y, lx, ly, label, labelAlign: rightSide ? 'left' : 'right' }
}

/** Project the user's last known GPS fix onto the pinned radar canvas (inside the circle, or clamped to the outer rim). */
export function youMarker(you: LatLon, centre: LatLon, radiusM: number, cx = 144, cy = 144, rPx = 124): YouMarker | null {
  if (!Number.isFinite(you.lat) || !Number.isFinite(you.lon) || !Number.isFinite(centre.lat) || !Number.isFinite(centre.lon) || radiusM <= 0) return null
  const xy = toXY(you, centre), d = dist(xy)
  if (d < 5) return null
  const angle = Math.atan2(-xy.y, xy.x)
  const clamped = d > radiusM
  const r = clamped ? rPx - 2 : (d / radiusM) * rPx
  const x = cx + Math.cos(angle) * r
  const y = cy + Math.sin(angle) * r
  // place "You" label slightly inward when clamped so it never clips outside 288x288
  const lr = clamped ? r - 14 : r + (y > cy ? -12 : 12)
  const lx = clamped ? cx + Math.cos(angle) * lr : Math.max(20, Math.min(268, x))
  const ly = clamped ? cy + Math.sin(angle) * lr : Math.max(12, Math.min(276, y + (y < 24 ? 12 : -11)))
  const labelAlign: CanvasTextAlign = clamped ? (Math.cos(angle) > 0.35 ? 'right' : Math.cos(angle) < -0.35 ? 'left' : 'center') : 'center'
  return { x, y, clamped, angle, lx, ly, labelAlign }
}

/** The ride under a touch at (x, y) in the picture's 288 x 288: its shape, or its name beside it. */
export function rideAt(p: Page, x: number, y: number): string | null {
  let best: { id: string; d: number } | null = null
  for (const d of p.scene.dots) {
    let far = Math.hypot(d.x - x, d.y - y)
    if (d.label) { const w = d.label.length * 7 + 4, x0 = d.align === 'left' ? d.lx - 2 : d.lx - w + 2; if (x >= x0 && x <= x0 + w && Math.abs(y - d.ly) <= 8) far = Math.min(far, 6) }
    if (far <= 14 && (!best || far < best.d)) best = { id: d.tripId, d: far }
  }
  return best?.id ?? null
}

/** The list stands for some rides with another (two buses of one line to one stop are one row, as on the lens): the
 *  row that stands for `tripId`, so a touch on the radar marks a row. */
export function rowOf(p: Page, tripId: string): string {
  const v = p.inCircle.find((x) => x.tripId === tripId)
  if (!v || p.rows.some((r) => r.tripId === tripId)) return tripId
  return p.rows.find((r) => r.name === v.name && r.to.name === v.to.name)?.tripId ?? tripId
}

// ---------------------------------------------------------------- the chips
/** "All", then one chip for each line in view, nearest first. (core's filter also knows kinds; the page offers none: a
 *  rider waits for a line.) */
export function chipsHtml(p: Page): string {
  const c = chipsFor(p.inCircle, p.filter)
  return `<button data-all aria-pressed="${!p.filter}">All<span class="n">${p.inCircle.length}</span></button>`
    + (c.lines.length ? '<span class="sep"></span>' : '')
    + c.lines.map((l) => `<button data-line="${esc(l.line)}" aria-pressed="${l.on}">${esc(l.line)}${l.n > 1 ? `<span class="n">${l.n}</span>` : ''}</button>`).join('')
}

// ---------------------------------------------------------------- the list
function shape(g: Glyph, live: boolean): string {
  const hollow = !live || g === 'ring', paint = hollow ? 'fill="none" stroke="currentColor" stroke-width="1.8"' : 'fill="currentColor"'
  const body = g === 'square' ? `<rect x="3" y="3" width="10" height="10" ${paint}/>`
    : g === 'diamond' ? `<path d="M8 1.5 14.5 8 8 14.5 1.5 8Z" ${paint}/>`
    : `<circle cx="8" cy="8" r="${g === 'ring' ? 5.4 : 5}" ${paint}/>${g === 'ring' && live ? '<circle cx="8" cy="8" r="1.8" fill="currentColor"/>' : ''}`
  return `<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"${live ? '' : ' class="dim"'}>${body}</svg>`
}
const LENS_MARK = '<svg width="14" height="10" viewBox="0 0 14 10" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true"><rect x="1" y="1" width="12" height="8" rx="3"/></svg>'
const kindWord = (v: Placed): string => (v.mode === 'FUNICULAR' ? 'cable car' : kindOf(v.mode)) + (v.below ? ', underground' : '')
function timing(v: Placed): string {
  const late = Math.round(v.delaySec / 60)
  return !v.live ? 'scheduled, not tracked' : late >= 1 ? `<span class="late">${late} min late</span>` : late <= -1 ? `${-late} min early` : 'on time'
}
/** One row of the list: the line and where it goes next, how far (or "passed"), whose stop it is and whether it is
 *  tracked. `open`: with its next stops, their clock times, and where it is in street words. `zone`: the place's time
 *  zone, for the clock times. */
export function rowHtml(v: Placed, p: Page, open: boolean, zone?: string): string {
  const way: Approach = p.ways[v.tripId] ?? { kind: 'far' }, atStop = v.state === 'at stop', here = v.frac === 1 ? v.to : v.from, eta = fmtEta(v.etaSec)
  const head = atStop ? `<span class="to">at ${esc(here.name)}</span>` : `<span class="to">→ ${esc(v.to.name)}</span>`
  const far = way.kind === 'passed' ? 'passed' : spaced(v.d, p.unit)
  let more = ''
  if (open) {
    const yours = way.kind === 'coming' || way.kind === 'here' ? way.stop : null, tag = (name: string) => (name === yours ? ` <span class="yours">${p.who === 'pin' ? "pin's stop" : 'your stop'}</span>` : '')
    const stops: string[] = []
    if (atStop) stops.push(`<li><span>${esc(here.name)}${tag(here.name)}</span><span class="when">${v.frac === 1 ? 'here' : `leaves in ${eta}`}</span></li>`)
    if (!(atStop && v.frac === 1)) stops.push(`<li><span>${esc(v.to.name)}${tag(v.to.name)}</span><span class="when">${atStop ? clockOf(v.toAt, zone) : `in ${eta} · ${clockOf(v.toAt, zone)}`}</span></li>`)
    for (const s of v.later.slice(0, 4)) stops.push(`<li><span>${esc(s.name)}${tag(s.name)}</span><span class="when">${clockOf(s.at, zone)}</span></li>`)
    const rest = v.later.length - 4, where = atStop ? `at ${here.name}` : streetWords(v.from, v.to, byChars(48))
    more = `<div class="more"><ol>${stops.join('')}</ol>`
      + `<div class="note">${esc(v.name)} · ${kindWord(v)} · ${esc(where)}${rest > 0 ? ` · ${rest} more stop${rest > 1 ? 's' : ''} in this answer` : ''}</div>`
      + '<div class="note">Tap the row to close it.</div></div>'
  }
  return `<span class="shape">${shape(glyphOf(v.mode), v.live)}</span><span class="main"><b>${esc(v.name)}</b>${head}</span><span class="dist">${far}</span>`
    + `<span class="sub">${wayLine(way, p.who)} · ${timing(v)}</span><span class="mark">${p.onLens.includes(v) ? `${LENS_MARK}on lens` : ''}</span>${more}`
}

/** The line over the list: how many, and inside which circle; with a filter, how many are shown, and a way back. */
export function countHtml(p: Page): string {
  const pin = p.who === 'pin'
  return p.filter
    ? `<b>${p.placed.length} of ${p.inCircle.length} shown</b><span>the glasses show the same</span><button data-all>Show all</button>`
    : `<b>${p.rows.length} ${pin ? 'near the pin' : 'near you'}</b><span>${pin ? 'coming to the pin first' : 'coming to you first'} · inside ${fmtRange(p.radiusM, p.unit)}</span>`
}
/** In place of the list when it is empty. */
export function emptyHtml(p: Page): string {
  return p.inCircle.length
    ? `No ride passes the filter. ${p.inCircle.length} ${p.inCircle.length === 1 ? 'ride is' : 'rides are'} inside the circle, drawn as faint points above.<button data-all>Show all ${p.inCircle.length}</button>`
    : `No rides within ${fmtRange(p.radiusM, p.unit)} of ${p.who === 'pin' ? 'the pin' : 'you'} in this answer.`
}

// ---------------------------------------------------------------- the pin
/** A stop of the answer, as the pin list offers it: its full name, its short name as a place (the lens's, with no
 *  direction word: "Geary/Powell", "Union Square/Market Stn"), where it is, and how far it is from the radar's centre now. */
export interface StopChoice { name: string; short: string; lat: number; lon: number; d: number }
/** The stops of an answer, one per short name (the two platforms of a station are one: the nearer stands for both),
 *  nearest the centre first; with a query, only those whose full or short name holds it (any case, spaces and "&"
 *  alike). At most `n`. */
export function stopsOf(segs: Segment[], centre: LatLon, query = '', n = 8): StopChoice[] {
  const seen = new Map<string, StopChoice>()
  for (const g of segs) for (const st of [g.from, g.to]) {
    if (!st?.name || !Number.isFinite(st.lat) || !Number.isFinite(st.lon)) continue
    const c = { name: st.name, short: placeName(st.name), lat: st.lat, lon: st.lon, d: dist(toXY(st, centre)) }, had = seen.get(c.short)
    if (!had || c.d < had.d) seen.set(c.short, c)
  }
  const fold = (t: string) => t.toLowerCase().replace(/&|\band\b/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim()
  const q = fold(query)
  return [...seen.values()].filter((c) => !q || fold(c.name).includes(q) || fold(c.short).includes(q)).sort((a, b) => a.d - b.d || (a.name < b.name ? -1 : 1)).slice(0, n)
}
/** how close a stop must be for "Pin where I am now" to take its name */
export const NAMED_WITHIN_M = 150
/** "Pin where I am now": the wearer's position, named after the nearest stop of the answer when one is within
 *  NAMED_WITHIN_M ("Powell/Market"), else "pinned spot". The lens head then reads "Near Powell/Market". */
export function pinHere(at: LatLon, segs: Segment[]): { name: string; lat: number; lon: number } {
  const near = stopsOf(segs, at, '', 1)[0]
  return { name: near && near.d <= NAMED_WITHIN_M ? near.short : 'pinned spot', lat: +at.lat.toFixed(5), lon: +at.lon.toFixed(5) }
}
/** Over the list while the answer is OLD: the same words as the lens's first row, and what they mean. */
export const oldHtml = (p: Page): string => `<b>${oldLine(p.ageSec)}</b> The dots have stopped where this answer last placed them.`

// ---------------------------------------------------------------- nearby routes, stations & native map navigation
export type MapsApp = 'google' | 'apple'
export const MAPS_KEY = 'rideradar.maps.v1'

/** Pixel-stepped radar crosshair icon matching the G2 radar center cross and Even UI iconography. */
export const CROSSHAIR_ICON = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 15 15" fill="currentColor" shape-rendering="crispEdges" aria-hidden="true"><rect x="7" y="1" width="1" height="3"/><rect x="7" y="11" width="1" height="3"/><rect x="1" y="7" width="3" height="1"/><rect x="11" y="7" width="3" height="1"/><rect x="5" y="3" width="5" height="1"/><rect x="5" y="11" width="5" height="1"/><rect x="3" y="5" width="1" height="5"/><rect x="11" y="5" width="1" height="5"/><rect x="4" y="4" width="1" height="1"/><rect x="10" y="4" width="1" height="1"/><rect x="4" y="10" width="1" height="1"/><rect x="10" y="10" width="1" height="1"/><rect x="7" y="6" width="1" height="3"/><rect x="6" y="7" width="3" height="1"/></svg>'
/** Pixel-stepped northeast arrow icon for walking navigation. */
export const NAV_ICON = '<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 15 15" fill="currentColor" shape-rendering="crispEdges" aria-hidden="true"><rect x="5" y="3" width="7" height="1"/><rect x="11" y="3" width="1" height="7"/><rect x="10" y="4" width="1" height="1"/><rect x="9" y="5" width="1" height="1"/><rect x="8" y="6" width="1" height="1"/><rect x="7" y="7" width="1" height="1"/><rect x="6" y="8" width="1" height="1"/><rect x="5" y="9" width="1" height="1"/><rect x="4" y="10" width="1" height="1"/></svg>'

/** Pixel-stepped eye icon for watching/unwatching a route. */
export const EYE_ICON = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 15 15" fill="currentColor" shape-rendering="crispEdges" aria-hidden="true"><rect x="5" y="4" width="5" height="1"/><rect x="3" y="5" width="2" height="1"/><rect x="10" y="5" width="2" height="1"/><rect x="2" y="6" width="1" height="3"/><rect x="12" y="6" width="1" height="3"/><rect x="3" y="9" width="2" height="1"/><rect x="10" y="9" width="2" height="1"/><rect x="5" y="10" width="5" height="1"/><rect x="6" y="6" width="3" height="3"/></svg>'
/** Pixel-stepped stop-square icon for viewing stations on a route. */
export const STATIONS_ICON = '<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 15 15" fill="currentColor" shape-rendering="crispEdges" aria-hidden="true"><rect x="2" y="3" width="3" height="3"/><rect x="7" y="4" width="6" height="1"/><rect x="2" y="9" width="3" height="3"/><rect x="7" y="10" width="6" height="1"/></svg>'

/** Walking directions URL for the chosen native map app: Google Maps (default) or Apple Maps. */
export function stationMapsUrl(station: { lat: number; lon: number; name: string }, mapsApp: MapsApp = 'google'): string {
  const lat = +station.lat.toFixed(6), lon = +station.lon.toFixed(6)
  if (mapsApp === 'apple') return `https://maps.apple.com/?daddr=${lat},${lon}&dirflg=w&q=${encodeURIComponent(station.name)}`
  return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lon}&travelmode=walking`
}

/** Nearby routes card rows for the mobile UI: tap to expand balanced Watch/Unwatch + Stations CTAs. */
export function routesHtml(
  routes: NearbyRoute[],
  opts: { watchedLine: string | null; openRoute: string | null; stationCounts?: Record<string, number> },
): string {
  if (!routes.length) return '<li class="ev-empty-row">No active routes nearby.</li>'
  return routes.map((r) => {
    const watching = opts.watchedLine === r.name
    const open = opts.openRoute === r.name
    const count = opts.stationCounts?.[r.name] ?? 0
    const meta = [r.kind, r.active > 0 ? `${r.active} active` : 'scheduled', r.soonSec != null ? `in ${fmtEta(r.soonSec)}` : ''].filter(Boolean).join(' - ')
    const watchBtn = watching
      ? `<button type="button" class="station-btn-sec" data-unwatch-route>${EYE_ICON}<span>Unwatch</span></button>`
      : `<button type="button" class="station-btn-pri" data-watch-route="${esc(r.name)}">${EYE_ICON}<span>Watch</span></button>`
    const stationsBtn = `<button type="button" class="station-btn-sec" data-route-stations="${esc(r.name)}">${STATIONS_ICON}<span>Stations${count > 0 ? ` (${count})` : ''}</span></button>`
    const actions = open ? `<div class="station-actions">${watchBtn}${stationsBtn}</div>` : ''
    return `<li class="${open || watching ? 'picked' : ''}" data-route="${esc(r.name)}">`
      + `<div class="station-head"><div class="ev-row-body"><span class="ev-row-title"><b>${esc(r.name)}</b>${watching ? ' <span class="pin-badge">Watching</span>' : ''}</span>`
      + `<span class="ev-row-sub">${esc(meta)}</span></div>`
      + (count > 0 ? `<span class="dist">${count} ${count === 1 ? 'stop' : 'stops'}</span>` : '')
      + '</div>'
      + actions
      + '</li>'
  }).join('')
}

/** Nearby stations card rows for the mobile UI: name, distance, serving lines, and balanced Even CTA actions when expanded. */
export function stationsHtml(
  stations: NearbyStation[],
  unit: Unit,
  opts: { pinnedShort: string | null; openShort: string | null; pinnable: boolean; mapsApp?: MapsApp },
): string {
  if (!stations.length) return '<li class="ev-empty-row">No stations nearby.</li>'
  const mapsApp = opts.mapsApp ?? 'google'
  return stations.map((s) => {
    const pinned = opts.pinnedShort === s.short
    const open = opts.openShort === s.short
    const lines = s.lines.slice(0, 6).join(', ')
    const url = stationMapsUrl({ lat: s.lat, lon: s.lon, name: s.name }, mapsApp)
    const pinBtn = opts.pinnable
      ? (pinned
        ? `<button type="button" class="station-btn-sec" data-unpin-station aria-label="Center on me" title="Center on me">${CROSSHAIR_ICON}<span>Unpin</span></button>`
        : `<button type="button" class="station-btn-sec" data-pin-station="${esc(s.short)}">${CROSSHAIR_ICON}<span>Pin here</span></button>`)
      : ''
    const actions = open
      ? `<div class="station-actions">${pinBtn}<a class="station-btn-pri" href="${esc(url)}" target="_blank" rel="noopener noreferrer" data-nav-station>${NAV_ICON}<span>Walk</span></a></div>`
      : ''
    return `<li class="${open || pinned ? 'picked' : ''}" data-station="${esc(s.short)}">`
      + `<div class="station-head"><div class="ev-row-body"><span class="ev-row-title"><b>${esc(s.short)}</b>${pinned ? ' <span class="pin-badge">Pinned</span>' : ''}</span>`
      + `<span class="ev-row-sub">${esc(lines || s.name)}</span></div>`
      + `<span class="dist">${esc(spaced(s.d, unit))}</span></div>`
      + actions
      + '</li>'
  }).join('')
}
