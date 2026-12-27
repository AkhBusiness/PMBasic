// The second screen: one picture, in the window or in full size.
let at = 0
let full = false

function showPicture(index) {
  at = index
  const { name, path } = here.pictures[at]
  $('home').hidden = true
  $('view').hidden = false
  $('name').textContent = $('name').title = name
  $('place').textContent = t('{n} of {total}', { n: at + 1, total: here.pictures.length })
  $('previousBtn').disabled = at === 0
  $('nextBtn').disabled = at === here.pictures.length - 1
  $('viewMessage').hidden = true
  $('picture').hidden = false
  $('sizeBtn').disabled = true
  setFull(false)
  $('picture').src = window.api.picture(path)
}

function step(by) {
  if (here.pictures[at + by]) showPicture(at + by)
}

function close() {
  $('view').hidden = true
  $('home').hidden = false
  $('picture').removeAttribute('src')
  const button = $('items').children[here.folders.length + at].firstChild
  button.scrollIntoView({ block: 'center' })
  button.focus({ preventScroll: true })
}

// Full size is one dot of the picture on one dot of the screen, also when Windows enlarges everything.
const fullWidth = () => $('picture').naturalWidth / devicePixelRatio
const fullHeight = () => $('picture').naturalHeight / devicePixelRatio

function setFull(on) {
  full = on
  const stage = $('stage')
  stage.classList.toggle('full', full)
  $('sizeBtn').textContent = t(full ? 'Fit to window' : 'Full size')
  measure()
  if (full) stage.scrollTo((stage.scrollWidth - stage.clientWidth) / 2 * (language === 'ar' ? -1 : 1), (stage.scrollHeight - stage.clientHeight) / 2)
}

// In the window, a picture is made smaller to fit but never larger. When it already fits in full size,
// there is nothing to switch.
function measure() {
  const known = $('picture').complete && $('picture').naturalWidth > 0
  const { clientWidth, clientHeight } = $('stage')
  const scale = Math.min(1, clientWidth / fullWidth(), clientHeight / fullHeight())
  $('picture').style.width = known ? `${fullWidth() * (full ? 1 : scale)}px` : ''
  $('sizeBtn').disabled = !known || (scale === 1 && !full)
}

$('picture').addEventListener('load', measure)
$('picture').addEventListener('error', () => {
  $('picture').hidden = true
  $('viewMessage').textContent = t('This picture could not be opened. It may be damaged, deleted or moved.')
  $('viewMessage').hidden = false
})
window.addEventListener('resize', () => { if (!$('view').hidden) measure() })

$('backBtn').addEventListener('click', close)
$('previousBtn').addEventListener('click', () => step(-1))
$('nextBtn').addEventListener('click', () => step(1))
$('sizeBtn').addEventListener('click', () => setFull(!full))
$('picture').addEventListener('dblclick', () => { if (!$('sizeBtn').disabled) setFull(!full) })

// A large picture is moved by dragging it.
$('picture').addEventListener('pointerdown', (e) => {
  if (!full || e.button !== 0) return
  $('picture').setPointerCapture(e.pointerId)
})
$('picture').addEventListener('pointermove', (e) => {
  if ($('picture').hasPointerCapture(e.pointerId)) $('stage').scrollBy(-e.movementX, -e.movementY)
})

document.addEventListener('keydown', (e) => {
  if ($('view').hidden) return
  // In Arabic the next picture is on the left, like its button.
  const forward = language === 'ar' ? 'ArrowLeft' : 'ArrowRight'
  if (e.key === 'Escape') close()
  else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    e.preventDefault()
    step(e.key === forward ? 1 : -1)
  }
})
