// approach — is a ride coming to a stop near the wearer, or has it passed? A rider's first question about any bus.
// Pure: it reads only what the answer says about the ride (the stops ahead of it, where they are, when it reaches them).
//
// What "your stop" means here: of the stops ahead of the ride that this answer knows, the one nearest to the wearer,
// if it is near (NEAR_M). The wearer chose no stop: 0.2.0 has no "my stop" (that needs the operator's ruling first).
//
//   coming   it will stop at a stop near you that is nearer to you than it is now, or at your own corner (CORNER_M):
//            "At your stop in 4 min". A bus that has just passed you and stops a block on is not coming: a rider
//            cannot reach that stop before it leaves (seen in the recording: a 9R 165 m past Powell, 200 m from 4th)
//   here     it waits at the stop nearest you now, and nothing ahead of it is nearer: "At your stop now"
//   passed   every stop ahead of it in this answer is farther from you than it is now, and it is near you or the stop
//            it left was: it went by and is going away. "Passed you"
//   far      it comes nearer, but to no stop near you in this answer (the answer reaches a few minutes), or it goes
//            away without having come near:
//            "No stop near you yet"
//
// The answer reaches only a few minutes ahead, so "far" can turn into "coming" in a later answer. Nothing here says
// "not stopping near you": the answer does not know.
import { dist, toXY, type LatLon } from './geo.ts'
import type { Placed } from './radar.ts'

/** a stop this near the wearer is "near you": a quarter of a mile, about a five-minute walk */
export const NEAR_M = 402
/** a stop this near is at the wearer's own corner: a ride on its way to it has not passed the wearer, wherever it is now */
export const CORNER_M = 80

export type Approach =
  | { kind: 'coming'; stop: string; inSec: number; stopM: number }
  | { kind: 'here'; stop: string; leavesSec: number; stopM: number }
  | { kind: 'passed' }
  | { kind: 'far' }

/** How a ride stands to the wearer at `t`: coming to a stop near them, waiting at it, passed, or far. */
export function approach(v: Placed, centre: LatLon, t: number): Approach {
  const far = (p: LatLon) => dist(toXY(p, centre))
  const ahead = [{ name: v.to.name, lat: v.to.lat, lon: v.to.lon, at: v.toAt }, ...v.later]
    .map((s) => ({ ...s, d: far(s) }))
  // the stop ahead nearest the wearer; the first one when two are as near
  const best = ahead.reduce<(typeof ahead)[number] | null>((b, s) => (!b || s.d < b.d ? s : b), null)
  if (v.state === 'at stop') {
    const at = v.frac === 1 ? v.to : v.from, d = far(at)
    if (d <= NEAR_M && (!best || d <= best.d || v.frac === 1)) return { kind: 'here', stop: at.name, leavesSec: Math.max(0, v.etaSec), stopM: d }
  }
  if (!best || v.frac === 1) return { kind: 'far' }
  if (best.d <= NEAR_M && (best.d < v.d || best.d <= CORNER_M)) return { kind: 'coming', stop: best.name, inSec: Math.max(0, best.at - t), stopM: best.d }
  // going away: "passed" only when it was near the wearer (it is, or the stop it left is); one that never came near is far
  if (best.d >= v.d) return v.d <= NEAR_M || far(v.from) <= NEAR_M ? { kind: 'passed' } : { kind: 'far' }
  return { kind: 'far' }
}

/** Where a kind of approach stands in the list: rides that come to you first, those that are passed last. */
export const RANK: Record<Approach['kind'], number> = { here: 0, coming: 0, far: 1, passed: 2 }
