// paint — the radar's shapes (core/radar.ts, Scene) as 288 × 288 pixels in the 16 brightness levels of the lens.
// Pure: no canvas, no DOM, the same pixels on every machine, so a test can hold a picture to its bytes and to its size.
// The web demo paints the same shapes on a browser canvas (demo/main.ts); this file is what the glasses app sends.
//
// How a shape is drawn: a pixel belongs to a shape when at least half of it lies inside, and then takes the shape's level
// whole. No in-between levels at an edge. Two reasons: the lens draws its own text that way, and a picture with smooth
// edges is half as large again once encoded (measured on the recording: an upper half at Powell and Market is about
// 2.4 KB smooth and 1.6 KB crisp), which is time on the radio. A shape drawn at level 0 erases what is under it.
import type { Scene } from '../core/radar.ts'
import { ADVANCE, GLYPH_H, glyph, textWidth } from './font.ts'

export const LEVELS = 16
/** Brightness of each part, 0 to 15. The vehicles are brightest; what only helps to read them is dimmer. */
export const LEVEL = { track: 4, ring: 8, halfRing: 5, north: 12, scale: 9, est: 9, mark: 11, you: 15, stop: 12, live: 15, timetable: 12, label: 12, labelPicked: 15, pickRing: 15 } as const

export class Picture {
  readonly w: number
  readonly h: number
  private readonly px: Uint8Array
  constructor(w: number, h: number) { this.w = w; this.h = h; this.px = new Uint8Array(w * h) }

  private mix(x: number, y: number, level: number, share: number): void {
    if (share < 0.5 || x < 0 || y < 0 || x >= this.w || y >= this.h) return
    this.px[y * this.w + x] = level
  }
  /** Every pixel of the box is asked for its share of the shape (0 to 1), by its centre. */
  private each(x0: number, y0: number, x1: number, y1: number, level: number, share: (x: number, y: number) => number): void {
    const ax = Math.max(0, Math.floor(x0)), bx = Math.min(this.w - 1, Math.ceil(x1)), ay = Math.max(0, Math.floor(y0)), by = Math.min(this.h - 1, Math.ceil(y1))
    for (let y = ay; y <= by; y++) for (let x = ax; x <= bx; x++) this.mix(x, y, level, share(x + 0.5, y + 0.5))
  }

  /** A filled circle. */
  disc(cx: number, cy: number, r: number, level: number): void {
    this.each(cx - r - 1, cy - r - 1, cx + r + 1, cy + r + 1, level, (x, y) => r - Math.hypot(x - cx, y - cy) + 0.5)
  }
  /** A circle line, `width` wide. `dash` = [on, off] in pixels along the line. */
  circle(cx: number, cy: number, r: number, width: number, level: number, dash?: [number, number]): void {
    this.each(cx - r - width, cy - r - width, cx + r + width, cy + r + width, level, (x, y) => {
      const d = Math.hypot(x - cx, y - cy)
      if (dash) { const along = (Math.atan2(y - cy, x - cx) + Math.PI) * r; if (along % (dash[0] + dash[1]) >= dash[0]) return 0 }
      return width / 2 - Math.abs(d - r) + 0.5
    })
  }
  /** A straight line, `width` wide, with round ends. `clip`: only inside this circle. */
  line(x0: number, y0: number, x1: number, y1: number, width: number, level: number, clip?: { cx: number; cy: number; r: number }): void {
    const dx = x1 - x0, dy = y1 - y0, len2 = dx * dx + dy * dy, m = width / 2 + 1
    this.each(Math.min(x0, x1) - m, Math.min(y0, y1) - m, Math.max(x0, x1) + m, Math.max(y0, y1) + m, level, (x, y) => {
      if (clip && Math.hypot(x - clip.cx, y - clip.cy) > clip.r) return 0
      const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / len2)) : 0
      return width / 2 - Math.hypot(x - (x0 + dx * t), y - (y0 + dy * t)) + 0.5
    })
  }
  /** A filled rectangle with its sides along the pixel grid. */
  rect(x: number, y: number, w: number, h: number, level: number): void {
    this.each(x - 1, y - 1, x + w + 1, y + h + 1, level, (px, py) => {
      const sx = Math.min(px + 0.5, x + w) - Math.max(px - 0.5, x), sy = Math.min(py + 0.5, y + h) - Math.max(py - 0.5, y)
      return sx > 0 && sy > 0 ? sx * sy : 0
    })
  }
  /** A filled diamond: the points `r` left, right, above and below the centre. */
  diamond(cx: number, cy: number, r: number, level: number): void {
    this.each(cx - r - 1, cy - r - 1, cx + r + 1, cy + r + 1, level, (x, y) => (r - Math.abs(x - cx) - Math.abs(y - cy)) / Math.SQRT2 + 0.5)
  }
  /** Text in the 5 × 7 face, on a black ground one pixel wider than the letters. (x, y) is the left, middle or right end
   *  of the line's mid-height, by `align`. Returns the box it covered. */
  text(s: string, x: number, y: number, level: number, align: 'left' | 'center' | 'right' = 'left'): { x: number; y: number; w: number; h: number } {
    const w = textWidth(s), left = Math.round(align === 'left' ? x : align === 'right' ? x - w : x - w / 2), top = Math.round(y - GLYPH_H / 2)
    for (let py = top - 1; py <= top + GLYPH_H; py++) for (let px = left - 1; px <= left + w; px++) this.mix(px, py, 0, 1)
    ;[...s].forEach((ch, k) => glyph(ch).forEach((bits, c) => { for (let r = 0; r < GLYPH_H; r++) if (bits & (1 << r)) this.mix(left + k * ADVANCE + c, top + r, level, 1) }))
    return { x: left - 1, y: top - 1, w: w + 2, h: GLYPH_H + 2 }
  }
  /** The picture as one byte a pixel, each 0 to 15, row by row. */
  levels(): Uint8Array { return this.px.slice() }
}

