// The words beside the radar. Every line fits one text container: one line, at most WIDTH characters, plain ASCII.
// A line that has to be cut is cut by a test of fit (`fits`): here by its count of characters, on the lens by its width
// in pixels (src/lens.ts). Both cut the same way, so the lens may show more letters than these 24 characters, never others.

import type { Approach } from './approach.ts'
import { glyphOf, shortLabel, type Placed } from './radar.ts'
import { fmtDist, fmtRange, type Unit } from './units.ts'

export { fmtDist }

/** characters that fit the right-hand column (276 px at the lens's text size) */
export const WIDTH = 24
/** an answer this old is OLD: its dots have drifted from the timetable, and they stop moving (core/app.ts) */
export const OLD_SEC = 180

export type Fits = (s: string) => boolean
export const byChars = (w = WIDTH): Fits => (s) => s.length <= w

export const fit = (s: string, w = WIDTH): string => (s.length > w ? s.slice(0, w) : s)

/** "Powell St & Market St" → "Powell/Market": stop names are long and the column is narrow. A corner keeps its two
 *  streets and loses the landmark after them ("O'Farrell St & Powell St/Union Square" → "O'Farrell/Powell"): the cross
 *  street is what tells two stops on one street apart. */
export function shortStop(name: string): string {
  const corner = / & | and /.test(name) ? name.replace(/\s*\/.*$/, '') : name
  return corner
    .replace(/\b(St|Ave|Blvd|Street|Avenue|Rd|Dr)\b\.?/g, '')
    .replace(/ & | and /g, '/')
    .replace(/ BART/g, '')
    .replace(/^Metro /, '')
    .replace(/Station/g, 'Stn')
    .replace(/\s+/g, ' ')
    .replace(/ ?\/ ?/g, '/')
    .trim()
}

/** the fewest letters a cross street keeps when a stop name is cut */
const KEEP = 3
/** the direction of a platform or a stop at the end of its name ("Powell Stn/Outbound", "4th/Brannan Southbound"):
 *  the first thing a short name gives up, before any street */
const DIRECTION = /\s*\/?\s*\b(Outbound|Inbound|Northbound|Southbound|Eastbound|Westbound|Downtown|Downtn|Outbd|Inbd)$/i
/** A short stop name ("O'Farrell/Powell") cut until it fits. Every cut is marked with a period, so a cut street reads
 *  as shortened, never as a misspelt word ("Gear", "Po"). First a direction word at its end goes ("Powell
 *  Stn/Outbound" → "Powell Stn"). Then, in this order, the first that fits:
 *  1. the longer street alone (on a tie the first, the one the ride runs on), down to 3 letters: "Geary/Pow.";
 *  2. the other street alone, down to 3 letters;
 *  3. the first street, as far as one letter, the cross street whole ("Po./O'Farrell", "P./Market"), and only then
 *     the cross street too, which tells two stops on one street apart ("P./Leav.").
 *  A cut never ends in an apostrophe ("O./Van Ness"). A name without two streets is cut at its end, with a period. */
/** A stop's short name as a place to pin the radar to: no direction word ("Union Square/Market Stn Southbound" →
 *  "Union Square/Market Stn"), since both platforms of a station are one place to a rider. */
