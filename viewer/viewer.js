// Draws the mirrored glasses screen on a canvas.
//
// Layout follows the firmware, measured against the official simulator:
// 27px lines with a 16px cap height and the baseline 22px down, list items
// 40px tall with 12px side padding, centred vertically in the list. Line
// breaks and text widths come from @evenrealities/pretext, which uses the
// firmware font's real glyph widths, so text wraps exactly where it does on
// the glasses even though the browser draws it with a different font.
import { getTextWidth } from '/vendor/pretext.js'

const W = 576
const H = 288
const LINE = 27
const BASELINE = 22
const CAP_HEIGHT = 16
const ITEM = 40
const ITEM_PAD = 12
const DIM_ITEM = 131 / 255 // unselected list items render at about half brightness
const GREEN = '60, 250, 68'
const FAMILY = '"Segoe UI", system-ui, -apple-system, sans-serif'

const $ = id => document.getElementById(id)
const canvas = $('stage')
const ctx = canvas.getContext('2d')
const frame = $('frame')

// Pick the browser font size whose capital letters are as tall as the firmware's.
const FONT_SIZE = (() => {
  ctx.font = `100px ${FAMILY}`
  const cap = ctx.measureText('H').actualBoundingBoxAscent || 70
  return (CAP_HEIGHT * 100) / cap
})()

// ---------- toolbar ----------

const prefs = load()
function load() {
  try {
    return JSON.parse(localStorage.getItem('glasses-mirror') ?? '{}')
  } catch {
    return {}
  }
}
function save() {
  try {
    localStorage.setItem('glasses-mirror', JSON.stringify(prefs))
  } catch {
    // private window: preferences just don't stick
  }
}

function toggle(name, button, fallback) {
  const on = prefs[name] ?? fallback
  document.body.classList.toggle(name, on)
  button.setAttribute('aria-pressed', String(on))
  button.onclick = () => {
    prefs[name] = !(prefs[name] ?? fallback)
    save()
    toggle(name, button, fallback)
  }
}
toggle('gestures', $('btn-gestures'), true)
toggle('glow', $('btn-glow'), false)

$('btn-present').onclick = present
function present() {
  if (document.fullscreenElement) document.exitFullscreen()
  else document.documentElement.requestFullscreen?.()
}
document.addEventListener('fullscreenchange', () =>
  document.body.classList.toggle('presenting', Boolean(document.fullscreenElement)),
)
document.addEventListener('keydown', e => {
  if (e.key === 'f' || e.key === 'F') present()
  if (e.key === 'g' || e.key === 'G') $('btn-gestures').click()
  if (e.key === 'l' || e.key === 'L') $('btn-glow').click()
})

// ---------- fit the 576×288 screen to the window ----------

let scale = 1
function fit() {
  const main = frame.parentElement
  scale = Math.max(0.25, Math.min((main.clientWidth - 32) / W, (main.clientHeight - 32) / H))
  frame.style.width = `${W * scale}px`
  frame.style.height = `${H * scale}px`
  const k = scale * (window.devicePixelRatio || 1)
  canvas.width = Math.round(W * k)
  canvas.height = Math.round(H * k)
  draw()
}
new ResizeObserver(fit).observe(document.querySelector('main'))

// ---------- connection ----------

let state = null

function connect() {
  const ws = new WebSocket(`ws://${location.host}/view`)
  ws.onmessage = e => {
    let msg
    try {
      msg = JSON.parse(e.data)
    } catch {
      return
    }
    if (msg.t === 'status') showStatus(msg)
    else if (msg.t === 'snapshot') {
      state = msg.state
      draw()
    } else if (msg.t === 'event') showEvent(msg)
  }
  ws.onopen = () => setStatus(false, 'Relay connected, waiting for the app…')
  ws.onclose = () => {
    setStatus(false, 'Relay offline, retrying…')
    setTimeout(connect, 1500)
  }
}
connect()

function setStatus(on, text) {
  $('dot').classList.toggle('on', on)
  $('status').textContent = text
}

function showStatus({ appConnected, app }) {
  $('app').textContent = app ?? ''
  setStatus(appConnected, appConnected ? 'Live' : 'App not connected')
  document.body.classList.toggle('stale', !appConnected && state != null)
}

// ---------- gestures ----------

const EVENT_LABELS = {
  click: '● Tap',
  up: '▲ Swipe up',
  down: '▼ Swipe down',
  double_click: '●● Double-tap',
  exit_prompt: 'Exit?',
  exit: 'App closed',
}
let toastTimer
function showEvent({ name, item }) {
  const label = EVENT_LABELS[name]
  if (!label) return
  const toast = $('toast')
  toast.textContent = item && name === 'click' ? `${label}: ${item}` : label
  toast.classList.add('show')
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => toast.classList.remove('show'), 900)
}

