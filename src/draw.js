// Drawing on the picture. Everything drawn is a step of its own, a "mark", so that undo takes it away.

// ---- The marks themselves ----

const LINE = 1.25 // The height of a line of text, for the font size.
const fontOf = (size) => `600 ${size}px "Segoe UI", sans-serif`

function strokeLine(pen, points) {
  pen.lineCap = pen.lineJoin = 'round'
  pen.beginPath()
  pen.moveTo(points[0].x, points[0].y)
  // Through the middles, so that a quick stroke is round and not made of straight pieces.
  for (let i = 1; i < points.length - 1; i++) {
    pen.quadraticCurveTo(points[i].x, points[i].y, (points[i].x + points[i + 1].x) / 2, (points[i].y + points[i + 1].y) / 2)
  }
  const last = points[points.length - 1]
  pen.lineTo(last.x + (points.length === 1 ? 0.01 : 0), last.y)
  pen.stroke()
}

const SHAPES = {
  line: strokeLine,
  arrow(pen, [from, to], size) {
    const long = Math.hypot(to.x - from.x, to.y - from.y), head = Math.min(long, size * 4 + 4)
    const x = (to.x - from.x) / long, y = (to.y - from.y) / long
    const back = { x: to.x - x * head, y: to.y - y * head }
    if (long > head) strokeLine(pen, [from, { x: back.x + x * size / 2, y: back.y + y * size / 2 }])
    pen.beginPath()
    pen.moveTo(to.x, to.y)
    pen.lineTo(back.x - y * head / 2, back.y + x * head / 2)
    pen.lineTo(back.x + y * head / 2, back.y - x * head / 2)
    pen.fill()
  },
  rectangle(pen, [from, to]) {
    pen.strokeRect(Math.min(from.x, to.x), Math.min(from.y, to.y), Math.abs(to.x - from.x), Math.abs(to.y - from.y))
  },
  circle(pen, [from, to]) {
    pen.beginPath()
    pen.ellipse((from.x + to.x) / 2, (from.y + to.y) / 2, Math.abs(to.x - from.x) / 2, Math.abs(to.y - from.y) / 2, 0, 0, Math.PI * 2)
    pen.stroke()
  },
  // It points to where the drag started. Made for a drag down and to the right, and mirrored for the others.
  bubble(pen, [from, to]) {
    const w = Math.abs(to.x - from.x), h = Math.abs(to.y - from.y), top = h * 0.25, r = Math.min(w, h - top) * 0.25
    pen.lineJoin = 'round'
    pen.translate(from.x, from.y)
    pen.scale(to.x < from.x ? -1 : 1, to.y < from.y ? -1 : 1)
    pen.beginPath()
    pen.moveTo(0, 0)
    pen.lineTo(r + (w - 2 * r) * 0.35, top)
    pen.arcTo(w, top, w, h, r)
    pen.arcTo(w, h, 0, h, r)
    pen.arcTo(0, h, 0, top, r)
    pen.arcTo(0, top, w, top, r)
    pen.lineTo(r + (w - 2 * r) * 0.05, top)
    pen.closePath()
    pen.fillStyle = '#fff'
    pen.fill()
    pen.stroke()
  }
}

// Draws one mark. `under` is the picture without marks, which the eraser brings back.
function drawMark(pen, mark, under, w, h) {
  const { tool, color, size, points } = mark
  pen.save()
  pen.strokeStyle = pen.fillStyle = color
  pen.lineWidth = size
  if (tool === 'fill') {
    paintRows(pen, mark)
  } else if (tool === 'text') {
    pen.font = fontOf(size)
    pen.direction = mark.rtl ? 'rtl' : 'ltr'
    pen.textAlign = mark.rtl ? 'right' : 'left'
    const { fontBoundingBoxAscent: up, fontBoundingBoxDescent: down } = pen.measureText('x')
    mark.text.split('\n').forEach((line, n) => pen.fillText(line, mark.x, mark.y + size * LINE * (n + 0.5) + (up - down) / 2))
  } else if (tool === 'eraser') {
    const xs = points.map((p) => p.x), ys = points.map((p) => p.y)
    const least = (list) => Math.max(0, Math.floor(list.reduce((a, b) => Math.min(a, b)) - size)), most = (list, end) => Math.min(end, Math.ceil(list.reduce((a, b) => Math.max(a, b)) + size))
    const x = least(xs), y = least(ys), partW = most(xs, w) - x, partH = most(ys, h) - y
    if (partW > 0 && partH > 0) {
      const part = Object.assign(document.createElement('canvas'), { width: partW, height: partH })
      const inner = part.getContext('2d')
      inner.drawImage(under, -x, -y, w, h)
      inner.globalCompositeOperation = 'destination-in'
      inner.translate(-x, -y)
      inner.lineWidth = size
      strokeLine(inner, points)
      pen.globalCompositeOperation = 'destination-out'
      strokeLine(pen, points)
      pen.globalCompositeOperation = 'lighter'
      pen.drawImage(part, x, y)
      part.width = 0
    }
  } else {
    if (tool === 'marker') pen.globalAlpha = 0.45
    ;(SHAPES[tool] ?? strokeLine)(pen, points, size)
  }
  pen.restore()
}

