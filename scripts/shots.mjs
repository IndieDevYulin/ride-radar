// shots — the store pictures: the lens as Even's simulator draws it, on the build for pictures (dist-shots/, made by
// `npm run shots:build`), which is the shipped app with its live source fed one saved answer of Transitous at the public
// corner of Powell St & Market St (shots/shots.ts). Nothing here is in the built app or the pack.
//
//   npm run shots:build && EVENHUB_SIM=<launcher> npm run shots        → out/store/NN-<name>.png, 576 × 288, as the simulator wrote them
//                                                                        (and out/store/phone/NN-<name>.png, the phone page at that moment)
//
// EVENHUB_SIM names the simulator launcher (default node_modules/.bin/evenhub-simulator), with the simulator's own
// arguments: for the store pictures, simbox's shim, which runs Even's Linux simulator in a container with no route out.
// A small file server gives dist-shots/ under /app/ on 127.0.0.1, and counts any request for something else.
//
// The pictures, each from a fresh start of the simulator:
//   01-radar         the radar and the rides coming to you first
//   02-picked        a bus picked with the ring (line PICK: in this answer the 38, coming to Geary & Powell near the corner,
//                    tracked and a little early): its row marked, a ring around its dot
//   03-ride          that ride opened: line and kind, whose stop, next stop, tracked or not, where it is
//   04-metres        the radar in metres and kilometres (?unit=m)
//   05-no-rides      an empty answer, as where nothing runs: "No rides within 4 mi"
//   06-pinned        the radar pinned to a stop of the answer, Geary & Powell (about 300 m north): "Near Geary/Powell"
// and, not a store picture, the glasses' own menu over the app (out/store/menu/): opened (2 entries), "Radius: auto"
// picked to open the in-app radius picker, scrolled to "1 mi", tapped to set 1 mi, then re-opened and cancelled with
// double tap; checked by what the app says it shows and which entry id arrived.
// Each picture is taken once the app says the lens shows what the step wants, and its radar picture has been taken by
// the glasses, plus a moment for the simulator to draw it. Exit 1 if a step does not come.
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { extname, join, normalize } from "node:path";
const root = new URL("..", import.meta.url).pathname, dist = join(root, "dist-shots"), out = join(root, "out", "store");
const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : process.argv[i + 1]; };
const port = +arg("port", 9937), web = +arg("web", 5247), base = `http://127.0.0.1:${port}`, wait = (ms) => new Promise((r) => setTimeout(r, ms));
if (!existsSync(join(dist, "index.html"))) { console.error("no dist-shots/: npm run shots:build first"); process.exit(1); }
mkdirSync(out, { recursive: true });

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".css": "text/css" }, outside = [];
const server = createServer((req, res) => { const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
  const f = path.startsWith("/app/") ? join(dist, normalize(path.slice(5) || "index.html")) : null;
  if (!f || !f.startsWith(dist) || !existsSync(f) || !statSync(f).isFile()) { if (path !== "/favicon.ico") outside.push(path); res.writeHead(404); res.end("not found"); return; }
  res.writeHead(200, { "content-type": TYPES[extname(f)] || "application/octet-stream", "cache-control": "no-store" }); res.end(readFileSync(f)); });
await new Promise((ok, no) => { server.once("error", no); server.listen(web, "127.0.0.1", ok); });

