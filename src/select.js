// Selecting a part of the picture, to move, copy, cut or delete it.
let part = null // What is selected: its outline, and `from`, the box around it. `lifted` while it is being moved.
let selecting = null // The outline while it is being drawn.
let selectKind = 'box'
let seeThrough = false

const outlineOf = (part, w, h) => {
  const path = new Path2D()
  if (part.points) {
    for (const p of part.points) path.lineTo(p.x, p.y)
    path.closePath()
  } else path.rect(part.inside.x, part.inside.y, part.inside.w, part.inside.h)
  if (part.inverse) path.rect(0, 0, w, h)
  return path
}

// The selected part by itself.
function cutOut(source, w, h, { from, ...rest }) {
  const canvas = Object.assign(document.createElement('canvas'), { width: from.w, height: from.h })
  const pen = canvas.getContext('2d', { willReadFrequently: !!rest.clear })
  pen.translate(-from.x, -from.y)
  pen.clip(outlineOf(rest, w, h), 'evenodd')
  pen.drawImage(source, 0, 0, w, h)
  if (rest.clear) {
    const wanted = [1, 3, 5].map((i) => parseInt(rest.clear.slice(i, i + 2), 16))
    inParts(pen, from.w, from.h, (dots) => {
      for (let i = 0; i < dots.length; i += 4) if (wanted.every((c, n) => Math.abs(dots[i + n] - c) <= 4)) dots[i + 3] = 0
    })
  }
  return canvas
}

function drawMoved(pen, source, w, h, step) {
  pen.drawImage(source, 0, 0, w, h)
  if (!step.copy) {
    pen.fillStyle = step.color
    pen.fill(outlineOf(step, w, h), 'evenodd')
  }
  if (step.type === 'erase') return
  const piece = cutOut(source, w, h, step)
  pen.drawImage(piece, step.x, step.y, step.w, step.h)
  piece.width = 0
}

const partStep = (type) => {
  const { points, inside, inverse, from, copy } = part
  return { type, points, inside, inverse, from, copy, color: looks.color2, clear: seeThrough ? looks.color2 : null }
}

function startSelect(kind) {
  if (kind) selectKind = kind
  if (mode === 'select') commitPart()
  else enter('select')
  showSelected()
}

function showSelected() {
  for (const button of $('selectTools').children) if (button.dataset.select) button.ariaPressed = mode === 'select' && button.dataset.select === selectKind
  const shown = mode === 'select' ? selecting ?? (part && !part.lifted ? part : null) : null
  const lines = $('outline')
  lines.toggleAttribute('hidden', !shown)
  if (shown) {
    lines.setAttribute('viewBox', `0 0 ${width()} ${height()}`)
    const { x, y, w, h } = shown.inside ?? {}
    let d = shown.points ? `M${shown.points.map((p) => `${p.x} ${p.y}`).join('L')}${selecting ? '' : 'Z'}` : `M${x} ${y}h${w}v${h}h${-w}Z`
    if (shown.inverse) d += `M0 0H${width()}V${height()}H0Z`
    for (const line of lines.children) line.setAttribute('d', d)
  }
  showBox()
  showPlaces()
}

function setPart(next) {
  part = next
  box = next && { ...next.from }
  shape = 0
  showTools()
  showSelected()
}

// Takes the selected part out of the picture, to move it.
function liftPart(copy) {
  if (part.lifted) return
  part.copy = copy
  const w = width(), h = height(), source = edited ?? $('picture'), step = partStep('move')
  $('box').prepend(cutOut(source, w, h, step))
  const hole = $('tryout'), scale = Math.min(1, 2000 / Math.max(w, h))
  hole.width = Math.max(1, Math.round(w * scale))
  hole.height = Math.max(1, Math.round(h * scale))
  if (!copy) {
    const pen = hole.getContext('2d')
    pen.scale(hole.width / w, hole.height / h)
    pen.fillStyle = looks.color2
    pen.fill(outlineOf(part, w, h), 'evenodd')
  }
  part.lifted = true
  showSelected()
}

function dropPart() {
  part = box = selecting = drag = null
  $('box').querySelector('canvas')?.remove()
  $('tryout').width = $('tryout').height = 0
}

// Leaves the part where it is now.
function commitPart() {
  const step = part?.lifted && { ...partStep('move'), x: Math.round(box.x), y: Math.round(box.y), w: Math.max(1, Math.round(box.w)), h: Math.max(1, Math.round(box.h)) }
  dropPart()
  if (step && (step.copy || ['x', 'y', 'w', 'h'].some((n) => step[n] !== step.from[n]))) add(step)
  else showTools()
  showSelected()
}

