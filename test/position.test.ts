// The phone's position (src/position.ts): written for the live source, not used in the built app.
import { describe, expect, test } from 'bun:test'
import { WORST_ACCURACY_M, phonePosition, type PositionBridge } from '../src/position.ts'
import { fakeClock } from './kit/fakes.ts'

type Fix = Awaited<ReturnType<PositionBridge['getAppLocation']>>
function ask(fix: Fix | 'throw' | 'never' | 'no bridge', timeoutMs = 5000) {
  const clock = fakeClock(), asked: unknown[] = []
  const bridge = async (): Promise<PositionBridge> => {
    if (fix === 'no bridge') throw new Error('no bridge')
    return { getAppLocation: async (o) => { asked.push(o); if (fix === 'throw') throw new Error('denied'); if (fix === 'never') return new Promise<never>(() => {}); return fix } }
  }
  const where = phonePosition(bridge, clock.sleep, timeoutMs)
  return { clock, asked, get: async () => { const p = where(); await clock.run(); return p } }
}

describe('one question to the phone', () => {
  test('a believable fix is the position, and the phone is asked with the time limit', async () => {
    const a = ask({ latitude: 37.7847, longitude: -122.4079, accuracy: 12 })
    expect(await a.get()).toEqual({ lat: 37.7847, lon: -122.4079 })
    expect(a.asked).toEqual([{ timeoutMs: 5000 }])
    expect(await ask({ latitude: -33.9, longitude: 151.2 }).get()).toEqual({ lat: -33.9, lon: 151.2 })       // no accuracy given: taken
  })
  test('no fix, no permission, no bridge: null, never a throw', async () => {
    expect(await ask(null).get()).toBeNull(); expect(await ask('throw').get()).toBeNull(); expect(await ask('no bridge').get()).toBeNull()
  })
  test('numbers that are not a place on earth are no position', async () => {
    for (const fix of [{ latitude: NaN, longitude: 1 }, { latitude: 91, longitude: 1 }, { latitude: 1, longitude: 181 }, { latitude: 0, longitude: 0 }, { latitude: Infinity, longitude: 0 }]) expect(await ask(fix).get()).toBeNull()
    expect(await ask({ latitude: '37' as unknown as number, longitude: -122 }).get()).toBeNull()
  })
  test('a fix too coarse for a 500 m circle is no position', async () => {
    expect(await ask({ latitude: 37, longitude: -122, accuracy: WORST_ACCURACY_M + 1 }).get()).toBeNull()
    expect(await ask({ latitude: 37, longitude: -122, accuracy: WORST_ACCURACY_M }).get()).toEqual({ lat: 37, lon: -122 })
  })
  test('a phone that never answers is given up one second after its own time limit', async () => {
    const a = ask('never', 3000), t0 = a.clock.now()
    expect(await a.get()).toBeNull()
    expect(a.clock.now() - t0).toBe(4000)
  })
})
