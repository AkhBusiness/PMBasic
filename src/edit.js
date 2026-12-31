// Editing: a list of steps, always applied to the original. Undo takes the last step away and applies the rest again.
const fresh = new Set() // New pictures made here. Saving writes over them, because there is no original to keep.
const LONGEST = 16384, MOST_DOTS = 120e6 // More than this and the page runs out of memory.
let steps = []
let undone = []
let edited = null // The picture after the steps, or null when there are none.
let base = null // The picture under the marks, when the last step is a mark.
let mode = null // The tool in use. Crop, rotate, resize, paste and light wait for Apply.
let box = null // The frame of crop and paste, in dots of the picture.
let busy = false
let shape = 0 // Width by height of the frame for cropping, or 0 for any.
let looking = false // While the original is shown.
// The buttons on the side, and the tools they open.
const TOOLS = { cropBtn: 'crop', angleBtn: 'rotate', resizeBtn: 'resize', lightBtn: 'light', eyeBtn: 'redeye', markBtn: 'watermark' }
const atOnce = () => ['redeye', 'draw', 'select'].includes(mode) // These work without Apply.

const fitsLimits = (w, h) => w >= 1 && h >= 1 && w <= LONGEST && h <= LONGEST && w * h <= MOST_DOTS
const width = () => (edited && !looking ? edited.width : $('picture').naturalWidth)
const height = () => (edited && !looking ? edited.height : $('picture').naturalHeight)

// What the copy is saved as. The page can write only these, so photos of phones become JPG,
// AVIF becomes WebP, and the rest PNG.
function saveType(name = here.pictures[at].name) {
  const end = name.split('.').pop().toLowerCase()
  return ['jpg', 'jpeg', 'jfif', 'heic', 'heif', 'hif'].includes(end) ? ['jpg', 'image/jpeg'] : ['webp', 'avif'].includes(end) ? ['webp', 'image/webp'] : ['png', 'image/png']
}

// ---- The steps ----

function turnedSize(w, h, degrees) {
  const angle = degrees * Math.PI / 180, cos = Math.abs(Math.cos(angle)), sin = Math.abs(Math.sin(angle))
  // Without the small number, a quarter turn could come out one dot larger.
  return [Math.ceil(w * cos + h * sin - 1e-6), Math.ceil(w * sin + h * cos - 1e-6)]
}

const slope = (degrees) => Math.tan(degrees * Math.PI / 180)
const sizeAfter = (w, h, step) => {
  if (step.type === 'rotate') return turnedSize(w, h, step.degrees)
  if (step.type === 'skew') return [Math.ceil(w + h * Math.abs(slope(step.x)) - 1e-6), Math.ceil(h + w * Math.abs(slope(step.y)) - 1e-6)]
  return step.type === 'crop' || step.type === 'resize' ? [step.w, step.h] : [w, h]
}

function apply(source, w, h, step) {
  const [toW, toH] = sizeAfter(w, h, step)
  const canvas = Object.assign(document.createElement('canvas'), { width: toW, height: toH })
  const pen = canvas.getContext('2d', { willReadFrequently: step.type === 'light' })
  pen.imageSmoothingQuality = 'high'
  // JPG has no transparency, so the new corners are white there.
  if (step.white) {
    pen.fillStyle = '#fff'
    pen.fillRect(0, 0, toW, toH)
  }
  if (step.type === 'skew') {
    const x = slope(step.x), y = slope(step.y)
    pen.setTransform(1, y, x, 1, x < 0 ? -x * h : 0, y < 0 ? -y * w : 0)
    pen.drawImage(source, 0, 0, w, h)
  } else if (step.type === 'move' || step.type === 'erase') {
    drawMoved(pen, source, w, h, step)
  } else if (step.type === 'rotate') {
    const angle = step.degrees * Math.PI / 180
    const exact = (n) => (Math.abs(n - Math.round(n)) < 1e-9 ? Math.round(n) : n)
    const cos = exact(Math.cos(angle)), sin = exact(Math.sin(angle))
    pen.setTransform(cos, sin, -sin, cos, toW / 2, toH / 2)
    pen.drawImage(source, -w / 2, -h / 2, w, h)
  } else if (step.type === 'flip') {
    pen.setTransform(step.sideways ? -1 : 1, 0, 0, step.sideways ? 1 : -1, step.sideways ? w : 0, step.sideways ? 0 : h)
    pen.drawImage(source, 0, 0, w, h)
  } else if (step.type === 'crop') {
    pen.drawImage(source, step.x, step.y, toW, toH, 0, 0, toW, toH)
  } else if (step.type === 'light') {
    pen.drawImage(source, 0, 0, w, h)
    inParts(pen, w, h, (dots) => recolor(dots, step.tables, step.strength))
  } else if (step.type === 'patch') {
    pen.drawImage(source, 0, 0, w, h)
    pen.putImageData(step.dots, step.x, step.y)
  } else if (step.type === 'resize') {
    pen.drawImage(source, 0, 0, toW, toH)
  } else if (step.type === 'watermark') {
    pen.drawImage(source, 0, 0, w, h)
    drawWatermark(pen, step, w, h)
  } else {
    pen.drawImage(source, 0, 0, w, h)
    pen.drawImage(step.picture, step.x, step.y, step.w, step.h)
  }
  return canvas
}

