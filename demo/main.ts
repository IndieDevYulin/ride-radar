// The demo page: replays a recorded answer through core/, paints the lens page on a 576 x 288 canvas in 16 green levels,
// and models how the picture would reach the glasses (two halves, about 0.8 s each). No network.
import { LENS, page, press, start, tick, type Input, type Page, type State } from '../core/app.ts'
import { glyphOf, type Scene } from '../core/radar.ts'
import { parseSegments, type Segment } from '../core/trips.ts'
import { fmtDist, fmtEta, shortStop } from '../core/words.ts'
import { PLACES, type Recorded } from '../fixtures/places.ts'

declare global { interface Window { __RECORDED__?: Record<string, unknown> } }

const MONO = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace'
const HALF_MS = 800 // one picture to the lens (measured on the glasses for a single picture)
const TEXT_MS = 1000 // the text lines are refreshed once a second
const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T
const grey = (level: number): string => { const v = Math.round(level) * 17; return `rgb(${v},${v},${v})` }
const green = (level: number): string => `rgb(${Math.round((40 * level) / 15)},${17 * level},${Math.round((110 * level) / 15)})`

// ---------------------------------------------------------------- the radar picture: shapes → 288 x 288 pixels of 16 levels
const pic = document.createElement('canvas')
pic.width = 288; pic.height = 288
const pc = pic.getContext('2d', { willReadFrequently: true })!

function paintRadar(s: Scene): ImageData {
  const c = pc
  c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = '#000'; c.fillRect(0, 0, s.size, s.size)
  c.lineJoin = 'round'; c.lineCap = 'round'
  // the routes the vehicles in view are on, dim
  c.save(); c.beginPath(); c.arc(s.cx, s.cy, s.rPx, 0, 7); c.clip()
  c.strokeStyle = grey(4); c.lineWidth = 1.5
  for (const t of s.tracks) { c.beginPath(); t.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.stroke() }
  c.restore()
  // range rings, north mark, scale
  c.strokeStyle = grey(8); c.lineWidth = 1; c.beginPath(); c.arc(s.cx, s.cy, s.rPx, 0, 7); c.stroke()
  c.strokeStyle = grey(5); c.setLineDash([3, 5]); c.beginPath(); c.arc(s.cx, s.cy, s.rPx / 2, 0, 7); c.stroke(); c.setLineDash([])
  c.font = `600 11px ${MONO}`; c.textBaseline = 'middle'; c.textAlign = 'center'
  c.fillStyle = '#000'; c.fillRect(s.cx - 7, s.cy - s.rPx - 7, 14, 14); c.fillStyle = grey(11); c.fillText('N', s.cx, s.cy - s.rPx + 1)
  // the half-way ring carries its own range, so the scale is read where it applies
  const sw = c.measureText(s.scaleLabel).width + 6
  c.fillStyle = '#000'; c.fillRect(s.cx - sw / 2, s.cy + s.rPx / 2 - 7, sw, 14); c.fillStyle = grey(8); c.fillText(s.scaleLabel, s.cx, s.cy + s.rPx / 2 + 1)
  c.textAlign = 'right'; c.fillText('EST.', s.size - 2, s.size - 8)
  // the wearer
  c.strokeStyle = grey(15); c.lineWidth = 2; c.beginPath(); c.moveTo(s.cx - 5, s.cy); c.lineTo(s.cx + 5, s.cy); c.moveTo(s.cx, s.cy - 5); c.lineTo(s.cx, s.cy + 5); c.stroke()
  // the picked vehicle's next stop
  if (s.stopMark) { c.strokeStyle = grey(12); c.lineWidth = 1; c.strokeRect(Math.round(s.stopMark.x) - 3.5, Math.round(s.stopMark.y) - 3.5, 7, 7) }
  // the vehicles: far ones first, so the nearest is drawn on top
  for (const d of [...s.dots].reverse()) {
    const l = d.live ? 15 : 12
    c.fillStyle = grey(l); c.strokeStyle = grey(l); c.lineWidth = 1.6
    c.beginPath()
    if (d.glyph === 'square') c.rect(d.x - 3.5, d.y - 3.5, 7, 7)
    else if (d.glyph === 'diamond') { c.moveTo(d.x, d.y - 5); c.lineTo(d.x + 5, d.y); c.lineTo(d.x, d.y + 5); c.lineTo(d.x - 5, d.y); c.closePath() }
    else c.arc(d.x, d.y, d.glyph === 'ring' ? 4.2 : 3.8, 0, 7)
    if (d.glyph === 'ring' || !d.live) { c.fillStyle = '#000'; c.fill(); c.stroke() } else c.fill()
    if (d.glyph === 'ring' && d.live) { c.fillStyle = grey(15); c.beginPath(); c.arc(d.x, d.y, 1.4, 0, 7); c.fill() }
    if (d.picked) { c.strokeStyle = grey(15); c.lineWidth = 1.5; c.beginPath(); c.arc(d.x, d.y, 9, 0, 7); c.stroke() }
  }
  for (const d of s.dots) {
    if (!d.label) continue
    c.font = `600 11px ${MONO}`; c.textAlign = d.align; c.textBaseline = 'middle'
    const w = c.measureText(d.label).width
    c.fillStyle = '#000'; c.fillRect(d.align === 'left' ? d.lx - 1 : d.lx - w - 1, d.ly - 6, w + 2, 12)
    c.fillStyle = grey(d.picked ? 15 : 11); c.fillText(d.label, d.lx, d.ly)
  }
  // everything on the lens is one of 16 greens
  const img = c.getImageData(0, 0, s.size, s.size), p = img.data
  for (let i = 0; i < p.length; i += 4) { const L = Math.round(p[i + 1]! / 17); p[i] = Math.round((40 * L) / 15); p[i + 1] = 17 * L; p[i + 2] = Math.round((110 * L) / 15); p[i + 3] = 255 }
  return img
}

