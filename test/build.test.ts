// What must be true before the app is packed: the config, what the built app can reach, and scripts/kit/check-dist.mjs, which
// stops a bad pack. From 0.3.0 the built app is live: these tests hold that state on purpose (the live source, the app's
// public repository as the contact, the Transitous host and nothing else, and no recorded answer in what ships).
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
  expect(app.version).toBe('0.4.1'); expect(app.version).toBe(pkg.version); expect(VERSION).toBe(pkg.version); expect(J('package-lock.json').version).toBe(pkg.version)
  expect(app.description).toContain(`Version ${pkg.version} `); expect(read('index.html')).toContain(`Version ${pkg.version} `)        // the two texts that name the version name this one
  expect(app.author).toBe('IndieDevYulin')
  expect(app.entrypoint).toBe('index.html')
  expect(app.min_sdk_version).toBe(pkg.dependencies['@evenrealities/even_hub_sdk'])
  expect(app.tagline.length).toBeLessThanOrEqual(50); expect(app.description.length).toBeLessThanOrEqual(2000)
  expect(pkg.license).toBe('MIT')
})
test('the app asks for two permissions: the network, for the Transitous host alone, and the location', () => {
  const perms = J('app.json').permissions as { name: string; desc: string; whitelist?: string[] }[]
  expect(perms.map((p) => p.name)).toEqual(['network', 'location'])
  expect(perms[0]!.whitelist).toEqual(['https://api.transitous.org']); expect(perms[0]!.whitelist).toEqual([TRANSITOUS])
  expect(perms[1]!.whitelist).toBeUndefined()
  for (const p of perms) { expect(p.desc.length).toBeGreaterThan(20); expect(p.desc.length).toBeLessThanOrEqual(300) }
})
test('the switches as shipped: live data, the app\'s public repository as the contact, the paced rhythm', () => {
  expect(SOURCE).toBe('live'); expect(CONTACT).toBe('https://github.com/IndieDevYulin/ride-radar'); expect(websiteOf(CONTACT)).toBe(CONTACT); expect(RHYTHM).toBe('paced')
  // one place for each switch: nothing else in src/ sets them
  const config = read('src/config.ts')
  expect(config.match(/export const SOURCE\b[^\n]*= 'live'/)).not.toBeNull(); expect(config.match(/export const CONTACT = 'https:\/\/github\.com\/IndieDevYulin\/ride-radar'/)).not.toBeNull()
})
test('no e-mail address anywhere: the contact is a website, in the code, the store text, the phone page, the package files and the readme', () => {
  for (const f of ['app.json', 'index.html', 'package.json', 'README.md', 'src/config.ts', 'src/live.ts']) expect(read(f), f).not.toMatch(/[\w.+-]+@[\w-]+\.[a-z]{2,}/i)
  expect(CONTACT).not.toContain('@'); expect(CONTACT).not.toMatch(/mailto/i)
})
test('the words the store and the phone show say what the app is: live, estimates, the source', () => {
  const app = J('app.json'), html = read('index.html')
  for (const t of [app.description, html]) { expect(t).toContain('LIVE'); expect(t).not.toMatch(/development build|dev build/i); expect(t).toMatch(/estimate/i); expect(t).toContain('Transitous'); expect(t).not.toMatch(/no network request|makes no request|RECORDED answer/i) }
  expect(html).toContain('id="p-mark">LIVE<'); expect(html).not.toContain('chip amber">RECORDED')
  expect(html).toContain('How to test'); expect(html).toContain('color-scheme: dark')
  expect(html).not.toMatch(/(src|href)="(https?:)?\/\//)           // nothing loaded from another site, and no link to tap: in the Even app it would take the app's page away
  expect(html).not.toMatch(/(src|href)="\//)
})
test('the sources are named where Transitous asks: the address of its sources page on the phone page and in the store text, and OpenStreetMap', () => {
  const app = J('app.json'), html = read('index.html'), pkg = J('package.json')
  for (const t of [app.description, html]) { expect(t).toContain('https://transitous.org/sources/'); expect(t).toContain('OpenStreetMap contributors') }
  expect(html).toContain('https://www.openstreetmap.org/copyright')
  // the two addresses are shown, never asked: the kit's check lets exactly these through
  // (and the contact's host, plus user-tapped native Apple/Google Maps navigation links: never fetched)
  expect(pkg.kit.linksOnly).toEqual(['https://transitous.org', 'https://www.openstreetmap.org', 'https://github.com', 'https://maps.apple.com', 'https://www.google.com'])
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
  // `evenhub pack` packs dist/ as it lies, so the pack command builds first (another app of ours once packed a dist/ older than its source)
  expect(pkg.scripts.pack).toMatch(/^npm run build && node scripts\/kit\/check-dist\.mjs && evenhub pack app\.json dist -o ride-radar\.ehpk --sdk-ver 0\.0\.16$/)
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
  // the contact's address is written in one place in the code, src/config.ts
  expect(mine.filter((f) => /github\.com\/indiedevyulin/i.test(read(f)))).toEqual(['src/config.ts'])
  expect(TRANSITOUS).toBe('https://api.transitous.org')
})
test('every place the phone page\'s code writes to is in index.html', () => {
  const html = read('index.html'), ids = new Set([...html.matchAll(/ id="([\w-]+)"/g)].map((m) => m[1]!))
  const used = ['src/phone.ts', 'src/main.ts'].flatMap((f) => [...read(f).matchAll(/\$(?:<[^>]+>)?\('([\w-]+)'\)/g)].map((m) => m[1]!))
  expect(used.length).toBeGreaterThan(10); expect([...new Set(used)].filter((id) => !ids.has(id))).toEqual([])
  for (const id of ['units', 'places', 'menu', 'p-radar', 'chips', 'p-list', 'p-count', 'sheet-settings', 'gear']) expect(used).toContain(id)        // the unit switch, the radar, the chips and the list among them
  expect(ids.has('lens')).toBe(false); expect(html).not.toMatch(/on your glasses|preview of the lens/i)        // the phone holds no copy of the lens
})
test('English only, in everything that ships (until the app is translated)', () => {
  for (const f of ['app.json', 'index.html', ...sources('src').filter((x) => !x.startsWith('src/recorded/')), ...sources('core')]) expect(read(f), f).not.toMatch(/[\u2E80-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFF00-\uFFEF]/)
})
test.skipIf(!built)('dist/ is not older than the source it was built from', () => {
  // A test run after an edit and before a build is red here on purpose: what would be packed is not what the source says.
  // `npm run build` (or `npm run pack`, which builds first) makes it green.
  const newest = (dir: string): [number, string] => readdirSync(join(root, dir), { withFileTypes: true }).reduce<[number, string]>((t, e) => {
    const x: [number, string] = e.isDirectory() ? newest(join(dir, e.name)) : [statSync(join(root, dir, e.name)).mtimeMs, join(dir, e.name)]
    return x[0] > t[0] ? x : t
  }, [0, ''])
  const one = (f: string): [number, string] => [statSync(join(root, f)).mtimeMs, f]
  const source = [newest('core'), newest('src'), one('index.html'), one('app.json'), one('package.json'), one('vite.config.ts')].reduce((a, b) => (b[0] > a[0] ? b : a))
  const builtAt = Math.min(statSync(join(root, 'dist/index.html')).mtimeMs, ...readdirSync(join(root, 'dist/assets')).map((f) => statSync(join(root, 'dist/assets', f)).mtimeMs))
  expect(builtAt >= source[0] ? 'dist/ is up to date' : `${source[1]} is newer than dist/: npm run build (npm run pack does it first)`).toBe('dist/ is up to date')
})
test.skipIf(!built)('the built app is good to pack', () => {
  expect(checkDist(join(root, 'dist'), root)).toEqual([])
})
test.skipIf(!built)('the built app reaches Transitous and nothing else: the live source is in it, the recorded answer is not', () => {
  const files = readdirSync(join(root, 'dist/assets')).filter((f) => f.endsWith('.js'))
  const js = files.map((f) => read(`dist/assets/${f}`)).join('\n'), html = read('dist/index.html')
  expect(js.length).toBeGreaterThan(50_000)
  expect(js).toContain('https://api.transitous.org'); expect(js).toContain('/api/v5/map/trips'); expect(js).toContain('User-Agent')
  expect(js).toContain('https://github.com/IndieDevYulin/ride-radar'); expect(js).toContain('0.4.1')     // the contact and the version, for the User-Agent
  expect(js).toMatch(/getAppLocation/)                                                       // the position, asked of the phone through the SDK
  for (const t of [js, html]) {
    expect(t).not.toMatch(/XMLHttpRequest|new\s+WebSocket|sendBeacon|new\s+EventSource|importScripts|navigator\.geolocation/)
    expect(t).not.toMatch(/127\.0\.0\.1|localhost/)
    expect(t).not.toMatch(/[\w.+-]+@[\w-]+\.(com|org|net|io|dev)\b/i)                        // no e-mail address
  }
  const origins = (t: string) => [...new Set([...t.matchAll(/https?:\/\/[a-z0-9.-]+(?::\d+)?/gi)].map((m) => m[0].toLowerCase()))].filter((o) => o !== 'http://www.w3.org').sort()   // (w3.org: an XML namespace inside the SDK)
  expect(origins(js)).toEqual(['https://api.transitous.org', 'https://github.com', 'https://maps.apple.com', 'https://www.google.com'])          // the one host asked, contact in User-Agent, and user-tapped native map links
  expect(origins(html)).toEqual(['https://github.com', 'https://transitous.org', 'https://www.openstreetmap.org'])   // shown as words: the contact and the sources
  expect(js).toContain('LIVE'); expect(js).toContain('Asking Transitous'); expect(js).toContain('Waiting for your')   // the live source and its own words are in
  expect(js).not.toContain('powell-market'); expect(js).not.toContain('geary-leavenworth')    // the recorded answer and its places are not
})
test.skipIf(!built)('no recorded answer ships: neither the 2026-12-08 recording nor the answer the store pictures replay is in dist/ (the pack is made from dist/ alone)', () => {
  const files = readdirSync(join(root, 'dist/assets'))
  expect(files.filter((f) => f.endsWith('.js')).length).toBe(1)                               // one script: no chunk of the pictures' build
  const shipped = [...files.map((f) => read(`dist/assets/${f}`)), read('dist/index.html')].join('\n')
  const answers = [J('fixtures/transitous-trips-powell-market.json'), J('shots/transitous-trips-powell-market-2026-12-10.json')] as { polyline: string; from: { name: string }; to: { name: string }; trips: { tripId: string }[] }[][]
  for (const a of answers) {
    expect(a.length).toBeGreaterThan(200)
    const names = [...new Set(a.flatMap((p) => [p.from.name, p.to.name]))].filter((n) => n.length >= 12)
    expect(names.length).toBeGreaterThan(20)
    for (const n of names) expect(shipped.includes(n), n).toBe(false)                       // no stop name of either answer
    for (const p of a.slice(0, 50)) { expect(shipped.includes(p.polyline.slice(0, 40))).toBe(false); expect(shipped.includes(p.trips[0]!.tripId)).toBe(false) }
  }
  for (const w of ['shot-t', 'ASKED_AT', '2026-12-10T20:24:41Z', 'shotRig', 'powell-market', 'geary-leavenworth']) expect(shipped.includes(w), w).toBe(false)
  // the one way in for the pictures' answer is a branch on Vite's mode, which a normal build drops
  expect(read('src/main.ts')).toMatch(/import\.meta\.env\.MODE === 'shots' \? \(await import\('\.\.\/shots\/shots\.ts'\)\)/)
  expect(sources('src').filter((f) => /shots\//.test(read(f)))).toEqual(['src/main.ts'])
  expect(J('package.json').scripts.pack).not.toMatch(/shots/); expect(J('package.json').scripts.build).not.toMatch(/shots/)
})
test.skipIf(!built)('the built app is small: under 350 KB (without the recorded answer, well under)', () => {
  const all = (dir: string): number => readdirSync(dir, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? all(join(dir, e.name)) : statSync(join(dir, e.name)).size), 0)
  const bytes = all(join(root, 'dist'))
  console.log(`dist: ${bytes} bytes`)
  expect(bytes).toBeLessThan(350_000)
})
