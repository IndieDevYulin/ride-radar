// walk — the BUILT app (dist/, what gets packed) in the Even Hub simulator, driven through its automation API, with a
// screenshot of the lens at every step. One command: npm run build && npm run walk
//
// What it starts, and stops again when it is done:
//   1. a small file server for dist/, under a sub-folder of its address (/app/), so the walk runs what gets packed and
//      would fail if the build asked for anything by an absolute path. It serves files and nothing else: the app's data
//      is inside it, and any request the app made for something else is counted as a failure;
//   2. the simulator, pointed at that address, with its automation API on a local port. It is started three times:
//      at Powell and Market from the first second (the ring, and the unit switch in the glasses' own menu); at Geary and
//      Leavenworth 45 s into the replay ("?place=geary-leavenworth&t=45"), where the circle widens from 1,500 ft to
//      3,000 ft about 17 seconds later and narrows a minute and a half after; and there again in metres, 80 s in
//      ("?place=geary-leavenworth&t=80&unit=m"), where the 500 m circle widens to 1 km six seconds later.
// The glasses' own menu: the simulator opens it on the input "context_menu" (on the glasses: a tap, then a hold), as a
// panel over the page. "click" picks the entry in focus, "double_click" closes it. The app is told "foreground" when it
// opens and "background" when it closes.
// What a step checks:
//   - what the app says the lens shows: it writes a console line whenever the words or the picture change,
//     "[ride-radar] lens: {…}", and one for every radar picture the glasses took, "[ride-radar] sent: {…}";
//   - that the lens frame changed when it had to (for the radar: the left half of the frame);
//   - that the frame is lit, words and radar.
// At the end: no console line at level "error", no note from the app, no request outside the app's own files, every radar
// picture taken. A picture sent after the double tap at the root is noted (how many, and what the simulator answered), not
// judged: the simulator clears the page at once, with no exit dialog, so whether such a picture lands is a race of its
// timers. On the glasses the dialog stands over the page (README, "What only real glasses can settle", item 17).
//
// A frozen page. When the Mac's screen is locked or the simulator's window is hidden, macOS slows the page's timers to
// a few ticks a minute. The steps that wait for the app to move by itself (a new picture, a row's distance, the circle widening) are then
// nudged with ring inputs and reported as NOT JUDGED ("n/j"), never as passed: they show the right words, not that the
// words arrive unattended. Run again with the screen unlocked to judge them. test/run.test.ts shows the same logic with
// a clock under the test's control.
// Screenshots: out/sim-NN-<step>.png. Console: out/sim-console.json. Result: out/sim-walk.json. Exit 1 on a failure.
//
// Usage: node scripts/walk.mjs [--port 9921] [--web 5241] [--keep]     (--keep leaves the simulator open at the end)
// EVENHUB_SIM=<path> runs another simulator launcher in place of node_modules/.bin/evenhub-simulator, with the same
// arguments: for example simbox's shim, which runs Even's Linux simulator in a container with no route out, where the
// page's timers run at full speed whatever the Mac's screen does.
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
function startSim(query = "") { sim = spawn(process.env.EVENHUB_SIM || join(root, "node_modules/.bin/evenhub-simulator"), [`http://127.0.0.1:${web}/app/index.html${query}`, "--automation-port", String(port)], { stdio: ["ignore", "pipe", "pipe"], detached: true });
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
const NONE = { view: "(none)", pick: null, unit: "", menu: [], picture: "", head: "", sub: "", list: "", hint: "", corner: "" };
/** what the app last said the lens shows: { view, pick, unit, menu, picture, head, list, sub, hint, corner } (menu: the names of
 *  the app's entries in the glasses' own menu) */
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
  rows.push({ part, step: name, action: action ?? "(wait)", view: l.view, head: l.head, sub: l.sub, list: l.list, hint: l.hint, corner: l.corner, picture: l.picture, lit: { radar: f.radar.lit, words: f.words.lit }, got: took == null ? "not reached" : `after ${(took / 1000).toFixed(1)} s`, nudged: nudges, ok: !why.length, judged, why });
  console.log(`${why.length ? "FAIL" : judged ? "ok  " : "n/j "} out/${file}  [${l.view}] ${l.head} | ${l.sub} | ${l.corner}  (${rows.at(-1).got}${nudges ? `, not judged: nudged with ${nudges} ring inputs` : ""})${why.length ? "  <- " + why.join("; ") : ""}`);
  return l; }