// ---------------------------------------------------------------- state
const data = new Map<string, Segment[]>()
const read = new Map<string, Segment[]>()      // two places stand on one answer: it is read once
for (const p of PLACES) { if (!read.has(p.file)) read.set(p.file, parseSegments(window.__RECORDED__?.[p.file])); data.set(p.id, read.get(p.file)!) }

let place: Recorded = PLACES[0]!
let segs: Segment[] = data.get(place.id)!
let state: State = tick(start(place), place, segs, place.answeredAt)
let playing = true
let speed = 1
let periodMs = 5000 // 0 = smooth
let lastWall = performance.now()

// what the lens shows now: the two halves as they last arrived, and the text as last refreshed
const lens = $<HTMLCanvasElement>('lens')
const lc = lens.getContext('2d')!
const half = { top: null as ImageData | null, bottom: null as ImageData | null, shownT: null as number | null }
let sending: { img: ImageData; t0: number; top: boolean; t: number } | null = null
let lastSend = -1e9
let wantPicture = true // an input or a place change asks for a picture at once
let shownPage: Page = page(state, place, segs)
let lastText = -1e9
let lastReadout = -1e9

function setPlace(p: Recorded): void {
  place = p; segs = data.get(p.id)!
  state = tick(start(p), p, segs, p.answeredAt)
  half.top = half.bottom = null; half.shownT = null; sending = null; wantPicture = true; lastText = -1e9
  for (const b of document.querySelectorAll<HTMLButtonElement>('#places button')) b.setAttribute('aria-pressed', String(b.dataset.id === p.id))
  const span = p.until - p.answeredAt
  $<HTMLInputElement>('scrub').max = String(span)
  $('looptext').textContent = `${p.note} The recording covers ${Math.round(span / 60)} minutes, then the replay starts over.`
  $('tablenote').textContent = `Every vehicle the recorded answer places inside the circle around ${p.name}, nearest first. The lens list joins vehicles of one line that head for the same stop.`
}

