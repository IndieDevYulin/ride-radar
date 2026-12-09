// The words beside the radar. Every line fits one text container: one line, at most WIDTH characters, plain ASCII.

import { compass8 } from './geo.ts'
import { fmtRange, glyphOf, type Placed } from './radar.ts'

/** characters that fit the right-hand column (276 px at the lens's text size) */
export const WIDTH = 24

export const fit = (s: string, w = WIDTH): string => (s.length > w ? s.slice(0, w) : s)

/** "172m", "1.2km": short enough for a list row */
export function fmtDist(m: number): string {
  return m >= 1000 ? `${(m / 1000).toFixed(1)}km` : `${Math.round(m)}m`
}

/** "Powell St & Market St" → "Powell/Market": stop names are long and the column is narrow */
export function shortStop(name: string): string {
  return name
    .replace(/\b(St|Ave|Blvd|Street|Avenue|Rd|Dr)\b\.?/g, '')
    .replace(/ & | and /g, '/')
    .replace(/ BART/g, '')
    .replace(/Station/g, 'Stn')
    .replace(/\s+/g, ' ')
    .replace(/ ?\/ ?/g, '/')
    .trim()
}

/** How long until something happens: "now" under half a minute, then whole minutes. */
export function fmtEta(sec: number): string {
  if (sec < 30) return 'now'
  return `${Math.round(sec / 60)} min`
}

/** The list: one row per line and next stop, nearest first. Two buses of one line heading to the same stop read as one. */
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

/** " 38R  250m  > Market/Sto" or, for the picked row, ">38R  250m  > Market/Sto" */
export function rowText(v: Placed, picked = false): string {
  const name = v.name.slice(0, 4).padEnd(5)
  const to = shortStop(v.to.name)
  return fit(`${picked ? '>' : ' '}${name}${fmtDist(v.d).padEnd(6)}> ${to}`)
}

/** "POWELL & MARKET     500m": the place on the left, the radius on the right, written short so 19 characters of name fit */
export function headline(place: string, radiusM: number): string {
  const r = fmtRange(radiusM).replace(' ', '')
  const room = WIDTH - r.length - 1
  return `${place.toUpperCase().slice(0, room).padEnd(room)} ${r}`
}

/** "17 near you, estimated": says in the count line itself that the dots are not GPS fixes */
export function countLine(n: number): string {
  if (n === 0) return fit('Nothing moving near you')
  return fit(`${n} near you, estimated`)
}

/** The age of the answer. Past 3 minutes the line shouts, because by then the dots have drifted from the timetable. */
export function ageLine(source: string, ageSec: number): string {
  const a = Math.max(0, Math.round(ageSec))
  if (a >= 180) return fit(`OLD: ${source} ${Math.round(a / 60)} min`)
  if (a >= 90) return fit(`${source} - ${Math.round(a / 60)} min old`)
  return fit(`${source} - ${a} s old`)
}

const KIND: Record<string, string> = { dot: 'bus', square: 'tram', ring: 'train', diamond: 'ferry' }

/** What a tap on a dot shows: five lines about one vehicle. */
export function detailLines(v: Placed): string[] {
  const kind = v.mode === 'FUNICULAR' ? 'cable car' : KIND[glyphOf(v.mode)]!
  const late = Math.round(v.delaySec / 60)
  const timing = !v.live ? 'Timetable only, no live' : late >= 1 ? `${late} min late (live)` : late <= -1 ? `${-late} min early (live)` : 'On time (live)'
  const next = v.later[0]
  return [
    fit(`${v.name} - ${kind}${v.below ? ', below' : ''}`),
    fit(v.state === 'at stop' ? `At ${shortStop(v.from.name)}` : `> ${shortStop(v.to.name)} ${fmtEta(v.etaSec)}`),
    fit(v.state === 'at stop' ? `Leaves ${fmtEta(v.etaSec) === 'now' ? 'now' : 'in ' + fmtEta(v.etaSec)}` : next ? `then ${shortStop(next.name)}` : 'then: not in this answer'),
    fit(timing),
    fit(`Est. ${fmtDist(v.d)} ${compass8(v)} of you`),
  ]
}