// A few rows at a time, because all the dots of a large picture at once take too much memory.
function inParts(pen, w, h, work) {
  const rows = Math.max(1, Math.floor(4e6 / w))
  for (let y = 0; y < h; y += rows) {
    const part = pen.getImageData(0, y, w, Math.min(rows, h - y))
    work(part.data)
    pen.putImageData(part, 0, y)
  }
}

// Applies a step to what there is: `now` is the picture after the steps so far, null for the original.
// Marks are drawn on one canvas, and `base` keeps the picture under them.
function run({ now, base }, step, original = $('picture')) {
  const source = now ?? original, w = now ? now.width : source.naturalWidth, h = now ? now.height : source.naturalHeight
  if (step.type !== 'mark') return { now: apply(source, w, h, step), base: null }
  const canvas = base ? now : apply(source, w, h, { type: 'resize', w, h })
  drawMark(canvas.getContext('2d'), step, base ?? source, w, h)
  return { now: canvas, base: base ?? source }
}

// Gives the memory of old pictures back now, and not some time later.
function free(old, kept) {
  for (const canvas of [old.now, old.base]) {
    if (!canvas || canvas === $('picture') || canvas === kept.now || canvas === kept.base) continue
    canvas.remove()
    canvas.width = 0
  }
}

function show(state) {
  free({ now: edited, base }, state)
  ;({ now: edited, base } = state)
  $('picture').hidden = !!edited
  if (edited && edited.parentElement !== $('sheet')) $('sheet').prepend(edited)
  if (base?.parentElement === $('sheet') && base !== $('picture')) base.remove()
  window.api.unsaved(!!edited)
  if (mode === 'rotate') $('angle').value = $('degrees').value = 0
  if (mode === 'light') startLight()
  // While drawing or fixing eyes, the picture stays where it is.
  if (atOnce()) measure()
  else setFull(false)
  showTools()
}

function add(step) {
  const [w, h] = sizeAfter(width(), height(), step)
  if (!fitsLimits(w, h)) return note('The picture would become too large.', true)
  note('')
  step.of = [width(), height()]
  if (step.type === 'rotate' || step.type === 'skew') step.white = saveType()[0] === 'jpg'
  const state = run({ now: edited, base }, step)
  steps.push(step)
  undone = []
  show(state)
}

const canStep = () => (!mode || atOnce() || mode === 'rotate' || mode === 'light') && !busy && !drawing

function undo() {
  if (typing) return dropText()
  if (drawing && !held) return stopLive()
  if (part) {
    // What is being moved goes back to its place first.
    const wasMoving = part.lifted
    dropPart()
    showTools()
    showSelected()
    if (wasMoving) return
  }
  if (!steps.length || !canStep()) return
  const last = steps.pop()
  undone.push(last)
  note('')
  let state = { now: null, base: null }, from = 0
  if (last.type === 'mark') {
    // Only the marks are drawn again, on the picture that was kept under them.
    from = steps.findLastIndex((step) => step.type !== 'mark') + 1
    if (base !== $('picture')) state.now = base
  }
  for (const step of steps.slice(from)) {
    const next = run(state, step)
    free(state, next)
    state = next
  }
  show(state)
}

