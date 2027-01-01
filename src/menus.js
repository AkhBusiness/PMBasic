// The menus File, Edit and View, and what lies around the picture: rulers, gridlines and numbers.
const shown = { rulers: false, grid: false, strip: true, ...JSON.parse(localStorage.getItem('shown') ?? '{}') }

function toggle(name) {
  shown[name] = !shown[name]
  localStorage.setItem('shown', JSON.stringify(shown))
  measure()
}

async function leaveFor(work) {
  await close()
  if ($('view').hidden) work()
}

async function setBackground() {
  if (busy || !isLoaded() || !settle()) return
  const { error } = await whileBusy(async () => {
    try {
      return await window.api.setBackground(new Uint8Array(await (await encode('image/jpeg')).arrayBuffer()))
    } catch {
      return { error: 'The desktop background could not be changed.' }
    }
  })
  note(error ?? 'This is the desktop background now.', !!error)
}

function pasteFile() {
  const input = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*' })
  input.addEventListener('change', () => paste(input.files[0]))
  input.click()
}

// What the entries of the menus do, and when they cannot. The others press the button with that name.
const WORK = {
  new: [() => leaveFor(newPicture)],
  open: [() => leaveFor(() => $('openBtn').click())],
  background: [setBackground, () => !isLoaded() || $('printBtn').disabled],
  infoBtn: [() => $('details').showPopover()],
  exit: [() => leaveFor(() => window.api.quit())],
  pasteFile: [pasteFile, () => $('pasteBtn').disabled],
  selectAll: [selectAll, () => $('cropBtn').disabled],
  invert: [invertPart, () => !part],
  deletePart: [deletePart, () => !part],
  seeThrough: [() => { seeThrough = !seeThrough }],
  one: [() => setFull(true), () => !canZoom()],
  fit: [() => setFull(false), () => !zoom],
  rulers: [() => toggle('rulers')],
  grid: [() => toggle('grid')],
  strip: [() => toggle('strip')]
}
for (const [button, menu] of [['fileBtn', 'fileMenu'], ['changeBtn', 'changeMenu'], ['seeBtn', 'seeMenu']]) {
  addMenu($(button), $(menu))
  $(menu).addEventListener('beforetoggle', (e) => {
    if (e.newState !== 'open') return
    for (const entry of $(menu).querySelectorAll('[data-do]')) {
      const name = entry.dataset.do
      entry.disabled = WORK[name] ? !!WORK[name][1]?.() : $(name).disabled
      if (name in shown || name === 'seeThrough') entry.ariaPressed = name in shown ? shown[name] : seeThrough
      if (name === 'saveBtn') entry.firstElementChild.textContent = $(name).tip
    }
  })
  $(menu).addEventListener('click', (e) => {
    const name = e.target.closest('[data-do]')?.dataset.do
    if (!name) return
    $(menu).hidePopover()
    if (WORK[name]) WORK[name][0]()
    else $(name).click()
  })
}

// ---- Around the picture ----

let mouse = null // Where the mouse is on the picture.
function showPlaces() {
  const known = isLoaded()
  $('allSize').textContent = known ? `${width()} × ${height()}` : ''
  $('where').textContent = known && mouse ? `${Math.floor(mouse.x)}, ${Math.floor(mouse.y)}` : ''
  const now = selecting?.inside ?? box
  $('partSize').textContent = now ? `${Math.round(now.w)} × ${Math.round(now.h)}` : ''
  // Their room stays, so the strip beside them never moves away under the mouse.
  for (const id of ['allSize', 'where', 'partSize']) $(id).parentElement.classList.toggle('empty', !$(id).textContent)
}
$('sheet').addEventListener('pointermove', (e) => { mouse = pointAt(e); showPlaces(); drawRulers() })
$('sheet').addEventListener('pointerleave', () => { mouse = null; showPlaces(); drawRulers() })

// A step of 1, 2, 5, 10, 20 and so on, that is wide enough on the screen.
function niceStep(least) {
  for (let n = 1; ; n *= 10) for (const m of [1, 2, 5]) if (n * m >= least) return n * m
}

function showGuides() {
  $('strip').hidden = !shown.strip
  const known = isLoaded()
  $('rulerX').hidden = $('rulerY').hidden = !shown.rulers || !known
  $('around').classList.toggle('ruled', shown.rulers && known)
  $('grid').hidden = !shown.grid || !known
  if (shown.grid && known) {
    const scale = $('sheet').clientWidth / width(), gap = niceStep(8 / scale) * scale
    $('grid').style.backgroundSize = `${gap}px ${gap}px`
  }
  showPlaces()
  drawRulers()
}

function drawRulers() {
  if ($('rulerX').hidden) return
  const sheet = $('sheet').getBoundingClientRect(), scale = sheet.width / width(), color = getComputedStyle($('place')).color
  for (const [id, across] of [['rulerX', true], ['rulerY', false]]) {
    const canvas = $(id), r = canvas.getBoundingClientRect(), long = across ? r.width : r.height
    canvas.width = Math.round(r.width * devicePixelRatio)
    canvas.height = Math.round(r.height * devicePixelRatio)
    const pen = canvas.getContext('2d')
    pen.scale(devicePixelRatio, devicePixelRatio)
    if (!across) pen.transform(0, 1, 1, 0, 0, 0)
    pen.fillStyle = color
    pen.font = '10px "Segoe UI"'
    const begin = across ? sheet.left - r.left : sheet.top - r.top, end = across ? width() : height()
    const step = niceStep(60 / scale), small = step / 10
    for (let n = Math.max(0, Math.ceil(-begin / scale / small)); n * small <= end; n++) {
      const x = begin + n * small * scale
      if (x > long) break
      pen.fillRect(x, n % 10 ? (n % 5 ? 16 : 13) : 0, 1, 20)
      if (n % 10) continue
      pen.save()
      // Upright numbers would not fit, so on the left they are written along the ruler.
      if (across) pen.fillText(n * small, x + 3, 10)
      else {
        pen.transform(0, 1, 1, 0, 0, 0)
        pen.translate(10, x + 3)
        pen.rotate(Math.PI / 2)
        pen.fillText(n * small, 0, 2)
      }
      pen.restore()
    }
    if (!mouse) continue
    pen.fillStyle = getComputedStyle($('box')).outlineColor
    pen.fillRect(begin + (across ? mouse.x : mouse.y) * scale, 0, 1, 20)
  }
}
$('stage').addEventListener('scroll', drawRulers)

document.addEventListener('keydown', (e) => {
  if ($('view').hidden || isAsking() || !e.ctrlKey || e.altKey || e.shiftKey || inText(e)) return
  const name = { KeyR: 'rulers', KeyG: 'grid' }[e.code]
  if (!name) return
  e.preventDefault()
  toggle(name)
})
showLooks()
