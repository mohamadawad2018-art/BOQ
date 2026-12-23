export interface DictionaryRule {
  id: string;
  from: string;
  to: string;
  enabled: boolean;
  isDefault?: boolean;
}

export interface DictionarySettings {
  enabled: boolean;
  generalAutoCorrectEnabled: boolean;
  rules: DictionaryRule[];
  updatedAt: number;
}

const STORAGE_KEY = 'boq_voice_dictionary_v1';

export const DEFAULT_DICTIONARY_RULES: DictionaryRule[] = [
  { id: 'def_height_220_full', from: 'ارتفاع مترين وعشرين', to: '2.20 م', enabled: true, isDefault: true },
  { id: 'def_height_220', from: 'مترين وعشرين', to: '2.20 م', enabled: true, isDefault: true },
  { id: 'def_60x60_a', from: 'ستين بستين', to: '60×60 سم', enabled: true, isDefault: true },
  { id: 'def_60x60_b', from: 'بلاط ستين', to: '60×60 سم', enabled: true, isDefault: true },
  { id: 'def_60x60_c', from: 'سقف ستين', to: '60×60 سم', enabled: true, isDefault: true },
  { id: 'def_skirting_a', from: 'نعلات عشرة', to: 'نعلات 10 سم', enabled: true, isDefault: true },
  { id: 'def_skirting_b', from: 'نعلة عشرة', to: 'نعلات 10 سم', enabled: true, isDefault: true },
  { id: 'def_wall15_a', from: 'جدار خمسة عشر', to: 'جدار 15 سم', enabled: true, isDefault: true },
  { id: 'def_wall15_b', from: 'جدار خمسطعش', to: 'جدار 15 سم', enabled: true, isDefault: true },
  { id: 'def_wall15_c', from: 'بلوك خمسطعش', to: 'جدار 15 سم', enabled: true, isDefault: true },
  { id: 'def_part10_a', from: 'قاطع عشرة', to: 'قاطع 10 سم', enabled: true, isDefault: true },
  { id: 'def_part10_b', from: 'جدار عشرة', to: 'قاطع 10 سم', enabled: true, isDefault: true },
  { id: 'def_plumb_a', from: 'سواد صحية', to: 'سواد الصحية', enabled: true, isDefault: true },
  { id: 'def_plumb_b', from: 'سواد الصحي', to: 'سواد الصحية', enabled: true, isDefault: true },
  { id: 'def_gypsum_a', from: 'جيبسون بورد', to: 'جبس بورد', enabled: true, isDefault: true },
  { id: 'def_gypsum_b', from: 'جبسم بورد', to: 'جبس بورد', enabled: true, isDefault: true },
  { id: 'def_false_ceil_a', from: 'فالس سيلينغ', to: 'سقف مستعار 60×60 سم', enabled: true, isDefault: true },
  { id: 'def_false_ceil_b', from: 'فولس سيلينغ', to: 'سقف مستعار 60×60 سم', enabled: true, isDefault: true },
  { id: 'def_rehab_partial_a', from: 'تاهيل جزئي', to: 'تأهيل جزئي', enabled: true, isDefault: true },
  { id: 'def_rehab_partial_b', from: 'تأهيل جزئى', to: 'تأهيل جزئي', enabled: true, isDefault: true },
  { id: 'def_rehab_partial_c', from: 'تاهيل جزئى', to: 'تأهيل جزئي', enabled: true, isDefault: true },
  { id: 'def_rehab_full_a', from: 'تاهيل كامل', to: 'تأهيل كامل', enabled: true, isDefault: true },
];

/**
 * Multi-word everyday Arabic phrases commonly mistyped/mis-transcribed during dictation.
 * Matched before single-word fixes.
 */
