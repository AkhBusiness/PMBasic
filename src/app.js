// The first screen: the folders and pictures of one folder.
const $ = (id) => document.getElementById(id)
const FOLDER = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8z"/></svg>'
let here = null
const chosen = new Set() // The paths of the ticked pictures.
let lastTicked = null

let message = ['', false]
function say(text, isError = false) {
  message = [text, isError]
  $('message').textContent = t(text)
  $('message').classList.toggle('error', isError)
  $('message').hidden = !text
}

// 2.jpg comes before 10.jpg.
const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
// The ending counts last, so that "a - edited.jpg" comes after "a.jpg".
const stem = (name) => name.replace(/\.[^.]*$/, '')
const sorted = (entries) => entries.sort((a, b) => byName.compare(stem(a.name), stem(b.name)) || byName.compare(a.name, b.name))

let asked = 0
async function openFolder(folder) {
  const mine = ++asked
  const { value, error } = await window.api.open(folder)
  if (mine !== asked) return // Another folder was opened meanwhile.
  if (error) return say(error, true)
  chosen.clear()
  lastTicked = renamed = null
  showFolder(value)
  $('home').scrollTop = 0
}

// Reads the same folder again, after a picture was added to it.
async function refresh() {
  const { value } = await window.api.open(here.path)
  if (!value) return
  const listed = new Set(value.pictures.map((p) => p.path))
  for (const path of chosen) if (!listed.has(path)) chosen.delete(path)
  lastTicked = null
  showFolder(value)
}

function showFolder(value) {
  sorted(value.folders)
  sorted(value.pictures)
  here = value
  $('path').textContent = $('path').title = value.path
  $('upBtn').disabled = !value.parent
  $('items').replaceChildren(
    ...value.folders.map((f) => tile(f, folderPicture(), () => openFolder(f.path))),
    ...value.pictures.map((p, i) => withTick(tile(p, preview(p), () => showPicture(i)), p, i))
  )
  showChosen()
  say(value.pictures.length ? '' : 'There are no pictures in this folder.')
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
  $('choosing').hidden = !here.pictures.length
  $('chosen').textContent = t('Chosen: {n}', { n: chosen.size })
  $('noneBtn').disabled = $('convertBtn').disabled = !chosen.size
  $('renameBtn').disabled = $('printChosenBtn').disabled = !chosen.size
  $('togetherBtn').disabled = chosen.size < 2
  $('unrenameBtn').hidden = !renamed
  $('allBtn').disabled = chosen.size === here.pictures.length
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
  language = $('language').value = code
  translatePage()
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
$('language').addEventListener('change', async () => {
  setLanguage($('language').value)
  const { error } = await window.api.setLanguage(language)
  if (error) say(error, true)
})

async function start() {
  const { value: known } = await window.api.language()
  setLanguage(known ?? (navigator.language.startsWith('ar') ? 'ar' : 'en'))
  $('upBtn').disabled = true
  openFolder()
  checkVersion()
}
start()
