// The kit's shell with a small app of this file's own: two layouts, a way down into a list and back, and a value that
// comes from outside. A real app's life on the same shell is tested in that app (its test/run.test.ts).
import test from 'node:test'
import assert from 'node:assert/strict'
import { sideLayout, textLayout } from '../../src/kit/layouts.ts'
import { createShell, type AppDef, type View } from '../../src/kit/shell.ts'
import { checkPage, type TextBox } from '../../src/kit/transport.ts'
import { fakeClock, fakeHost, type HostOpts } from './fakes.ts'

interface Toy { n: number; at: 'home' | 'list' | 'detail'; data: string | null; woke: number | null }
const START: Toy = { n: 0, at: 'home', data: null, woke: null }
const toy = (over: Partial<AppDef<Toy>> = {}): AppDef<Toy> => ({
  layouts: { side: sideLayout, text: textLayout },
  first: { layout: 'side', text: { head: 'Toy', caption: 'Starting…', line: 'tap: list' } },
  blank: { key: 'blank', file: 'p255.png' },
  saveKeys: ['toy.state', 'toy.state.v1'],
  start: () => START,
  restore: (raw) => { try { const j = JSON.parse(raw ?? 'null'); return j && typeof j.n === 'number' ? { ...START, n: j.n, at: ['home', 'list', 'detail'].includes(j.at) ? j.at : 'home' } : START } catch { return START } },
  save: (s) => JSON.stringify({ n: s.n, at: s.at }),
  gesture: (s, g) => (g === 'tap' ? { ...s, woke: null, at: s.at === 'home' ? 'list' : 'detail' } : { ...s, woke: null, n: s.n + (g === 'down' ? 1 : -1) }),
  back: (s) => (s.at === 'home' ? null : { ...s, at: s.at === 'detail' ? 'list' : 'home' }),
  tick: (s) => ({ state: s, changed: false }),
  wake: (s, away) => ({ ...s, woke: away }),
  view: (s): View => (s.at === 'home'
    ? { layout: 'side', text: { head: 'Home', caption: `n = ${s.n}${s.data ? `\n${s.data}` : ''}`, line: s.woke ? 'slept' : 'tap: list' }, picture: s.n >= 0 ? { key: `p${s.n}`, file: `p${s.n}.png` } : null }
    : { layout: 'text', text: { head: s.at === 'list' ? 'List' : 'Detail', body: `row ${s.n}${s.data ? ` · ${s.data}` : ''}`, line: 'double tap: back' } }),
  ...over,
})
function rig(o: HostOpts & { def?: Partial<AppDef<Toy>>; local?: string } = {}) {
  const c = fakeClock(), h = fakeHost(c, o), notes: string[] = [], local: { v: string | null } = { v: o.local ?? null }, seen: View[] = [], glasses: boolean[] = []
  const app = createShell(toy(o.def), { now: c.now, sleep: c.sleep, local: { read: () => local.v, write: (v) => { local.v = v } },
    png: async (file) => new Uint8Array([Number(/\d+/.exec(file)![0])]),
    ui: { lens: (v) => seen.push(v), preview: () => {}, note: (s) => notes.push(s), sent: () => {}, glasses: (on) => glasses.push(on) } })
  const act = async (...as: Parameters<typeof app.action>[0][]) => { for (const a of as) { app.action(a); await c.run(400) } }
  return { c, h, app, notes, local, seen, glasses, act }
}
async function started(o: Parameters<typeof rig>[0] = {}) { const r = rig(o); r.app.start(); void r.app.attach(r.h.host); await r.c.run(2000); return r }

