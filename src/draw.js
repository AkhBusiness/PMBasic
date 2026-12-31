// Drawing on the picture. Everything drawn is a step of its own, a "mark", so that undo takes it away.

// ---- The marks themselves ----

const LINE = 1.25 // The height of a line of text, for the font size.
const fontOf = (size, { font = 'Segoe UI', bold = true, italic } = {}) => `${italic ? 'italic ' : ''}${bold ? 600 : 400} ${size}px "${font}", "Segoe UI", sans-serif`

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
  // First a straight line, and then bent by one or two more drags.
  curve(pen, [from, to, one = from, two = one]) {
    pen.lineCap = 'round'
    pen.beginPath()
    pen.moveTo(from.x, from.y)
    pen.bezierCurveTo(one.x, one.y, two.x, two.y, to.x, to.y)
    pen.stroke()
  },
  // It points to where the drag started. Made for a drag down and to the right, and mirrored for the others.
  bubble(pen, [from, to], size, { fill = '#ffffff', outline }) {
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
    pen.fillStyle = fill
    pen.fill()
    if (outline !== false) pen.stroke()
  }
}

for (const name of ['rectangle', 'circle', 'round', 'polygon', ...Object.keys(PATHS)]) {
  SHAPES[name] = (pen, points, size, { fill, outline }) => {
    const path = closedShape(name, points)
    if (fill) {
      pen.fillStyle = fill
      pen.fill(path)
    }
    if (outline === false) return
    if (!['rectangle'].includes(name)) pen.lineJoin = 'round'
    pen.stroke(path)
  }
}