/** Where the half-way ring's range is written: on that ring, at the bottom when nothing is there, else at the first of
 *  six other places on the ring that no vehicle and no vehicle's label covers. (A label under a dot read "500 19".) */
export function scaleSpot(s: Scene): { x: number; y: number } {
  const w = textWidth(s.scaleLabel) + 4, h = GLYPH_H + 4, r = s.rPx / 2
  const busy = s.dots.flatMap((d) => {
    const reach = d.picked ? 11 : 6, own = [{ x0: d.x - reach, y0: d.y - reach, x1: d.x + reach, y1: d.y + reach }]
    if (!d.label) return own
    const lw = textWidth(d.label), left = d.align === 'left' ? d.lx : d.lx - lw
    return [...own, { x0: left - 1, y0: d.ly - GLYPH_H / 2 - 1, x1: left + lw + 1, y1: d.ly + GLYPH_H / 2 + 1 }]
  })
  const spots = [180, 150, 210, 120, 240, 90, 270].map((deg) => ({ x: s.cx + r * Math.sin((deg * Math.PI) / 180), y: s.cy - r * Math.cos((deg * Math.PI) / 180) + 1 }))
  const free = (c: { x: number; y: number }) => busy.every((b) => b.x1 < c.x - w / 2 || b.x0 > c.x + w / 2 || b.y1 < c.y - h / 2 || b.y0 > c.y + h / 2)
  return spots.find(free) ?? spots[0]!
}

/** The radar picture of a scene: 288 × 288 levels. `mark` is written in the lower left corner ("RECORDED"), the way
 *  "EST." stands in the lower right one: what the picture is, said inside the picture. */
export function paintRadar(s: Scene, mark: string | null = null): Uint8Array {
  const p = new Picture(s.size, s.size), clip = { cx: s.cx, cy: s.cy, r: s.rPx }
  // the routes the vehicles in view are on, dim
  for (const t of s.tracks) for (let i = 1; i < t.length; i++) p.line(t[i - 1]![0], t[i - 1]![1], t[i]![0], t[i]![1], 1.5, LEVEL.track, clip)
  // the range rings, the north mark, and the half-way ring's own range, read where it applies
  p.circle(s.cx, s.cy, s.rPx, 1, LEVEL.ring)
  p.circle(s.cx, s.cy, s.rPx / 2, 1, LEVEL.halfRing, [3, 5])
  p.text('N', s.cx, s.cy - s.rPx + 1, LEVEL.north, 'center')
  const at = scaleSpot(s)
  p.text(s.scaleLabel, at.x, at.y, LEVEL.scale, 'center')
  p.text('EST.', s.size - 2, s.size - 7, LEVEL.est, 'right')
  if (mark) p.text(mark, 2, s.size - 7, LEVEL.mark, 'left')
  // the wearer
  p.line(s.cx - 5, s.cy, s.cx + 5, s.cy, 2, LEVEL.you); p.line(s.cx, s.cy - 5, s.cx, s.cy + 5, 2, LEVEL.you)
  // the picked vehicle's next stop: a small open square
  if (s.stopMark) { const x = Math.round(s.stopMark.x) - 4, y = Math.round(s.stopMark.y) - 4; p.rect(x, y, 8, 8, LEVEL.stop); p.rect(x + 1, y + 1, 6, 6, 0) }
  // the vehicles, far ones first, so the nearest is drawn on top. Hollow = timetable only, no live delay.
  for (const d of [...s.dots].reverse()) {
    const l = d.live ? LEVEL.live : LEVEL.timetable, hollow = !d.live || d.glyph === 'ring', line = 1.6
    if (d.glyph === 'square') { p.rect(d.x - 3.5 - (hollow ? line / 2 : 0), d.y - 3.5 - (hollow ? line / 2 : 0), 7 + (hollow ? line : 0), 7 + (hollow ? line : 0), l); if (hollow) p.rect(d.x - 3.5 + line / 2, d.y - 3.5 + line / 2, 7 - line, 7 - line, 0) }
    else if (d.glyph === 'diamond') { p.diamond(d.x, d.y, 5 + (hollow ? line / 2 : 0), l); if (hollow) p.diamond(d.x, d.y, 5 - line / 2, 0) }
    else {
      const r = d.glyph === 'ring' ? 4.2 : 3.8
      if (hollow) { p.disc(d.x, d.y, r, 0); p.circle(d.x, d.y, r, line, l) } else p.disc(d.x, d.y, r, l)
      if (d.glyph === 'ring' && d.live) p.disc(d.x, d.y, 1.4, LEVEL.live)
    }
    if (d.picked) p.circle(d.x, d.y, 9, 1.5, LEVEL.pickRing)
  }
  for (const d of s.dots) if (d.label) p.text(d.label, d.lx, d.ly, d.picked ? LEVEL.labelPicked : LEVEL.label, d.align)
  return p.levels()
}

/** The upper and the lower half of a picture: the two image containers. */
export function halves(levels: Uint8Array, size: number): { top: Uint8Array; bottom: Uint8Array } {
  const half = (size / 2) * size
  return { top: levels.subarray(0, half), bottom: levels.subarray(half, 2 * half) }
}