function input(i: Input): void { state = press(state, place, segs, i); wantPicture = true; lastText = -1e9 }

// ---------------------------------------------------------------- one frame
function frame(now: number): void {
  // real speed means the wall clock: a browser that draws few frames (a window in the background) must not slow the replay.
  // A gap of more than 5 s means the page was hidden: the replay waits there and does not jump.
  const gap = now - lastWall, dt = gap > 5000 ? 0 : gap; lastWall = now
  if (playing) {
    let t = state.t + (dt / 1000) * speed
    if (t >= place.until) { t = place.answeredAt; state = { ...start(place), view: 'radar' } }
    state = tick(state, place, segs, t)
  }
  const live = page(state, place, segs)
  if (now - lastText >= TEXT_MS) { shownPage = live; lastText = now; table(live) } else if (periodMs === 0) shownPage = live
  if (periodMs === 0) { const img = paintRadar(live.scene); half.top = half.bottom = img; half.shownT = state.t; sending = null }
  else {
    if (sending) {
      const age = now - sending.t0
      if (!sending.top && age >= HALF_MS) { half.top = sending.img; sending.top = true }
      if (age >= 2 * HALF_MS) { half.bottom = sending.img; half.shownT = sending.t; sending = null }
    }
    if (!sending && (wantPicture || now - lastSend >= periodMs)) { sending = { img: paintRadar(live.scene), t0: now, top: false, t: state.t }; lastSend = now; wantPicture = false }
  }
  draw(shownPage, now)
  requestAnimationFrame(frame)
}

function draw(p: Page, now: number): void {
  lc.fillStyle = '#000'; lc.fillRect(0, 0, LENS.W, LENS.H)
  if (half.top) lc.putImageData(half.top, 0, 0, 0, 0, 288, 144)
  if (half.bottom) lc.putImageData(half.bottom, 0, 0, 0, 144, 288, 144)
  lc.font = `19px ${MONO}`; lc.textBaseline = 'middle'; lc.textAlign = 'left'; lc.fillStyle = green(14)
  for (const b of p.texts) { lc.save(); lc.beginPath(); lc.rect(b.x, b.y, b.w, b.h); lc.clip(); lc.fillText(b.text, b.x, b.y + b.h / 2 + 1); lc.restore() }
  if ($<HTMLInputElement>('outline').checked) {
    lc.strokeStyle = 'rgba(227,169,75,.7)'; lc.lineWidth = 1; lc.setLineDash([4, 3])
    for (const b of [...p.images, ...p.texts]) lc.strokeRect(b.x + 0.5, b.y + 0.5, b.w - 1, b.h - 1)
    lc.setLineDash([])
  }
  if (now - lastReadout < 200) return
  lastReadout = now
  const clock = new Date(state.t * 1000).toLocaleTimeString('en-US', { timeZone: 'America/Los_Angeles', hour12: false })
  const behind = half.shownT === null ? null : Math.max(0, state.t - half.shownT) / speed
  const pictureLine = periodMs === 0 ? 'drawn every frame' : sending ? (sending.top ? 'lower half on its way' : 'upper half on its way') : `next picture in ${Math.max(0, (periodMs - (now - lastSend)) / 1000).toFixed(1)} s`
  $('readout').innerHTML = `<span>recorded clock <b>${clock}</b> Pacific</span><span>answer age <b>${Math.round(p.ageSec)} s</b></span><span>circle <b>${p.radiusM >= 1000 ? p.radiusM / 1000 + ' km' : p.radiusM + ' m'}</b>, <b>${p.placed.length}</b> inside</span>`
    + `<span>picture: <b>${pictureLine}</b></span><span class="${behind !== null && behind > 3 && periodMs ? 'late' : ''}">${behind === null ? 'radar: <b>no picture has arrived yet</b>' : `radar shows the world <b>${behind.toFixed(1)} s</b> ago`}</span>`
  const scrub = $<HTMLInputElement>('scrub'); if (document.activeElement !== scrub) scrub.value = String(Math.round(state.t - place.answeredAt))
}

