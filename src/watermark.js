// Watermark: a text or a small picture on the photo. Its place and size go with the picture,
// so that the same one fits many pictures of different sizes.
let logo = null // The chosen picture.

const isLight = (color) => [1, 3, 5].reduce((sum, i) => sum + parseInt(color.slice(i, i + 2), 16), 0) > 382

// The text or picture by itself, for a photo of this size.
function makeStamp({ text, rtl, color, picture, size }, w, h) {
  const canvas = document.createElement('canvas'), pen = canvas.getContext('2d')
  if (picture) {
    const scale = Math.min(w * size / picture.width, h * size / picture.height)
    canvas.width = Math.max(1, Math.round(picture.width * scale))
    canvas.height = Math.max(1, Math.round(picture.height * scale))
    pen.imageSmoothingQuality = 'high'
    pen.drawImage(picture, 0, 0, canvas.width, canvas.height)
    return canvas
  }
  const measure = (font) => {
    pen.font = fontOf(font)
    pen.direction = rtl ? 'rtl' : 'ltr'
    pen.textAlign = 'left'
    const { actualBoundingBoxLeft: left, actualBoundingBoxRight: right, fontBoundingBoxAscent: up, fontBoundingBoxDescent: down } = pen.measureText(text)
    return { left, up, w: left + right, h: up + down }
  }
  let font = Math.max(w, h) * size * 0.2
  let about = measure(font)
  // A long text becomes smaller instead of leaving the picture.
  font *= Math.min(1, w * 0.92 / about.w, h * 0.92 / about.h)
  about = measure(font)
  const edge = Math.ceil(font * 0.12)
  canvas.width = Math.ceil(about.w) + edge * 2
  canvas.height = Math.ceil(about.h) + edge * 2
  measure(font) // A new size of the canvas forgets the font.
  // A soft edge, so that it can be read on a part of the same color too.
  pen.shadowColor = isLight(color) ? 'rgb(0 0 0 / .6)' : 'rgb(255 255 255 / .6)'
  pen.shadowBlur = font * 0.1
  pen.fillStyle = color
  pen.fillText(text, about.left + edge, about.up + edge)
  return canvas
}

function drawWatermark(pen, mark, w, h) {
  const stamp = makeStamp(mark, w, h), { width: sw, height: sh } = stamp
  pen.save()
  pen.globalAlpha = mark.strength
  if (mark.place === 'all') {
    const reach = Math.hypot(w, h) / 2, stepX = sw * 1.4, stepY = Math.max(sh * 2.5, sw * 0.4)
    pen.translate(w / 2, h / 2)
    pen.rotate(-Math.PI / 6)
    for (let row = -Math.ceil(reach / stepY); row * stepY < reach + sh; row++) {
      for (let x = -reach - sw + (row % 2 ? stepX / 2 : 0); x < reach; x += stepX) pen.drawImage(stamp, x, row * stepY - sh / 2)
    }
  } else {
    const [down, across] = mark.place.split(' '), margin = Math.min(w, h) * 0.03
    const x = { left: margin, center: (w - sw) / 2, right: w - sw - margin }[across]
    const y = { top: margin, middle: (h - sh) / 2, bottom: h - sh - margin }[down]
    pen.drawImage(stamp, Math.round(x), Math.round(y))
  }
  pen.restore()
  stamp.width = 0
}

// ---- The tool ----

// What is chosen now, or null when there is no text or picture yet.
function watermarkStep() {
  const text = $('stampText').value.trim(), withPicture = $('stampKind').value === 'picture'
  if (withPicture ? !logo : !text) return null
  return {
    type: 'watermark',
    ...(withPicture ? { picture: logo } : { text, rtl: isRtl(text), color: $('stampColor').value }),
    place: $('stampPlace').value,
    size: Number($('stampSize').value) / 100,
    strength: Number($('stampStrength').value) / 100
  }
}

// Shows it on a clear canvas over the picture, as sharp as the screen.
function showWatermark() {
  if (mode !== 'watermark') return
  const withPicture = $('stampKind').value === 'picture'
  $('stampText').hidden = $('stampColorRow').hidden = withPicture
  $('stampPictureBtn').hidden = !withPicture
  for (const button of $('stampKinds').querySelectorAll('button')) button.ariaPressed = button.dataset.kind === $('stampKind').value
  for (const button of $('placeMenu').querySelectorAll('button')) button.ariaPressed = button.dataset.place === $('stampPlace').value
  const { clientWidth, clientHeight } = $('sheet'), tryout = $('tryout')
  tryout.width = Math.max(1, Math.round(clientWidth * devicePixelRatio))
  tryout.height = Math.max(1, Math.round(clientHeight * devicePixelRatio))
  const step = watermarkStep()
  if (step) drawWatermark(tryout.getContext('2d'), step, tryout.width, tryout.height)
}

function chooseLogo() {
  const input = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*' })
  input.addEventListener('change', async () => {
    const picture = await createImageBitmap(input.files[0]).catch(() => null)
    note(picture ? '' : 'This picture cannot be used here. Choose a PNG, JPG or WebP.', !picture)
    if (picture) logo = picture
    showWatermark()
  })
  input.click()
}

$('markBtn').addEventListener('click', () => { enter('watermark'); showWatermark(); $('stampText').focus() })
function setStamp(id, value) {
  $(id).value = value
  $(id).dispatchEvent(new Event('input'))
}
$('stampKinds').addEventListener('click', (e) => { if (e.target.dataset.kind) setStamp('stampKind', e.target.dataset.kind) })
$('placeMenu').addEventListener('click', (e) => {
  if (!e.target.dataset.place) return
  setStamp('stampPlace', e.target.dataset.place)
  $('placeMenu').hidePopover()
})
addMenu($('stampPlaceBtn'), $('placeMenu'))
$('stampPictureBtn').addEventListener('click', chooseLogo)
for (const id of ['stampKind', 'stampText', 'stampColor', 'stampPlace', 'stampSize', 'stampStrength']) $(id).addEventListener('input', () => { note(''); showWatermark() })
