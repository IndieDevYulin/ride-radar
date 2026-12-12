// The demo page: one state, two views. Left, the lens as the glasses app draws it (the app's own painter and words, on
// core/'s page). Right, the app's phone page as 0.2.0 draws it (src/companion.ts): a larger radar that can be touched,
// a chip for each line in view, the whole list. The phone holds no copy of the lens: the lens is on the glasses.
// A ring gesture and a touch on the phone go through the same core state, so each view follows the other.
// It replays a recorded answer. No network.
import { page, press, select, setFilter, start, tick, type Input, type Page, type State } from '../core/app.ts'
import { toggleLine, type Filter } from '../core/filter.ts'
import { parseSegments, type Segment } from '../core/trips.ts'
import { fmtRange, type Unit } from '../core/units.ts'
import { PLACES, type Recorded } from '../fixtures/places.ts'
import { MENU } from '../src/app.ts'
import { chipsHtml, countHtml, drawRadar, emptyHtml, oldHtml, rideAt, rowHtml, rowOf } from '../src/companion.ts'
import { LENS_BOXES, lensText } from '../src/lens.ts'
import { paintRadar } from '../src/paint.ts'
import { cornerMark } from '../core/words.ts'

declare global { interface Window { __RECORDED__?: Record<string, unknown> } }

const SANS = 'system-ui, -apple-system, "Segoe UI", sans-serif'
const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T
/** the lens's green at a share of full light */
const light = (share: number): string => `rgba(69,240,138,${share.toFixed(3)})`
const clockOf = (epochSec: number, seconds = false): string => new Date(epochSec * 1000).toLocaleTimeString('en-US', { timeZone: 'America/Los_Angeles', hour12: false, hour: '2-digit', minute: '2-digit', ...(seconds ? { second: '2-digit' } : {}) })

// ---------------------------------------------------------------- the one state
const data = new Map<string, Segment[]>()
const read = new Map<string, Segment[]>()      // two places stand on one answer: it is read once
for (const p of PLACES) { if (!read.has(p.file)) read.set(p.file, parseSegments(window.__RECORDED__?.[p.file])); data.set(p.id, read.get(p.file)!) }

/** a standing point as the app's recorded source names it: the age line reads "RECORDED - 40 s old" */
const recordedPlace = (p: Recorded): Recorded => ({ ...p, source: 'RECORDED' })
let place: Recorded = recordedPlace(PLACES[0]!)
let segs: Segment[] = data.get(place.id)!
let state: State = tick(start(place, 'ft'), place, segs, place.answeredAt)
let playing = true
let lastWall = performance.now()
let lastDraw = -1e9
let dirty = true

const unitOf = (): Unit => state.unit ?? 'ft'
const act = (next: State): void => { state = next; dirty = true }

function setPlace(p: Recorded): void {
  place = recordedPlace(p); segs = data.get(p.id)!
  act(tick(start(p, unitOf()), p, segs, p.answeredAt))
  for (const b of document.querySelectorAll<HTMLButtonElement>('#places button')) b.setAttribute('aria-pressed', String(b.dataset.id === p.id))
  $<HTMLInputElement>('scrub').max = String(p.until - p.answeredAt)
  $('looptext').textContent = p.note
  $('p-place').textContent = p.name
  $('p-body').scrollTop = 0
}
/** the unit switch: on the phone's settings sheet, or the app's entry in the glasses' menu. The radius is read afresh. */
function setUnit(unit: Unit): void { if (unit !== unitOf()) act(tick({ ...state, unit, radius: null }, place, segs, state.t)) }
const input = (i: Input): void => act(press(state, place, segs, i))
const filterTo = (f: Filter | null): void => act(setFilter(state, place, segs, f))

