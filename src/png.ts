// png — brightness levels as a PNG file: 8-bit greyscale, the form the kit's test pictures have, which the glasses took on
// 2026-12-08 (in a test app). A level 0 to 15 is written as 0, 17, 34 … 255. Pure; the compression is fflate's (MIT), because
// a web view's own compressor is not there on every phone.
//
// Rows are written as they are (PNG filter "None"). Writing each row as its difference from the row above ("Up") makes a
// radar half about a quarter larger: its circles and slanted routes differ from row to row. test/png.test.ts compares the
// two on both replays and reads the files back.
import { zlibSync } from 'fflate'

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0 } return t })()
function crc32(bytes: Uint8Array): number { let c = 0xffffffff; for (const b of bytes) c = CRC[(c ^ b) & 0xff]! ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length), view = new DataView(out.buffer)
  view.setUint32(0, data.length)
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i)
  out.set(data, 8)
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)))
  return out
}

export type Filter = 'none' | 'up'

/** `levels`: w × h bytes, each 0 to 15, row by row. → the bytes of a PNG file. */
export function encodePng(levels: Uint8Array, w: number, h: number, filter: Filter = 'none'): Uint8Array {
  if (levels.length !== w * h) throw new Error(`a ${w} × ${h} picture needs ${w * h} levels, not ${levels.length}`)
  const raw = new Uint8Array((w + 1) * h)
  for (let y = 0; y < h; y++) {
    const up = filter === 'up' && y > 0
    raw[y * (w + 1)] = up ? 2 : 0
    for (let x = 0; x < w; x++) raw[y * (w + 1) + 1 + x] = (levels[y * w + x]! * 17 - (up ? levels[(y - 1) * w + x]! * 17 : 0)) & 0xff
  }
  const head = new Uint8Array(13), view = new DataView(head.buffer)
  view.setUint32(0, w); view.setUint32(4, h)
  head[8] = 8; head[9] = 0     // 8 bits a pixel, greyscale; no palette, no interlace
  const parts = [Uint8Array.from(SIGNATURE), chunk('IHDR', head), chunk('IDAT', zlibSync(raw, { level: 9 })), chunk('IEND', new Uint8Array(0))]
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) { out.set(p, at); at += p.length }
  return out
}