test('first screen: the page is created at once with the first view\'s text; then the saved state is shown; every layout keeps the page rules', async () => {
  const r = rig({ storage: { 'toy.state': '{"n":3,"at":"home"}' } }); r.app.start(); void r.app.attach(r.h.host)
  await r.c.run(10)
  assert.deepEqual(r.h.calls.map((k) => k.what), ['create'])
  const texts = r.h.of('create')[0]!.page!.filter((b): b is TextBox => b.kind === 'text' && !b.capture)
  assert.deepEqual(texts.map((t) => t.content), ['Toy', 'Starting…', 'tap: list'])
  await r.c.run(2000)
  assert.equal(r.h.page.text.caption, 'n = 3'); assert.equal(r.h.page.image, 3); assert.deepEqual(r.notes, [])
  for (const [name, f] of Object.entries(toy().layouts)) assert.deepEqual(checkPage(f({ head: 'a', caption: 'b', body: 'c', line: 'd' })), [], name)
})

test('another layout: the page is rebuilt once with the new view\'s text, nothing is sent to an image box that is not there, and back on the first layout the picture is sent again', async () => {
  const r = await started()
  assert.equal(r.h.page.image, 0); const images = r.h.of('image').length
  await r.act('tap')                                    // Home (picture and caption) → List (text over the whole width)
  assert.equal(r.h.of('rebuild').length, 1); assert.equal(r.h.of('create').length, 1)
  assert.deepEqual(r.h.page.spec!.map((b) => b.name), ['cap', 'head', 'body', 'line'])
  assert.deepEqual([r.h.page.text.head, r.h.page.text.body, r.h.page.text.line], ['List', 'row 0', 'double tap: back'])
  assert.equal(r.h.of('image').length, images, 'this layout has no image box: no picture is sent')
  await r.act('down')                                   // a change inside the layout is a text update, not a rebuild
  assert.equal(r.h.of('rebuild').length, 1); assert.equal(r.h.page.text.body, 'row 1')
  await r.act('back')                                   // back to Home: the first layout again
  assert.equal(r.h.of('rebuild').length, 2); assert.equal(r.h.page.text.head, 'Home'); assert.equal(r.h.page.text.caption, 'n = 1')
  assert.equal(r.h.page.image, 1, 'a rebuilt page has an empty image box: the picture is sent again')
  assert.deepEqual(r.notes, []); assert.deepEqual(r.h.mostAtOnce(), { text: 1, image: 1 })
})

test('a layout with several image boxes: every box gets the picture the view names for it, one send at a time; a box whose picture stays is not sent again; after the page is made again all are', async () => {
  // a grid page: three image boxes (the first is `picture`'s), the kit's text layout's boxes around them
  const grid = (t: Record<string, string>) => [...textLayout(t), { kind: 'image' as const, id: 10, name: 'a', x: 8, y: 40, w: 64, h: 141 }, { kind: 'image' as const, id: 11, name: 'b', x: 8, y: 190, w: 64, h: 60 }, { kind: 'image' as const, id: 12, name: 'c', x: 292, y: 40, w: 64, h: 141 }]
  const pic = (n: number) => ({ key: `p${n}`, file: `p${n}.png` }), previews: string[] = []
  const def = toy({ layouts: { side: sideLayout, text: textLayout, grid },
    view: (s): View => (s.at === 'home' ? { layout: 'side', text: { head: 'Home', caption: 'x', line: 'tap: grid' }, picture: pic(1) }
      : { layout: 'grid', text: { head: 'Grid', body: `page ${s.n}`, line: 'scroll' }, picture: pic(10 + s.n), pictures: { b: pic(20), c: s.n % 2 ? null : pic(30 + s.n) } }) })
  const c = fakeClock(), h = fakeHost(c), notes: string[] = []
  const app = createShell(def, { now: c.now, sleep: c.sleep, local: { read: () => null, write: () => {} }, png: async (file) => new Uint8Array([Number(/\d+/.exec(file)![0])]),
    ui: { lens: () => {}, preview: (_png, box) => previews.push(box ?? 'first'), note: (s) => notes.push(s), sent: () => {} } })
  const act = async (...as: Parameters<typeof app.action>[0][]) => { for (const a of as) { app.action(a); await c.run(600) } }
  app.start(); void app.attach(h.host); await c.run(2000)
  assert.deepEqual(checkPage(grid({ head: 'h', body: 'b', line: 'l' })), [])
  await act('tap')                                      // Home → the grid: the page is rebuilt, then three pictures
  assert.equal(h.of('rebuild').length, 1); assert.deepEqual(h.page.images, { a: 10, b: 20, c: 30 }); assert.equal(h.mostAtOnce().image, 1)
  const sent = () => h.of('image').map((k) => k.name).join(' ')
  const before = h.of('image').length
  await act('down')                                     // page 1: a changes, b stays, c is not named
  assert.deepEqual(h.page.images, { a: 11, b: 20, c: 30 }, 'a box the view does not name is sent nothing and keeps what it had')
  assert.equal(h.of('image').length, before + 1, `only the box whose picture changed is sent: ${sent()}`)
  await act('down')                                     // page 2: a and c change
  assert.deepEqual(h.page.images, { a: 12, b: 20, c: 32 }); assert.equal(h.of('image').length, before + 3)
  await act('foreground')                               // the app is in front again: everything is sent again, to every box
  assert.equal(h.of('image').length, before + 6); assert.deepEqual(h.page.images, { a: 12, b: 20, c: 32 })
  assert.ok(previews.includes('b') && previews.includes('c') && previews.includes('first'), 'the phone page is told which box a picture is for')
  assert.deepEqual(notes, []); assert.equal(h.mostAtOnce().image, 1, 'never two pictures on their way at once')
})