// ---------- drawing ----------

function green(alpha = 1) {
  return `rgba(${GREEN}, ${alpha})`
}

function draw() {
  const k = canvas.width / W
  ctx.setTransform(k, 0, 0, k, 0, 0)
  ctx.clearRect(0, 0, W, H)
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, W, H)
  ctx.font = `${FONT_SIZE}px ${FAMILY}`
  ctx.textBaseline = 'alphabetic'

  if (!state || state.closed || state.boxes.length === 0) {
    ctx.fillStyle = green(0.55)
    ctx.textAlign = 'center'
    ctx.fillText(state?.closed ? 'App closed' : 'Waiting for the glasses app…', W / 2, H / 2 + 6)
    ctx.textAlign = 'left'
    return
  }

  for (const box of state.boxes) {
    if (box.kind === 'image') drawImage(box)
    else {
      if (box.borderWidth > 0) drawBorder(box)
      if (box.kind === 'text') drawText(box)
      else drawList(box)
    }
  }
}

function drawBorder(box) {
  const bw = box.borderWidth
  ctx.strokeStyle = green(Math.max(0, Math.min(15, box.borderColor)) / 15)
  ctx.lineWidth = bw
  ctx.beginPath()
  ctx.roundRect(box.x + bw / 2, box.y + bw / 2, box.w - bw, box.h - bw, box.borderRadius)
  ctx.stroke()
}

function content(box) {
  const inset = box.borderWidth + box.padding
  return { x: box.x + inset, y: box.y + inset, w: box.w - 2 * inset, h: box.h - 2 * inset }
}

function clip(r) {
  ctx.save()
  ctx.beginPath()
  ctx.rect(r.x, r.y, r.w, r.h)
  ctx.clip()
}

// Draws one line in the browser font, squeezed or stretched to the firmware width.
function text(str, x, lineTop, alpha = 1) {
  if (!str) return
  const target = getTextWidth(str)
  const actual = ctx.measureText(str).width
  ctx.save()
  ctx.translate(x, lineTop + BASELINE)
  if (target > 0 && actual > 0) ctx.scale(target / actual, 1)
  ctx.fillStyle = green(alpha)
  ctx.fillText(str, 0, 0)
  ctx.restore()
}

function drawText(box) {
  const r = content(box)
  if (r.w <= 0 || r.h <= 0) return
  const lines = wrap(box.content ?? '', r.w)
  clip(r)
  lines.forEach((l, i) => text(l, r.x, r.y + i * LINE))
  ctx.restore()
  // The glasses scroll text that overflows; the mirror shows the top and a scrollbar hint.
  const total = lines.length * LINE
  if (total > r.h) {
    ctx.fillStyle = green(0.55)
    ctx.fillRect(box.x + box.w - box.borderWidth - 4, r.y, 3, Math.max(12, (r.h * r.h) / total))
  }
}

function drawList(box) {
  const r = content(box)
  const items = box.items ?? []
  if (r.w <= 0 || r.h <= 0 || items.length === 0) return
  const selected = Math.max(0, Math.min(box.selected ?? 0, items.length - 1))
  const total = items.length * ITEM
  // Short lists are centred vertically; long ones scroll to keep the selection in view.
  let top = r.y + Math.max(0, Math.floor((r.h - total) / 2))
  if (total > r.h) {
    const visible = Math.max(1, Math.floor(r.h / ITEM))
    const first = Math.max(0, Math.min(selected - visible + 1, items.length - visible))
    top = r.y - first * ITEM
  }
  clip(r)
  items.forEach((name, i) => {
    const y = top + i * ITEM
    if (y + ITEM < r.y || y > r.y + r.h) return
    const maxText = (box.itemWidth > 0 ? Math.min(box.itemWidth, r.w) : r.w) - 2 * ITEM_PAD - 2
    const label = truncate(name, maxText)
    // itemWidth 0 means "fit the text": the selection border hugs the label.
    const width = box.itemWidth > 0 ? Math.min(box.itemWidth, r.w) : getTextWidth(label) + 2 * ITEM_PAD + 2
    const isSelected = i === selected
    if (isSelected && box.selectBorder) {
      ctx.strokeStyle = green(1)
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.roundRect(r.x + 0.5, y + 0.5, width - 1, ITEM - 1, 6)
      ctx.stroke()
    }
    text(label, r.x + 1 + ITEM_PAD, y + (ITEM - LINE) / 2, isSelected || !box.selectBorder ? 1 : DIM_ITEM)
  })
  ctx.restore()
}

