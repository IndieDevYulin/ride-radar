// Reads a recorded answer for the tests.
import { parseSegments, type Segment } from '../core/trips.ts'
import { PLACES, type Recorded } from '../fixtures/places.ts'

const cache = new Map<string, Segment[]>()
/** A standing point of fixtures/places.ts with the answer it stands on. */
export async function recorded(id: string): Promise<{ place: Recorded; segs: Segment[] }> {
  const place = PLACES.find(p => p.id === id)
  if (!place) throw new Error(`no place ${id}`)
  if (!cache.has(place.file)) cache.set(place.file, parseSegments(await rawAnswer(place.file)))
  return { place, segs: cache.get(place.file)! }
}
/** The answer as Transitous sent it. */
export const rawAnswer = (file: string): Promise<unknown> => Bun.file(new URL(`../fixtures/${file}`, import.meta.url)).json()
/** A TEST CONSTRUCT, not a recording: the first place with its replay stretched to six minutes. The answer covers only
 *  the first three, so in the last three the file places fewer and fewer vehicles. It is here for what a three-minute
 *  replay cannot show: the age line turning to OLD, and whatever else happens after the third minute. */
export const STRETCHED: Recorded = { ...PLACES[0]!, id: 'stretched', name: 'Stretched replay', until: PLACES[0]!.answeredAt + 360 }
export const ASCII = /^[\x20-\x7e]*$/
