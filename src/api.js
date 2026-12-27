// The page's only way to reach the app. Every call gives { value } or { error }.
const { invoke, convertFileSrc } = window.__TAURI__.core
const call = (name, args) => invoke(name, args).then(
  (value) => ({ value }),
  (e) => ({ error: String(e) })
)

window.api = {
  open: (folder) => call('open', { folder }),
  chooseFolder: (now) => call('choose_folder', { now }),
  language: () => call('language'),
  setLanguage: (value) => call('set_language', { value }),
  picture: (path) => convertFileSrc(path),
  preview: (path) => convertFileSrc(path, 'preview')
}
