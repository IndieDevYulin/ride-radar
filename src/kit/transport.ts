// transport — how a page, its texts, its pictures and the saved state reach the glasses. No SDK and no DOM in this file:
// main.ts adapts the SDK's bridge to `Host`, and test/transport.test.ts drives a fake one. Every app on the kit holds a copy of this file.
//
// The rules it keeps (Even's docs, read 2026-12-08, and what earlier apps found on the glasses):
//   - one image send at a time, and one text call at a time;
//   - the newest wanted picture wins: while one is being sent, only the newest waits;
//   - a call's result is read. A text or a picture counts as shown only after the host said yes;
//   - a call that fails is tried again a few times, then reported; a call that never answers is given up after a time limit,
//     so one lost answer cannot freeze the lens for the rest of the session;
//   - every caller gets exactly one answer.

// ---------- the host: the seven calls an app makes ----------

export interface TextBox {
  kind: 'text'; id: number; name: string; x: number; y: number; w: number; h: number; content: string;
  colour?: number; capture?: boolean;
  borderWidth?: number; borderColor?: number; borderRadius?: number; paddingLength?: number; zOrder?: number;
}
export interface ImageBox { kind: 'image'; id: number; name: string; x: number; y: number; w: number; h: number; zOrder?: number }
export interface ListBox {
  kind: 'list'; id: number; name: string; x: number; y: number; w: number; h: number;
  items: string[]; itemWidth?: number; selectBorder?: boolean; capture?: boolean;
  borderWidth?: number; borderColor?: number; borderRadius?: number; paddingLength?: number; zOrder?: number;
}
export type PageSpec = (TextBox | ImageBox | ListBox)[]
/** One entry of the app's own in the glasses' menu (Even's contextual menu, which the wearer opens on the glasses with a tap
 *  and then a hold). `name` is the label the glasses draw; `id` is what a pick comes back with. */
export interface MenuItem { id: number; name: string }

export interface Host {
  /** createStartUpPageContainer: 0 = created, 1 invalid, 2 oversize, 3 out of memory. `menu`: the app's entries in the
   *  glasses' menu; none, or an empty list, and the app has no entries there */
  createPage(page: PageSpec, menu?: MenuItem[]): Promise<number>
  /** `menu` goes with every rebuild: a page rebuilt without one loses the app's entries (the SDK's own words: omitting
   *  it "clears the old custom menu") */
  rebuildPage(page: PageSpec, menu?: MenuItem[]): Promise<boolean>
  text(id: number, name: string, content: string): Promise<boolean>
  /** resolves to 'success', or the host's word for what went wrong */
  image(id: number, name: string, png: Uint8Array): Promise<string>
  /** the system's exit dialog (shutDownPageContainer(1)) */
  exit(): Promise<unknown>
  read(key: string): Promise<string>
  write(key: string, value: string): Promise<boolean>
}

export const LENS = { w: 576, h: 288 }
export const LIMITS = { images: 4, others: 8, imageW: [20, 288], imageH: [20, 144], textAtCreate: 1000, textAtUpgrade: 2000, name: 16, colour: [0, 4], menuItems: 10, menuNameBytes: 32, menuId: [1, 0xffffffff] } as const

const UTF8 = new TextEncoder()
/** how many bytes a text is on the wire (the menu's limit is in bytes: "é" is two, most Chinese characters three) */
export const utf8Bytes = (s: string): number => UTF8.encode(s).length

/** What is wrong with an app's menu entries, as sentences; none = the host should take them. The rules are the SDK's
 *  (0.0.16: at most ten entries, each id a non-zero uint32 that no other entry has, a name of at most 32 UTF-8 bytes) and
 *  one of the kit's own: an entry has a name, because an entry without one is a blank line the wearer can pick. */
export function checkMenu(menu: MenuItem[] | null | undefined): string[] {
  const bad: string[] = [], items = menu ?? [], seen = new Set<number>()
  if (items.length > LIMITS.menuItems) bad.push(`${items.length} menu entries; at most ${LIMITS.menuItems}`)
  for (const m of items) {
    const name = typeof m.name === 'string' ? m.name : '', bytes = utf8Bytes(name)
    if (!Number.isInteger(m.id) || m.id < LIMITS.menuId[0] || m.id > LIMITS.menuId[1]) bad.push(`menu entry "${name}": id ${m.id} is not a whole number from ${LIMITS.menuId[0]} to ${LIMITS.menuId[1]}`)
    else if (seen.has(m.id)) bad.push(`two menu entries share the id ${m.id}`)
    seen.add(m.id)
    if (!name.trim()) bad.push(`menu entry ${m.id}: it has no name`)
    else if (bytes > LIMITS.menuNameBytes) bad.push(`menu entry "${name}": its name is ${bytes} bytes; at most ${LIMITS.menuNameBytes}`)
  }
  return bad
}

