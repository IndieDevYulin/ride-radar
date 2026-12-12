// lens — core's lens page (core/app.ts: a radar picture in two halves, and eight lines of words) as the boxes the
// glasses take, and its words set for the lens's own font. Pure.
//
// The page: 2 image boxes (the radar's upper and lower half, 288 × 144 each, the largest an image box may be) and 5 text
// boxes, of the 4 and 8 a page may hold. From the top of the column of words:
//   cap    the whole lens, blank: it takes the ring's events, so that no box with words scrolls (the kit's way)
//   head   the place and the circle's radius                                          core's line 1
//   list   five rows: the rides coming to a stop near you first; or the picked ride's
//          line and kind, whose stop, its next stop and how late it is: the
//          brightest box                                                              core's lines 3 to 7, or 2 to 5
//   sub    the line under the list: which rows are in view ("1-5 of 12 near you"); or
//          where the picked ride is, in street words. Also where a ring press that
//          could change nothing is answered                                           core's line 2, or 6
//   hint   the legend: "Dots: estimates, not GPS", "Tap: back to the list"            core's line 8, or 7
// From 0.4.0 there is no age line under them (it was "LIVE as of 5:45am"), and no OLD DATA row in the list: the clock
// time of the answer, and how old it is once it is OLD, stand in the radar picture's lower left corner (src/run.ts,
// core/words.ts cornerMark), so the list has a fifth row.
// The rows are one box, not five: a change in any row is then one call to the glasses, not up to five a second.
//
// HOW BRIGHT (BRIGHT below; the whole plan, with the picture's levels, is in README, "Brightness"). A text box has one
// brightness, 0 (dark) to 4 (full), for all of its lines, fixed when the page is built. So what must differ in
// brightness must be in different boxes, and a box must hold the same kind of thing in every view: that is why the
// count line stands under the list (0.1.0 had it above). In a ride's detail the box above the list would have held
// the ride's own name, the brightest thing on the page, in the box that is dim for the count.
//
// The words are core's. What changes here is their spacing: core pads its columns with spaces for a font in which every
// character is as wide as the next, and the lens's font is not such a font. So a row is put together again from the same
// words, each column padded to a width in pixels (the kit's width table, src/kit/textw.ts), and every line is held to
// nine tenths of its box, because that table is an estimate until the lens's font has been measured on the glasses.
import type { Approach } from '../core/approach.ts'
import { LEGEND, type Page, type Place } from '../core/app.ts'
import type { NearbyRoute, NearbyStation } from '../core/nearby.ts'
import { fmtDist, fmtRange, LADDERS, type Unit } from '../core/units.ts'
import { cutStop, detailLines, fmtEta, rowParts, rowText, type Fits, type Row } from '../core/words.ts'
import { textW } from './kit/textw.ts'
import type { PageSpec } from './kit/transport.ts'
import { LAYER_KEYS, radiusChoices, type LayerKey, type Layers, type ModalKind } from './app.ts'

export const ID = { cap: 1, top: 2, bottom: 3, head: 4, sub: 5, list: 6, hint: 7 } as const
/** the radar picture: two image boxes, one above the other */
export const TOP = { id: ID.top, name: 'top', x: 0, y: 0, w: 288, h: 144 } as const
export const BOTTOM = { id: ID.bottom, name: 'bottom', x: 0, y: 144, w: 288, h: 144 } as const
/** the column of words beside the radar */
export const COL = { x: 296, w: 280 } as const
/** no line is wider than this, by the width table */
export const FIT_PX = Math.floor(COL.w * 0.9)
/** full-width modal overlay (540 x 256, centered on 576 x 288) */
export const MODAL = { x: 18, y: 16, w: 540, h: 256, fitPx: 496 } as const
/** How bright each box of words is drawn, 0 (dark) to 4 (full). */
export const BRIGHT = { rides: 4, place: 3, frame: 2, legend: 1 } as const
/** where each box of words stands. A line of the lens is 27 px high: five rows take 135 px of its 140 */
const BOXES = {
  head: { id: ID.head, y: 2, h: 30, colour: BRIGHT.place },
  list: { id: ID.list, y: 40, h: 140, colour: BRIGHT.rides },
  sub: { id: ID.sub, y: 190, h: 30, colour: BRIGHT.frame },
  hint: { id: ID.hint, y: 236, h: 30, colour: BRIGHT.legend },
} as const
export type LensText = Record<keyof typeof BOXES, string>
export const TEXT_BOXES = Object.keys(BOXES) as (keyof typeof BOXES)[]
/** each box of words with its place and its brightness, for whoever draws a preview of the lens */
export const LENS_BOXES = TEXT_BOXES.map((name) => ({ name, x: COL.x, w: COL.w, ...BOXES[name] }))

