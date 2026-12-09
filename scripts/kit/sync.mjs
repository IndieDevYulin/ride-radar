// sync — copy the kit from this folder, its home, into an app, and record what was copied.
//   node scripts/kit/sync.mjs <app folder> [--allow-dirty]
// It refuses when a kit file here has changes that are not committed, because the lock file would then name a commit that
// does not hold what was copied. --allow-dirty copies anyway and says so in the lock file; the app's kit test then fails
// until a clean sync, so such a copy cannot ship unnoticed.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { kitFiles, syncKit } from "./kit-lib.mjs";

const here = resolve(new URL("../..", import.meta.url).pathname), args = process.argv.slice(2), to = args.find(a => !a.startsWith("--"));
if (!to) { console.error("usage: node scripts/kit/sync.mjs <app folder> [--allow-dirty]"); process.exit(2); }
const git = (...a) => execFileSync("git", ["-C", here, ...a], { encoding: "utf8" }).trim();
const commit = git("rev-parse", "HEAD"), changed = git("status", "--porcelain", "--", ...kitFiles(here));
if (changed && !args.includes("--allow-dirty")) { console.error(`kit files here have changes that are not committed:\n${changed}\nCommit them first (or pass --allow-dirty for a trial copy).`); process.exit(1); }
const r = syncKit(here, to, { commit, dirty: !!changed, version: JSON.parse(readFileSync(join(here, "package.json"), "utf8")).version });
console.log(`kit: ${r.copied.length} files copied to ${resolve(to)} from the kit's home at ${commit.slice(0, 7)}${changed ? " (with uncommitted changes)" : ""}${r.removed.length ? `; removed ${r.removed.join(", ")}` : ""}`);
console.log("Next, in the app: npm test (test/kit/kit.test.ts compares every kit file with kit.lock.json).");
