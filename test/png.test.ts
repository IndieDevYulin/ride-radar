// The PNG files the glasses get: read back with zlib, chunk by chunk.
import { describe, expect, test } from 'bun:test'
import { crc32, inflateSync } from 'node:zlib'
import { page, start, tick } from '../core/app.ts'
import { halves, paintRadar } from '../src/paint.ts'
import { encodePng } from '../src/png.ts'
import { recorded } from './load.ts'

/** A PNG file back into its parts. Throws on a bad signature or a chunk whose check sum is wrong. */
function readPng(file: Uint8Array) {
  const b = Buffer.from(file)
  if (!b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) throw new Error('not a PNG')
  const chunks: { type: string; data: Buffer }[] = []
  for (let o = 8; o < b.length; ) {
    const n = b.readUInt32BE(o), type = b.toString('ascii', o + 4, o + 8), data = b.subarray(o + 8, o + 8 + n)
    if (b.readUInt32BE(o + 8 + n) !== crc32(b.subarray(o + 4, o + 8 + n))) throw new Error(`chunk ${type}: wrong check sum`)
    chunks.push({ type, data }); o += 12 + n
  }
  const head = chunks[0]!.data, w = head.readUInt32BE(0), h = head.readUInt32BE(4)
  const raw = inflateSync(Buffer.concat(chunks.filter((c) => c.type === 'IDAT').map((c) => c.data)))
  const px = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const f = raw[y * (w + 1)]!, v = raw[y * (w + 1) + 1 + x]!
    px[y * w + x] = f === 0 ? v : f === 2 ? (v + (y ? px[(y - 1) * w + x]! : 0)) & 255 : NaN
  }
  return { types: chunks.map((c) => c.type), w, h, depth: head[8], colour: head[9], compression: head[10], filter: head[11], interlace: head[12], px, rawLength: raw.length }
}

describe('a PNG file', () => {
  test('8-bit greyscale, three chunks with good check sums, and each level as 17 times itself', () => {
    const levels = Uint8Array.from({ length: 24 * 10 }, (_, i) => i % 16)
    const png = readPng(encodePng(levels, 24, 10))
    expect(png.types).toEqual(['IHDR', 'IDAT', 'IEND'])
    expect([png.w, png.h, png.depth, png.colour, png.compression, png.filter, png.interlace]).toEqual([24, 10, 8, 0, 0, 0, 0])
    expect(png.rawLength).toBe(25 * 10)
    expect(Array.from(png.px)).toEqual(Array.from(levels, (l) => l * 17))
  })
  test('both ways of writing the rows read back to the same picture', () => {
    const levels = Uint8Array.from({ length: 31 * 9 }, (_, i) => (i * 7) % 16)
    expect(Array.from(readPng(encodePng(levels, 31, 9, 'up')).px)).toEqual(Array.from(readPng(encodePng(levels, 31, 9, 'none')).px))
  })
  test('a picture whose size does not match its pixels is refused', () => {
    expect(() => encodePng(new Uint8Array(10), 4, 4)).toThrow('needs 16 levels')
  })
})

describe('the radar halves as files', () => {
  test('each half reads back as 288 x 144 with the painter\'s pixels, and rows written as they are make the smaller file', async () => {
    let none = 0, up = 0, n = 0
    for (const id of ['powell-market', 'geary-leavenworth']) {
      const r = await recorded(id)
      let s = start(r.place)
      for (let t = r.place.answeredAt; t <= r.place.until; t += 20) {
        s = tick(s, r.place, r.segs, t)
        const h = halves(paintRadar(page(s, r.place, r.segs).scene, 'RECORDED'), 288)
        for (const half of [h.top, h.bottom]) {
          const file = encodePng(half, 288, 144), png = readPng(file)
          expect([png.w, png.h, png.depth, png.colour]).toEqual([288, 144, 8, 0])
          expect(Buffer.from(png.px).equals(Buffer.from(half.map((l) => l * 17)))).toBe(true)
          none += file.length; up += encodePng(half, 288, 144, 'up').length; n++
        }
      }
    }
    expect(n).toBeGreaterThan(35)
    expect(none).toBeLessThan(up * 0.9)
  })
})