const GENERAL_ARABIC_PHRASES: Array<[string, string]> = [
  ['انشاء الله', 'إن شاء الله'],
  ['ان شاء الله', 'إن شاء الله'],
  ['ماشاء الله', 'ما شاء الله'],
  ['ماشاءالله', 'ما شاء الله'],
  ['مشالله', 'ما شاء الله'],
  ['باذن الله', 'بإذن الله'],
  ['بأذن الله', 'بإذن الله'],
  ['الله يجزيك', 'الله يجزيك'],
  ['في حالة', 'في حالة'],
  ['فى حالة', 'في حالة'],
  ['في حاله', 'في حالة'],
  ['الى حد', 'إلى حد'],
  ['الي حد', 'إلى حد'],
  ['علي ان', 'على أن'],
  ['علا ان', 'على أن'],
  ['لا بد', 'لا بد'],
  ['يا ريت', 'يا ريت'],
  ['بعد ذلك', 'بعد ذلك'],
  ['قبل ذلك', 'قبل ذلك'],
  ['من اجل', 'من أجل'],
  ['عن طريق', 'عن طريق'],
  ['بالاضافة الى', 'بالإضافة إلى'],
  ['بالاضافه الى', 'بالإضافة إلى'],
  ['بالأضافة إلى', 'بالإضافة إلى'],
  ['بالمية', 'بالمئة'],
  ['بالميه', 'بالمئة'],
  ['في الميه', 'في المئة'],
  ['في المية', 'في المئة'],
];

/**
 * Exact everyday Arabic spelling corrections (hamza, alif, taa-marbuta, yaa, tanwin,
 * and common dictation typos). Keys must be lowercase/plain without tatweel or diacritics.
 */