/** Borderless, high-density radar layout (cap captures ring events so text boxes never scroll or rebuild). */
export function radarLayout(text: Record<string, string>): PageSpec {
  return [
    { kind: 'text', id: ID.cap, name: 'cap', x: 0, y: 0, w: 576, h: 288, content: ' ', colour: 0, capture: true },
    { kind: 'image', ...TOP },
    { kind: 'image', ...BOTTOM },
    ...TEXT_BOXES.map((name) => ({ kind: 'text' as const, id: BOXES[name].id, name, x: COL.x, y: BOXES[name].y, w: COL.w, h: BOXES[name].h, content: text[name] || ' ', colour: BOXES[name].colour })),
  ]
}

/** Full-width bordered modal overlay (540 x 268 centered on 576 x 288) with native ListBox selection border. */
export function modalLayout(text: Record<string, string>, list?: string[]): PageSpec {
  const items = list && list.length > 0 ? list.slice(0, 20) : ['Nothing available']
  return [
    { kind: 'text', id: ID.head, name: 'head', x: MODAL.x, y: 10, w: MODAL.w, h: 36, content: text.head || ' ', colour: BRIGHT.place, borderWidth: 1, borderColor: 2, borderRadius: 6, paddingLength: 3 },
    { kind: 'list', id: ID.list, name: 'list', x: MODAL.x, y: 50, w: MODAL.w, h: 196, items, itemWidth: MODAL.w - 16, selectBorder: true, capture: true, borderWidth: 1, borderColor: 1, borderRadius: 6, paddingLength: 4 },
    { kind: 'text', id: ID.hint, name: 'hint', x: MODAL.x, y: 252, w: MODAL.w, h: 30, content: text.hint || ' ', colour: BRIGHT.frame, paddingLength: 0 },
  ]
}

/** Full-width detail view (Route detail / Station detail): bordered header, 3-line info block, and native ListBox CTAs. */
export function detailLayout(text: Record<string, string>, list?: string[]): PageSpec {
  const items = list && list.length > 0 ? list.slice(0, 20) : ['Back']
  return [
    { kind: 'text', id: ID.head, name: 'head', x: MODAL.x, y: 10, w: MODAL.w, h: 36, content: text.head || ' ', colour: BRIGHT.place, borderWidth: 1, borderColor: 2, borderRadius: 6, paddingLength: 3 },
    { kind: 'text', id: ID.sub, name: 'sub', x: MODAL.x, y: 50, w: MODAL.w, h: 92, content: text.sub || ' ', colour: BRIGHT.rides, paddingLength: 2 },
    { kind: 'list', id: ID.list, name: 'list', x: MODAL.x, y: 146, w: MODAL.w, h: 100, items, itemWidth: MODAL.w - 16, selectBorder: true, capture: true, borderWidth: 1, borderColor: 1, borderRadius: 6, paddingLength: 4 },
    { kind: 'text', id: ID.hint, name: 'hint', x: MODAL.x, y: 252, w: MODAL.w, h: 30, content: text.hint || ' ', colour: BRIGHT.frame, paddingLength: 0 },
  ]
}

// ---------- words for the lens's font ----------

