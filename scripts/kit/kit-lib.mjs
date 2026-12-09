// kit-lib — the kit as a tracked copy. The kit is the files that kit.json names: every file under its folders, and its
// single files. An app does not write these files: scripts/kit/sync.mjs copies them from the kit's home and writes
// kit.lock.json beside them (which commit of the home they came from, and each file's sha256), and test/kit/kit.test.ts,
// run by the app's own `npm test`, fails when a kit file in the app is no longer the one that was copied.
// Why a copy and not a package: an app is packed from its own folder, several apps are built at the same time, and a
// change to the kit must reach an app only when that app takes it.
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, posix, resolve } from "node:path";

export const LOCK = "kit.lock.json";
const J = f => JSON.parse(readFileSync(f, "utf8"));
const walk = (root, dir) => !existsSync(join(root, dir)) ? [] : readdirSync(join(root, dir)).flatMap(f => statSync(join(root, dir, f)).isDirectory() ? walk(root, posix.join(dir, f)) : [posix.join(dir, f)]);
export const sha256 = file => createHash("sha256").update(readFileSync(file)).digest("hex");

/** The kit's files in `root`, as paths from the root with forward slashes, sorted. */
export function kitFiles(root) {
  const k = J(join(root, "kit.json"));
  return [...new Set([...k.folders.flatMap(d => walk(root, d)), ...k.files])].sort();
}

/** Problems in the kit's own source: a named file that is missing, and a kit file that imports a file outside the kit
 *  (it would not be there in an app). Empty = the kit can be copied. */
export function checkSource(root) {
  const files = kitFiles(root), set = new Set(files), bad = [];
  for (const f of files) {
    if (!existsSync(join(root, f))) { bad.push(`${f} is named in kit.json and is not there`); continue; }
    if (!/\.(ts|mjs|js)$/.test(f)) continue;
    const text = readFileSync(join(root, f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    for (const m of text.matchAll(/\b(?:from|import)\s*\(?\s*["'](\.{1,2}\/[^"']+)["']/g)) {
      const to = posix.normalize(posix.join(posix.dirname(f), m[1]));
      if (!set.has(to)) bad.push(`${f} imports ${m[1]}, which is not a kit file`);
    }
  }
  return bad;
}

/** Copy the kit from `from` into the app at `to`, and write the app's kit.lock.json. Files that an earlier sync put there
 *  and the kit no longer has are removed. `source` = { commit, dirty, version }: what the copy is a copy of.
 *  → { copied, removed, lock } */
export function syncKit(from, to, source, at = new Date().toISOString()) {
  from = resolve(from); to = resolve(to);
  if (from === to) throw new Error("the kit cannot be synced into its own source");
  const bad = checkSource(from);
  if (bad.length) throw new Error(`the kit is not fit to copy:\n  ${bad.join("\n  ")}`);
  const files = kitFiles(from), before = existsSync(join(to, LOCK)) ? Object.keys(J(join(to, LOCK)).files) : [];
  const removed = before.filter(f => !files.includes(f));
  for (const f of removed) rmSync(join(to, f), { force: true });
  for (const f of files) { mkdirSync(dirname(join(to, f)), { recursive: true }); cpSync(join(from, f), join(to, f)); }
  const lock = { kit: J(join(from, "kit.json")).name, from: { repo: J(join(from, "kit.json")).source, ...source }, at, files: Object.fromEntries(files.map(f => [f, sha256(join(to, f))])) };
  writeFileSync(join(to, LOCK), JSON.stringify(lock, null, 2) + "\n");
  return { copied: files, removed, lock };
}

/** Problems with the kit in an app: a kit file that was changed by hand, is missing, or was added under a kit folder
 *  without a sync. Empty = the app's kit is the one kit.lock.json names. */
export function checkKit(appRoot) {
  if (!existsSync(join(appRoot, LOCK))) return [`${LOCK} is missing: this app's kit was never synced (node scripts/kit/sync.mjs <app folder>, run in the kit's home)`];
  const lock = J(join(appRoot, LOCK)), bad = [], from = `${lock.from.repo} ${String(lock.from.commit).slice(0, 7)}`;
  for (const [f, hash] of Object.entries(lock.files)) {
    if (!existsSync(join(appRoot, f))) bad.push(`${f} is missing (it came with the kit from ${from})`);
    else if (sha256(join(appRoot, f)) !== hash) bad.push(`${f} was changed in this app. Kit files are not edited in an app: change it in the kit's home, then sync again`);
  }
  for (const f of kitFiles(appRoot)) if (!(f in lock.files)) bad.push(`${f} is under a kit folder and did not come with the kit: an app's own files live outside src/kit, test/kit and scripts/kit`);
  if (lock.from.dirty) bad.push(`the kit was copied from a folder with changes that were not committed, so ${from} does not name it: commit there, then sync again`);
  return bad;
}
