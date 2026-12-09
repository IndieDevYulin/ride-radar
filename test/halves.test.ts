// One radar picture as two image sends (src/halves.ts), against the kit's fake glasses.
import { describe, expect, test } from 'bun:test'
import { type PairSend, ticketBytes, twoHalves } from '../src/halves.ts'
import { BOTTOM, TOP, radarLayout } from '../src/lens.ts'
import { fakeClock, fakeHost, type HostOpts } from './kit/fakes.ts'

const bytes = (...v: number[]) => Uint8Array.from(v)
const PICTURES: Record<string, { top: Uint8Array; bottom: Uint8Array }> = {
  a: { top: bytes(1, 1, 1), bottom: bytes(2, 2) },
  b: { top: bytes(1, 1, 1), bottom: bytes(3, 3) },          // the same upper half as a
  c: { top: bytes(4, 4, 4, 4), bottom: bytes(3, 3) },       // the same lower half as b
}
function rig(o: HostOpts = {}) {
  const clock = fakeClock(), glasses = fakeHost(clock, o), log: PairSend[] = []
  const host = twoHalves(glasses.host, { top: TOP, bottom: BOTTOM, resolve: (t) => PICTURES[t] ?? null, now: clock.now, onSend: (r) => log.push(r) })
  const send = async (ticket: string) => { const p = host.image(TOP.id, TOP.name, ticketBytes(ticket)); await clock.run(); return p }
  const images = () => glasses.of('image').map((c) => `${c.name} ${c.bytes}`)
  return { clock, glasses, host, log, send, images }
}

describe('a picture is two sends', () => {
  test('the upper half first, then the lower, each to its own box, one at a time', async () => {
    const r = rig({ ms: { image: 150 } })
    expect(await r.send('a')).toBe('success')
    expect(r.images()).toEqual(['top 3', 'bottom 2'])
    expect(r.glasses.mostAtOnce().image).toBe(1)
    expect(r.log).toEqual([{ ticket: 'a', ok: true, ms: 300, sends: [{ half: 'top', bytes: 3, ms: 150, result: 'success' }, { half: 'bottom', bytes: 2, ms: 150, result: 'success' }] }])
  })
  test('a half that is what its box was last given is not sent again', async () => {
    const r = rig()
    await r.send('a'); await r.send('b'); await r.send('c'); await r.send('c')
    expect(r.images()).toEqual(['top 3', 'bottom 2', 'bottom 2', 'top 4'])
    expect(r.log.map((l) => l.sends.map((s) => s.half))).toEqual([['top', 'bottom'], ['bottom'], ['top'], []])
    expect(r.log.every((l) => l.ok)).toBe(true)
  })
  test('the other calls go to the glasses as they are', async () => {
    const r = rig(), spec = radarLayout({ head: 'x' })
    const made = r.host.createPage(spec), text = r.host.text(4, 'head', 'hello'), wrote = r.host.write('k', 'v')
    await r.clock.run()
    expect(await made).toBe(0); expect(await text).toBe(true); expect(await wrote).toBe(true)
    const read = r.host.read('k'), exit = r.host.exit(); await r.clock.run()
    expect(await read).toBe('v'); await exit
    expect(r.glasses.calls.map((c) => c.what)).toEqual(['create', 'text', 'write', 'read', 'exit'])
  })
})

describe('when the glasses may not hold what was sent', () => {
  test('a new page has empty image boxes: both halves go again', async () => {
    const r = rig()
    await r.send('a')
    const made = r.host.rebuildPage(radarLayout({})); await r.clock.run(); await made
    await r.send('a')
    expect(r.images()).toEqual(['top 3', 'bottom 2', 'top 3', 'bottom 2'])
  })
  test('forget(): the app came back to the front or woke, so both halves go again', async () => {
    const r = rig()
    await r.send('a'); r.host.forget(); await r.send('a')
    expect(r.images()).toEqual(['top 3', 'bottom 2', 'top 3', 'bottom 2'])
  })
  test('a half the glasses refuse fails the picture, and the next try sends only that half', async () => {
    const r = rig()
    r.glasses.plan.image = (call) => (call.name === 'bottom' && r.glasses.of('image').filter((c) => c.name === 'bottom').length === 1 ? 'imageSizeInvalid' : undefined)
    expect(await r.send('a')).toBe('imageSizeInvalid')
    expect(r.log[0]).toMatchObject({ ok: false, sends: [{ half: 'top', result: 'success' }, { half: 'bottom', result: 'imageSizeInvalid' }] })
    expect(await r.send('a')).toBe('success')
    expect(r.images()).toEqual(['top 3', 'bottom 2', 'bottom 2'])
  })
  test('a refused upper half stops the picture: the lower half is not sent after it', async () => {
    const r = rig()
    r.glasses.plan.image = (_c, nth) => (nth === 1 ? 'sendFailed' : undefined)
    expect(await r.send('a')).toBe('sendFailed')
    expect(r.images()).toEqual(['top 3'])
    expect(await r.send('a')).toBe('success')
    expect(r.images()).toEqual(['top 3', 'top 3', 'bottom 2'])
  })
  test('a send that breaks is a failure with its reason, not a crash', async () => {
    const r = rig()
    r.glasses.plan.image = (_c, nth) => (nth === 1 ? 'throw' : undefined)
    expect(await r.send('a')).toBe('image broke')
    expect(r.log[0]!.ok).toBe(false)
  })
  test('a picture the app no longer keeps is a failure, and nothing is sent for it', async () => {
    const r = rig()
    expect(await r.send('gone')).toBe('picture no longer kept')
    expect(r.images()).toEqual([]); expect(r.log).toEqual([{ ticket: 'gone', ok: false, ms: 0, sends: [] }])
  })
  test('an answer that comes after the shell has moved on changes nothing: the late send stops, and its box counts as not known', async () => {
    const r = rig()
    r.glasses.plan.image = (_c, nth) => (nth === 1 ? 'never' : undefined)       // the first upper half never answers
    const stuck = r.host.image(TOP.id, TOP.name, ticketBytes('a'))
    await r.clock.run(9000)                                                     // the shell gives it up after 8 s and sends the next picture
    expect(await r.send('b')).toBe('success')
    expect(r.images()).toEqual(['top 3', 'top 3', 'bottom 2'])                  // b's upper half is a's, and still goes: nothing is known about the box
    let settled = false; void stuck.then(() => { settled = true }); await r.clock.run(1000)
    expect(settled).toBe(false)
    expect(r.log.map((l) => l.ticket)).toEqual(['b'])
  })
})