/** What is wrong with a page, as sentences; none = the host should take it. The host answers a bad page with "invalid" and
 *  the lens stays black, so a test runs this on every page an app can build. `menu`: the app's menu entries that go with
 *  the page, held to checkMenu's rules. */
export function checkPage(page: PageSpec, menu?: MenuItem[] | null): string[] {
  const bad: string[] = [], images = page.filter((b) => b.kind === 'image'), texts = page.filter((b): b is TextBox => b.kind === 'text'), lists = page.filter((b): b is ListBox => b.kind === 'list')
  if (images.length > LIMITS.images) bad.push(`${images.length} image boxes; at most ${LIMITS.images}`)
  if (texts.length + lists.length > LIMITS.others) bad.push(`${texts.length + lists.length} ${lists.length ? 'text/list' : 'text'} boxes; at most ${LIMITS.others}`)
  if (!page.length) bad.push('no boxes')
  const captures = texts.filter((t) => t.capture).length + lists.filter((l) => l.capture).length
  if (captures !== 1) bad.push(`${captures} boxes take the ring's events; exactly one must`)
  for (const [what, key] of [['id', (b: PageSpec[number]) => String(b.id)], ['name', (b: PageSpec[number]) => b.name]] as const) {
    const seen = new Set<string>()
    for (const b of page) { const k = key(b); if (seen.has(k)) bad.push(`two boxes share the ${what} ${k}`); seen.add(k) }
  }
  for (const b of page) {
    if (!Number.isInteger(b.id) || b.id < 0) bad.push(`${b.name}: id ${b.id} is not a whole number`)
    if (!b.name || b.name.length > LIMITS.name) bad.push(`${b.name}: a name is 1 to ${LIMITS.name} characters`)
    if (b.x < 0 || b.y < 0 || b.w <= 0 || b.h <= 0 || b.x + b.w > LENS.w || b.y + b.h > LENS.h) bad.push(`${b.name}: ${b.x},${b.y} ${b.w} × ${b.h} is outside the ${LENS.w} × ${LENS.h} lens`)
    if (b.kind === 'image' && (b.w < LIMITS.imageW[0] || b.w > LIMITS.imageW[1] || b.h < LIMITS.imageH[0] || b.h > LIMITS.imageH[1])) bad.push(`${b.name}: an image box is ${LIMITS.imageW[0]}–${LIMITS.imageW[1]} × ${LIMITS.imageH[0]}–${LIMITS.imageH[1]}`)
    if (b.kind === 'text') {
      if (b.content.length > LIMITS.textAtCreate) bad.push(`${b.name}: ${b.content.length} characters; at most ${LIMITS.textAtCreate} when a page is made`)
      if (b.colour != null && (!Number.isInteger(b.colour) || b.colour < LIMITS.colour[0] || b.colour > LIMITS.colour[1])) bad.push(`${b.name}: brightness ${b.colour} is not ${LIMITS.colour[0]}–${LIMITS.colour[1]}`)
    }
    if (b.kind === 'list') {
      if (b.items.length < 1 || b.items.length > 20) bad.push(`${b.name}: ${b.items.length} list items; must be 1–20`)
    }
  }
  return [...bad, ...checkMenu(menu)]
}

// ---------- small tools ----------

export type Sleep = (ms: number) => Promise<void>
const short = (e: unknown) => String(e instanceof Error ? e.message : e).slice(0, 80)

/** The promise's answer, or `late` when it has not answered within `ms`. A late answer is dropped. `sleep` is the app's
 *  two-timer wait (main.ts), so the limit holds on a page whose own timers have slowed. */
export function within<T, L>(p: Promise<T>, ms: number, sleep: Sleep, late: L): Promise<T | L> {
  return new Promise((resolve, reject) => {
    let open = true
    const done = (f: () => void) => { if (open) { open = false; f() } }
    p.then((v) => done(() => resolve(v)), (e) => done(() => reject(e)))
    void sleep(ms).then(() => done(() => resolve(late)))
  })
}

// ---------- pictures ----------

