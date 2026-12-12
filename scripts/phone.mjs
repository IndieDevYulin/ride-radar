// phone — the BUILT app's phone page (dist/, what gets packed) in headless Chrome at a phone's width, with no glasses
// (a plain browser: the page runs alone), through real touches: the pictures for a reader, and the checks a picture
// alone does not make.
//
//   npm run build && node scripts/phone.mjs            390 px wide. About half a minute.
//
// A small file server gives dist/ under /app/ on 127.0.0.1, as scripts/walk.mjs does. Nothing is asked of any outside
// service: Chrome is started with every host name but 127.0.0.1 unresolvable and its background traffic off, and the
// script fails if the page asks for anything but its own files. The address names the moment of the replay (?t=40), so
// every run shows the same rides.
//
// The steps: the main screen; a row opened by a touch (its next stops, and the same ride picked); the row closed again;
// a line's chip touched (only that line, and "Show all"); the address's filter (?filter=38,38R); the settings sheet
// (?sheet=settings), its top and its sources. At every step: nothing wider than the screen, every visible control at
// least 44 px high, no console error. And once: no copy of the lens on the page.
// Pictures: out/phone-NN-<step>.png (at 2x, as a phone draws them). Result: out/phone-walk.json. Exit 1 on a failed check.
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join, normalize } from "node:path";

const root = new URL("..", import.meta.url).pathname, out = join(root, "out"), dist = join(root, "dist");
const web = 5243, wait = (ms) => new Promise((r) => setTimeout(r, ms));
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
if (!existsSync(join(dist, "index.html"))) { console.error("no dist/: npm run build first"); process.exit(1); }
mkdirSync(out, { recursive: true });

// ---- the built app, and nothing else
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const asked = [];
const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, `http://127.0.0.1:${web}`).pathname);
  asked.push(path);
  const f = path.startsWith("/app/") ? join(dist, normalize(path.slice(5) || "index.html")) : null;
  if (!f || !f.startsWith(dist) || !existsSync(f) || !statSync(f).isFile()) { res.writeHead(404); res.end("not found"); return; }
  res.writeHead(200, { "content-type": TYPES[extname(f)] || "application/octet-stream", "cache-control": "no-store" }); res.end(readFileSync(f));
});
await new Promise((ok, no) => { server.once("error", no); server.listen(web, "127.0.0.1", ok); });

// ---- headless Chrome, with no way out to the internet
const profile = mkdtempSync(join(tmpdir(), "rr-phone-"));
const chrome = spawn(CHROME, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check",
  "--disable-background-networking", "--disable-component-update", "--disable-sync", "--disable-default-apps", "--disable-extensions", "--disable-domain-reliability",
  "--disable-client-side-phishing-detection", "--metrics-recording-only", "--disable-features=Translate,OptimizationHints,MediaRouter,DialMediaRouteProvider,AutofillServerCommunication",
  "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1", "about:blank"], { stdio: "ignore" });