/** The first screen: the words are lit within 15 s of the simulator's start, before any picture has been sent. */
async function firstScreen(want, say) { const t0 = Date.now(); let f = await look(); while (Date.now() - t0 < 15000 && f.words.lit < 300) { await wait(200); f = await look(); }
  const litAfter = Date.now() - t0; await wait(300); const l = await lens(), why = f.words.lit < 300 ? ["the first screen stayed black for 15 s"] : [];
  if (!want(l)) why.push(`the first screen is not ${say}: ${JSON.stringify(l)}`);
  const file = `sim-${String(++n).padStart(2, "0")}-first-screen-${part}.png`; writeFileSync(join(out, file), f.png);
  rows.push({ part, step: "first-screen", action: "(start)", view: l.view, head: l.head, sub: l.sub, corner: l.corner, lit: { radar: f.radar.lit, words: f.words.lit }, got: `words lit after ${(litAfter / 1000).toFixed(1)} s`, ok: !why.length, judged: true, why });
  console.log(`${why.length ? "FAIL" : "ok  "} out/${file}  [${l.view}] ${l.head} | ${l.sub} | ${l.corner}  (${rows.at(-1).got}; radar ${f.radar.lit} lit pixels at that moment)${why.length ? "  <- " + why.join("; ") : ""}`); }

const lines = l => String(l.list ?? "").split("\n"), marked = l => lines(l).findIndex(r => r.startsWith("*"));
// a row: its distance in the unit (with "?" when the ride is scheduled, not tracked), or "passed" in its place. Every row
// is one or the other, and at least one row has a distance, so the unit is seen
const FEET = / (\d+0ft|<10ft|\d\.\dmi)\?? +> /, METRES = / (\d+0m|<10m|\d\.\dkm)\?? +> /, PASSED = / passed +> /;
const inUnit = (l, unit, re) => l.unit === unit && lines(l).every(r => re.test(r) || PASSED.test(r)) && lines(l).some(r => re.test(r));
const inFeet = l => inUnit(l, "ft", FEET), inMetres = l => inUnit(l, "m", METRES);
// the words of 0.2.0: the legend, the bottom line (the clock time of the recorded answer, in the place's own time zone),
// the line under a ride's detail (where it is, in street words), and its second line (whose stop it is)
const LEGEND = "", AGE = "RECORDED 11:52am"                                   // the picture's corner (0.4.0); hint is quiet on the healthy radar view
const STREET = /^(on .+, .+ > .+|.+ > .+|at .+)$/, WAY = /^(At your stop (in .+|now)|Passed you|No stop near you yet)$/;
/** The glasses' own menu, opened over the page (the simulator's input "context_menu"). The page is hidden behind it, so
 *  this is judged by the frame alone: it changed, and it is lit where the menu's panel stands (the lens's left half). */
async function menuOpens(name, o = {}) { const before = await look(), notes = (await said("[ride-radar] note: foreground")).length; await input("context_menu");
  let f = before; for (let i = 0; i < 30 && f.radar.sum === before.radar.sum; i++) { await wait(250); f = await look(); } await wait(400); f = await look();
  const l = await lens(), why = [], told = (await said("[ride-radar] note: foreground")).length > notes;
  if (f.radar.sum === before.radar.sum) why.push("the lens did not change in 7 s"); else if (f.radar.lit < 300) why.push(`the menu's panel is almost black (${f.radar.lit} lit pixels)`);
  if (!told) why.push("the app was not told that the menu opened (no \"foreground\")");
  if (o.entry && l.menu?.[0] !== o.entry) why.push(`the app's entry should be "${o.entry}", and the app says ${JSON.stringify(l.menu)}`);
  if (o.not && f.radar.sum === o.not) why.push("the menu's panel looks the same as with the other entry");
  const file = `sim-${String(++n).padStart(2, "0")}-${name}.png`; writeFileSync(join(out, file), f.png);
  rows.push({ part, step: name, action: "context_menu", menu: l.menu, lit: { radar: f.radar.lit, words: f.words.lit }, got: `the menu's panel, entry ${JSON.stringify(l.menu?.[0])}`, ok: !why.length, judged: true, why });
  console.log(`${why.length ? "FAIL" : "ok  "} out/${file}  the glasses' menu over the app, entry ${JSON.stringify(l.menu?.[0])}${why.length ? "  <- " + why.join("; ") : ""}`);
  return f.radar.sum; }