// Finds everything of about the same color that hangs together with a dot, as rows: y, first x, last x.
function findRows(dots, w, h, startX, startY) {
  const at = (startY * w + startX) * 4, wanted = [0, 1, 2, 3].map((n) => dots[at + n])
  const same = (n) => {
    const i = n * 4
    return Math.abs(dots[i] - wanted[0]) <= 32 && Math.abs(dots[i + 1] - wanted[1]) <= 32 && Math.abs(dots[i + 2] - wanted[2]) <= 32 && Math.abs(dots[i + 3] - wanted[3]) <= 32
  }
  const done = new Uint8Array(w * h), rows = [], list = [startY * w + startX]
  while (list.length) {
    const n = list.pop()
    if (done[n]) continue
    const y = Math.floor(n / w), begin = y * w, end = begin + w - 1
    let from = n, to = n
    while (from > begin && !done[from - 1] && same(from - 1)) from--
    while (to < end && !done[to + 1] && same(to + 1)) to++
    done.fill(1, from, to + 1)
    rows.push(y, from - begin, to - begin)
    for (const next of [y > 0 ? -w : 0, y < h - 1 ? w : 0]) {
      if (!next) continue
      let inside = false
      for (let i = from + next; i <= to + next; i++) {
        const fits = !done[i] && same(i)
        if (fits && !inside) list.push(i)
        inside = fits
      }
    }
  }
  return Int32Array.from(rows)
}

function paintRows(pen, { rows, color }) {
  const [red, green, blue] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16))
  const value = (255 << 24 | blue << 16 | green << 8 | red) >>> 0
  let left = Infinity, right = 0, top = Infinity, bottom = 0
  for (let i = 0; i < rows.length; i += 3) {
    top = Math.min(top, rows[i])
    bottom = Math.max(bottom, rows[i])
    left = Math.min(left, rows[i + 1])
    right = Math.max(right, rows[i + 2])
  }
  const w = right - left + 1, h = bottom - top + 1
  const part = pen.getImageData(left, top, w, h), dots = new Uint32Array(part.data.buffer)
  for (let i = 0; i < rows.length; i += 3) {
    const begin = (rows[i] - top) * w - left
    dots.fill(value, begin + rows[i + 1], begin + rows[i + 2] + 1)
  }
  pen.putImageData(part, left, top)
}

// ---- The tools ----

let tool = 'pencil'
let drawing = null // The mark being drawn right now.
let typing = null // Where the text being typed stands.
let drawWaiting = false
const looks = { color: '#e02020', markerColor: '#ffe600', pencil: 4, marker: 24, text: 40, eraser: 30, shape: 5 }
const colorName = () => (tool === 'marker' ? 'markerColor' : 'color')
const sizeName = () => (tool in SHAPES ? 'shape' : tool)
// The sizes go with the picture, so that a line looks the same on a small and on a large one.
const sizeNow = () => Math.max(1, looks[sizeName()] * Math.max(width(), height()) / 1000)

const HINTS = {
  text: 'Click where the text should start.',
  eraser: 'This erases what you drew, not the picture.',
  bubble: 'Start where the bubble should point, and drag.',
  picker: 'Click on a color in the picture.'
}

