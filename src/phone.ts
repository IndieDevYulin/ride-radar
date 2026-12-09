// phone — the phone page: a preview of the lens, the place picker for the recordings, and the status block a tester reads.
// Dark only. It draws from one value (Shown, src/run.ts) and reports a tap on a place; it decides nothing. No outside
// links to tap: inside the Even app a tapped link would take the app's own page away. The addresses the page owes its
// sources are written out in full, and one touch selects them. The page's fixed words are in index.html.
import type { PairSend } from './halves.ts'
import { radarLayout } from './lens.ts'
import type { Shown } from './run.ts'
import type { Source } from './source.ts'

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const stamp = () => new Date().toTimeString().slice(0, 8)
/** when a recording was made, in the time of the place it was made in (both are in California) */
const recordedAt = (sec: number) => `${new Date(sec * 1000).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })} Pacific time`

export function mountPhone(places: Source['places'], pick: (id: string) => void) {
  // ---- the place picker: built once, so a tap is never lost to a redraw
  const buttons = new Map<string, HTMLButtonElement>()
  for (const p of places) {
    const b = document.createElement('button'), name = document.createElement('span'), note = document.createElement('span')
    name.className = 'name'; name.textContent = p.name
    note.className = 'small'; note.textContent = `${p.note} Recorded ${recordedAt(p.recordedAt)}.`
    b.append(name, note); b.onclick = () => pick(p.id)
    $('places').append(b); buttons.set(p.id, b)
  }

  // ---- the lens preview: the page's own boxes at their own places, scaled to the page's width
  const canvas = $<HTMLCanvasElement>('radar'), ctx = canvas.getContext('2d')
  const boxes = new Map<string, HTMLDivElement>()
  for (const b of radarLayout({})) {
    if (b.kind !== 'text' || b.capture) continue
    const el = document.createElement('div')
    el.style.cssText = `left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px`
    $('lens').append(el); boxes.set(b.name, el)
  }
  let drawn = ''
  function radar(levels: Uint8Array, name: string): void {
    if (!ctx || name === drawn) return
    drawn = name
    const img = ctx.createImageData(288, 288)
    for (let i = 0; i < levels.length; i++) { const l = levels[i]!; img.data[i * 4] = Math.round((40 * l) / 15); img.data[i * 4 + 1] = 17 * l; img.data[i * 4 + 2] = Math.round((110 * l) / 15); img.data[i * 4 + 3] = 255 }
    ctx.putImageData(img, 0, 0)
  }
  function scale(): void { const k = $('frame').clientWidth / 576; $('frame').style.height = `${288 * k}px`; $('lens').style.transform = `scale(${k})` }
  window.addEventListener('resize', scale)

  const notes: string[] = [], sends: string[] = [], ms: number[] = []
  return {
    /** Draw the page from what the app holds now. */
    show(m: Shown): void {
      scale()
      for (const [name, el] of boxes) el.textContent = m.text[name as keyof Shown['text']] ?? ''
      radar(m.levels, m.picture)
      for (const [id, b] of buttons) b.setAttribute('aria-pressed', String(id === m.state.place))
      $('pace').textContent = m.periodSec == null ? '' : `A new radar picture every ${m.periodSec} s at this radius; the words follow each second.`
    },
    /** One radar picture as the glasses took it: which halves went, how large, how long. */
    sent(r: PairSend): void {
      if (r.ok && r.sends.length) { ms.push(r.ms); if (ms.length > 40) ms.shift() }
      sends.push(`${stamp()}  ${r.sends.map((s) => `${s.half} ${s.bytes} B ${Math.round(s.ms)} ms${s.result === 'success' ? '' : ` ${s.result}`}`).join(', ') || 'nothing sent'}${r.ok ? '' : '  FAILED'}`)
      if (sends.length > 10) sends.shift()
      const sorted = [...ms].sort((a, b) => a - b)
      $('sends').textContent = `radar pictures sent: median ${Math.round(sorted[Math.floor(sorted.length / 2)] ?? 0)} ms a picture over ${ms.length} (a half that did not change is not sent)\n${sends.join('\n')}`
    },
    /** Something did not go as it should (a failed send, a refused save), or the page slept: kept for the tester. */
    note(text: string): void { notes.push(`${stamp()} ${text}`); if (notes.length > 12) notes.shift(); $('notes').textContent = notes.join('\n') },
    mode(text: string): void { $('mode').textContent = text },
    event(what: string): void { $('event').textContent = `last event: ${what} at ${stamp()}` },
    clock(text: string): void { $('clock').textContent = text },
    /** What this page is to a server, were it to ask one: the address it is served from, and the name the web view
     *  gives itself. 0.1.0 asks no server; the line is there so that a test on the glasses says what a live version's
     *  requests would carry by themselves (README, "What a request can carry"). */
    self(origin: string, agent: string): void { $('self').textContent = `this page: origin ${origin || 'none'} | user agent ${agent || 'none'}` },
  }
}
