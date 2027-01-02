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
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/[*`~|]/g, ' ')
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

// ─── المسار المباشر من جهاز المستخدم إلى جيميني (Aoede) ───
// خوادم Vercel تُحجب عن Gemini TTS المجاني (429 دائم من IP الخادم — مثبت حياً بقياسات
// متكررة بنفس المفتاح الحي خارجها)، لذا يُولَّد الصوت الطبيعي من جهاز المستخدم مباشرة.
// المفتاح يدخله المستخدم بنفسه من «الإعدادات ← جنة» ويُحفظ على جهازه فقط (localStorage)
// — لا يُحقن وقت البناء أبداً حتى لا يتسرّب أي مفتاح حيّ داخل الحزم العامة (2.62).
// بدونه يسقط التسلسل تلقائياً لسلمى العصبية عبر خادم الصوت. يُفضّل تقييد المفتاح في
// لوحة جوجل على Generative Language API فقط.
const TTS_WORKER_URL = ''; // يُفعَّل تلقائياً عند نشر Cloudflare Worker (نفس عقد /api/tts)
export const GEMINI_USER_KEY = 'jannah-gemini-key-v1';
export function geminiKeys() {
  try {
    const raw = localStorage.getItem(GEMINI_USER_KEY) || '';
    return raw.split(/[\s,;]+/).map((k) => k.trim()).filter((k) => k.length >= 20);
  } catch { return []; }
}
const GEMINI_DIRECT_MODELS = [
  { name: 'gc38voice', model: 'gemini-3.8-flash-tts', shape: 'voice', ms: 25000 },
  { name: 'gc38lite', model: 'gemini-3.8-flash-lite-tts', shape: 'voice', ms: 25000 },
  { name: 'gc31', model: 'gemini-3.1-flash-tts-preview', shape: 'prebuilt', ms: 30000 },
  { name: 'gc31voice', model: 'gemini-3.1-flash-tts-preview', shape: 'voice', ms: 25000 },
  { name: 'flash25', model: 'gemini-2.5-flash-preview-tts', shape: 'prebuilt', ms: 60000 },
];

function pcmToWavBlob(b64, rate = 24000) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const buf = new ArrayBuffer(44 + bytes.length);
  const v = new DataView(buf);
  const wstr = (off, str) => { for (let i = 0; i < str.length; i++) v.setUint8(off + i, str.charCodeAt(i)); };
  wstr(0, 'RIFF'); v.setUint32(4, 36 + bytes.length, true); wstr(8, 'WAVE');
  wstr(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
  v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  wstr(36, 'data'); v.setUint32(40, bytes.length, true);
  new Uint8Array(buf, 44).set(bytes);
  return new Blob([buf], { type: 'audio/wav' });
}

async function geminiDirectOnce(md, key, text, _ratePct, signal) {
  const speechConfig = md.shape === 'voice'
    ? { languageCode: 'ar-EG', voiceConfig: { voice: 'Aoede' } }
    : { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Aoede' } } };
  const body = {
    contents: [{ parts: [{ text }] }], // نص عادي تماماً: اللهجة في النص نفسه، وأي تعليمات أسلوب قد تُقرأ بصوت عالٍ (شُوهِد حياً)
    generationConfig: { responseModalities: ['AUDIO'], speechConfig },
  };
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${md.model}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) { const e = new Error(`gemini ${res.status}`); e.status = res.status; throw e; }
  const j = await res.json();
  const part = (j?.candidates?.[0]?.content?.parts || []).find((x) => x.inlineData?.data || x.inline_data?.data);
  const data = part?.inlineData?.data || part?.inline_data?.data;
  if (!data) throw new Error('gemini no audio');
  const mime = part?.inlineData?.mimeType || part?.inline_data?.mimeType || '';
  const rate = Number(/rate=(\d+)/.exec(mime)?.[1]) || 24000;
  return pcmToWavBlob(data, rate);
}

// (حذف مسار جيميني المباشر البطيء في 2.47 — استُبدل بسلسلة مزوّدين سريعة ذاتية الشفاء أدناه)

// كاش صوت دائم (localStorage): نفس النص لا يحرق الحصة اليومية مرتين حتى بعد إغلاق التطبيق
const TTS_PERSIST_KEY = 'jannah-tts-cache-v1';
function persistRead() { try { return JSON.parse(localStorage.getItem(TTS_PERSIST_KEY) || '{}'); } catch { return {}; } }
async function persistGet(key) {
  try {
    const d = persistRead()[key];
    if (!d) return null;
    const res = await fetch(d); // dataURL ← Blob
    return res.ok ? await res.blob() : null;
  } catch { return null; }
}
function persistSet(key, blob) {
  try {
    if (typeof FileReader === 'undefined' || !blob) return;
    const rd = new FileReader();
    rd.onload = () => {
      try {
        const c = persistRead();
        c[key] = String(rd.result);
        const entries = Object.entries(c);
        let total = entries.reduce((acc, [, v]) => acc + v.length, 0);
        while (entries.length > 12 || total > 1200000) {
          const [k0, v0] = entries.shift();
          delete c[k0]; total -= v0.length;
        }
        localStorage.setItem(TTS_PERSIST_KEY, JSON.stringify(c));
      } catch { }
    };
    rd.readAsDataURL(blob);
  } catch { }
}

async function fetchWorkerBlob(text, ratePct, pitchPct, voice, signal) {
  const res = await fetch(TTS_WORKER_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, rate: ratePct, pitch: pitchPct, voice }),
    signal,
  });
  if (!res.ok) { const e = new Error(`worker http ${res.status}`); e.status = res.status; throw e; }
  const provider = res.headers?.get?.('x-tts-provider') || '';
  if (provider.includes('gemini-failed')) throw new Error('worker gemini-failed');
  const blob = await res.blob();
  if (!blob || blob.size < 400) throw new Error('worker empty audio');
  return blob;
}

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

// ─── سلسلة مزوّدات الصوت (2.47): ذاتية الشفاء — آخر مزوّد ناجح يُحفظ ويُجرّب أولاً، والفاشل يُعزل مؤقتاً ───
// الجذر الذي أصلحناه نهائياً: كان النظام معتمداً على حصة جيميني الصغيرة + خادم واحد،
// وبطء محاولاتهما كان يُسقط النطق لصوت جهاز روبوتي. الآن أسرع مزوّد بشري مباشر من الجهاز
// (قوقل الطبيعي بلا مفتاح وبلا خادم) يسبق الكل، وأي صوت بشري من الخادم يُقبل فوراً بلا انتظار.

export const TTS_ENGINES = [
  { id: 'auto', label: 'تلقائي ذكي', icon: '✨' },
  { id: 'google', label: 'قوقل الطبيعي', icon: '🎧' },
  { id: 'vercel', label: 'خادم الصوت', icon: '☁️' },
  { id: 'gemini', label: 'جيميني مباشر', icon: '💎' },
  { id: 'device', label: 'صوت الجهاز', icon: '🔊' },
];
const ENGINE_KEY = 'jannah-tts-engine-v2';
// ترحيل دائم 2.59: من اختار «قوقل» يدوياً قديماً (الصوت المسطح) يعود لـ«تلقائي ذكي» مرة واحدة —
// لأن الاختيار القديم كان قفلاً كاملاً ويحبس الصوت الطبيعي للأبد؛ بعد الترحيل الاختيار اليدوي تفضيلٌ لا قفل.
const ENGINE_MIGRATED_KEY = 'jannah-tts-engine-migrated-v3';
export function getTtsEngine() {
  try {
    if (!localStorage.getItem(ENGINE_MIGRATED_KEY)) {
      try { localStorage.setItem(ENGINE_MIGRATED_KEY, '1'); } catch { }
      if (localStorage.getItem(ENGINE_KEY) === 'google') localStorage.setItem(ENGINE_KEY, 'auto');
    }
    const v = localStorage.getItem(ENGINE_KEY);
    return TTS_ENGINES.some((e) => e.id === v) ? v : 'auto';
  } catch { return 'auto'; }
}
export function setTtsEngine(v) { try { localStorage.setItem(ENGINE_KEY, v); } catch { } }
export function providerLabel(id) {
  return { google: 'قوقل الطبيعي 🎧', vercel: 'خادم الصوت ☁️', gemini: 'جيميني مباشر 💎', device: 'صوت الجهاز 🔊', worker: 'خادم الصوت ☁️', cache: 'ذاكرة صوتية 💾' }[id] || 'تلقائي ذكي ✨';
}
const providerBrokenUntil = new Map();
function cooldownMsFor(e) {
  const st = Number(e?.status) || 0;
  if (st === 401 || st === 403) return 60 * 60 * 1000; // مفتاح/حساب ميت لن يُشفى وحده — يُعزل ساعة كاملة
  if (st === 429) return 15 * 60 * 1000; // حصة يومية نفدت — ربع ساعة ثم إعادة محاولة لطيفة
  return 180000;
}
function markBroken(id, e) { providerBrokenUntil.set(id, Date.now() + cooldownMsFor(e)); }
function isBroken(id) { return (providerBrokenUntil.get(id) || 0) > Date.now(); }
function markGood(id) { providerBrokenUntil.delete(id); }

// قوقل TTS مباشر من الجهاز: رابط MP3 يُشغَّل بعنصر Audio — لا مفتاح ولا خادم ولا مشكلة CORS للتشغيل
const GOOGLE_TTS_MAX = 180;
export function googleTtsUrl(text) {
  return `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=ar&q=${encodeURIComponent(String(text).slice(0, GOOGLE_TTS_MAX))}`;
}
function probeAudioUrl(url, signal, ms = 6000) {
  return new Promise((resolve) => {
    let done = false;
    const a = new Audio();
    a.preload = 'auto';
    const timer = setTimeout(() => finish(false), ms);
    const onAbort = () => { clearTimeout(timer); finish(false); };
    const finish = (v) => {
      if (done) return;
      done = true;
      try { signal?.removeEventListener?.('abort', onAbort); } catch { }
      try { a.pause(); a.removeAttribute('src'); a.load(); } catch { }
      resolve(v);
    };
    const ok = () => { clearTimeout(timer); finish(true); };
    a.onloadedmetadata = ok;
    a.oncanplay = ok;
    a.onerror = () => { clearTimeout(timer); finish(false); };
    try { signal?.addEventListener?.('abort', onAbort, { once: true }); } catch { }
    a.src = url;
  });
}
async function fetchGoogleSource(text, signal) {
  const url = googleTtsUrl(text);
  if (!(await probeAudioUrl(url, signal))) throw new Error('google tts failed');
  return { kind: 'url', value: url, provider: 'google' };
}

// خادم الصوت (Vercel): محاولة واحدة سريعة — صوت بشري (جيميني أو سلمى) يُقبل فوراً بلا انتظار إعادة محاولة عقيم
async function fetchVercelSource(text, ratePct, pitchPct, voice, signal) {
  const res = await fetch(TTS_API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, rate: ratePct, pitch: pitchPct, voice }),
    signal,
  });
  if (!res.ok) { const e = new Error(`tts http ${res.status}`); e.status = res.status; throw e; }
  const blob = await res.blob();
  if (!blob || blob.size < 400) throw new Error('tts empty audio');
  return { kind: 'blob', value: blob, provider: 'vercel' };
}

// جيميني مباشر سريع الإخفاق: أول مزوّد بالسلسلة (أجود صوت) لكن بلا إهدار وقت —
// مفتاح يرد 401/403 يُعلَّم ميتاً لهذه الجلسة فوراً ولا تُجرَّب عليه بقية الموديلات،
// و429 ينقلنا للمفتاح التالي مباشرة؛ أي فشل سريع يسلّم لخادم الصوت بلا انتظار عقيم.
const geminiDeadKeys = new Set();
async function fetchGeminiFast(text, signal) {
  let lastErr = null;
  for (const key of geminiKeys()) {
    if (geminiDeadKeys.has(key)) continue;
    for (const md of GEMINI_DIRECT_MODELS.slice(0, 2)) {
      if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 7000);
      const onAbort = () => ctrl.abort();
      signal?.addEventListener?.('abort', onAbort, { once: true });
      try {
        const blob = await geminiDirectOnce(md, key, text, 0, ctrl.signal);
        if (blob && blob.size >= 400) return { kind: 'blob', value: blob, provider: 'gemini' };
      } catch (e) {
        lastErr = e;
        if (signal?.aborted) throw e;
        if (e?.status === 401 || e?.status === 403) { geminiDeadKeys.add(key); break; }
        if (e?.status === 429) break;
      } finally {
        clearTimeout(timer);
        try { signal?.removeEventListener?.('abort', onAbort); } catch { }
      }
    }
  }
  throw lastErr || new Error('gemini failed');
}

async function fetchWorkerSource(text, ratePct, pitchPct, voice, signal) {
  const blob = await fetchWorkerBlob(text, ratePct, pitchPct, voice, signal);
  return { kind: 'blob', value: blob, provider: 'worker' };
}

function providerOrder(engine) {
  if (engine === 'device') return [];
  if (engine && engine !== 'auto') {
    // الاختيار اليدوي «تفضيل أول» لا قفل: يبدأ بمحرك المستخدم ثم يكمل بسلسلة الجودة — فلا يعلق أبداً على صوت مسطح وحده
    const pref = [];
    const pp = (id) => { if (id && !pref.includes(id)) pref.push(id); };
    if (TTS_WORKER_URL) pp('worker');
    pp(engine); pp('gemini'); pp('vercel'); pp('google');
    return pref.filter((id) => !isBroken(id));
  }
  const order = [];
  const push = (id) => { if (id && !order.includes(id)) order.push(id); };
  if (TTS_WORKER_URL) push('worker');
  // جودة الصوت أولاً دائماً: جيميني Aoede ← خادم الصوت (سلمى العصبية) ← قوقل ← جهاز.
  // (كان lastGood يرفع أول ناجح للأبد — فبعد موت مفتاح جيميني قفل قوقل المسطح على القمة
  //  حتى بعد عودة الأفضل؛ أُلغي القفل نهائياً، والعزل المؤقت وحده يتخطى الميت.)
  push('gemini');
  push('vercel');
  push('google');
  return order.filter((id) => !isBroken(id));
}

const PROVIDER_TIMEOUTS = { google: 7000, vercel: 12000, gemini: 20000, worker: 12000 };
const sourceCache = new Map();

async function fetchChunkSource(text, { ratePct, pitchPct, voice, signal }) {
  const engine = getTtsEngine();
  if (engine === 'device') { const e = new Error('device-only'); e.deviceOnly = true; throw e; }
  const key = `${voice}|${ratePct}|${pitchPct}|${text}`;
  const cached = sourceCache.get(key);
  if (cached) return cached;
  if (voice.startsWith('gemini-')) {
    const persisted = await persistGet(key);
    if (persisted && persisted.size >= 400) {
      const s = { kind: 'blob', value: persisted, provider: 'cache' };
      sourceCache.set(key, s);
      return s;
    }
  }
  let lastErr = null;
  for (const pid of providerOrder(engine)) {
    if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
    if (pid === 'gemini' && !geminiKeys().length) continue;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), PROVIDER_TIMEOUTS[pid] || 10000);
    const onAbort = () => ctrl.abort();
    signal?.addEventListener?.('abort', onAbort, { once: true });
    try {
      let src;
      if (pid === 'google') src = await fetchGoogleSource(text, ctrl.signal);
      else if (pid === 'vercel') src = await fetchVercelSource(text, ratePct, pitchPct, voice, ctrl.signal);
      else if (pid === 'worker') src = await fetchWorkerSource(text, ratePct, pitchPct, voice, ctrl.signal);
      else src = await fetchGeminiFast(text, ctrl.signal);
      markGood(pid);
      sourceCache.set(key, src);
      if (sourceCache.size > 80) sourceCache.delete(sourceCache.keys().next().value);
      if (src.kind === 'blob') persistSet(key, src.value);
      return src;
    } catch (e) {
      lastErr = e;
      if (signal?.aborted) throw e;
      markBroken(pid, e);
    } finally {
      clearTimeout(timer);
      try { signal?.removeEventListener?.('abort', onAbort); } catch { }
    }
  }
  throw lastErr || new Error('all tts providers failed');
}

// نطق الدفعات بتسلسل مع جلب الدفعة التالية أثناء تشغيل الحالية (بلا وقفات)، والإعلان عن المحرك المستخدم
export async function speakChunksNeural(chunks, { rate = 1.08, voice = 'gemini-aoede', onChunkDone, onEngine } = {}) {
  if (!chunks?.length) return;
  stopNeuralSpeech();
  const ctrl = new AbortController();
  neuralAbort = ctrl;
  const audio = new Audio();
  audio.preload = 'auto';
  neuralAudio = audio;
  const ratePct = rateToProsody(rate);
  const getSrc = (i) => fetchChunkSource(chunks[i], { ratePct, pitchPct: pitchToProsody(pitchForChunk(chunks[i])), voice, signal: ctrl.signal });
  let pending = getSrc(0);
  let announced = '';
  for (let i = 0; i < chunks.length; i++) {
    const src = await pending;
    if (src.provider !== announced) { announced = src.provider; try { onEngine?.(src.provider); } catch { } }
    if (i + 1 < chunks.length) {
      pending = getSrc(i + 1);
      pending.catch(() => { });
    }
    if (ctrl.signal.aborted) throw new DOMException('aborted', 'AbortError');
    const url = src.kind === 'blob' ? URL.createObjectURL(src.value) : src.value;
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
      if (src.kind === 'blob') URL.revokeObjectURL(url);
    }
    onChunkDone?.(i);
  }
}

// ─── أصوات الجهاز: تصنيف أفضل صوت عربي (مصري أولاً ثم نسائي) — الاحتياطي الأخير فقط ───
const FEMALE_VOICE_HINTS = ['salma', 'zari', 'zariyah', 'zaria', 'layla', 'leila', 'maryam', 'mariam', 'noura', 'noora', 'latifa', 'hessa', 'sara', 'sarah', 'fatima', 'fatimah', 'amira', 'rania', 'female', 'woman'];
function scoreDeviceVoice(v) {
  const lang = String(v.lang || '').toLowerCase();
  const name = String(v.name || '').toLowerCase();
  let sc = 0;
  if (lang === 'ar-eg') sc += 100;
  else if (lang.startsWith('ar')) sc += 40;
  if (FEMALE_VOICE_HINTS.some((h) => name.includes(h))) sc += 60;
  if (name.includes('salma')) sc += 30;
  if (name.includes('natural') || name.includes('neural') || name.includes('online')) sc += 50;
  if (name.includes('microsoft')) sc += 25;
  if (name.includes('google')) sc += 15;
  if (name.includes('espeak')) sc -= 200; // صوت espeak آليّ صرف — لا يُختار أبداً إن وُجد بديل أعقل
  if (v.default) sc += 5;
  return sc;
}
export function listArabicDeviceVoices() {
  try {
    const voices = window.speechSynthesis?.getVoices?.() || [];
    return voices
      .filter((v) => String(v.lang || '').toLowerCase().startsWith('ar'))
      .sort((a, b) => scoreDeviceVoice(b) - scoreDeviceVoice(a))
      .map((v) => ({ voiceURI: v.voiceURI, name: v.name, lang: v.lang, isDefault: !!v.default }));
  } catch { return []; }
}
export function pickArabicDeviceVoice(preferredURI = '') {
  try {
    const voices = window.speechSynthesis?.getVoices?.() || [];
    if (!voices.length) return null;
    if (preferredURI) {
      const pref = voices.find((v) => v.voiceURI === preferredURI);
      if (pref) return pref;
    }
    const ranked = [...voices].sort((a, b) => scoreDeviceVoice(b) - scoreDeviceVoice(a));
    const best = ranked[0];
    if (best && String(best.lang || '').toLowerCase().startsWith('ar')) return best;
    return ranked.find((v) => String(v.lang || '').toLowerCase().startsWith('ar')) || null;
  } catch { return null; }
}
export function ensureVoicesReady(timeoutMs = 1500) {
  return new Promise((resolve) => {
    try {
      const ss = window.speechSynthesis;
      if (!ss) return resolve();
      const has = () => (ss.getVoices?.() || []).some((v) => String(v.lang || '').toLowerCase().startsWith('ar'));
      if (has()) return resolve();
      let done = false;
      const finish = () => { if (done) return; done = true; try { ss.removeEventListener?.('voiceschanged', onCh); } catch { } clearTimeout(timer); resolve(); };
      const onCh = () => { if (has()) finish(); };
      const timer = setTimeout(finish, timeoutMs);
      try { ss.addEventListener?.('voiceschanged', onCh); ss.getVoices?.(); } catch { finish(); }
    } catch { resolve(); }
  });
}
export const DEVICE_VOICE_KEY = 'jannah-device-voice-uri';
