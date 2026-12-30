// The page's only way to reach the app. Every call gives { value } or { error }.
const { invoke, convertFileSrc } = window.__TAURI__.core
const { listen } = window.__TAURI__.event
const call = (name, args, options) => invoke(name, args, options).then(
  (value) => ({ value }),
  (e) => ({ error: String(e) })
)

// After renaming, a path can lead to another picture, and the page must not show the one it remembers.
let renames = 0
const fresh = (url) => (renames ? `${url}?${renames}` : url)

window.api = {
  open: (folder) => call('open', { folder }),
  chooseFolder: (now) => call('choose_folder', { now }),
  language: () => call('language'),
  setLanguage: (value) => call('set_language', { value }),
  // The new file goes next to the original, or with `together` into the folder Edited there.
  save: (bytes, original, end, together) => call('save', bytes, { headers: { original: encodeURIComponent(original), end, ...(together && { together: '1' }) } }),
  rename: (files) => { renames++; return call('rename_files', { files }) },
  convert: (files, wanted, folder) => call('convert', { files, wanted, folder }),
  stop: () => call('stop'),
  onProgress: (fn) => listen('progress', (e) => fn(e.payload)),
  // While there are unsaved edits, closing the window only tells the page.
  unsaved: (value) => call('unsaved', { value }),
  onClosing: (fn) => listen('closing', fn),
  quit: () => call('quit'),
  version: () => call('version'),
  openRelease: () => call('open_release'),
  // The page cannot show some formats, so the app turns them into something it can.
  picture: (path) => fresh(convertFileSrc(path, /\.(tiff?|hei[cf]|hif|ico)$/i.test(path) ? 'opened' : 'asset')),
  // For printing: as a JPG, and not larger than paper needs.
  paper: (path) => `${convertFileSrc(path, 'opened')}?paper${renames}`,
  preview: (path) => fresh(convertFileSrc(path, 'preview'))
}