function redo() {
  if (!undone.length || !canStep() || typing || part?.lifted) return
  if (part) dropPart()
  const rest = undone
  add(rest.pop())
  undone = rest
  showTools()
}

// Back to the original. Redo brings the steps again.
function startOver() {
  if (typing) dropText()
  if (drawing) stopLive()
  dropPart()
  if (!steps.length || !canStep()) return
  note('')
  undone.push(...steps.reverse())
  steps = []
  show({ now: null, base: null })
}

function look(on) {
  if (on === looking || (on && $('originalBtn').disabled)) return
  looking = on
  $('picture').hidden = !on && !!edited
  if (edited) edited.hidden = on
  measure()
}

function forget() {
  steps = []
  undone = []
  if (edited) show({ now: null, base: null })
}

function showTools() {
  const known = isLoaded(), ready = known && !busy && fitsLimits($('picture').naturalWidth, $('picture').naturalHeight)
  for (const [id, name] of Object.entries(TOOLS)) $(id).ariaPressed = mode === name
  for (const id of [...Object.keys(TOOLS), 'leftBtn', 'rightBtn', 'sidewaysBtn', 'upsideBtn', 'autoBtn']) $(id).disabled = !ready
  if (known && !busy && !ready) note('This picture is too large to edit.', true)
  $('undoBtn').disabled = $('restartBtn').disabled = !ready || !steps.length || !canStep()
  $('redoBtn').disabled = !ready || !undone.length || !canStep()
  // The tools that work at once are finished by whatever comes next. The others ask for Apply or Cancel.
  const waits = !!mode && !atOnce()
  $('originalBtn').disabled = !ready || !steps.length || !!mode
  $('copyBtn').disabled = !ready || (waits && mode !== 'crop')
  $('cutBtn').disabled = !ready || !part
  $('pasteBtn').disabled = $('printBtn').disabled = $('saveAsBtn').disabled = !ready || waits
  $('deleteBtn').disabled = busy || waits
  for (const button of $('view').querySelectorAll('#ribbon [data-tool], #selectTools button, #brushBtn')) button.disabled = !ready
  $('saveBtn').disabled = !ready || !(steps.length || mode)
  // These are about one picture only.
  $('view').classList.toggle('many', !!many)
  for (const id of ['eyeBtn', 'pasteBtn', 'printBtn', 'deleteBtn', 'infoBtn', 'previousBtn', 'nextBtn', 'saveAsBtn', 'fileBtn', 'changeBtn', 'seeBtn']) {
    $(id).hidden = !!many
    if (many) $(id).disabled = true
  }
  setName($('saveBtn'), many ? 'Save {n} copies' : fresh.has(showing) ? 'Save' : 'Save a copy', { n: many?.length })
  $('steps').hidden = !!many
  $('cancelBtn').hidden = atOnce()
  setName($('applyBtn'), atOnce() ? 'Done' : 'Apply')
  const options = mode === 'draw' && tool === 'text' ? 'text' : mode
  $('mode').hidden = !mode || (options !== 'text' && (mode === 'draw' || mode === 'select'))
  for (const some of $('mode').querySelectorAll('[data-mode]')) some.hidden = some.dataset.mode !== options
  $('applyBtn').hidden = options === 'text'
  $('box').hidden = !box
  $('sheet').className = mode ?? ''
  $('backBtn').disabled = waits || busy
  showLooks()
  showSteps()
}

// ---- Tools that wait for Apply ----

function enter(name) {
  const kept = !mode || atOnce()
  if (busy || mode === name || !settle()) return
  // The zoom stays for the tools that work at once.
  if (!kept || !['redeye', 'draw', 'select'].includes(name)) setFull(false)
  note('')
  setScreen(false)
  mode = name
  if (name === 'crop') setShape(0)
  if (name === 'rotate') $('angle').value = $('degrees').value = 0
  if (name === 'resize') {
    $('percentBtn').ariaPressed = false
    $('newWidth').value = width()
    $('newHeight').value = height()
    $('skewX').value = $('skewY').value = 0
  }
  if (name === 'light') startLight()
  showTools()
  showBox()
  measure()
  const first = { resize: 'newWidth' }[name]
  if (first) $(first).select()
}

