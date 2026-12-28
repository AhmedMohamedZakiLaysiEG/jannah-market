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

// تقطيع كلامي ذكي: جُمل كاملة تتجمع في دفعات أطول (حتى الحد المطلوب: 700 للجيميني) عشان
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
  return out.filter(Boolean).slice(0, 20);
}

// نغمة طبيعية: السؤال يطلع لفوق شوية، والتعجب أعلى، والخبر ثابت وهادي
export function pitchForChunk(chunk) {
  const s = String(chunk || '');
  if (/[؟?]\s*$/.test(s.trim()) || s.includes('؟')) return 1.12;
  if (s.includes('!')) return 1.08;
  return 1.02;
}

// ─── صوت «جنة» الوحيد: جيميني Aoede البشري بالمصرية (ar-EG) عبر بروكسي /api/tts ───
// المسار الأساسي دائماً جيميني طبيعي؛ سلمى على الخادم شبكة أمان أخيرة فقط (تُكشف بهيدر
// gemini-failed فيعيد العميل الطلب)، وعند أي فشل كامل يرجع المستهلك لصوت الجهاز من نفس النقطة.

const TTS_API_URL = 'https://jannah-market-api-cyan.vercel.app/api/tts';

// صوت «جنة» الوحيد: جيميني Aoede بالمصرية الصريحة (ar-EG)
export const JANNA_VOICES = [
  { id: 'gemini-aoede', label: 'دافئة — مصرية طبيعية', short: 'دافئة' },
];
export function voiceLabel(id) {
  return JANNA_VOICES.find((v) => v.id === id)?.label || JANNA_VOICES[0].label;
}

// تحويل سرعة الواجهة (1.0 / 1.08 / 1.18) لنسبة prosody مئوية
export function rateToProsody(rate) {
  const r = Number(rate) || 1.08;
  if (r >= 1.15) return 16;
  if (r >= 1.04) return 8;
  return 0;
}

export function pitchToProsody(pitch) {
  const p = Number(pitch) || 1.02;
  return Math.max(-10, Math.min(30, Math.round((p - 1) * 100) - 2));
}

const neuralCache = new Map();
let neuralAbort = null;
let neuralAudio = null;
let neuralSettle = null;

export function stopNeuralSpeech() {
  try { neuralAbort?.abort(); } catch { }
  neuralAbort = null;
  try { neuralSettle?.reject(new DOMException('aborted', 'AbortError')); } catch { }
  neuralSettle = null;
  try { neuralAudio?.pause(); } catch { }
}

async function fetchChunkBlob(text, ratePct, pitchPct, voice, signal, retries = 1) {
  const key = `${voice}|${ratePct}|${pitchPct}|${text}`;
  if (neuralCache.has(key)) return neuralCache.get(key);
  const doFetch = async () => {
    const res = await fetch(TTS_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, rate: ratePct, pitch: pitchPct, voice }),
      signal,
    });
    if (!res.ok) throw new Error(`tts http ${res.status}`);
    const provider = res.headers?.get?.('x-tts-provider') || '';
    const blob = await res.blob();
    if (!blob || blob.size < 400) throw new Error('tts empty audio');
    return { blob, provider };
  };
  let { blob, provider } = await doFetch();
  // لو سقط الخادم احتياطياً (حصة جيميني لحظياً) نعيد الطلب بعد تنفّس قصير —
  // للدفعات التالية يحدث ذلك أثناء تشغيل السابقة فلا تأخير محسوساً، وللأولى محاولة واحدة
  const retryDelays = [4000, 9000];
  for (let attempt = 0; attempt < retries && voice.startsWith('gemini-') && provider.includes('gemini-failed'); attempt++) {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, retryDelays[attempt] ?? 9000);
      signal?.addEventListener?.('abort', () => {
        clearTimeout(timer);
        reject(new DOMException('aborted', 'AbortError'));
      }, { once: true });
    });
    try {
      const again = await doFetch();
      if (!again.provider.includes('gemini-failed')) { blob = again.blob; provider = again.provider; break; }
    } catch { break; }
  }
  // لا نخزّن صوت السقوط الاحتياطي (سلمى) — إعادة نفس النص لاحقاً تستحق محاولة جيميني من جديد
  if (!provider.includes('gemini-failed')) {
    neuralCache.set(key, blob);
    if (neuralCache.size > 60) neuralCache.delete(neuralCache.keys().next().value);
  }
  return blob;
}

// نطق الدفعات بالصوت البشري بتسلسل، مع جلب الدفعة التالية أثناء تشغيل الحالية
// حتى لا تتوقف بين الجمل. onChunkDone(i) بعد اكتمال كل دفعة فعلاً.
// عند أي فشل يُرمى خطأ — على المستهلك إكمال الباقي بصوت الجهاز من حيث توقف.
export async function speakChunksNeural(chunks, { rate = 1.08, voice = 'gemini-aoede', onChunkDone } = {}) {
  if (!chunks?.length) return;
  stopNeuralSpeech();
  const ctrl = new AbortController();
  neuralAbort = ctrl;
  const audio = new Audio();
  audio.preload = 'auto';
  neuralAudio = audio;
  const ratePct = rateToProsody(rate);
  const getBlob = (i) => fetchChunkBlob(chunks[i], ratePct, pitchToProsody(pitchForChunk(chunks[i])), voice, ctrl.signal, i === 0 ? 1 : 2);
  let pending = getBlob(0);
  for (let i = 0; i < chunks.length; i++) {
    const blob = await pending;
    if (i + 1 < chunks.length) {
      pending = getBlob(i + 1);
      pending.catch(() => { }); // تجنّب unhandled rejection قبل await التالي
    }
    if (ctrl.signal.aborted) throw new DOMException('aborted', 'AbortError');
    const url = URL.createObjectURL(blob);
    try {
      await new Promise((resolve, reject) => {
        let settled = false;
        const settle = (fn, v) => {
          if (settled) return;
          settled = true;
          if (neuralSettle?.reject === settleReject) neuralSettle = null;
          fn(v);
        };
        const settleResolve = () => settle(resolve);
        const settleReject = (e) => settle(reject, e || new Error('audio playback failed'));
        neuralSettle = { resolve: settleResolve, reject: settleReject };
        audio.onended = settleResolve;
        audio.onerror = () => settleReject(new Error('audio playback failed'));
        audio.src = url;
        const pr = audio.play();
        if (pr && pr.catch) pr.catch((e) => settleReject(e));
      });
    } finally {
      URL.revokeObjectURL(url);
    }
    onChunkDone?.(i);
  }
}