export type ImageOutcome =
  | { status: 'shown'; ms: number; tries: number }   // the host took it
  | { status: 'already' }                            // it is the picture on the lens: nothing was sent
  | { status: 'replaced' }                           // a newer picture was asked for before this one was sent
  | { status: 'failed'; error: string }              // every try failed; the lens may show anything

export interface ImageSendRecord { key: string; ms: number; bytes: number; result: string; attempt: number; /** the image box, when the page has several ('' = the only or the first one) */ box?: string }
export interface ImageQueueDeps {
  /** one send; resolves to 'success' or the host's failure word; may throw. `box` names the image box the picture is for
   *  ('' when the page has one, or for its first) */
  send: (png: Uint8Array, key: string, box: string) => Promise<string>
  now: () => number
  sleep: Sleep
  /** a send with no answer after this long counts as failed (default 8000 ms) */
  timeoutMs?: number
  /** tries after the first, for a picture that is still the newest (default 2) */
  retries?: number
  /** the wait before a retry; doubles each time (default 400 ms) */
  backoffMs?: number
  /** every send, for the phone page's log */
  onSend?: (r: ImageSendRecord) => void
}
interface Want { box: string; key: string; bytes: () => Promise<Uint8Array>; waiters: ((o: ImageOutcome) => void)[] }

/** One image send at a time, over all image boxes of the page; per box, while a send is in flight only the newest wanted
 *  picture waits. A page with one image box never names it (box ''). */
export function imageQueue(d: ImageQueueDeps) {
  const timeoutMs = d.timeoutMs ?? 8000, retries = d.retries ?? 2, backoffMs = d.backoffMs ?? 400
  const shown = new Map<string, string>()   // per box: the picture the host last said yes to; none = not known
  const waiting = new Map<string, Want>()   // per box: the one picture that waits, in the order the boxes were asked for
  let flying: Want | null = null
  // `pumping` is cleared inside pump() itself, in the same step in which it finds nothing waiting. (Clearing it in a
  // .finally() leaves one step in which a caller, woken by the answer to its last picture, asks for the next one, finds the
  // flag still set and is never served. The first version did that: a loop froze the first time a send outlasted its slot.)
  let pumping = false, running: Promise<void> = Promise.resolve()
  const settle = (w: Want, o: ImageOutcome) => { const ws = w.waiters; w.waiters = []; for (const f of ws) f(o) }

  async function sendOne(w: Want): Promise<ImageOutcome> {
    let error = 'not sent'
    for (let attempt = 1; attempt <= 1 + retries; attempt++) {
      const t0 = d.now(); let size = 0, result: string
      try {
        const png = await w.bytes(); size = png.length
        result = await within(d.send(png, w.key, w.box), timeoutMs, d.sleep, `no answer in ${timeoutMs} ms`)
      } catch (e) { result = short(e) }
      const ms = d.now() - t0
      d.onSend?.({ key: w.key, ms, bytes: size, result, attempt, ...(w.box ? { box: w.box } : {}) })
      if (result === 'success') return { status: 'shown', ms, tries: attempt }
      error = result
      if (waiting.has(w.box)) break                        // a newer picture is wanted for this box: do not spend time on this one
      if (attempt <= retries) await d.sleep(backoffMs * 2 ** (attempt - 1))
      if (waiting.has(w.box)) break
    }
    return { status: 'failed', error }
  }
  async function pump(): Promise<void> {
    try {
      for (;;) {
        const next = waiting.values().next()
        if (next.done) return
        const w = next.value; waiting.delete(w.box); flying = w
        const o = await sendOne(w)
        if (o.status === 'shown') shown.set(w.box, w.key); else shown.delete(w.box)   // after a failed send the box may hold the old picture, half of the new one, or nothing
        flying = null
        settle(w, o)
      }
    } finally { pumping = false }
  }
  return {
    /** Ask for a picture, in the image box `box` when the page has several. Resolves once, when it is on the lens, was
     *  replaced by a newer one for the same box, or failed. */
    show(key: string, bytes: () => Promise<Uint8Array>, box = ''): Promise<ImageOutcome> {
      return new Promise((resolve) => {
        const w = waiting.get(box), mine = flying && flying.box === box ? flying : null
        if (w && w.key !== key) { settle(w, { status: 'replaced' }); waiting.delete(box) }
        else if (w) { w.waiters.push(resolve); return }                              // the same picture is already waiting: share its answer
        if (mine && mine.key === key) { mine.waiters.push(resolve); return }         // …or is being sent now
        if (!mine && shown.get(box) === key) { resolve({ status: 'already' }); return }
        waiting.set(box, { box, key, bytes, waiters: [resolve] })
        if (!pumping) { pumping = true; running = pump() }
      })
    },
    /** the picture the host last confirmed (in `box`), or null */
    shown: (box = '') => shown.get(box) ?? null,
    /** Forget what is on the lens, in every box, so the next show() sends even the same picture (after the app returns to the foreground). */
    forget(): void { shown.clear() },
    /** resolves when nothing is waiting or in flight (for tests and for a last save before exit) */
    idle: async (): Promise<void> => { while (pumping) await running },
  }
}

