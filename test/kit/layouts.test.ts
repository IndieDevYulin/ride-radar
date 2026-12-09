import test from 'node:test'
import assert from 'node:assert/strict'
import { FULL, pageLines, pageText, SIDE, sideLayout, textLayout } from '../../src/kit/layouts.ts'
import { textW } from '../../src/kit/textw.ts'
import { checkPage, type TextBox } from '../../src/kit/transport.ts'

test('both layouts keep the page rules, hold their texts by name, and share the head and the bottom line', () => {
  const side = sideLayout({ head: 'H', caption: 'C', line: 'L' }), full = textLayout({ head: 'H', body: 'B', line: 'L' })
  assert.deepEqual(checkPage(side), []); assert.deepEqual(checkPage(full), [])
  const by = (p: typeof side) => Object.fromEntries(p.filter((b): b is TextBox => b.kind === 'text').map((b) => [b.name, b]))
  assert.deepEqual([by(side).head!.content, by(side).caption!.content, by(side).line!.content], ['H', 'C', 'L']); assert.equal(by(full).body!.content, 'B')
  assert.deepEqual(by(side).head, by(full).head); assert.deepEqual(by(side).line, by(full).line)
  assert.equal(side.filter((b) => b.kind === 'image').length, 1); assert.equal(full.filter((b) => b.kind === 'image').length, 0)
  assert.equal(by(side).caption!.w, SIDE.captionPx); assert.equal(by(full).body!.w, FULL.bodyPx)
  assert.deepEqual(checkPage(sideLayout({})), [], 'missing texts are empty, not "undefined"'); assert.ok(!JSON.stringify(sideLayout({})).includes('undefined'))
})

test('pageLines: a block that fits on a page is not split; a longer one runs on; nothing is lost', () => {
  const b = (n: number, tag: string) => Array.from({ length: n }, (_, i) => `${tag}${i}`)
  assert.deepEqual(pageLines([b(3, 'a'), b(3, 'b'), b(3, 'c')], 7).map((p) => p.length), [6, 3])
  assert.deepEqual(pageLines([b(5, 'a'), b(9, 'b')], 7).map((p) => p.length), [7, 7])
  assert.deepEqual(pageLines([], 7), []); assert.deepEqual(pageLines([b(16, 'x')], 7).flat(), b(16, 'x'))
})

test('pageText: a long text is measured, wrapped to the box and cut into pages; every line fits, every word is kept', () => {
  const text = 'Rinse the rice until the water runs clear, then let it drain for ten minutes.\n\nBring two cups of water to a boil. Add the rice, cover, and turn the heat as low as it goes.\n\n' + 'Wait. '.repeat(60)
  const pages = pageText(text, 500, FULL.bodyLines)
  assert.ok(pages.length >= 2)
  for (const p of pages) { assert.ok(p.split('\n').length <= FULL.bodyLines); for (const l of p.split('\n')) assert.ok(textW(l) <= 500, l); assert.ok(p.length <= 1000, 'within the limit for a text when a page is made') }
  assert.deepEqual(pages.join(' ').split(/\s+/).filter(Boolean), text.split(/\s+/).filter(Boolean))
  assert.deepEqual(pageText('', 500, 7), []); assert.deepEqual(pageText('one line', 500, 7), ['one line'])
})