test('a layout change while a picture is on its way waits for it; a quick change there and back ends on the right layout', async () => {
  const r = await started({ ms: { image: 300 } })
  r.app.action('down'); await r.c.run(50)               // picture p1 is on its way…
  r.app.action('tap'); r.app.action('back'); await r.c.run(3000)   // …List and straight back to Home
  assert.deepEqual(r.h.page.spec!.map((b) => b.name), ['cap', 'img', 'head', 'caption', 'line'])
  assert.equal(r.h.page.text.caption, 'n = 1'); assert.equal(r.h.page.image, 1); assert.deepEqual(r.notes, [])
})

test('double tap: one level up inside the app, and at the root the host\'s exit dialog', async () => {
  const r = await started(); await r.act('tap', 'tap')
  assert.equal(r.h.page.text.head, 'Detail')
  await r.act('back'); assert.equal(r.h.page.text.head, 'List'); await r.act('back'); assert.equal(r.h.page.text.head, 'Home')
  assert.equal(r.h.of('exit').length, 0, 'not at the root yet: no exit dialog')
  await r.act('back'); assert.equal(r.h.of('exit').length, 1)
  assert.equal(JSON.parse(r.h.storage['toy.state']!).at, 'home', 'the level is part of the saved state')
  // an app without back(): every double tap is at the root
  const s = await started({ def: { back: undefined } }); await s.act('tap', 'back'); assert.equal(s.h.of('exit').length, 1)
})

test('update(): a value from outside (a fetch) is saved and shown; one that comes before the saved state is read is applied after it, not lost', async () => {
  const r = rig({ storage: { 'toy.state': '{"n":5,"at":"home"}' }, ms: { read: 500 } }); r.app.start(); void r.app.attach(r.h.host)
  await r.c.run(100)
  r.app.update((s) => ({ ...s, data: 'early' }))        // the saved state is still being read
  await r.c.run(2000)
  assert.equal(r.h.page.text.caption, 'n = 5\nearly', 'the saved state, and the early value on top of it')
  r.app.update((s) => ({ ...s, data: 'late' })); await r.c.run(300)
  assert.equal(r.h.page.text.caption, 'n = 5\nlate'); assert.deepEqual(r.notes, [])
})

