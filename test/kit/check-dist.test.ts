// The pack gate's rules that every app shares (scripts/kit/check-dist.mjs): the network whitelist, no secrets, and an app
// with no pictures. Each app's own build is checked in the app's test/build.test.ts.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
// @ts-expect-error a plain .mjs script, no types
import { AUTHOR, checkDist, DIST_MAX } from '../../scripts/kit/check-dist.mjs'

const root = new URL('../..', import.meta.url).pathname
const sdk = JSON.parse(readFileSync(join(root, 'node_modules/@evenrealities/even_hub_sdk/package.json'), 'utf8')).version as string
/** a small app that is good to pack and has no pictures; `o` changes its code, its permissions or its package.json */
function app(o: { js?: string; permissions?: unknown[]; pkg?: object; files?: Record<string, string>; author?: string | null } = {}): string[] {
  const dir = mkdtempSync(join(tmpdir(), 'kit-dist-'))
  try {
    writeFileSync(join(dir, 'app.json'), JSON.stringify({ package_id: 'com.example.toy', edition: '202601', name: 'Toy', version: '1.0.0', min_app_version: '2.0.0', min_sdk_version: sdk, ...(o.author === null ? {} : { author: o.author ?? AUTHOR }), entrypoint: 'index.html', permissions: o.permissions ?? [], supported_languages: ['en'] }))
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ version: '1.0.0', dependencies: { '@evenrealities/even_hub_sdk': sdk }, scripts: { pack: `evenhub pack app.json dist -o toy.ehpk --sdk-ver ${sdk}` }, ...o.pkg }))
    mkdirSync(join(dir, 'node_modules/@evenrealities/even_hub_sdk'), { recursive: true }); writeFileSync(join(dir, 'node_modules/@evenrealities/even_hub_sdk/package.json'), JSON.stringify({ version: sdk }))
    mkdirSync(join(dir, 'dist/assets'), { recursive: true })
    writeFileSync(join(dir, 'dist/index.html'), '<!doctype html><script type="module" src="./assets/app.js"></script>')
    writeFileSync(join(dir, 'dist/assets/app.js'), o.js ?? 'console.log("toy")')
    for (const [f, text] of Object.entries(o.files ?? {})) writeFileSync(join(dir, 'dist', f), text)
    return checkDist(join(dir, 'dist'), dir) as string[]
  } finally { rmSync(dir, { recursive: true, force: true }) }
}
const net = (...whitelist: string[]) => [{ name: 'network', desc: 'Reads prices.', whitelist }]

test('the author in app.json is the public developer name and nothing else: it is shown with the app, so a person\'s own name there stops the pack (was: not checked)', () => {
  assert.equal(AUTHOR, 'IndieDevYulin'); assert.deepEqual(app({ author: AUTHOR }), [])
  for (const other of ['Jane Doe', 'indiedevyulin', 'IndieDevYulin ', '']) {
    const bad = app({ author: other })
    assert.match(bad.join('|'), /app\.json author must be "IndieDevYulin", the public developer name \(it is something else\)/, JSON.stringify(other))
    if (other === 'Jane Doe') assert.ok(!bad.join('|').includes(other), 'the message does not repeat the name it found')
  }
  assert.match(app({ author: null }).join('|'), /app\.json author must be "IndieDevYulin".*\(it is missing\)/)
})

test('an app with no pictures is good to pack (was: the gate asked every app for a picture manifest)', () => {
  assert.deepEqual(app(), [])
})

test('the network: every address the code names must be in app.json\'s whitelist, or the phone blocks it without a word (was: not checked)', () => {
  const js = 'fetch("https://api.example.com/v1/quote?s=X")'
  assert.match(app({ js }).join('|'), /names https:\/\/api\.example\.com and app\.json declares no network permission/)
  assert.deepEqual(app({ js, permissions: net('https://api.example.com') }), [])
  assert.match(app({ js, permissions: net('https://other.example.com') }).join('|'), /names https:\/\/api\.example\.com, which is not in app\.json's network whitelist/)
  assert.deepEqual(app({ js: 'fetch("https://API.example.com/x"); const ns = "http://www.w3.org/2000/svg"', permissions: net('https://api.example.com') }), [], 'case does not matter; an XML namespace is not a request')
  for (const bad of ['api.example.com', 'https://api.example.com/', 'https://*.example.com', 'https://api.example.com/v1', 'http://api.example.com']) assert.match(app({ permissions: net(bad) }).join('|'), /one full https origin per entry/, bad)
  assert.match(app({ permissions: [{ name: 'network', desc: 'x' }] }).join('|'), /one full https origin per entry/)
  // an address that is only shown as a link
  const link = 'a.href = "https://creativecommons.org/licenses/by/4.0/"'
  assert.match(app({ js: link }).join('|'), /kit\.linksOnly/); assert.deepEqual(app({ js: link, pkg: { kit: { linksOnly: ['https://creativecommons.org'] } } }), [])
})

// The key-shaped strings below are put together when the test runs, so that this file itself holds nothing a secret
// scanner would take for a key. None of them is or ever was a real key.
const fake = (...parts: string[]) => parts.join('')
const LETTERS = 'abcdefghijklmnopqrstuvwxyz', DIGITS = '0123456789'

test('no secrets in the pack: a key written into the code stops the pack (was: not checked)', () => {
  for (const [js, what] of [
    [`const k = "${fake('sk', '-proj-', LETTERS, '012345')}"`, /an API key/],
    [`headers: { ${fake('Author', 'ization')}: "${fake('Bea', 'rer ', LETTERS, DIGITS)}" }`, /a key or token written into the code/],
    [`const ${fake('api', 'Key')} = "${fake(DIGITS, 'abcdef', DIGITS, 'abcdef')}"`, /a key or token written into the code/],
    [`x = "${fake('AI', 'zaSyA', '1234567890', LETTERS.slice(0, 23))}"`, /a Google API key/],
    [`"${fake('-----BEGIN ', 'PRIVATE', ' KEY-----')}"`, /a private key/],
    [`t="${fake('gh', 'p_', LETTERS, DIGITS)}"`, /a GitHub token/],
  ] as const) assert.match(app({ js }).join('|'), what, js)
  assert.match(app({ files: { '.env': 'KEY=1' } }).join('|'), /dist holds a \.env file/)
  for (const fine of ['const apiKey = getKey()', 'const task = "skim-the-surface-of-the-broth-twice"', 'const token = ""', 'headers: { authorization: user.token }']) assert.deepEqual(app({ js: fine }), [], fine)
})

test('dist is held under 2 MB, unless the app\'s package.json raises it (lensKit.distMaxBytes): an app whose pictures are content may need more', () => {
  const big = { 'big.bin': 'x'.repeat(DIST_MAX) }
  assert.equal(DIST_MAX, 2_000_000)
  assert.ok(app({ files: big }).some((p) => /should be well under 2 MB/.test(p)), 'over 2 MB with no setting')
  assert.deepEqual(app({ files: big, pkg: { lensKit: { distMaxBytes: 5_000_000 } } }), [], 'under the app\'s own limit')
  assert.ok(app({ files: big, pkg: { lensKit: { distMaxBytes: 2_000_010 } } }).some((p) => /well under 2000010 bytes \(package.json lensKit.distMaxBytes\)/.test(p)), 'over the app\'s own limit')
  for (const v of [1_000_000, 60_000_000, 2.5e6 + 0.5, '5000000']) assert.ok(app({ pkg: { lensKit: { distMaxBytes: v } } }).some((p) => /lensKit.distMaxBytes .*: a whole number of bytes/.test(p)), `refused: ${v}`)
})
