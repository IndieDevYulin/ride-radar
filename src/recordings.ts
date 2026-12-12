// recordings — the recorded answer the app ships, with the public points the app stands on (fixtures/places.ts): the
// corner the answer was asked for, and a second point inside the same answer. The JSON file is written by
// scripts/recorded.ts from fixtures/: the same answer, without the fields nothing reads.
import { PLACES } from '../fixtures/places.ts'
import type { Recording } from './source.ts'
import powellMarket from './recorded/powell-market.json'

const RAW: Record<string, unknown> = { 'transitous-trips-powell-market.json': powellMarket }

// Marked pure, so that a build with the live source (src/config.ts, SOURCE 'live') leaves the answer out of the app.
export const RECORDINGS: Recording[] = /* @__PURE__ */ PLACES.map((place) => {
  if (!(place.file in RAW)) throw new Error(`no recorded answer for ${place.id}`)
  return { place, raw: RAW[place.file] }
})
