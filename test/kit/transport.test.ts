// The queues that carry pictures, texts and saved state to the glasses, and the loop that plays frames. Each test names the
// failure it guards against; "was:" is what the first version of this code did, found in a review on 2026-12-08.
import test from 'node:test'
import assert from 'node:assert/strict'
import { checkMenu, checkPage, imageQueue, playLoop, saver, textSender, within, type ImageOutcome, type ImageSendRecord } from '../../src/kit/transport.ts'
import { fakeClock } from './fakes.ts'

const png = (n: number) => async () => new Uint8Array([n])
/** an image queue over a fake send: `answer(key, nth)` gives each send's result ('success' by default), 'throw' or 'never' */
function queue(sendMs = 100, answer: (key: string, nth: number) => string = () => 'success', opts: { retries?: number; timeoutMs?: number } = {}) {
  const c = fakeClock(), sends: { key: string; at: number }[] = [], log: ImageSendRecord[] = []
  let open = 0, most = 0
  const q = imageQueue({ now: c.now, sleep: c.sleep, onSend: (r) => log.push(r), ...opts,
    send: async (_b, key) => { sends.push({ key, at: c.now() }); open++; most = Math.max(most, open)
      try { await c.sleep(sendMs); const a = answer(key, sends.filter((s) => s.key === key).length); if (a === 'never') await new Promise(() => {}); if (a === 'throw') throw new Error('bridge broke'); return a } finally { open-- } } })
  return { c, q, sends, log, most: () => most }
}
const got = (p: Promise<ImageOutcome>) => { const box: { o: ImageOutcome | null } = { o: null }; void p.then((o) => { box.o = o }); return box }

test('pictures: one send at a time, and while one is in flight only the newest waits', async () => {
  const { c, q, sends, most } = queue()
  const a = got(q.show('a', png(1))), b = got(q.show('b', png(2))), d = got(q.show('c', png(3)))
  await c.run()
  assert.deepEqual(sends.map((s) => s.key), ['a', 'c'], 'b was never sent')
  assert.deepEqual([a.o!.status, b.o!.status, d.o!.status], ['shown', 'replaced', 'shown'])
  assert.equal(most(), 1); assert.equal(q.shown(), 'c')
})

test('pictures: every caller gets exactly one answer (was: a picture already in flight never answered, and a finished one answered twice)', async () => {
  const { c, q, sends } = queue()
  let answers = 0
  const count = (p: Promise<ImageOutcome>) => { void p.then(() => { answers++ }); return got(p) }
  const a1 = count(q.show('a', png(1)))
  await c.run(50)                                   // a is in flight
  const a2 = count(q.show('a', png(1)))             // the same picture asked again: shares the send
  await c.run()
  assert.deepEqual([a1.o, a2.o].map((o) => o!.status), ['shown', 'shown']); assert.equal(sends.length, 1)
  const a3 = count(q.show('a', png(1)))             // it is on the lens: answered at once, nothing sent
  await c.run()
  assert.equal(a3.o!.status, 'already'); assert.equal(sends.length, 1)
  const b = count(q.show('b', png(2))); await c.run()
  assert.equal(b.o!.status, 'shown'); assert.equal(answers, 4, 'four asks, four answers')
})

test('pictures: a caller woken by its answer can ask for the next picture in the same step (was: the queue never served it; a loop froze on the first send slower than its slot)', async () => {
  const { c, q, sends } = queue()
  const order: string[] = []
  void q.show('a', png(1)).then((o) => { order.push(`a ${o.status}`); return q.show('b', png(2)) }).then((o) => { order.push(`b ${o.status}`); return q.show('c', png(3)) }).then((o) => order.push(`c ${o.status}`))
  await c.run()
  assert.deepEqual(order, ['a shown', 'b shown', 'c shown']); assert.deepEqual(sends.map((s) => s.key), ['a', 'b', 'c'])
})

