// The first screen: the folders and pictures of one folder.
const $ = (id) => document.getElementById(id)
const FOLDER = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8z"/></svg>'
let here = null
const chosen = new Set() // The paths of the ticked pictures.
let lastTicked = null

let message = ['', false]
function say(text, isError = false, values) {
  message = [text, isError, values]
  $('message').textContent = t(text, values)
  $('message').classList.toggle('error', isError)
  $('message').hidden = !text
}

// 2.jpg comes before 10.jpg.
const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
// The ending counts last, so that "a - edited.jpg" comes after "a.jpg".
const stem = (name) => name.replace(/\.[^.]*$/, '')
const compareNames = (a, b) => byName.compare(stem(a.name), stem(b.name)) || byName.compare(a.name, b.name)

// How the list is sorted: name, date or size, with a minus for the other way round.
let order = localStorage.getItem('order') ?? 'name'
function sorted(entries, isFolder) {
  const by = order.replace('-', ''), way = order.startsWith('-') ? -1 : 1
  if (by === 'name' || (by === 'size' && isFolder)) return [...entries].sort((a, b) => compareNames(a, b) * (by === 'name' ? way : 1))
  const value = by === 'size' ? (e) => e.size : (e) => BigInt(e.changed)
  return [...entries].sort((a, b) => (value(a) < value(b) ? -way : value(a) > value(b) ? way : compareNames(a, b)))
}

let asked = 0
async function openFolder(folder) {
  const mine = ++asked
  const { value, error } = await window.api.open(folder)
  if (mine !== asked) return // Another folder was opened meanwhile.
  if (error) return say(error, true)
  chosen.clear()
  renamed = null
  $('searchText').value = ''
  $('searchText').hidden = true
  showFolder(value)
  $('list').scrollTop = 0
}

// Reads the same folder again, after a picture was added to it.
async function refresh() {
  const { value } = await window.api.open(here.path)
  if (!value) return
  showFolder(value)
}

function showFolder(value) {
  here = { ...value, all: value }
  $('path').textContent = $('path').title = value.path
  $('upBtn').disabled = !value.parent
  showItems()
}

// The folders and pictures that fit the search, in the wanted order.
function showItems() {
  const plain = (text) => text.normalize().toLowerCase(), wanted = plain($('searchText').value.trim())
  const fitting = (entries) => entries.filter((e) => plain(e.name).includes(wanted))
  here.folders = sorted(fitting(here.all.folders), true)
  here.pictures = sorted(fitting(here.all.pictures))
  // What cannot be seen is not chosen, so that nothing happens to it by mistake.
  const listed = new Set(here.pictures.map((p) => p.path))
  for (const path of chosen) if (!listed.has(path)) chosen.delete(path)
  lastTicked = null
  $('items').replaceChildren(
    ...here.folders.map((f) => tile(f, folderPicture(), () => openFolder(f.path))),
    ...here.pictures.map((p, i) => withTick(tile(p, preview(p), () => showPicture(i)), p, i))
  )
  showChosen()
  say(here.pictures.length || (wanted && here.folders.length) ? '' : wanted ? 'Nothing was found.' : 'There are no pictures in this folder.')
}

function tile({ name }, picture, open) {
  const item = document.createElement('li')
  const button = Object.assign(document.createElement('button'), { type: 'button', title: name })
  const thumb = Object.assign(document.createElement('span'), { className: 'thumb' })
  const label = Object.assign(document.createElement('span'), { className: 'label', textContent: name, dir: 'auto' })
  thumb.append(picture)
  button.append(thumb, label)
  button.addEventListener('click', open)
  item.append(button)
  return item
}

function withTick(item, { name, path }, index) {
  const tick = Object.assign(document.createElement('input'), { type: 'checkbox', className: 'tick', ariaLabel: name, checked: chosen.has(path) })
  tick.addEventListener('click', (e) => {
    // With Shift, everything from the last one to this one, as in Windows.
    const from = e.shiftKey && lastTicked !== null ? Math.min(lastTicked, index) : index
    const to = e.shiftKey && lastTicked !== null ? Math.max(lastTicked, index) : index
    for (const p of here.pictures.slice(from, to + 1)) {
      if (tick.checked) chosen.add(p.path)
      else chosen.delete(p.path)
    }
    lastTicked = index
    showChosen()
  })
  item.append(tick)
  return item
}

function showChosen() {
  const total = here.pictures.length
  $('chosen').textContent = chosen.size ? t('Chosen: {n} of {total}', { n: chosen.size, total }) : t('Pictures: {n}', { n: total })
  $('noneBtn').disabled = $('convertBtn').disabled = !chosen.size
  $('renameBtn').disabled = $('printChosenBtn').disabled = $('deleteChosenBtn').disabled = !chosen.size
  $('togetherBtn').disabled = chosen.size < 2
  $('unrenameBtn').hidden = !renamed
  $('allBtn').disabled = chosen.size === total
  document.querySelectorAll('.tick').forEach((tick, i) => {
    tick.checked = chosen.has(here.pictures[i].path)
    tick.parentElement.classList.toggle('chosen', tick.checked)
  })
}