/** Plain ASCII: accents are dropped from their letters, and anything else the lens may not have becomes "?". */
export const plain = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7e\n]/g, '?')
/** a line fits the lens when it is no wider than `px` by the width table */
export const fitsPx = (px = FIT_PX): Fits => (s) => textW(plain(s)) <= px
/** The line cut at its end until it fits `px`. */
export function fitPx(s: string, px = FIT_PX): string {
  let out = plain(s).trimEnd()
  while (out && textW(out) > px) out = out.slice(0, -1)
  return out.trimEnd()
}
const SPACE = textW(' ')
/** The text followed by as many spaces as bring it nearest to `px` wide (at least one). */
export function padPx(s: string, px: number): string { return s + ' '.repeat(Math.max(1, Math.round((px - textW(s)) / SPACE))) }

/** where a row's second and third column begin, in pixels: after "*38R" and the like (a wider name of four letters
 *  pushes its own row's columns a little to the right), and after the widest "how far" ("passed", "0.3mi?"; "1.2km?"
 *  is 2.5 px wider) */
const COLUMN = { dist: 60, stop: 128 } as const
/** One row of the list: ">" for active pick (or two spaces), the line, how far (or "passed"), the next stop. */
export function lensRow(v: Row, picked: boolean, unit: Unit = 'm', way?: Approach): string {
  const r = rowParts(v, picked, unit, way)
  const name = padPx(`${picked ? '>' : '  '}${plain(r.line)}`, COLUMN.dist)
  const head = `${padPx(name + r.far, COLUMN.stop)}> `
  return fitPx(head + cutStop(plain(r.stop), (t) => textW(head + t) <= FIT_PX))
}
/** a padded column ends within half a space of its mark, so a line of columns may pass FIT_PX by this much */
const SLACK = SPACE / 2
/** The head line: the place name, plus an optional WATCH <line> badge on the right (the radius is already on the outer rim). */
export function lensHead(place: string, watched: string | null = null): string {
  if (!watched) {
    const fits = (t: string) => textW(t) <= FIT_PX
    const name = fits(place) ? place : place.startsWith('Near ') ? `Near ${cutStop(place.slice(5), (t) => fits(`Near ${t}`))}` : place
    return fitPx(name, FIT_PX)
  }
  const badge = `WATCH ${plain(watched)}`, room = FIT_PX - textW(badge), fits = (t: string) => textW(t) <= room - SPACE + SLACK
  const name = fits(place) ? place : place.startsWith('Near ') ? `Near ${cutStop(place.slice(5), (t) => fits(`Near ${t}`))}` : place
  return padPx(fitPx(name, room - SPACE + SLACK), room) + badge
}

/** The line under the list when no ride at all is inside the widest circle: how far was looked ("No rides within 4 mi"),
 *  in place of core's "Nothing moving near you". A filter that hides every ride keeps core's own words. */
export const noRidesLine = (radiusM: number, unit: Unit): string => `No rides within ${fmtRange(radiusM, unit)}`

/** The words of a core page, for the right-hand panel. */
export function lensText(p: Page, place: Place, stuck: string | null = null, note?: string, rideCta = 0): LensText {
  const lines = p.texts.map((b) => b.text), middle = lines.slice(1, -1)
  const watched = p.filter?.lines.length === 1 ? p.filter.lines[0]! : null
  let list: string[], under: string | undefined, hint = note ?? (lines.at(-1) ?? '')
  if (p.view === 'detail' && p.picked) {
    const d = detailLines(p.picked, p.ways[p.picked.tripId], fitsPx(), place.pinned ? 'pin' : 'you')
    list = d.slice(0, 4).map((t) => fitPx(t)); under = d[4]
    if (!note) {
      const action = watched === p.picked.name ? 'Stop watching' : `Watch ${plain(p.picked.name)}`
      hint = rideCta === 0 ? `> ${action}   Back` : `  ${action}  > Back`
    }
  } else {
    // the count, then the rows core chose to show, found again by their text, so that the window over a long list stays core's own
    const rows = new Map(p.onLens.map((v) => [rowText(v, v === p.picked, p.unit, p.ways[v.tripId]), v]))
    list = middle.slice(1).map((t) => { const v = rows.get(t); return v ? lensRow(v, v === p.picked, p.unit, p.ways[v.tripId]) : fitPx(t) })
    under = p.inCircle.length === 0 ? noRidesLine(p.radiusM, p.unit) : middle[0]
  }
  return {
    head: lensHead(place.name, watched),
    list: list.join('\n'),
    sub: fitPx(stuck ?? under ?? ''),
    hint: fitPx(hint),
  }
}

