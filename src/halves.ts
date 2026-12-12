// halves — one radar picture as two image sends. The kit's shell sends one picture to one image box; the radar is 288 ×
// 288, twice the largest image box, so it is two boxes, an upper and a lower half. This file stands between the shell
// and the glasses (it wraps the Host the shell is given) and turns the shell's one send into up to two:
//   - what the shell sends is not a picture but a ticket: the picture's name as bytes. The ticket is looked up here
//     (resolve) and gives the two halves as PNG files;
//   - the halves go one after the other, the upper one first: still one image send at a time (KIT.md, rule 11);
//   - a half whose bytes are what its box was last given is not sent. A dot that moves in the upper half costs one send;
//   - the shell hears 'success' only when every half that had to go was taken. A failure leaves the failed box as
//     "not known", so the shell's next try sends that half again, and only that half.
// Why a ticket: the shell keeps every picture file it has read for the app's whole life (they are few, in an app whose
// pictures are files). A radar picture is new every few seconds, so the app keeps its own short list, and the shell
// keeps only names.
import type { Host, MenuItem, PageSpec } from './kit/transport.ts'

export interface Half { id: number; name: string }
export interface Pair { top: Uint8Array; bottom: Uint8Array }
export interface HalfSend { half: 'top' | 'bottom'; bytes: number; ms: number; result: string }
/** One picture as the glasses got it: the halves that were sent (none, one or two), and how long they took together. */
export interface PairSend { ticket: string; sends: HalfSend[]; ms: number; ok: boolean }

const enc = new TextEncoder(), dec = new TextDecoder()
export const ticketBytes = (ticket: string): Uint8Array => enc.encode(ticket)
const same = (a: Uint8Array | null, b: Uint8Array) => !!a && a.length === b.length && a.every((v, i) => v === b[i])

export interface HalvesDeps {
  top: Half
  bottom: Half
  /** the two halves a ticket stands for, or null when the app no longer holds that picture */
  resolve: (ticket: string) => Pair | null
  now: () => number
  onSend?: (r: PairSend) => void
}

/** The Host to give to the shell in place of the glasses' own. `forget()`: nothing is known about what the two boxes
 *  show any more (the app came back to the front, or woke), so the next picture sends both halves. */
export function twoHalves(host: Host, d: HalvesDeps): Host & { forget: () => void } {
  const shown: { top: Uint8Array | null; bottom: Uint8Array | null } = { top: null, bottom: null }
  let run = 0     // counts the sends; a send that was overtaken (its answer came after the shell had given it up) stops
  const forget = () => { shown.top = null; shown.bottom = null }
  const made = <T>(p: Promise<T>): Promise<T> => { run++; forget(); return p }    // a new page: its image boxes are empty
  return {
    ...host,
    // the app's entries in the glasses' own menu go with the page, untouched (a page made without them loses them)
    createPage: (page: PageSpec, menu?: MenuItem[]) => made(host.createPage(page, menu)),
    rebuildPage: (page: PageSpec, menu?: MenuItem[]) => made(host.rebuildPage(page, menu)),
    forget,
    async image(_id, _name, bytes) {
      const mine = ++run, ticket = dec.decode(bytes), pair = d.resolve(ticket), t0 = d.now(), sends: HalfSend[] = []
      const done = (result: string) => { d.onSend?.({ ticket, sends, ms: d.now() - t0, ok: result === 'success' }); return result }
      if (!pair) return done('picture no longer kept')
      for (const half of ['top', 'bottom'] as const) {
        if (same(shown[half], pair[half])) continue
        const box = d[half], at = d.now()
        shown[half] = null                                   // on its way: not known until the glasses answer
        let result: string
        try { result = await host.image(box.id, box.name, pair[half]) } catch (e) { result = String(e instanceof Error ? e.message : e).slice(0, 80) }
        if (mine !== run) return 'overtaken'                 // a newer send or a new page came meanwhile: its answer no longer says what the box shows
        sends.push({ half, bytes: pair[half].length, ms: d.now() - at, result })
        if (result !== 'success') return done(result)
        shown[half] = pair[half]
      }
      return done('success')
    },
  }
}
