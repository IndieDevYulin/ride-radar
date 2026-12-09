import test from 'node:test'
import assert from 'node:assert/strict'
import { dataLine, fetchJson, freshness, keep, noData, restoreKept, type Kept } from '../../src/kit/net.ts'
import { fakeClock } from './fakes.ts'

interface Quote { price: number }
const parse = (j: unknown): Quote => { const p = (j as { price?: unknown } | null)?.price; if (typeof p !== 'number') throw new Error('no price'); return { price: p } }
/** a server: each request takes `ms` and gets the next answer of the list: a body, a status, 'throw', or 'never' */
function server(answers: (object | number | 'throw' | 'never')[], ms = 100) {
  const c = fakeClock(), asked: number[] = [], aborted: boolean[] = []
  const fetch = async (_url: string, init?: { signal?: AbortSignal }) => {
    const i = asked.length; asked.push(c.now()); init?.signal?.addEventListener('abort', () => { aborted[i] = true })
    await c.sleep(ms)
    const a = answers[Math.min(i, answers.length - 1)]!
    if (a === 'never') await new Promise(() => {})
    if (a === 'throw') throw new TypeError('Load failed')
    return typeof a === 'number' ? { ok: false, status: a, json: async () => ({}) } : { ok: true, status: 200, json: async () => a }
  }
  return { c, asked, aborted, deps: { fetch, sleep: c.sleep, now: c.now } }
}
const got = <T>(p: Promise<T>) => { const box: { v: T | null } = { v: null }; void p.then((v) => { box.v = v }); return box }

test('fetchJson: the data, when it comes, with the time it came', async () => {
  const s = server([{ price: 12.5 }]), r = got(fetchJson('https://api.example.com/q', s.deps, parse))
  await s.c.run(1000)
  assert.deepEqual(r.v, { ok: true, data: { price: 12.5 }, at: s.c.now() - 900, tries: 1 }); assert.equal(s.asked.length, 1)
})

test('fetchJson: a request with no answer is dropped at the time limit and asked again; three silences end in a failure, never in a wait for ever', async () => {
  const s = server(['never', { price: 1 }]), r = got(fetchJson('u', s.deps, parse))
  await s.c.run(20000)
  assert.deepEqual(r.v, { ok: true, data: { price: 1 }, at: s.asked[1]! + 100, tries: 2 }); assert.equal(s.aborted[0], true, 'the silent request was cancelled')
  assert.equal(s.asked[1]! - s.asked[0]!, 8000 + 500, 'the time limit, then the wait before a retry')
  const t = server(['never']), q = got(fetchJson('u', { ...t.deps, timeoutMs: 2000 }, parse))
  await t.c.run(60000)
  assert.deepEqual(q.v, { ok: false, why: 'no answer in 2 s', tries: 3 }); assert.equal(t.asked.length, 3)
  assert.deepEqual([t.asked[1]! - t.asked[0]!, t.asked[2]! - t.asked[1]!], [2500, 3000], 'the wait doubles')
})

test('fetchJson: a network error, a 429 and a 5xx are asked again; another 4xx and data of the wrong shape are not', async () => {
  for (const [answers, want, asks] of [
    [['throw', 503, { price: 2 }], { ok: true, data: { price: 2 }, tries: 3 }, 3],
    [[429, { price: 3 }], { ok: true, data: { price: 3 }, tries: 2 }, 2],
    [[404, { price: 4 }], { ok: false, why: 'HTTP 404', tries: 1 }, 1],
    [[{ cost: 4 }, { price: 4 }], { ok: false, why: 'not the expected data: no price', tries: 1 }, 1],
    [['throw'], { ok: false, why: 'Load failed', tries: 3 }, 3],
    [[500], { ok: false, why: 'HTTP 500', tries: 3 }, 3],
  ] as const) {
    const s = server([...answers]), r = got(fetchJson('u', s.deps, parse))
    await s.c.run(30000)
    const { at: _at, ...rest } = r.v as { at?: number }
    assert.deepEqual(rest, want, JSON.stringify(answers)); assert.equal(s.asked.length, asks, JSON.stringify(answers))
  }
})

test('what was brought: a failure never takes the old data away; the lens line says "no data", "as of 14:02" or "old data, from 14:02"', async () => {
  const at = new Date(2026, 11, 8, 14, 2, 30).getTime(), MIN = 60000, FRESH = 5 * MIN
  let k: Kept<Quote> = noData()
  assert.equal(freshness(k, at, FRESH), 'none'); assert.equal(dataLine(k, at, FRESH), 'no data')
  k = keep(k, { ok: false, why: 'HTTP 503', tries: 3 }); assert.equal(dataLine(k, at, FRESH), 'no data · HTTP 503')
  k = keep(k, { ok: true, data: { price: 9 }, at, tries: 1 })
  assert.deepEqual(k, { data: { price: 9 }, at, error: null }); assert.equal(freshness(k, at + 4 * MIN, FRESH), 'fresh'); assert.equal(dataLine(k, at + 4 * MIN, FRESH), 'as of 14:02')
  k = keep(k, { ok: false, why: 'no answer in 8 s', tries: 3 })
  assert.deepEqual(k.data, { price: 9 }, 'the old data stays'); assert.equal(k.error, 'no answer in 8 s')
  assert.equal(freshness(k, at + 6 * MIN, FRESH), 'old'); assert.equal(dataLine(k, at + 6 * MIN, FRESH), 'old data, from 14:02')
  // saved with the state, it is old data after a restart; anything broken is no data
  assert.deepEqual(restoreKept(JSON.parse(JSON.stringify(k)), parse), k)
  for (const bad of [null, 5, 'x', {}, { data: { price: 'x' }, at }, { data: { price: 1 }, at: 'now' }, { data: null, at }]) assert.deepEqual(restoreKept(bad, parse), noData(), JSON.stringify(bad))
})