let port = 0;
for (let i = 0; i < 100 && !port; i++) { await wait(100); try { port = +readFileSync(join(profile, "DevToolsActivePort"), "utf8").split("\n")[0]; } catch { /* not yet */ } }
if (!port) { console.error("Chrome did not start"); process.exit(1); }
const target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === "page");
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let seq = 0; const pending = new Map(), requests = [], errors = [];
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.no(new Error(JSON.stringify(m.error))) : p.ok(m.result); return; }
  if (m.method === "Network.requestWillBeSent") requests.push(m.params.request.url);
  if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") errors.push(m.params.args.map((a) => a.value ?? a.description).join(" "));
});
const cdp = (method, params = {}) => new Promise((ok, no) => { const id = ++seq; pending.set(id, { ok, no }); ws.send(JSON.stringify({ id, method, params })); });
const js = async (expr) => { const r = await cdp("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(`${expr}: ${r.exceptionDetails.text}`); return r.result.value; };
await cdp("Network.enable"); await cdp("Runtime.enable"); await cdp("Page.enable");

// ---- the steps
const steps = [], fails = [];
let n = 0;
const check = (what, ok, detail = "") => { if (!ok) fails.push(`${n} ${what}${detail ? `: ${detail}` : ""}`); return ok; };
await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await cdp("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
async function until(expr, what, ms = 15000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await js(expr)) return true; await wait(200); } return check(`waited for ${what}`, false, `${ms / 1000} s`); }
async function tap(sel) {
  const r = await js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; e.scrollIntoView({ block: 'nearest' }); const b = e.getBoundingClientRect(); return b.width && b.height ? { x: b.x + b.width / 2, y: b.y + Math.min(b.height / 2, 20) } : null })()`);
  if (!check(`tap ${sel}`, !!r, "not found, or not shown")) return;
  await cdp("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: r.x, y: r.y }] });
  await cdp("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await wait(400);
}
/** what every step checks: nothing wider than the screen, every visible control at least 44 px high */
const LAYOUT = `(() => {
  const bad = [], vis = (e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0 && getComputedStyle(e).visibility !== 'hidden' && !e.closest('[hidden]') && !(e.closest('.sheet') && !e.closest('.sheet.open')) }
  if (document.documentElement.scrollWidth > innerWidth) bad.push('page ' + document.documentElement.scrollWidth + ' px wide')
  const open = document.querySelector('.sheet.open')
  if (open && open.firstElementChild.scrollWidth > open.firstElementChild.clientWidth + 1) bad.push('sheet ' + open.firstElementChild.scrollWidth + ' px wide')
  for (const e of document.querySelectorAll('button, summary')) {
    if (!vis(e) || (open && !open.contains(e))) continue
    const h = e.getBoundingClientRect().height
    if (h < 43.5) bad.push((e.id || e.textContent.trim().slice(0, 12) || e.tagName) + ' ' + h.toFixed(1) + ' px high')
  }
  return bad })()`;
async function shot(name, note) {
  n++;
  const bad = await js(LAYOUT);
  check("layout", !bad.length, bad.join("; "));
  const png = await cdp("Page.captureScreenshot", { format: "png" });
  const file = `phone-${String(n).padStart(2, "0")}-${name}.png`;
  writeFileSync(join(out, file), Buffer.from(png.data, "base64"));
  steps.push({ n, file, note, layout: bad });
  console.log(`${String(n).padStart(2)}  ${bad.length ? "LAYOUT " : "ok     "} ${file}  ${note}`);
}
const text = (sel) => js(`document.querySelector(${JSON.stringify(sel)})?.textContent ?? ''`);
const count = (sel) => js(`document.querySelectorAll(${JSON.stringify(sel)}).length`);
async function go(query, rows = 4) {
  await cdp("Page.navigate", { url: "about:blank" }); await wait(200);
  await cdp("Page.navigate", { url: `http://127.0.0.1:${web}/app/index.html${query}` });
  await until(`document.querySelectorAll('#p-list > li').length >= ${rows}`, "the list");
  await wait(600);
}

// 1. the main screen
await go("?t=40");
check("the place", (await text("#p-place")) === "Powell & Market", await text("#p-place"));
check("the answer's clock time", (await text("#p-asof")) === "as of 11:52am", await text("#p-asof"));
check("no glasses: said", (await text("#p-glasses")) === "No glasses", await text("#p-glasses"));
check("count", /^\d+ near you/.test(await text("#p-count")), await text("#p-count"));
check("rows: coming first", /^At your stop/.test(await text("#p-list > li:first-child .sub")), await text("#p-list > li:first-child .sub"));
check("rows: passed last", /^Passed you/.test(await text("#p-list > li:last-child .sub")), await text("#p-list > li:last-child .sub"));
check("four rows marked as on the lens", (await count("#p-list .mark svg")) === 4, String(await count("#p-list .mark svg")));
check("no copy of the lens", !(await js(`!!document.getElementById('lens') || /on your glasses/i.test(document.body.innerText)`)));
check("english only", !(await js(`/[\\u2E80-\\u9FFF\\uAC00-\\uD7AF]/.test(document.body.innerText)`)));
check("feet by default", /\d (ft|mi)$/.test(await text("#p-list > li:first-child .dist")) || (await text("#p-list > li:first-child .dist")) === "passed", await text("#p-list > li:first-child .dist"));
await shot("main", "the main screen: place, RECORDED, the answer's time; radar; chips; the list, coming first");

