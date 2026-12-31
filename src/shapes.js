// The shapes and brushes for drawing.

// Closed shapes, in a box of 100 by 100. The buttons show the same lines.
const PATHS = {
  triangle: 'M50 0L100 100H0Z',
  corner: 'M0 0V100H100Z',
  diamond: 'M50 0L100 50L50 100L0 50Z',
  pentagon: 'M50 0L100 38L81 100H19L0 38Z',
  hexagon: 'M25 0H75L100 50L75 100H25L0 50Z',
  toright: 'M0 25H50V0L100 50L50 100V75H0Z',
  toleft: 'M100 25H50V0L0 50L50 100V75H100Z',
  up: 'M25 100V50H0L50 0L100 50H75V100Z',
  down: 'M25 0V50H0L50 100L100 50H75V0Z',
  star4: 'M50 0L63 37L100 50L63 63L50 100L37 63L0 50L37 37Z',
  star5: 'M50 0L62 36H100L69 59L81 100L50 75L19 100L31 59L0 36H38Z',
  star6: 'M50 0L66 25H100L83 50L100 75H66L50 100L34 75H0L17 50L0 25H34Z',
  talk: 'M30 76.66L20 100L48 79.97A50 40 0 1 0 30 76.66Z',
  cloud: 'M25 74A18 17 0 0 1 12 42A21 20 0 0 1 32 15A24 18 0 0 1 70 12A19 18 0 0 1 90 40A18 18 0 0 1 77 73A20 14 0 0 1 50 77A18 15 0 0 1 25 74ZM20 83A5 5 0 1 0 20.1 83ZM10 94A3 3 0 1 0 10.1 94Z',
  heart: 'M50 100C20 72 0 52 0 28C0 10 12 0 26 0C38 0 46 8 50 18C54 8 62 0 74 0C88 0 100 10 100 28C100 52 80 72 50 100Z',
  lightning: 'M40 0L62 32L54 36L78 62L68 67L100 100L50 75L60 69L30 48L42 42L0 14Z'
}

// Icons for the shapes that have none of their own.
for (const [name, d] of Object.entries({ ...PATHS, curve: 'M0 100C20 -40 80 140 100 0', polygon: 'M10 30L60 0L100 45L70 100L45 60L0 90Z', round: 'M22 8H78A22 22 0 0 1 100 30V70A22 22 0 0 1 78 92H22A22 22 0 0 1 0 70V30A22 22 0 0 1 22 8Z' })) {
  ICONS[`shape-${name}`] = `<g transform="translate(3 3) scale(.18)"><path vector-effect="non-scaling-stroke" d="${d}"/></g>`
}
for (const el of document.querySelectorAll('[data-icon^="shape-"]')) setIcon(el, el.dataset.icon)

// The closed shape between two corners.
function closedShape(tool, points) {
  const [from, to] = points, path = new Path2D()
  const x = Math.min(from.x, to.x), y = Math.min(from.y, to.y), w = Math.abs(to.x - from.x), h = Math.abs(to.y - from.y)
  if (tool === 'rectangle') path.rect(x, y, w, h)
  else if (tool === 'round') path.roundRect(x, y, w, h, Math.min(w, h) * 0.2)
  else if (tool === 'circle') path.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2)
  else if (tool === 'polygon') {
    for (const p of points) path.lineTo(p.x, p.y)
    path.closePath()
  } else if (PATHS[tool]) path.addPath(new Path2D(PATHS[tool]), new DOMMatrix([w / 100, 0, 0, h / 100, x, y]))
  else return null
  return path
}

// Draws on a canvas of its own first, so that parts that cross each other do not become stronger.
function onLayer(pen, points, reach, alpha, work) {
  const m = pen.getTransform(), { width: allW, height: allH } = pen.canvas
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity
  for (const p of points) {
    left = Math.min(left, p.x); right = Math.max(right, p.x)
    top = Math.min(top, p.y); bottom = Math.max(bottom, p.y)
  }
  const x = Math.max(0, Math.floor((left - reach) * m.a + m.e)), y = Math.max(0, Math.floor((top - reach) * m.d + m.f))
  const w = Math.min(allW, Math.ceil((right + reach) * m.a + m.e)) - x, h = Math.min(allH, Math.ceil((bottom + reach) * m.d + m.f)) - y
  if (w <= 0 || h <= 0) return
  const layer = Object.assign(document.createElement('canvas'), { width: w, height: h }), inner = layer.getContext('2d')
  inner.setTransform(m.a, 0, 0, m.d, m.e - x, m.f - y)
  inner.fillStyle = pen.fillStyle
  inner.strokeStyle = pen.strokeStyle
  inner.lineWidth = pen.lineWidth
  work(inner)
  pen.save()
  pen.resetTransform()
  pen.globalAlpha = alpha
  pen.drawImage(layer, x, y)
  pen.restore()
  layer.width = 0
}

