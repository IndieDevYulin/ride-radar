// paint — the radar's shapes (core/radar.ts, Scene) as 288 × 288 pixels in the 16 brightness levels of the lens.
// Pure: no canvas, no DOM, the same pixels on every machine, so a test can hold a picture to its bytes and to its size.
// The web demo paints the same shapes on a browser canvas (demo/main.ts); this file is what the glasses app sends.
//
// How a shape is drawn: a pixel belongs to a shape when at least half of it lies inside, and then takes the shape's level
// whole. No in-between levels at an edge. Two reasons: the lens draws its own text that way, and a picture with smooth
// edges is half as large again once encoded (measured on the recording: an upper half at Powell and Market is about
// 2.4 KB smooth and 1.6 KB crisp), which is time on the radio. A shape drawn at level 0 erases what is under it.
import type { Scene } from '../core/radar.ts'
import { ALL_LAYERS, type Layers } from './app.ts'
import { ADVANCE, GLYPH_H, glyph, textWidth } from './font.ts'

export const LEVELS = 16
/** The four steps of brightness the picture uses, of the 16 levels (0 to 15) it could. Four, because a step must be
 *  told from the next at a glance, and the words beside the picture have four as well (src/lens.ts, BRIGHT: 4, 3, 2, 1
 *  of the glasses' 0 to 4). README, "Brightness", has the plan and its reasons.
 *    rides   what the eye must find first: the vehicles and their names
 *    place   where you are: the cross, and the stop the picked ride goes to
 *    frame   what the rides are measured against: the two rings, their ranges, the north mark
 *    legend  what is the same in every picture: the routes under the dots, "EST.", "RECORDED"
 *  The picture's steps stand a little above the words' (5 and 8, where a quarter and a half of 15 would be 4 and 7.5):
 *  its letters are 5 × 7 pixels and its lines 1 to 1.5 pixels wide, finer than the glasses' own font. */
