// A filter: show only some of the rides. The ring cannot set one (the lens has no room for its controls), a phone can,
// and the lens then obeys it: a rider who waits for the 38 wants only the 38 in the glance.
//
// A filter is a set of kinds (bus, tram, train, ferry: the four shapes of the radar) and a set of lines ("38", "38R").
// A ride passes when its kind is in the first set, or that set is empty, AND its line is in the second, or that is empty.
// Both empty is no filter. The circle's radius is never chosen by the filter: it stays the circle of everything near, so
// that a filter says "5 of 13 shown" and a filter that hides everything never looks like an empty street.
import { glyphOf, type Placed } from './radar.ts'

export type Kind = 'bus' | 'tram' | 'train' | 'ferry'
export const KINDS: readonly Kind[] = ['bus', 'tram', 'train', 'ferry']
const BY_GLYPH = { dot: 'bus', square: 'tram', ring: 'train', diamond: 'ferry' } as const
/** The kind a vehicle is drawn as: a cable car is a tram (a square), a subway a train (a ring). */
export const kindOf = (mode: string): Kind => BY_GLYPH[glyphOf(mode)]

export interface Filter { kinds: Kind[]; lines: string[] }

/** The filter in its one form: kinds in the order of KINDS, lines in the order given, nothing twice. Null when it filters nothing. */
export function cleanFilter(f: Filter | null | undefined): Filter | null {
  if (!f) return null
  const kinds = KINDS.filter(k => f.kinds.includes(k)), lines = [...new Set(f.lines)]
  return kinds.length || lines.length ? { kinds, lines } : null
}
/** Does this ride pass? Every ride passes no filter. */
export function passes(v: { mode: string; name: string }, f: Filter | null | undefined): boolean {
  if (!f) return true
  return (f.kinds.length === 0 || f.kinds.includes(kindOf(v.mode))) && (f.lines.length === 0 || f.lines.includes(v.name))
}
/** A kind chip is touched. The lines are let go: a line chosen under one kind may not be of the other. */
export function toggleKind(f: Filter | null | undefined, kind: Kind): Filter | null {
  const kinds = f?.kinds ?? []
  return cleanFilter({ kinds: kinds.includes(kind) ? kinds.filter(k => k !== kind) : [...kinds, kind], lines: [] })
}
/** A line chip is touched. */
export function toggleLine(f: Filter | null | undefined, line: string): Filter | null {
  const lines = f?.lines ?? []
  return cleanFilter({ kinds: f?.kinds ?? [], lines: lines.includes(line) ? lines.filter(l => l !== line) : [...lines, line] })
}

export interface Chips {
  kinds: { kind: Kind; n: number; on: boolean }[]
  lines: { line: string; n: number; on: boolean }[]
}
/** The chips to offer for the vehicles inside the circle (nearest first): each kind that is there, then each line among
 *  the rides of the chosen kinds, nearest first. A chip that is on is always offered, also when its rides have left,
 *  so that it can be turned off. `n`: how many rides it stands for now. */
export function chipsFor(inCircle: Placed[], f: Filter | null | undefined): Chips {
  const kinds = KINDS.map(kind => ({ kind, n: inCircle.filter(v => kindOf(v.mode) === kind).length, on: !!f?.kinds.includes(kind) })).filter(c => c.n > 0 || c.on)
  const ofKind = inCircle.filter(v => !f || f.kinds.length === 0 || f.kinds.includes(kindOf(v.mode)))
  const names = [...new Set([...ofKind.map(v => v.name), ...(f?.lines ?? [])])]
  return { kinds, lines: names.map(line => ({ line, n: ofKind.filter(v => v.name === line).length, on: !!f?.lines.includes(line) })) }
}