test('saved state: written under the first key; at launch the first key that holds something is read', async () => {
  const r = await started({ storage: { 'toy.state.v1': '{"n":7,"at":"list"}' } })
  assert.deepEqual(r.h.of('read').map((k) => k.key), ['toy.state', 'toy.state.v1']); assert.equal(r.h.page.text.body, 'row 7')
  assert.equal(JSON.parse(r.h.storage['toy.state']!).n, 7)
  const s = await started({ storage: { 'toy.state': '{"n":2,"at":"home"}', 'toy.state.v1': '{"n":7,"at":"list"}' } })
  assert.deepEqual(s.h.of('read').map((k) => k.key), ['toy.state']); assert.equal(s.h.page.text.caption, 'n = 2')
})

test('a view with no picture gets the app\'s blank picture; a view that names a layout the app does not have is reported and the lens is not left black', async () => {
  const r = await started(); await r.act('up')          // n = -1: this view names no picture
  assert.equal(r.h.page.image, 255)
  const s = await started({ def: { view: () => ({ layout: 'nope', text: {} }) } })
  assert.match(s.notes.join('|'), /the app has no layout "nope"/); assert.equal(s.h.page.text.head, 'Toy')
})

test('asleep on a layout without a picture: on waking every text of that layout is sent again and the view says that the page slept', async () => {
  const r = await started(); await r.act('tap')
  r.app.tick(); await r.c.run(1000)
  const n = r.h.calls.length; r.h.page.text = {}
  r.c.asleep(5 * 60000); r.app.tick(); await r.c.run(1000)
  assert.deepEqual(r.h.calls.slice(n).filter((k) => k.what === 'text').map((k) => k.name).sort(), ['body', 'head', 'line'])
  assert.equal(r.app.state().woke, 301000); assert.deepEqual(r.notes, ['slept 5 min 1 s: everything is sent to the lens again'])
})

// ---------- a bridge is not yet glasses ----------
// In a plain desktop browser SDK 0.0.16's waitForEvenAppBridge() resolves at once, and its bridge refuses every call:
// "invalid" for the page, false for a rebuild, a text and a save (seen in headless Chrome, 2026-12-08).

test('a bridge that takes nothing is not glasses: the phone page runs alone on the browser\'s storage and says so once; the bridge is asked for nothing but the page, every 5 s (was: "glasses connected", a note every 5 s, nothing saved, the keys dead)', async () => {
  const r = rig({ local: '{"n":4,"at":"home"}' })
  r.h.plan.create = () => 1; r.h.plan.rebuild = () => false; r.h.plan.text = () => false; r.h.plan.image = () => 'imageException'; r.h.plan.write = () => false; r.h.plan.read = () => ''
  r.app.start(); void r.app.attach(r.h.host); await r.c.run(2000)
  assert.deepEqual(r.glasses, [false], 'the phone page is told: no glasses')
  assert.equal(r.notes.length, 1); assert.match(r.notes[0]!, /^the lens page was not made: invalid, and rebuild said no\. No glasses took it: the phone page runs alone/)
  assert.equal(r.seen.at(-1)!.text.caption, 'n = 4', 'the state kept in the browser is on the phone page')
  await r.act('down'); assert.equal(JSON.parse(r.local.v!).n, 5, 'a gesture (the page\'s keys) is saved in the browser\'s storage')
  await r.act('back'); assert.equal(r.h.of('exit').length, 0); assert.equal(r.notes.at(-1), 'double tap: the exit dialog (no glasses here)')
  for (let i = 0; i < 30; i++) { r.app.tick(); await r.c.run(1000) }
  assert.equal(r.notes.length, 2, 'half a minute later: not one more note')
  assert.deepEqual([...new Set(r.h.calls.map((k) => k.what))].sort(), ['create', 'rebuild'], 'no text, picture, save or read is asked of a bridge that never took a page')
  const tries = r.h.of('create').length; assert.ok(tries >= 5 && tries <= 8, `${tries} tries for the page in 33 s`)
  assert.deepEqual(r.glasses, [false]); assert.equal(r.seen.at(-1)!.text.caption, 'n = 5')
})

