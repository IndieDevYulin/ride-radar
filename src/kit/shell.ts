// shell — an app's life against a Host: the part every app needs, with nothing of any one app in it. No SDK and no DOM
// here: glasses.ts gives it the bridge (as a Host), the clock's wait and the files; test/kit/shell.test.ts gives it fakes.
// The app gives an AppDef: its state as pure functions (start, restore, save, gesture, tick, wake) and view(), which says
// what the lens shows for a state: which layout, the text of each box, which picture.
//
// What the reviewers check, and where it is here:
//   first screen not black       attach(): the page is created with def.first's text, before anything is read
//   root double tap              action('back'): def.back() one level up, or at the root host.exit(), the system's exit
//                                dialog. The app keeps running until the host's exit event, so "cancel" needs nothing
//   state remembered             persist() / attach(): saved through the host at every change, read back at launch
//   every gesture answers        the app's gesture() must change the view on every gesture (test it in the app)
//   locked phone                 tick(): what a tick does is read from the wall clock; glasses.ts calls it from two timers.
//                                On an iPhone the page may sleep while the phone is locked (Even's docs: "Do not assume
//                                JavaScript, timers, or connections keep running after background or lock"). Nothing here
//                                counts ticks, so nothing is lost; a tick that comes WAKE_MS or more after the one before
//                                means the page slept: def.wake() says so in the state, everything is sent again, and when
//                                the host has dropped the page meanwhile, the page is made again
//   the glasses' own menu        an app may put entries of its own into the menu the glasses open on a tap and then a hold
//                                (def.menu). They go with every page that is made; when they change, the page is made
//                                again with the new ones; a pick comes back by menu(id) and def.menuPick() answers it
// A view on another layout than the one the host holds rebuilds the page with that view's text, then sends its picture.
//
// A bridge is not yet glasses. In a plain desktop browser the SDK's waitForEvenAppBridge() resolves at once, and its bridge
// refuses every call ("invalid", false). So the glasses count as there only when the bridge has taken a page from us. Until
// then the phone page runs alone on the browser's storage, says so once, and the bridge is tried again every REPAIR_MS,
// quietly: real glasses that were not ready are picked up then, and the state saved on them is read.
import { checkMenu, checkPage, imageQueue, playLoop, saver, textSender, within, type Host, type ImageSendRecord, type MenuItem, type PageSpec, type Sleep } from './transport.ts'
import { span } from './timers.ts'

export type Gesture = 'up' | 'down' | 'tap'
export type Action = Gesture | 'back' | 'long' | 'release' | 'foreground' | 'background' | 'exit' | 'unknown'