function leaveMode() {
  stopLive()
  endText()
  dropPart()
  mode = null
  tryDots = null
  $('sheet').style.transform = ''
  showTools()
  measure()
  showSelected()
}

// Arabic digits work too.
const plainNumber = (text) => Number(text.trim().replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[,٫]/, '.').replace(/[−–]/, '-') || NaN)

// Finishes the tool in use before something else begins. Gives false when it cannot be finished like this.
function settle() {
  if (mode === 'watermark' && !watermarkStep()) leaveMode()
  return !mode || !!finish()
}

function finish() {
  if (!mode) return
  const whole = (b) => {
    const x = Math.round(b.x), y = Math.round(b.y)
    return { x, y, w: Math.max(1, Math.round(b.x + b.w) - x), h: Math.max(1, Math.round(b.y + b.h) - y) }
  }
  let step = null, skew = null
  if (mode === 'draw') endShape()
  if (mode === 'select') commitPart()
  if (mode === 'crop') {
    const part = whole(box)
    if (shape) {
      part.w = Math.min(part.w, Math.round(height() * shape))
      part.h = Math.min(height(), Math.max(1, Math.round(part.w / shape)))
      part.x = Math.min(part.x, width() - part.w)
      part.y = Math.min(part.y, height() - part.h)
      part.shape = shape
    }
    if (part.w !== width() || part.h !== height()) step = { type: 'crop', ...part }
  } else if (mode === 'paste') {
    step = { type: 'paste', picture: $('box').picture, ...whole(box) }
  } else if (mode === 'rotate') {
    const degrees = plainNumber($('degrees').value)
    if (!(Math.abs(degrees) <= 360)) return note('Type an angle from -360 to 360.', true)
    if (degrees % 360) step = { type: 'rotate', degrees }
  } else if (mode === 'watermark') {
    step = watermarkStep()
    if (!step) return note($('stampKind').value === 'picture' ? 'Choose a picture first.' : 'Type the text first.', true)
  } else if (mode === 'light') {
    const wanted = sliders()
    if (Object.values(wanted).some(Boolean)) step = lightStep(wanted)
  } else if (mode === 'resize') {
    let w = plainNumber($('newWidth').value), h = plainNumber($('newHeight').value)
    const x = plainNumber($('skewX').value), y = plainNumber($('skewY').value)
    if (!(Math.abs(x) < 90) || !(Math.abs(y) < 90)) return note('Type an angle from -89 to 89.', true)
    if ($('percentBtn').ariaPressed === 'true' && w > 0 && h > 0) {
      w = Math.max(1, Math.round(width() * w / 100))
      h = Math.max(1, Math.round(height() * h / 100))
    }
    const [fullW, fullH] = sizeAfter(w, h, { type: 'skew', x, y })
    if (!fitsLimits(fullW, fullH)) return note('The picture would become too large.', true)
    if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1) return note('Type a width and a height in pixels.', true)
    if (!fitsLimits(w, h)) return note('The picture would become too large.', true)
    if (w !== width() || h !== height()) step = { type: 'resize', w, h, keep: $('keepShape').checked }
    if (x || y) skew = { type: 'skew', x, y }
  }
  if (!atOnce()) setFull(false)
  leaveMode()
  if (step) add(step)
  if (skew) add(skew)
  return true
}

// Shows how the picture will stand, made smaller so that its corners stay in the window.
function showAngle() {
  const degrees = plainNumber($('degrees').value) || 0
  const { offsetWidth: w, offsetHeight: h } = $('sheet')
  const [turnedW, turnedH] = turnedSize(w, h, degrees)
  const scale = Math.min(1, $('stage').clientWidth / turnedW, $('stage').clientHeight / turnedH)
  $('sheet').style.transform = `scale(${scale}) rotate(${degrees}deg)`
}

function keepShape(from, to, ratio) {
  const size = plainNumber(from.value)
  if ($('keepShape').checked && size > 0) to.value = Math.max(1, Math.round(size * ratio))
}

// ---- Light, color and red eyes ----

