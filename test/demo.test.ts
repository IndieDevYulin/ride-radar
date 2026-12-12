// The web demo (demo/): one self-contained page. It must build, write only to places its page has, and name no
// address it could ask: the recorded answer is inside it.
import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { buildPage } from '../scripts/artifact.ts'

const root = new URL('..', import.meta.url).pathname
const html = await buildPage(true)

test('the demo builds into one page with the recorded answer and its script inside, and loads nothing', () => {
  expect(html.length).toBeGreaterThan(150_000); expect(html).toContain('window.__RECORDED__=')
  expect(html).not.toMatch(/<script[^>]+src=/); expect(html).not.toMatch(/<link[^>]+href=/); expect(html).not.toMatch(/<img|@import|url\(/)
  expect(html).not.toMatch(/(src|href)="(https?:)?\/\//)                   // nothing to load, and no link that would leave the page
})
test('the demo can ask nobody: no call that opens a connection, no address in its script, no part of Even\'s SDK', () => {
  expect(html).not.toMatch(/(?<![\w$.])fetch\s*\(|\.fetch\s*\(|XMLHttpRequest|new\s+WebSocket|sendBeacon|new\s+EventSource|importScripts|navigator\.geolocation/)
  expect(html).not.toMatch(/api\.transitous\.org/); expect(html).not.toMatch(/EvenAppBridge|even_hub_sdk/)
  const origins = [...new Set([...html.matchAll(/https?:\/\/[a-z0-9.-]+/gi)].map(m => m[0].toLowerCase()))]
  expect(origins).toEqual([])                                              // its sources are named in words (transitous.org/sources), not as addresses
})
test('every place the demo\'s code writes to is in its page', () => {
  const page = readFileSync(`${root}demo/index.html`, 'utf8'), code = readFileSync(`${root}demo/main.ts`, 'utf8')
  const ids = new Set([...page.matchAll(/ id="([\w-]+)"/g)].map(m => m[1]!)), used = [...code.matchAll(/\$(?:<[^>]+>)?\('([\w-]+)'\)/g)].map(m => m[1]!)
  expect(used.length).toBeGreaterThan(20); expect([...new Set(used)].filter(id => !ids.has(id))).toEqual([])
})
test('dark only, and what it is is said on the page: recorded, estimates, a design', () => {
  expect(html).toContain('color-scheme: dark'); expect(html).not.toMatch(/prefers-color-scheme/)
  expect(html).toContain('Recorded, not live'); expect(html).toMatch(/estimate/i); expect(html).toContain('A design to judge'); expect(html).toContain('OpenStreetMap contributors'); expect(html).toContain('transitous.org/sources')
})
