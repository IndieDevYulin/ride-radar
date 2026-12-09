// Fakes for the tests: a clock that moves only when told to, and a host (the glasses) whose every call is recorded and can be
// made slow, refused, broken or silent.
import type { Host, PageSpec } from '../../src/kit/transport.ts'

/** A clock in which time passes only inside run(): every sleep() ends at its exact time, in order. */
export function fakeClock(start = Date.UTC(2026, 11, 8, 20, 0, 0)) {
  let t = start
  const q: { at: number; n: number; f: () => void }[] = []
  let n = 0
  const settle = () => new Promise<void>((r) => setImmediate(r))   // after every promise step that is ready
  return {
    now: () => t,
    sleep: (ms: number) => new Promise<void>((r) => { q.push({ at: t + Math.max(0, ms), n: n++, f: r }) }),
    /** let `ms` pass (default: until nothing is waiting any more, at most `cap` wake-ups) */
    async run(ms = Infinity, cap = 20000): Promise<void> {
      const end = t + ms
      for (let i = 0; i < cap; i++) {
        await settle()
        q.sort((a, b) => a.at - b.at || a.n - b.n)
        const next = q[0]
        if (!next || next.at > end) break
        q.shift(); t = Math.max(t, next.at); next.f()
      }
      await settle()
      if (ms !== Infinity) t = end
    },
    /** The page sleeps for `ms` (a locked iPhone): the wall clock moves on and nothing runs. Every wait that fell due
     *  meanwhile ends late, at the next run(), in the order it was due, and reads the time of waking. */
    asleep(ms: number): void { t += ms },
    waiting: () => q.length,
  }
}
export type Clock = ReturnType<typeof fakeClock>

export interface Call { at: number; what: 'create' | 'rebuild' | 'text' | 'image' | 'exit' | 'read' | 'write'; name?: string; content?: string; bytes?: number; page?: PageSpec; key?: string }
/** The glasses. `plan` decides each call's answer: a value, 'throw', or 'never' (no answer at all). `ms` is how long a call takes.
 *  A text or a picture that was on its way when the page was made again is answered with a yes and is not on the new page:
 *  the worst the real glasses could do, so an app that passes here does not rely on the kinder case. */
export interface HostOpts { ms?: Partial<Record<Call['what'], number>>; storage?: Record<string, string> }
export function fakeHost(c: Clock, o: HostOpts = {}) {
  const calls: Call[] = [], storage: Record<string, string> = { ...o.storage }
  const plan: Partial<Record<Call['what'], (call: Call, nth: number) => unknown>> = {}
  const count: Partial<Record<Call['what'], number>> = {}
  const open = { text: 0, image: 0 }, most = { text: 0, image: 0 }
  const page: { spec: PageSpec | null; text: Record<string, string>; image: number | null } = { spec: null, text: {}, image: null }
  let made = 0                                   // how many times a page was made
  async function call<T>(k: Call, normal: T, put: () => void): Promise<T> {
    calls.push(k); const nth = (count[k.what] = (count[k.what] ?? 0) + 1), onPage = made
    const apply = () => { if ((k.what !== 'text' && k.what !== 'image') || onPage === made) put() }
    if (k.what === 'text' || k.what === 'image') { open[k.what]++; most[k.what] = Math.max(most[k.what], open[k.what]) }
    try {
      await c.sleep(o.ms?.[k.what] ?? 20)
      const planned = plan[k.what]?.(k, nth)
      if (planned === 'never') return await new Promise<T>(() => {})
      if (planned === 'throw') throw new Error(`${k.what} broke`)
      if (planned !== undefined) { if (planned === normal) apply(); return planned as T }
      apply(); return normal
    } finally { if (k.what === 'text' || k.what === 'image') open[k.what]-- }
  }
  const lay = (spec: PageSpec) => { made++; page.spec = spec; page.text = {}; page.image = null; for (const b of spec) if (b.kind === 'text') page.text[b.name] = b.content }
  const host: Host = {
    createPage: (spec) => call({ at: c.now(), what: 'create', page: spec }, 0, () => lay(spec)),
    rebuildPage: (spec) => call({ at: c.now(), what: 'rebuild', page: spec }, true, () => lay(spec)),
    text: (_id, name, content) => call({ at: c.now(), what: 'text', name, content }, true, () => { page.text[name] = content }),
    image: (_id, name, png) => call({ at: c.now(), what: 'image', name, bytes: png.length }, 'success', () => { page.image = png[0] ?? null }),
    exit: () => call({ at: c.now(), what: 'exit' }, true, () => {}),
    read: (key) => call({ at: c.now(), what: 'read', key }, storage[key] ?? '', () => {}),
    write: (key, value) => call({ at: c.now(), what: 'write', key, content: value }, true, () => { storage[key] = value }),
  }
  return { host, calls, plan, storage, page, of: (what: Call['what']) => calls.filter((k) => k.what === what),
    /** the most text calls and the most image sends that were ever open at once (a text call and an image send may overlap) */
    mostAtOnce: () => most }
}
