// The page's only way to reach the app. Every call gives { value } or { error }.
const { invoke, convertFileSrc } = window.__TAURI__.core
const { listen } = window.__TAURI__.event
const call = (name, args, options) => invoke(name, args, options).then(
  (value) => ({ value }),
  (e) => ({ error: String(e) })
)

// The page remembers every picture by its address. The file can be changed by another program, or renamed,
// so a picture is read again each time it is opened, and a preview when its file has changed.
let opened = 0
let renames = 0
let changed = new Map() // The time of the last change of every picture in the folder.

window.api = {
  open: async (folder) => {
    const answer = await call('open', { folder })
    if (answer.value) changed = new Map(answer.value.pictures.map((p) => [p.path, p.changed]))
    return answer
  },
  chooseFolder: (now) => call('choose_folder', { now }),
  language: () => call('language'),
  setLanguage: (value) => call('set_language', { value }),
  // The new file goes next to the original, or with `together` into the folder Edited there.
  save: (bytes, original, end, together) => call('save', bytes, { headers: { original: encodeURIComponent(original), end, ...(together && { together: '1' }) } }),
  newPicture: (folder, name) => call('new_picture', { folder, name }),
  chooseTarget: (original, kinds) => call('choose_target', { original, kinds }),
  saveAs: (bytes) => call('save_as', bytes),
  setBackground: (bytes) => call('set_background', bytes),
  rename: (files) => { renames++; return call('rename_files', { files }) },
  convert: (files, wanted, folder) => call('convert', { files, wanted, folder }),
  recycle: (files) => call('recycle', { files }),
  details: (file) => call('details', { file }),
  fullScreen: (on) => call('full_screen', { on }),
  stop: () => call('stop'),
  onProgress: (fn) => listen('progress', (e) => fn(e.payload)),
  // While there are unsaved edits, closing the window only tells the page.
  unsaved: (value) => call('unsaved', { value }),
  onClosing: (fn) => listen('closing', fn),
  quit: () => call('quit'),
  version: () => call('version'),
  openRelease: () => call('open_release'),
  // The page cannot show some formats, so the app turns them into something it can.
  picture: (path) => `${convertFileSrc(path, /\.(tiff?|hei[cf]|hif|ico)$/i.test(path) ? 'opened' : 'asset')}?${++opened}`,
  // For printing: as a JPG, and not larger than paper needs.
  paper: (path) => `${convertFileSrc(path, 'opened')}?paper${++opened}`,
  preview: (path) => `${convertFileSrc(path, 'preview')}?${changed.get(path)}-${renames}`
}
