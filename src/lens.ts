// lens — core's lens page (core/app.ts: a radar picture in two halves, and eight lines of words) as the boxes the
// glasses take, and its words set for the lens's own font. Pure.
//
// The page: 2 image boxes (the radar's upper and lower half, 288 × 144 each, the largest an image box may be) and 6 text
// boxes, of the 4 and 8 a page may hold:
//   cap    the whole lens, blank: it takes the ring's events, so that no box with words scrolls (the kit's way)
//   head   the place and the circle's radius                                core's line 1
//   sub    how many are near, or the picked ride's line and kind            core's line 2
//   list   four rows: the nearest rides, or four lines about the picked one core's lines 3 to 6
//   hint   "Dots = timetable + delay", "Tap: back to the list"              core's line 7
//   age    how old the answer is; "OLD: …" from three minutes               core's line 8
// The four rows are one box, not four: a change in any row is then one call to the glasses, not up to four a second.
//
// The words are core's. What changes here is their spacing: core pads its columns with spaces for a font in which every
// character is as wide as the next, and the lens's font is not such a font. So a row is put together again from the same
// words, each column padded to a width in pixels (the kit's width table, src/kit/textw.ts), and every line is held to
// nine tenths of its box, because that table is an estimate until the lens's font has been measured on the glasses.
import type { Page, Place } from '../core/app.ts'
import { fmtRange } from '../core/radar.ts'
import { fmtDist, rowText, shortStop, WIDTH } from '../core/words.ts'
import { textW } from './kit/textw.ts'
import type { PageSpec } from './kit/transport.ts'

export const ID = { cap: 1, top: 2, bottom: 3, head: 4, sub: 5, list: 6, hint: 7, age: 8 } as const
/** the radar picture: two image boxes, one above the other */
export const TOP = { id: ID.top, name: 'top', x: 0, y: 0, w: 288, h: 144 } as const
export const BOTTOM = { id: ID.bottom, name: 'bottom', x: 0, y: 144, w: 288, h: 144 } as const
/** the column of words beside it */
export const COL = { x: 296, w: 280 } as const
/** no line is wider than this, by the width table */
export const FIT_PX = Math.floor(COL.w * 0.9)
const BOXES = {
  head: { id: ID.head, y: 2, h: 30, colour: 4 },
  sub: { id: ID.sub, y: 34, h: 30, colour: 3 },
  list: { id: ID.list, y: 74, h: 116, colour: 4 },
  hint: { id: ID.hint, y: 206, h: 30, colour: 2 },
  age: { id: ID.age, y: 250, h: 30, colour: 3 },
} as const
export type LensText = Record<keyof typeof BOXES, string>
export const TEXT_BOXES = Object.keys(BOXES) as (keyof typeof BOXES)[]

/** The page's boxes for the given words. */
export function radarLayout(text: Record<string, string>): PageSpec {
  return [
    { kind: 'text', id: ID.cap, name: 'cap', x: 0, y: 0, w: 576, h: 288, content: ' ', colour: 0, capture: true },
    { kind: 'image', ...TOP },
    { kind: 'image', ...BOTTOM },
    ...TEXT_BOXES.map((name) => ({ kind: 'text' as const, id: BOXES[name].id, name, x: COL.x, y: BOXES[name].y, w: COL.w, h: BOXES[name].h, content: text[name] || ' ', colour: BOXES[name].colour })),
  ]
}

// ---------- words for the lens's font ----------

/** Plain ASCII: accents are dropped from their letters, and anything else the lens may not have becomes "?". */
export const plain = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7e\n]/g, '?')
/** The line cut at its end until it fits `px`. */
export function fitPx(s: string, px = FIT_PX): string {
  let out = plain(s).trimEnd()
  while (out && textW(out) > px) out = out.slice(0, -1)
  return out.trimEnd()
}
const SPACE = textW(' ')
/** The text followed by as many spaces as bring it nearest to `px` wide (at least one). */
export function padPx(s: string, px: number): string { return s + ' '.repeat(Math.max(1, Math.round((px - textW(s)) / SPACE))) }

/** where a row's second and third column begin, in pixels: after ">38AX" and after "1000m" */
const COLUMN = { dist: 66, stop: 130 } as const
/** One row of the list: the mark, the line, the distance, the next stop. The same words as core's rowText. */
export function lensRow(v: { name: string; d: number; to: { name: string } }, picked: boolean): string {
  const name = padPx(`${picked ? '>' : '  '}${plain(v.name.slice(0, 4))}`, COLUMN.dist)      // two spaces are as wide as ">"
  return fitPx(`${padPx(name + fmtDist(v.d), COLUMN.stop)}> ${shortStop(v.to.name)}`)
}
/** The head line: the place on the left, the circle's radius on the right. */
export function lensHead(place: string, radiusM: number): string {
  const r = fmtRange(radiusM).replace(' ', ''), room = FIT_PX - textW(r)
  return padPx(fitPx(place, room - SPACE), room) + r
}

/** The words of a core page, for the five boxes. `stuck`: words that take the hint line's place for a moment. */
export function lensText(p: Page, place: Place, stuck: string | null = null): LensText {
  const lines = p.texts.map((b) => b.text), middle = lines.slice(1, -2)
  // the rows core chose to show, found again by their text, so that the window over a long list stays core's own
  const rowOf = (text: string) => p.rows.find((v) => rowText(v, v === p.picked).slice(0, WIDTH) === text)
  const list = middle.slice(1).map((t) => { const v = rowOf(t); return v ? lensRow(v, v === p.picked) : fitPx(t) })
  return {
    head: lensHead(place.name, p.radiusM),
    sub: fitPx(middle[0] ?? ''),
    list: list.join('\n'),
    hint: fitPx(stuck ?? lines.at(-2) ?? ''),
    age: fitPx(lines.at(-1) ?? ''),
  }
}
/** The words when a source has nothing to draw: its own lines (src/source.ts), under the app's name. Every box has
 *  words, so a first screen made of them is never black. */
export function noteText(lines: string[], stuck: string | null = null): LensText {
  return {
    head: 'Ride Radar',
    sub: fitPx(lines[0] ?? 'Nothing to show yet'),
    list: lines.slice(1, 5).map((l) => fitPx(l)).join('\n'),
    hint: fitPx(stuck ?? 'Dots = timetable + delay'),
    age: 'Estimates, never GPS fixes',
  }
}
