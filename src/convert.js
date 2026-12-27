// The third screen: converts the chosen pictures.
let folder = '' // Where the new files go.
let converting = false
let total = 0

const megabytes = (bytes) => (bytes < 1e6 ? Math.ceil(bytes / 1e4) / 100 : Math.round(bytes / 1e5) / 10)

function openConvert() {
  $('home').hidden = true
  $('convert').hidden = false
  $('convertTitle').textContent = t('Convert pictures: {n}', { n: chosen.size })
  folder = `${here.path.replace(/\\$/, '')}\\Converted`
  $('result').hidden = $('bar').hidden = true
  sayConvert('')
  showConvert()
}

function closeConvert() {
  if (converting) return
  $('convert').hidden = true
  $('home').hidden = false
}

function sayConvert(text) {
  $('convertMessage').textContent = t(text)
  $('convertMessage').hidden = !text
}

function showConvert() {
  $('saveTo').textContent = $('saveTo').title = folder
  // The other formats keep every dot as it is, so there is no quality to choose.
  $('qualityRow').hidden = !['', 'jpg', 'webp'].includes($('format').value)
  $('fitHint').hidden = !$('fit').value.trim()
  for (const el of $('convert').querySelectorAll('button, select, input')) el.disabled = converting
  $('stopBtn').disabled = false
  $('stopBtn').hidden = !converting
  $('startBtn').hidden = converting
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
  converting = true
  total = files.length
  $('result').hidden = true
  $('bar').hidden = false
  $('done').max = total
  showProgress(0)
  showConvert()
  const { value, error } = await window.api.convert(files, wanted, folder)
  converting = false
  $('bar').hidden = true
  showConvert()
  if (error) return sayConvert(error)
  showResult(value)
}

function showProgress(n) {
  $('done').value = n
  $('doneText').textContent = t('{n} of {total}', { n, total })
}

function showResult({ made, before, after, failed, notes, stopped }) {
  $('resultTitle').textContent = t(stopped ? 'Stopped. Converted: {n} of {total}' : 'Converted: {n} of {total}', { n: made, total })
  $('sizes').textContent = made ? t('{before} MB before, {after} MB now', { before: megabytes(before), after: megabytes(after) }) : ''
  $('showBtn').hidden = !made
  $('remarks').replaceChildren(...[[failed, 'error'], [notes, 'muted']].flatMap(([list, look]) => list.map(({ name, text }) => {
    const item = document.createElement('li')
    const label = Object.assign(document.createElement('strong'), { textContent: name, dir: 'auto' })
    item.append(label, Object.assign(document.createElement('span'), { className: look, textContent: t(text) }))
    return item
  })))
  $('result').hidden = false
  $('result').scrollIntoView({ block: 'nearest' })
}

window.api.onProgress((n) => { if (converting) showProgress(n) })

$('convertBtn').addEventListener('click', openConvert)
$('convertBackBtn').addEventListener('click', closeConvert)
$('startBtn').addEventListener('click', convertAll)
$('stopBtn').addEventListener('click', () => { $('stopBtn').disabled = true; window.api.stop() })
$('format').addEventListener('change', showConvert)
$('fit').addEventListener('input', showConvert)
$('saveToBtn').addEventListener('click', async () => {
  const { value } = await window.api.chooseFolder(here.path)
  if (value) folder = value
  showConvert()
})
$('showBtn').addEventListener('click', () => { closeConvert(); openFolder(folder) })
document.addEventListener('keydown', (e) => { if (!$('convert').hidden && e.key === 'Escape') closeConvert() })