// Draws one mark. `under` is the picture without marks, which the eraser brings back.
function drawMark(pen, mark, under, w, h) {
  const { tool, color, size, points, alpha = 1 } = mark
  pen.save()
  pen.globalAlpha = alpha
  pen.strokeStyle = pen.fillStyle = color
  pen.lineWidth = size
  if (tool === 'fill') {
    paintRows(pen, mark)
  } else if (tool === 'text') {
    pen.font = fontOf(size, mark)
    pen.direction = mark.rtl ? 'rtl' : 'ltr'
    const { fontBoundingBoxAscent: up, fontBoundingBoxDescent: down } = pen.measureText('x'), lines = mark.text.split('\n')
    const wide = Math.max(...lines.map((line) => pen.measureText(line).width)), left = mark.rtl ? mark.x - wide : mark.x
    const align = pen.textAlign = mark.align ?? (mark.rtl ? 'right' : 'left'), x = { left, center: left + wide / 2, right: left + wide }[align]
    if (mark.backing) {
      pen.fillStyle = mark.backing
      pen.fillRect(left - size * 0.1, mark.y, wide + size * 0.2, size * LINE * lines.length)
      pen.fillStyle = color
    }
    lines.forEach((line, n) => {
      const y = mark.y + size * LINE * (n + 0.5) + (up - down) / 2, long = mark.underline ? pen.measureText(line).width : 0
      pen.fillText(line, x, y)
      if (long) pen.fillRect({ left: x, center: x - long / 2, right: x - long }[align], y + size * 0.1, long, Math.max(1, size * 0.06))
    })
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
    if (tool === 'marker') pen.globalAlpha = 0.45 * alpha
    if (BRUSHES[tool]) onLayer(pen, points, size, alpha, (layer) => { layer.lineCap = 'round'; BRUSHES[tool](layer, points, size, mark.seed) })
    else (SHAPES[tool] ?? strokeLine)(pen, points, size, mark)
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

function paintRows(pen, { rows, color, alpha = 1 }) {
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
  const part = alpha < 1 ? new ImageData(w, h) : pen.getImageData(left, top, w, h), dots = new Uint32Array(part.data.buffer)
  for (let i = 0; i < rows.length; i += 3) {
    const begin = (rows[i] - top) * w - left
    dots.fill(value, begin + rows[i + 1], begin + rows[i + 2] + 1)
  }
  if (alpha === 1) return pen.putImageData(part, left, top)
  const layer = Object.assign(document.createElement('canvas'), { width: w, height: h })
  layer.getContext('2d').putImageData(part, 0, 0)
  pen.globalAlpha = alpha
  pen.drawImage(layer, left, top)
  layer.width = 0
}

// ---- The tools ----

let tool = 'pencil'
let drawing = null // The mark being drawn right now.
let typing = null // Where the text being typed stands.
let drawWaiting = false
const looks = { color: '#e02020', color2: '#ffffff', markerColor: '#ffe600', pencil: 4, marker: 24, text: 40, eraser: 30, rubber: 30, shape: 5, brush: 12, flat: 16, flatpen: 16, spray: 50, oil: 34, crayon: 20, graphite: 10, water: 40, alpha: 100, line: true, inside: false, font: 'Segoe UI', bold: true, italic: false, underline: false, backing: false, align: null }
let slot = 1 // The color that the palette changes.
let held = false // While a button is pressed for a shape that takes several.
let lastBrush = 'brush'
const styleOf = () => ({ font: looks.font, bold: looks.bold, italic: looks.italic, underline: looks.underline, align: looks.align, backing: looks.backing ? looks.color2 : null })
const isBrush = (name) => name === 'brush' || name === 'marker' || name in BRUSHES
const colorName = () => (tool === 'marker' ? 'markerColor' : 'color')
const sizeName = () => (tool in SHAPES ? 'shape' : tool)
// The sizes go with the picture, so that a line looks the same on a small and on a large one.
const sizeNow = () => Math.max(1, looks[sizeName()] * Math.max(width(), height()) / 1000)

const HINTS = {
  text: 'Click where the text should start.',
  curve: 'Drag a line, and then drag it twice to bend it.',
  polygon: 'Click on each corner, and on the first one again to finish.',
  zoom: 'Click to zoom in, and right-click to zoom out.',
  eraser: 'This erases what you drew, not the picture.',
  bubble: 'Start where the bubble should point, and drag.',
  picker: 'Click on a color in the picture.'
}

function chooseTool(name) {
  endText()
  endShape()
  enter('draw')
  if (mode !== 'draw') return
  tool = name
  if (isBrush(name)) lastBrush = name
  note(HINTS[tool] ?? '')
  showTools()
}

function showLooks() {
  const now = mode === 'draw' ? tool : null
  for (const button of document.querySelectorAll('button[data-tool]')) button.ariaPressed = button.dataset.tool === now
  $('brushBtn').ariaPressed = isBrush(now)
  $('drawColor').value = slot === 2 ? looks.color2 : looks[colorName()]
  $('colorOne').style.setProperty('--color', looks[colorName()])
  $('colorTwo').style.setProperty('--color', looks.color2)
  $('colorOne').ariaPressed = slot === 1
  $('colorTwo').ariaPressed = slot === 2
  $('lineBtn').ariaPressed = looks.line
  $('insideBtn').ariaPressed = looks.inside
  for (const button of document.querySelectorAll('[data-style]')) button.ariaPressed = looks[button.dataset.style]
  for (const button of document.querySelectorAll('[data-align]')) button.ariaPressed = button.dataset.align === looks.align
  $('textFont').value = looks.font
  $('drawAlpha').value = looks.alpha
  $('drawAlpha').disabled = !now || ['picker', 'zoom', 'eraser'].includes(now)
  $('drawSize').disabled = !now || !(sizeName() in looks)
  if (sizeName() in looks) $('drawSize').value = looks[sizeName()]
  $('sheet').dataset.tool = tool
}

function pickColor({ x, y }, second) {
  const canvas = Object.assign(document.createElement('canvas'), { width: 1, height: 1 })
  const pen = canvas.getContext('2d')
  pen.drawImage(edited ?? $('picture'), -Math.min(width() - 1, Math.floor(x)), -Math.min(height() - 1, Math.floor(y)), width(), height())
  const [red, green, blue, seen] = pen.getImageData(0, 0, 1, 1).data
  if (!seen) return note('There is no color here.', true)
  looks[second ? 'color2' : 'color'] = `#${[red, green, blue].map((n) => n.toString(16).padStart(2, '0')).join('')}`
  chooseTool('pencil')
}

function fillAt({ x, y }, second) {
  const w = width(), h = height()
  const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h })
  try {
    const pen = canvas.getContext('2d', { willReadFrequently: true })
    pen.drawImage(edited ?? $('picture'), 0, 0, w, h)
    const rows = findRows(pen.getImageData(0, 0, w, h).data, w, h, Math.min(w - 1, Math.floor(x)), Math.min(h - 1, Math.floor(y)))
    add({ type: 'mark', tool, color: second ? looks.color2 : looks.color, alpha: looks.alpha / 100, rows })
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
  held = false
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
  if (mode !== 'draw' || (e.button !== 0 && e.button !== 2) || held || typing || ['text', 'fill', 'picker', 'zoom'].includes(tool)) return
  if (drawing) {
    // The next bend of a curve, or the next corner of a polygon.
    if (e.button !== 0) return endShape()
    $('sheet').setPointerCapture(e.pointerId)
    held = true
    if (tool === 'polygon') drawing.points.push(drawPoint(e))
    else bend(drawPoint(e))
    return showLive()
  }
  if (tool === 'eraser' && !base) return note('There is no drawing to erase.', true)
  $('sheet').setPointerCapture(e.pointerId)
  const second = e.button === 2, colors = [looks[colorName()], looks.color2]
  if (second) colors.reverse()
  // Like in Paint, the eraser paints with color 2, and with the right button nothing is different.
  drawing = { type: 'mark', tool, color: tool === 'rubber' ? looks.color2 : colors[0], size: sizeNow(), alpha: tool === 'eraser' ? 1 : looks.alpha / 100, points: [drawPoint(e)] }
  if (tool in BRUSHES) drawing.seed = Math.floor(Math.random() * 1e9)
  if (tool in SHAPES) {
    if (looks.inside) drawing.fill = colors[1]
    if (!looks.line && looks.inside && !['line', 'arrow', 'curve'].includes(tool)) drawing.outline = false
  }
  held = true
  startLive()
  showLive()
})

