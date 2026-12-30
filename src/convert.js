// The third screen: converts the chosen pictures. It also shows the work of editing many together.
let folder = '' // Where the new files go.
let job = 'convert' // Or 'edit' or 'print'.
let working = false
let stopAsked = false
let total = 0

const megabytes = (bytes) => (bytes < 1e6 ? Math.ceil(bytes / 1e4) / 100 : Math.round(bytes / 1e5) / 10)

function openConvert() {
  folder = `${here.path.replace(/\\$/, '')}\\Converted`
  openWork('convert', 'Convert pictures: {n}', chosen.size)
}

function openWork(name, title, n) {
  job = name
  $('home').hidden = true
  $('convert').hidden = false
  $('convertTitle').textContent = t(title, { n })
  $('result').hidden = $('bar').hidden = true
  sayConvert('')
  showConvert()
}

function closeConvert() {
  if (working) return
  $('convert').hidden = true
  $('home').hidden = false
}

function sayConvert(text) {
  $('convertMessage').textContent = t(text)
  $('convertMessage').hidden = !text
}

function showConvert() {
  $('options').hidden = job !== 'convert'
  $('saveTo').textContent = $('saveTo').title = folder
  // The other formats keep every dot as it is, so there is no quality to choose.
  $('qualityRow').hidden = !['', 'jpg', 'webp'].includes($('format').value)
  $('fitHint').hidden = !$('fit').value.trim()
  for (const el of $('convert').querySelectorAll('button, select, input')) el.disabled = working
  $('stopBtn').disabled = false
  $('stopBtn').hidden = !working
  $('startBtn').hidden = working || job !== 'convert'
}

async function convertAll() {
  const fit = $('fit').value.trim() ? plainNumber($('fit').value) : null
  if (fit !== null && !(fit > 0)) {
    sayConvert('Type a size in MB, such as 2.')
    return $('fit').focus()
  }
  sayConvert('')
  const files = here.pictures.filter((p) => chosen.has(p.path)).map((p) => p.path)
  const wanted = {
    format: $('format').value || null,
    quality: Number($('quality').value),
    side: Number($('side').value) || null,
    limit: fit && Math.floor(fit * 1e6)
  }
  startWork(files.length)
  const { value, error } = await window.api.convert(files, wanted, folder)
  endWork()
  if (error) return sayConvert(error)
  showResult(value)
}

function startWork(n) {
  working = true
  stopAsked = false
  total = n
  $('result').hidden = true
  $('bar').hidden = false
  $('done').max = total
  showProgress(0)
  showConvert()
}

function endWork() {
  working = false
  $('bar').hidden = true
  showConvert()
}

function showProgress(n) {
  $('done').value = n
  $('doneText').textContent = t('{n} of {total}', { n, total })
}

function showResult({ made, before, after, failed, notes, stopped }) {
  $('resultTitle').textContent = t({ convert: 'Converted: {n} of {total}', edit: 'Edited: {n} of {total}', print: 'Ready to print: {n} of {total}' }[job], { n: made, total }) + (stopped ? ` (${t('stopped')})` : '')
  $('sizes').textContent = made && job === 'convert' ? t('{before} MB before, {after} MB now', { before: megabytes(before), after: megabytes(after) }) : ''
  $('showBtn').hidden = !made || job === 'print'
  $('remarks').replaceChildren(...[[failed, 'error'], [notes, 'muted']].flatMap(([list, look]) => list.map(({ name, text }) => {
    const item = document.createElement('li')
    const label = Object.assign(document.createElement('strong'), { textContent: name, dir: 'auto' })
    item.append(label, Object.assign(document.createElement('span'), { className: look, textContent: t(text) }))
    return item
  })))
  $('result').hidden = false
  $('result').scrollIntoView({ block: 'nearest' })
}

window.api.onProgress((n) => { if (working) showProgress(n) })

$('convertBtn').addEventListener('click', openConvert)
$('convertBackBtn').addEventListener('click', closeConvert)
$('startBtn').addEventListener('click', convertAll)
$('stopBtn').addEventListener('click', () => { $('stopBtn').disabled = true; stopAsked = true; window.api.stop() })
$('format').addEventListener('change', showConvert)
$('fit').addEventListener('input', showConvert)
$('saveToBtn').addEventListener('click', async () => {
  const { value } = await window.api.chooseFolder(here.path)
  if (value) folder = value
  showConvert()
})
$('showBtn').addEventListener('click', () => { closeConvert(); openFolder(folder) })
document.addEventListener('keydown', (e) => { if (!$('convert').hidden && e.key === 'Escape') closeConvert() })
