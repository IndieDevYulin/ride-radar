// glasses — the thin outside every app needs: the Even SDK's bridge as a Host, the clock from two timers with its wait,
// and the wiring of the bridge to the app. This is the only kit file that touches the SDK's bridge and the browser. Nothing
// here decides anything, and nothing here has a unit test: the simulator walk and the real glasses are its test.
import {
  waitForEvenAppBridge, CreateStartUpPageContainer, RebuildPageContainer, TextContainerProperty, TextContainerUpgrade, ImageContainerProperty,
  ImageRawDataUpdate, ImageRawDataUpdateResult, StartUpPageCreateResult, type EvenAppBridge,
} from '@evenrealities/even_hub_sdk'
import { resolveAction, type GlassesAction } from './events.ts'
import type { Host, PageSpec, Sleep } from './transport.ts'

// ---------- the SDK's bridge as a Host ----------

function containers(page: PageSpec) {
  const textObject: TextContainerProperty[] = [], imageObject: ImageContainerProperty[] = []
  for (const b of page) {
    if (b.kind === 'image') imageObject.push(new ImageContainerProperty({ xPosition: b.x, yPosition: b.y, width: b.w, height: b.h, containerID: b.id, containerName: b.name, zOrderIndex: b.id }))
    else textObject.push(new TextContainerProperty({ xPosition: b.x, yPosition: b.y, width: b.w, height: b.h, borderWidth: 0, borderColor: 0, paddingLength: 0,
      containerID: b.id, containerName: b.name, zOrderIndex: b.id, isEventCapture: b.capture ? 1 : 0, content: b.content || ' ', textColor: b.colour ?? 4 }))
  }
  return { containerTotalNum: page.length, textObject, imageObject }
}
export const hostOf = (b: EvenAppBridge): Host => ({
  createPage: async (p) => StartUpPageCreateResult.normalize(await b.createStartUpPageContainer(new CreateStartUpPageContainer(containers(p)))),
  rebuildPage: (p) => b.rebuildPageContainer(new RebuildPageContainer(containers(p))),
  text: (id, name, content) => b.textContainerUpgrade(new TextContainerUpgrade({ containerID: id, containerName: name, contentOffset: 0, contentLength: content.length, content })),
  image: async (id, name, png) => { const r = await b.updateImageRawData(new ImageRawDataUpdate({ containerID: id, containerName: name, imageData: Array.from(png) })); return ImageRawDataUpdateResult.isSuccess(r) ? 'success' : String(r) },
  exit: () => b.shutDownPageContainer(1),   // mode 1: the system asks; the host closes this page after the user confirms
  read: (key) => b.getLocalStorage(key),
  write: (key, value) => b.setLocalStorage(key, value),
})

// ---------- the clock ----------

// Two sources call the app's tick about once a second: the page's own timer, and a timer in a worker. What a tick does is
// decided by the wall clock (the app's tick()), so a second caller, a late tick or a missed one changes nothing. Why two
// (measured in the simulator, 2026-12-08): an idle page's timers slowed to one tick in 2 s and in some runs stopped, the
// SDK's wrapped timer and a plain one in an iframe alike, while a worker's timer kept one a second. On an
// iPhone (2026-12-08, 321 s) both kept one a second; whether the phone was locked then is not known yet.
export interface Clock {
  /** Wait `ms`: whichever of the page's timer and the worker's timer fires first ends the wait. */
  sleep: Sleep
  /** Start the beat: `tick` is called about once a second from each timer, and told which one it was. */
  start: (tick: (from: 'page' | 'worker') => void) => void
}
export function createClock(note: (s: string) => void): Clock {
  let onTick: ((from: 'page' | 'worker') => void) | null = null
  let worker: Worker | null = null
  const sleepers = new Map<number, () => void>()
  let sleepId = 0
  try {
    // the worker: a 1 s beat (message 0), and one-shot waits asked for by sleep() (message = the wait's id)
    const src = 'setInterval(()=>postMessage(0),1000);onmessage=e=>setTimeout(()=>postMessage(e.data.id),e.data.ms)'
    worker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })))
    worker.onmessage = (e) => { if (e.data === 0) onTick?.('worker'); else { const f = sleepers.get(e.data as number); sleepers.delete(e.data as number); f?.() } }
    worker.onerror = (e) => { note(`worker clock: ${e.message || 'failed'}`); worker = null; for (const f of sleepers.values()) f(); sleepers.clear() }
  } catch (e) { note(`worker clock: ${String(e).slice(0, 60)}`); worker = null }
  return {
    sleep: (ms) => new Promise((done) => {
      const id = ++sleepId, end = () => { sleepers.delete(id); done() }
      setTimeout(end, ms)
      if (worker) { sleepers.set(id, end); worker.postMessage({ id, ms }) }
    }),
    start(tick) { onTick = tick; setInterval(() => onTick?.('page'), 1000) },
  }
}

// ---------- the bridge to the app ----------

export interface Connectable {
  attach: (h: Host) => Promise<void>
  noGlasses: () => Promise<void>
  action: (a: GlassesAction) => void
  visible: (v: boolean) => void
}
/** Wire the app to the bridge. The bridge may come late (a slow phone start): after `waitMs` the phone page runs alone, and
 *  when the bridge does arrive the app attaches to it then. A bridge is not yet glasses: in a plain desktop browser the SDK's
 *  bridge is there at once and refuses every call. Whether the glasses took the page is the shell's to say (ShellDeps.ui.glasses).
 *  Also tells the app when the phone page is hidden or shown. */
export function connect(app: Connectable, o: { sleep: Sleep; note: (s: string) => void; waitMs?: number; onEvent?: (a: GlassesAction) => void }): void {
  document.addEventListener('visibilitychange', () => app.visible(document.visibilityState === 'visible'))
  let bridged = false
  void waitForEvenAppBridge().then(async (bridge) => {
    bridged = true
    bridge.onEvenHubEvent((event) => { const a = resolveAction(event); o.onEvent?.(a); app.action(a) })
    await app.attach(hostOf(bridge))
  }).catch((e) => o.note(`bridge: ${String(e).slice(0, 80)}`))
  void o.sleep(o.waitMs ?? 4000).then(() => { if (!bridged) void app.noGlasses() })
}

/** A file of this app, by a path relative to the page, so it is found inside the packed app too. Throws when it is not there
 *  (a fetch does not: without this, an error page would be taken for the file). */
export async function appFile(path: string): Promise<Response> {
  const res = await fetch(path)
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`)
  return res
}
