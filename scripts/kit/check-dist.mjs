// check-dist — what must be true of dist/ and app.json before they are packed. Run by `npm run build` and `npm run pack`.
// It stops the pack (exit 1) and says why. Each rule is here because breaking it gives an app that Even's portal rejects,
// that ships what it must not, or that departs from Even's packaging page in a way the dev server and the simulator
// cannot show.
//   node scripts/kit/check-dist.mjs [dist] [project root]
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

// The developer name an app is published under. app.json's author is shown with the app, so it is never a person's own
// name. This is the one place it is written: to publish under another developer name, change it here, in the kit's
// home, and sync the kit.
export const AUTHOR = "IndieDevYulin";

// What looks like a secret in a built file. Each pattern is narrow on purpose: a false alarm here stops a pack.
const SECRETS = [
  [/\bsk-[A-Za-z0-9_-]{20,}/, "an API key (sk-…)"], [/\bAIza[0-9A-Za-z_-]{30,}/, "a Google API key"], [/\bgh[pousr]_[A-Za-z0-9]{30,}/, "a GitHub token"],
  [/\bxox[baprs]-[A-Za-z0-9-]{10,}/, "a Slack token"], [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, "a private key"],
  [/\b(?:api[_-]?key|apikey|secret|access[_-]?token|authorization)["'`]?\s*[:=]\s*["'`](?:Bearer\s+)?[A-Za-z0-9_\-.]{20,}["'`]/i, "a key or token written into the code"],
];

/** The largest dist an app may pack, in bytes, unless its package.json says otherwise. */
export const DIST_MAX = 2_000_000;
/** The app's limit: package.json's lensKit.distMaxBytes, a whole number of bytes from DIST_MAX to 50 MB; else DIST_MAX.
 *  A value that is not one gives the problem as a sentence. */
export function distMaxBytes(pkg) { const v = pkg?.lensKit?.distMaxBytes;
  if (v === undefined) return DIST_MAX;
  return Number.isInteger(v) && v >= DIST_MAX && v <= 50_000_000 ? v : `package.json lensKit.distMaxBytes ${JSON.stringify(v)}: a whole number of bytes from ${DIST_MAX} to 50000000`; }

/** → the list of problems, as sentences; empty = good to pack. */
export function checkDist(dist, root) {
  const bad = [], J = f => JSON.parse(readFileSync(f, "utf8")), need = (ok, why) => { if (!ok) bad.push(why); };
  const app = J(join(root, "app.json")), pkg = J(join(root, "package.json"));

  // ---- app.json (Even's packaging page, 2026-12-08)
  need(/^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*)+$/.test(app.package_id || ""), `app.json package_id "${app.package_id}": lowercase reverse-domain, letters and digits, no hyphens`);
  need(typeof app.name === "string" && app.name.length > 0 && app.name.length <= 20, `app.json name "${app.name}": 1 to 20 characters`);
  need(!/even/i.test(app.name || ""), `app.json name "${app.name}": must not contain "Even"`);
  need(/^\d+\.\d+\.\d+$/.test(app.version || ""), `app.json version "${app.version}": x.y.z`);
  need(app.version === pkg.version, `app.json version ${app.version} is not package.json's ${pkg.version}`);
  need(app.author === AUTHOR, `app.json author must be "${AUTHOR}", the public developer name (it ${app.author === undefined ? "is missing" : "is something else"}). It is shown with the app: never a person's own name`);
  need(Array.isArray(app.permissions) && app.permissions.every(p => p && typeof p === "object" && typeof p.name === "string" && typeof p.desc === "string" && p.desc.length >= 1 && p.desc.length <= 300), "app.json permissions: an array of { name, desc (1–300 characters) }; an app that needs none has []");
  need(Array.isArray(app.supported_languages) && app.supported_languages.length > 0, "app.json supported_languages: at least one");
  need(app.entrypoint === "index.html", `app.json entrypoint "${app.entrypoint}": this build writes index.html`);
  need(app.edition === "202601", `app.json edition "${app.edition}": 202601`);

  // ---- one SDK version everywhere: the one installed, the floor in app.json, and the pack command
  let sdk = null; try { sdk = J(join(root, "node_modules/@evenrealities/even_hub_sdk/package.json")).version; } catch { bad.push("the Even SDK is not installed (npm install)"); }
  const dep = (pkg.dependencies || {})["@evenrealities/even_hub_sdk"], packCmd = (pkg.scripts || {}).pack || "", ver = (packCmd.match(/--sdk-ver\s+(\S+)/) || [])[1];
  if (sdk) {
    need(dep === sdk, `package.json pins the SDK at "${dep}"; ${sdk} is installed. Pin the exact version`);
    need(app.min_sdk_version === sdk, `app.json min_sdk_version ${app.min_sdk_version} is not the installed SDK ${sdk}`);
    need(ver === sdk, `the pack script must say --sdk-ver ${sdk} (it says ${ver || "nothing: the CLI then takes npm's latest SDK, whatever that is on the day"})`);
  }

  // ---- the network permission: full https origins, as Even's networking page asks
  const net = (Array.isArray(app.permissions) ? app.permissions : []).find(p => p && p.name === "network"), allowed = new Set((net && Array.isArray(net.whitelist) ? net.whitelist : []).map(o => String(o).replace(/\/+$/, "").toLowerCase()));
  if (net) need(Array.isArray(net.whitelist) && net.whitelist.length > 0 && net.whitelist.every(o => /^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(String(o))), 'app.json network whitelist: one full https origin per entry ("https://api.example.com"), no path, no wildcard, no bare host name');

  const linksOnly = new Set(((pkg.kit || {}).linksOnly || []).map(o => String(o).replace(/\/+$/, "").toLowerCase()));

  // ---- no engine code in the app: the picture engine is a dev module, it makes the pictures at build time and never ships
  need(!Object.keys(pkg.dependencies || {}).some(k => /^g2-(lens|world|assets|anim)$/.test(k)), "package.json: the engine (g2-…) belongs under devDependencies");

  // ---- dist/
  if (!existsSync(join(dist, "index.html"))) { bad.push(`${dist}/index.html is missing: npm run build`); return bad; }
  const html = readFileSync(join(dist, "index.html"), "utf8");
  for (const m of html.matchAll(/\b(?:src|href)\s*=\s*["']([^"']+)["']/g)) { const u = m[1];
    if (/^(https?:)?\/\//.test(u)) bad.push(`index.html loads ${u} from the network: the app declares no network permission`);
    else if (u.startsWith("/")) bad.push(`index.html asks for ${u} by an absolute path: Even's docs ask for paths relative to index.html (vite.config.ts: base: './')`);
    else if (!/^(data:|#)/.test(u) && !existsSync(join(dist, u.split(/[?#]/)[0]))) bad.push(`index.html asks for ${u}, which is not in ${dist}`); }
  need(/<script[^>]+type=["']module["'][^>]+src=/.test(html), "index.html has no module script: the app would never start");
  const files = []; (function walk(d) { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else files.push(p); } })(dist);
  for (const f of files.filter(f => /\.(js|mjs|css|html)$/.test(f))) { const t = readFileSync(f, "utf8"), name = f.slice(dist.length + 1);
    for (const [re, what] of [[/["'`]\/(assets|pictures)\//, "an absolute path into the app's own files"], [/pictureStats|judgePictures|CEL8_PAL|fadeLevel\b|inkGroup/, "engine code (the picture engine belongs to the build, not to the app)"]]) if (re.test(t)) bad.push(`${name} holds ${what}`);
    // every origin the code names is one the Even app will let through. (A request to any other origin is blocked on the
    // phone with no traffic at all, which the dev server and the simulator do not show.) XML namespaces are not requests.
    for (const o of new Set([...t.matchAll(/https?:\/\/[a-z0-9.-]+(?::\d+)?/gi)].map(m => m[0].toLowerCase()))) {
      if (/^http:\/\/www\.w3\.org$/.test(o)) continue;
      if (linksOnly.has(o)) continue;
      const hint = " (an address that is only shown as a link and never asked for goes in package.json under kit.linksOnly)";
      if (!net) bad.push(`${name} names ${o} and app.json declares no network permission${hint}`);
      else if (!allowed.has(o)) bad.push(`${name} names ${o}, which is not in app.json's network whitelist${hint}`); }
    // nothing that looks like a secret: whatever is in the pack can be read by anyone who has the app
    for (const [re, what] of SECRETS) { const m = t.match(re); if (m) bad.push(`${name} holds what looks like ${what} ("${m[0].slice(0, 12)}…"): a key in the pack is public. Keep it on a server the app calls`); } }
  need(!files.some(f => /(^|\/)\.env(\.|$)/.test(f.slice(dist.length))), "dist holds a .env file");
  // every picture the manifest names is there, and nothing else: no report, no source map, no stray file.
  // (An app with no pictures has no public/pictures folder, and then none in dist either.)
  const pics = join(dist, "pictures"), wantsPictures = existsSync(join(root, "public", "pictures")) || existsSync(pics);
  if (!wantsPictures) { /* nothing to check */ }
  else if (!existsSync(join(pics, "manifest.json"))) bad.push("dist/pictures/manifest.json is missing: npm run pictures, then npm run build");
  else { const man = J(join(pics, "manifest.json")), want = new Set(["manifest.json", "blank.png", ...man.pictures.map(p => p.file)]), have = new Set(readdirSync(pics));
    for (const f of want) need(have.has(f), `dist/pictures/${f} is missing`);
    for (const f of have) need(want.has(f), `dist/pictures/${f} is in the app and the manifest does not name it`);
    need(man.pictures.every(p => !("tests" in p)), "dist/pictures/manifest.json holds test records: build the pictures with version 0.2.0 or later of the picture engine");
    need(!/hand/i.test(JSON.stringify(man.pictures.map(p => p.id))) && !man.credits.some(c => /hand/i.test(c.what)), "the pictures include a hand (these apps show no hands)"); }
  need(!files.some(f => /\.map$/.test(f)), "dist holds source maps");
  // The size of dist: 2 MB unless the app's package.json says more ("lensKit": { "distMaxBytes": N }). The setting is the
  // app's own, so it lives in a file the sync never copies (kit.json is a kit file). An app whose pictures are content
  // (a recipe library) may need more: its pictures go to the glasses one step at a time, not at install.
  const max = distMaxBytes(pkg), bytes = files.reduce((s, f) => s + statSync(f).size, 0)
  if (typeof max === "string") bad.push(max); else need(bytes < max, `dist is ${bytes} bytes; this app should be well under ${max === DIST_MAX ? "2 MB" : `${max} bytes (package.json lensKit.distMaxBytes)`}`);
  return bad;
}

if (import.meta.url === new URL(process.argv[1], "file://").href) {
  const root = resolve(process.argv[3] || new URL("../..", import.meta.url).pathname), dist = resolve(process.argv[2] || join(root, "dist")), bad = checkDist(dist, root);
  if (bad.length) { console.error(`check-dist: ${bad.length} problem${bad.length > 1 ? "s" : ""}, not packed\n  ${bad.join("\n  ")}`); process.exit(1); }
  console.log("check-dist: dist and app.json are good to pack");
}