/** A picture: `key` is its name on the lens (two pictures with one key are the same picture), `file` is what deps.png reads. */
export interface Picture { key: string; file: string }
/** What the lens shows for a state. */
export interface View {
  /** which of the app's layouts (AppDef.layouts) */
  layout: string
  /** the text of that layout's text boxes, by box name */
  text: Record<string, string>
  /** items for a native ListBox in the layout, when the layout uses one */
  list?: string[]
  /** key controlling when a native ListBox rebuilds the page (defaults to JSON.stringify(list) when list is set) */
  listKey?: string
  /** the picture for the layout's image box, or for its first one. Null or absent: the app's blank picture (AppDef.blank) */
  picture?: Picture | null
  /** a layout with several image boxes: the picture of each, by the box's name. The first box may be named here in place of
   *  `picture`. A box that is not named is sent nothing, and a box that was never sent may show anything: name a picture for
   *  every box, a blank one of the box's size where it is empty */
  pictures?: Record<string, Picture | null>
}
/** Frames played one after another in the layout's image box, its first when it has several (transport.ts, playLoop). */
export interface Loop<S> {
  /** the frame to show now, or null when the state shows no loop */
  frame: (s: S, now: number) => (Picture & { slotMs: number }) | null
  /** a number that changes whenever the loop must start over */
  run: (s: S) => number
  /** the state at the next frame. `ms` is how long this frame's slot really took; null when the page slept inside it */
  advance: (s: S, ms: number | null) => S
}
export interface AppDef<S> {
  /** the page layouts by name: the boxes, given the texts. Each has exactly one capture box, and at most four image boxes
   *  (View.pictures names their pictures; one picture is sent at a time, whatever its box) */
  layouts: Record<string, (text: Record<string, string>, list?: string[]) => PageSpec>
  /** the first screen. It goes up at once, before anything is read, so its text must not be empty: never a black lens */
  first: View
  /** sent when a layout has an image box and the view names no picture (an image box that was never sent may show anything) */
  blank?: Picture
  /** storage keys. The state is saved under the first; at launch the first one that holds something is read (the keys of
   *  older versions come after it) */
  saveKeys: string[]
  /** read what the pages need before they can be shown (a manifest). The first screen does not wait for it */
  load?: () => Promise<void>
  start: () => S
  /** a saved string back into a state; anything missing or broken must fall back to start values, never throw */
  restore: (raw: string | null, now: number) => S
  save: (s: S) => string
  gesture: (s: S, g: Gesture, now: number, index?: number) => S
  /** double tap: the state one level up, or null at the root (the shell then asks the host for the exit dialog).
   *  Absent: every double tap is at the root */
  back?: (s: S, now: number) => S | null
  /** the clock, about once a second, twice when both timers run: read everything from `now`, never count calls */
  tick: (s: S, now: number) => { state: S; changed: boolean }
  /** the page was asleep for `away` ms and has just woken: mark it in the state, so the view can say so */
  wake: (s: S, away: number) => S
  view: (s: S, now: number) => View
  loop?: Loop<S>
  /** The app's entries in the glasses' own menu (Even's contextual menu: a tap, then a hold), for a state. None, or an
   *  empty list: the app has no entries. At most ten, each with an id of its own (a whole number from 1) and a name of at
   *  most 32 bytes (transport.ts, checkMenu); entries that break a rule are left out, all of them, and the notes say so.
   *  They go with every page that is made. When they change (another name, another id, another order) the page is made
   *  again with the new ones, so a name can say what a pick does now ("Units: use feet"). Making the page again
   *  empties its image boxes and every picture is sent again: do not let the entries change with the clock */
  menu?: (s: S, now: number) => MenuItem[]
  /** A pick in that menu: the state after it. `id` is the picked entry's. A pick may come late, after the entries have
   *  changed: give each thing a pick can do an id of its own, so that a late pick still does what its entry said.
   *  Absent: a pick changes nothing */
  menuPick?: (s: S, id: number, now: number) => S
}
export interface ShellDeps {
  now: () => number
  /** a wait that ends by whichever of the page's and the worker's timer fires first (glasses.ts) */
  sleep: Sleep
  /** a picture file's bytes; must throw when the file cannot be read */
  png: (file: string) => Promise<Uint8Array>
  /** where the state is kept when there are no glasses (a plain browser) */
  local: { read: () => string | null; write: (v: string) => void }
  /** the phone page. `preview` gets every picture that is sent; `box` is the image box's name when it is not the layout's
   *  first. `glasses` is told true when the glasses have taken our page, and false when the phone page runs alone
   *  (no bridge, or a bridge that takes nothing): the page's own keys should work only then */
  ui: { lens: (v: View) => void; preview: (png: Uint8Array, box?: string) => void; note: (s: string) => void; sent: (r: ImageSendRecord) => void; glasses?: (on: boolean) => void }
}

export const WAKE_MS = 10000     // no clock tick for this long: the page was asleep
export const REPAIR_MS = 5000    // after a failed send, the lens is brought back in line this often
export const LOST_AFTER = 6      // this many text calls in a row without a yes (two texts, three tries each): the host has lost our page
export const CALL_MS = 5000      // a host call with no answer after this long counts as failed
const CREATE = ['created', 'invalid', 'oversize', 'out of memory']
const short = (e: unknown) => String(e instanceof Error ? e.message : e).slice(0, 80)

