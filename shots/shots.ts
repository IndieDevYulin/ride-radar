// shots — FOR THE STORE PICTURES ONLY. NEVER IN THE BUILT APP.
//
// Even's simulator has no position and the store pictures must be the same every time, so they cannot come from a live
// request. This file runs the app's own live source (src/live.ts) with two things swapped: the phone's position is the
// public corner of Powell St & Market St in San Francisco, and the network is one real answer of Transitous, saved on
// 2026-12-10 at 12:24pm Pacific with the app's own request for a 1 km box there (README, "Live data"). The app's clock is
// set to that moment, so the picture's corner says "LIVE 12:24pm" as it did when the answer came. Everything else is the
// shipped app: the same words, the same picture, the same rhythm.
//
// How it stays out of the app: src/main.ts imports this file only when Vite builds in the mode "shots"
// (`npm run shots:build`, into dist-shots/). In every other build that branch is dead code, so neither this file nor the
// saved answer is in dist/ or in the pack. test/build.test.ts holds that.
//
// The address can ask for a moment and a case: ?shot-t=40 (seconds after the answer was asked for, 0 to 280), and
// ?shot=empty (an empty answer, as Transitous gives where nothing runs: the lens then says "No rides within 4 mi"), or
// ?shot=stale (not a store picture: the first answer comes, then the clock jumps four minutes and every later request
// fails, so the lens shows an answer gone OLD: "12:24pm, 4 min old" in the picture's corner).
import { liveSource } from '../src/live.ts'
import type { Sleep } from '../src/kit/transport.ts'
import type { Source } from '../src/source.ts'
import answer from './transitous-trips-powell-market-2026-12-10.json'

/** the moment the saved answer was asked for: its request's startTime */
export const ASKED_AT = Date.parse('2026-12-10T20:24:41Z')
/** where the request was made from: the public corner of Powell St & Market St, San Francisco */
export const POWELL_MARKET = { lat: 37.7847, lon: -122.4079 }

/** The live source on the saved answer, and the app's clock set to the answer's moment (it then runs on in real time). */
export function shotRig(q: URLSearchParams, version: string, contact: string, sleep: Sleep): { source: Source; now: () => number } {
  const t = Math.max(0, Math.min(280, Number(q.get('shot-t')) || 0)), empty = q.get('shot') === 'empty', stale = q.get('shot') === 'stale'
  let ahead = 0, served = false
  const started = Date.now(), now = () => ASKED_AT + t * 1000 + (Date.now() - started) + ahead
  const source = liveSource({
    contact, version, sleep, now,
    where: async () => POWELL_MARKET,
    fetch: async () => {
      if (stale && served) return { ok: false, status: 503, json: async () => null }
      if (stale) ahead = 240_000                                   // the request's time is taken before it is sent: the answer is now 4 min old
      served = true
      return { ok: true, status: 200, json: async () => (empty ? [] : answer) }
    },
  })
  return { source, now }
}