let sim = null;
const killSim = () => { try { process.kill(-sim.pid, "SIGTERM"); } catch { /* gone */ } };
process.on("SIGINT", () => { killSim(); process.exit(130); });
async function startSim(query) {
  try { await fetch(`${base}/api/ping`); throw new Error(`something already answers on port ${port}`); } catch (e) { if (String(e).includes("already")) throw e; }
  sim = spawn(process.env.EVENHUB_SIM || join(root, "node_modules/.bin/evenhub-simulator"), [`http://127.0.0.1:${web}/app/index.html${query}`, "--automation-port", String(port)], { stdio: "ignore", detached: true });
  for (let i = 0; i < 240; i++) { try { if ((await (await fetch(`${base}/api/ping`)).text()) === "pong") return; } catch { /* not yet */ } await wait(500); }
  throw new Error("the simulator did not come up in 120 s");
}
// a launcher may take a few seconds to clean up after its simulator stops (simbox removes its container), so wait
async function stopSim() { killSim(); for (let i = 0; i < 60; i++) { try { await fetch(`${base}/api/ping`); await wait(250); } catch { break; } } await wait(8000) }
const grab = async () => Buffer.from(await (await fetch(`${base}/api/screenshot/glasses`)).arrayBuffer());
const input = (action) => fetch(`${base}/api/input`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action }) });
const lines = async () => ((await (await fetch(`${base}/api/console`)).json()).entries || []).map((e) => ({ level: e.level, m: String(e.message) }));
const lensNow = async () => { const l = (await lines()).filter((e) => e.m.startsWith("[ride-radar] lens: ")).at(-1); return l ? JSON.parse(l.m.slice(19)) : null; };
const sentCount = async () => (await lines()).filter((e) => e.m.startsWith("[ride-radar] sent: ")).length;

/** wait until the lens shows what `want` accepts and a radar picture was taken after that, then keep the frame */
async function shoot(name, want, ms = 30000, dir = out) {
  const t0 = Date.now(); let seen = null, sentAt = -1;
  while (Date.now() - t0 < ms) {
    const l = await lensNow();
    if (l && want(l)) { if (!seen) { seen = l; sentAt = await sentCount(); } else if ((await sentCount()) > sentAt) break; }
    await wait(250);
  }
  if (!seen) throw new Error(`${name}: the lens never showed what the step wants (last: ${JSON.stringify(await lensNow())})`);
  await wait(600);
  const png = await grab(), file = join(dir, `${name}.png`);
  mkdirSync(dir, { recursive: true }); writeFileSync(file, png);
  mkdirSync(join(dir, "phone"), { recursive: true })                // the phone page beside it, for the README (not a store picture)
  writeFileSync(join(dir, "phone", `${name}.png`), Buffer.from(await (await fetch(`${base}/api/screenshot/webview`)).arrayBuffer()));
  const l = await lensNow();
  console.log(`${name.padEnd(12)} ${png.length} B  | ${l.head} | ${String(l.list).split("\n")[0]} | ${l.sub} | ${l.corner}`);
  return l;
}
/** the line the ring picks for pictures 2 and 3: an ordinary bus, so a reviewer sees an ordinary state */
const PICK = arg("pick", "38");
const rows = (l) => String(l.list).split("\n").filter(Boolean)
const radar = (l) => l.view === "radar" && /^Near you$/.test(l.head) && rows(l).length >= 3 && l.corner === null;
/** the stop of the saved answer the pinned picture is centred on, as the phone page's list gives it */
const GEARY_POWELL = "37.7874,-122.40839,Geary/Powell";