const GENERAL_ARABIC_WORD_FIXES: Record<string, string> = {
  // Common everyday spelling errors & demonstratives
  لاكن: 'لكن',
  لاكنه: 'لكنه',
  لاكنها: 'لكنها',
  هاذا: 'هذا',
  هاذه: 'هذه',
  هاذي: 'هذه',
  ذالك: 'ذلك',
  كذالك: 'كذلك',
  هؤلا: 'هؤلاء',
  اولئك: 'أولئك',
  شئ: 'شيء',
  جزا: 'جزء',
  سؤ: 'سوء',
  مسؤل: 'مسؤول',
  مسؤلية: 'مسؤولية',
  مسؤليه: 'مسؤولية',
  شؤن: 'شؤون',
  مساله: 'مسألة',
  مسأله: 'مسألة',
  بيئه: 'بيئة',
  فئه: 'فئة',
  هيئه: 'هيئة',
  مئه: 'مئة',
  ميه: 'مئة',
  علا: 'على',

  // High-frequency hamza & alif corrections
  انا: 'أنا',
  انت: 'أنت',
  انتي: 'أنتِ',
  انتم: 'أنتم',
  انه: 'أنه',
  انها: 'أنها',
  انهم: 'أنهم',
  او: 'أو',
  الى: 'إلى',
  الي: 'إلى',
  اذا: 'إذا',
  اذن: 'إذن',
  الا: 'إلا',
  الان: 'الآن',
  اول: 'أول',
  اولا: 'أولاً',
  اولاً: 'أولاً',
  اخرى: 'أخرى',
  اخري: 'أخرى',
  اخر: 'آخر',
  اخير: 'أخير',
  اخيراً: 'أخيراً',
  اخيرا: 'أخيراً',
  اكثر: 'أكثر',
  اكبر: 'أكبر',
  اصغر: 'أصغر',
  اقل: 'أقل',
  افضل: 'أفضل',
  احسن: 'أحسن',
  اسوأ: 'أسوأ',
  اسوا: 'أسوأ',
  امام: 'أمام',
  اسفل: 'أسفل',
  اعلى: 'أعلى',
  اعلي: 'أعلى',
  ادنى: 'أدنى',
  ادني: 'أدنى',
  ايضا: 'أيضاً',
  ايضاً: 'أيضاً',
  ابدا: 'أبداً',
  ابداً: 'أبداً',
  احيانا: 'أحياناً',
  احياناً: 'أحياناً',
  اكيد: 'أكيد',
  اهم: 'أهم',
  احد: 'أحد',
  احدى: 'إحدى',
  احدي: 'إحدى',
  اجل: 'أجل',
  اثناء: 'أثناء',
  امكانية: 'إمكانية',
  امكانيه: 'إمكانية',
  اعمال: 'أعمال',
  ابواب: 'أبواب',
  اسقف: 'أسقف',
  ارضية: 'أرضية',
  ارضيه: 'أرضية',
  ارضيات: 'أرضيات',
  اربع: 'أربع',
  اربعة: 'أربعة',
  اربعه: 'أربعة',
  احمد: 'أحمد',
  اسبوع: 'أسبوع',
  ايام: 'أيام',
  اشهر: 'أشهر',
  اعمدة: 'أعمدة',
  اعمده: 'أعمدة',
  اضاءة: 'إضاءة',
  اضاءه: 'إضاءة',
  اضافة: 'إضافة',
  اضافه: 'إضافة',
  ازالة: 'إزالة',
  ازاله: 'إزالة',
  اعادة: 'إعادة',
  اعاده: 'إعادة',
  اصلاح: 'إصلاح',
  اغلاق: 'إغلاق',
  انارة: 'إنارة',
  اناره: 'إنارة',
  اجراء: 'إجراء',
  انهاء: 'إنهاء',
  ايجاد: 'إيجاد',
  ايصال: 'إيصال',
  ارسال: 'إرسال',
  انشاء: 'إنشاء',
  الوان: 'ألوان',
  انواع: 'أنواع',
  اجزاء: 'أجزاء',
  اماكن: 'أماكن',
  امور: 'أمور',
  اشياء: 'أشياء',
  اشخاص: 'أشخاص',
  ادوات: 'أدوات',
  اجهزة: 'أجهزة',
  اجهزه: 'أجهزة',
  اسلاك: 'أسلاك',
  انابيب: 'أنابيب',
  اطراف: 'أطراف',
  اقسام: 'أقسام',
  ارقام: 'أرقام',
  ابعاد: 'أبعاد',
  اسعار: 'أسعار',
  اسباب: 'أسباب',
  لان: 'لأن',
  لانه: 'لأنه',
  لانها: 'لأنها',
  لانهم: 'لأنهم',
  بان: 'بأن',
  بانه: 'بأنه',
  بانها: 'بأنها',
  فان: 'فإن',
  تاكيد: 'تأكيد',
  تاكد: 'تأكد',
  تاهيل: 'تأهيل',
  تاسيس: 'تأسيس',
  تاخير: 'تأخير',
  تاثير: 'تأثير',
  تامين: 'تأمين',
  تاجيل: 'تأجيل',
  سوال: 'سؤال',
  مؤكد: 'مؤكد',
  موثق: 'موثق',
  موقت: 'مؤقت',
  موقتا: 'مؤقتاً',
  مؤقتا: 'مؤقتاً',
  باذن: 'بإذن',
  لاجل: 'لأجل',
  بالاضافة: 'بالإضافة',
  بالاضافه: 'بالإضافة',
  بالنسبه: 'بالنسبة',
  للاهمية: 'للأهمية',
  للاهميه: 'للأهمية',
  للاصلاح: 'للإصلاح',
  للاعتماد: 'للاعتماد',

  // Common trailing yaa / alif-maqsura fixes
  فى: 'في',
  التى: 'التي',
  الذى: 'الذي',
  حتي: 'حتى',
  متي: 'متى',
  جزئى: 'جزئي',
  كلى: 'كلي',
  رئيسى: 'رئيسي',
  اساسى: 'أساسي',
  داخلى: 'داخلي',
  خارجى: 'خارجي',
  ارضى: 'أرضي',
  صحى: 'صحي',
  كهربائى: 'كهربائي',
  ميكانيكى: 'ميكانيكي',
  طبيعى: 'طبيعي',
  تقريبي: 'تقريبي',
  ضرورى: 'ضروري',
  فعلى: 'فعلي',
  مبانى: 'مباني',
  مبني: 'مبنى',
  مستشفي: 'مستشفى',
  مجري: 'مجرى',
  معني: 'معنى',
  بعضي: 'بعضي',
  يومي: 'يومي',

  // Common tanwin / adverbs
  جيدا: 'جيداً',
  تقريبا: 'تقريباً',
  فعلا: 'فعلاً',
  حاليا: 'حالياً',
  مسبقا: 'مسبقاً',
  لاحقا: 'لاحقاً',
  فورا: 'فوراً',
  كاملا: 'كاملاً',
  جزئيا: 'جزئياً',
  جدا: 'جداً',
  دائما: 'دائماً',
  مثلا: 'مثلاً',
  طبعا: 'طبعاً',
  كثيرا: 'كثيراً',
  قليلا: 'قليلاً',
  سريعا: 'سريعاً',
  تماما: 'تماماً',
  عموما: 'عموماً',
  خصوصا: 'خصوصاً',
  نسبيا: 'نسبياً',
  غالبا: 'غالباً',
  بدلا: 'بدلاً',
  مؤخرا: 'مؤخراً',
  سابقا: 'سابقاً',
  كليا: 'كلياً',
  فقط: 'فقط',
  حقا: 'حقاً',
  فعليا: 'فعلياً',
  تقنيا: 'تقنياً',
  هندسيا: 'هندسياً',
  مبدئيا: 'مبدئياً',
  نهائيا: 'نهائياً',
  يدويا: 'يدوياً',
  تلقائيا: 'تلقائياً',
  مباشره: 'مباشرة',
  خاصه: 'خاصة',
  عامه: 'عامة',
  عاده: 'عادة',
  بسرعه: 'بسرعة',
  بصوره: 'بصورة',
  بنسبه: 'بنسبة',
  بعنايه: 'بعناية',
  بسهوله: 'بسهولة',
  بدقه: 'بدقة',
  بصعوبه: 'بصعوبة',

  // Everyday feminine nouns & adjectives ending in ه -> ة (safe, unambiguous words only)
  غرفه: 'غرفة',
  حاله: 'حالة',
  ملاحظه: 'ملاحظة',
  جهه: 'جهة',
  نقطه: 'نقطة',
  منطقه: 'منطقة',
  مشكله: 'مشكلة',
  فتحه: 'فتحة',
  نافذه: 'نافذة',
  كميه: 'كمية',
  مساحه: 'مساحة',
  نسبه: 'نسبة',
  طريقه: 'طريقة',
  صوره: 'صورة',
  ماده: 'مادة',
  قطعه: 'قطعة',
  مجموعه: 'مجموعة',
  بدايه: 'بداية',
  نهايه: 'نهاية',
  جديده: 'جديدة',
  قديمه: 'قديمة',
  كبيره: 'كبيرة',
  صغيره: 'صغيرة',
  كامله: 'كاملة',
  جزئيه: 'جزئية',
  نظيفه: 'نظيفة',
  جيده: 'جيدة',
  سيئه: 'سيئة',
  متوسطه: 'متوسطة',
  ضروريه: 'ضرورية',
  موجوده: 'موجودة',
  مطلوبه: 'مطلوبة',
  لازمه: 'لازمة',
  مكسوره: 'مكسورة',
  تالفه: 'تالفة',
  متضرره: 'متضررة',
  رطوبه: 'رطوبة',
  صيانه: 'صيانة',
  تهويه: 'تهوية',
  صحيه: 'صحية',
  تغذيه: 'تغذية',
  كهربائيه: 'كهربائية',
  ميكانيكيه: 'ميكانيكية',
  خارجيه: 'خارجية',
  داخليه: 'داخلية',
  شرفه: 'شرفة',
  صاله: 'صالة',
  درجه: 'درجة',
  طبقه: 'طبقة',
  ساعه: 'ساعة',
  دقيقه: 'دقيقة',
  سنه: 'سنة',
  مره: 'مرة',
  ثانيه: 'ثانية',
  قائمه: 'قائمة',
  دائمه: 'دائمة',
  رئيسيه: 'رئيسية',
  فرعيه: 'فرعية',
  ثانويه: 'ثانوية',
  بسيطه: 'بسيطة',
  سليمه: 'سليمة',
  واضحه: 'واضحة',
  مفتوحه: 'مفتوحة',
  مغلقه: 'مغلقة',
  مسدوده: 'مسدودة',
  مبلله: 'مبللة',
  جافه: 'جافة',
  متشققه: 'متشققة',
  مقطوعه: 'مقطوعة',
  معطله: 'معطلة',
  مركبه: 'مركبة',
  مفكوكه: 'مفكوكة',
  مرتفعه: 'مرتفعة',
  منخفضه: 'منخفضة',
  مناسبه: 'مناسبة',
  حادثه: 'حادثة',
  فكره: 'فكرة',
  كلمه: 'كلمة',
  جمله: 'جملة',
  خطوه: 'خطوة',
  مرحله: 'مرحلة',
  عمليه: 'عملية',
  نتيجه: 'نتيجة',
  ورقه: 'ورقة',
  نسخه: 'نسخة',
  رساله: 'رسالة',
  مهمه: 'مهمة',
  خدمه: 'خدمة',
  جوده: 'جودة',
  كلفه: 'كلفة',
  تكلفه: 'تكلفة',
  قيمه: 'قيمة',
  فاتوره: 'فاتورة',
  مواصفه: 'مواصفة',
  مده: 'مدة',
  فتره: 'فترة',
  موافقه: 'موافقة',
  متابعه: 'متابعة',
  مراجعه: 'مراجعة',
  معالجه: 'معالجة',
  مراقبه: 'مراقبة',
  توصيله: 'توصيلة',
  شبكه: 'شبكة',
  وحده: 'وحدة',
  سخانه: 'سخانة',
  مروحه: 'مروحة',
  مضخه: 'مضخة',
  بلاطه: 'بلاطة',
  نعله: 'نعلة',
  زاويه: 'زاوية',
  حافه: 'حافة',
  قبه: 'قبة',
  طاوله: 'طاولة',
  خزانه: 'خزانة',
  مغسله: 'مغسلة',
  مقعده: 'مقعدة',
  دوره: 'دورة',
  حديقه: 'حديقة',
  ساحه: 'ساحة',
  بوابه: 'بوابة',
  سقفه: 'سقفة',
  ارضه: 'أرضه',
};