const whole = pics => pics.some(p => p.ok && p.sends.length === 2 && p.sends.every(s => s.result === "success"));
let failed = [], exitAt = Infinity;     // exitAt: the console entry where the double tap at the root was sent
try {
  // ================= Powell and Market, from the first second =================
  startSim(); await simUp();
  await firstScreen(l => l.view === "radar" && /^Powell & Market +1500ft$/.test(l.head) && inFeet(l) && /^1-5 of \d+ near you$/.test(l.sub) && l.corner === AGE && l.menu?.[0] === "Units: use meters", "the radar page of Powell & Market in feet, rows 1-4 of the list, marked RECORDED with the answer's clock time, with the menu entry for meters");
  await step("radar-arrived", null, { want: (l, pics) => l.view === "radar" && l.hint === LEGEND && lines(l).length === 5 && whole(pics), say: "both halves of the first radar picture taken by the glasses", within: 15000 });
  // is the page's clock running? the app writes a clock line every 10 s
  { const before = (await said("[ride-radar] clock: ")).length; await wait(12500); const now = await said("[ride-radar] clock: "); frozen = now.length <= before;
    console.log(frozen ? `the page is FROZEN when idle (no clock line in 12 s; last: ${now.at(-1) ?? "none"}). The Mac's screen is locked, or the simulator's window is hidden. Steps that wait for the app's clock are nudged with ring inputs and not judged.` : `the page's clock runs (${now.at(-1)})`); }
  { const had = (await sent()).length;
    await step("picture-moves-by-itself", null, { want: (_l, pics) => pics.length >= had + 2 && pics.slice(had).every(p => p.ok), say: "two more radar pictures, with no input", radar: true, itself: true, within: 15000 }); }
  // the bottom line is a clock time and stands still; what moves by itself is a row: a ride's distance as it drives
  { const list = (await lens()).list;
    await step("words-follow-the-clock", null, { want: l => l.list !== list && l.view === "radar" && inFeet(l) && lines(l).length === 5 && l.corner === AGE, say: "another distance in the list, with no input, the bottom line still the answer's clock time", words: true, itself: true, within: 6000 }); }
  // the ring: the pick moves, and its ring on the radar with it
  const d1 = await step("scroll-down-picks-the-first-row", "down", { want: l => l.pick && marked(l) === 0, say: "the first row marked with *", radar: true, words: true });
  const d2 = await step("scroll-down-again", "down", { want: l => l.pick && l.pick !== d1.pick && marked(l) === 1, say: "the second row marked with *", radar: true, words: true });
  const t1 = await step("tap-opens-the-ride", "click", { want: l => l.view === "detail" && l.pick === d2.pick && l.hint === "Tap: back to the list" && / - (bus|tram|train|cable car|ferry)/.test(lines(l)[0]) && WAY.test(lines(l)[1]) && lines(l).length === 5 && STREET.test(l.sub) && !/ of you$/.test(l.sub), say: "the picked ride's detail: its line and kind first, then whose stop it is, and where it is in street words under the list", words: true });
  await step("scroll-in-the-detail", "down", { want: l => l.view === "detail" && l.pick && l.pick !== t1.pick && WAY.test(lines(l)[1]), say: "the next ride's detail", words: true, radar: true });
  await step("tap-goes-back", "click", { want: l => l.view === "radar" && marked(l) >= 0 && l.hint === LEGEND, say: "the list again, the pick kept", words: true });
  // up to the first row, then past it: the pick lets go; once more: it goes round to the last ride
  for (let i = 0; i < 8 && (await lens()).pick; i++) await step(`scroll-up-${i + 1}`, "up", { want: l => true, radar: true });
  await step("no-pick", null, { want: l => !l.pick && marked(l) < 0, say: "no row marked, no ring", within: 3000 });
  await step("scroll-up-goes-round-to-the-last-ride", "up", { want: l => l.pick && marked(l) === lines(l).length - 1, say: "the last row of the list marked with *", radar: true, words: true });
  await step("scroll-down-past-the-last-lets-go", "down", { want: l => !l.pick && marked(l) < 0, say: "no row marked", radar: true, words: true });
  await step("tap-opens-the-nearest", "click", { want: l => l.view === "detail" && l.pick, say: "the nearest ride's detail", words: true });
  await step("double-tap-goes-back", "double_click", { want: l => l.view === "radar" && l.hint === LEGEND, say: "the list again", words: true });
  // the unit switch in the glasses' own menu: open it, pick the app's entry, and the lens is in metres, whole again
  const picksBefore = async () => (await said("[ride-radar] menu: ")).length;
  const panelM = await menuOpens("menu-opens-over-the-app", { entry: "Units: use meters" });
  { const had = (await sent()).length, picks = await picksBefore();
    await step("menu-pick-switches-to-meters", "click", { want: (l, pics) => inMetres(l) && /^Powell & Market +500m$/.test(l.head) && l.menu?.[0] === "Units: use feet" && pics.slice(had).some(p => p.ok && p.sends.length === 2) && /\|500\|/.test(pics.at(-1).ticket), say: "the lens in meters at 500 m, the entry now for feet, and both halves of the radar sent again after the page was made again", radar: true, words: true });
    const got = (await said("[ride-radar] menu: ")).slice(picks);
    if (got.join() !== "1") { rows.at(-1).ok = false; rows.at(-1).why.push(`the pick should arrive once, with id 1: got ${JSON.stringify(got)}`); console.log(`FAIL the pick's id: ${JSON.stringify(got)}`); } }
  await menuOpens("menu-opens-again-with-the-entry-for-feet", { entry: "Units: use feet", not: panelM });
  { const picks = await picksBefore();
    await step("menu-closes-with-no-pick", "double_click", { want: l => inMetres(l) && l.view === "radar" && /500m$/.test(l.head), say: "the page again, still in meters", radar: true, moving: true });
    if ((await picksBefore()) !== picks) { rows.at(-1).ok = false; rows.at(-1).why.push("closing the menu was taken for a pick"); } }
  await menuOpens("menu-opens-a-third-time", { entry: "Units: use feet" });
  { const had = (await sent()).length;
    await step("menu-pick-switches-back-to-feet", "click", { want: (l, pics) => inFeet(l) && /^Powell & Market +1500ft$/.test(l.head) && l.menu?.[0] === "Units: use meters" && pics.slice(had).some(p => p.ok && p.sends.length === 2), say: "the lens in feet at 1,500 ft again, both halves sent again", radar: true, words: true }); }
  { const had = (await sent()).length;
    await step("radar-goes-on-after-the-menu", null, { want: (l, pics) => pics.length >= had + 2 && pics.slice(had).every(p => p.ok) && inFeet(l), say: "two more radar pictures after the menu, with no input", radar: true, itself: true, within: 15000 }); }
  // the phone page, as the simulator shows it (for a reader: the unit switch is on it; the walk cannot tap it)
  try { writeFileSync(join(out, "sim-phone-page.png"), Buffer.from(await (await fetch(`${base}/api/screenshot/webview`)).arrayBuffer())); } catch (e) { console.log(`(no picture of the phone page: ${String(e).slice(0, 60)})`); }
  consoles.push(...await consoleLines());

  // ================= Geary and Leavenworth, 45 s into the replay, in feet =================
  part = "geary-leavenworth";
  if (!await stopSim()) throw new Error(`the simulator still answers on port ${port} after it was stopped`);
  startSim("?place=geary-leavenworth&t=45"); await simUp();
  await firstScreen(l => l.view === "radar" && /^Geary & Leavenworth +1500ft$/.test(l.head) && l.corner === AGE, "the radar page of Geary & Leavenworth at 1,500 ft, marked RECORDED with the answer's clock time");
  await step("few-rides-at-1500ft", null, { want: (l, pics) => /1500ft$/.test(l.head) && /^[34] near you$/.test(l.sub) && inFeet(l) && whole(pics), say: "three or four rides within 1,500 ft, both halves taken", within: 15000 });
  await step("circle-widens-by-itself", null, { want: (l, pics) => /^Geary & Leavenworth +3000ft$/.test(l.head) && /^1-5 of \d\d near you$/.test(l.sub) && inFeet(l) && pics.filter(p => p.ok).length >= 2 && /\|914\.4\|/.test(pics.at(-1).ticket), say: "the radar at 3,000 ft with dozens of rides, with no input", itself: true, radar: true, words: true, within: 50000 });
  await step("circle-narrows-by-itself", null, { want: l => /^Geary & Leavenworth +1500ft$/.test(l.head), say: "the radar back at 1,500 ft, with no input", itself: true, radar: true, words: true, within: 120000 });
  consoles.push(...await consoleLines());

  // ================= the same place in metres, by the address, 80 s into the replay =================
  part = "geary-leavenworth-metres";
  if (!await stopSim()) throw new Error(`the simulator still answers on port ${port} after it was stopped`);
  startSim("?place=geary-leavenworth&t=80&unit=m"); await simUp();
  await firstScreen(l => l.view === "radar" && /^Geary & Leavenworth +500m$/.test(l.head) && inMetres(l) && l.menu?.[0] === "Units: use feet", "the radar page of Geary & Leavenworth at 500 m, in meters from the first screen on");
  await step("circle-widens-by-itself-in-meters", null, { want: (l, pics) => /^Geary & Leavenworth +1km$/.test(l.head) && inMetres(l) && pics.filter(p => p.ok).length >= 2 && /\|1000\|/.test(pics.at(-1).ticket), say: "the radar at 1 km, with no input", itself: true, radar: true, words: true, within: 40000 });
  // root double tap: the simulator clears the page (it draws no exit dialog), so this only shows the call was made
  { const before = await look(); exitAt = consoles.length + (await consoleLines()).length; await input("double_click"); let f = before; for (let i = 0; i < 30 && f.words.sum === before.words.sum; i++) { await wait(300); f = await look(); }
    const changed = f.words.sum !== before.words.sum, file = `sim-${String(++n).padStart(2, "0")}-double-tap-exit.png`; writeFileSync(join(out, file), f.png);
    rows.push({ part, step: "double-tap-exit", action: "double_click", got: changed ? "the simulator cleared the page" : "no change", ok: changed, judged: true, why: changed ? [] : ["the lens did not change"] });
    console.log(`${changed ? "ok  " : "FAIL"} out/${file}  double tap at the root`); }
  consoles.push(...await consoleLines());

  // ================= the end: errors, notes, stray requests, and how long the simulator took over a picture =================
  writeFileSync(join(out, "sim-console.json"), JSON.stringify(consoles, null, 1));
  const errors = consoles.filter(e => e.level === "error").map(e => String(e.message).slice(0, 200));
  const notes = consoles.map(e => String(e.message)).filter(m => m.startsWith("[ride-radar] note: ") && !/^\[ride-radar\] note: (foreground|background|exit|page shown|page hidden)$/.test(m));
  const slept = notes.filter(m => m.startsWith("[ride-radar] note: slept ")), other = notes.filter(m => !slept.includes(m));
  const picsIn = list => list.map(e => String(e.message)).filter(m => m.startsWith("[ride-radar] sent: ")).flatMap(m => { try { return [JSON.parse(m.slice("[ride-radar] sent: ".length))]; } catch { return []; } });
  const pics = picsIn(consoles.slice(0, exitAt)), afterExit = picsIn(consoles.slice(exitAt))
    .map(p => ({ ticket: p.ticket, ok: p.ok, results: p.sends.map(h => `${h.half} ${h.result}`) }));
  const halves = pics.flatMap(p => p.sends), ok = halves.filter(h => h.result === "success"), median = a => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] ?? null;
  const sending = { pictures: pics.length, failedPictures: pics.filter(p => !p.ok).length, halvesSent: halves.length, halvesNotSentBecauseUnchanged: pics.reduce((s, p) => s + (p.ok ? 2 - p.sends.length : 0), 0),
    halfBytes: { min: Math.min(...ok.map(h => h.bytes)), median: median(ok.map(h => h.bytes)), max: Math.max(...ok.map(h => h.bytes)) }, halfMsInTheSimulator: { median: median(ok.map(h => h.ms)), max: Math.max(...ok.map(h => h.ms)) } };
  sending.afterTheExitTap = { noted: "not judged: the simulator clears the page with no exit dialog", pictures: afterExit.length, taken: afterExit.filter(p => p.ok).length, sends: afterExit };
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
  console.log(`after the double tap at the root (noted, not judged): ${afterExit.length ? `${afterExit.length} radar picture${afterExit.length > 1 ? "s" : ""} sent, ${afterExit.filter(p => p.ok).length} taken: ${afterExit.map(p => p.results.join(", ")).join("; ")}` : "no radar picture sent"}`);
  console.log(`radar pictures before it: ${sending.pictures} sent, ${sending.halvesSent} halves sent and ${sending.halvesNotSentBecauseUnchanged} left out as unchanged; a half is ${sending.halfBytes.min} to ${sending.halfBytes.max} bytes (median ${sending.halfBytes.median}); in the simulator a half took a median of ${sending.halfMsInTheSimulator.median} ms (the glasses are slower)`);
  console.log(`${passed} of ${rows.length} steps passed${nudged.length ? `, ${nudged.length} NOT JUDGED (the page was frozen when idle, so they were driven with ring inputs. Run again with the screen unlocked): ${nudged.join(", ")}` : ""}; ${errors.length} console errors; ${notes.length} notes from the app; ${outside.length} requests outside /app/${failed.length ? `\nFAILED:\n  ${failed.join("\n  ")}` : ""}`);
} catch (e) { failed = [String(e.stack || e.message || e)]; console.error(`walk: ${failed[0]}`); }
server.close(); writeFileSync(join(out, "sim.log"), simLog.join(""));
if (!keep && !await stopSim()) console.error(`the simulator still answers on port ${port}: stop it by hand`);
process.exit(failed.length ? 1 : 0);
