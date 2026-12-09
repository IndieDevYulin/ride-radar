// timers — several timers at once, pure. A timer is its end time on the wall clock, never a count of ticks: a phone page
// that sleeps under lock, a late tick or a restart then changes nothing, and what is left is always `endsAt - now`.
// The app keeps a Timers value in its state, saves it with the state, and reads it in tick() and view().

/** `ms` is the timer's whole length (for "4 of 10 min"); `label` is the app's own word for it. */
export interface Timer { endsAt: number; ms: number; label?: string }
export type Timers = Record<string, Timer>

/** Start (or start again) the timer `id`, `ms` long, from `now`. */
export const startTimer = (t: Timers, id: string, ms: number, now: number, label?: string): Timers => ({ ...t, [id]: { endsAt: now + ms, ms, ...(label ? { label } : {}) } })
export const stopTimer = (t: Timers, id: string): Timers => Object.fromEntries(Object.entries(t).filter(([k]) => k !== id))
/** What is left of a timer in ms (0 when it is over), or null when there is no such timer. */
export const leftMs = (t: Timers, id: string, now: number): number | null => (t[id] ? Math.max(0, t[id].endsAt - now) : null)
export const isOver = (t: Timers, id: string, now: number): boolean => !!t[id] && t[id].endsAt <= now
/** The timers that ended after `since` and by `now`, earliest first: what a tick, or a wake after a long sleep, has to
 *  announce. Keep `now` as the next call's `since`. */
export const endedBetween = (t: Timers, since: number, now: number): string[] =>
  Object.entries(t).filter(([, v]) => v.endsAt > since && v.endsAt <= now).sort((a, b) => a[1].endsAt - b[1].endsAt).map(([k]) => k)
/** The next end time among the timers still running, or null. */
export const nextEnd = (t: Timers, now: number): number | null => { const e = Object.values(t).map((v) => v.endsAt).filter((v) => v > now); return e.length ? Math.min(...e) : null }

/** Saved timers back into a value. A timer that is broken, or that would end later than its own length from now (a clock
 *  that was set back, a damaged save), is dropped. One that ended while the app was away is kept, so the app can say
 *  "done, ended 12:04"; one that ended more than `keepMs` ago is dropped. Never throws. */
export function restoreTimers(raw: unknown, now: number, keepMs = 24 * 3600 * 1000): Timers {
  const out: Timers = {}
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const x = v as Partial<Timer> | null
    if (!x || typeof x !== 'object' || typeof x.endsAt !== 'number' || typeof x.ms !== 'number' || !Number.isFinite(x.endsAt) || !Number.isFinite(x.ms)) continue
    if (x.ms <= 0 || x.endsAt <= 0 || x.endsAt > now + x.ms || x.endsAt < now - keepMs) continue
    out[k] = { endsAt: x.endsAt, ms: x.ms, ...(typeof x.label === 'string' ? { label: x.label } : {}) }
  }
  return out
}

// ---------- times as text ----------
const z = (n: number) => String(n).padStart(2, '0')
/** A moment as the wall clock shows it: 14:02:09, or 14:02 without the seconds. */
export const clockTime = (ms: number, seconds = true) => { const d = new Date(ms); return `${z(d.getHours())}:${z(d.getMinutes())}${seconds ? `:${z(d.getSeconds())}` : ''}` }
/** A length of time in words: 42 s, 5 min 2 s, 1 h 5 min. */
export const span = (ms: number) => { const s = Math.max(0, Math.round(ms / 1000)); return s < 60 ? `${s} s` : s < 3600 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min` }
/** What is left, as a countdown: 0:07, 9:58, 1:04:30. Rounded up, so it reads 0:00 only when the time is over. */
export const countdown = (ms: number) => { const s = Math.max(0, Math.ceil(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return h ? `${h}:${z(m)}:${z(s % 60)}` : `${m}:${z(s % 60)}` }
/** A timer as lens text: the count, and beside it the end time, so a lens that is no longer updated (the phone page
 *  asleep) still says something true: "9:58 · ends 14:12:00", then "done · ended 14:12:00". */
export const timerText = (t: Timer, now: number) => (t.endsAt > now ? `${countdown(t.endsAt - now)} · ends ${clockTime(t.endsAt)}` : `done · ended ${clockTime(t.endsAt)}`)
