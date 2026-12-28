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
  'Auto correct': 'تصحيح تلقائي',
  'Light and color': 'الإضاءة والألوان',
  'Red-eye': 'العين الحمراء',
  'Brightness': 'السطوع',
  'Contrast': 'التباين',
  'Color strength': 'قوة الألوان',
  'Warmth': 'الدفء',
  'Click on each red eye. Full size helps with small ones.': 'انقر على كل عين حمراء. الحجم الكامل يساعد مع العيون الصغيرة.',
  'Done': 'تم',
  'There is nothing to correct.': 'لا يوجد ما يحتاج إلى تصحيح.',
  'No red eye was found here. Click on the red part.': 'لم يُعثر على عين حمراء هنا. انقر على الجزء الأحمر.',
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

  'Choose all': 'اختيار الكل',
  'Choose none': 'إلغاء الاختيار',
  'Chosen: {n}': 'المختارة: {n}',
  'Convert or make smaller': 'تحويل أو تصغير',
  'Convert pictures: {n}': 'تحويل الصور: {n}',
  'Convert to': 'التحويل إلى',
  'Same as the original': 'مثل الأصل',
  'Quality': 'الجودة',
  'High': 'عالية',
  'Normal': 'عادية',
  'Small file': 'ملف صغير',
  'Longest side': 'أطول ضلع بالبكسل',
  'Fit each picture in (MB)': 'الحد الأقصى لكل صورة (م.ب)',
  'No limit': 'بلا حد',
  'To fit this size, the quality is lowered first, and then the picture is made smaller.': 'لتناسب هذا الحجم، تُخفض الجودة أولًا، ثم تُصغَّر الصورة.',
  'Saving to': 'الحفظ في',
  'Change': 'تغيير',
  'Convert': 'تحويل',
  'Stop': 'إيقاف',
  'Type a size in MB, such as 2.': 'اكتب حجمًا بالميغابايت، مثل 2.',
  'Converted: {n} of {total}': 'تم تحويل {n} من {total}',
  'Stopped. Converted: {n} of {total}': 'تم الإيقاف. تم تحويل {n} من {total}',
  '{before} MB before, {after} MB now': '{before} م.ب قبل التحويل، {after} م.ب الآن',
  'Show the new pictures': 'عرض الصور الجديدة',

  // From the app itself (src-tauri).
  'PMBasic may not open this folder.': 'لا يُسمح لـ PMBasic بفتح هذا المجلد.',
  'The folder was deleted or moved.': 'حُذف المجلد أو نُقل.',
  'This folder could not be opened.': 'تعذر فتح هذا المجلد.',
  'This picture could not be read. It may be damaged.': 'تعذرت قراءة هذه الصورة. قد تكون تالفة.',
  'This picture could not be converted.': 'تعذر تحويل هذه الصورة.',
  'This size is too small for this picture. Choose a larger one.': 'هذا الحجم صغير جدًا لهذه الصورة. اختر حجمًا أكبر.',
  'This file has several pages or moves, so it can only be converted to another format.': 'هذا الملف متحرك أو فيه عدة صفحات، فلا يمكن إلا تحويله إلى صيغة أخرى.',
  'Only the first picture of this file was kept.': 'بقيت الصورة الأولى فقط من هذا الملف.',
  'This picture is too large for this format.': 'هذه الصورة كبيرة جدًا لهذه الصيغة.',
  'The file was deleted or moved.': 'حُذف الملف أو نُقل.',
  'PMBasic may not read this file.': 'لا يُسمح لـ PMBasic بقراءة هذا الملف.',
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
  for (const el of document.querySelectorAll('[data-t-placeholder]')) el.placeholder = t(el.dataset.tPlaceholder)
  for (const el of document.querySelectorAll('[data-t-aria]')) el.ariaLabel = t(el.dataset.tAria)
}