const SLIDERS = ['brightness', 'contrast', 'colors', 'warmth']
const sliders = () => Object.fromEntries(SLIDERS.map((id) => [id, Number($(id).value)]))
const lightStep = (wanted) => ({ type: 'light', tables: lightTables(wanted), strength: 1 + wanted.colors / 100 })

// The dots of the picture, made small enough to work on quickly.
function smallDots(longest, source = edited ?? $('picture'), w = width(), h = height()) {
  const scale = Math.min(1, longest / Math.max(w, h))
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) })
  const pen = canvas.getContext('2d', { willReadFrequently: true })
  pen.drawImage(source, 0, 0, canvas.width, canvas.height)
  return pen.getImageData(0, 0, canvas.width, canvas.height)
}

// Turning and flipping are done at once. An angle that was chosen before comes first.
function turn(step) {
  const degrees = mode === 'rotate' ? plainNumber($('degrees').value) : 0
  if (degrees % 360 && Math.abs(degrees) <= 360) add({ type: 'rotate', degrees })
  add(step)
}

function autoCorrect() {
  const wanted = mode === 'light' && sliders()
  if (wanted && Object.values(wanted).some(Boolean)) add(lightStep(wanted))
  const tables = autoTables(smallDots(1000).data)
  if (tables) add({ type: 'light', tables, strength: 1, auto: true })
  else note('There is nothing to correct.')
}

// The sliders show their work on a small copy that lies over the picture.
let tryDots = null
let tryWaiting = false
function startLight() {
  for (const id of SLIDERS) $(id).value = 0
  tryDots = smallDots(Math.max($('stage').clientWidth, $('stage').clientHeight) * devicePixelRatio)
  $('tryout').width = tryDots.width
  $('tryout').height = tryDots.height
  tryLight()
}

function tryLight() {
  tryWaiting = false
  if (!tryDots) return
  const wanted = sliders()
  for (const id of SLIDERS) $(`${id}Now`).textContent = wanted[id] > 0 ? `+${wanted[id]}` : wanted[id]
  const { tables, strength } = lightStep(wanted)
  const dots = new ImageData(new Uint8ClampedArray(tryDots.data), tryDots.width)
  recolor(dots.data, tables, strength)
  $('tryout').getContext('2d').putImageData(dots, 0, 0)
}

function fixEyeAt(e) {
  const p = pointAt(e)
  // As far as a finger's width on the screen, so a closer look makes it more exact.
  const near = Math.max(4, 14 * width() / $('sheet').clientWidth)
  const reach = Math.ceil(Math.min(near * 4, 400)), side = reach * 2 + 1
  const x = Math.floor(p.x) - reach, y = Math.floor(p.y) - reach
  const canvas = Object.assign(document.createElement('canvas'), { width: side, height: side })
  const pen = canvas.getContext('2d', { willReadFrequently: true })
  pen.drawImage(edited ?? $('picture'), -x, -y, width(), height())
  const dots = pen.getImageData(0, 0, side, side)
  if (!fixRedEye(dots.data, side, Math.min(near, reach))) return note('No red eye was found here. Click on the red part.', true)
  add({ type: 'patch', dots, x, y })
}

// A click fixes an eye. In full size, dragging still moves the picture.
let pressed = null
$('sheet').addEventListener('pointerdown', (e) => { pressed = mode === 'redeye' && e.button === 0 ? [e.clientX, e.clientY] : null })
$('sheet').addEventListener('pointerup', (e) => {
  if (pressed && mode === 'redeye' && Math.hypot(e.clientX - pressed[0], e.clientY - pressed[1]) < 5) fixEyeAt(e)
  pressed = null
})

// ---- The frame ----

function showBox() {
  if (!box) return
  const { style } = $('box')
  style.left = `${box.x / width() * 100}%`
  style.top = `${box.y / height() * 100}%`
  style.width = `${box.w / width() * 100}%`
  style.height = `${box.h / height() * 100}%`
  $('boxSize').textContent = `${Math.round(box.w)} × ${Math.round(box.h)}`
  showPlaces()
}

// The largest frame of this shape in the middle.
function setShape(ratio) {
  shape = ratio
  const w = shape ? Math.min(width(), height() * shape) : width(), h = shape ? w / shape : height()
  box = { x: (width() - w) / 2, y: (height() - h) / 2, w, h }
  for (const button of $('cropShapes').children) button.ariaPressed = Number(button.dataset.shape) === shape
  showBox()
}