const DETACHED_WAW_TARGETS = new Set([
  'تم',
  'يجب',
  'في',
  'من',
  'على',
  'لكن',
  'أيضاً',
  'لا',
  'أن',
  'هي',
  'هو',
  'هم',
  'بعد',
  'قبل',
  'مع',
  'غير',
  'كل',
  'يمكن',
  'هذه',
  'هذا',
  'تمت',
  'كان',
  'كانت',
  'يتم',
  'تحتاج',
  'يحتاج',
  'يوجد',
  'توجد',
  'عند',
  'حيث',
  'لها',
  'له',
  'لهم',
  'بدون',
  'بشكل',
  'تمّ',
]);

const ARABIC_BOUNDARY = '[^\u0621-\u064A]';
const HINDI_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];

const listeners = new Set<(settings: DictionarySettings) => void>();

function cloneDefaultRules(): DictionaryRule[] {
  return DEFAULT_DICTIONARY_RULES.map((r) => ({ ...r }));
}

function createDefaultSettings(): DictionarySettings {
  return {
    enabled: true,
    generalAutoCorrectEnabled: true,
    rules: cloneDefaultRules(),
    updatedAt: Date.now(),
  };
}

export function loadDictionarySettings(): DictionarySettings {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDefaultSettings();
    const parsed = JSON.parse(raw) as Partial<DictionarySettings>;
    const rules = Array.isArray(parsed.rules)
      ? parsed.rules
          .filter(
            (r): r is DictionaryRule =>
              Boolean(r) &&
              typeof r.id === 'string' &&
              typeof r.from === 'string' &&
              typeof r.to === 'string' &&
              r.from.trim().length > 0
          )
          .map((r) => ({
            id: r.id,
            from: r.from.trim(),
            to: r.to.trim(),
            enabled: r.enabled !== false,
            isDefault: Boolean(r.isDefault),
          }))
      : cloneDefaultRules();
    return {
      enabled: parsed.enabled !== false,
      generalAutoCorrectEnabled: parsed.generalAutoCorrectEnabled !== false,
      rules,
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
    };
  } catch {
    return createDefaultSettings();
  }
}