function selectAll() {
  startSelect('box')
  if (mode !== 'select') return
  const all = { x: 0, y: 0, w: width(), h: height() }
  setPart({ inside: all, from: all })
}

function invertPart() {
  if (!part) return
  const { points, inside, inverse } = part
  if (part.lifted) return commitPart()
  const all = { x: 0, y: 0, w: width(), h: height() }
  if (!inverse && !points && inside.w === all.w && inside.h === all.h) return
  setPart({ points, inside, inverse: !inverse, from: inverse ? part.was : all, was: part.from })
}

function deletePart() {
  if (!part) return
  const step = { ...partStep('erase'), copy: false }
  const wasCopy = part.lifted && part.copy
  dropPart()
  if (wasCopy) showTools()
  else add(step)
  showSelected()
}

async function cutPart() {
  if (part && await copy()) deletePart()
}

function cropToPart() {
  const x = Math.max(0, Math.round(box.x)), y = Math.max(0, Math.round(box.y))
  const w = Math.min(width(), Math.round(box.x + box.w)) - x, h = Math.min(height(), Math.round(box.y + box.h)) - y
  commitPart()
  leaveMode()
  if (w > 0 && h > 0 && (w < width() || h < height())) add({ type: 'crop', x, y, w, h })
}

// Gives true when the press begins a new selection.
function selectDown(e) {
  if (part && $('box').contains(e.target)) {
    liftPart(e.ctrlKey)
    return false
  }
  if (part) commitPart()
  const p = pointAt(e)
  selecting = selectKind === 'free' ? { points: [p] } : { start: p, inside: { x: p.x, y: p.y, w: 0, h: 0 } }
  $('sheet').setPointerCapture(e.pointerId)
  return true
}

$('sheet').addEventListener('pointermove', (e) => {
  if (!selecting) return
  const p = pointAt(e)
  if (selecting.points) selecting.points.push(p)
  else {
    let w = Math.abs(p.x - selecting.start.x), h = Math.abs(p.y - selecting.start.y)
    if (e.shiftKey) w = h = Math.min(w, h)
    selecting.inside = { x: p.x < selecting.start.x ? selecting.start.x - w : selecting.start.x, y: p.y < selecting.start.y ? selecting.start.y - h : selecting.start.y, w, h }
  }
  showSelected()
})
for (const end of ['pointerup', 'pointercancel']) {
  $('sheet').addEventListener(end, () => {
    if (!selecting) return
    const { points, inside } = selecting
    selecting = null
    const xs = points ? points.map((p) => p.x) : [inside.x, inside.x + inside.w], ys = points ? points.map((p) => p.y) : [inside.y, inside.y + inside.h]
    const least = (list) => list.reduce((a, b) => Math.min(a, b)), most = (list) => list.reduce((a, b) => Math.max(a, b))
    // Whole dots, so that what is moved stays sharp.
    const x = points ? Math.floor(least(xs)) : Math.round(least(xs)), y = points ? Math.floor(least(ys)) : Math.round(least(ys))
    const w = (points ? Math.ceil(most(xs)) : Math.round(most(xs))) - x, h = (points ? Math.ceil(most(ys)) : Math.round(most(ys))) - y
    // A click only takes the selection away.
    const from = { x, y, w, h }, seen = 3 * width() / $('sheet').clientWidth
    if (end === 'pointercancel' || w < 1 || h < 1 || Math.max(w, h) < seen || points?.length < 3) return showSelected()
    setPart(points ? { points, from } : { inside: from, from })
  })
}

$('selectTools').addEventListener('click', (e) => { if (e.target.dataset.select) startSelect(e.target.dataset.select) })
document.addEventListener('keydown', (e) => {
  if ($('view').hidden || isAsking() || menuIsOpen() || inText(e)) return
  if (e.ctrlKey && !e.altKey && e.code === 'KeyA' && !many && canStep()) {
    e.preventDefault()
    return e.shiftKey ? invertPart() : selectAll()
  }
  if (!part || e.ctrlKey || e.altKey) return
  if (e.key === 'Delete') return deletePart()
  const [x, y] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key] ?? []
  if (x === undefined || e.target.matches('input')) return
  e.preventDefault()
  liftPart(false)
  box.x += x
  box.y += y
  showBox()
})
