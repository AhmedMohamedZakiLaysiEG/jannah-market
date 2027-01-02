// ─── Cloudflare Worker: وسيط صوت جيميني (Aoede) ───
// لماذا؟ عناوين Vercel تُحجب عن Gemini TTS المجاني (429 دائم — مثبت حياً). هذا الوسيط
// يستدعي جوجل من شبكة Cloudflare والمفتاح مخفي كأسرار Worker (لا كشف في العميل).
// النشر: wrangler deploy + تعيين الأسرار GEMINI_API_KEY / GEMINI_API_KEY_2 / ...
// العقد: POST { text, rate?, pitch?, voice? } ← صوت WAV + هيدر X-TTS-Provider
// (نفس عقد Vercel /api/tts) — عندها يُضبط TTS_WORKER_URL في src/lib/speech.js.

const MODELS = [
  { name: 'gc38voice', model: 'gemini-3.8-flash-tts', shape: 'voice', ms: 20000 },
  { name: 'gc38lite', model: 'gemini-3.8-flash-lite-tts', shape: 'voice', ms: 20000 },
  { name: 'gc31', model: 'gemini-3.1-flash-tts-preview', shape: 'prebuilt', ms: 25000 },
  { name: 'gc31voice', model: 'gemini-3.1-flash-tts-preview', shape: 'voice', ms: 20000 },
  { name: 'flash25', model: 'gemini-2.5-flash-preview-tts', shape: 'prebuilt', ms: 50000 },
];

function paceWordsAr(ratePct) {
  if (ratePct >= 15) return 'بسرعة سريعة وحماسية لكن واضحة تماماً';
  if (ratePct >= 8) return 'بسرعة طبيعية سريعة ومريحة';
  return 'بهدوء ووضوح وبسرعة معتدلة';
}
function styleTextAr(text, ratePct) {
  const q = /[؟?]\s*$/.test(String(text).trim()) || String(text).includes('؟');
  return `تحدثي بصوت امرأة مصرية محترفة دافئة وطبيعية تماماً كأنك إنسانة حقيقية تتكلم، بلهجة عامية مصرية واضحة، كأنك مستشارة سوبر ماركت موثوقة تتحدث مع صاحب المحل، ${paceWordsAr(ratePct)}${q ? '، وبنبرة سؤال طبيعية في النهاية' : ''}. اقرئي النص التالي فقط ولا تضيفي أي شيء آخر: ${text}`;
}

function pcmToWav(b64, rate = 24000) {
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
  return buf;
}

async function geminiOnce(md, key, text, ratePct) {
  const speechConfig = md.shape === 'voice'
    ? { languageCode: 'ar-EG', voiceConfig: { voice: 'Aoede' } }
    : { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Aoede' } } };
  const body = {
    contents: [{ parts: [{ text }] }], // نص عادي: أي تعليمات أسلوب قد تُقرأ بصوت عالٍ
    generationConfig: { responseModalities: ['AUDIO'], speechConfig },
  };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), md.ms);
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${md.model}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    if (!res.ok) { const e = new Error(`gemini ${res.status}`); e.status = res.status; throw e; }
    const j = await res.json();
    const part = (j?.candidates?.[0]?.content?.parts || []).find((x) => x.inlineData?.data || x.inline_data?.data);
    const data = part?.inlineData?.data || part?.inline_data?.data;
    if (!data) throw new Error('gemini no audio');
    const mime = part?.inlineData?.mimeType || part?.inline_data?.mimeType || '';
    const rate = Number(/rate=(\d+)/.exec(mime)?.[1]) || 24000;
    return { buf: pcmToWav(data, rate), model: md.name };
  } finally {
    clearTimeout(timer);
  }
}

const ALLOWED_ORIGINS = new Set([
  'https://ganaamarket.web.app',
  'https://ahmed-planner-705c5.web.app',
  'https://jannah-market-api-cyan.vercel.app',
  'https://localhost',
  'capacitor://localhost',
  'app://jannah-market',
]);
const MAX_BODY_CHARS = 200000;

export default {
  async fetch(req, env) {
    const origin = String(req.headers.get('Origin') || '');
    const originOk = !origin || origin === 'null' || ALLOWED_ORIGINS.has(origin) || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
    const CORS = {
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
    };
    if (origin && (ALLOWED_ORIGINS.has(origin) || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin))) {
      CORS['Access-Control-Allow-Origin'] = origin;
      CORS['Vary'] = 'Origin';
    }
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
    if (!originOk) return new Response(JSON.stringify({ error: 'origin_not_allowed' }), { status: 403, headers: { ...CORS, 'Content-Type': 'application/json' } });
    if (req.method !== 'POST') return new Response(JSON.stringify({ error: 'POST only' }), { status: 405, headers: CORS });
    let body = {};
    try {
      const raw = await req.text();
      if (raw.length > MAX_BODY_CHARS) return new Response(JSON.stringify({ error: 'payload_too_large' }), { status: 413, headers: { ...CORS, 'Content-Type': 'application/json' } });
      body = raw ? JSON.parse(raw) : {};
    } catch { }
    const text = String(body.text || '').replace(/\s+/g, ' ').trim();
    if (!text || text.length > 1600) {
      return new Response(JSON.stringify({ error: 'text required (max 1600 chars)' }), { status: 400, headers: { ...CORS, 'Content-Type': 'application/json' } });
    }
    const ratePct = Math.max(-50, Math.min(100, Number(body.rate) || 10));
    const keys = [env.GEMINI_API_KEY, env.GEMINI_API_KEY_2, env.GEMINI_API_KEY_3, env.GEMINI_API_KEY_4, env.GEMINI_API_KEY_5, env.GEMINI_API_KEY_6]
      .map((k) => String(k || '').trim()).filter(Boolean).filter((k, i, a) => a.indexOf(k) === i);
    if (!keys.length) return new Response(JSON.stringify({ error: 'gemini key missing' }), { status: 500, headers: { ...CORS, 'Content-Type': 'application/json' } });
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    let lastErr = null;
    for (const key of keys) {
      for (const md of MODELS) {
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const { buf, model } = await geminiOnce(md, key, text, ratePct);
            return new Response(buf, {
              headers: { ...CORS, 'Content-Type': 'audio/wav', 'X-TTS-Provider': `gemini:Aoede@${model}` },
            });
          } catch (e) {
            lastErr = e;
            if ((e.status === 429 || e.status === 503) && attempt === 0) { await sleep(1800); continue; }
            break;
          }
        }
      }
    }
    return new Response(JSON.stringify({ error: `gemini failed: ${lastErr?.message || 'unknown'}` }), {
      status: 502,
      headers: { ...CORS, 'Content-Type': 'application/json', 'X-TTS-Provider': 'gemini-failed' },
    });
  },
};