test('pictures: a failed send is not taken as shown, and is tried again (was: recorded as shown and never sent again)', async () => {
  for (const bad of ['sendFailed', 'imageException', 'throw']) {
    const { c, q, sends, log } = queue(100, (_k, nth) => (nth < 3 ? bad : 'success'))
    const a = got(q.show('a', png(1))); await c.run()
    assert.deepEqual(a.o, { status: 'shown', ms: 100, tries: 3 }, bad); assert.equal(sends.length, 3)
    assert.deepEqual(log.map((r) => r.attempt), [1, 2, 3]); assert.equal(q.shown(), 'a')
    assert.deepEqual(sends.map((s) => s.at - sends[0]!.at), [0, 500, 1400], 'the waits between tries grow: 400 ms, then 800 ms')
  }
  const { c, q, sends } = queue(100, () => 'sendFailed')
  const a = got(q.show('a', png(1))); await c.run()
  assert.deepEqual(a.o, { status: 'failed', error: 'sendFailed' }); assert.equal(sends.length, 3); assert.equal(q.shown(), null)
  const again = got(q.show('a', png(1))); await c.run()
  assert.equal(sends.length, 6, 'asking again sends again'); assert.equal(again.o!.status, 'failed')
})

test('pictures: a send that never answers is given up after the time limit, and the queue goes on (was: every later picture waited for ever)', async () => {
  const { c, q, sends } = queue(100, (key) => (key === 'stuck' ? 'never' : 'success'), { timeoutMs: 8000, retries: 1 })
  const s = got(q.show('stuck', png(1)))
  await c.run(3000); assert.equal(s.o, null, 'still inside the limit')
  const next = got(q.show('next', png(2)))          // a newer picture is wanted meanwhile
  await c.run()
  assert.deepEqual(s.o, { status: 'failed', error: 'no answer in 8000 ms' }); assert.equal(next.o!.status, 'shown')
  assert.deepEqual(sends.map((x) => x.key), ['stuck', 'next'], 'the stuck picture is not tried again once a newer one is wanted')
  assert.equal(q.shown(), 'next')
})

test('pictures: a file that cannot be read fails the picture and is read again next time (was: the error page was cached and sent as the picture)', async () => {
  const c = fakeClock(); let reads = 0, sends = 0
  const q = imageQueue({ now: c.now, sleep: c.sleep, retries: 0, send: async () => { sends++; return 'success' } })
  const bytes = async () => { reads++; if (reads === 1) throw new Error('pictures/a.png: HTTP 404'); return new Uint8Array([1]) }
  const first = got(q.show('a', bytes)); await c.run()
  assert.deepEqual(first.o, { status: 'failed', error: 'pictures/a.png: HTTP 404' }); assert.equal(sends, 0)
  const second = got(q.show('a', bytes)); await c.run()
  assert.equal(second.o!.status, 'shown'); assert.equal(sends, 1)
})

test('pictures: forget() makes the next show send even the picture already shown (the app came back to the foreground)', async () => {
  const { c, q, sends } = queue()
  void q.show('a', png(1)); await c.run(); q.forget()
  const a = got(q.show('a', png(1))); await c.run()
  assert.equal(a.o!.status, 'shown'); assert.equal(sends.length, 2)
})

/** a text sender over a fake send */
function texts(answer: (content: string, nth: number) => boolean | 'throw' | 'never' = () => true, sendMs = 50) {
  const c = fakeClock(), sends: string[] = [], fails: string[] = []; let open = 0, most = 0, nth = 0
  const t = textSender({ sleep: c.sleep, onFail: (name, why) => fails.push(`${name}: ${why}`),
    send: async (_id, name, content) => { sends.push(`${name}=${content}`); open++; most = Math.max(most, open); const k = ++nth
      try { await c.sleep(sendMs); const a = answer(content, k); if (a === 'never') await new Promise(() => {}); if (a === 'throw') throw new Error('bridge broke'); return a as boolean } finally { open-- } } })
  return { c, t, sends, fails, most: () => most }
}