function chooseTool(name) {
  endText()
  tool = name
  note(HINTS[tool] ?? '')
  showLooks()
}

function showLooks() {
  for (const button of $('drawTools').children) button.ariaPressed = button.dataset.tool === tool
  $('drawColor').value = looks[colorName()]
  $('drawColor').disabled = tool === 'eraser'
  $('drawSize').disabled = !(sizeName() in looks)
  if (!$('drawSize').disabled) $('drawSize').value = looks[sizeName()]
  $('sheet').dataset.tool = tool
}

function pickColor({ x, y }) {
  const canvas = Object.assign(document.createElement('canvas'), { width: 1, height: 1 })
  const pen = canvas.getContext('2d')
  pen.drawImage(edited ?? $('picture'), -Math.min(width() - 1, Math.floor(x)), -Math.min(height() - 1, Math.floor(y)), width(), height())
  const [red, green, blue, seen] = pen.getImageData(0, 0, 1, 1).data
  if (!seen) return note('There is no color here.', true)
  looks.color = `#${[red, green, blue].map((n) => n.toString(16).padStart(2, '0')).join('')}`
  chooseTool('pencil')
}

function fillAt({ x, y }) {
  const w = width(), h = height()
  const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h })
  try {
    const pen = canvas.getContext('2d', { willReadFrequently: true })
    pen.drawImage(edited ?? $('picture'), 0, 0, w, h)
    const rows = findRows(pen.getImageData(0, 0, w, h).data, w, h, Math.min(w - 1, Math.floor(x)), Math.min(h - 1, Math.floor(y)))
    add({ type: 'mark', tool, color: looks.color, rows })
  } catch {
    note('This picture is too large to fill.', true)
  }
  canvas.width = 0
}

// While drawing, the mark is shown on a canvas over the part of the picture that is in the window.
function startLive() {
  const sheet = $('sheet').getBoundingClientRect(), stage = $('stage').getBoundingClientRect()
  const left = Math.max(sheet.left, stage.left), top = Math.max(sheet.top, stage.top)
  const w = Math.min(sheet.right, stage.right) - left, h = Math.min(sheet.bottom, stage.bottom) - top
  const live = $('live')
  live.hidden = false
  live.width = Math.ceil(w * devicePixelRatio)
  live.height = Math.ceil(h * devicePixelRatio)
  Object.assign(live.style, { left: `${left - sheet.left}px`, top: `${top - sheet.top}px`, width: `${live.width / devicePixelRatio}px`, height: `${live.height / devicePixelRatio}px` })
  const scale = sheet.width / width() * devicePixelRatio
  live.getContext('2d').setTransform(scale, 0, 0, scale, (sheet.left - left) * devicePixelRatio, (sheet.top - top) * devicePixelRatio)
}

function showLive() {
  drawWaiting = false
  if (!drawing) return
  const pen = $('live').getContext('2d')
  pen.save()
  pen.resetTransform()
  pen.clearRect(0, 0, $('live').width, $('live').height)
  pen.restore()
  if (tool === 'eraser') {
    pen.save()
    pen.lineWidth = drawing.size
    strokeLine(pen, drawing.points)
    pen.globalCompositeOperation = 'source-in'
    pen.drawImage(base, 0, 0, width(), height())
    pen.restore()
  } else if (!(tool in SHAPES) || drawing.points.length > 1) drawMark(pen, drawing)
}

function stopLive() {
  drawing = null
  $('live').width = $('live').height = 0
  $('live').hidden = true // Or it would make the stage larger than the picture.
}

// Unlike pointAt, a line may leave the picture and come back.
function drawPoint(e) {
  const r = $('sheet').getBoundingClientRect()
  return { x: (e.clientX - r.left) / r.width * width(), y: (e.clientY - r.top) / r.height * height() }
}

// With Shift, a line is level, upright or halfway, and a shape is as wide as it is high.
function evenly(from, to) {
  const x = to.x - from.x, y = to.y - from.y
  if (tool === 'line' || tool === 'arrow') {
    const long = Math.hypot(x, y), angle = Math.round(Math.atan2(y, x) / (Math.PI / 4)) * (Math.PI / 4)
    return { x: from.x + Math.cos(angle) * long, y: from.y + Math.sin(angle) * long }
  }
  const side = Math.max(Math.abs(x), Math.abs(y))
  return { x: from.x + (x < 0 ? -side : side), y: from.y + (y < 0 ? -side : side) }
}