let drag = null
function pointAt(e) {
  const r = $('sheet').getBoundingClientRect()
  const between = (n, max) => Math.min(max, Math.max(0, n))
  return { x: between((e.clientX - r.left) / r.width * width(), width()), y: between((e.clientY - r.top) / r.height * height(), height()) }
}

$('sheet').addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || (mode === 'select' && selectDown(e)) || !box) return
  const p = pointAt(e), corner = e.target.dataset.corner
  const all = mode === 'crop' && box.w >= width() && box.h >= height()
  if (corner) {
    // The opposite corner stays where it is.
    drag = { still: { x: corner.includes('w') ? box.x + box.w : box.x, y: corner.includes('n') ? box.y + box.h : box.y }, ratio: box.w / box.h }
  } else if (!all && $('box').contains(e.target)) {
    drag = { move: { x: p.x - box.x, y: p.y - box.y } }
  } else if (mode === 'crop') {
    drag = { still: p }
  } else return
  $('sheet').setPointerCapture(e.pointerId)
  e.preventDefault()
})

$('sheet').addEventListener('pointermove', (e) => {
  if (!drag || !box) return
  const p = pointAt(e)
  if (drag.move) {
    box.x = p.x - drag.move.x
    box.y = p.y - drag.move.y
    if (mode === 'crop') {
      box.x = Math.min(width() - box.w, Math.max(0, box.x))
      box.y = Math.min(height() - box.h, Math.max(0, box.y))
    }
  } else {
    const dx = p.x - drag.still.x, dy = p.y - drag.still.y
    let w = Math.max(1, Math.abs(dx)), h = Math.max(1, Math.abs(dy))
    if (mode === 'paste') {
      w = Math.max(w, h * drag.ratio)
      h = w / drag.ratio
    } else if (shape) {
      // As large as the drag, but not over the edge.
      w = Math.min(Math.max(w, h * shape), dx < 0 ? drag.still.x : width() - drag.still.x, (dy < 0 ? drag.still.y : height() - drag.still.y) * shape)
      w = Math.max(1, w)
      h = w / shape
    }
    box = { x: dx < 0 ? drag.still.x - w : drag.still.x, y: dy < 0 ? drag.still.y - h : drag.still.y, w, h }
    // A frame started at the very edge still stays inside the picture.
    if (mode === 'crop') {
      box.x = Math.min(width() - w, Math.max(0, box.x))
      box.y = Math.min(height() - h, Math.max(0, box.y))
    }
  }
  showBox()
})
for (const end of ['pointerup', 'pointercancel']) $('sheet').addEventListener(end, () => { drag = null })

// ---- Copy and paste ----

const toBlob = (canvas, type) => new Promise((done, failed) => canvas.toBlob((b) => (b ? done(b) : failed(new Error('too large'))), type, 0.95))

async function whileBusy(work) {
  busy = true
  showTools()
  try {
    return await work()
  } finally {
    busy = false
    showTools()
  }
}

// In the crop tool only the chosen part is copied.
function copy() {
  if (busy || !isLoaded() || $('copyBtn').disabled) return false
  const piece = { type: 'crop', x: 0, y: 0, w: width(), h: height() }
  if (box) Object.assign(piece, { x: Math.round(box.x), y: Math.round(box.y), w: Math.max(1, Math.round(box.w)), h: Math.max(1, Math.round(box.h)) })
  const canvas = part ? cutOut(edited ?? $('picture'), width(), height(), partStep('move')) : apply(edited ?? $('picture'), width(), height(), piece)
  return whileBusy(async () => {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': toBlob(canvas, 'image/png') })])
      note('Copied.')
      return true
    } catch {
      note('The picture could not be copied.', true)
      return false
    } finally {
      canvas.width = 0
    }
  })
}

