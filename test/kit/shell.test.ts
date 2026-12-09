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