$('sheet').addEventListener('pointerdown', (e) => {
  if (mode !== 'draw' || e.button !== 0 || drawing || typing || ['text', 'fill', 'picker'].includes(tool)) return
  if (tool === 'eraser' && !base) return note('There is no drawing to erase.', true)
  $('sheet').setPointerCapture(e.pointerId)
  drawing = { type: 'mark', tool, color: looks[colorName()], size: sizeNow(), points: [drawPoint(e)] }
  startLive()
  showLive()
})

$('sheet').addEventListener('pointermove', (e) => {
  if (!drawing) return
  if (tool in SHAPES) {
    const to = drawPoint(e)
    drawing.points[1] = e.shiftKey ? evenly(drawing.points[0], to) : to
  } else {
    const all = e.getCoalescedEvents()
    drawing.points.push(...(all.length ? all : [e]).map(drawPoint))
  }
  if (!drawWaiting) requestAnimationFrame(showLive)
  drawWaiting = true
})

$('sheet').addEventListener('pointerup', () => {
  if (!drawing) return
  const mark = drawing, [from, to] = mark.points
  stopLive()
  // A click without a drag is not a shape.
  if (tool in SHAPES && !(to && Math.hypot(to.x - from.x, to.y - from.y) > 3 * width() / $('sheet').clientWidth)) return
  add(mark)
})
$('sheet').addEventListener('pointercancel', stopLive)

$('sheet').addEventListener('click', (e) => {
  if (mode !== 'draw' || e.target === $('typed')) return
  if (typing) endText()
  else if (tool === 'text') startText(pointAt(e))
  else if (tool === 'fill') fillAt(pointAt(e))
  else if (tool === 'picker') pickColor(pointAt(e))
})

// ---- Text ----

// Arabic starts on the right. Before the first letter, the language of the app decides.
function isRtl(text) {
  const first = text.match(/\p{L}/u)
  return first ? /[\u0590-\u08FF\uFB1D-\uFEFC]/.test(first[0]) : language === 'ar'
}

function startText(place) {
  typing = place
  // The middle of the first line goes where the click was.
  typing.y -= sizeNow() * LINE / 2
  $('typed').value = ''
  $('typed').hidden = false
  placeText()
  $('typed').focus({ preventScroll: true })
}

function placeText() {
  if (!typing) return
  const { style } = $('typed'), rtl = isRtl($('typed').value), scale = $('sheet').clientWidth / width()
  $('typed').dir = rtl ? 'rtl' : 'ltr'
  style.left = rtl ? 'auto' : `${typing.x / width() * 100}%`
  style.right = rtl ? `${(1 - typing.x / width()) * 100}%` : 'auto'
  style.top = `${typing.y / height() * 100}%`
  style.font = fontOf(sizeNow() * scale)
  style.lineHeight = LINE
  style.color = looks.color
}

function dropText() {
  typing = null
  $('typed').hidden = true
}

function endText() {
  if (!typing) return
  const { x, y } = typing, text = $('typed').value.trimEnd()
  const mark = { type: 'mark', tool: 'text', color: looks.color, size: sizeNow(), text, rtl: isRtl(text), x, y }
  dropText()
  if (text.trim()) add(mark)
}

$('typed').addEventListener('input', placeText)
$('typed').addEventListener('keydown', (e) => {
  // Enter is a new line here, and Escape leaves only the text.
  if (e.key === 'Enter' || e.key === 'Escape') e.stopPropagation()
  if (e.key === 'Escape') dropText()
})

// ---- Buttons ----

$('drawBtn').addEventListener('click', () => { enter('draw'); if (mode === 'draw') chooseTool(tool) })
$('drawTools').addEventListener('click', (e) => { if (e.target.dataset.tool) chooseTool(e.target.dataset.tool) })
$('drawColor').addEventListener('input', () => { looks[colorName()] = $('drawColor').value; placeText() })
$('drawSize').addEventListener('input', () => { looks[sizeName()] = Number($('drawSize').value); placeText() })