export const TIER = { rides: 15, place: 11, frame: 8, legend: 5 } as const
/** Brightness of each part: one of the four steps. A part changes its step here, and nowhere else. */
export const LEVEL = {
  live: TIER.rides, label: TIER.rides, labelPicked: TIER.rides, pickRing: TIER.rides,
  // a ride with no live delay (hollow) one step dimmer than a tracked one: less certain looks weaker (0.2.0; in 0.1.1 both
  // were at the brightest step, so that every vehicle was found first)
  timetable: TIER.place, you: TIER.place, stop: TIER.place,
  ring: TIER.frame, halfRing: TIER.frame, north: TIER.frame, scale: TIER.frame, rim: TIER.frame,
  track: TIER.legend, est: TIER.legend, mark: TIER.legend,
} as const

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
  /** A filled triangle that points up: its tip at (cx, top), its base `h` lower and `w` wide. */
  up(cx: number, top: number, w: number, h: number, level: number): void {
    this.each(cx - w / 2 - 1, top - 1, cx + w / 2 + 1, top + h + 1, level, (x, y) => (y < top || y > top + h ? 0 : (((y - top) / h) * w) / 2 - Math.abs(x - cx) + 0.5))
  }
  /** A filled diamond: the points `r` left, right, above and below the centre. */
  diamond(cx: number, cy: number, r: number, level: number): void {
    this.each(cx - r - 1, cy - r - 1, cx + r + 1, cy + r + 1, level, (x, y) => (r - Math.abs(x - cx) - Math.abs(y - cy)) / Math.SQRT2 + 0.5)
  }
  /** Filled oriented dart/chevron centred at (cx, cy) pointing along unit vector (dx, dy). */
  dart(cx: number, cy: number, dx: number, dy: number, tip: number, tail: number, wing: number, notch: number, level: number): void {
    const px0 = -dy, py0 = dx
    const pts: [number, number][] = [
      [cx + dx * tip, cy + dy * tip],
      [cx - dx * tail + px0 * wing, cy - dy * tail + py0 * wing],
      [cx - dx * notch, cy - dy * notch],
      [cx - dx * tail - px0 * wing, cy - dy * tail - py0 * wing],
    ]
    const x0 = Math.floor(Math.min(...pts.map((q) => q[0]))), x1 = Math.ceil(Math.max(...pts.map((q) => q[0])))
    const y0 = Math.floor(Math.min(...pts.map((q) => q[1]))), y1 = Math.ceil(Math.max(...pts.map((q) => q[1])))
    const tri = (x: number, y: number, a: [number, number], b: [number, number], c: [number, number]) => {
      const s1 = (x - b[0]) * (a[1] - b[1]) - (a[0] - b[0]) * (y - b[1])
      const s2 = (x - c[0]) * (b[1] - c[1]) - (b[0] - c[0]) * (y - c[1])
      const s3 = (x - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (y - a[1])
      return !((s1 < 0 || s2 < 0 || s3 < 0) && (s1 > 0 || s2 > 0 || s3 > 0))
    }
    for (let py = y0; py <= y1; py++) for (let px = x0; px <= x1; px++) {
      if (tri(px + 0.5, py + 0.5, pts[0]!, pts[1]!, pts[2]!) || tri(px + 0.5, py + 0.5, pts[0]!, pts[2]!, pts[3]!)) this.mix(px, py, level, 1)
    }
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

interface Box { x0: number; y0: number; x1: number; y1: number }
/** What a ring's range must not be written over: every vehicle (a picked one with its ring), every vehicle's name, and
 *  the stop the picked ride goes to. */
function busyBoxes(s: Scene): Box[] {
  const busy = s.dots.flatMap((d) => {
    const reach = d.picked ? 11 : 6, own = [{ x0: d.x - reach, y0: d.y - reach, x1: d.x + reach, y1: d.y + reach }]
    if (!d.label) return own
    const lw = textWidth(d.label), left = d.align === 'left' ? d.lx : d.lx - lw
    return [...own, { x0: left - 1, y0: d.ly - GLYPH_H / 2 - 1, x1: left + lw + 1, y1: d.ly + GLYPH_H / 2 + 1 }]
  })
  if (s.stopMark) busy.push({ x0: s.stopMark.x - 7, y0: s.stopMark.y - 7, x1: s.stopMark.x + 7, y1: s.stopMark.y + 7 })
  return busy
}
/** The first of the places on a ring (`degs`: clockwise from north) where `label`, centred on the ring's line, covers
 *  nothing in `busy` and stays inside the picture; the first place when none is free. */
function ringSpot(s: Scene, label: string, r: number, degs: number[], busy: Box[]): { x: number; y: number } {
  const w = textWidth(label) + 4, h = GLYPH_H + 4
  const spots = degs.map((deg) => ({ x: s.cx + r * Math.sin((deg * Math.PI) / 180), y: s.cy - r * Math.cos((deg * Math.PI) / 180) + 1 }))
  const free = (c: { x: number; y: number }) => c.x - w / 2 >= 0 && c.x + w / 2 <= s.size && c.y + h / 2 <= s.size
    && busy.every((b) => b.x1 < c.x - w / 2 || b.x0 > c.x + w / 2 || b.y1 < c.y - h / 2 || b.y0 > c.y + h / 2)
  return spots.find(free) ?? spots[0]!
}
const boxOf = (label: string, c: { x: number; y: number }): Box => ({ x0: c.x - textWidth(label) / 2 - 2, y0: c.y - GLYPH_H / 2 - 2, x1: c.x + textWidth(label) / 2 + 2, y1: c.y + GLYPH_H / 2 + 2 })

/** Where the half-way ring's range is written: on that ring, at the bottom when nothing is there, else at the first of
 *  six other places on the ring that no vehicle and no vehicle's label covers. (A label under a dot read "500 19".) */
export function scaleSpot(s: Scene): { x: number; y: number } {
  return ringSpot(s, s.scaleLabel, s.rPx / 2, [180, 150, 210, 120, 240, 90, 270], busyBoxes(s))
}
/** Where the circle's radius is written: on the outer ring, as the half-way ring's range is on its own.
 *    - at the bottom when nothing is there, straight under the half-way ring's range: the two read as one scale, from
 *      the cross down to the edge;
 *    - else at the first free place of eight more along the lower part of the ring, to the right and to the left in
 *      turn, at most 60 degrees from the bottom;
 *    - free means: on no vehicle, on no vehicle's name, not on the picked ride's stop, not on the half-way ring's range,
 *      and wholly inside the picture;
 *    - never in the upper part of the ring, so never near the N at its top. "RECORDED" and "EST." in the two lower
 *      corners begin a row under the bottom place and 70 pixels and more to its side; the places to the side are
 *      higher by 4 pixels and more, and do not reach the corners either.
 *  The names of the vehicles are placed first and do not know of it (core/radar.ts): the range gives way to them, not
 *  they to it. When all nine places are taken it stands at the bottom all the same. */
export function rimSpot(s: Scene): { x: number; y: number } {
  return ringSpot(s, s.rimLabel, s.rPx, [180, 165, 195, 150, 210, 135, 225, 120, 240], [...busyBoxes(s), boxOf(s.scaleLabel, scaleSpot(s))])
}

/** The radar picture of a scene: 288 × 288 levels. `mark` is written in the lower left corner ("RECORDED"), the way
 *  "EST." stands in the lower right one: what the picture is, said inside the picture. */
export function paintRadar(s: Scene, mark: string | null = null, layers: Layers = ALL_LAYERS): Uint8Array {
  const p = new Picture(s.size, s.size), clip = { cx: s.cx, cy: s.cy, r: s.rPx }
  // the persistent routes in view, dim
  if (layers.routes) {
    for (const t of s.tracks) for (let i = 1; i < t.length; i++) p.line(t[i - 1]![0], t[i - 1]![1], t[i]![0], t[i]![1], 1.5, LEVEL.track, clip)
  }
  // the two rings, the north mark, and each ring's own range, written on the ring it belongs to
  p.circle(s.cx, s.cy, s.rPx, 1, LEVEL.ring)
  p.circle(s.cx, s.cy, s.rPx / 2, 1, LEVEL.halfRing, [3, 5])
  // cardinal orientation ticks on the outer rim: north (triangle + N), east (tick + E), west (tick + W), and a south
  // tick when the outer radius label is not standing at 180° bottom
  p.up(s.cx, s.cy - s.rPx - 5, 7, 5, LEVEL.north)
  p.text('N', s.cx, s.cy - s.rPx - 11, LEVEL.north, 'center')
  p.line(s.cx + s.rPx, s.cy, s.cx + s.rPx + 4, s.cy, 1.5, LEVEL.north)
  p.text('E', s.cx + s.rPx + 10, s.cy, LEVEL.north, 'center')
  p.line(s.cx - s.rPx, s.cy, s.cx - s.rPx - 4, s.cy, 1.5, LEVEL.north)
  p.text('W', s.cx - s.rPx - 10, s.cy, LEVEL.north, 'center')
  const at = scaleSpot(s), rim = rimSpot(s)
  if (Math.abs(rim.x - s.cx) > textWidth(s.rimLabel) / 2 + 4) {
    p.line(s.cx, s.cy + s.rPx, s.cx, s.cy + s.rPx + 4, 1.5, LEVEL.north)
  }
  p.text(s.scaleLabel, at.x, at.y, LEVEL.scale, 'center')
  p.text(s.rimLabel, rim.x, rim.y, LEVEL.rim, 'center')
  if (mark) p.text(mark, 2, s.size - 7, LEVEL.mark, 'left')
  // stops: dim open squares (7x7, 1 px border) behind the wearer crosshair and vehicles
  if (layers.stops) {
    for (const st of s.stops) {
      const x = Math.round(st.x) - 3, y = Math.round(st.y) - 3
      p.rect(x, y, 7, 7, LEVEL.track); p.rect(x + 1, y + 1, 5, 5, 0)
    }
  }
  // the wearer
  p.line(s.cx - 5, s.cy, s.cx + 5, s.cy, 2, LEVEL.you); p.line(s.cx, s.cy - 5, s.cx, s.cy + 5, 2, LEVEL.you)
  // the picked ride's next stop (10x10, 2 px bold bright)
  if (layers.stops && s.stopMark) {
    const x = Math.round(s.stopMark.x) - 5, y = Math.round(s.stopMark.y) - 5
    p.rect(x, y, 10, 10, LEVEL.stop); p.rect(x + 2, y + 2, 6, 6, 0)
  }
  // the vehicles, last in the list first, so the first rows' rides are drawn on top. Hollow and one step dimmer = no
  // live delay, the timetable only. Moving vehicles carry a directional heading tip (or bold dart when picked).
  if (layers.vehicles) {
    for (const d of [...s.dots].reverse()) {
      const l = d.live ? LEVEL.live : LEVEL.timetable, hollow = !d.live || d.glyph === 'ring', line = 1.6
      if (d.picked && d.heading) {
        // picked ride: bold oriented dart inside the pick ring
        p.dart(d.x, d.y, d.heading.dx, d.heading.dy, 7.0, 4.6, 4.4, 2.0, l)
        if (!d.live) p.dart(d.x, d.y, d.heading.dx, d.heading.dy, 4.2, 2.6, 2.2, 1.0, 0)
        p.circle(d.x, d.y, 9, 1.5, LEVEL.pickRing)
      } else {
        if (d.heading) {
          // crisp forward nose pointing along travel direction (3.5 px past dot edge)
          p.line(d.x + d.heading.dx * 3.0, d.y + d.heading.dy * 3.0, d.x + d.heading.dx * 7.2, d.y + d.heading.dy * 7.2, 1.5, l)
        }
        if (d.glyph === 'square') { p.rect(d.x - 3.5 - (hollow ? line / 2 : 0), d.y - 3.5 - (hollow ? line / 2 : 0), 7 + (hollow ? line : 0), 7 + (hollow ? line : 0), l); if (hollow) p.rect(d.x - 3.5 + line / 2, d.y - 3.5 + line / 2, 7 - line, 7 - line, 0) }
        else if (d.glyph === 'diamond') { p.diamond(d.x, d.y, 5 + (hollow ? line / 2 : 0), l); if (hollow) p.diamond(d.x, d.y, 5 - line / 2, 0) }
        else {
          const r = d.glyph === 'ring' ? 4.2 : 3.8
          if (hollow) { p.disc(d.x, d.y, r, 0); p.circle(d.x, d.y, r, line, l) } else p.disc(d.x, d.y, r, l)
          if (d.glyph === 'ring' && d.live) p.disc(d.x, d.y, 1.4, LEVEL.live)
        }
        if (d.picked) p.circle(d.x, d.y, 9, 1.5, LEVEL.pickRing)
      }
    }
    for (const d of s.dots) if (d.label) p.text(d.label, d.lx, d.ly, d.picked ? LEVEL.labelPicked : LEVEL.label, d.align)
  }
  return p.levels()
}

/** The upper and the lower half of a picture: the two image containers. */
export function halves(levels: Uint8Array, size: number): { top: Uint8Array; bottom: Uint8Array } {
  const half = (size / 2) * size
  return { top: levels.subarray(0, half), bottom: levels.subarray(half, 2 * half) }
}
