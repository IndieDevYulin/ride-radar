// net — a fetch with a time limit and a retry, and a small record for what it brought: nothing yet, fresh, or old. No DOM
// here: the app passes `fetch` in (in main.ts: (u, i) => fetch(u, i)), so a test passes a fake one.
// Before any request can leave the phone, its origin must be in app.json's network permission whitelist (the Even app
// blocks everything else, with no traffic at all), and the server must allow the WebView's origin (CORS): the whitelist is
// not a way round CORS. scripts/kit/check-dist.mjs checks the first; only a real request shows the second.
import { within, type Sleep } from './transport.ts'

export interface FetchDeps {
  fetch: (url: string, init?: { signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>
  sleep: Sleep
  now: () => number
  /** a request with no answer after this long counts as failed and is dropped (default 8000 ms) */
  timeoutMs?: number
  /** tries after the first (default 2) */
  retries?: number
  /** the wait before a retry; doubles each time (default 500 ms) */
  backoffMs?: number
}
export type Fetched<T> = { ok: true; data: T; at: number; tries: number } | { ok: false; why: string; tries: number }

/** GET `url` as JSON and read it with `parse`, which must throw on a shape it does not know (never trust a server).
 *  Tried again after no answer, a network error, a 429 or a 5xx; not after another 4xx or an answer `parse` refuses,
 *  because asking again would bring the same. Never throws. */
export async function fetchJson<T>(url: string, d: FetchDeps, parse: (json: unknown) => T): Promise<Fetched<T>> {
  const timeoutMs = d.timeoutMs ?? 8000, retries = d.retries ?? 2, backoffMs = d.backoffMs ?? 500
  let why = 'not asked'
  for (let attempt = 1; attempt <= 1 + retries; attempt++) {
    const stop = typeof AbortController === 'undefined' ? null : new AbortController()
    let again = true
    try {
      const got = await within((async () => {
        const res = await d.fetch(url, stop ? { signal: stop.signal } : undefined)
        if (!res.ok) return { bad: `HTTP ${res.status}`, again: res.status === 429 || res.status >= 500 }
        return { json: await res.json() }
      })(), timeoutMs, d.sleep, 'late' as const)
      if (got === 'late') { stop?.abort(); why = `no answer in ${Math.round(timeoutMs / 1000)} s` }
      else if ('bad' in got) { why = got.bad!; again = got.again! }
      else {
        try { return { ok: true, data: parse(got.json), at: d.now(), tries: attempt } }
        catch (e) { why = `not the expected data: ${String(e instanceof Error ? e.message : e).slice(0, 60)}`; again = false }
      }
    } catch (e) { why = String(e instanceof Error ? e.message : e).slice(0, 80) || 'network error' }
    if (!again) return { ok: false, why, tries: attempt }
    if (attempt <= retries) await d.sleep(backoffMs * 2 ** (attempt - 1))
  }
  return { ok: false, why, tries: 1 + retries }
}

// ---------- what was brought ----------

/** The last good data and when it came, and the last failure since. A failure never takes the data away: old data with its
 *  time is worth more on the lens than an empty page. */
export interface Kept<T> { data: T | null; at: number | null; error: string | null }
export const noData = <T>(): Kept<T> => ({ data: null, at: null, error: null })
/** The record after a fetch: new data replaces the old; a failure keeps the old data and notes why. */
export const keep = <T>(k: Kept<T>, r: Fetched<T>): Kept<T> => (r.ok ? { data: r.data, at: r.at, error: null } : { ...k, error: r.why })
export type Freshness = 'none' | 'fresh' | 'old'
/** none: nothing was ever brought. fresh: brought within `freshMs`. old: brought earlier than that. */
export const freshness = <T>(k: Kept<T>, now: number, freshMs: number): Freshness => (k.data == null || k.at == null ? 'none' : now - k.at <= freshMs ? 'fresh' : 'old')
const hhmm = (ms: number) => { const d = new Date(ms), z = (n: number) => String(n).padStart(2, '0'); return `${z(d.getHours())}:${z(d.getMinutes())}` }
/** One line for the lens: "no data", "no data · HTTP 503", "as of 14:02", "old data, from 14:02". */
export function dataLine<T>(k: Kept<T>, now: number, freshMs: number): string {
  const f = freshness(k, now, freshMs)
  return f === 'none' ? (k.error ? `no data · ${k.error}` : 'no data') : f === 'fresh' ? `as of ${hhmm(k.at!)}` : `old data, from ${hhmm(k.at!)}`
}
/** A saved record back into a value (the app saves Kept with its state, so old data is there after a restart). Anything
 *  broken, or data that `parse` refuses, gives noData(). Never throws. */
export function restoreKept<T>(raw: unknown, parse: (json: unknown) => T): Kept<T> {
  try {
    const j = raw as Partial<Kept<unknown>> | null
    if (!j || typeof j !== 'object' || j.data == null || typeof j.at !== 'number' || !Number.isFinite(j.at)) return noData()
    return { data: parse(j.data), at: j.at, error: typeof j.error === 'string' ? j.error : null }
  } catch { return noData() }
}