function folderPicture() {
  const holder = document.createElement('template')
  holder.innerHTML = FOLDER
  return holder.content
}

function preview({ path }) {
  const img = Object.assign(document.createElement('img'), { alt: '', loading: 'lazy' })
  // Windows has no preview for some files. The picture itself does then.
  img.addEventListener('error', () => {
    img.addEventListener('error', () => { img.hidden = true }, { once: true })
    img.src = window.api.picture(path)
  }, { once: true })
  img.src = window.api.preview(path)
  return img
}

function setLanguage(code) {
  language = code
  translatePage()
  setName($('languageBtn'), code === 'ar' ? 'English' : 'العربية')
  $('searchText').dir = 'auto'
  if (here) showChosen()
  showNews()
  say(...message)
}

// ---- New versions ----

let newer = null
function showNews() {
  $('news').hidden = !newer
  $('newsText').textContent = newer ? t('PMBasic {version} is available.', { version: newer }) : ''
}

function isNewer(a, b) {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number))
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]
  return false
}

// Says nothing when it does not work: being offline is no reason to bother anyone.
async function checkVersion() {
  try {
    const { value: current } = await window.api.version()
    const r = await fetch('https://api.github.com/repos/AkhBusiness/PMBasic/releases/latest', { cache: 'no-store' })
    const latest = r.ok && /^v?(\d+\.\d+\.\d+)$/.exec((await r.json()).tag_name)?.[1]
    if (latest && isNewer(latest, current)) newer = latest
  } catch { return }
  showNews()
}

$('getBtn').addEventListener('click', async () => {
  const { error } = await window.api.openRelease()
  if (error) say(error, true)
})
$('laterBtn').addEventListener('click', () => { newer = null; showNews() })

$('allBtn').addEventListener('click', () => { here.pictures.forEach((p) => chosen.add(p.path)); showChosen() })
$('noneBtn').addEventListener('click', () => { chosen.clear(); showChosen() })
$('upBtn').addEventListener('click', () => openFolder(here.parent))
$('openBtn').addEventListener('click', async () => {
  const { value } = await window.api.chooseFolder(here?.path)
  if (value) openFolder(value)
})
// An empty white picture in this folder, to draw on.
async function newPicture() {
  const { value, error } = await window.api.newPicture(here.path, t('Drawing'))
  if (error) return say(error, true)
  fresh.add(value)
  $('searchText').value = ''
  $('searchText').hidden = true
  await refresh()
  const index = here.pictures.findIndex((p) => p.path === value)
  if (index < 0) return
  showPicture(index)
  $('picture').addEventListener('load', () => chooseTool('pencil'), { once: true })
}
$('newBtn').addEventListener('click', newPicture)
$('languageBtn').addEventListener('click', async () => {
  setLanguage(language === 'ar' ? 'en' : 'ar')
  const { error } = await window.api.setLanguage(language)
  if (error) say(error, true)
})

// ---- Search, order and size of the previews ----

$('searchBtn').addEventListener('click', () => {
  const field = $('searchText')
  field.hidden = !field.hidden
  if (!field.hidden) return field.focus()
  if (!field.value) return
  field.value = ''
  showItems()
})
$('searchText').addEventListener('input', () => { if (here) showItems() })
document.addEventListener('keydown', (e) => {
  if ($('home').hidden || isAsking()) return
  if (e.key === 'Escape' && e.target === $('searchText')) $('searchBtn').click()
  if (!e.ctrlKey || e.altKey || e.shiftKey || e.code !== 'KeyF') return
  e.preventDefault()
  $('searchText').hidden = false
  $('searchText').select()
})

function showOrder() {
  for (const button of $('sortMenu').children) button.ariaPressed = button.dataset.sort === order
}
$('sortMenu').addEventListener('click', (e) => {
  if (!e.target.dataset.sort) return
  order = e.target.dataset.sort
  localStorage.setItem('order', order)
  $('sortMenu').hidePopover()
  showOrder()
  if (here) showItems()
})

function setTiles(size) {
  $('items').style.setProperty('--tile', `${size}px`)
  for (const button of $('tilesMenu').children) button.ariaPressed = button.dataset.tiles === size
}
$('tilesMenu').addEventListener('click', (e) => {
  if (!e.target.dataset.tiles) return
  localStorage.setItem('tiles', e.target.dataset.tiles)
  setTiles(e.target.dataset.tiles)
  $('tilesMenu').hidePopover()
})
addMenu($('sortBtn'), $('sortMenu'))
addMenu($('tilesBtn'), $('tilesMenu'))
showOrder()
setTiles(localStorage.getItem('tiles') ?? '150')

async function start() {
  const { value: known } = await window.api.language()
  setLanguage(known ?? (navigator.language.startsWith('ar') ? 'ar' : 'en'))
  $('upBtn').disabled = true
  openFolder()
  checkVersion()
}
start()
