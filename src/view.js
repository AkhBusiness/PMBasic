// The second screen: one picture, in the window or in full size.
let at = 0
let showing = null // The path of the picture.
let zoom = null // Dots of the screen for a dot of the picture, or null to fit in the window.
let fit = 1 // The zoom at which it fits.
const LARGEST = 8
let many = null // The pictures that are edited together, or null.

function note(text, isError = false, values) {
  if (text) setScreen(false) // Its place is not shown there.
  $('note').textContent = $('note').title = t(text, values)
  $('note').classList.toggle('error', isError)
}

const isLoaded = () => $('picture').complete && $('picture').naturalWidth > 0

function showPicture(index) {
  at = index
  const { name, path } = here.pictures[at]
  showing = path
  $('home').hidden = true
  $('view').hidden = false
  $('name').textContent = $('name').title = name
  if (many) $('name').textContent = t('Edit together: {n}', { n: many.length })
  const total = here.pictures.length
  $('place').textContent = t('{n} of {total}', { n: at + 1, total })
  $('place').style.minWidth = `${t('{n} of {total}', { n: total, total }).length}ch`
  $('viewMessage').hidden = true
  $('sheet').hidden = $('picture').hidden = false
  note('')
  $('picture').src = window.api.picture(path)
  setFull(false)
  showStrip()
  showTools()
}

function showSteps() {
  const wait = (!!mode && !atOnce()) || busy
  $('previousBtn').disabled = wait || at === 0
  $('nextBtn').disabled = wait || at >= here.pictures.length - 1
  $('strip').inert = wait
  $('screenBtn').disabled = wait
}

// The small pictures at the bottom.
let stripOf = null
function showStrip() {
  if (many) return
  if (stripOf !== here.pictures) {
    stripOf = here.pictures
    $('strip').replaceChildren(...stripOf.map((p) => {
      const button = Object.assign(document.createElement('button'), { type: 'button', title: p.name, ariaLabel: p.name })
      button.append(preview(p))
      button.addEventListener('click', () => goTo(p.path))
      return button
    }))
  }
  for (const old of $('strip').querySelectorAll('[aria-current]')) old.ariaCurrent = null
  const now = $('strip').children[at]
  now.ariaCurrent = 'true'
  const { left, width: w } = now.getBoundingClientRect(), all = $('strip').getBoundingClientRect()
  $('strip').scrollBy(left + w / 2 - all.left - all.width / 2, 0)
}

const step = (by) => goTo(here.pictures[at + by]?.path)

async function goTo(path) {
  if (!path || path === showing || (mode && !atOnce()) || many || !(await mayLeave())) return
  // Saving adds a file to the list, so the place is looked up again.
  const index = here.pictures.findIndex((p) => p.path === path)
  if (index >= 0) showPicture(index)
  else close()
}

async function close() {
  if (!(await mayLeave())) return
  many = null
  setScreen(false)
  $('view').hidden = true
  $('home').hidden = false
  $('picture').removeAttribute('src')
  const index = here.pictures.findIndex((p) => p.path === showing)
  const button = $('items').children[here.folders.length + (index < 0 ? at : index)]?.firstChild
  button?.scrollIntoView({ block: 'center' })
  button?.focus({ preventScroll: true })
}

// ---- Zoom ----

function setFull(on) {
  zoom = on ? 1 : null
  measure()
  const stage = $('stage')
  if (zoom) stage.scrollTo((stage.scrollWidth - stage.clientWidth) / 2, (stage.scrollHeight - stage.clientHeight) / 2)
}

const canZoom = () => isLoaded() && (!mode || atOnce())

// The point of the picture at this place of the window stays there.
function zoomTo(value, x, y) {
  if (!canZoom()) return
  const stage = $('stage').getBoundingClientRect(), before = $('sheet').getBoundingClientRect()
  x ??= stage.left + stage.width / 2
  y ??= stage.top + stage.height / 2
  const part = (n) => Math.min(1, Math.max(0, n))
  const across = part((x - before.left) / before.width), down = part((y - before.top) / before.height)
  zoom = Math.min(LARGEST, value)
  measure()
  const after = $('sheet').getBoundingClientRect()
  $('stage').scrollBy(after.left + across * after.width - x, after.top + down * after.height - y)
}

// At a zoom of 1, a dot of the picture is a dot of the screen, also when Windows enlarges everything.
// To fit in the window, a picture is made smaller but never larger, and it is never shown smaller than that.
function measure() {
  const known = isLoaded(), stage = $('stage')
  const w = width() / devicePixelRatio, h = height() / devicePixelRatio
  fit = Math.min(1, stage.offsetWidth / w, stage.offsetHeight / h)
  if (zoom <= fit) zoom = null
  const now = zoom ?? fit
  stage.classList.toggle('full', !!zoom)
  $('sheet').style.width = known ? `${w * now}px` : ''
  $('sheet').style.height = known ? `${h * now}px` : ''
  $('sizeBtn').disabled = !canZoom() || (fit === 1 && !zoom)
  setIcon($('sizeBtn'), zoom ? 'arrows-minimize' : 'relation-one-to-one')
  setName($('sizeBtn'), zoom ? 'Fit to window' : 'Full size')
  $('zoom').disabled = !canZoom()
  $('inBtn').disabled = !canZoom() || now >= LARGEST
  $('outBtn').disabled = !canZoom() || !zoom
  $('zoom').value = 100 * Math.log(now / fit) / Math.log(LARGEST / fit)
  $('zoomNow').textContent = known ? `${Math.round(now * 100)}%` : ''
  if (mode === 'rotate') showAngle()
  placeText()
  showWatermark()
  if (drawing && !held) {
    startLive()
    showLive()
  }
  showGuides()
}