function table(p: Page): void {
  const esc = (s: string) => s.replace(/[&<>]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[ch]!)
  const kind: Record<string, string> = { dot: 'bus', square: 'tram', ring: 'train', diamond: 'ferry' }
  $('rows').innerHTML = p.placed.slice(0, 14).map(v => {
    const late = Math.round(v.delaySec / 60)
    const timing = !v.live ? 'timetable only' : late >= 1 ? `${late} min late` : late <= -1 ? `${-late} min early` : 'on time'
    return `<tr class="${v === p.picked ? 'picked' : ''}"><td>${esc(v.name)}</td><td>${v.mode === 'FUNICULAR' ? 'cable car' : kind[glyphOf(v.mode)]}${v.below ? ', below' : ''}</td><td class="num">${fmtDist(v.d)}</td>`
      + `<td>${esc(v.state === 'at stop' ? 'waiting at ' + shortStop(v.from.name) : shortStop(v.to.name))}</td><td class="num">${fmtEta(v.etaSec)}</td><td>${timing}</td></tr>`
  }).join('') + (p.placed.length > 14 ? `<tr><td colspan="6" class="small">and ${p.placed.length - 14} more</td></tr>` : '')
}

// ---------------------------------------------------------------- controls
const places = $('places')
for (const p of PLACES) {
  const b = document.createElement('button'); b.textContent = p.name; b.dataset.id = p.id
  b.addEventListener('click', () => setPlace(p)); places.append(b)
}
for (const b of document.querySelectorAll<HTMLButtonElement>('button[data-in]')) b.addEventListener('click', () => input(b.dataset.in as Input))
$('play').addEventListener('click', () => { playing = !playing; $('play').textContent = playing ? 'Pause' : 'Play'; $('play').setAttribute('aria-pressed', String(!playing)) })
$<HTMLSelectElement>('speed').addEventListener('change', e => { speed = Number((e.target as HTMLSelectElement).value) })
$<HTMLSelectElement>('mode').addEventListener('change', e => { periodMs = Number((e.target as HTMLSelectElement).value); wantPicture = true })
$<HTMLInputElement>('scrub').addEventListener('input', e => {
  state = tick({ ...state, radius: null }, place, segs, place.answeredAt + Number((e.target as HTMLInputElement).value)); wantPicture = true; lastText = -1e9
})
$<HTMLInputElement>('true').addEventListener('change', e => lens.parentElement!.classList.toggle('true', (e.target as HTMLInputElement).checked))
// page only: click a dot to open it (the glasses have no pointer)
lens.addEventListener('click', e => {
  const r = lens.getBoundingClientRect(), x = ((e.clientX - r.left) / r.width) * LENS.W, y = ((e.clientY - r.top) / r.height) * LENS.H
  let best: { id: string; d: number } | null = null
  for (const d of page(state, place, segs).scene.dots) { const k = Math.hypot(d.x - x, d.y - y); if (k <= 14 && (!best || k < best.d)) best = { id: d.tripId, d: k } }
  if (best) { state = { ...state, pick: best.id, view: 'detail' }; wantPicture = true; lastText = -1e9 }
})

// the address can open the page in a given state: #place=geary-leavenworth&t=120&mode=0&paused&press=down,down,tap
const want = new URLSearchParams(location.hash.slice(1))
setPlace(PLACES.find(p => p.id === want.get('place')) ?? place)
if (want.has('t')) state = tick({ ...state, radius: null }, place, segs, place.answeredAt + Number(want.get('t')))
if (want.has('mode')) { periodMs = Number(want.get('mode')); $<HTMLSelectElement>('mode').value = String(periodMs) }
if (want.has('paused')) $('play').click()
for (const i of (want.get('press') ?? '').split(',').filter(Boolean)) input(i as Input)
requestAnimationFrame(frame)
