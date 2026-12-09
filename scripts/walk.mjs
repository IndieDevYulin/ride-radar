// walk — the BUILT app (dist/, what gets packed) in the Even Hub simulator, driven through its automation API, with a
// screenshot of the lens at every step. One command: npm run build && npm run walk
//
// What it starts, and stops again when it is done:
//   1. a small file server for dist/, under a sub-folder of its address (/app/), so the walk runs what gets packed and
//      would fail if the build asked for anything by an absolute path. It serves files and nothing else: the app's data
//      is inside it, and any request the app made for something else is counted as a failure;
//   2. the simulator, pointed at that address, with its automation API on a local port. It is started twice: at Powell
//      and Market from the first second, and at Geary and Leavenworth 60 s into the replay
//      ("?place=geary-leavenworth&t=60"), where the circle widens to 1 km about 26 seconds later and narrows a minute after.
// What a step checks:
//   - what the app says the lens shows: it writes a console line whenever the words or the picture change,
//     "[ride-radar] lens: {…}", and one for every radar picture the glasses took, "[ride-radar] sent: {…}";
//   - that the lens frame changed when it had to (for the radar: the left half of the frame);
//   - that the frame is lit, words and radar.
// At the end: no console line at level "error", no note from the app, no request outside the app's own files.
//
// A frozen page. When the Mac's screen is locked or the simulator's window is hidden, macOS slows the page's timers to
// a few ticks a minute. The steps that wait for the app to move by itself (a new picture, the age line, the circle widening) are then
// nudged with ring inputs and reported as NOT JUDGED ("n/j"), never as passed: they show the right words, not that the
// words arrive unattended. Run again with the screen unlocked to judge them. test/run.test.ts shows the same logic with
// a clock under the test's control.
// Screenshots: out/sim-NN-<step>.png. Console: out/sim-console.json. Result: out/sim-walk.json. Exit 1 on a failure.
//
// Usage: node scripts/walk.mjs [--port 9921] [--web 5241] [--keep]     (--keep leaves the simulator open at the end)
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { extname, join, normalize } from "node:path";
const root = new URL("..", import.meta.url).pathname, dist = join(root, "dist"), out = join(root, "out");
const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : process.argv[i + 1]; };
const port = +arg("port", 9921), web = +arg("web", 5241), keep = process.argv.includes("--keep");
const base = `http://127.0.0.1:${port}`, wait = ms => new Promise(r => setTimeout(r, ms));
if (!existsSync(join(dist, "index.html"))) { console.error("no dist/: npm run build first"); process.exit(1); }
mkdirSync(out, { recursive: true });

// ---- 1. dist/ under /app/
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".css": "text/css" }, outside = [];
const server = createServer((req, res) => { const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
  const f = path.startsWith("/app/") ? join(dist, normalize(path.slice(5) || "index.html")) : null;
  if (!f || !f.startsWith(dist) || !existsSync(f) || !statSync(f).isFile()) { if (path !== "/favicon.ico") outside.push(path); res.writeHead(404); res.end("not found"); return; }
  res.writeHead(200, { "content-type": TYPES[extname(f)] || "application/octet-stream", "cache-control": "no-store" }); res.end(readFileSync(f)); });
await new Promise((ok, no) => { server.once("error", no); server.listen(web, "127.0.0.1", ok); });

// ---- 2. the simulator (its own process group, so that stopping it also stops the native program its launcher starts)
try { await fetch(`${base}/api/ping`); console.error(`something already answers on port ${port} (a simulator left running?). Stop it, or pass --port`); process.exit(1); } catch { /* free */ }
let sim = null; const simLog = [];
function startSim(query = "") { sim = spawn(join(root, "node_modules/.bin/evenhub-simulator"), [`http://127.0.0.1:${web}/app/index.html${query}`, "--automation-port", String(port)], { stdio: ["ignore", "pipe", "pipe"], detached: true });
  sim.stdout.on("data", d => simLog.push(String(d))); sim.stderr.on("data", d => simLog.push(String(d))); }
const killSim = () => { try { process.kill(-sim.pid, "SIGTERM"); } catch { /* already gone */ } };
async function stopSim() { killSim(); for (let i = 0; i < 40; i++) { try { await fetch(`${base}/api/ping`); await wait(250); } catch { return true; } } return false; }
async function simUp() { for (let i = 0; i < 60; i++) { try { await grab(); return; } catch { await wait(500); } } throw new Error("the simulator's automation API did not come up in 30 s (see out/sim.log)"); }
process.on("SIGINT", () => { killSim(); process.exit(130); });

