// Many pictures at once: the same edits, and new names.

// ---- The same edits ----

// The first of them is edited as always. Then its steps are repeated on every one.
function editTogether() {
  many = here.pictures.filter((p) => chosen.has(p.path))
  showPicture(here.pictures.indexOf(many[0]))
  note('What you do here will be done to all of them.')
}

// The step as it is for another picture, of another size, or null when it needs nothing.
function stepFor(step, { now }, picture, name) {
  const source = now ?? picture, w = now ? now.width : picture.naturalWidth, h = now ? now.height : picture.naturalHeight
  if (step.type === 'rotate' || step.type === 'skew') return { ...step, white: saveType(name)[0] === 'jpg' }
  if (step.type === 'light' && step.auto) {
    const tables = autoTables(smallDots(1000, source, w, h).data)
    return tables && { ...step, tables }
  }
  if (step.type === 'crop') {
    // The same part of each.
    const x = Math.min(w - 1, Math.round(step.x / step.of[0] * w)), y = Math.min(h - 1, Math.round(step.y / step.of[1] * h))
    const part = { x, y, w: Math.min(w - x, Math.max(1, Math.round(step.w / step.of[0] * w))), h: Math.min(h - y, Math.max(1, Math.round(step.h / step.of[1] * h))) }
    if (!step.shape) return { ...step, ...part }
    // A square stays a square on pictures of another shape: the largest one in the middle of that part.
    const wide = Math.max(1, Math.round(Math.min(part.w, part.h * step.shape))), high = Math.min(part.h, Math.max(1, Math.round(wide / step.shape)))
    return { ...step, x: part.x + Math.floor((part.w - wide) / 2), y: part.y + Math.floor((part.h - high) / 2), w: wide, h: high }
  }
  if (step.type === 'resize' && step.keep) {
    // Each keeps its own shape and gets the same longest side. Making smaller never makes a small one larger.
    const longest = Math.max(step.w, step.h), scale = longest / Math.max(w, h)
    if (scale >= 1 && longest <= Math.max(...step.of)) return null
    return { ...step, w: Math.max(1, Math.round(w * scale)), h: Math.max(1, Math.round(h * scale)) }
  }
  return step
}

async function editOne({ name, path }, recipe) {
  const picture = Object.assign(new Image(), { crossOrigin: 'anonymous', src: window.api.picture(path) })
  try {
    await picture.decode()
  } catch {
    return { error: 'This picture could not be read. It may be damaged.' }
  }
  if (!fitsLimits(picture.naturalWidth, picture.naturalHeight)) return { error: 'This picture is too large to edit.' }
  let state = { now: null, base: null }
  try {
    for (const step of recipe) {
      const mine = stepFor(step, state, picture, name)
      if (!mine) continue
      const next = run(state, mine, picture)
      free(state, next)
      state = next
      if (!fitsLimits(state.now.width, state.now.height)) return { error: 'The picture would become too large.' }
    }
    // Also when it needed nothing, so that the folder has all of them.
    if (!state.now) state = run(state, { type: 'resize', w: picture.naturalWidth, h: picture.naturalHeight }, picture)
    const [end, type] = saveType(name)
    const bytes = new Uint8Array(await (await toBlob(state.now, type)).arrayBuffer())
    return await window.api.save(bytes, path, end, true)
  } catch {
    return { error: 'The picture could not be saved.' }
  } finally {
    free(state, {})
    picture.removeAttribute('src')
  }
}

async function editAll() {
  if (!steps.length || busy || mode) return
  const list = many, recipe = steps
  forget()
  many = null
  $('view').hidden = true
  $('picture').removeAttribute('src')
  openWork('edit', 'Edit together: {n}', list.length)
  startWork(list.length)
  const failed = []
  let next = 0, done = 0, made = 0
  // Two at a time: one can be saved while the other is worked on.
  const lane = async () => {
    while (next < list.length && !stopAsked) {
      const item = list[next++]
      const { value, error } = await editOne(item, recipe)
      if (error) failed.push({ name: item.name, text: error })
      else {
        made++
        folder = value.slice(0, value.lastIndexOf('\\'))
      }
      showProgress(++done)
    }
  }
  await Promise.all([lane(), lane()])
  endWork()
  showResult({ made, failed, notes: [], stopped: done < list.length })
}

// ---- New names ----

let renamed = null // The last renaming, as [path now, name before], for Undo.

const renameNumber = () => plainNumber($('firstNumber').value)

// The new names, in the order of the list. All numbers are as long as the last one, so that they sort well everywhere.
function newNames() {
  const list = here.pictures.filter((p) => chosen.has(p.path)), first = renameNumber()
  const digits = String(first + list.length - 1).length
  return list.map((p, i) => [p, `${$('newName').value.trim()} ${String(first + i).padStart(digits, '0')}${p.name.slice(stem(p.name).length)}`])
}

function wrongName() {
  if (!$('newName').value.trim()) return ' '
  if (/[\\/:*?"<>|]/.test($('newName').value)) return 'A name cannot contain \\ / : * ? " < > |'
  if (!Number.isInteger(renameNumber()) || renameNumber() < 0) return 'Type a number, such as 1.'
  const others = new Set(here.all.pictures.filter((p) => !chosen.has(p.path)).map((p) => p.name.toLowerCase()))
  return newNames().some(([, name]) => others.has(name.toLowerCase())) ? 'There is already a file with one of these names.' : ''
}

function showNames() {
  const wrong = wrongName()
  $('renameError').textContent = t(wrong)
  $('renameStart').disabled = !!wrong
  const names = wrong ? [] : newNames()
  $('newNames').replaceChildren(...[names[0], names.length > 1 && names.at(-1)].filter(Boolean).map(([p, name]) => {
    const row = document.createElement('li')
    row.append(...[p.name, '→', name].map((textContent) => Object.assign(document.createElement('span'), { textContent, dir: 'auto' })))
    return row
  }))
}

function openRename() {
  $('renameTitle').textContent = t('Rename pictures: {n}', { n: chosen.size })
  $('newName').value = ''
  $('firstNumber').value = 1
  showNames()
  $('renameBox').showModal()
  $('newName').focus()
}

// Gives whether it worked. The renamed pictures stay chosen.
async function giveNames(pairs) {
  const { value, error } = await window.api.rename(pairs)
  if (error) return error
  chosen.clear()
  for (const path of value) chosen.add(path)
  // The new names may not fit the search.
  $('searchText').value = ''
  $('searchText').hidden = true
  await refresh()
  return ''
}

$('togetherBtn').addEventListener('click', editTogether)
$('renameBtn').addEventListener('click', openRename)
$('newName').addEventListener('input', showNames)
$('firstNumber').addEventListener('input', showNames)
$('renameCancel').addEventListener('click', () => $('renameBox').close())
$('renameForm').addEventListener('submit', async (e) => {
  e.preventDefault()
  if ($('renameStart').disabled) return
  $('renameStart').disabled = true
  const names = newNames(), parent = here.path.replace(/\\$/, '')
  const error = await giveNames(names.map(([p, name]) => [p.path, name]))
  $('renameStart').disabled = false
  if (error) return void ($('renameError').textContent = t(error))
  renamed = names.map(([p, name]) => [`${parent}\\${name}`, p.name])
  showChosen()
  $('renameBox').close()
})
$('unrenameBtn').addEventListener('click', async () => {
  const pairs = renamed
  renamed = null
  const error = await giveNames(pairs)
  if (error) renamed = pairs // To try again.
  showChosen()
  if (error) say(error, true)
})