async function paste(blob) {
  if (busy || !isLoaded() || $('pasteBtn').disabled || !settle()) return
  const picture = blob && await createImageBitmap(blob).catch(() => null)
  if (!picture) return note('There is no picture to paste. Copy one first.', true)
  const scale = Math.min(1, width() / picture.width, height() / picture.height)
  const w = picture.width * scale, h = picture.height * scale
  enter('paste')
  box = { x: (width() - w) / 2, y: (height() - h) / 2, w, h }
  const seen = Object.assign(document.createElement('canvas'), { width: picture.width, height: picture.height })
  seen.getContext('2d').drawImage(picture, 0, 0)
  $('box').picture = picture
  $('box').prepend(seen)
  $('box').hidden = false
  showBox()
}

async function pasteFromButton() {
  let blob = null
  try {
    for (const item of await navigator.clipboard.read()) {
      const type = item.types.find((t) => t.startsWith('image/'))
      if (type) blob ??= await item.getType(type)
    }
  } catch { /* The same as nothing to paste. */ }
  await paste(blob)
}

// ---- Saving, always as a new file ----

// Gives the path of the new file, or null.
async function save() {
  if (!edited || busy || mode) return null
  const original = here.pictures[at].path, [end, type] = saveType()
  return whileBusy(async () => {
    let bytes
    try {
      bytes = new Uint8Array(await (await toBlob(edited, type)).arrayBuffer())
    } catch {
      note('The picture could not be saved.', true)
      return null
    }
    const { value, error } = await window.api.save(bytes, original, end)
    if (error) {
      note(error, true)
      return null
    }
    forget()
    await refresh()
    return value
  })
}

async function saveAndShow() {
  if (busy || !settle()) return
  if (!steps.length) return note('There is nothing to save yet.')
  if (many) return editAll()
  const path = await save()
  if (!path) return
  const index = here.pictures.findIndex((p) => p.path === path)
  if (index >= 0) showPicture(index)
  note('Saved as {name}', false, { name: path.split('\\').pop() })
}