const zoomBy = (times, x, y) => zoomTo((zoom ?? fit) * times, x, y)
$('inBtn').addEventListener('click', () => zoomBy(1.25))
$('outBtn').addEventListener('click', () => zoomBy(0.8))
$('zoom').addEventListener('input', () => zoomTo(fit * (LARGEST / fit) ** ($('zoom').value / 100)))
// While drawing, the wheel moves the picture, and zooms only with Ctrl.
$('stage').addEventListener('wheel', (e) => {
  if (mode && !e.ctrlKey) return
  e.preventDefault()
  zoomBy(Math.exp(-e.deltaY * 0.002), e.clientX, e.clientY)
}, { passive: false })

// ---- Full screen ----

let screenIsFull = false
async function setScreen(on) {
  if (on === screenIsFull || (on && ($('screenBtn').disabled || !settle()))) return
  screenIsFull = on
  const { error } = await window.api.fullScreen(on)
  if (error) {
    screenIsFull = false
    note(error, true)
  }
  on = screenIsFull
  document.body.classList.toggle('screen', on)
  $('exitBtn').hidden = !on
}
$('screenBtn').addEventListener('click', () => setScreen(true))
$('exitBtn').addEventListener('click', () => setScreen(false))

// ---- Details ----

function showDetails(about) {
  const { size, changed } = here.all.pictures.find((p) => p.path === showing)
  const date = (value) => new Intl.DateTimeFormat(language === 'ar' ? 'ar-u-ca-gregory-nu-latn' : undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(value)
  const [year, month, ...rest] = (about?.taken ?? '').split(/\D+/).map(Number)
  const taken = new Date(year, month - 1, ...rest)
  const rows = [
    ['Taken', isNaN(taken) ? '' : date(taken)],
    ['Camera', about?.camera],
    // Of the file, and not of what the edits made of it.
    ['Width × height', isLoaded() && `${$('picture').naturalWidth} × ${$('picture').naturalHeight}`],
    ['File size', size < 1e6 ? t('{n} KB', { n: Math.ceil(size / 1e3) }) : t('{n} MB', { n: Math.round(size / 1e5) / 10 })],
    // Windows counts from the year 1601, in parts of ten million.
    ['Last changed', date(Number(BigInt(changed) / 10000n) - 11644473600000)]
  ]
  $('details').replaceChildren(...rows.filter(([, value]) => value).flatMap(([name, value]) => [
    Object.assign(document.createElement('dt'), { textContent: t(name) }),
    Object.assign(document.createElement('dd'), { textContent: value, dir: 'auto' })
  ]))
}
addMenu($('infoBtn'), $('details'))
$('details').addEventListener('beforetoggle', async (e) => {
  if (e.newState !== 'open') return
  const path = showing
  showDetails()
  const { value } = await window.api.details(path)
  if (value && path === showing) showDetails(value)
})

$('picture').addEventListener('load', () => { measure(); showTools() })
$('picture').addEventListener('error', () => {
  if ($('view').hidden) return
  // Any of them can show the edits.
  const other = many?.[many.indexOf(here.pictures[at]) + 1]
  if (other) return showPicture(here.pictures.indexOf(other))
  $('sheet').hidden = true
  $('viewMessage').textContent = t('This picture could not be opened. It may be damaged, deleted or moved.')
  $('viewMessage').hidden = false
  showTools()
})
new ResizeObserver(() => { if (!$('view').hidden) measure() }).observe($('stage'))

$('backBtn').addEventListener('click', close)
$('previousBtn').addEventListener('click', () => step(-1))
$('nextBtn').addEventListener('click', () => step(1))
$('sizeBtn').addEventListener('click', () => setFull(!zoom))
$('sheet').addEventListener('dblclick', () => { if (!mode && !$('sizeBtn').disabled) setFull(!zoom) })

// A large picture is moved by dragging it.
$('sheet').addEventListener('pointerdown', (e) => {
  if (zoom && mode !== 'draw' && mode !== 'select' && e.button === 0) $('sheet').setPointerCapture(e.pointerId)
})
$('sheet').addEventListener('pointermove', (e) => {
  if (zoom && mode !== 'draw' && mode !== 'select' && $('sheet').hasPointerCapture(e.pointerId)) $('stage').scrollBy(-e.movementX, -e.movementY)
})

document.addEventListener('keydown', (e) => {
  if ($('view').hidden || isAsking() || menuIsOpen()) return
  if (e.key === 'F11') {
    e.preventDefault()
    return setScreen(!screenIsFull)
  }
  // By place on the keyboard, so that they work with Arabic letters too.
  const work = e.ctrlKey && !e.altKey && { Equal: () => zoomBy(1.25), NumpadAdd: () => zoomBy(1.25), Minus: () => zoomBy(0.8), NumpadSubtract: () => zoomBy(0.8), Digit0: () => setFull(false), Numpad0: () => setFull(false) }[e.code]
  if (work) {
    e.preventDefault()
    if (canZoom()) work()
    return
  }
  if (e.key === 'Escape') {
    if (screenIsFull) setScreen(false)
    else if (atOnce()) $('applyBtn').click()
    else if (mode) $('cancelBtn').click()
    else close()
  } else if (!mode && !e.target.matches('input') && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
    e.preventDefault()
    step(e.key === 'ArrowRight' ? 1 : -1)
  }
})
