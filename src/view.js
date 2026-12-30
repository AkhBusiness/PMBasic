// The second screen: one picture, in the window or in full size.
let at = 0
let full = false
let many = null // The pictures that are edited together, or null.

function note(text, isError = false, values) {
  $('note').textContent = $('note').title = t(text, values)
  $('note').classList.toggle('error', isError)
}

const isLoaded = () => $('picture').complete && $('picture').naturalWidth > 0

function showPicture(index) {
  at = index
  const { name, path } = here.pictures[at]
  $('home').hidden = true
  $('view').hidden = false
  $('name').textContent = $('name').title = name
  if (many) $('name').textContent = t('Edit together: {n}', { n: many.length })
  $('place').textContent = t('{n} of {total}', { n: at + 1, total: here.pictures.length })
  $('viewMessage').hidden = true
  $('sheet').hidden = $('picture').hidden = false
  note('')
  $('picture').src = window.api.picture(path)
  setFull(false)
  showTools()
}

function showSteps() {
  const wait = !!mode || busy
  $('previousBtn').disabled = wait || at === 0
  $('nextBtn').disabled = wait || at >= here.pictures.length - 1
}

async function step(by) {
  // Saving adds a file to the list, so the place is looked up again.
  const path = here.pictures[at + by]?.path
  if (!path || mode || many || !(await mayLeave())) return
  const index = here.pictures.findIndex((p) => p.path === path)
  if (index >= 0) showPicture(index)
  else close()
}

async function close() {
  if (!(await mayLeave())) return
  many = null
  $('view').hidden = true
  $('home').hidden = false
  $('picture').removeAttribute('src')
  const button = $('items').children[here.folders.length + at]?.firstChild
  button?.scrollIntoView({ block: 'center' })
  button?.focus({ preventScroll: true })
}

function setFull(on) {
  full = on
  const stage = $('stage')
  stage.classList.toggle('full', full)
  $('sizeBtn').textContent = t(full ? 'Fit to window' : 'Full size')
  measure()
  if (full) stage.scrollTo((stage.scrollWidth - stage.clientWidth) / 2 * (language === 'ar' ? -1 : 1), (stage.scrollHeight - stage.clientHeight) / 2)
}

// Full size is one dot of the picture on one dot of the screen, also when Windows enlarges everything.
// In the window, a picture is made smaller to fit but never larger. When it already fits in full size,
// there is nothing to switch.
function measure() {
  const known = isLoaded()
  const w = width() / devicePixelRatio, h = height() / devicePixelRatio
  const { clientWidth, clientHeight } = $('stage')
  const scale = Math.min(1, clientWidth / w, clientHeight / h)
  $('sheet').style.width = known ? `${w * (full ? 1 : scale)}px` : ''
  $('sheet').style.height = known ? `${h * (full ? 1 : scale)}px` : ''
  $('sizeBtn').disabled = !known || (!!mode && !atOnce()) || (scale === 1 && !full)
  if (mode === 'rotate') showAngle()
  placeText()
  showWatermark()
}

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
$('sizeBtn').addEventListener('click', () => setFull(!full))
$('sheet').addEventListener('dblclick', () => { if (!mode && !$('sizeBtn').disabled) setFull(!full) })

// A large picture is moved by dragging it.
$('sheet').addEventListener('pointerdown', (e) => {
  if (full && mode !== 'draw' && e.button === 0) $('sheet').setPointerCapture(e.pointerId)
})
$('sheet').addEventListener('pointermove', (e) => {
  if (full && mode !== 'draw' && $('sheet').hasPointerCapture(e.pointerId)) $('stage').scrollBy(-e.movementX, -e.movementY)
})

document.addEventListener('keydown', (e) => {
  if ($('view').hidden || $('ask').open) return
  // In Arabic the next picture is on the left, like its button.
  const forward = language === 'ar' ? 'ArrowLeft' : 'ArrowRight'
  if (e.key === 'Escape') {
    if (atOnce()) $('applyBtn').click()
    else if (mode) $('cancelBtn').click()
    else close()
  } else if (!mode && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
    e.preventDefault()
    step(e.key === forward ? 1 : -1)
  }
})
