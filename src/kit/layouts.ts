// layouts — two page layouts for the 576 × 288 lens, and the paging of wrapped text. An app may write its own layout the
// same way: a function from the texts to the boxes, with exactly one capture box and at most one image box (shell.ts).
// Both layouts keep the head line and the bottom line in the same place, so a change of layout moves only the middle.
import { wrapPx } from './textw.ts'
import type { PageSpec } from './transport.ts'

/** A line is 27 px high on the lens (Even's docs). */
export const LINE_PX = 27
const cap = { kind: 'text' as const, id: 1, name: 'cap', x: 0, y: 0, w: 576, h: 288, content: ' ', colour: 0, capture: true }   // a blank full-screen text takes the ring, so no visible box scrolls
const head = (t: string) => ({ kind: 'text' as const, id: 3, name: 'head', x: 8, y: 4, w: 560, h: 30, content: t, colour: 2 })
const line = (t: string) => ({ kind: 'text' as const, id: 5, name: 'line', x: 8, y: 256, w: 560, h: 30, content: t, colour: 1 })

/** A picture on the left (288 × 144, the largest an image box may be), a caption beside it. Texts: head, caption, line. */
export const SIDE = { id: { cap: 1, img: 2, head: 3, caption: 4, line: 5 }, img: { x: 4, y: 52, w: 288, h: 144 }, captionPx: 266, captionLines: 7 }
export const sideLayout = (t: Record<string, string>): PageSpec => [
  cap,
  { kind: 'image', id: SIDE.id.img, name: 'img', ...SIDE.img },
  head(t.head ?? ''),
  { kind: 'text', id: SIDE.id.caption, name: 'caption', x: 304, y: 44, w: SIDE.captionPx, h: 208, content: t.caption ?? '', colour: 4 },
  line(t.line ?? ''),
]

/** Text over the whole width, no picture: a list the app draws as rows, or a text to read. Texts: head, body, line. */
export const FULL = { id: { cap: 1, head: 3, body: 6, line: 5 }, bodyPx: 560, bodyLines: 7 }
export const textLayout = (t: Record<string, string>): PageSpec => [
  cap,
  head(t.head ?? ''),
  { kind: 'text', id: FULL.id.body, name: 'body', x: 8, y: 44, w: FULL.bodyPx, h: 208, content: t.body ?? '', colour: 4 },
  line(t.line ?? ''),
]

/** Blocks of lines (one block = one paragraph, one credit, one list item) into pages of at most `perPage` lines. A block
 *  that fits on one page is not split over two; a longer one runs on. */
export function pageLines(blocks: string[][], perPage: number): string[][] {
  const pages: string[][] = []
  let page: string[] = []
  for (const b of blocks) {
    if (page.length && b.length <= perPage && page.length + b.length > perPage) { pages.push(page); page = [] }
    for (const l of b) { if (page.length === perPage) { pages.push(page); page = [] } page.push(l) }
  }
  if (page.length) pages.push(page)
  return pages
}

/** A long text as pages for a box: measured (textw.ts), wrapped to `px`, then `perPage` lines to a page. Paragraphs are
 *  split at blank lines. `px` should stay about a tenth short of the box, because textw.ts is an estimate. */
export function pageText(text: string, px: number, perPage: number): string[] {
  const blocks = text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean).map((p, i, all) => [...wrapPx(p.replace(/\s*\n\s*/g, ' '), px), ...(i < all.length - 1 ? [''] : [])])
  return pageLines(blocks, perPage).map((p) => p.join('\n').replace(/\n+$/, ''))
}