test('pictures in several boxes: one send at a time over all of them, per box only the newest waits, and a box that shows its picture is not sent it again', async () => {
  const c = fakeClock(), sends: string[] = []; let open = 0, most = 0
  const q = imageQueue({ now: c.now, sleep: c.sleep, send: async (_b, key, box) => { sends.push(`${box || 'first'}=${key}`); open++; most = Math.max(most, open); try { await c.sleep(100); return key === 'bad' ? 'no' : 'success' } finally { open-- } }, retries: 0 })
  const a = got(q.show('a', png(1))), l1 = got(q.show('l1', png(2), 'left')), l2 = got(q.show('l2', png(3), 'left')), r1 = got(q.show('r1', png(4), 'right'))
  await c.run()
  assert.deepEqual(sends, ['first=a', 'left=l2', 'right=r1'], 'l1 was replaced before it was sent; the other boxes were not touched by it'); assert.equal(most, 1)
  assert.deepEqual([a.o!.status, l1.o!.status, l2.o!.status, r1.o!.status], ['shown', 'replaced', 'shown', 'shown'])
  assert.deepEqual([q.shown(), q.shown('left'), q.shown('right')], ['a', 'l2', 'r1'])
  // the same key in another box is another picture; a box that shows its picture is not sent it again
  const again = got(q.show('l2', png(3), 'left')), other = got(q.show('l2', png(3), 'right'))
  await c.run()
  assert.deepEqual([again.o!.status, other.o!.status], ['already', 'shown']); assert.equal(sends.at(-1), 'right=l2'); assert.equal(sends.length, 4)
  // a failed send leaves only its own box unknown
  const bad = got(q.show('bad', png(5), 'left')); await c.run()
  assert.equal(bad.o!.status, 'failed'); assert.deepEqual([q.shown(), q.shown('left'), q.shown('right')], ['a', null, 'l2'])
  // while a box's picture is on its way, a newer one for another box does not replace it
  const x = got(q.show('x', png(6), 'left')); await c.run(10); const y = got(q.show('y', png(7), 'right')); await c.run()
  assert.deepEqual([x.o!.status, y.o!.status], ['shown', 'shown']); assert.equal(most, 1)
  q.forget(); assert.deepEqual([q.shown(), q.shown('left'), q.shown('right')], [null, null, null], 'forget() forgets every box')
})

test('texts: one call at a time, only what changed, and per box only the newest text waits', async () => {
  const { c, t, sends, most } = texts()
  t.set(1, 'head', 'a'); t.set(2, 'line', 'x'); t.set(1, 'head', 'b'); t.set(1, 'head', 'c')
  await c.run()
  assert.deepEqual(sends, ['head=a', 'line=x', 'head=c'], 'b was never sent'); assert.equal(most(), 1)
  t.set(1, 'head', 'c'); t.set(2, 'line', 'x'); await c.run()
  assert.equal(sends.length, 3, 'a box that already shows the text is not sent again')
  t.set(1, 'head', ''); await c.run(); assert.equal(sends.at(-1), 'head= ', 'an empty text is one space (the host drops empty content)')
})

test('texts: a box counts as showing a text only after the host said yes (was: marked as sent before the send, the answer never read, a failed text never repeated)', async () => {
  for (const bad of [false, 'throw'] as const) {
    const { c, t, sends, fails } = texts((_c, nth) => (nth <= 3 ? bad : true))
    t.set(1, 'head', 'Step 2'); await c.run()
    assert.equal(sends.length, 3, 'tried three times'); assert.equal(fails.length, 1); assert.match(fails[0]!, /^head: (the host said no|bridge broke)$/)
    t.set(1, 'head', 'Step 2'); await c.run()
    assert.equal(sends.length, 4, 'the same text is sent again, because the lens never confirmed it'); assert.equal(fails.length, 1)
    t.set(1, 'head', 'Step 2'); await c.run(); assert.equal(sends.length, 4)
  }
})