test('glasses that were not ready at first are picked up by the clock: the state saved on them is read, the lens gets everything, and saves go to them from then on', async () => {
  const r = rig({ storage: { 'toy.state': '{"n":9,"at":"home"}' } }); let there = false
  r.h.plan.create = () => (there ? undefined : 1); r.h.plan.rebuild = () => (there ? undefined : false)
  r.app.start(); void r.app.attach(r.h.host); await r.c.run(2000)
  assert.deepEqual(r.glasses, [false]); assert.equal(r.seen.at(-1)!.text.caption, 'n = 0'); assert.equal(r.h.of('read').length, 0)
  there = true
  for (let i = 0; i < 7; i++) { r.app.tick(); await r.c.run(1000) }
  assert.deepEqual(r.glasses, [false, true]); assert.equal(r.notes.at(-1), 'the glasses took the page')
  assert.equal(r.h.page.text.caption, 'n = 9', 'what was saved on the glasses'); assert.equal(r.h.page.image, 9)
  await r.act('down'); assert.equal(JSON.parse(r.h.storage['toy.state']!).n, 10); assert.equal(r.h.page.text.caption, 'n = 10')
  // …unless the user has already acted on the phone page: that state is kept, and saved on the glasses
  const s = rig({ storage: { 'toy.state': '{"n":9,"at":"home"}' } }); let on = false
  s.h.plan.create = () => (on ? undefined : 1); s.h.plan.rebuild = () => (on ? undefined : false)
  s.app.start(); void s.app.attach(s.h.host); await s.c.run(2000)
  await s.act('down', 'down'); on = true
  for (let i = 0; i < 7; i++) { s.app.tick(); await s.c.run(1000) }
  assert.equal(s.h.page.text.caption, 'n = 2'); assert.equal(JSON.parse(s.h.storage['toy.state']!).n, 2); assert.deepEqual(s.glasses, [false, true])
})

test('no bridge at all after the wait: the phone page is told, and runs alone; a bridge that comes later and takes the page is used, and when nothing is saved on the glasses the state on the phone page stays', async () => {
  const r = rig({ local: '{"n":3,"at":"home"}' }); r.app.start()
  await r.c.run(4000); void r.app.noGlasses(); await r.c.run(200)
  assert.deepEqual(r.glasses, [false]); assert.equal(r.seen.at(-1)!.text.caption, 'n = 3'); assert.deepEqual(r.notes, [])
  void r.app.attach(r.h.host); await r.c.run(2000)
  assert.deepEqual(r.glasses, [false, true]); assert.equal(r.h.page.text.caption, 'n = 3'); assert.deepEqual(r.notes, [])
  assert.equal(JSON.parse(r.h.storage['toy.state']!).n, 3, 'and it is saved on the glasses now')
})

// ---------- the app's entries in the glasses' own menu ----------
// The toy app's entry says what a pick does now, so it changes with the state: "make it odd" (id 1) while n is even,
// "make it even" (id 2) while it is odd. "About" (id 9) changes nothing.
const ODD = { id: 1, name: 'Count: make it odd' }, EVEN = { id: 2, name: 'Count: make it even' }, ABOUT = { id: 9, name: 'About' }
const withMenu: Partial<AppDef<Toy>> = {
  menu: (s) => [s.n % 2 === 0 ? ODD : EVEN, ABOUT],
  menuPick: (s, id) => ((id === 1 && s.n % 2 === 0) || (id === 2 && s.n % 2 !== 0) ? { ...s, woke: null, n: s.n + 1 } : s),
}

