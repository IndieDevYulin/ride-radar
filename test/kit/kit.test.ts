// The kit as a tracked copy (scripts/kit/kit-lib.mjs). In the kit's home, where it is written, this checks that the kit
// can be copied. In an app, it checks that the kit files there are still the ones that were copied.
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
// @ts-expect-error a plain .mjs script, no types
import { checkKit, checkSource, kitFiles, LOCK, syncKit } from '../../scripts/kit/kit-lib.mjs'

const root = new URL('../..', import.meta.url).pathname
const isApp = existsSync(join(root, LOCK))

test('in an app: every kit file is the one that was copied from the kit\'s home, and nothing else sits in the kit folders', { skip: !isApp && 'this is the kit\'s source (no kit.lock.json)' }, () => {
  assert.deepEqual(checkKit(root), [])
})

test('the kit is whole: every named file is there, and no kit file imports a file outside the kit', () => {
  assert.deepEqual(checkSource(root), [])
  const files = kitFiles(root) as string[]
  for (const f of ['KIT.md', 'kit.json', 'src/kit/shell.ts', 'src/kit/transport.ts', 'src/kit/glasses.ts', 'src/kit/events.ts', 'src/kit/layouts.ts', 'src/kit/textw.ts', 'src/kit/timers.ts', 'src/kit/net.ts', 'src/kit/ui.css', 'src/kit/ui.ts',
    'test/kit/fakes.ts', 'test/kit/kit.test.ts', 'test/kit/ui.test.ts', 'scripts/kit/kit-lib.mjs', 'scripts/kit/sync.mjs', 'scripts/kit/check-dist.mjs']) assert.ok(files.includes(f), f)
  assert.ok(files.every((f) => !/(^|\/)(app|run|main)\.ts$/.test(f)), 'nothing of the home app itself is in the kit')
})

test('sync: the kit is copied with the commit it came from and each file\'s hash; a kit file changed by hand, missing or added in the app is reported', { skip: isApp && 'run where the kit is written' }, () => {
  const app = mkdtempSync(join(tmpdir(), 'kit-app-'))
  try {
    assert.match((checkKit(app) as string[]).join('|'), /kit\.lock\.json is missing/)
    const r = syncKit(root, app, { commit: 'abc1234def', dirty: false, version: '9.9.9' }, '2026-12-08T21:00:00.000Z')
    assert.deepEqual(r.copied, kitFiles(root)); assert.deepEqual(checkKit(app), [])
    const lock = JSON.parse(readFileSync(join(app, LOCK), 'utf8'))
    assert.deepEqual(lock.from, { repo: JSON.parse(readFileSync(join(root, 'kit.json'), 'utf8')).source, commit: 'abc1234def', dirty: false, version: '9.9.9' }); assert.equal(lock.at, '2026-12-08T21:00:00.000Z')
    assert.deepEqual(Object.keys(lock.files), kitFiles(root)); assert.match(lock.files['src/kit/shell.ts'], /^[0-9a-f]{64}$/)
    assert.equal(readFileSync(join(app, 'src/kit/shell.ts'), 'utf8'), readFileSync(join(root, 'src/kit/shell.ts'), 'utf8'))
    // the app's own files are left alone, and one of its files under a kit folder is reported
    writeFileSync(join(app, 'src/app.ts'), '// the app'); assert.deepEqual(checkKit(app), [])
    writeFileSync(join(app, 'src/kit/mine.ts'), '// not from the kit'); assert.match((checkKit(app) as string[]).join('|'), /src\/kit\/mine\.ts is under a kit folder and did not come with the kit/)
    rmSync(join(app, 'src/kit/mine.ts'))
    // a kit file edited in the app
    writeFileSync(join(app, 'src/kit/shell.ts'), readFileSync(join(app, 'src/kit/shell.ts'), 'utf8') + '\n// a quick fix')
    assert.match((checkKit(app) as string[]).join('|'), /src\/kit\/shell\.ts was changed in this app/)
    // …is put right by the next sync, which also removes a file the kit no longer has
    lock.files['src/kit/gone.ts'] = 'x'; writeFileSync(join(app, LOCK), JSON.stringify(lock)); writeFileSync(join(app, 'src/kit/gone.ts'), '// from an older kit')
    const again = syncKit(root, app, { commit: 'fff0000', dirty: false, version: '9.9.9' })
    assert.deepEqual(again.removed, ['src/kit/gone.ts']); assert.ok(!existsSync(join(app, 'src/kit/gone.ts'))); assert.deepEqual(checkKit(app), [])
    assert.equal(readFileSync(join(app, 'src/app.ts'), 'utf8'), '// the app')
    rmSync(join(app, 'src/kit/net.ts')); assert.match((checkKit(app) as string[]).join('|'), /src\/kit\/net\.ts is missing/)
    // a copy of uncommitted kit files cannot pass: its commit does not name what was copied
    syncKit(root, app, { commit: 'fff0000', dirty: true, version: '9.9.9' }); assert.match((checkKit(app) as string[]).join('|'), /changes that were not committed/)
    assert.throws(() => syncKit(root, root, { commit: 'x', dirty: false, version: '0' }), /into its own source/)
  } finally { rmSync(app, { recursive: true, force: true }) }
})