// ---------- texts ----------

export interface TextSenderDeps {
  send: (id: number, name: string, content: string) => Promise<boolean>
  sleep: Sleep
  timeoutMs?: number   // default 5000
  retries?: number     // default 2
  backoffMs?: number   // default 300
  /** a text that could not be shown after every try */
  onFail?: (name: string, why: string) => void
}

/** Text boxes: one call at a time; per box only the newest text waits; a box counts as showing a text only after the host said yes. */
export function textSender(d: TextSenderDeps) {
  const timeoutMs = d.timeoutMs ?? 5000, retries = d.retries ?? 2, backoffMs = d.backoffMs ?? 300
  const sent = new Map<number, string>()                              // what the host confirmed, per box
  const waiting = new Map<number, { name: string; content: string }>()
  let pumping = false, running: Promise<void> = Promise.resolve()
  let flying: { id: number; content: string } | null = null          // the text that is being sent now
  let refused = 0                                                     // calls in a row that did not end in a yes, over all boxes
  // The loop is inside pump(), so `pumping` is cleared in the very step in which nothing is found waiting, as in the picture
  // queue above. (Until 0.2.3 the loop was a function of its own and the flag was cleared after awaiting it: for two steps
  // after the host's last answer the flag was still set with nothing running. A text set in exactly the second of those
  // steps waited until a later set() started the queue again: the next clock tick on a page with a running count, never on
  // a page where nothing else changes. Found by reading, 2026-12-08, and not seen in an app: in the simulator every answer
  // comes in a task of its own, so no app code runs between those steps (0 of 182 calls in one app's walk). A host that hands
  // over two answers in one task would reach it.)
  async function pump(): Promise<void> {
    try {
      for (;;) {
        const next = waiting.entries().next()
        if (next.done) return
        const [id, w] = next.value
        waiting.delete(id); flying = { id, content: w.content }
        let why = ''
        for (let attempt = 1; attempt <= 1 + retries; attempt++) {
          let ok = false
          try { const r = await within(d.send(id, w.name, w.content), timeoutMs, d.sleep, 'late' as const); ok = r === true; why = r === 'late' ? `no answer in ${timeoutMs} ms` : 'the host said no' }
          catch (e) { why = short(e) }
          if (ok) { sent.set(id, w.content); refused = 0; why = ''; break }
          sent.delete(id); refused++                                    // not known what the box shows now
          if (waiting.has(id)) { why = ''; break }                      // a newer text for this box is waiting: send that instead
          if (attempt <= retries) await d.sleep(backoffMs * 2 ** (attempt - 1))
          if (waiting.has(id)) { why = ''; break }
        }
        flying = null
        if (why) d.onFail?.(w.name, why)
      }
    } finally { pumping = false }
  }
  return {
    /** Show `content` in a box. Nothing is sent when the box already shows it. An empty text is sent as one space. */
    set(id: number, name: string, content: string): void {
      const c = content || ' ', onItsWay = flying && flying.id === id ? flying.content : null
      // Nothing to do when this text is being sent now, or is what the box shows and nothing else is on its way to the box.
      // (When another text is on its way, the box will show that one: this text must follow it, even though it is the one
      // the box showed last. The first version left the lens at the text in between: page 1 → 2 → 1, quickly, kept "2".)
      if (onItsWay === c || (onItsWay == null && sent.get(id) === c)) { waiting.delete(id); return }
      waiting.set(id, { name, content: c })
      if (!pumping) { pumping = true; running = pump() }
    },
    /** what a box is known to show (a page was just created with this text) */
    seed(id: number, content: string): void { sent.set(id, content || ' '); refused = 0 },
    /** Forget what every box shows, so the next set() sends again. */
    forget(): void { sent.clear() },
    /** How many calls in a row did not end in a yes (a no, an error, no answer), over all boxes. One text that the host
     *  will not take makes three; more than that, with no yes between them, and the host has most likely lost the page. */
    refusedInARow: () => refused,
    idle: async (): Promise<void> => { while (pumping) await running },
  }
}