test('menu: the app\'s entries go with the first page and with every page that is made after it; an app without entries sends none', async () => {
  const r = await started({ def: withMenu })
  assert.deepEqual(r.h.of('create')[0]!.menu, [ODD, ABOUT]); assert.deepEqual(r.h.page.menu, [ODD, ABOUT])
  await r.act('tap')                                    // another layout: a rebuild without the entries would take them away
  assert.equal(r.h.of('rebuild').length, 1); assert.deepEqual(r.h.of('rebuild')[0]!.menu, [ODD, ABOUT]); assert.deepEqual(r.h.page.menu, [ODD, ABOUT])
  await r.act('back')
  assert.equal(r.h.of('rebuild').length, 2); assert.deepEqual(r.h.page.menu, [ODD, ABOUT]); assert.deepEqual(r.notes, [])
  const plain = await started(); await plain.act('tap')
  assert.deepEqual([...plain.h.of('create'), ...plain.h.of('rebuild')].map((k) => 'menu' in k), [false, false]); assert.equal(plain.h.page.menu, null)
  const none = await started({ def: { menu: () => [] } })
  assert.equal('menu' in none.h.of('create')[0]!, false, 'an empty list is sent as no menu at all'); assert.equal(none.h.of('rebuild').length, 0)
})

test('menu: a pick reaches the app with the entry\'s id; the state is saved and shown; when the entries are other ones now, the page is made again once, with them, and its picture is sent again', async () => {
  const r = await started({ def: withMenu }), images = r.h.of('image').length
  r.app.menu(1); await r.c.run(400)
  assert.equal(r.app.state().n, 1); assert.equal(r.h.storage['toy.state'], '{"n":1,"at":"home"}')
  assert.equal(r.h.of('rebuild').length, 1); assert.deepEqual(r.h.of('rebuild')[0]!.menu, [EVEN, ABOUT]); assert.deepEqual(r.h.page.menu, [EVEN, ABOUT])
  assert.equal(r.h.page.text.caption, 'n = 1'); assert.equal(r.h.page.image, 1, 'a rebuilt page has empty image boxes: the picture goes again')
  assert.equal(r.h.of('image').length, images + 1); assert.equal(r.seen.at(-1)!.text.caption, 'n = 1', 'the phone page is told too')
  r.app.menu(9); await r.c.run(400)                     // a pick that changes no entry rebuilds nothing
  assert.equal(r.h.of('rebuild').length, 1); assert.equal(r.app.state().n, 1)
  r.app.menu(1); await r.c.run(400)                     // a late pick of the entry that is no longer there: the app's own ids make it harmless
  assert.equal(r.h.of('rebuild').length, 1); assert.equal(r.app.state().n, 1)
  r.app.menu(77); await r.c.run(400)                    // an id the app never gave
  assert.equal(r.app.state().n, 1)
  r.app.menu(2); await r.c.run(400)
  assert.equal(r.app.state().n, 2); assert.equal(r.h.of('rebuild').length, 2); assert.deepEqual(r.h.page.menu, [ODD, ABOUT])
  await r.act('down')                                   // the entries follow the state, whatever changed it: here a ring gesture
  assert.equal(r.app.state().n, 3); assert.equal(r.h.of('rebuild').length, 3); assert.deepEqual(r.h.page.menu, [EVEN, ABOUT])
  assert.equal(r.h.of('create').length, 1); assert.deepEqual(r.notes, [])
})

test('menu: the saved state decides the entries: the first page goes up with the start state\'s, and is made again once with the saved state\'s', async () => {
  const r = await started({ def: withMenu, storage: { 'toy.state': '{"n":3,"at":"home"}' } })
  assert.deepEqual(r.h.of('create')[0]!.menu, [ODD, ABOUT], 'the first screen does not wait for the saved state')
  assert.equal(r.h.of('rebuild').length, 1); assert.deepEqual(r.h.page.menu, [EVEN, ABOUT]); assert.equal(r.h.page.text.caption, 'n = 3'); assert.equal(r.h.page.image, 3)
  await r.c.run(20000)                                  // and it stays: the clock does not make the page again
  assert.equal(r.h.of('rebuild').length, 1); assert.deepEqual(r.notes, [])
})