test('texts: a box that goes A → B → A while B is on its way ends at A (was: A was "already shown", so the lens kept B: page 1 → 2 → 1, quickly, left the head of page 2)', async () => {
  const c = fakeClock(), sends: string[] = [], box: Record<number, string> = {}
  const t = textSender({ sleep: c.sleep, send: async (id, _n, content) => { sends.push(content); await c.sleep(100); box[id] = content; return true } })
  t.set(3, 'head', '1/6 Glass'); await c.run(500)
  t.set(3, 'head', '2/6 Objects'); await c.run(40)        // on its way…
  t.set(3, 'head', '1/6 Glass'); await c.run(500)         // …when the box is wanted back at what it showed before
  assert.equal(box[3], '1/6 Glass'); assert.deepEqual(sends, ['1/6 Glass', '2/6 Objects', '1/6 Glass'])
  // the same text set again while it is on its way is not sent twice
  t.set(3, 'head', '3/6 Animation'); await c.run(40); t.set(3, 'head', '3/6 Animation'); await c.run(500)
  assert.deepEqual(sends.slice(3), ['3/6 Animation']); assert.equal(box[3], '3/6 Animation')
  await t.idle()
})

test('texts: refusedInARow() counts the calls without a yes, over all boxes, and a yes (or a page made with the text) starts it again', async () => {
  const c = fakeClock(); let ok = false
  const t = textSender({ sleep: c.sleep, send: async () => { await c.sleep(10); return ok } })
  t.set(3, 'head', 'a'); await c.run(3000); assert.equal(t.refusedInARow(), 3, 'one text: three tries')
  t.set(4, 'caption', 'b'); await c.run(3000); assert.equal(t.refusedInARow(), 6)
  ok = true; t.set(5, 'line', 'c'); await c.run(100); assert.equal(t.refusedInARow(), 0)
  ok = false; t.set(3, 'head', 'd'); await c.run(3000); assert.equal(t.refusedInARow(), 3); t.seed(3, 'd'); assert.equal(t.refusedInARow(), 0)
})

test('texts: a call that never answers is given up, and the other boxes still get their text (was: one lost answer blocked all text)', async () => {
  const { c, t, sends, fails } = texts((content) => (content === 'stuck' ? 'never' : true))
  t.set(1, 'head', 'stuck'); t.set(2, 'line', 'fine'); t.set(1, 'head', 'newer')
  await c.run()
  assert.deepEqual(sends, ['head=stuck', 'line=fine', 'head=newer']); assert.deepEqual(fails, [], 'a newer text replaced the stuck one: nothing to report')
})

test('texts: seed() records what a page was created with; forget() sends everything again', async () => {
  const { c, t, sends } = texts()
  t.seed(1, 'Lens Tests'); t.set(1, 'head', 'Lens Tests'); await c.run(); assert.equal(sends.length, 0)
  t.forget(); t.set(1, 'head', 'Lens Tests'); await c.run(); assert.deepEqual(sends, ['head=Lens Tests'])
})

test('texts: a text set in any step after the host\'s answer to the one before is sent, and never two calls at once (was until 0.2.3: one set in the second step after the answer waited until some later set(); found by reading, not seen in an app)', async () => {
  // real promises and real steps: the fake clock runs every ready step before it returns, so it cannot stand between two of them
  for (let k = 0; k <= 12; k++) {
    const sends: string[] = []; let release: (() => void) | null = null, open = 0, most = 0
    const t = textSender({ sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
      send: (_id, _name, content) => { sends.push(content); open++; most = Math.max(most, open); return new Promise<boolean>((r) => { release = () => { open--; r(true) } }) } })
    t.set(1, 'strip', 'one')
    await new Promise((r) => setImmediate(r))
    release!()                                              // the host's answer to "one"
    for (let i = 0; i < k; i++) await Promise.resolve()     // … and k steps later, in the same task, other code sets the next text
    t.set(1, 'strip', 'two'); t.set(2, 'line', 'x')
    for (let i = 0; i < 4; i++) { await new Promise((r) => setImmediate(r)); release!() }
    await t.idle()
    assert.deepEqual(sends, ['one', 'two', 'x'], `set ${k} steps after the answer`); assert.equal(most, 1, `${k} steps: one call at a time`)
  }
})