const errors = [], notes = [], results = [];
const collectRun = async (label) => {
  const all = await lines();
  errors.push(...all.filter((e) => e.level === "error").map((e) => `${label}: ${e.m}`));
  const unexpected = all.map((e) => e.m).filter((m) => m.startsWith("[ride-radar] note: ") && !/^\[ride-radar\] note: (foreground|background|exit|page shown|page hidden)$/.test(m));
  notes.push(...unexpected.map((m) => `${label}: ${m}`));
};
try {
  if (!process.argv.includes("--only-menu")) {
  await startSim("?shot-t=20");
  await shoot("01-radar", (l) => radar(l) && !l.pick); results.push({ step: "01-radar", ok: true });
  const picked = (l) => rows(l).some((r) => r.replace(/\s+/g, " ").startsWith(`>${PICK} `));
  for (let i = 0; i < 15 && !picked((await lensNow()) ?? { list: "" }); i++) { await input("down"); await wait(500); }
  await shoot("02-picked", (l) => radar(l) && l.pick && picked(l)); results.push({ step: "02-picked", ok: true });
  await input("click");
  await shoot("03-ride", (l) => l.view === "detail"); results.push({ step: "03-ride", ok: true });
  await collectRun("radar-pick-ride"); await stopSim();

  await startSim("?shot-t=20&unit=m");
  await shoot("04-metres", (l) => radar(l) && / \d+m /.test(l.list)); results.push({ step: "04-metres", ok: true });
  await collectRun("metres"); await stopSim();

  await startSim("?shot=empty");
  await shoot("05-no-rides", (l) => /^No rides within/.test(l.sub) && l.corner === null); results.push({ step: "05-no-rides", ok: true });
  await collectRun("no-rides"); await stopSim();

  await startSim(`?shot-t=20&pin=${GEARY_POWELL}`);
  await shoot("06-pinned", (l) => l.view === "radar" && /^Near Geary\/Powell$/.test(l.head) && rows(l).length >= 3 && /near pin$/.test(l.sub) && l.corner === null); results.push({ step: "06-pinned", ok: true });
  await collectRun("pinned"); await stopSim();
  }

  // not a store picture: the same lens once its answer is OLD (the rig's ?shot=stale), to check the quiet corner words
  if (process.argv.includes("--stale")) {
    await startSim("?shot-t=20&shot=stale");
    await shoot("stale", (l) => l.view === "radar" && rows(l).length >= 5 && /^\d{1,2}:\d\d[ap]m, \d+ min old$/.test(l.corner), 30000, join(root, "out", "check")); results.push({ step: "stale", ok: true });
    await collectRun("stale"); await stopSim();
  }

  // the glasses' own menu (5 entries) + all 4 full-width bordered modals:
  if (!process.argv.includes("--no-menu")) {
    const menuDir = join(out, "menu"); mkdirSync(menuDir, { recursive: true });
    await startSim("?shot-t=20&sheet=settings");
    await shoot("menu-0-radar", (l) => radar(l) && !l.pick, 30000, menuDir);
    writeFileSync(join(menuDir, "phone-settings.png"), Buffer.from(await (await fetch(`${base}/api/screenshot/webview`)).arrayBuffer()));
    const entries = (await lensNow()).menu;
    if (entries.length !== 6 || entries[0] !== "Rides (now)" || entries[1] !== "Routes" || entries[2] !== "Stations") {
      errors.push(`expected 6-entry menu starting with Rides (now), Routes, Stations, got ${JSON.stringify(entries)}`);
    }
    const openMenuItem = async (idx) => {
      await input("context_menu"); await wait(2000);
      for (let i = 0; i < idx; i++) { await input("down"); await wait(500); }
      await input("click"); await wait(2000);
    };
    // 1. Routes view (split-pane list) -> tap opens Route Detail -> double-tap x2 back to Rides
    await openMenuItem(1);
    const lRoutes = await lensNow();
    writeFileSync(join(menuDir, "view-routes.png"), await grab());
    const routesOk = lRoutes?.view === "routes" && lRoutes.head === "Routes" && rows(lRoutes).length >= 3 && rows(lRoutes)[0].startsWith(">");
    if (!routesOk) errors.push(`Routes view failed: ${JSON.stringify(lRoutes)}`);
    results.push({ step: "view-routes", ok: routesOk });
    await input("click"); await wait(2000);
    const lRouteDet = await lensNow();
    writeFileSync(join(menuDir, "detail-route.png"), await grab());
    const routeDetOk = lRouteDet?.view === "route-detail" && /^Route /.test(lRouteDet.head);
    if (!routeDetOk) errors.push(`Route detail failed: ${JSON.stringify(lRouteDet)}`);
    results.push({ step: "detail-route", ok: routeDetOk });
    await input("double_click"); await wait(1500);
    await input("double_click"); await wait(1500);

    // 2. Stations view (split-pane list) -> tap opens Station Detail -> double-tap x2 back to Rides
    await openMenuItem(2);
    const lStations = await lensNow();
    writeFileSync(join(menuDir, "view-stations.png"), await grab());
    const stationsOk = lStations?.view === "stations" && lStations.head === "Stations" && rows(lStations).length >= 3 && rows(lStations)[0].startsWith(">");
    if (!stationsOk) errors.push(`Stations view failed: ${JSON.stringify(lStations)}`);
    results.push({ step: "view-stations", ok: stationsOk });
    await input("click"); await wait(2000);
    const lStationDet = await lensNow();
    writeFileSync(join(menuDir, "detail-station.png"), await grab());
    const stationDetOk = lStationDet?.view === "station-detail" && /Pin radar here/.test(lStationDet.list);
    if (!stationDetOk) errors.push(`Station detail failed: ${JSON.stringify(lStationDet)}`);
    results.push({ step: "detail-station", ok: stationDetOk });
    await input("double_click"); await wait(1500);
    await input("double_click"); await wait(1500);

    // 3. Radius modal -> screenshot -> scroll 3 down to 1 mi -> tap -> verify menu updated
    await openMenuItem(3);
    const lRadius = await lensNow();
    writeFileSync(join(menuDir, "modal-radius.png"), await grab());
    const radiusOk = lRadius?.view === "radius" && lRadius.head === "Radius" && /^Auto \(current\)/m.test(lRadius.list);
    if (!radiusOk) errors.push(`Radius modal failed: ${JSON.stringify(lRadius)}`);
    results.push({ step: "modal-radius", ok: radiusOk });
    for (let i = 0; i < 3; i++) { await input("down"); await wait(500); }
    await input("click"); await wait(2000);
    const lSet = await lensNow();
    const setOk = lSet?.view === "radar" && lSet.menu?.includes("Radius: 1 mi");
    if (!setOk) errors.push(`Radius tap did not set 1 mi: ${JSON.stringify(lSet)}`);
    results.push({ step: "modal-radius-set-1mi", ok: setOk });

    // 4. Layers modal -> screenshot -> scroll down to Stops -> tap toggle -> verify -> double-tap close
    await openMenuItem(4);
    const lLayers = await lensNow();
    writeFileSync(join(menuDir, "modal-layers.png"), await grab());
    const layersOk = lLayers?.view === "layers" && lLayers.head === "Layers" && /Vehicles: ON/.test(lLayers.list);
    if (!layersOk) errors.push(`Layers modal failed: ${JSON.stringify(lLayers)}`);
    results.push({ step: "modal-layers", ok: layersOk });
    await input("down"); await wait(500);
    await input("click"); await wait(2000);
    const lToggled = await lensNow();
    const toggleOk = lToggled?.view === "layers" && /Stops: OFF/.test(lToggled.list);
    if (!toggleOk) errors.push(`Layers toggle failed: ${JSON.stringify(lToggled)}`);
    results.push({ step: "modal-layers-toggle", ok: toggleOk });
    await input("double_click"); await wait(2000);
    const lClosed = await lensNow();
    const closeOk = lClosed?.view === "radar" && lClosed.menu?.includes("Layers: 2 of 3");
    if (!closeOk) errors.push(`Layers close failed: ${JSON.stringify(lClosed)}`);
    results.push({ step: "modal-layers-close", ok: closeOk });

    console.log(`menu: initial ${JSON.stringify(entries)}; final menu ${JSON.stringify(lClosed?.menu)}`);
    await collectRun("menu"); await stopSim();
  }
} catch (e) { console.error(String(e)); errors.push(String(e)); await stopSim(); server.close(); process.exit(1); }
server.close();
const passed = results.filter((r) => r.ok).length;
writeFileSync(join(out, "shots-walk.json"), JSON.stringify({ at: new Date().toISOString(), passed, total: results.length, steps: results, consoleErrors: errors, notes, askedOutsideApp: outside }, null, 2));
console.log(`${passed} of ${results.length} steps passed; console errors: ${errors.length ? errors.join(" | ") : "none"}; unexpected notes: ${notes.length ? notes.join(" | ") : "none"}; requests outside the app's files: ${outside.length ? outside.join(", ") : "none"}`);
process.exit(errors.length || notes.length || outside.length ? 1 : 0);
