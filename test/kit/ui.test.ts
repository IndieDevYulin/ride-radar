import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { EV_ICONS, evIcon, type EvIconName } from '../../src/kit/ui.ts'

const root = new URL('../..', import.meta.url).pathname
const ASCII = /^[\x00-\x7f]*$/

const REQUIRED_ICONS: readonly EvIconName[] = [
  'back',
  'chevron',
  'plus',
  'check',
  'more',
  'settings',
  'close',
  'refresh',
]

const REQUIRED_TOKENS = [
  '--ev-bg',
  '--ev-surface',
  '--ev-surface-recessed',
  '--ev-surface-active',
  '--ev-divider',
  '--ev-border',
  '--ev-text',
  '--ev-text-secondary',
  '--ev-text-muted',
  '--ev-btn-primary-bg',
  '--ev-btn-primary-fg',
  '--ev-accent-warm',
  '--ev-accent-warm-fg',
  '--ev-status-ok',
  '--ev-status-warn',
  '--ev-status-err',
  '--ev-font',
]

const REQUIRED_CLASSES = [
  '.ev-page',
  '.ev-topbar',
  '.ev-icon-btn',
  '.ev-topbar-title',
  '.ev-section-label',
  '.ev-card',
  '.ev-row',
  '.ev-row-title',
  '.ev-row-sub',
  '.ev-row-value',
  '.ev-row-trail',
  '.ev-switch',
  '.ev-check',
  '.ev-seg',
  '.ev-chips',
  '.ev-chip',
  '.ev-btn',
  '.ev-btn-primary',
  '.ev-btn-warm',
  '.ev-btn-ghost',
  '.ev-input',
  '.ev-status',
  '.ev-sheet',
  '.ev-sheet-panel',
  '.ev-details',
]

test('EV_ICONS provides every named icon as a valid pure-ASCII SVG', () => {
  assert.deepEqual(Object.keys(EV_ICONS).sort(), [...REQUIRED_ICONS].sort())
  for (const name of REQUIRED_ICONS) {
    const svg = EV_ICONS[name]
    assert.ok(ASCII.test(svg), `${name} must be pure ASCII`)
    assert.match(svg, /^<svg\b[^>]*viewBox="0 0 \d+ \d+"[^>]*>.*<\/svg>$/, `${name} must be a valid inline SVG`)
    assert.match(svg, /<rect\b/, `${name} must use pixel-stepped rect geometry`)
    assert.ok(!/<script/i.test(svg), `${name} must not contain script`)
  }
  assert.match(evIcon('back', 24), /width="24" height="24"/)
  assert.equal(evIcon('plus'), EV_ICONS.plus)
})

test('src/kit/ui.ts and src/kit/ui.css are pure ASCII and define all core tokens and classes', () => {
  const ts = readFileSync(join(root, 'src/kit/ui.ts'), 'utf8')
  const css = readFileSync(join(root, 'src/kit/ui.css'), 'utf8')
  assert.ok(ASCII.test(ts), 'src/kit/ui.ts must be pure ASCII')
  assert.ok(ASCII.test(css), 'src/kit/ui.css must be pure ASCII')
  for (const token of REQUIRED_TOKENS) {
    assert.ok(css.includes(`${token}:`), `ui.css must define ${token}`)
  }
  for (const cls of REQUIRED_CLASSES) {
    assert.ok(css.includes(cls), `ui.css must define ${cls}`)
  }
})
