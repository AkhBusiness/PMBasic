// Printing: every picture on a page of its own, as large as fits. The window for the printer, paper and copies
// is the one of Windows' own browser part.
const PAPER_DOTS = 3508 // The long side of A4 with 300 dots per inch. More cannot be seen.

// A page with the picture of this address.
async function makePage(src) {
  const picture = new Image()
  await new Promise((done, failed) => Object.assign(picture, { onload: done, onerror: failed, src }))
  // A small one would look bad on a whole page, so it is made larger only up to 72 dots per inch.
  picture.style.maxWidth = `${picture.naturalWidth / 72}in`
  picture.style.maxHeight = `${picture.naturalHeight / 72}in`
  const page = document.createElement('div')
  page.append(picture)
  return page
}

// The picture on the screen, with its edits, on white and not larger than paper needs.
async function pageNow() {
  const scale = Math.min(1, PAPER_DOTS / Math.max(width(), height()))
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(width() * scale)), height: Math.max(1, Math.round(height() * scale)) })
  const pen = canvas.getContext('2d')
  pen.imageSmoothingQuality = 'high'
  pen.fillStyle = '#fff'
  pen.fillRect(0, 0, canvas.width, canvas.height)
  pen.drawImage(edited ?? $('picture'), 0, 0, canvas.width, canvas.height)
  const blob = await toBlob(canvas, 'image/jpeg')
  canvas.width = 0
  return makePage(URL.createObjectURL(blob))
}

const direction = new CSSStyleSheet()
document.adoptedStyleSheets.push(direction)

// Opens the print window, and waits until it is closed.
async function printPages(pages) {
  const isWide = (page) => page.firstChild.naturalWidth > page.firstChild.naturalHeight
  // The paper lies as most of the pictures do. The others are turned, so that they are as large.
  const wide = pages.filter(isWide).length > pages.length / 2
  for (const page of pages) page.classList.toggle('turned', isWide(page) !== wide)
  direction.replaceSync(`@page { margin: 0; size: ${wide ? 'landscape' : 'portrait'}; }`)
  $('paper').replaceChildren(...pages)
  const closed = new Promise((done) => addEventListener('afterprint', done, { once: true }))
  window.print()
  await closed
  $('paper').replaceChildren()
}

function printOne() {
  if (busy || many || !isLoaded() || $('printBtn').disabled || !settle()) return
  note('')
  return whileBusy(async () => {
    try {
      const page = await pageNow()
      await printPages([page])
      URL.revokeObjectURL(page.firstChild.src)
    } catch {
      note('This picture could not be printed.', true)
    }
  })
}

async function printChosen() {
  const list = here.pictures.filter((p) => chosen.has(p.path))
  if (!list.length || working) return
  openWork('print', 'Print pictures: {n}', list.length)
  startWork(list.length)
  const pages = [], failed = []
  let next = 0, done = 0
  const lane = async () => {
    while (next < list.length && !stopAsked) {
      const n = next++
      try {
        pages[n] = await makePage(window.api.paper(list[n].path))
      } catch {
        failed.push({ name: list[n].name, text: 'This picture could not be read. It may be damaged.' })
      }
      showProgress(++done)
    }
  }
  await Promise.all([lane(), lane(), lane(), lane()])
  endWork()
  const ready = pages.filter(Boolean)
  if (failed.length) showResult({ made: ready.length, failed, notes: [] })
  if (ready.length && !stopAsked) await printPages(ready)
  if (!failed.length) closeConvert()
}

$('printBtn').addEventListener('click', printOne)
$('printChosenBtn').addEventListener('click', printChosen)
// Without this, Ctrl+P would print the window of the app.
document.addEventListener('keydown', (e) => {
  if (!e.ctrlKey || e.altKey || e.shiftKey || e.code !== 'KeyP') return
  e.preventDefault()
  if (isAsking()) return
  if (!$('view').hidden) printOne()
  else if (!$('home').hidden) printChosen()
})
