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

  'Rotate left': 'تدوير لليسار',
  'Rotate right': 'تدوير لليمين',
  'Any angle': 'أي زاوية',
  'Flip sideways': 'قلب أفقي',
  'Flip upside down': 'قلب عمودي',
  'Crop': 'اقتصاص',
  'Resize': 'تغيير الحجم',
  'Copy': 'نسخ',
  'Paste': 'لصق',
  'Undo': 'تراجع',
  'Redo': 'إعادة',
  'Save a copy': 'حفظ نسخة',
  'Drag over the part to keep.': 'اسحب فوق الجزء الذي تريد إبقاءه.',
  'Drag the picture to its place, or a corner to change its size.': 'اسحب الصورة إلى مكانها، أو اسحب زاوية لتغيير حجمها.',
  'Copy this part': 'نسخ هذا الجزء',
  'Angle': 'الزاوية',
  'Width': 'العرض',
  'Height': 'الارتفاع',
  'Keep the shape': 'الحفاظ على التناسب',
  'Cancel': 'إلغاء',
  'Apply': 'تطبيق',
  'Save your edits as a copy?': 'هل تريد حفظ تعديلاتك كنسخة؟',
  "Don't save": 'عدم الحفظ',
  'Copied.': 'تم النسخ.',
  'Saved as {name}': 'تم الحفظ باسم {name}',
  'The picture could not be copied.': 'تعذر نسخ الصورة.',
  'The picture could not be saved.': 'تعذر حفظ الصورة.',
  'There is no picture to paste. Copy one first.': 'لا توجد صورة للصقها. انسخ صورة أولًا.',
  'The picture would become too large.': 'ستصبح الصورة كبيرة جدًا.',
  'This picture is too large to edit.': 'هذه الصورة كبيرة جدًا للتعديل.',
  'Type an angle from -360 to 360.': 'اكتب زاوية من -360 إلى 360.',
  'Type a width and a height in pixels.': 'اكتب العرض والارتفاع بالبكسل.',

  // From the app itself (src-tauri).
  'PMBasic may not open this folder.': 'لا يُسمح لـ PMBasic بفتح هذا المجلد.',
  'The folder was deleted or moved.': 'حُذف المجلد أو نُقل.',
  'This folder could not be opened.': 'تعذر فتح هذا المجلد.',
  'The disk is full.': 'القرص ممتلئ.',
  'PMBasic may not save in this folder.': 'لا يُسمح لـ PMBasic بالحفظ في هذا المجلد.',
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
  for (const el of document.querySelectorAll('[data-t-aria]')) el.ariaLabel = t(el.dataset.tAria)
}