test('saved state: a value saved in any step after the host\'s answer to the one before is written (was until 0.2.3: one saved in the second step after the answer waited for the next save)', async () => {
  for (let k = 0; k <= 12; k++) {
    const writes: string[] = []; let release: (() => void) | null = null, open = 0, most = 0
    const s = saver({ sleep: (ms) => new Promise((r) => setTimeout(r, ms)), write: (v) => { writes.push(v); open++; most = Math.max(most, open); return new Promise<boolean>((r) => { release = () => { open--; r(true) } }) } })
    s.save('one')
    await new Promise((r) => setImmediate(r))
    release!()
    for (let i = 0; i < k; i++) await Promise.resolve()
    s.save('two')
    for (let i = 0; i < 3; i++) { await new Promise((r) => setImmediate(r)); release!() }
    await s.idle()
    assert.deepEqual(writes, ['one', 'two'], `saved ${k} steps after the answer`); assert.equal(most, 1); assert.equal(s.saved(), 'two')
  }
})

test('saved state: writes go one at a time and in order, the newest wins, and a refused write is tried again (was: recorded as saved before the write; a failure lost the state)', async () => {
  const c = fakeClock(), writes: string[] = [], fails: string[] = []; let refuse = 0, open = 0, most = 0
  const s = saver({ sleep: c.sleep, onFail: (w) => fails.push(w), write: async (v) => { writes.push(v); open++; most = Math.max(most, open); await c.sleep(30); open--; return refuse-- > 0 ? false : true } })
  s.save('1'); s.save('2'); s.save('3'); await c.run()
  assert.deepEqual(writes, ['1', '3']); assert.equal(s.saved(), '3'); assert.equal(most, 1)
  s.save('3'); await c.run(); assert.equal(writes.length, 2, 'the saved value is not written again')
  refuse = 9; s.save('4'); await c.run()
  assert.equal(writes.filter((w) => w === '4').length, 3); assert.equal(s.saved(), '3', 'not recorded as saved'); assert.deepEqual(fails, ['the host said no'])
  refuse = 0; s.save('4'); await c.run(); assert.equal(s.saved(), '4', 'the next save of the same value writes it')
  s.seed('5'); s.save('5'); await c.run(); assert.equal(writes.at(-1), '4')
})

/** a loop of n frames over an image queue whose sends take sendMs */
function loop(o: { frames: number; slotMs: number; sendMs: number; answer?: (key: string, nth: number) => string }) {
  const { c, q, sends } = queue(o.sendMs, o.answer)
  const s = { frame: 0, run: 1, on: true, advances: [] as { frame: number; ms: number; at: number }[] }, t0 = c.now()
  const done = playLoop({ now: c.now, sleep: c.sleep, run: () => s.run, show: (k, b) => q.show(k, b),
    frame: () => (s.on ? { key: `f${s.frame}`, bytes: png(s.frame), slotMs: o.slotMs } : null),
    advance: (ms) => { s.advances.push({ frame: s.frame, ms, at: c.now() - t0 }); s.frame = (s.frame + 1) % o.frames } })
  return { c, s, sends, done, t0 }
}

test('loop: each frame is shown for its slot, in order, round and round', async () => {
  const { c, s, sends } = loop({ frames: 4, slotMs: 750, sendMs: 100 })
  await c.run(3000 * 2 + 10); s.on = false; await c.run()
  assert.deepEqual(sends.slice(0, 9).map((x) => x.key), ['f0', 'f1', 'f2', 'f3', 'f0', 'f1', 'f2', 'f3', 'f0'])
  assert.deepEqual(s.advances.slice(0, 8).map((a) => a.at), [750, 1500, 2250, 3000, 3750, 4500, 5250, 6000], 'two loops in exactly 6 s')
  assert.ok(s.advances.every((a) => a.ms === 750))
})