// ---- the automation API
const grab = async () => Buffer.from(await (await fetch(`${base}/api/screenshot/glasses`)).arrayBuffer());
const input = action => fetch(`${base}/api/input`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action }) });
const consoleLines = async () => (await (await fetch(`${base}/api/console`)).json()).entries || [];
const said = async prefix => (await consoleLines()).map(e => String(e.message)).filter(m => m.startsWith(prefix)).map(m => m.slice(prefix.length));
const NONE = { view: "(none)", pick: null, picture: "", head: "", sub: "", list: "", hint: "", age: "" };
/** what the app last said the lens shows: { view, pick, picture, head, sub, list, hint, age } */
const lens = async () => { const l = (await said("[ride-radar] lens: ")).at(-1); if (!l) return NONE; try { return JSON.parse(l); } catch { return NONE; } };
/** every radar picture the glasses took so far: { ticket, sends: [{ half, bytes, ms, result }], ms, ok } */
const sent = async () => (await said("[ride-radar] sent: ")).flatMap(l => { try { return [JSON.parse(l)]; } catch { return []; } });

/** A screenshot as pixels (8-bit RGB or RGBA PNG, as the simulator writes): how many are lit in a span of columns, and
 *  a short name for what those columns show. The radar is columns 0 to 287, the words are the rest. */
