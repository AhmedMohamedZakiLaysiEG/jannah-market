// ─── نطق «جنة» الطبيعي ───
// تحويل أي نص (ردودها) لكلام عربي مصري منطوق سلس: الأرقام تتحول لكلمات
// مصرية طبيعية (١٤٤٠ جنيه ← «ألف وأربعمية وأربعين جنيه»)، والرموز والتنسيق
// يتشال، والجُمل بتتجمع في دفعات أطول عشان النطق يبقى متصل وسريع بلا تقطيع.

const ONES = ['صفر', 'واحد', 'اتنين', 'تلاتة', 'أربعة', 'خمسة', 'ستة', 'سبعة', 'تمنية', 'تسعة'];
const TEENS = ['عشرة', 'حداشر', 'اتناشر', 'تلاتاشر', 'أربعتاشر', 'خمستاشر', 'ستاشر', 'سبعتاشر', 'تمنتاشر', 'تسعتاشر'];
const TENS = ['', '', 'عشرين', 'تلاتين', 'أربعين', 'خمسين', 'ستين', 'سبعين', 'تمانين', 'تسعين'];
const HUNDREDS = ['', 'مية', 'ميتين', 'تلتمية', 'أربعمية', 'خمسمية', 'ستمية', 'سبعمية', 'تمنمية', 'تسعمية'];

function underThousand(n) {
  const parts = [];
  const h = Math.floor(n / 100);
  if (h) parts.push(HUNDREDS[h]);
  const r = n % 100;
  if (r) {
    if (r < 10) parts.push(ONES[r]);
    else if (r < 20) parts.push(TEENS[r - 10]);
    else {
      const t = Math.floor(r / 10);
      const o = r % 10;
      parts.push(o ? `${ONES[o]} و${TENS[t]}` : TENS[t]);
    }
  }
  return parts.join(' ');
}

function groupWords(count, one, two, few, many) {
  if (count === 1) return one;
  if (count === 2) return two;
  if (count >= 3 && count <= 10) return `${ONES[count]} ${few}`;
  return `${underThousand(count)} ${many}`;
}

function intWords(n) {
  if (n === 0) return 'صفر';
  const parts = [];
  const millions = Math.floor(n / 1e6);
  const thousands = Math.floor((n % 1e6) / 1e3);
  const rest = n % 1e3;
  if (millions) parts.push(groupWords(millions, 'مليون', 'مليونين', 'ملايين', 'مليون'));
  if (thousands) parts.push(groupWords(thousands, 'ألف', 'ألفين', 'آلاف', 'ألف'));
  if (rest) parts.push(underThousand(rest));
  return parts.join(' و');
}

// تحويل رقم (صحيح أو عشري) لكلمات عربية مصرية منطوقة طبيعية
export function numberToArabicWords(input) {
  const x = Number(input);
  if (!Number.isFinite(x)) return String(input ?? '');
  const neg = x < 0;
  const abs = Math.abs(x);
  const intPart = Math.floor(abs);
  const frac = Math.round((abs - intPart) * 100);
  let words = intWords(intPart);
  if (frac === 25) words += ' وربع';
  else if (frac === 50) words += ' ونص';
  else if (frac === 75) words += ' وتلاتة أرباع';
  else if (frac > 0) words += ` وفاصلة ${underThousand(frac)}`;
  return neg ? `سالب ${words}` : words;
}

// تحويل الأرقام داخل النص لكلمات — مع حماية الأكواد والموبايلات والباركود والتواريخ
export function convertNumbersInText(text) {
  return String(text || '').split(/\s+/).filter(Boolean).map((token) => {
    const m = /^([([«"'*]*)(-?\d[\d,]*(?:\.\d+)?)([\])»"'.،؛؟!:]*)$/.exec(token);
    if (!m) return token;
    const [, pre, coreRaw, post] = m;
    const core = coreRaw.replace(/,/g, '');
    const intDigits = (core.split('.')[0] || '').replace('-', '');
    if (intDigits.length > 8) return token; // باركود/أكواد طويلة
    if (intDigits.length >= 7 && intDigits.startsWith('0')) return token; // رقم موبايل
    const val = Number(core);
    if (!Number.isFinite(val) || Math.abs(val) >= 1e9) return token;
    return pre + numberToArabicWords(val) + post;
  }).join(' ');
}

// تلميع النص للنطق: حذف التنسيق والرموز، توحيد الأرقام الواردة، ثم تحويلها لكلمات
export function polishForSpeech(content) {
  let s = String(content || '')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[\u2600-\u27BF\u{1F000}-\u{1FAFF}\uFE0F]/gu, '')
    .replace(/\*\*/g, '')
    .replace(/#{1,6}\s*/g, '')
    .replace(/[•·←→]/g, '. ')
    .replace(/ج\.م/g, 'جنيه')
    .replace(/٪|%/g, ' في المية')
    .replace(/[—–]/g, '، ')
    .replace(/\{[^}]*\}/g, ' ')
    .replace(/\s+/g, ' ');
  s = convertNumbersInText(s);
  return s.replace(/\s+/g, ' ').trim();
}

// تقطيع كلامي ذكي: جُمل كاملة تتجمع في دفعات أطول (حتى ~200 حرف) عشان
// النطق يبقى متصلاً وسريعاً بلا وقفات عقيمة بين كل جملة والتانية
export function chunkForSpeech(text, maxChars = 200) {
  const clean = String(text || '').trim();
  if (!clean) return [];
  const sentences = clean.split(/(?<=[.!؟?])\s+/).map((x) => x.trim()).filter(Boolean);
  const out = [];
  let cur = '';
  const pushLong = (s) => {
    let rest = s;
    while (rest.length > maxChars) {
      let cut = rest.lastIndexOf('، ', maxChars);
      if (cut < maxChars * 0.4) cut = rest.lastIndexOf(' ', maxChars);
      if (cut <= 0) cut = maxChars;
      out.push(rest.slice(0, cut).trim());
      rest = rest.slice(cut).trim();
    }
    if (rest) out.push(rest);
  };
  for (const s of sentences) {
    if (s.length > maxChars) {
      if (cur) { out.push(cur); cur = ''; }
      pushLong(s);
      continue;
    }
    if (cur && cur.length + 1 + s.length > maxChars) { out.push(cur); cur = s; }
    else cur = cur ? `${cur} ${s}` : s;
  }
  if (cur) out.push(cur);
  return out.filter(Boolean).slice(0, 14);
}

// نغمة طبيعية: السؤال يطلع لفوق شوية، والتعجب أعلى، والخبر ثابت وهادي
export function pitchForChunk(chunk) {
  const s = String(chunk || '');
  if (/[؟?]\s*$/.test(s.trim()) || s.includes('؟')) return 1.12;
  if (s.includes('!')) return 1.08;
  return 1.02;
}
