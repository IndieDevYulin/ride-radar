// pace — how often the radar picture is sent. One switch (src/config.ts, RHYTHM) chooses among the rhythms below.
//
// What is known (2026-12-08):
//   - a radar half is about 0.8 to 2.0 KB as a PNG (test/paint.test.ts measures both replays); a whole radar is two;
//   - on real glasses, pictures of 120 to 310 bytes took a median of 158 ms, the first one 745 ms. That is the
//     time until the glasses answered, which may be earlier than the moment the lens shows the picture;
//   - nobody has timed a picture as large as a radar half. If time grows with size, a half takes most of a second;
//   - at 500 m a dot moves a median of 0.7 pixels a second in downtown San Francisco (the fastest tenth: 1.6). A picture
//     sent more often than a dot moves a pixel shows the same picture again.
//
// 'paced', the choice: a picture every 2 s at 500 m, and less often as the circle widens (a pixel is then more metres,
// so a dot needs longer to move one), but never more than a third of the time on the radio: when the glasses take long
// over a picture, the app waits three times as long before the next. So if a radar half goes through as fast as the
// small test pictures did, the dots move about a pixel at a time, close to a glide. If it takes the 0.8 s that was
// assumed before the measurement, the rule gives a picture every 5 s by itself, which was the first plan.
// A half that did not change is not sent at all (src/halves.ts), and a ring press asks for its picture at once.
import { metricStep } from '../core/units.ts'

export type Rhythm = 'paced' | 'steady' | 'fastest'

/** the circle's radius in metres → seconds between pictures, for 'paced'. Buses in a wide circle (a small town, a
 *  suburb) drive faster than downtown ones, so the wait grows more slowly than the radius. A circle in feet or miles
 *  takes the wait of the metric circle at its step (1,500 ft as 500 m, 1 mi as 2 km): it is at most a fifth smaller. */
export const PACED_SEC: Record<number, number> = { 500: 2, 1000: 3, 2000: 4, 4000: 6, 8000: 8 }
/** 'paced': the radio rests at least this many times as long as the last pictures took */
export const REST = 3
/** no rhythm waits longer than this, however slow the glasses are: the picture must not look frozen */
export const LONGEST_SEC = 20
/** how many of the latest sends the pace is read from */
export const RECENT = 5

/** Seconds between two radar pictures. `tookMs`: how long the latest whole pictures took to send (both halves, or the
 *  one half that had changed), newest last; empty when nothing has been sent yet. Always a whole number of seconds. */
export function periodSec(rhythm: Rhythm, radiusM: number, tookMs: number[] = []): number {
  if (rhythm === 'fastest') return 1                      // every clock tick; the queue sends one picture at a time and drops the ones in between
  if (rhythm === 'steady') return 5                       // the first plan: fixed, whatever the circle and the glasses
  const step = metricStep(radiusM), base = PACED_SEC[step] ?? (step > 8000 ? 8 : 2)
  const recent = tookMs.slice(-RECENT).sort((a, b) => a - b), usual = recent.length ? recent[Math.floor(recent.length / 2)]! : 0
  return Math.min(LONGEST_SEC, Math.max(base, Math.ceil((REST * usual) / 1000)))
}