/** 5-row sliding window indices around `cursor` in a list of length `total`. */
function windowOf(total: number, cursor: number): { start: number; end: number; cur: number } {
  if (total <= 0) return { start: 0, end: 0, cur: 0 }
  const cur = ((cursor % total) + total) % total
  const start = Math.max(0, Math.min(cur - 2, total - 5))
  return { start, end: Math.min(total, start + 5), cur }
}

/** Borderless split-pane Routes list view (radar left + 5-row ">" routes list right). */
export function routesListText(routes: NearbyRoute[], cursor: number, watched: string | null, stuck: string | null = null, note?: string): LensText {
  if (routes.length === 0) {
    return { head: lensHead('Routes', watched), list: 'No active routes', sub: fitPx(stuck ?? '0 routes nearby'), hint: fitPx(note ?? '2x: back to rides') }
  }
  const { start, end, cur } = windowOf(routes.length, cursor)
  const rows = routes.slice(start, end).map((r, idx) => {
    const active = start + idx === cur
    const name = padPx(`${active ? '>' : '  '}${plain(r.name)}`, 68)
    const count = r.active > 0 ? `${r.active} active` : 'sched'
    const eta = r.soonSec != null ? ` ${fmtEta(r.soonSec)}` : ''
    const tag = watched === r.name ? ' [W]' : ''
    return fitPx(`${name}${count}${eta}${tag}`)
  })
  return {
    head: lensHead('Routes', watched),
    list: rows.join('\n'),
    sub: fitPx(stuck ?? `${start + 1}-${end} of ${routes.length} routes`),
    hint: fitPx(note ?? 'Tap: open'),
  }
}

/** Borderless split-pane Stations list view (radar left + 5-row ">" stations list right). */
export function stationsListText(
  stations: NearbyStation[],
  cursor: number,
  unit: Unit,
  pinnedName: string | null,
  lineFilter: string | null,
  stuck: string | null = null,
  note?: string,
): LensText {
  const title = lineFilter ? `${plain(lineFilter)} stations` : 'Stations'
  if (stations.length === 0) {
    return { head: fitPx(title), list: 'No stops nearby', sub: fitPx(stuck ?? '0 stations'), hint: fitPx(note ?? (lineFilter ? '2x: all stations' : '2x: back to rides')) }
  }
  const { start, end, cur } = windowOf(stations.length, cursor)
  const rows = stations.slice(start, end).map((s, idx) => {
    const active = start + idx === cur
    const distStr = fmtDist(s.d, unit)
    const pinTag = pinnedName === s.short ? '*' : ''
    const right = `${distStr}${pinTag}`
    const col = FIT_PX - textW(right) - SPACE
    const prefix = active ? '>' : '  '
    const label = cutStop(plain(s.short), (t) => textW(prefix + t) <= col - SPACE)
    return `${padPx(prefix + label, col)}${right}`
  })
  return {
    head: fitPx(title),
    list: rows.join('\n'),
    sub: fitPx(stuck ?? `${start + 1}-${end} of ${stations.length}${lineFilter ? ` on ${plain(lineFilter)}` : ' stations'}`),
    hint: fitPx(note ?? (lineFilter ? 'Tap: open  2x: all' : 'Tap: open')),
  }
}

export interface DetailContent { head: string; info: string; items: string[]; hint: string }