// ---------- saved state ----------

export interface SaverDeps { write: (value: string) => Promise<boolean>; sleep: Sleep; timeoutMs?: number; retries?: number; backoffMs?: number; onFail?: (why: string) => void }

/** Saved state: one write at a time, in order, the newest value wins; a value counts as saved only after the host said yes,
 *  so a failed write is tried again by the next save() of the same value. */
export function saver(d: SaverDeps) {
  const timeoutMs = d.timeoutMs ?? 5000, retries = d.retries ?? 2, backoffMs = d.backoffMs ?? 500
  let saved: string | null = null, waiting: string | null = null, pumping = false, running: Promise<void> = Promise.resolve()
  // the loop is inside pump(), so `pumping` is cleared in the step in which nothing is found waiting (see textSender: until
  // 0.2.3 a value saved in the second step after the host's answer to the one before was not written until the next save)
  async function pump(): Promise<void> {
    try {
      while (waiting != null) {
        const v = waiting; waiting = null
        let why = ''
        for (let attempt = 1; attempt <= 1 + retries; attempt++) {
          let ok = false
          try { const r = await within(d.write(v), timeoutMs, d.sleep, 'late' as const); ok = r === true; why = r === 'late' ? `no answer in ${timeoutMs} ms` : 'the host said no' }
          catch (e) { why = short(e) }
          if (ok) { saved = v; why = ''; break }
          if (waiting != null) { why = ''; break }
          if (attempt <= retries) await d.sleep(backoffMs * 2 ** (attempt - 1))
          if (waiting != null) { why = ''; break }
        }
        if (why) d.onFail?.(why)
      }
    } finally { pumping = false }
  }
  return {
    save(value: string): void {
      if (waiting == null && !pumping && saved === value) return
      waiting = value
      if (!pumping) { pumping = true; running = pump() }
    },
    /** the value storage is known to hold (just read at launch) */
    seed(value: string | null): void { saved = value },
    saved: () => saved,
    idle: async (): Promise<void> => { while (pumping) await running },
  }
}

// ---------- a loop of frames ----------

export interface Frame { key: string; bytes: () => Promise<Uint8Array>; slotMs: number }
export interface LoopDeps {
  /** the frame to show now, or null when the loop's page is not shown (the loop then ends) */
  frame: () => Frame | null
  /** a number that changes whenever the loop must start over (another page, another frame set) */
  run: () => number
  show: (key: string, bytes: () => Promise<Uint8Array>) => Promise<ImageOutcome>
  /** move the state to the next frame; `ms` is how long this frame's slot really took */
  advance: (ms: number) => void
  now: () => number
  sleep: Sleep
  /** the wait after a frame that could not be sent, before it is tried again (default 1000 ms) */
  retryMs?: number
  /** a promise that resolves the next time the state the loop reads has changed (a gesture). The loop then looks again at
   *  once instead of sleeping out the slot of a frame that is no longer wanted. Without it, it looks when the slot ends. */
  woken?: () => Promise<void>
}

/** Plays frames one after another: each frame waits until the lens has it, then for the rest of its slot. A send slower than
 *  its slot makes the loop run late; it never skips a frame. Ends when frame() returns null. Never throws. */
export async function playLoop(d: LoopDeps): Promise<void> {
  for (;;) {
    const f = d.frame()
    if (!f) return
    const run = d.run(), t0 = d.now()
    let o: ImageOutcome
    try { o = await d.show(f.key, f.bytes) } catch (e) { o = { status: 'failed', error: short(e) } }
    if (d.run() !== run) continue                                    // the loop was restarted while this frame was on its way
    if (o.status === 'replaced') { await d.sleep(50); continue }     // something else took the lens for a moment: read the state again
    if (o.status === 'failed') { await d.sleep(d.retryMs ?? 1000); continue }   // the same frame again, not the next: nothing is skipped
    // the rest of the slot. A wake-up ends the wait early only when the loop was restarted or its page was left.
    for (let rest = f.slotMs - (d.now() - t0); rest > 0 && d.run() === run && d.frame(); rest = f.slotMs - (d.now() - t0)) await (d.woken ? Promise.race([d.sleep(rest), d.woken()]) : d.sleep(rest))
    if (d.run() !== run) continue
    if (!d.frame()) return
    d.advance(d.now() - t0)
  }
}