// In a place and with a name and kind that are chosen in a window of Windows.
const KINDS = [['PNG', 'png'], ['JPG', 'jpg'], ['WebP', 'webp'], ['BMP', 'bmp'], ['GIF', 'gif'], ['TIFF', 'tif']]
async function saveAs() {
  if (many || $('saveAsBtn').disabled || busy || !settle()) return
  note('')
  const usual = saveType()[0], original = showing
  const { path, error } = await whileBusy(async () => {
    const { value: end, error } = await window.api.chooseTarget(original, [...KINDS].sort((a, b) => (b[1] === usual) - (a[1] === usual)))
    if (!end) return { error }
    try {
      const type = { jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' }[end] ?? 'image/png'
      const bytes = new Uint8Array(await (await encode(type)).arrayBuffer())
      const { value, error } = await window.api.saveAs(bytes)
      return { path: value, error }
    } catch {
      return { error: 'The picture could not be saved.' }
    }
  })
  if (error) return note(error, true)
  if (!path) return
  forget()
  await refresh()
  const index = here.pictures.findIndex((p) => p.path === path)
  if (index >= 0) showPicture(index)
  note('Saved as {name}', false, { name: path.split('\\').pop() })
}

// The picture as it is now, as a file. JPG gets white where it is see-through.
async function encode(type) {
  const canvas = Object.assign(document.createElement('canvas'), { width: width(), height: height() }), pen = canvas.getContext('2d')
  if (type === 'image/jpeg') {
    pen.fillStyle = '#fff'
    pen.fillRect(0, 0, canvas.width, canvas.height)
  }
  pen.drawImage(edited ?? $('picture'), 0, 0, canvas.width, canvas.height)
  try {
    return await toBlob(canvas, type)
  } finally {
    canvas.width = 0
  }
}

// Asks about unsaved edits first. Gives false when the user wants to stay.
async function mayLeave() {
  if (busy || isAsking()) return false
  if (mode && atOnce()) finish()
  else if (mode) leaveMode()
  if (!steps.length) return true
  $('ask').returnValue = ''
  $('ask').showModal()
  await new Promise((done) => $('ask').addEventListener('close', done, { once: true }))
  if ($('ask').returnValue === 'save' && many) {
    editAll()
    return false
  }
  if ($('ask').returnValue === 'save') return !!(await save())
  if ($('ask').returnValue !== 'drop') return false
  forget()
  return true
}

window.api.onClosing(async () => { if (await mayLeave()) window.api.quit() })

// ---- Buttons and keys ----

$('leftBtn').addEventListener('click', () => turn({ type: 'rotate', degrees: -90 }))
$('rightBtn').addEventListener('click', () => turn({ type: 'rotate', degrees: 90 }))
$('angleBtn').addEventListener('click', () => enter('rotate'))
$('sidewaysBtn').addEventListener('click', () => turn({ type: 'flip', sideways: true }))
$('upsideBtn').addEventListener('click', () => turn({ type: 'flip', sideways: false }))
$('cropBtn').addEventListener('click', () => (part ? cropToPart() : enter('crop')))
$('resizeBtn').addEventListener('click', () => enter('resize'))
$('autoBtn').addEventListener('click', autoCorrect)
$('lightBtn').addEventListener('click', () => enter('light'))
$('eyeBtn').addEventListener('click', () => enter('redeye'))
$('cropShapes').addEventListener('click', (e) => { if (e.target.dataset.shape !== undefined) setShape(Number(e.target.dataset.shape)) })
$('restartBtn').addEventListener('click', startOver)
$('originalBtn').addEventListener('pointerdown', () => look(true))
$('originalBtn').addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') look(true) })
for (const event of ['pointerup', 'pointerleave', 'pointercancel', 'keyup', 'blur']) $('originalBtn').addEventListener(event, () => look(false))
for (const id of SLIDERS) {
  $(id).addEventListener('input', () => {
    if (!tryWaiting) requestAnimationFrame(tryLight)
    tryWaiting = true
  })
}
$('undoBtn').addEventListener('click', undo)
$('redoBtn').addEventListener('click', redo)
$('copyBtn').addEventListener('click', copy)
$('copyPartBtn').addEventListener('click', copy)
$('pasteBtn').addEventListener('click', pasteFromButton)
$('saveBtn').addEventListener('click', saveAndShow)
$('applyBtn').addEventListener('click', finish)
$('cancelBtn').addEventListener('click', () => { note(''); leaveMode() })
$('angle').addEventListener('input', () => { $('degrees').value = $('angle').value; showAngle() })
$('degrees').addEventListener('input', () => { $('angle').value = plainNumber($('degrees').value) || 0; showAngle() })
const inPercent = () => $('percentBtn').ariaPressed === 'true'
const ratioNow = () => (inPercent() ? 1 : height() / width())
$('newWidth').addEventListener('input', () => keepShape($('newWidth'), $('newHeight'), ratioNow()))
$('newHeight').addEventListener('input', () => keepShape($('newHeight'), $('newWidth'), 1 / ratioNow()))
$('keepShape').addEventListener('change', () => keepShape($('newWidth'), $('newHeight'), ratioNow()))
$('percentBtn').addEventListener('click', () => {
  $('percentBtn').ariaPressed = !inPercent()
  $('newWidth').value = inPercent() ? 100 : width()
  $('newHeight').value = inPercent() ? 100 : height()
  $('newWidth').select()
})
$('saveAsBtn').addEventListener('click', saveAs)
$('cutBtn').addEventListener('click', cutPart)

const inText = (e) => e.target.matches?.('input[type=text], textarea')
document.addEventListener('paste', (e) => {
  if ($('view').hidden || inText(e) || isAsking()) return
  e.preventDefault()
  paste([...e.clipboardData.files].find((f) => f.type.startsWith('image/')))
})
document.addEventListener('keydown', (e) => {
  // Loading the page again would lose the edits.
  if (e.code === 'F5' || (e.ctrlKey && e.code === 'KeyR')) return e.preventDefault()
  if ($('view').hidden || isAsking() || looking || menuIsOpen()) return
  if (e.key === 'F12') { e.preventDefault(); return saveAs() }
  if (mode && e.key === 'Enter' && e.target.tagName !== 'BUTTON') return finish()
  if (!e.ctrlKey || e.altKey || inText(e)) return
  // By place on the keyboard, so that they work with Arabic letters too.
  const run = { KeyZ: e.shiftKey ? redo : undo, KeyY: redo, KeyC: copy, KeyX: cutPart, KeyS: saveAndShow }[e.code]
  if (!run) return
  e.preventDefault()
  run()
})