export function createShell<S>(def: AppDef<S>, d: ShellDeps) {
  let host: Host | null = null
  let state: S = def.start()
  let ready = false       // what the pages need and the saved state are in: the pages can be shown
  let pageUp = false      // the host has taken our page
  let stopped = false     // the host said the app has exited
  let acted = false       // the user has made a gesture (a state read late from the host must not undo it)
  let dirty = false, repairedAt = 0, raising: Promise<boolean> | null = null
  let made = false        // the host has taken a page from us before: from then on the page is rebuilt, never created again.
                          // Until then the bridge is not known to have glasses behind it: nothing is saved through it
  let alone = false       // the bridge has refused its first page: the phone page runs alone and the bridge is tried again
  let remadeAt = 0        // when the page was last made again because its texts were refused
  let tickedAt = 0        // the last clock tick; a long silence before the next one means the page was asleep
  let layoutUp: string | null = null                          // the layout of the page the host holds
  let menuUp = ''                                             // …and the menu entries that went with it (menuKey)
  let listUp = ''                                             // …and the native list items that went with it (listKeyOf)
  let imageBox: { id: number; name: string } | null = null    // …its image box (the first, when it has several)
  const moreBoxes = new Map<string, number>()                 // …and its other image boxes: name → id
  const early: ((s: S) => S)[] = []                           // update() calls that came before the saved state was read
  const note = (s: string) => d.ui.note(s)

  const text = textSender({ sleep: d.sleep, timeoutMs: CALL_MS, send: async (id, name, c) => (host && pageUp ? host.text(id, name, c) : true),
    onFail: (name, why) => { dirty = true; note(`text ${name}: ${why}`) } })
  const images = imageQueue({ now: d.now, sleep: d.sleep, onSend: (r) => d.ui.sent(r),
    send: async (png, _key, box) => {
      const b = box ? (moreBoxes.has(box) ? { id: moreBoxes.get(box)!, name: box } : null) : imageBox
      d.ui.preview(png, box || undefined)
      return host && pageUp && b ? host.image(b.id, b.name, png) : 'success'
    } })
  const store = saver({ sleep: d.sleep, timeoutMs: CALL_MS, onFail: (why) => { dirty = true; note(`save: ${why}`) },
    write: async (v) => { if (host && made) return host.write(def.saveKeys[0]!, v); d.local.write(v); return true } })

  // picture files, read once. A read that fails is not kept, so the next try reads the file again.
  const files = new Map<string, Promise<Uint8Array>>()
  const bytes = (file: string): Promise<Uint8Array> => {
    let p = files.get(file)
    if (!p) { p = d.png(file); files.set(file, p); p.catch(() => files.delete(file)) }
    return p
  }
  const viewNow = (): View => (ready ? def.view(state, d.now()) : def.first)
  const specOf = (v: View): PageSpec => {
    const f = def.layouts[v.layout]
    if (f) return f(v.text, v.list)
    note(`the app has no layout "${v.layout}"`)
    return def.layouts[def.first.layout]!(def.first.text, def.first.list)
  }

  // the app's menu entries for the present state, and one string that is the same exactly when two lists are
  const menuNow = (): MenuItem[] => def.menu?.(state, d.now()) ?? []
  const menuKey = (m: MenuItem[]): string => JSON.stringify(m.map((i) => [i.id, i.name]))
  const listKeyOf = (v: View): string => (v.listKey != null ? v.listKey : v.list ? JSON.stringify(v.list) : '')

  let looping = false, wakeLoop: (() => void) | null = null
  function startLoop(): void {
    const L = def.loop
    if (looping || !L) return
    looping = true
    void playLoop({
      now: d.now, sleep: d.sleep, run: () => L.run(state), show: (key, b) => images.show(key, b),
      woken: () => new Promise<void>((r) => { wakeLoop = r }),
      frame: () => {
        if (stopped) return null
        const f = L.frame(state, d.now())
        return f ? { key: f.key, bytes: () => bytes(f.file), slotMs: f.slotMs } : null
      },
      advance: (ms) => {
        const slept = tickedAt > 0 && d.now() - tickedAt >= WAKE_MS    // the page slept inside this slot and the clock has not ticked yet: not a measurement
        state = L.advance(state, slept ? null : ms); show()
      },
    }).finally(() => { looping = false; if (ready && !stopped && L.frame(state, d.now())) startLoop() })
  }

  /** The state onto the lens and the phone page. Texts and pictures that the lens already shows are not sent again. */
  function show(): void {
    if (!ready || stopped) return
    const v = def.view(state, d.now())
    d.ui.lens(v)
    // another layout, or other menu entries: the page is rebuilt with this view's text and the present entries, then
    // show() runs again for the picture
    if (host && pageUp && (v.layout !== layoutUp || listKeyOf(v) !== listUp || (def.menu != null && menuKey(menuNow()) !== menuUp))) {
      pageUp = false
      void raise().then((ok) => { if (ok) show() })
      return
    }
    const spec = specOf(v)
    for (const b of spec) if (b.kind === 'text' && !b.capture) text.set(b.id, b.name, b.content)
    const boxes = spec.filter((b) => b.kind === 'image'), first = boxes[0]
    const told = (key: string) => (o: { status: string; error?: string }) => { if (o.status === 'failed') { dirty = true; note(`picture ${key}: ${o.error}`) } }
    // the other image boxes of the layout, each with the picture the view names for it
    for (const b of boxes.slice(1)) { const p = v.pictures?.[b.name]; if (p) void images.show(p.key, () => bytes(p.file), b.name).then(told(p.key)) }
    if (def.loop?.frame(state, d.now())) { startLoop(); return }       // the loop sends its frames itself, one per slot
    const pic = v.picture ?? (first ? v.pictures?.[first.name] : null) ?? def.blank
    if (!pic || !first) return
    void images.show(pic.key, () => bytes(pic.file)).then(told(pic.key))
  }
  function persist(): void { if (ready) store.save(def.save(state)) }

  /** Give the host our page, in the layout of the present view. The first time it is created, and when the host will not
   *  (it has one already, after a reload) it is rebuilt. Once the host has taken a page from us it is rebuilt (Even's docs:
   *  the start page is created once), and created only when the host will not rebuild (it has lost the page altogether). */
  function raise(): Promise<boolean> {
    if (raising) return raising
    const h = host
    if (!h) return Promise.resolve(false)
    raising = (async () => {
      // Nothing of ours may be on its way while the page is made: a text or a picture that lands after it would be on the
      // lens without our knowing. (pageUp is false here, so nothing new is sent meanwhile.)
      await within(Promise.all([text.idle(), images.idle()]), CALL_MS, d.sleep, null)
      const v = viewNow(), spec = specOf(v), bad = checkPage(spec)
      if (bad.length) note(`page: ${bad.join('; ')}`)
      // The app's menu entries go with the page. Entries that break a rule would make the host refuse the whole page, and
      // the lens would stay black for the sake of a menu: they are left out and the notes say why.
      const wanted = menuNow(), badMenu = checkMenu(wanted), menu = wanted.length && !badMenu.length ? wanted : undefined
      if (badMenu.length) note(`menu: ${badMenu.join('; ')}. The page is made without the app's menu entries`)
      const create = async (): Promise<string> => { try { const r = await within(h.createPage(spec, menu), CALL_MS, d.sleep, -1); return r === 0 ? '' : r === -1 ? 'no answer' : (CREATE[r] ?? String(r)) } catch (e) { return short(e) } }
      const rebuild = async (): Promise<string> => { try { const r = await within(h.rebuildPage(spec, menu), CALL_MS, d.sleep, 'late' as const); return r === true ? '' : r === 'late' ? 'no answer' : 'said no' } catch (e) { return short(e) } }
      let why = made ? await rebuild() : await create()
      if (why) { const second = made ? await create() : await rebuild(); why = second ? (made ? `rebuild: ${why}, and create: ${second}` : `${why}, and rebuild ${second}`) : '' }
      const ok = !why
      pageUp = ok
      text.forget(); images.forget()
      if (ok) {
        if (!made) { d.ui.glasses?.(true); if (alone) note('the glasses took the page') }
        made = true; alone = false; layoutUp = v.layout; menuUp = menuKey(wanted); listUp = listKeyOf(v)
        const [box, ...more] = spec.filter((b) => b.kind === 'image'); imageBox = box ? { id: box.id, name: box.name } : null
        moreBoxes.clear(); for (const b of more) moreBoxes.set(b.name, b.id)
        for (const b of spec) if (b.kind === 'text') text.seed(b.id, b.content)
      } else {
        dirty = true                      // the clock tries again every REPAIR_MS
        if (made) note(`the lens page was not made: ${why}`)
        else if (!alone) {                // the bridge has never taken a page: said once, then tried again quietly
          alone = true
          note(`the lens page was not made: ${why}. No glasses took it: the phone page runs alone, and the glasses are tried again every ${REPAIR_MS / 1000} s`)
          d.ui.glasses?.(false)
        }
      }
      return ok
    })().finally(() => { raising = null })
    return raising
  }

  /** Send everything again: after the app comes back to the foreground, or wakes, the lens may not hold what was last sent. */
  async function resync(): Promise<void> {
    stopped = false
    if (host && !pageUp) { const first = !made; if ((await raise()) && first) { await adopt(); return } }
    text.forget(); images.forget()
    show()
  }
  function restored(raw: string | null): void {
    state = def.restore(raw, d.now())
    for (const f of early) state = f(state)
    early.length = 0
  }
  /** The bridge has just taken its first page from us: there are glasses. Read the state saved on them (unless the user has
   *  already acted here), save ours there from now on, and send everything. */
  async function adopt(): Promise<void> {
    const h = host!
    await loaded
    if (!acted) {
      let raw: string | null = null
      try { for (const k of def.saveKeys) { raw = (await within(h.read(k), CALL_MS, d.sleep, '')) || null; if (raw) break } } catch (e) { note(`load: ${short(e)}`) }
      // What is saved on the glasses wins. When nothing is saved there and the phone page already runs (it ran alone until
      // now), the state it shows stays: there is nothing to put in its place.
      if (!acted && (raw || !ready)) restored(raw)
    }
    ready = true
    store.seed(null)        // whatever was saved before (in the browser's storage) is not in the host's storage
    persist()
    await resync()
  }
  /** No glasses (yet): the phone page alone, with the browser's storage. */
  async function runAlone(): Promise<void> {
    await loaded
    if (ready) return
    restored(d.local.read())
    ready = true
    show()
  }
  /** Try for the page again. When it is the first page the bridge takes, the glasses are adopted; else the lens is shown. */
  function again(): void { const first = !made; void raise().then((ok) => { if (ok) { if (first) void adopt(); else show() } }) }

  let loaded: Promise<void> = Promise.resolve()
  return {
    /** Start reading what the pages need. Call first; nothing here waits for the glasses. */
    start(): void { loaded = (def.load ? def.load() : Promise.resolve()).catch((e) => note(`load: ${short(e)}`)) },
    /** A bridge is there (at launch, or later). The first screen goes up at once, with text. When the bridge takes it, the
     *  glasses are there. When it does not, the phone page runs alone and the bridge is tried again by the clock. */
    async attach(h: Host): Promise<void> {
      host = h
      if (await raise()) await adopt()
      else await runAlone()
    },
    /** No bridge after the wait: run on the phone page alone, with the browser's storage. */
    async noGlasses(): Promise<void> {
      if (host) return
      d.ui.glasses?.(false)
      await runAlone()
    },
    /** An event from the ring, the glasses or the host. */
    action(a: Action, index?: number): void {
      switch (a) {
        case 'up': case 'down': case 'tap':
          if (!ready || stopped) return
          acted = true
          state = def.gesture(state, a, d.now(), index)
          persist(); show()
          wakeLoop?.()            // a loop that is waiting out a frame's slot looks at the new state now
          return
        case 'back': {
          const up = ready && !stopped && def.back ? def.back(state, d.now()) : null
          if (up != null) { acted = true; state = up; persist(); show(); wakeLoop?.(); return }
          if (host && made) host.exit().catch((e) => note(`exit: ${short(e)}`)); else note('double tap: the exit dialog (no glasses here)')
          return
        }
        // Even's docs ("The menu is a foreground overlay"): with a menu declared, "enter" also comes when the host's menu opens
        // over the page and "exit" when it goes away. So "enter" only sends again and "exit" only saves: harmless however often.
        case 'foreground': void resync(); return
        case 'background': persist(); return
        case 'exit': persist(); stopped = true; wakeLoop?.(); return
        default: return
      }
    },
    /** The wearer picked one of the app's entries in the glasses' own menu (glasses.ts, connect). The app's menuPick()
     *  answers it; the state is saved and shown, and when the entries are other ones now, the page is made again. */
    menu(id: number): void {
      if (!ready || stopped || !def.menuPick) return
      acted = true
      state = def.menuPick(state, id, d.now())
      persist(); show(); wakeLoop?.()
    },
    /** Something from outside changes the state (a fetch came back): the new state is saved and shown. */
    update(f: (s: S) => S): void {
      if (!ready) { early.push(f); return }     // the saved state is not read yet: applied right after it is
      if (stopped) return
      state = f(state)
      persist(); show(); wakeLoop?.()
    },
    /** The clock, about once a second, from either timer. */
    tick(): void {
      const now = d.now(), away = tickedAt ? now - tickedAt : 0
      tickedAt = now
      if (!ready || stopped) return
      const r = def.tick(state, now)
      state = r.state
      if (away >= WAKE_MS) {
        // The page was asleep. The state is right already (it was just read from the wall clock); what the lens holds is not
        // known, so the lens gets everything again and says that the page slept, and a loop starts its slot again.
        state = def.wake(state, away)
        note(`slept ${span(away)}: everything is sent to the lens again`)
        persist(); wakeLoop?.()
        void resync()
        return
      }
      if (r.changed) { show(); persist() }
      if (host && pageUp && text.refusedInARow() >= LOST_AFTER && now - remadeAt >= REPAIR_MS) {
        // Text after text is refused: it is not one text that is wrong, the host has most likely lost our page (it can
        // while the phone page sleeps). Sending the texts again would fail for ever, so the page is made again.
        remadeAt = now; repairedAt = now; dirty = false; pageUp = false
        note('texts are refused: the lens page is made again')
        void raise().then((ok) => { if (ok) show() })
      } else if (dirty && now - repairedAt >= REPAIR_MS) {   // something did not reach the lens or the storage: try again, at a slow pace
        dirty = false; repairedAt = now
        if (host && !pageUp) again()
        else { show(); persist() }
      }
    },
    /** The phone page was hidden or shown (document.visibilitychange). */
    visible(v: boolean): void { if (v) void resync(); else persist() },
    state: () => state,
    /** resolves when nothing is on its way to the glasses (tests) */
    idle: async (): Promise<void> => { await raising; await text.idle(); await images.idle(); await store.idle() },
  }
}
export type Shell<S> = ReturnType<typeof createShell<S>>