/** Full-width Route detail view content (mirrors mobile Watch/Unwatch + Stations CTAs). */
export function routeDetailContent(route: NearbyRoute | undefined, name: string, stopCount: number, watching: boolean): DetailContent {
  const kind = route?.kind ?? 'Transit'
  const active = route && route.active > 0 ? `${route.active} active` : 'Scheduled only'
  const eta = route?.soonSec != null ? ` - next in ${fmtEta(route.soonSec)}` : ''
  const lines = [
    fitPx(`${kind} - ${active}${eta}`, MODAL.fitPx),
    fitPx(`${stopCount} nearby ${stopCount === 1 ? 'stop' : 'stops'} in circle`, MODAL.fitPx),
    fitPx(watching ? 'Status: Watching on radar' : 'Status: Showing all routes', MODAL.fitPx),
  ]
  return {
    head: fitPx(`Route ${plain(name)}${watching ? ' (Watching)' : ''}`, MODAL.fitPx),
    info: lines.join('\n'),
    items: [
      fitPx(watching ? 'Stop watching' : `Watch ${plain(name)}`, MODAL.fitPx),
      fitPx(`Nearby stations (${stopCount})`, MODAL.fitPx),
    ],
    hint: 'Tap: select   2x: back',
  }
}

/** Full-width Station detail view content (mirrors mobile Pin/Unpin + Walk on phone CTAs). */
export function stationDetailContent(station: NearbyStation | undefined, shortName: string, unit: Unit, pinned: boolean, notice?: string): DetailContent {
  const full = station ? plain(station.name) : plain(shortName)
  const distLine = station ? `${fmtDist(station.d, unit)} away${pinned ? ' - Pinned' : ''}` : pinned ? 'Pinned' : 'Nearby stop'
  const serving = station && station.lines.length ? `Lines: ${station.lines.slice(0, 8).map(plain).join(', ')}` : 'Lines: none active'
  return {
    head: fitPx(plain(shortName), MODAL.fitPx),
    info: [fitPx(full, MODAL.fitPx), fitPx(distLine, MODAL.fitPx), fitPx(serving, MODAL.fitPx)].join('\n'),
    items: [
      pinned ? 'Center on me (unpin)' : 'Pin radar here',
      'Walk on phone',
    ],
    hint: fitPx(notice ? `${notice}   2x: back` : 'Tap: select   2x: back', MODAL.fitPx),
  }
}

const LAYER_NAMES: Record<LayerKey, string> = { vehicles: 'Vehicles', stops: 'Stops', routes: 'Routes' }
export interface ModalContent { head: string; items: string[]; hint: string }
/** Full-width modal content for Radius and Layers modals. */
export function modalContent(
  kind: ModalKind,
  opts: {
    unit: Unit
    circle: number | null
    layers: Layers
  },
): ModalContent {
  if (kind === 'radius') {
    const choices = radiusChoices(opts.circle)
    const items = choices.map((c, i) => fitPx(`${c == null ? 'Auto' : fmtRange(LADDERS[opts.unit][c]!, opts.unit)}${i === 0 ? ' (current)' : ''}`, MODAL.fitPx))
    return { head: 'Radius', items, hint: 'Tap: set   2x: cancel' }
  }
  const items = LAYER_KEYS.map((k) => fitPx(`${LAYER_NAMES[k]}: ${opts.layers[k] ? 'ON' : 'OFF'}`, MODAL.fitPx))
  return { head: 'Layers', items, hint: 'Tap: toggle   2x: done' }
}
/** The words when a source has nothing to draw: its own lines (src/source.ts), under the app's name. Every box has
 *  words, so a first screen made of them is never black. */
export function noteText(lines: string[], stuck: string | null = null): LensText {
  return {
    head: 'Ride Radar',
    list: (lines.length ? lines.slice(0, 5) : ['Nothing to show yet']).map((l) => fitPx(l)).join('\n'),
    sub: fitPx(stuck ?? 'No rides to show yet'),
    hint: LEGEND,
  }
}
