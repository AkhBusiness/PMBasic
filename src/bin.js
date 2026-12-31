// Deleting, always into the Recycle Bin of Windows, from where files can be brought back.
async function isSure(n) {
  $('binText').textContent = t(n === 1 ? 'Move this picture to the Recycle Bin?' : 'Move {n} pictures to the Recycle Bin?', { n })
  $('binBox').returnValue = ''
  $('binBox').showModal()
  await new Promise((done) => $('binBox').addEventListener('close', done, { once: true }))
  return $('binBox').returnValue === 'yes'
}

const NOT_MOVED = 'Not moved to the Recycle Bin: {n}. They may be in use, or their drive has no Recycle Bin.'

async function binChosen() {
  const files = here.pictures.filter((p) => chosen.has(p.path)).map((p) => p.path)
  if (!files.length || !(await isSure(files.length))) return
  for (const button of $('choosing').querySelectorAll('button')) button.disabled = true
  const { value, error } = await window.api.recycle(files)
  await refresh()
  if (error || value.length) say(NOT_MOVED, true, { n: value?.length ?? files.length })
}

// Goes on with the next picture.
async function binShown() {
  if (busy || (mode && !atOnce()) || many || !(await mayLeave()) || !(await isSure(1))) return
  const index = here.pictures.findIndex((p) => p.path === showing)
  const next = (here.pictures[index + 1] ?? here.pictures[index - 1])?.path
  const { value, error } = await whileBusy(() => window.api.recycle([showing]))
  if (error || value.length) return note(NOT_MOVED, true, { n: 1 })
  await refresh()
  const then = here.pictures.findIndex((p) => p.path === next)
  if (then >= 0) showPicture(then)
  else close()
}

$('deleteChosenBtn').addEventListener('click', binChosen)
$('deleteBtn').addEventListener('click', binShown)
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Delete' || e.ctrlKey || e.altKey || e.shiftKey || inText(e) || isAsking()) return
  if (!$('view').hidden) mode || binShown()
  else if (!$('home').hidden) binChosen()
})