// Greedy word wrap with firmware glyph widths, breaking long words by character.
function wrap(str, maxW) {
  const out = []
  for (const para of String(str).split('\n')) {
    let current = ''
    for (const token of para.match(/\S+\s*|\s+/g) ?? []) {
      const candidate = current + token
      if (getTextWidth(candidate.trimEnd()) <= maxW) {
        current = candidate
        continue
      }
      if (current.trim()) out.push(current.trimEnd())
      current = ''
      let rest = Array.from(token)
      while (getTextWidth(rest.join('').trimEnd()) > maxW && rest.length > 1) {
        let n = 1
        while (n < rest.length && getTextWidth(rest.slice(0, n + 1).join('')) <= maxW) n++
        out.push(rest.slice(0, n).join(''))
        rest = rest.slice(n)
      }
      current = rest.join('')
    }
    out.push(current.trimEnd())
  }
  return out
}

function truncate(str, maxW) {
  if (getTextWidth(str) <= maxW) return str
  const chars = Array.from(str)
  while (chars.length && getTextWidth(chars.join('') + '...') > maxW) chars.pop()
  return chars.join('') + '...'
}

// ---------- images ----------

const imageCache = new Map() // base64 -> canvas, so resent snapshots don't re-decode
const pending = new Set()

function drawImage(box) {
  if (!box.image) return
  const ready = imageCache.get(box.image)
  if (ready) {
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(ready, box.x, box.y, box.w, box.h)
    return
  }
  if (pending.has(box.image)) return
  pending.add(box.image)
  decodeImage(box.image, box.w, box.h)
    .then(img => {
      if (!img) return
      if (imageCache.size > 32) imageCache.clear()
      imageCache.set(box.image, img)
      draw()
    })
    .catch(err => console.warn('image decode failed', err))
    .finally(() => pending.delete(box.image))
}

// How bright an image pixel is drawn, measured from a grey ramp in the simulator:
// greys are bucketed in steps of 8 (out of 255) on a steep curve, and anything
// from 72 up (about 28% grey) is full brightness. So mid-greys and gradients
// come out as solid bright areas; only the darkest greys give dimmer shades.
const IMAGE_LEVELS = [0, 96, 131, 157, 179, 197, 214, 230, 244, 255]
function greyToLit(grey) {
  return IMAGE_LEVELS[Math.min(IMAGE_LEVELS.length - 1, Math.floor(grey / 8))] / 255
}

async function decodeImage(b64, w, h) {
  const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0))
  const out = new ImageData(w, h)
  const put = (i, level) => {
    // Grey level -> green lit pixel; dark pixels stay black like the lens.
    out.data[i * 4] = 60
    out.data[i * 4 + 1] = 250
    out.data[i * 4 + 2] = 68
    out.data[i * 4 + 3] = Math.round(level * 255)
  }

  if (isEncodedImage(bytes)) {
    const bitmap = await createImageBitmap(new Blob([bytes]))
    const c = new OffscreenCanvas(w, h)
    const g = c.getContext('2d')
    g.drawImage(bitmap, 0, 0, w, h)
    const src = g.getImageData(0, 0, w, h).data
    for (let i = 0; i < w * h; i++) {
      const lum = (0.299 * src[i * 4] + 0.587 * src[i * 4 + 1] + 0.114 * src[i * 4 + 2]) / 255
      put(i, greyToLit(lum * 255 * (src[i * 4 + 3] / 255)))
    }
  } else {
    // Raw pixels: one byte per pixel (0–15 or 0–255), or two 4-bit pixels per byte.
    const n = w * h
    if (bytes.length >= n) {
      let max = 0
      for (let i = 0; i < n; i++) max = Math.max(max, bytes[i])
      const range = max <= 15 ? 15 : 255
      for (let i = 0; i < n; i++) put(i, range === 255 ? greyToLit(bytes[i]) : bytes[i] / range)
    } else if (bytes.length >= Math.ceil(n / 2)) {
      for (let i = 0; i < n; i++) {
        const b = bytes[i >> 1]
        put(i, (i & 1 ? b & 0x0f : b >> 4) / 15)
      }
    } else {
      return null
    }
  }
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  c.getContext('2d').putImageData(out, 0, 0)
  return c
}

function isEncodedImage(b) {
  return (
    (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) || // PNG
    (b[0] === 0xff && b[1] === 0xd8) || // JPEG
    (b[0] === 0x42 && b[1] === 0x4d) || // BMP
    (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) // GIF
  )
}
