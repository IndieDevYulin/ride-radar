// position — the phone's position, for the live source (src/live.ts). NOT USED IN THE BUILT APP: the recorded source stands at
// each recording's own public point, and the build leaves this file out (src/config.ts, SOURCE). It is written so that
// the live source has nothing left to invent: one question to the Even app, a time limit, and an answer that is either
// a believable point or null. Before it ships, app.json needs the "location" permission with its reason, and the
// privacy form its "Location" switch.
import type { LatLon } from '../core/geo.ts'
import { within, type Sleep } from './kit/transport.ts'

/** The part of the Even SDK's bridge that gives a position (getAppLocation; the SDK's own type is wider). */
export interface PositionBridge {
  getAppLocation: (o?: { timeoutMs?: number }) => Promise<{ latitude: number; longitude: number; accuracy?: number } | null>
}
/** A fix worse than this is no fix for a radar whose smallest circle is 500 m. */
export const WORST_ACCURACY_M = 250

/** → a function that asks the phone once. null: no bridge, no permission, no fix in time, a fix too coarse, or numbers
 *  that are not a place on earth. Never throws, never hangs longer than `timeoutMs` (plus one second for the answer). */
export function phonePosition(bridge: () => Promise<PositionBridge>, sleep: Sleep, timeoutMs = 5000): () => Promise<LatLon | null> {
  return async () => {
    try {
      const fix = await within((async () => (await bridge()).getAppLocation({ timeoutMs }))(), timeoutMs + 1000, sleep, null)
      if (!fix || !Number.isFinite(fix.latitude) || !Number.isFinite(fix.longitude)) return null
      if (Math.abs(fix.latitude) > 90 || Math.abs(fix.longitude) > 180 || (fix.latitude === 0 && fix.longitude === 0)) return null
      if (typeof fix.accuracy === 'number' && fix.accuracy > WORST_ACCURACY_M) return null
      return { lat: fix.latitude, lon: fix.longitude }
    } catch { return null }
  }
}