export function saveDictionarySettings(settings: DictionarySettings): DictionarySettings {
  const clean: DictionarySettings = {
    enabled: settings.enabled !== false,
    generalAutoCorrectEnabled: settings.generalAutoCorrectEnabled !== false,
    rules: settings.rules
      .filter((r) => r.from.trim().length > 0)
      .map((r) => ({
        id: r.id,
        from: r.from.trim(),
        to: r.to.trim(),
        enabled: r.enabled !== false,
        isDefault: Boolean(r.isDefault),
      })),
    updatedAt: Date.now(),
  };
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // ignore storage quota errors
  }
  listeners.forEach((cb) => cb(clean));
  return clean;
}

export function subscribeDictionarySettings(
  cb: (settings: DictionarySettings) => void
): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function resetDictionaryToDefaults(): DictionarySettings {
  return saveDictionarySettings(createDefaultSettings());
}

export function createRuleId(): string {
  return `rule_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildFlexibleArabicPattern(phrase: string): RegExp {
  const trimmed = phrase.trim().replace(/\s+/g, ' ');
  const parts = trimmed.split(' ').map((word) => {
    // Allow flexible whitespace and light diacritics/tatweel inside Arabic phrases
    return escapeRegExp(word)
      .split('')
      .map((ch) => {
        if (ch === 'ه' || ch === 'ة') return '[هة]';
        if (ch === 'ي' || ch === 'ى') return '[يى]';
        if (ch === 'ا' || ch === 'أ' || ch === 'إ' || ch === 'آ') return '[اأإآ]';
        return ch;
      })
      .join('[\u0640\u064B-\u0652]*');
  });
  return new RegExp(parts.join('\\s+'), 'gi');
}

function normalizeWordWithPrefix(rawWord: string): string {
  // Exact dictionary match first
  if (GENERAL_ARABIC_WORD_FIXES[rawWord]) {
    return GENERAL_ARABIC_WORD_FIXES[rawWord];
  }

  // Handle common attached prefixes (و / ف / ب / ك / ل + ال) safely
  const prefixes = ['وال', 'فال', 'بال', 'كال', 'لال', 'لل', 'ال', 'و', 'ف'];
  for (const prefix of prefixes) {
    if (rawWord.startsWith(prefix) && rawWord.length - prefix.length >= 3) {
      const stem = rawWord.slice(prefix.length);
      const fixedStem = GENERAL_ARABIC_WORD_FIXES[stem];
      if (!fixedStem) continue;
      // Avoid doubling leading hamza for indefinite-only words unless compatible with ال
      if (prefix.endsWith('ال') || prefix === 'لل') {
        // Skip words where prefixing ال makes no sense (pronouns, prepositions, particles)
        if (
          stem === 'انا' ||
          stem === 'انت' ||
          stem === 'انتي' ||
          stem === 'انتم' ||
          stem === 'الى' ||
          stem === 'الي' ||
          stem === 'اذا' ||
          stem === 'اذن' ||
          stem === 'الا' ||
          stem === 'او' ||
          stem === 'انه' ||
          stem === 'انها' ||
          stem === 'انهم' ||
          stem === 'لان' ||
          stem === 'بان' ||
          stem === 'فان' ||
          stem === 'علا' ||
          stem === 'حتي' ||
          stem === 'متي' ||
          stem === 'فى'
        ) {
          continue;
        }
        return `${prefix}${fixedStem}`;
      }
      // For و / ف prefix, join smoothly
      return `${prefix}${fixedStem}`;
    }
  }

  return rawWord;
}

export function applyGeneralArabicAutoCorrect(
  input: string,
  protectedWords?: Set<string>
): { text: string; replacementsCount: number } {
  if (!input) return { text: '', replacementsCount: 0 };
  let output = input;
  let replacementsCount = 0;

  // 1. Convert Arabic-Indic digits (٠-٩) to Western digits (0-9) for consistent notes
  const digitsNormalized = output.replace(/[٠-٩]/g, (d) => String(HINDI_DIGITS.indexOf(d)));
  if (digitsNormalized !== output) {
    replacementsCount += 1;
    output = digitsNormalized;
  }

  // 2. Everyday multi-word phrases
  for (const [wrongPhrase, rightPhrase] of GENERAL_ARABIC_PHRASES) {
    const rx = new RegExp(
      `(^|${ARABIC_BOUNDARY})(${escapeRegExp(wrongPhrase).replace(/\s+/g, '\\s+')})(?=$|${ARABIC_BOUNDARY})`,
      'g'
    );
    output = output.replace(rx, (full, lead: string, match: string) => {
      if (match === rightPhrase) return full;
      replacementsCount += 1;
      return `${lead}${rightPhrase}`;
    });
  }

  // 3. Single-word everyday Arabic spelling / hamza / taa-marbuta / yaa / tanwin fixes
  const wordRx = /[\u0621-\u064A\u064B-\u0652]+/g;
  output = output.replace(wordRx, (token) => {
    if (protectedWords?.has(token)) return token;
    const stripped = token.replace(/[\u064B-\u0652]/g, '');
    if (protectedWords?.has(stripped)) return token;
    const fixed = normalizeWordWithPrefix(stripped);
    if (fixed !== stripped && fixed !== token) {
      replacementsCount += 1;
      return fixed;
    }
    return token;
  });

  // 4. Join detached conjunction "و " before common Arabic words (e.g., "و تم" -> "وتم")
  output = output.replace(
    new RegExp(`(^|${ARABIC_BOUNDARY})و\\s+([\u0621-\u064A\u064B-\u0652]+)(?=$|${ARABIC_BOUNDARY})`, 'g'),
    (full, lead: string, nextWord: string) => {
      if (!DETACHED_WAW_TARGETS.has(nextWord)) return full;
      replacementsCount += 1;
      return `${lead}و${nextWord}`;
    }
  );

  // 5. Collapse accidental consecutive duplicate Arabic words from speech recognition (e.g., "في في" -> "في")
  output = output.replace(
    new RegExp(`(^|${ARABIC_BOUNDARY})([\u0621-\u064A]{2,})\\s+\\2(?=$|${ARABIC_BOUNDARY})`, 'g'),
    (_full, lead: string, word: string) => {
      replacementsCount += 1;
      return `${lead}${word}`;
    }
  );

  // 6. Clean Arabic punctuation & spacing
  const beforePunct = output;
  output = output
    .replace(/([\u0621-\u064A])\s*,\s*(?=[\u0621-\u064A])/g, '$1، ')
    .replace(/([\u0621-\u064A])\s*\?/g, '$1؟')
    .replace(/\s+([،.؛:؟!])/g, '$1')
    .replace(/([،؛:])(?=[\u0621-\u064A0-9])/g, '$1 ')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
  if (output !== beforePunct) {
    replacementsCount += 1;
  }

  return { text: output, replacementsCount };
}

export function applyEngineeringDictionary(
  input: string,
  options?: { force?: boolean; settings?: DictionarySettings }
): { text: string; replacementsCount: number } {
  const settings = options?.settings ?? loadDictionarySettings();
  if (!input) return { text: '', replacementsCount: 0 };

  const runCustomDict = Boolean(options?.force || settings.enabled);
  const runGeneral = Boolean(options?.force || settings.generalAutoCorrectEnabled);
  if (!runCustomDict && !runGeneral) {
    return { text: input, replacementsCount: 0 };
  }

  let output = input.replace(/\u0640+/g, '');
  let replacementsCount = 0;

  // Protect exact words produced by custom dictionary rules so general normalization never overrides them
  const protectedWords = new Set<string>();

  if (runCustomDict) {
    // Replace longest phrases first so specific phrases win over shorter substrings
    const activeRules = settings.rules
      .filter((r) => r.enabled && r.from.trim().length > 0)
      .sort((a, b) => b.from.trim().length - a.from.trim().length);

    for (const rule of activeRules) {
      for (const w of rule.to.trim().split(/\s+/)) {
        if (w) protectedWords.add(w);
      }
      const pattern = buildFlexibleArabicPattern(rule.from);
      output = output.replace(pattern, (match) => {
        if (match === rule.to) return match;
        replacementsCount += 1;
        return rule.to;
      });
    }
  }

  if (runGeneral) {
    const generalRes = applyGeneralArabicAutoCorrect(output, protectedWords);
    output = generalRes.text;
    replacementsCount += generalRes.replacementsCount;
  }

  output = output.replace(/[ \t]{2,}/g, ' ').trim();
  return { text: output, replacementsCount };
}

export function appendDictatedText(
  existingText: string,
  dictatedText: string
): string {
  const cleanIncoming = dictatedText.trim();
  if (!cleanIncoming) return existingText;
  const trimmedExisting = existingText.replace(/\s+$/g, '');
  if (!trimmedExisting) return cleanIncoming;
  return `${trimmedExisting} ${cleanIncoming}`;
}
