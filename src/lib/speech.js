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

// ─── المسار المباشر من جهاز المستخدم إلى جيميني (Aoede) ───
// خوادم Vercel تُحجب عن Gemini TTS المجاني (429 دائم من IP الخادم — مثبت حياً بقياسات
// متكررة بنفس المفتاح الحي خارجها)، لذا يُولَّد الصوت الطبيعي من جهاز المستخدم مباشرة.
// المفتاح يُحقن وقت البناء من متغيرات البيئة (VITE_GEMINI_KEY) ولا يُحفظ في المستودع
// أبداً — يُبنى محلياً من .env.local ويُبنى في CI من أسرار المستودع. الضرر الأقصى عند
// تسرّبه من الحزمة محصور بحصة المشروع اليومية (10 طلبات/يوم لكل موديل). يُفضّل تقييد
// المفتاح في لوحة جوجل على Generative Language API فقط.
const TTS_WORKER_URL = ''; // يُفعَّل تلقائياً عند نشر Cloudflare Worker (نفس عقد /api/tts)
const GEMINI_DIRECT_KEYS = [
  import.meta.env?.VITE_GEMINI_KEY,
  import.meta.env?.VITE_GEMINI_KEY_2,
  import.meta.env?.VITE_GEMINI_KEY_3,
].map((k) => String(k || '').trim()).filter(Boolean);
const GEMINI_DIRECT_MODELS = [
  { name: 'gc38voice', model: 'gemini-3.8-flash-tts', shape: 'voice', ms: 25000 },
  { name: 'gc38lite', model: 'gemini-3.8-flash-lite-tts', shape: 'voice', ms: 25000 },
  { name: 'gc31', model: 'gemini-3.1-flash-tts-preview', shape: 'prebuilt', ms: 30000 },
  { name: 'gc31voice', model: 'gemini-3.1-flash-tts-preview', shape: 'voice', ms: 25000 },
  { name: 'flash25', model: 'gemini-2.5-flash-preview-tts', shape: 'prebuilt', ms: 60000 },
];

function paceWordsArClient(ratePct) {
  if (ratePct >= 15) return 'بسرعة سريعة وحماسية لكن واضحة تماماً';
  if (ratePct >= 8) return 'بسرعة طبيعية سريعة ومريحة';
  return 'بهدوء ووضوح وبسرعة معتدلة';
}
function styleTextAr(text, ratePct) {
  const q = /[؟?]\s*$/.test(String(text).trim()) || String(text).includes('؟');
  return `تحدثي بصوت امرأة مصرية محترفة دافئة وطبيعية تماماً كأنك إنسانة حقيقية تتكلم، بلهجة عامية مصرية واضحة، كأنك مستشارة سوبر ماركت موثوقة تتحدث مع صاحب المحل، ${paceWordsArClient(ratePct)}${q ? '، وبنبرة سؤال طبيعية في النهاية' : ''}. اقرئي النص التالي فقط ولا تضيفي أي شيء آخر: ${text}`;
}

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

async function geminiDirectOnce(md, key, text, ratePct, signal) {
  const speechConfig = md.shape === 'voice'
    ? { languageCode: 'ar-EG', voiceConfig: { voice: 'Aoede' } }
    : { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Aoede' } } };
  const body = {
    contents: [{ parts: [{ text: styleTextAr(text, ratePct) }] }],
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

async function fetchGeminiDirect(text, ratePct, signal) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let lastErr = null;
  for (const key of GEMINI_DIRECT_KEYS) {
    for (const md of GEMINI_DIRECT_MODELS) {
      for (let attempt = 0; attempt < 2; attempt++) {
        if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), md.ms);
        const onAbort = () => ctrl.abort();
        signal?.addEventListener?.('abort', onAbort, { once: true });
        try {
          return await geminiDirectOnce(md, key, text, ratePct, ctrl.signal);
        } catch (e) {
          lastErr = e;
          if (signal?.aborted) throw e;
          if ((e.status === 429 || e.status === 503) && attempt === 0) { await sleep(1800); continue; }
          break;
        } finally {
          clearTimeout(timer);
          signal?.removeEventListener?.('abort', onAbort);
        }
      }
    }
  }
  throw lastErr || new Error('gemini direct failed');
}

async function fetchWorkerBlob(text, ratePct, pitchPct, voice, signal) {
  const res = await fetch(TTS_WORKER_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, rate: ratePct, pitch: pitchPct, voice }),
    signal,
  });
  if (!res.ok) throw new Error(`worker http ${res.status}`);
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

async function fetchChunkBlob(text, ratePct, pitchPct, voice, signal, retries = 1) {
  const key = `${voice}|${ratePct}|${pitchPct}|${text}`;
  if (neuralCache.has(key)) return neuralCache.get(key);
  const tryCache = (blob) => {
    neuralCache.set(key, blob);
    if (neuralCache.size > 60) neuralCache.delete(neuralCache.keys().next().value);
    return blob;
  };
  // ١) Cloudflare Worker إن كان مهيأً (المفتاح مخفي) ٢) جيميني مباشرة من الجهاز ٣) خادم Vercel الاحتياطي
  if (TTS_WORKER_URL) {
    try { return tryCache(await fetchWorkerBlob(text, ratePct, pitchPct, voice, signal)); }
    catch (e) { if (signal?.aborted) throw e; }
  }
  if (voice.startsWith('gemini-') && GEMINI_DIRECT_KEYS.length) {
    try {
      const blob = await fetchGeminiDirect(text, ratePct, signal);
      if (blob && blob.size >= 400) return tryCache(blob);
    } catch (e) { if (signal?.aborted) throw e; }
  }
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
