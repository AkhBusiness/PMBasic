// The app's text. The English text is the key, so a missing translation still shows something.
const ARABIC = {
  'Up': 'المجلد الأعلى',
  'Open folder': 'فتح مجلد',
  'There are no pictures in this folder.': 'لا توجد صور في هذا المجلد.',

  'Back': 'رجوع',
  'Previous': 'السابقة',
  'Next': 'التالية',
  'Full size': 'الحجم الكامل',
  'Fit to window': 'ملاءمة النافذة',
  '{n} of {total}': '{n} من {total}',
  'This picture could not be opened. It may be damaged, deleted or moved.': 'تعذر فتح هذه الصورة. قد تكون تالفة أو حُذفت أو نُقلت.',

  // From the app itself (src-tauri).
  'PMBasic may not open this folder.': 'لا يُسمح لـ PMBasic بفتح هذا المجلد.',
  'The folder was deleted or moved.': 'حُذف المجلد أو نُقل.',
  'This folder could not be opened.': 'تعذر فتح هذا المجلد.',
  'Could not save the setting.': 'تعذر حفظ الإعداد.'
}

let language = 'en'
function t(text, values = {}) {
  const found = (language === 'ar' && ARABIC[text]) || text
  return found.replace(/\{(\w+)\}/g, (all, key) => values[key] ?? all)
}

function translatePage() {
  document.documentElement.lang = language
  document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr'
  for (const el of document.querySelectorAll('[data-t]')) el.textContent = t((el.dataset.t ||= el.textContent))
}