test('loop: a send slower than its slot makes the loop run late, and it never stops and never skips a frame (was: the loop froze at the second frame)', async () => {
  const { c, s, sends } = loop({ frames: 8, slotMs: 375, sendMs: 450 })
  await c.run(450 * 20 + 10); s.on = false; await c.run()
  assert.ok(sends.length >= 20, `${sends.length} sends in 9 s`)
  assert.deepEqual(sends.slice(0, 17).map((x) => x.key), Array.from({ length: 17 }, (_, i) => `f${i % 8}`))
  assert.ok(s.advances.every((a) => a.ms === 450), 'each frame took as long as its send')
})

test('loop: a frame that could not be sent is tried again, not skipped', async () => {
  const { c, s, sends } = loop({ frames: 4, slotMs: 750, sendMs: 100, answer: (key, nth) => (key === 'f1' && nth <= 3 ? 'sendFailed' : 'success') })
  await c.run(12000); s.on = false; await c.run()
  const keys = sends.map((x) => x.key), firstF2 = keys.indexOf('f2')
  assert.deepEqual(keys.slice(0, firstF2 + 1), ['f0', 'f1', 'f1', 'f1', 'f1', 'f2'], 'three failed tries of f1, a wait, f1 again, then f2')
  assert.deepEqual(s.advances.slice(0, 3).map((a) => a.frame), [0, 1, 2])
})

test('loop: when the loop is restarted while a frame is on its way, the old frame does not advance the new loop (was: after a quick page round trip the first frame was cut short)', async () => {
  const { c, s, sends } = loop({ frames: 8, slotMs: 375, sendMs: 100 })
  await c.run(375 * 2 + 50)                          // inside frame 2's slot
  assert.equal(s.frame, 2)
  s.frame = 0; s.run++                               // a tap: another frame set, from its first frame
  const at = c.now(), before = s.advances.length
  await c.run(375 * 3)
  const mine = s.advances.slice(before)
  assert.equal(mine[0]!.frame, 0); assert.ok(mine[0]!.ms >= 375, `the first frame of the new loop got its whole slot (${mine[0]!.ms} ms)`)
  assert.ok(sends.some((x) => x.key === 'f0' && x.at >= at), 'frame 0 was sent again for the new loop')
  s.on = false; await c.run()
})

test('loop: it ends when its page is left, and a broken show() does not break it', async () => {
  const c = fakeClock(); let on = true, shows = 0
  const done = playLoop({ now: c.now, sleep: c.sleep, run: () => 1, advance: () => {}, frame: () => (on ? { key: 'f', bytes: png(0), slotMs: 100 } : null),
    show: async () => { shows++; if (shows === 2) throw new Error('boom'); return { status: 'shown', ms: 1, tries: 1 } } })
  await c.run(2500); assert.ok(shows >= 3, 'it went on after the throw')
  on = false; await c.run(); await done
})

test('within: the answer when it comes in time, the fallback when it does not, and a late answer is dropped', async () => {
  const c = fakeClock()
  const fast = within(c.sleep(100).then(() => 'yes'), 500, c.sleep, 'late'), slow = within(c.sleep(900).then(() => 'yes'), 500, c.sleep, 'late')
  const broken = within(Promise.reject(new Error('x')), 500, c.sleep, 'late').catch((e: Error) => e.message)
  await c.run()
  assert.deepEqual([await fast, await slow, await broken], ['yes', 'late', 'x'])
})