function read(png) { const W = png.readUInt32BE(16), H = png.readUInt32BE(20), ch = { 2: 3, 6: 4, 0: 1, 4: 2 }[png[25]]; let o = 8; const idat = [];
  while (o < png.length) { const n = png.readUInt32BE(o); if (png.toString("ascii", o + 4, o + 8) === "IDAT") idat.push(png.subarray(o + 8, o + 8 + n)); o += 12 + n; }
  const raw = inflateSync(Buffer.concat(idat)), row = W * ch, cur = new Uint8Array(row), on = new Uint8Array(W * H); let prev = new Uint8Array(row);
  for (let y = 0; y < H; y++) { const ft = raw[y * (row + 1)];
    for (let x = 0; x < row; x++) { const a = x >= ch ? cur[x - ch] : 0, b = prev[x], c = x >= ch ? prev[x - ch] : 0, p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      cur[x] = (raw[y * (row + 1) + 1 + x] + (ft === 0 ? 0 : ft === 1 ? a : ft === 2 ? b : ft === 3 ? (a + b) >> 1 : pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255; }
    for (let x = 0; x < W; x++) { const q = x * ch, alpha = ch === 4 ? cur[q + 3] : ch === 2 ? cur[q + 1] : 255;   // the screenshot is transparent where the lens is dark
      if (alpha > 127 && Math.max(cur[q], ch > 2 ? cur[q + 1] : 0, ch > 2 ? cur[q + 2] : 0) > 40) on[y * W + x] = 1; }
    prev = cur.slice(); }
  const span = (x0, x1) => { let n = 0; const h = createHash("sha256"); for (let y = 0; y < H; y++) { const r = on.subarray(y * W + x0, y * W + x1); h.update(r); for (const v of r) n += v; } return { lit: n, sum: h.digest("hex").slice(0, 12) }; };
  return { W, H, radar: span(0, 288), words: span(288, W) }; }
const look = async () => { const png = await grab(); return { png, ...read(png) }; };

const rows = [], consoles = []; let n = 0, frozen = false, part = "powell-market";
/** Wait until the frame has stopped changing for `quiet` ms. */
async function settle(quiet = 900, limit = 6000) { let last = await look(), since = Date.now(); const t0 = Date.now();
  while (Date.now() - since < quiet && Date.now() - t0 < limit) { await wait(250); const f = await look(); if (f.radar.sum !== last.radar.sum || f.words.sum !== last.words.sum) since = Date.now(); last = f; }
  return last; }
/** One step. action: an input to send, or null to only wait. o.want(l, pics): what the app must say the lens shows.
 *  o.radar / o.words: that part of the frame must differ from before. o.itself: the step waits for the app's own clock;
 *  on a frozen page it is nudged with ring inputs (see the header). o.moving: the page moves by itself, so the frame is
 *  taken at once and not after it has come to rest. */
async function step(name, action, o = {}) { const { want = () => true, say = "", radar = false, words = false, itself = false, moving = true } = o, within = o.within ?? 12000, nudge = itself && frozen;
  const before = await look(), t0 = Date.now(); let l = await lens(), took = null, nudges = 0, nudgedAt = t0, f = before;
  if (action) await input(action);
  while (Date.now() - t0 < within) { await wait(250);
    if (nudge && Date.now() - nudgedAt >= 3000) { await input(nudges++ % 2 ? "up" : "down"); nudgedAt = Date.now(); await wait(300); }
    l = await lens(); f = await look();
    if (want(l, await sent()) && (!radar || f.radar.sum !== before.radar.sum) && (!words || f.words.sum !== before.words.sum)) { took = Date.now() - t0; break; } }
  if (nudges % 2) { await input("up"); await wait(400); }     // the pick back where it was
  // the app says what the lens shows a moment before the glasses have drawn it: the frame is taken half a second later
  // (or, on a page that does not move by itself, when it has come to rest)
  if (!moving) f = await settle(); else if (took != null) { await wait(500); f = await look(); }
  l = await lens();
  const why = [];
  if (took == null) why.push(want(l, await sent()) ? `the ${radar && f.radar.sum === before.radar.sum ? "radar" : "words"} on the lens did not change in ${Math.round(within / 1000)} s` : `not reached in ${Math.round(within / 1000)} s: ${say}`);
  if (f.words.lit < 300) why.push(`the words are almost black (${f.words.lit} lit pixels)`);
  if (f.radar.lit < 300 && !o.noRadarYet) why.push(`the radar is almost black (${f.radar.lit} lit pixels)`);
  const file = `sim-${String(++n).padStart(2, "0")}-${name}.png`; writeFileSync(join(out, file), f.png);
  const judged = !nudges || why.length > 0;     // a step that was nudged shows its words, not that they arrive unattended
  rows.push({ part, step: name, action: action ?? "(wait)", view: l.view, head: l.head, sub: l.sub, list: l.list, hint: l.hint, age: l.age, picture: l.picture, lit: { radar: f.radar.lit, words: f.words.lit }, got: took == null ? "not reached" : `after ${(took / 1000).toFixed(1)} s`, nudged: nudges, ok: !why.length, judged, why });
  console.log(`${why.length ? "FAIL" : judged ? "ok  " : "n/j "} out/${file}  [${l.view}] ${l.head} | ${l.sub} | ${l.age}  (${rows.at(-1).got}${nudges ? `, not judged: nudged with ${nudges} ring inputs` : ""})${why.length ? "  <- " + why.join("; ") : ""}`);
  return l; }
/** The first screen: the words are lit within 15 s of the simulator's start, before any picture has been sent. */
async function firstScreen(want, say) { const t0 = Date.now(); let f = await look(); while (Date.now() - t0 < 15000 && f.words.lit < 300) { await wait(200); f = await look(); }
  const litAfter = Date.now() - t0; await wait(300); const l = await lens(), why = f.words.lit < 300 ? ["the first screen stayed black for 15 s"] : [];
  if (!want(l)) why.push(`the first screen is not ${say}: ${JSON.stringify(l)}`);
  const file = `sim-${String(++n).padStart(2, "0")}-first-screen-${part}.png`; writeFileSync(join(out, file), f.png);
  rows.push({ part, step: "first-screen", action: "(start)", view: l.view, head: l.head, sub: l.sub, age: l.age, lit: { radar: f.radar.lit, words: f.words.lit }, got: `words lit after ${(litAfter / 1000).toFixed(1)} s`, ok: !why.length, judged: true, why });
  console.log(`${why.length ? "FAIL" : "ok  "} out/${file}  [${l.view}] ${l.head} | ${l.sub} | ${l.age}  (${rows.at(-1).got}; radar ${f.radar.lit} lit pixels at that moment)${why.length ? "  <- " + why.join("; ") : ""}`); }

const lines = l => String(l.list ?? "").split("\n"), marked = l => lines(l).findIndex(r => r.startsWith(">"));
const whole = pics => pics.some(p => p.ok && p.sends.length === 2 && p.sends.every(s => s.result === "success"));
let failed = [];
try {
  // ================= Powell and Market, from the first second =================
  startSim(); await simUp();
  await firstScreen(l => l.view === "radar" && /^Powell & Market +500m$/.test(l.head) && /^\d+ near you, estimated$/.test(l.sub) && /^RECORDED - \d+ s old$/.test(l.age), "the radar page of Powell & Market, marked RECORDED");
  await step("radar-arrived", null, { want: (l, pics) => l.view === "radar" && l.hint === "Dots = timetable + delay" && lines(l).length === 4 && whole(pics), say: "both halves of the first radar picture taken by the glasses", within: 15000 });
  // is the page's clock running? the app writes a clock line every 10 s
  { const before = (await said("[ride-radar] clock: ")).length; await wait(12500); const now = await said("[ride-radar] clock: "); frozen = now.length <= before;
    console.log(frozen ? `the page is FROZEN when idle (no clock line in 12 s; last: ${now.at(-1) ?? "none"}). The Mac's screen is locked, or the simulator's window is hidden. Steps that wait for the app's clock are nudged with ring inputs and not judged.` : `the page's clock runs (${now.at(-1)})`); }
  { const had = (await sent()).length;
    await step("picture-moves-by-itself", null, { want: (_l, pics) => pics.length >= had + 2 && pics.slice(had).every(p => p.ok), say: "two more radar pictures, with no input", radar: true, itself: true, within: 15000 }); }
  { const age = (await lens()).age;
    await step("words-follow-the-clock", null, { want: l => l.age !== age && /^RECORDED - \d+ s old$/.test(l.age), say: "another age on the bottom line, with no input", words: true, itself: true, within: 6000 }); }
  // the ring: the pick moves, and its ring on the radar with it
  const d1 = await step("scroll-down-picks-the-nearest", "down", { want: l => l.pick && marked(l) === 0, say: "the first row marked with >", radar: true, words: true });
  const d2 = await step("scroll-down-again", "down", { want: l => l.pick && l.pick !== d1.pick && marked(l) === 1, say: "the second row marked with >", radar: true, words: true });
  const t1 = await step("tap-opens-the-ride", "click", { want: l => l.view === "detail" && l.pick === d2.pick && l.hint === "Tap: back to the list" && / - (bus|tram|train|cable car|ferry)/.test(l.sub) && /^Est\. \d/.test(lines(l).at(-1)), say: "the picked ride's detail", words: true });
  await step("scroll-in-the-detail", "down", { want: l => l.view === "detail" && l.pick && l.pick !== t1.pick, say: "the next ride's detail", words: true, radar: true });
  await step("tap-goes-back", "click", { want: l => l.view === "radar" && marked(l) >= 0 && l.hint === "Dots = timetable + delay", say: "the list again, the pick kept", words: true });
  // up to the first row, then past it: the pick lets go; once more: it goes round to the last ride
  for (let i = 0; i < 8 && (await lens()).pick; i++) await step(`scroll-up-${i + 1}`, "up", { want: l => true, radar: true });
  await step("no-pick", null, { want: l => !l.pick && marked(l) < 0, say: "no row marked, no ring", within: 3000 });
  await step("scroll-up-goes-round-to-the-last-ride", "up", { want: l => l.pick && marked(l) === lines(l).length - 1, say: "the last row of the list marked with >", radar: true, words: true });
  await step("scroll-down-past-the-last-lets-go", "down", { want: l => !l.pick && marked(l) < 0, say: "no row marked", radar: true, words: true });
  await step("tap-opens-the-nearest", "click", { want: l => l.view === "detail" && l.pick, say: "the nearest ride's detail", words: true });
  await step("double-tap-goes-back", "double_click", { want: l => l.view === "radar" && l.hint === "Dots = timetable + delay", say: "the list again", words: true });
  consoles.push(...await consoleLines());

  // ================= Geary and Leavenworth, 60 s into the replay =================
  part = "geary-leavenworth";
  if (!await stopSim()) throw new Error(`the simulator still answers on port ${port} after it was stopped`);
  startSim("?place=geary-leavenworth&t=60"); await simUp();
  await firstScreen(l => l.view === "radar" && /^Geary & Leavenworth +500m$/.test(l.head) && /^RECORDED - \d+ s old$/.test(l.age), "the radar page of Geary & Leavenworth at 500 m, about a minute old");
  await step("few-rides-at-500m", null, { want: (l, pics) => /500m$/.test(l.head) && /^[34] near you, estimated$/.test(l.sub) && whole(pics), say: "three or four rides within 500 m, both halves taken", within: 15000 });
  await step("circle-widens-by-itself", null, { want: (l, pics) => /^Geary & Leavenworth +1km$/.test(l.head) && /^\d\d near you, estimated$/.test(l.sub) && pics.filter(p => p.ok).length >= 2, say: "the radar at 1 km with dozens of rides, with no input", itself: true, radar: true, words: true, within: 50000 });
  await step("circle-narrows-by-itself", null, { want: l => /^Geary & Leavenworth +500m$/.test(l.head), say: "the radar back at 500 m, with no input", itself: true, radar: true, words: true, within: 80000 });
  // root double tap: the simulator clears the page (it draws no exit dialog), so this only shows the call was made
  { const before = await look(); await input("double_click"); let f = before; for (let i = 0; i < 30 && f.words.sum === before.words.sum; i++) { await wait(300); f = await look(); }
    const changed = f.words.sum !== before.words.sum, file = `sim-${String(++n).padStart(2, "0")}-double-tap-exit.png`; writeFileSync(join(out, file), f.png);
    rows.push({ part, step: "double-tap-exit", action: "double_click", got: changed ? "the simulator cleared the page" : "no change", ok: changed, judged: true, why: changed ? [] : ["the lens did not change"] });
    console.log(`${changed ? "ok  " : "FAIL"} out/${file}  double tap at the root`); }
  consoles.push(...await consoleLines());

  // ================= the end: errors, notes, stray requests, and how long the simulator took over a picture =================
  writeFileSync(join(out, "sim-console.json"), JSON.stringify(consoles, null, 1));
  const errors = consoles.filter(e => e.level === "error").map(e => String(e.message).slice(0, 200));
  const notes = consoles.map(e => String(e.message)).filter(m => m.startsWith("[ride-radar] note: ") && !/^\[ride-radar\] note: (foreground|background|exit|page shown|page hidden)$/.test(m));
  const slept = notes.filter(m => m.startsWith("[ride-radar] note: slept ")), other = notes.filter(m => !slept.includes(m));
  const pics = consoles.map(e => String(e.message)).filter(m => m.startsWith("[ride-radar] sent: ")).flatMap(m => { try { return [JSON.parse(m.slice("[ride-radar] sent: ".length))]; } catch { return []; } });
  const halves = pics.flatMap(p => p.sends), ok = halves.filter(h => h.result === "success"), median = a => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] ?? null;
  const sending = { pictures: pics.length, failedPictures: pics.filter(p => !p.ok).length, halvesSent: halves.length, halvesNotSentBecauseUnchanged: pics.reduce((s, p) => s + (p.ok ? 2 - p.sends.length : 0), 0),
    halfBytes: { min: Math.min(...ok.map(h => h.bytes)), median: median(ok.map(h => h.bytes)), max: Math.max(...ok.map(h => h.bytes)) }, halfMsInTheSimulator: { median: median(ok.map(h => h.ms)), max: Math.max(...ok.map(h => h.ms)) } };
  const nudged = rows.filter(r => r.judged === false).map(r => r.step), passed = rows.filter(r => r.ok && r.judged !== false).length;
  failed.push(...rows.filter(r => !r.ok).map(r => `${r.step}: ${r.why.join("; ")}`));
  if (errors.length) failed.push(`console errors: ${errors.join(" | ")}`);
  if (other.length) failed.push(`the app reported: ${other.join(" | ")}`);
  if (sending.failedPictures) failed.push(`${sending.failedPictures} radar pictures were not taken`);
  if (slept.length && !frozen) failed.push(`the page slept during the walk (${slept.length} times): the Mac stalled or its screen was locked part-way; run again`);
  if (outside.length) failed.push(`the app asked for files outside its own folder: ${[...new Set(outside)].join(", ")}`);
  // the line that says what this web view would put on a request by itself (read, never sent): README, "What a request can carry"
  const self = consoles.map(e => String(e.message)).find(m => m.startsWith("[ride-radar] page: "));
  if (!self) failed.push("the app did not say what its page is (origin and user agent)");
  writeFileSync(join(out, "sim-walk.json"), JSON.stringify({ built: JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version, run: "dist/, the recorded answer inside it, at its two places", at: new Date().toISOString(), pageFrozenWhenIdle: frozen, passed, notJudged: nudged, steps: rows, sending, consoleErrors: errors, notes, askedOutsideApp: outside, failed }, null, 1));
  console.log(`\n${self ?? "no page line"}`);
  console.log(`radar pictures: ${sending.pictures} taken, ${sending.halvesSent} halves sent and ${sending.halvesNotSentBecauseUnchanged} left out as unchanged; a half is ${sending.halfBytes.min} to ${sending.halfBytes.max} bytes (median ${sending.halfBytes.median}); in the simulator a half took a median of ${sending.halfMsInTheSimulator.median} ms (the glasses are slower)`);
  console.log(`${passed} of ${rows.length} steps passed${nudged.length ? `, ${nudged.length} NOT JUDGED (the page was frozen when idle, so they were driven with ring inputs. Run again with the screen unlocked): ${nudged.join(", ")}` : ""}; ${errors.length} console errors; ${notes.length} notes from the app; ${outside.length} requests outside /app/${failed.length ? `\nFAILED:\n  ${failed.join("\n  ")}` : ""}`);
} catch (e) { failed = [String(e.stack || e.message || e)]; console.error(`walk: ${failed[0]}`); }
server.close(); writeFileSync(join(out, "sim.log"), simLog.join(""));
if (!keep && !await stopSim()) console.error(`the simulator still answers on port ${port}: stop it by hand`);
process.exit(failed.length ? 1 : 0);