// 2. a row opened by a touch, and closed again
await tap("#p-list > li:nth-child(2)");
check("opened: picked", (await count("#p-list > li.picked")) === 1);
check("opened: its next stops", (await count("#p-list > li.picked .more ol li")) >= 2, String(await count("#p-list > li.picked .more ol li")));
check("opened: clock times", /\d{1,2}:\d\d[ap]m/.test(await text("#p-list > li.picked .more")), await text("#p-list > li.picked .more"));
await shot("row-open", "a row opened: its next stops with clock times, and where it is in street words");
await tap("#p-list > li.picked .main");
check("closed: still picked, no stops", (await count("#p-list > li.picked")) === 1 && (await count("#p-list .more")) === 0);

// 3. a line's chip: only that line, and the way back
const line = await js(`document.querySelector('#chips [data-line]')?.dataset.line ?? ''`);
await tap(`#chips [data-line="${line}"]`);
check("chip on", (await js(`document.querySelector('#chips [data-line="${line}"]').getAttribute('aria-pressed')`)) === "true");
check("only that line", (await js(`[...document.querySelectorAll('#p-list > li .main b')].every((b) => b.textContent === ${JSON.stringify(line)})`)), line);
check("count: shown", / shown/.test(await text("#p-count")), await text("#p-count"));
await shot("chip", `one chip on (${line}): only that line in the list, the rest faint on the radar`);
await tap("#p-count [data-all]");
check("show all", /near you/.test(await text("#p-count")), await text("#p-count"));

// 4. the address's filter, for a picture of two lines
await go("?t=40&filter=38,38R", 1);
check("filter: two chips on", (await count('#chips [aria-pressed="true"]')) === 2, String(await count('#chips [aria-pressed="true"]')));
check("filter: rows", (await js(`[...document.querySelectorAll('#p-list > li .main b')].every((b) => /^38R?$/.test(b.textContent))`)));
await shot("filter", "the filter set: 38 and 38R, here and on the glasses");

// 5. the settings sheet
await go("?t=40&sheet=settings");
check("settings: open", await js(`document.getElementById('sheet-settings').classList.contains('open')`));
check("settings: feet chosen", (await js(`document.querySelector('#units [aria-pressed="true"]')?.textContent`)) === "Feet and miles");
check("settings: version", /Version 0\.2\.0 /.test(await text("#sheet-settings")));
await shot("settings", "the settings sheet: version, units, the two places");
await js(`(() => { const s = document.querySelector('#sheet-settings > div'); const h = [...s.querySelectorAll('h3')].find((x) => /Where the data/.test(x.textContent)); s.scrollTop = h.offsetTop - 20 })()`); await wait(300);
await shot("settings-sources", "the settings sheet further down: the sources and your data");
await tap("#units button:nth-child(2)");
check("unit switch: meters", /\d (m|km)$/.test(await text("#p-list > li:first-child .dist")) || (await text("#p-list > li:first-child .dist")) === "passed", await text("#p-list > li:first-child .dist"));
await tap("[data-close]");
check("settings: closed", !(await js(`document.getElementById('sheet-settings').classList.contains('open')`)));

// ---- at the end
// the page's own files; the kit's clock worker, made from a blob of the page's own script; and the browser's own ask for
// a favicon, to this server (answered "not found"). Anything else, or anything to another host, fails
const own = (u) => u.startsWith(`http://127.0.0.1:${web}/app/`) || u.startsWith(`blob:http://127.0.0.1:${web}/`) || u === `http://127.0.0.1:${web}/favicon.ico` || u.startsWith("data:") || u === "about:blank";
const outside = requests.filter((u) => !own(u));
check("no request outside the app's own files", outside.length === 0, outside.slice(0, 5).join(" "));
check("the server was asked for the app's files only", asked.every((p) => p.startsWith("/app/") || p === "/favicon.ico"), asked.filter((p) => !p.startsWith("/app/")).join(" "));
check("no console error", errors.length === 0, errors.slice(0, 3).join(" | "));
writeFileSync(join(out, "phone-walk.json"), JSON.stringify({ steps, fails, requests: requests.length, outside, errors }, null, 2));
console.log(fails.length ? `\n${fails.length} FAILED\n  ${fails.join("\n  ")}` : `\nall checks pass (${steps.length} pictures, ${requests.length} requests, all to this server on 127.0.0.1)`);
ws.close(); chrome.kill(); server.close(); await wait(300); rmSync(profile, { recursive: true, force: true });
process.exit(fails.length ? 1 : 0);