test('checkPage: the rules a page must keep, or the host answers "invalid" and the lens stays black', () => {
  const cap = { kind: 'text' as const, id: 1, name: 'cap', x: 0, y: 0, w: 576, h: 288, content: ' ', capture: true }
  const img = (id: number, w = 288, h = 144) => ({ kind: 'image' as const, id, name: `img${id}`, x: 0, y: 0, w, h })
  assert.deepEqual(checkPage([cap, img(2)]), [])
  assert.match(checkPage([{ ...cap, capture: false }]).join('|'), /0 boxes take the ring's events/)
  assert.match(checkPage([cap, { ...cap, id: 2, name: 'cap2' }]).join('|'), /2 boxes take the ring's events/)
  assert.match(checkPage([cap, img(2), img(3), img(4), img(5), img(6)]).join('|'), /5 image boxes; at most 4/)
  assert.match(checkPage([cap, img(2, 300, 144)]).join('|'), /an image box is 20–288 × 20–144/)
  assert.match(checkPage([cap, img(1)]).join('|'), /two boxes share the id 1/)
  assert.match(checkPage([cap, { ...img(2), x: 400 }]).join('|'), /outside the 576 × 288 lens/)
  assert.match(checkPage([{ ...cap, content: 'x'.repeat(1001) }]).join('|'), /1001 characters; at most 1000/)
  assert.match(checkPage([{ ...cap, colour: 9 }]).join('|'), /brightness 9/)
  assert.match(checkPage([cap, ...Array.from({ length: 8 }, (_, i) => ({ ...cap, id: 10 + i, name: `t${i}`, capture: false }))]).join('|'), /9 text boxes; at most 8/)
})

test('checkMenu: the rules the app\'s entries in the glasses\' own menu must keep, or the SDK refuses the whole page', () => {
  const item = (id: number, name = `Entry ${id}`) => ({ id, name })
  assert.deepEqual(checkMenu(undefined), []); assert.deepEqual(checkMenu(null), []); assert.deepEqual(checkMenu([]), [], 'no entries is not a fault: the app has none')
  assert.deepEqual(checkMenu(Array.from({ length: 10 }, (_, i) => item(i + 1))), [], 'ten is the most')
  assert.match(checkMenu(Array.from({ length: 11 }, (_, i) => item(i + 1))).join('|'), /11 menu entries; at most 10/)
  // ids: a whole number from 1 to 4294967295 (a uint32 that is not 0), and no two alike
  for (const id of [0, -1, 1.5, 4294967296, NaN]) assert.match(checkMenu([item(id, 'Units')]).join('|'), /menu entry "Units": id .* is not a whole number from 1 to 4294967295/, String(id))
  assert.deepEqual(checkMenu([item(1), item(4294967295)]), [])
  assert.deepEqual(checkMenu([item(7, 'a'), item(7, 'b'), item(8, 'c')]), ['two menu entries share the id 7'])
  // names: 1 to 32 bytes, not characters
  assert.deepEqual(checkMenu([item(1, 'x'.repeat(32))]), [])
  assert.match(checkMenu([item(1, 'x'.repeat(33))]).join('|'), /its name is 33 bytes; at most 32/)
  assert.match(checkMenu([item(1, 'é'.repeat(17))]).join('|'), /its name is 34 bytes; at most 32/, '17 characters, 34 bytes')
  assert.deepEqual(checkMenu([item(1, 'é'.repeat(16))]), [])
  assert.deepEqual(checkMenu([item(1, 'Units: use meters'), item(2, 'Units: use feet')]), [])
  for (const name of ['', '   ']) assert.deepEqual(checkMenu([item(3, name)]), ['menu entry 3: it has no name'])
  assert.deepEqual(checkMenu([{ id: 3 } as unknown as { id: number; name: string }]), ['menu entry 3: it has no name'], 'a name that is missing is not thrown on')
  // every fault of a list is named, not only the first
  assert.equal(checkMenu([item(0, ''), item(2, 'x'.repeat(40)), item(2, 'ok')]).length, 4)
  // a page is checked together with the entries that go with it
  const cap = { kind: 'text' as const, id: 1, name: 'cap', x: 0, y: 0, w: 576, h: 288, content: ' ', capture: true }
  assert.deepEqual(checkPage([cap], [item(1)]), []); assert.deepEqual(checkPage([cap], null), [])
  assert.deepEqual(checkPage([cap], [item(0, 'Zero')]), ['menu entry "Zero": id 0 is not a whole number from 1 to 4294967295'])
  assert.equal(checkPage([{ ...cap, colour: 9 }], [item(1), item(1)]).length, 2, 'the page\'s faults and the menu\'s')
})
