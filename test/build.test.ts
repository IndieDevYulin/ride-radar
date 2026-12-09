// What must be true before the app is packed: the config, that 0.1.0 can reach no network, and scripts/kit/check-dist.mjs,
// which stops a bad pack.
import { expect, test } from 'bun:test'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
// @ts-expect-error a plain .mjs script, no types
import { checkDist } from '../scripts/kit/check-dist.mjs'
import { PLACES } from '../fixtures/places.ts'
import { CONTACT, RHYTHM, SOURCE, VERSION } from '../src/config.ts'
import { TRANSITOUS, websiteOf } from '../src/live.ts'

const root = new URL('..', import.meta.url).pathname
const read = (f: string) => readFileSync(join(root, f), 'utf8'), J = (f: string) => JSON.parse(read(f))
const built = existsSync(join(root, 'dist/index.html'))
const sources = (dir: string): string[] => readdirSync(join(root, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? sources(`${dir}/${e.name}`) : /\.(ts|mjs|html|json)$/.test(e.name) ? [`${dir}/${e.name}`] : []))

test('app.json: the package id, the name, the version, the public developer name', () => {
  const app = J('app.json'), pkg = J('package.json')
  expect(app.package_id).toBe('com.indiedevyulin.rideradar')
  expect(app.name).toBe('Ride Radar'); expect(app.name.length).toBeLessThanOrEqual(20); expect(app.name).not.toMatch(/even/i)
  expect(app.version).toBe('0.1.0'); expect(app.version).toBe(pkg.version); expect(VERSION).toBe(pkg.version)
  expect(app.author).toBe('IndieDevYulin')
  expect(app.entrypoint).toBe('index.html')
  expect(app.min_sdk_version).toBe(pkg.dependencies['@evenrealities/even_hub_sdk'])
  expect(app.tagline.length).toBeLessThanOrEqual(50); expect(app.description.length).toBeLessThanOrEqual(2000)
  expect(pkg.license).toBe('MIT')
})
test('0.1.0 asks for no permission: no network, no location', () => {
  expect(J('app.json').permissions).toEqual([])
})
test('the switches as shipped: recorded data, an empty contact, the paced rhythm', () => {
  expect(SOURCE).toBe('recorded'); expect(CONTACT).toBe(''); expect(websiteOf(CONTACT)).toBeNull(); expect(RHYTHM).toBe('paced')
  // one place for each switch: nothing else in src/ sets them
  const config = read('src/config.ts')
  expect(config.match(/export const SOURCE\b[^\n]*= 'recorded'/)).not.toBeNull(); expect(config.match(/export const CONTACT = ''/)).not.toBeNull()
})
test('the words the store and the phone show say what the app is: recorded, estimates, the source', () => {
  const app = J('app.json'), html = read('index.html')
  for (const t of [app.description, html]) { expect(t).toContain('RECORDED'); expect(t).toMatch(/estimate/i); expect(t).toContain('Transitous'); expect(t).toMatch(/no network request|makes no request/i) }
  expect(html).toContain('How to test'); expect(html).toContain('color-scheme: dark')
  expect(html).not.toMatch(/(src|href)="(https?:)?\/\//)           // nothing loaded from another site, and no link to tap: in the Even app it would take the app's page away
  expect(html).not.toMatch(/(src|href)="\//)
})
test('the sources are named where Transitous asks: the address of its sources page on the phone page and in the store text, and OpenStreetMap', () => {
  const app = J('app.json'), html = read('index.html'), pkg = J('package.json')
  for (const t of [app.description, html]) { expect(t).toContain('https://transitous.org/sources/'); expect(t).toContain('OpenStreetMap contributors') }
  expect(html).toContain('https://www.openstreetmap.org/copyright')
  // the two addresses are shown, never asked: the kit's check lets exactly these through
  expect(pkg.kit.linksOnly).toEqual(['https://transitous.org', 'https://www.openstreetmap.org'])
})
test('nothing personal in what the app itself says: no person\'s name, no address; the only places are the two public points', () => {
  const shipped = ['app.json', 'index.html', ...sources('src').filter((f) => !f.startsWith('src/kit/') && !f.startsWith('src/recorded/')), ...sources('core'), 'fixtures/places.ts']
  for (const f of shipped) {
    const t = read(f)
    expect(t, f).not.toMatch(/[\w.+-]+@[\w-]+\.[a-z]{2,}/i)                // no email address
    expect(t.replaceAll('IndieDevYulin', '').replaceAll('indiedevyulin', ''), f).not.toMatch(/yulin/i)   // the public developer name is the only form
  }
  expect(PLACES.map((p) => [p.id, p.name])).toEqual([['powell-market', 'Powell & Market'], ['geary-leavenworth', 'Geary & Leavenworth']])
  expect([...new Set(PLACES.map((p) => p.file))]).toEqual(['transitous-trips-powell-market.json'])     // one answer, of San Francisco
  expect(readdirSync(join(root, 'fixtures')).sort()).toEqual(['places.ts', 'transitous-trips-powell-market.json'])
  expect(readdirSync(join(root, 'src/recorded'))).toEqual(['powell-market.json'])
})
test('the public tree stands without the private folder: nothing outside it reads from it, and the list for the public copy names it', () => {
  for (const f of [...sources('core'), ...sources('src'), ...sources('test'), ...sources('demo'), ...sources('scripts'), ...sources('fixtures'), 'index.html', 'app.json', 'package.json', 'vite.config.ts', 'tsconfig.json']) {
    expect(read(f), f).not.toMatch(/private\/(fixtures|test)|from '[^']*private\//)
  }
  // .publicignore is itself left out of a public copy: where it is present, it names the private folder, itself and PUBLIC.md
  if (existsSync(join(root, '.publicignore'))) expect(read('.publicignore').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))).toEqual(['private/', 'PUBLIC.md', '.publicignore'])
})
test("the build writes paths relative to index.html, as Even's first-app page asks, and the pack goes through the kit's gate", () => {
  expect(read('vite.config.ts')).toMatch(/^\s*base:\s*'\.\/'/m)
  const pkg = J('package.json')
  expect(pkg.scripts.build).toMatch(/vite build && node scripts\/kit\/check-dist\.mjs$/)
  expect(pkg.scripts.pack).toMatch(/^node scripts\/kit\/check-dist\.mjs && evenhub pack app\.json dist -o ride-radar\.ehpk --sdk-ver 0\.0\.16$/)
  expect(Object.keys(pkg.dependencies).sort()).toEqual(['@evenrealities/even_hub_sdk', 'fflate'])   // the SDK and the PNG's compression: no engine, nothing else
  for (const [name, v] of Object.entries(pkg.dependencies)) expect(v, name).toMatch(/^\d+\.\d+\.\d+$/)   // pinned
})
test('no engine code in the app', () => {
  for (const f of [...sources('src'), ...sources('core'), 'package.json']) expect(read(f)).not.toMatch(/g2-world|g2-lens|g2-anim/)
})
test('the only code that can name Transitous is the live source, and only main.ts can start it', () => {
  const mine = sources('src').filter((f) => !f.startsWith('src/kit/') && f.endsWith('.ts'))
  expect(mine.filter((f) => /api\.transitous\.org/.test(read(f)))).toEqual(['src/live.ts'])
  expect(mine.filter((f) => /from '\.\/live\.ts'/.test(read(f)))).toEqual(['src/main.ts'])
  expect(mine.filter((f) => /from '\.\/position\.ts'/.test(read(f)))).toEqual(['src/main.ts'])
  // every network call in the app's own code: one, in main.ts, handed to the live source
  const calls = mine.flatMap((f) => [...read(f).matchAll(/(?<![\w.])fetch\(|XMLHttpRequest|WebSocket|sendBeacon|EventSource|navigator\.geolocation/g)].map((m) => `${f}: ${m[0]}`))
  expect(calls).toEqual(['src/main.ts: fetch('])
  expect(read('src/main.ts')).toMatch(/SOURCE === 'live'\s*\?\s*liveSource\(/)
  // the contact's address is written in one place only, src/config.ts, and not yet there
  expect(mine.filter((f) => f !== 'src/config.ts' && /github\.com\/indiedevyulin/i.test(read(f)))).toEqual([])
  expect(TRANSITOUS).toBe('https://api.transitous.org')
})
test.skipIf(!built)('the built app is good to pack', () => {
  expect(checkDist(join(root, 'dist'), root)).toEqual([])
})
test.skipIf(!built)('the built app cannot reach Transitous, or anything: the live source is not in it, and no call that opens a connection', () => {
  const files = readdirSync(join(root, 'dist/assets')).filter((f) => f.endsWith('.js'))
  const js = files.map((f) => read(`dist/assets/${f}`)).join('\n'), html = read('dist/index.html')
  expect(js.length).toBeGreaterThan(100_000)
  for (const t of [js, html]) {
    expect(t).not.toMatch(/api\.transitous\.org/i); expect(t).not.toMatch(/\/api\/v\d+\/map\/trips/); expect(t).not.toContain('User-Agent')
    expect(t).not.toMatch(/(?<![\w$.])fetch\s*\(|\.fetch\s*\(|XMLHttpRequest|new\s+WebSocket|sendBeacon|new\s+EventSource|importScripts|navigator\.geolocation/)
    expect(t).not.toMatch(/127\.0\.0\.1|localhost/)
  }
  const origins = (t: string) => [...new Set([...t.matchAll(/https?:\/\/[a-z0-9.-]+(?::\d+)?/gi)].map((m) => m[0].toLowerCase()))].filter((o) => o !== 'http://www.w3.org').sort()   // (w3.org: an XML namespace inside the SDK)
  expect(origins(js)).toEqual([])                                                          // the code names no address at all
  expect(origins(html)).toEqual(['https://transitous.org', 'https://www.openstreetmap.org'])   // the page shows two, as words: its sources
  expect(js).not.toMatch(/transitous\.org/i)
  expect(js).toContain('RECORDED'); expect(js).toContain('powell-market'); expect(js).toContain('geary-leavenworth')   // the recorded source and its two places are
  expect(js).not.toContain('Asking Transitous'); expect(js).not.toContain('Live data is not set up')   // the live source's own words are not
})
test.skipIf(!built)('the built app is small: under 350 KB, about half of it the recorded answer', () => {
  const all = (dir: string): number => readdirSync(dir, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? all(join(dir, e.name)) : statSync(join(dir, e.name)).size), 0)
  const bytes = all(join(root, 'dist'))
  console.log(`dist: ${bytes} bytes`)
  expect(bytes).toBeLessThan(350_000)
})