// The same numbers every time, so that a mark looks the same after undo.
function dice(seed) {
  let n = seed | 0
  return () => {
    n = n + 0x6D2B79F5 | 0
    let v = Math.imul(n ^ n >>> 15, 1 | n)
    v = v + Math.imul(v ^ v >>> 7, 61 | v) ^ v
    return ((v ^ v >>> 14) >>> 0) / 4294967296
  }
}

// Places along a line with the same distance between them.
function* along(points, gap) {
  yield points[0]
  let left = gap
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], long = Math.hypot(b.x - a.x, b.y - a.y)
    let done = left
    for (; done <= long; done += gap) yield { x: a.x + (b.x - a.x) * done / long, y: a.y + (b.y - a.y) * done / long }
    left = done - long
  }
}

const moved = (points, x, y) => points.map((p) => ({ x: p.x + x, y: p.y + y }))

// A flat pen, held at an angle.
function flatPen(pen, points, size, angle) {
  const x = Math.cos(angle) * size / 2, y = Math.sin(angle) * size / 2
  pen.lineWidth = Math.max(1, size * 0.12)
  pen.lineJoin = 'round'
  pen.beginPath()
  const all = points.length > 1 ? points : [points[0], points[0]]
  for (let i = 1; i < all.length; i++) {
    const a = all[i - 1], b = all[i]
    // Always the same way round, or crossing pieces would make holes.
    const turn = (b.x - a.x) * y - (b.y - a.y) * x < 0 ? -1 : 1
    pen.moveTo(a.x - x * turn, a.y - y * turn)
    pen.lineTo(b.x - x * turn, b.y - y * turn)
    pen.lineTo(b.x + x * turn, b.y + y * turn)
    pen.lineTo(a.x + x * turn, a.y + y * turn)
    pen.closePath()
  }
  pen.fill()
  pen.stroke()
}

// Takes small dots out of a line, like rough paper.
function roughen(pen, points, size, much, seed) {
  const next = dice(seed), grain = Math.max(0.7, size / 14)
  pen.globalCompositeOperation = 'destination-out'
  for (const p of along(points, Math.max(1, size / 5))) {
    for (let i = 0; i < much; i++) pen.fillRect(p.x + (next() - 0.5) * size * 1.1, p.y + (next() - 0.5) * size * 1.1, grain * (0.5 + next()), grain * (0.5 + next()))
  }
}

const BRUSHES = {
  flat: (pen, points, size) => flatPen(pen, points, size, -Math.PI / 4),
  flatpen: (pen, points, size) => flatPen(pen, points, size, Math.PI / 4),
  spray(pen, points, size, seed) {
    const next = dice(seed), dot = Math.max(0.8, size / 40)
    for (const p of along(points, Math.max(1, size / 8))) {
      for (let i = 0; i < 14; i++) {
        const angle = next() * Math.PI * 2, far = Math.sqrt(next()) * size / 2
        pen.fillRect(p.x + Math.cos(angle) * far, p.y + Math.sin(angle) * far, dot, dot)
      }
    }
  },
  oil(pen, points, size, seed) {
    const next = dice(seed), hairs = 16
    for (let i = 0; i < hairs; i++) {
      const angle = next() * Math.PI * 2, far = Math.sqrt(next()) * size * 0.42
      pen.globalAlpha = 0.35 + next() * 0.65
      pen.lineWidth = size * (0.08 + next() * 0.14)
      strokeLine(pen, moved(points, Math.cos(angle) * far, Math.sin(angle) * far))
    }
  },
  crayon(pen, points, size, seed) {
    strokeLine(pen, points)
    roughen(pen, points, size, 9, seed)
  },
  graphite(pen, points, size, seed) {
    pen.globalAlpha = 0.75
    strokeLine(pen, points)
    pen.globalAlpha = 1
    roughen(pen, points, size, 5, seed)
  },
  water(pen, points, size) {
    for (const [part, alpha] of [[1, 0.18], [0.86, 0.14], [0.7, 0.12], [0.5, 0.1]]) {
      pen.lineWidth = size * part
      pen.globalAlpha = alpha
      strokeLine(pen, points)
    }
  }
}