$('sheet').addEventListener('pointermove', (e) => {
  if (!drawing || !held) return
  if (drawing.bends !== undefined) bend(drawPoint(e))
  else if (drawing.corners) drawing.points[drawing.points.length - 1] = drawPoint(e)
  else if (tool in SHAPES) {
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
  if (!drawing || !held) return
  held = false
  const near = 3 * width() / $('sheet').clientWidth
  if (tool === 'curve' && drawing.points.length > 1) {
    drawing.bends = (drawing.bends ?? -1) + 1
    if (drawing.bends < 2) return
  }
  if (tool === 'polygon') {
    const { points } = drawing, [first] = points, last = points[points.length - 1]
    // Back at the first corner, or twice at the same place.
    const closed = points.length > 2 && (Math.hypot(last.x - first.x, last.y - first.y) < near * 4 || Math.hypot(last.x - points[points.length - 2].x, last.y - points[points.length - 2].y) < near)
    drawing.corners = true
    if (!closed) return showLive()
    points.pop()
    return endShape()
  }
  const mark = drawing, [from, to] = mark.points
  stopLive()
  // A click without a drag is not a shape.
  if (tool in SHAPES && !(to && Math.hypot(to.x - from.x, to.y - from.y) > near)) return
  add(mark)
})

function bend(place) {
  drawing.points[3] = place
  if (!drawing.bends) drawing.points[2] = place
}

// Keeps a curve or polygon as it is now.
function endShape() {
  if (!drawing) return
  const mark = drawing
  stopLive()
  if (mark.points.length > (mark.corners ? 2 : 1)) add(mark)
}
$('sheet').addEventListener('contextmenu', (e) => {
  e.preventDefault()
  if (mode !== 'draw' || typing) return
  if (tool === 'fill') fillAt(pointAt(e), true)
  else if (tool === 'picker') pickColor(pointAt(e), true)
  else if (tool === 'zoom') zoomBy(0.5, e.clientX, e.clientY)
})
$('sheet').addEventListener('pointercancel', stopLive)

$('sheet').addEventListener('click', (e) => {
  if (mode !== 'draw' || e.target === $('typed')) return
  if (typing) endText()
  else if (tool === 'text') startText(pointAt(e))
  else if (tool === 'fill') fillAt(pointAt(e))
  else if (tool === 'picker') pickColor(pointAt(e))
  else if (tool === 'zoom') zoomBy(2, e.clientX, e.clientY)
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
  style.font = fontOf(sizeNow() * scale, looks)
  style.textDecoration = looks.underline ? 'underline' : 'none'
  style.textAlign = looks.align ?? 'start'
  style.background = looks.backing ? looks.color2 : 'none'
  style.opacity = looks.alpha / 100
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
  const mark = { type: 'mark', tool: 'text', color: looks.color, alpha: looks.alpha / 100, ...styleOf(), size: sizeNow(), text, rtl: isRtl(text), x, y }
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

for (const id of ['drawTools', 'brushMenu']) {
  $(id).addEventListener('click', (e) => {
    const chosen = e.target.closest('[data-tool]')
    if (!chosen) return
    if (menuIsOpen()) $('brushMenu').hidePopover()
    chooseTool(chosen.dataset.tool)
  })
}
function setColor(color, second = slot === 2) {
  looks[second ? 'color2' : colorName()] = color
  showLooks()
  placeText()
}
$('drawColor').addEventListener('input', () => setColor($('drawColor').value))
for (const [id, n] of [['colorOne', 1], ['colorTwo', 2]]) $(id).addEventListener('click', () => { slot = n; showLooks() })
for (const color of '000000 7f7f7f 880015 ed1c24 ff7f27 fff200 22b14c 00a2e8 3f48cc a349a4 ffffff c3c3c3 b97a57 ffaec9 ffc90e efe4b0 b5e61d 99d9ea 7092be c8bfe7'.split(' ')) {
  const button = Object.assign(document.createElement('button'), { type: 'button', ariaLabel: `#${color}` })
  button.style.background = `#${color}`
  button.addEventListener('click', () => setColor(`#${color}`))
  button.addEventListener('contextmenu', (e) => { e.preventDefault(); setColor(`#${color}`, true) })
  $('palette').append(button)
}
for (const [id, name] of [['lineBtn', 'line'], ['insideBtn', 'inside']]) {
  $(id).addEventListener('click', () => {
    looks[name] = !looks[name]
    // A shape has at least one of them.
    if (!looks.line && !looks.inside) looks[name === 'line' ? 'inside' : 'line'] = true
    showLooks()
  })
}
for (const button of document.querySelectorAll('[data-style]')) button.addEventListener('click', () => { looks[button.dataset.style] = !looks[button.dataset.style]; showLooks(); placeText(); $('typed').focus() })
for (const button of document.querySelectorAll('[data-align]')) button.addEventListener('click', () => { looks.align = button.dataset.align; showLooks(); placeText(); $('typed').focus() })
// Only the fonts that this computer has.
{
  const pen = document.createElement('canvas').getContext('2d'), wide = (font) => { pen.font = `40px ${font}`; return pen.measureText('mmMWli10').width }
  for (const font of ['Segoe UI', 'Arial', 'Arial Black', 'Bahnschrift', 'Calibri', 'Cambria', 'Candara', 'Comic Sans MS', 'Consolas', 'Constantia', 'Corbel', 'Courier New', 'Franklin Gothic Medium', 'Gabriola', 'Georgia', 'Impact', 'Ink Free', 'Lucida Console', 'Palatino Linotype', 'Segoe Print', 'Segoe Script', 'Sitka Text', 'Tahoma', 'Times New Roman', 'Trebuchet MS', 'Verdana', 'Aldhabi', 'Arabic Typesetting', 'Sakkal Majalla', 'Simplified Arabic', 'Traditional Arabic', 'Urdu Typesetting']) {
    if (['monospace', 'serif'].some((other) => wide(`"${font}", ${other}`) !== wide(other))) $('textFont').append(new Option(font, font))
  }
}
$('textFont').addEventListener('change', () => { looks.font = $('textFont').value; placeText(); $('typed').focus() })
$('drawAlpha').addEventListener('input', () => { looks.alpha = Number($('drawAlpha').value); placeText() })
// Each brush shows what it does.
addMenu($('brushBtn'), $('brushMenu'))
$('brushMenu').addEventListener('beforetoggle', (e) => {
  if (e.newState !== 'open') return
  for (const button of $('brushMenu').children) {
    const canvas = button.firstElementChild, pen = canvas.getContext('2d')
    pen.clearRect(0, 0, 160, 36)
    const points = Array.from({ length: 60 }, (_, i) => ({ x: 14 + i * 2.2, y: 18 + Math.sin(i / 8) * 8 }))
    drawMark(pen, { tool: button.dataset.tool, color: getComputedStyle(button).color.replace(/rgb\(|\)/g, '').split(', ').reduce((all, n) => all + Number(n).toString(16).padStart(2, '0'), '#'), size: 12, seed: 7, points })
  }
})
$('drawSize').addEventListener('input', () => { looks[sizeName()] = Number($('drawSize').value); placeText() })
