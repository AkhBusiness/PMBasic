// The page's only way to reach the app. Every call gives { value } or { error }.
const { invoke, convertFileSrc } = window.__TAURI__.core
const { listen } = window.__TAURI__.event
const call = (name, args, options) => invoke(name, args, options).then(
  (value) => ({ value }),
  (e) => ({ error: String(e) })
)

window.api = {
  open: (folder) => call('open', { folder }),
  chooseFolder: (now) => call('choose_folder', { now }),
  language: () => call('language'),
  setLanguage: (value) => call('set_language', { value }),
  // The new file goes next to the original.
  save: (bytes, original, end) => call('save', bytes, { headers: { original: encodeURIComponent(original), end } }),
  convert: (files, wanted, folder) => call('convert', { files, wanted, folder }),
  stop: () => call('stop'),
  onProgress: (fn) => listen('progress', (e) => fn(e.payload)),
  // While there are unsaved edits, closing the window only tells the page.
  unsaved: (value) => call('unsaved', { value }),
  onClosing: (fn) => listen('closing', fn),
  quit: () => call('quit'),
  // The page cannot show TIFF, so the app turns it into something it can.
  picture: (path) => convertFileSrc(path, /\.tiff?$/i.test(path) ? 'tiff' : 'asset'),
  preview: (path) => convertFileSrc(path, 'preview')
}
