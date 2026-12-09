import test from 'node:test'
import assert from 'node:assert/strict'
import { clockTime, countdown, endedBetween, isOver, leftMs, nextEnd, restoreTimers, span, startTimer, stopTimer, timerText, type Timers } from '../../src/kit/timers.ts'

const T0 = Date.UTC(2026, 11, 8, 20, 0, 0), MIN = 60000

test('several timers at once, each its own end time: what is left is read from the clock, however late or often it is asked', () => {
  let t: Timers = {}
  t = startTimer(t, 'rice', 12 * MIN, T0, 'Rice'); t = startTimer(t, 'eggs', 7 * MIN, T0 + MIN); t = startTimer(t, 'tea', 3 * MIN, T0 + 2 * MIN)
  assert.deepEqual([leftMs(t, 'rice', T0 + 2 * MIN), leftMs(t, 'eggs', T0 + 2 * MIN), leftMs(t, 'tea', T0 + 2 * MIN)], [10 * MIN, 6 * MIN, 3 * MIN])
  assert.equal(leftMs(t, 'none', T0), null); assert.equal(leftMs(t, 'tea', T0 + 99 * MIN), 0)
  assert.equal(isOver(t, 'tea', T0 + 5 * MIN), true); assert.equal(isOver(t, 'rice', T0 + 5 * MIN), false); assert.equal(isOver(t, 'none', T0), false)
  assert.equal(nextEnd(t, T0 + 2 * MIN), T0 + 5 * MIN); assert.equal(nextEnd(t, T0 + 6 * MIN), T0 + 8 * MIN); assert.equal(nextEnd(t, T0 + 60 * MIN), null)
  t = stopTimer(t, 'eggs'); assert.deepEqual(Object.keys(t), ['rice', 'tea']); assert.deepEqual(stopTimer(t, 'none'), t)
  assert.equal(startTimer(t, 'tea', MIN, T0 + 20 * MIN).tea!.endsAt, T0 + 21 * MIN, 'starting a timer again replaces it')
})

test('a page that slept: every timer that ended meanwhile is found once, earliest first, and none twice', () => {
  let t: Timers = {}
  t = startTimer(t, 'rice', 12 * MIN, T0); t = startTimer(t, 'eggs', 7 * MIN, T0); t = startTimer(t, 'tea', 3 * MIN, T0)
  assert.deepEqual(endedBetween(t, T0, T0 + MIN), [])
  assert.deepEqual(endedBetween(t, T0 + MIN, T0 + 3 * MIN), ['tea'], 'ends exactly now: over')
  assert.deepEqual(endedBetween(t, T0 + 3 * MIN, T0 + 3 * MIN + 1000), [], 'not announced a second time')
  assert.deepEqual(endedBetween(t, T0 + 3 * MIN + 1000, T0 + 30 * MIN), ['eggs', 'rice'], 'a wake after 27 minutes: both, in the order they ended')
})

test('saved timers: one that is running goes on, one that ended while the app was away is kept as ended, and a broken or impossible one is dropped', () => {
  const t = startTimer(startTimer({}, 'rice', 12 * MIN, T0, 'Rice'), 'tea', 3 * MIN, T0), saved = JSON.parse(JSON.stringify(t))
  const back = restoreTimers(saved, T0 + 5 * MIN)
  assert.deepEqual(back, t); assert.equal(leftMs(back, 'rice', T0 + 5 * MIN), 7 * MIN); assert.equal(isOver(back, 'tea', T0 + 5 * MIN), true)
  assert.deepEqual(Object.keys(restoreTimers(saved, T0 + 25 * 3600 * 1000)), [], 'ended more than a day ago: gone')
  assert.deepEqual(Object.keys(restoreTimers(saved, T0 - 60 * MIN)), [], 'a timer cannot end later than its own length from now (the clock was set back)')
  for (const bad of [null, 'x', 7, [], { a: null }, { a: 5 }, { a: { endsAt: 'soon', ms: 5 } }, { a: { endsAt: T0, ms: -1 } }, { a: { endsAt: NaN, ms: 1 } }, { a: { endsAt: 0, ms: 1 } }]) assert.deepEqual(restoreTimers(bad, T0), {}, JSON.stringify(bad))
  assert.deepEqual(restoreTimers({ a: { endsAt: T0 + 1000, ms: 5000, label: 9, extra: 1 } }, T0), { a: { endsAt: T0 + 1000, ms: 5000 } })
})

test('times as text: a countdown never reads 0:00 while time is left, and a timer says when it ends, so a lens that stopped still tells the truth', () => {
  assert.deepEqual([0, 1, 999, 1000, 7000, 598000, 3870000].map(countdown), ['0:00', '0:01', '0:01', '0:01', '0:07', '9:58', '1:04:30'])
  assert.deepEqual([0, 9400, 42000, 59600, 302000, 3600000, 3 * 3600000 + 5 * 60000 + 9000].map(span), ['0 s', '9 s', '42 s', '1 min 0 s', '5 min 2 s', '1 h 0 min', '3 h 5 min'])
  assert.match(clockTime(T0 + 9000), /^\d\d:00:09$/); assert.match(clockTime(T0 + 2 * MIN, false), /^\d\d:02$/)
  const t = startTimer({}, 'rice', 10 * MIN, T0).rice!
  assert.equal(timerText(t, T0 + 2000), `9:58 · ends ${clockTime(T0 + 10 * MIN)}`); assert.equal(timerText(t, T0 + 10 * MIN), `done · ended ${clockTime(T0 + 10 * MIN)}`)
})