// ---------------------------------------------------------------- the lens: the app's picture and words
const pic = document.createElement('canvas'); pic.width = pic.height = 288
const pc = pic.getContext('2d')!
/** The radar picture of the app's painter (16 levels, of which it uses four) as green light. */
function paintPicture(p: Page): void {
  const levels = paintRadar(p.scene, cornerMark('RECORDED', place.answeredAt, p.ageSec, place.zone)), img = pc.createImageData(288, 288), d = img.data
  for (let i = 0; i < levels.length; i++) { const l = levels[i]! / 15; d[i * 4] = 69 * l; d[i * 4 + 1] = 240 * l; d[i * 4 + 2] = 138 * l; d[i * 4 + 3] = 255 }
  pc.putImageData(img, 0, 0)
}
/** The lens page on a canvas `scale` times 576 x 288: the picture, and the words in their boxes at their brightness. */
function drawLens(canvas: HTMLCanvasElement, p: Page, scale: number): void {
  const c = canvas.getContext('2d')!, text = lensText(p, place)
  c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.fillStyle = '#000'; c.fillRect(0, 0, canvas.width, canvas.height)
  c.imageSmoothingEnabled = false; c.drawImage(pic, 0, 0, 288 * scale, 288 * scale)
  c.setTransform(scale, 0, 0, scale, 0, 0); c.font = `20px ${SANS}`; c.textBaseline = 'middle'; c.textAlign = 'left'
  for (const b of LENS_BOXES) {
    const lines = text[b.name].split('\n'), lineH = b.name === 'list' ? b.h / 4 : b.h
    c.save(); c.beginPath(); c.rect(b.x, b.y, b.w, b.h); c.clip(); c.fillStyle = light(b.colour / 4)
    lines.forEach((t, i) => c.fillText(t, b.x, b.y + i * lineH + lineH / 2 + 1))
    c.restore()
  }
}

// ---------------------------------------------------------------- the phone's radar, chips and list (src/companion.ts)
const radar = $<HTMLCanvasElement>('p-radar')
radar.addEventListener('click', e => {
  const p = page(state, place, segs), r = radar.getBoundingClientRect(), id = rideAt(p, ((e.clientX - r.left) / r.width) * 288, ((e.clientY - r.top) / r.height) * 288)
  if (!id) return
  const row = rowOf(p, id)
  act(select(state, place, segs, row === state.pick && state.view === 'radar' ? null : row))      // a second touch lets go
})
let chipsKey = ''
function drawChips(p: Page): void {
  const html = chipsHtml(p)
  if (html !== chipsKey) { chipsKey = html; $('chips').innerHTML = html }
}
$('chips').addEventListener('click', e => {
  const b = (e.target as HTMLElement).closest('button'); if (!b) return
  if ('all' in b.dataset) filterTo(null)
  else if (b.dataset.line) filterTo(toggleLine(state.filter, b.dataset.line))
})
const list = $<HTMLUListElement>('p-list'), rowsById = new Map<string, { li: HTMLLIElement; html: string }>()
let shownPick = ''      // the pick and view the list last scrolled to
/** The list, changed in place: a row keeps its element for as long as its ride is in view, so a touch is never lost
 *  to a redraw, and the list does not jump under a finger. */
function drawList(p: Page): void {
  const seen = new Set<string>()
  let before: Element | null = list.firstElementChild
  for (const v of p.rows) {
    seen.add(v.tripId)
    const open = p.view === 'detail' && p.picked === v, html = rowHtml(v, p, open, place.zone)
    let row = rowsById.get(v.tripId)
    if (!row) { const li = document.createElement('li'); li.dataset.id = v.tripId; row = { li, html: '' }; rowsById.set(v.tripId, row) }
    if (row.html !== html) { row.li.innerHTML = html; row.html = html }
    row.li.classList.toggle('picked', p.picked === v)
    if (row.li !== before) list.insertBefore(row.li, before); else before = before.nextElementSibling
  }
  for (const [id, row] of rowsById) if (!seen.has(id)) { row.li.remove(); rowsById.delete(id) }
  // a pick made anywhere (the ring, the radar, a row) is brought into view once, inside the phone's own scroller
  const key = p.picked ? `${p.picked.tripId}|${p.view}` : ''
  const picked = p.picked ? rowsById.get(p.picked.tripId)?.li : undefined
  if (key && key !== shownPick && picked) {
    const body = $('p-body'), li = picked, top = li.offsetTop - body.offsetTop, bottom = top + li.offsetHeight
    if (top < body.scrollTop) body.scrollTop = top; else if (bottom > body.scrollTop + body.clientHeight) body.scrollTop = Math.min(top, bottom - body.clientHeight)
  }
  shownPick = key
  $('p-count').innerHTML = countHtml(p)
  const old = $('p-old'); old.hidden = !p.old; if (p.old) old.innerHTML = oldHtml(p)
  const empty = $('p-empty'); empty.hidden = p.rows.length > 0
  if (p.rows.length === 0) empty.innerHTML = emptyHtml(p)
}
list.addEventListener('click', e => {
  const t = e.target as HTMLElement
  if (t.closest('.more')) return                                             // the opened part is for reading
  const id = t.closest<HTMLLIElement>('#p-list > li')?.dataset.id; if (!id) return
  act(select(state, place, segs, id, state.pick === id && state.view === 'detail' ? 'radar' : 'detail'))
})
$('p-body').addEventListener('click', e => { if ((e.target as HTMLElement).closest('[data-all]')) filterTo(null) })