export const placeName = (name: string): string => { const s = shortStop(name), bare = s.replace(DIRECTION, '').trim(); return bare || s }
export function cutStop(s: string, fits: Fits): string {
  if (fits(s)) return s
  const bare = s.replace(DIRECTION, '').trim()
  if (bare && bare !== s) { if (fits(bare)) return bare; s = bare }
  const i = s.indexOf('/')
  if (i > 0) {
    const A = s.slice(0, i), B = s.slice(i + 1)
    const say = (a: number, b: number) => `${cut(A, a)}/${cut(B, b)}`
    const longer = A.length >= B.length ? 'a' : 'b'
    for (const which of [longer, longer === 'a' ? 'b' : 'a']) {                       // 1, then 2: one street alone
      const full = which === 'a' ? A.length : B.length
      for (let n = full - 1; n >= ALONE; n--) {
        const X = which === 'a' ? A : B, t = which === 'a' ? say(n, B.length) : say(A.length, n)
        const kept = X.slice(0, n)                                                   // never "Van." for Van Ness, never "O'F."
        if (!/[\s'’.\-–,/(]$/.test(kept) && kept.replace(/[^A-Za-z0-9]/g, '').length >= ALONE && fits(t)) return t
      }
    }
    let a = A.length, b = B.length                                                    // 3: the old order, marked
    for (;;) {
      if (a > 1) a--
      else if (b > KEEP) b--
      else break
      if (fits(say(a, b))) return say(a, b)
    }
    return say(a, b)
  }
  return cutEnd(s, fits)
}
/** the fewest letters a street keeps when it is the only one cut (and its cut may not end at a space or apostrophe) */
const ALONE = 3
/** the first n letters of a name, with a period when letters were left out */
const cut = (s: string, n: number): string => (n >= s.length ? s : `${s.slice(0, n).replace(/[\s'’.\-–,/(]+$/, '')}.`)
const cutEnd = (s: string, fits: Fits): string => {
  if (fits(s)) return s
  for (let n = s.length - 1; n > 1; n--) if (fits(cut(s, n))) return cut(s, n)
  return cut(s, 1)
}
/** one letter less, taken where cutStop takes it */
const shorter = (s: string): string => cutStop(s, (t) => t.length < s.length)

/** How long until something happens: "<1 min" under half a minute, then whole minutes. ("now" read as "it is there
 *  now" to a rider: it meant "within half a minute".) */
export function fmtEta(sec: number): string {
  if (sec < 30) return '<1 min'
  return `${Math.round(sec / 60)} min`
}

/** The list: one row per line and next stop, in the order given. Two buses of one line heading to the same stop read
 *  as one. */
export function listRows(placed: Placed[], n = 4): Placed[] {
  const seen = new Set<string>()
  const out: Placed[] = []
  for (const v of placed) {
    const key = `${v.name}|${v.to.name}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(v)
    if (out.length === n) break
  }
  return out
}

/** what a row is made of: a ride's line, its distance, whether it carries a live delay, its next stop */
export type Row = Pick<Placed, 'name' | 'd'> & { live?: boolean; to: { name: string } }
/** the mark of the picked row. Not ">": that is "heading to" in the same row */
export const PICK = '*'

/** A row's four parts: the pick mark, the line, how far (or "passed"), the next stop.
 *  How far: the distance, with "?" when the ride carries no live delay (its place is the timetable's alone); "passed"
 *  when the ride is going away from you (core/approach.ts). */
export function rowParts(v: Row, picked: boolean, unit: Unit, way: Approach | undefined): { mark: string; line: string; far: string; stop: string } {
  return {
    mark: picked ? PICK : ' ',
    line: shortLabel(v.name),
    far: way?.kind === 'passed' ? 'passed' : `${fmtDist(v.d, unit)}${v.live === false ? '?' : ''}`,
    stop: shortStop(v.to.name),
  }
}
/** " 38R  250m   > Market/Sto" or, for the picked row, "*38R  250m   > …"; in feet " 38R  820ft? > …"; a ride that
 *  has passed you " 9R   passed > Market/4th" */
export function rowText(v: Row, picked = false, unit: Unit = 'm', way?: Approach): string {
  const r = rowParts(v, picked, unit, way), head = `${r.mark}${r.line.padEnd(5)}${r.far.padEnd(7)}> `
  return fit(head + cutStop(r.stop, byChars(WIDTH - head.length)))
}

/** "POWELL & MARKET     500m": the place on the left, the radius on the right, written short so 19 characters of name fit */
export function headline(place: string, radiusM: number, unit: Unit = 'm'): string {
  const r = fmtRange(radiusM, unit).replace(' ', '')
  const room = WIDTH - r.length - 1
  return `${place.toUpperCase().slice(0, room).padEnd(room)} ${r}`
}

/** The count line: how many rows there are, and which of them the lens shows when they do not all fit ("1-5 of 12
 *  near you"): a sign that the list goes on. */
export function countLine(rows: number, from = 1, to = rows, who: Who = 'you'): string {
  const near = NEAR[who]
  if (rows === 0) return fit(`Nothing moving ${near}`)
  if (from <= 1 && to >= rows) return fit(`${rows} ${near}`)
  return fit(`${from}-${to} of ${rows} ${near}`)
}
/** Whom the radar is centred on: the wearer (the phone's position), or a place the wearer pinned on the phone page.
 *  The words that measure from the centre say which: "near you", "near pin". */
export type Who = 'you' | 'pin'
export const NEAR: Record<Who, string> = { you: 'near you', pin: 'near pin' }

/** The count line under a filter: "5 of 13 shown" (rides). When its rows do not all fit: "1-5 of 7 (filter)". A filter
 *  that hides everything says that it is the filter. */
export function shownLine(shown: number, inCircle: number, rows = shown, from = 1, to = rows, who: Who = 'you'): string {
  if (inCircle === 0) return countLine(0, 1, 0, who)
  if (shown === 0) return fit(`0 of ${inCircle} shown: filter`)
  if (from <= 1 && to >= rows) return fit(`${shown} of ${inCircle} shown`)
  return fit(`${from}-${to} of ${rows} (filter)`)
}
/** The list's lines when a filter hides every ride in the circle: the lens cannot change a filter, the phone can. */
export const HIDDEN_LINES = ['No ride passes the', 'filter set on the phone'] as const

/** "11:52am": a clock time as a rider reads it, in a place's own time zone (or the device's when none is named) */
export function clockOf(sec: number, zone?: string): string {
  const parts = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true, ...(zone ? { timeZone: zone } : {}) }).formatToParts(new Date(sec * 1000))
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? ''
  return `${part('hour')}:${part('minute')}${part('dayPeriod').toLowerCase()}`
}

/** The picture's lower left corner: blank (null) when live and fresh so the HUD stays uncluttered; shows the source and
 *  time for non-live data ("RECORDED 11:52am"), or how old it is once stale ("12:25pm, 4 min old"). The widest,
 *  "12:45pm, 59 min old", is 19 characters (113 pixels of the picture's font). */
export function cornerMark(source: string, answeredAt: number, ageSec: number, zone?: string): string | null {
  const at = clockOf(answeredAt, zone)
  if (ageSec >= OLD_SEC) return `${at}, ${Math.floor(ageSec / 60)} min old`
  return source === 'LIVE' ? null : `${source} ${at}`
}
/** "OLD DATA - 4 MIN": the phone page's words over its list while the answer is OLD (the lens says it in the corner) */
export function oldLine(ageSec: number): string {
  return fit(`OLD DATA - ${Math.floor(Math.max(0, ageSec) / 60)} MIN`)
}

const KIND: Record<string, string> = { dot: 'bus', square: 'tram', ring: 'train', diamond: 'ferry' }

/** Whose stop it is, first: "At your stop in 4 min", "At your stop now", "Passed you", "No stop near you yet". Around a
 *  pinned place the stop is the pin's: "At pin's stop in 4 min", "At pin's stop now", "Passed the pin", "No stop near
 *  pin yet". */
export function wayLine(way: Approach, who: Who = 'you'): string {
  const pin = who === 'pin'
  if (way.kind === 'coming') return `${pin ? "At pin's stop" : 'At your stop'} in ${fmtEta(way.inSec)}`
  if (way.kind === 'here') return pin ? "At pin's stop now" : 'At your stop now'
  if (way.kind === 'passed') return pin ? 'Passed the pin' : 'Passed you'
  return pin ? 'No stop near pin yet' : 'No stop near you yet'
}

/** The two streets of a stop at a corner, or null: "Market St & 4th St" → ["Market", "4th"] */
function streets(name: string): string[] | null {
  if (!/ & | and /.test(name)) return null
  return name.replace(/\s*\/.*$/, '').split(/ & | and /).map((p) => shortStop(p)).filter(Boolean)
}
/** a stop's name as a place on the way: no landmark, no "Stn" ("Metro Powell Station/Outbound" → "Powell") */
const placeOf = (name: string): string => shortStop(name.replace(/\s*\/.*$/, '')).replace(/ Stn$/, '')

/** Where a ride is, in street words, from the two stops it is between: "on Market, Powell > 4th" when the two stops
 *  share a street, else "O'Farrell/Powell > Geary/Powell", cut to fit. (Not "NE of you": the glasses have no compass.) */
export function streetWords(from: { name: string }, to: { name: string }, fits: Fits = byChars()): string {
  const a = streets(from.name), b = streets(to.name), low = (s: string) => s.toLowerCase()
  const common = a && b ? a.find((x) => b.some((y) => low(y) === low(x))) : undefined
  if (common && a && b) {
    // the street it runs on goes down to three letters first (a rider knows it from a few), and only then the cross
    // streets, the longer first; each marked with a period once cut
    const X = a.find((s) => low(s) !== low(common)) ?? placeOf(from.name), Y = b.find((s) => low(s) !== low(common)) ?? placeOf(to.name)
    let on = common.length, x = X.length, y = Y.length
    const say = () => `on ${cut(common, on)}, ${cut(X, x)} > ${cut(Y, y)}`                 // every cut marked: "on Mar.", never "on Mar"
    while (!fits(say())) {
      if (on > KEEP) on--
      else if (x > KEEP && cut(X, x).length >= cut(Y, y).length) x--
      else if (y > KEEP) y--
      else if (x > KEEP) x--
      else break
    }
    return cutEnd(say(), fits)
  }
  let x = placeOf(from.name), y = placeOf(to.name)
  const say = () => `${x} > ${y}`
  while (!fits(say()) && (x.length > KEEP || y.length > KEEP)) { if ((x.length >= y.length && x.length > KEEP) || y.length <= KEEP) x = shorter(x); else y = shorter(y) }
  return cutEnd(say(), fits)
}

/** What a ride's detail shows: five lines. Whose stop it is comes first, then times first.
 *    1  "38R - bus", "N - tram, underground"
 *    2  "At your stop in 4 min", "At your stop now", "Passed you", "No stop near you yet"
 *    3  the next stop, time first: "1 min > O'Farrell/Grant"; waiting at a stop: "Leaves in 1 min"
 *    4  "2 min late (live)", "On time (live)", "Scheduled, not tracked"
 *    5  where it is, in street words: "on Market, Powell > 4th", "at Geary/Leavenworth" */
export function detailLines(v: Placed, way: Approach = { kind: 'far' }, fits: Fits = byChars(), who: Who = 'you'): string[] {
  const kind = v.mode === 'FUNICULAR' ? 'cable car' : KIND[glyphOf(v.mode)]!
  const late = Math.round(v.delaySec / 60)
  const timing = !v.live ? 'Scheduled, not tracked' : late >= 1 ? `${late} min late` : late <= -1 ? `${-late} min early` : 'On time'
  const named = (name: string) => `${name} - ${kind}${v.below ? ', underground' : ''}`
  const first = fits(named(v.name)) ? named(v.name) : named(shortLabel(v.name))
  const standing = v.frac === 1 ? v.to : v.from
  const head = `${fmtEta(v.etaSec)} > `
  const next = v.state !== 'at stop' ? head + cutStop(shortStop(v.to.name), (s) => fits(head + s))
    : v.frac === 1 ? 'The answer ends here' : `Leaves in ${fmtEta(v.etaSec)}`
  const where = v.state === 'at stop' ? `at ${cutStop(shortStop(standing.name), (s) => fits(`at ${s}`))}` : streetWords(v.from, v.to, fits)
  return [first, wayLine(way, who), next, timing, where].map((s) => cutEnd(s, fits))
}
