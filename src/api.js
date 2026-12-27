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
  // While there are unsaved edits, closing the window only tells the page.
  unsaved: (value) => call('unsaved', { value }),
  onClosing: (fn) => listen('closing', fn),
  quit: () => call('quit'),
  picture: (path) => convertFileSrc(path),
  preview: (path) => convertFileSrc(path, 'preview')
}
