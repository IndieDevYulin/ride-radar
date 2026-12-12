// Fakes for the tests: a clock that moves only when told to, and a host (the glasses) whose every call is recorded and can be
// made slow, refused, broken or silent.
import { checkMenu, type Host, type MenuItem, type PageSpec } from '../../src/kit/transport.ts'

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

export interface Call { at: number; what: 'create' | 'rebuild' | 'text' | 'image' | 'exit' | 'read' | 'write'; name?: string; content?: string; bytes?: number; page?: PageSpec; key?: string; /** the app's menu entries that came with a page; absent when none came */ menu?: MenuItem[] }
/** The glasses. `plan` decides each call's answer: a value, 'throw', or 'never' (no answer at all). `ms` is how long a call takes.
 *  A text or a picture that was on its way when the page was made again is answered with a yes and is not on the new page:
 *  the worst the real glasses could do, so an app that passes here does not rely on the kinder case.
 *  A page that comes with menu entries that break a rule (transport.ts, checkMenu) is refused whole, as the SDK refuses it
 *  before it reaches the glasses: create answers 1 ("invalid"), rebuild answers false. `page.menu` is the entries of the
 *  page last made, or null when it came with none (a rebuild without entries takes the old ones away). */
export interface HostOpts { ms?: Partial<Record<Call['what'], number>>; storage?: Record<string, string> }
export function fakeHost(c: Clock, o: HostOpts = {}) {
  const calls: Call[] = [], storage: Record<string, string> = { ...o.storage }
  const plan: Partial<Record<Call['what'], (call: Call, nth: number) => unknown>> = {}
  const count: Partial<Record<Call['what'], number>> = {}
  const open = { text: 0, image: 0 }, most = { text: 0, image: 0 }
  // `image` is the picture last put on the page (its first byte); `images` is the same per image box, by the box's name
  const page: { spec: PageSpec | null; text: Record<string, string>; list: Record<string, string[]>; image: number | null; images: Record<string, number | null>; menu: MenuItem[] | null } = { spec: null, text: {}, list: {}, image: null, images: {}, menu: null }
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
  const lay = (spec: PageSpec, menu?: MenuItem[]) => { made++; page.spec = spec; page.text = {}; page.list = {}; page.image = null; page.images = {}; page.menu = menu?.length ? menu : null; for (const b of spec) { if (b.kind === 'text') page.text[b.name] = b.content; else if (b.kind === 'list') page.list[b.name] = [...b.items] } }
  const withMenu = (menu?: MenuItem[]) => (menu ? { menu } : {})
  const host: Host = {
    createPage: (spec, menu) => (checkMenu(menu).length ? call({ at: c.now(), what: 'create', page: spec, menu }, 1, () => {}) : call({ at: c.now(), what: 'create', page: spec, ...withMenu(menu) }, 0, () => lay(spec, menu))),
    rebuildPage: (spec, menu) => (checkMenu(menu).length ? call({ at: c.now(), what: 'rebuild', page: spec, menu }, false, () => {}) : call({ at: c.now(), what: 'rebuild', page: spec, ...withMenu(menu) }, true, () => lay(spec, menu))),
    text: (_id, name, content) => call({ at: c.now(), what: 'text', name, content }, true, () => { page.text[name] = content }),
    image: (_id, name, png) => call({ at: c.now(), what: 'image', name, bytes: png.length }, 'success', () => { page.image = png[0] ?? null; page.images[name] = png[0] ?? null }),
    exit: () => call({ at: c.now(), what: 'exit' }, true, () => {}),
    read: (key) => call({ at: c.now(), what: 'read', key }, storage[key] ?? '', () => {}),
    write: (key, value) => call({ at: c.now(), what: 'write', key, content: value }, true, () => { storage[key] = value }),
  }
  return { host, calls, plan, storage, page, of: (what: Call['what']) => calls.filter((k) => k.what === what),
    /** the most text calls and the most image sends that were ever open at once (a text call and an image send may overlap) */
    mostAtOnce: () => most }
}