test('menu: entries that break a rule are left out, all of them, and said; the page is made and the lens is not black', async () => {
  const r = await started({ def: { menu: () => [{ id: 0, name: 'Zero' }, ABOUT] } })
  assert.equal(r.h.of('create').length, 1); assert.equal('menu' in r.h.of('create')[0]!, false); assert.equal(r.h.page.menu, null)
  assert.equal(r.h.page.text.head, 'Home'); assert.equal(r.h.page.image, 0)
  assert.deepEqual(r.notes, ['menu: menu entry "Zero": id 0 is not a whole number from 1 to 4294967295. The page is made without the app\'s menu entries'])
  await r.c.run(20000)
  assert.equal(r.h.of('rebuild').length, 0, 'said once, when the page is made: not again at every tick'); assert.equal(r.notes.length, 1)
  // the fake glasses refuse such a page whole, as the SDK does: had the entries been sent, the lens would be black
  const refused = Promise.all([r.h.host.createPage(r.h.page.spec!, [{ id: 0, name: 'Zero' }]), r.h.host.rebuildPage(r.h.page.spec!, [ABOUT, ABOUT])])
  await r.c.run(100)
  assert.deepEqual(await refused, [1, false])
})

test('menu: a pick before the saved state is read, after the app has exited, or in an app that answers no picks changes nothing', async () => {
  const r = rig({ def: withMenu }); r.app.start()
  r.app.menu(1)                                         // nothing is read yet
  void r.app.attach(r.h.host); await r.c.run(2000)
  assert.equal(r.app.state().n, 0); assert.equal(r.h.of('rebuild').length, 0)
  r.app.action('exit'); r.app.menu(1); await r.c.run(400)
  assert.equal(r.app.state().n, 0); assert.equal(r.h.of('rebuild').length, 0)
  const q = await started({ def: { menu: withMenu.menu } })
  q.app.menu(1); await q.c.run(400)
  assert.equal(q.app.state().n, 0); assert.equal(q.h.of('rebuild').length, 0); assert.deepEqual(q.notes, [])
})

test('menu: a pick counts as the user having acted: a state read late from the glasses does not undo it', async () => {
  // the bridge refuses the first page (glasses not ready), the phone page runs alone, the wearer cannot pick yet; but a
  // pick that comes through the phone page's own switch uses the same path, and must survive the late read
  const r = rig({ def: withMenu, storage: { 'toy.state': '{"n":4,"at":"home"}' } })
  let ready = false
  r.h.plan.create = () => (ready ? undefined : 1); r.h.plan.rebuild = () => (ready ? undefined : false)
  r.app.start(); void r.app.attach(r.h.host); await r.c.run(2000)
  assert.equal(r.app.state().n, 0, 'alone: the browser\'s storage is empty')
  r.app.menu(1); await r.c.run(400)
  assert.equal(r.app.state().n, 1)
  ready = true; for (let i = 0; i < 8; i++) { r.app.tick(); await r.c.run(1000) }
  assert.equal(r.h.page.spec != null, true, 'the glasses took the page'); assert.equal(r.app.state().n, 1, 'not the 4 that was saved on the glasses')
  assert.deepEqual(r.h.page.menu, [EVEN, ABOUT])
})

test('menu: a page that is made again after the host lost it comes with the entries', async () => {
  const r = await started({ def: withMenu })
  r.c.asleep(60000); r.app.tick(); await r.c.run(2000)  // the page slept: everything is sent again
  r.h.page.menu = null                                   // …and say the host has dropped the page and its entries
  r.app.action('foreground'); await r.c.run(2000)        // sending again alone does not bring entries back: only a page does
  assert.equal(r.h.page.menu, null)
  r.h.plan.text = () => false                            // texts are refused from now on: the shell takes the page for lost
  await r.act('down')                                    // (n = 1: other entries, so a rebuild is due anyway)
  r.h.plan.text = () => undefined
  for (let i = 0; i < 12; i++) { r.app.tick(); await r.c.run(1000) }
  assert.deepEqual(r.h.page.menu, [EVEN, ABOUT]); assert.match(r.h.page.text.caption ?? '', /^n = 1/)
})