// ---------------------------------------------------------------- the settings sheet, the controls beside the lens
const settings = $('sheet-settings'), openSettings = (open: boolean): void => { settings.classList.toggle('open', open) }
$('gear').addEventListener('click', () => openSettings(true))
settings.addEventListener('click', e => { const t = e.target as HTMLElement; if (t === settings || t.closest('[data-close]')) openSettings(false) })
for (const b of document.querySelectorAll<HTMLButtonElement>('#units button')) b.addEventListener('click', () => setUnit(b.dataset.unit as Unit))
$('menu').addEventListener('click', () => setUnit(unitOf() === 'ft' ? 'm' : 'ft'))

const places = $('places')
for (const p of PLACES) {
  const b = document.createElement('button'); b.textContent = p.name; b.dataset.id = p.id
  b.addEventListener('click', () => setPlace(p)); places.append(b)
}
for (const b of document.querySelectorAll<HTMLButtonElement>('button[data-in]')) b.addEventListener('click', () => input(b.dataset.in as Input))
$('play').addEventListener('click', () => { playing = !playing; $('play').textContent = playing ? 'Pause' : 'Play'; $('play').setAttribute('aria-pressed', String(!playing)) })
$<HTMLInputElement>('scrub').addEventListener('input', e => act(tick({ ...state, radius: null }, place, segs, place.answeredAt + Number((e.target as HTMLInputElement).value))))

// ---------------------------------------------------------------- one frame
function draw(): void {
  const p = page(state, place, segs), unit = p.unit
  paintPicture(p)
  drawLens($<HTMLCanvasElement>('lens'), p, 2)
  drawRadar(radar, p, 'RECORDED', 300); drawChips(p); drawList(p)
  $('menu').textContent = unit === 'ft' ? MENU.toMetres.name : MENU.toFeet.name
  for (const b of document.querySelectorAll<HTMLButtonElement>('#units button')) b.setAttribute('aria-pressed', String(b.dataset.unit === unit))
  $('readout').innerHTML = `<span>recorded clock <b>${clockOf(state.t, true)}</b> Pacific</span><span>answer age <b>${Math.round(p.ageSec)} s</b></span>`
    + `<span>circle <b>${fmtRange(p.radiusM, unit)}</b>, <b>${p.inCircle.length}</b> inside${p.filter ? `, <b>${p.placed.length}</b> shown` : ''}</span>`
  const scrub = $<HTMLInputElement>('scrub'); if (document.activeElement !== scrub) scrub.value = String(Math.round(state.t - place.answeredAt))
}
function frame(now: number): void {
  // real speed means the wall clock. A gap of more than 5 s means the page was hidden: the replay waits there.
  const gap = now - lastWall, dt = gap > 5000 ? 0 : gap; lastWall = now
  if (playing) {
    let t = state.t + dt / 1000
    if (t >= place.until) { t = place.answeredAt; state = { ...state, radius: null, pick: null, view: 'radar' } }      // the replay starts over
    state = tick(state, place, segs, t)
  }
  if (dirty || now - lastDraw >= 250) { draw(); dirty = false; lastDraw = now }
  requestAnimationFrame(frame)
}

// the address can open the page in a given state:
//   #place=geary-leavenworth&t=120&paused&unit=m&filter=38,38R&press=down,down,tap&open=2&sheet=settings&scroll=200
const want = new URLSearchParams(location.hash.slice(1))
setPlace(PLACES.find(p => p.id === want.get('place')) ?? place)
if (want.get('unit') === 'm' || want.get('unit') === 'ft') setUnit(want.get('unit') as Unit)
if (want.has('t')) act(tick({ ...state, radius: null }, place, segs, place.answeredAt + Number(want.get('t'))))
if (want.has('paused')) $('play').click()
for (const line of (want.get('filter') ?? '').split(',').filter(Boolean)) filterTo(toggleLine(state.filter, line))
for (const i of (want.get('press') ?? '').split(',').filter(Boolean)) input(i as Input)
if (want.has('pick')) { const v = page(state, place, segs).placed[Number(want.get('pick'))]; if (v) act(select(state, place, segs, v.tripId)) }
if (want.has('open')) { const v = page(state, place, segs).placed[Number(want.get('open'))]; if (v) act(select(state, place, segs, v.tripId, 'detail')) }
if (want.get('sheet') === 'settings') openSettings(true)
requestAnimationFrame(now => { frame(now); if (want.has('scroll')) $('p-body').scrollTop = Number(want.get('scroll')) })
