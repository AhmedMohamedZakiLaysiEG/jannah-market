// ─── بروكسي صوت «جنة» — جيميني أولاً (Aoede, ar-EG) ───
// المسار الأساسي: Gemini TTS الطبيعي بسلسلة موديلات مدوّرة المفاتيح (v3.1).
// Edge TTS (SalmaNeural) شبكة أمان أخيرة فقط وتُعلَّم بهيدر gemini-failed كي يعيد العميل المحاولة.
// التطبيق يطلب: POST {text, rate, pitch, voice} ويستقبل صوتاً + هيدر X-TTS-Provider.

import WebSocket from 'ws';
import crypto from 'node:crypto';

export const config = { maxDuration: 60 };
export const maxDuration = 60;

const TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';
const GEC_VERSION = '2-143.0.3650.75';
const WIN_EPOCH = 11644473600;

const U32 = 0xFFFFFFFF;
const SHA_INITIAL = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
const SHA_STATE = [0xfd9fbea2, 0x91243ce7, 0xbe499094, 0xcd2e1e0a, 0x6c006f49, 0x4bd35ab, 0xfeb0a7e4, 0x3effbd2];
const SHA_SCHEDULE = [0xeb24bf9e, 0x1558691f, 0xa0c09ee2, 0xcfa32ba, 0xa622ee8c, 0xd1dd9491, 0xc0dd25a0, 0xf9e70ab6, 0xf0c31573, 0x7058ce4e, 0x7188e606, 0xe5ab33, 0xd258b060, 0x72766564];
const SHA_K = [0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0xfc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x6ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2];
const SHA_ADJ = 0xc9dc06a7;
const SHA_K_BLOCK = SHA_K.slice();
SHA_K_BLOCK[14] = SHA_ADJ;
const SIGMA0_ADJ = 0x059c0b80;
const SIGMA1_ADJ = 0x000b92c0;
const CS64_COEF = [[0xe82e91b1, 0xb32700d0], [0x44de24c6, 0x88dff51d], [0x3beb65bc, 0x29514038], [0xc89c5933, 0xb328cbdf], [0x8d1ec211, 0xd405b4d5], [0x314ef5d5, 0x26e55f3c], [0xe92491b1, 0x607801c6], [0xf0a5b9d5, 0x82b2c1fb], [0x6064cf3, 0xfa51a3da], [0xda79fa60, 0x207cc464], [0xbed20560, 0x3c3c74f3], [0x89f9c9f8, 0xd2d14b61], [0x35fa38c6, 0xbb04a2c1], [0xcb49e3c6, 0xc5626167]];
const CS64_FACTOR = 0x82893933;
const CS64_ADJ0 = 0xf2f90b1a;
const CS64_ADJ1 = 0x0b1a0000;

const u32 = (x) => x >>> 0;
const mul = (a, b) => Math.imul(a, b) >>> 0;
const rol16 = (v) => u32(((v << 16) | (v >>> 16)));
const rotr = (v, n) => u32((v >>> n) | (v << (32 - n)));
const sigma0 = (v) => u32((v >>> 7) ^ (v << 25) ^ (v >>> 18) ^ (v << 14) ^ (v >>> 3));
const sigma1 = (v) => u32((v >>> 17) ^ (v << 15) ^ (v >>> 19) ^ (v << 13) ^ (v >>> 10));

function expandSchedule(words, firstWord = 16) {
  for (let i = firstWord; i < 64; i++) {
    const x = words[i - 2];
    const y = words[i - 15];
    const s1 = sigma1(x);
    const s0 = sigma0(y);
    words.push(u32(s1 + words[i - 7] + s0 + words[i - 16]));
  }
}

function compress(state, words, firstRound, constants) {
  let [a, b, c, d, e, f, g, h] = state;
  for (let i = firstRound; i < 64; i++) {
    const S1 = u32(rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25));
    const ch = u32((e & f) ^ (~e & g));
    const t1 = u32(h + S1 + ch + constants[i] + words[i]);
    const S0 = u32(rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22));
    const maj = u32((a & b) ^ (a & c) ^ (b & c));
    const t2 = u32(S0 + maj);
    h = g; g = f; f = e; e = u32(d + t1);
    d = c; c = b; b = a; a = u32(t1 + t2);
  }
  return [a, b, c, d, e, f, g, h];
}

function be32(bytes, off) {
  return u32((bytes[off] << 24) | (bytes[off + 1] << 16) | (bytes[off + 2] << 8) | bytes[off + 3]);
}

function sha256Init(data7) {
  const words = new Array(14).fill(0);
  words.push(u32((data7[0] << 16) | (data7[1] << 8) | data7[2]));
  words.push(be32(data7, 3));
  for (let index = 16; index < 30; index++) {
    let value = SHA_SCHEDULE[index - 16];
    if (index - 2 >= 14) value += (index === 16 ? u32(sigma1(words[index - 2]) ^ SIGMA1_ADJ) : sigma1(words[index - 2]));
    if (index - 7 >= 14) value += words[index - 7];
    if (index - 15 >= 14) value += (index === 29 ? u32(sigma0(words[index - 15]) ^ SIGMA0_ADJ) : sigma0(words[index - 15]));
    words.push(u32(value));
  }
  words.push(u32(sigma1(words[28]) + words[23] + sigma0(words[15]) + words[14] + SHA_ADJ - SHA_K[14]));
  expandSchedule(words, 31);
  const working = compress(SHA_STATE, words, 14, SHA_K_BLOCK);
  return SHA_INITIAL.map((x, i) => u32(x + working[i]));
}

function sha256Digest(data) {
  const length = 57 + data.length;
  const zeroPad = ((55 - length) % 64 + 64) % 64;
  const rest = data.slice(7);
  const total = rest.length + 1 + zeroPad + 8;
  const padded = new Uint8Array(total);
  padded.set(rest, 0);
  padded[rest.length] = 0x80;
  const bitLen = length * 8;
  const view = new DataView(padded.buffer);
  view.setUint32(total - 8, Math.floor(bitLen / 4294967296));
  view.setUint32(total - 4, bitLen >>> 0);
  let state = sha256Init(data.slice(0, 7));
  for (let off = 0; off < total; off += 64) {
    const words = [];
    for (let i = 0; i < 16; i++) words.push(be32(padded, off + i * 4));
    expandSchedule(words, 16);
    const working = compress(state, words, 0, SHA_K);
    state = state.map((x, i) => u32(x + working[i]));
  }
  const out = new Uint8Array(32);
  const ov = new DataView(out.buffer);
  state.forEach((w, i) => ov.setUint32(i * 4, w));
  return out;
}

function wordsLe4Even(bytes) {
  const padLen = (-bytes.length % 4 + 4) % 4;
  const padded = new Uint8Array(bytes.length + padLen);
  padded.set(bytes);
  const words = [];
  for (let i = 0; i < padded.length; i += 4) {
    words.push(u32(padded[i] | (padded[i + 1] << 8) | (padded[i + 2] << 16) | (padded[i + 3] << 24)));
  }
  if (words.length % 2) words.push(0);
  return words;
}

function cs64Digest(data, digest) {
  const dv = new DataView(digest.buffer, digest.byteOffset, digest.byteLength);
  const keyA = u32(dv.getUint32(0, true) | 1);
  const keyB = u32(dv.getUint32(4, true) | 1);
  const factors = [mul(keyA, CS64_FACTOR), mul(keyB, CS64_FACTOR)];
  const terms = CS64_COEF.map((c, i) => mul(c[0], factors[i % 2]));
  const offsets = CS64_COEF.map((c) => c[1]);

  const prefixed = new Uint8Array(data.length + 1);
  prefixed.set(data, 1);
  wordsLe4Even(prefixed).forEach((word, index) => {
    let term = mul(word, index % 2 === 0 ? keyA : keyB);
    let offset = mul(rol16(word), index % 2 === 0 ? 0xEF0569FB : 0xC31713DB);
    if (index === 0) {
      term = u32(term + mul(CS64_ADJ0, factors[0]));
      offset = u32(offset + CS64_ADJ1);
    }
    terms.push(term);
    offsets.push(offset);
  });

  let swapAcc = 0; let swapLast = 0; let state = 0; let acc = 0;
  for (let index = 0; index < terms.length; index += 2) {
    const x = terms[index];
    const y = terms[index + 1];
    let t = rol16(u32(offsets[index] + x));
    let q = mul(t, 0x76F50F34);
    swapAcc = u32(swapAcc + u32(mul(rol16(q), 0xC3EFEA97) + q));
    t = rol16(u32(offsets[index + 1] + y));
    q = mul(t, 0x1881CE3C);
    swapLast = u32(mul(rol16(q), 0x35BD1EC9) + q);
    swapAcc = u32(swapAcc + swapLast);

    state = u32(mul(state, keyA) + x);
    state = mul(rol16(state), 0xCF98B111);
    state = mul(rol16(state), 0x87085B9F);
    state = mul(rol16(state), 0x12CEB96D);
    state = mul(rol16(state), 0x257E1D83);
    acc = u32(acc + state);
    t = u32(mul(state, keyB) + y);
    t = mul(rol16(t), 0xA27416F5);
    t = mul(rol16(t), 0xD38396FF);
    state = mul(rol16(mul(rol16(t), 0x7C932B89)), 0xBFA49F69);
    acc = u32(acc + state);
  }
  return [u32(swapLast ^ state), u32(swapAcc ^ acc)];
}

const toHexUpper = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();

function tokenHash(data) {
  const digest = sha256Digest(data);
  const [w1, w2] = cs64Digest(data, digest);
  const csBytes = new Uint8Array(8);
  const cv = new DataView(csBytes.buffer);
  cv.setUint32(0, w1, true);
  cv.setUint32(4, w2, true);
  return [toHexUpper(csBytes), toHexUpper(digest)];
}

// توكن Sec-MS-GEC v2 لنافذة ٥ دقائق الحالية (أو وقت محدد بالثواني للاختبارات)
export function generateSecMsGec(unixSeconds = Date.now() / 1000) {
  const floored = Math.floor((unixSeconds + WIN_EPOCH) / 300) * 300;
  const ticks = (BigInt(floored) * 10000000n).toString();
  const data = new TextEncoder().encode(`${ticks}${TOKEN}`);
  const [cs64, sha] = tokenHash(data);
  return `${cs64}-${sha}`;
}

const TOKEN_VALUE = TOKEN;
const GEC_VERSION_VALUE = GEC_VERSION;

const escapeXml = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
const uuidHex = () => crypto.randomUUID().replace(/-/g, '');

function synthesize(text, { ratePct = 10, pitchPct = 5, voice = 'ar-EG-SalmaNeural' } = {}) {
  const gec = generateSecMsGec();
  const url = `wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1?TrustedClientToken=${TOKEN_VALUE}&ConnectionId=${uuidHex()}&Sec-MS-GEC=${gec}&Sec-MS-GEC-Version=${GEC_VERSION_VALUE}`;
  const muid = crypto.randomBytes(16).toString('hex').toUpperCase();
  const r = `${ratePct >= 0 ? '+' : ''}${Math.round(ratePct)}%`;
  const p = `${pitchPct >= 0 ? '+' : ''}${Math.round(pitchPct)}%`;
  const ssml = `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="ar-EG"><voice name="${voice}"><prosody rate="${r}" pitch="${p}">${escapeXml(text)}</prosody></voice></speak>`;
  return new Promise((resolve, reject) => {
    let done = false;
    const ws = new WebSocket(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0',
        'Accept-Language': 'en-US,en;q=0.9',
        'Pragma': 'no-cache',
        'Cache-Control': 'no-cache',
        'Origin': 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold',
        'Cookie': `muid=${muid};`,
      },
    });
    const parts = [];
    const finish = (fn, v) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { ws.close(); } catch { }
      fn(v);
    };
    const timer = setTimeout(() => finish(reject, new Error('tts timeout')), 20000);
    ws.on('open', () => {
      const now = new Date().toISOString();
      ws.send(`X-Timestamp:${now}\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n{"context":{"synthesis":{"audio":{"metadataoptions":{"sentenceBoundariesEnabled":"false","wordBoundaryEnabled":"false"},"outputFormat":"audio-24khz-48kbitrate-mono-mp3"}}}}`);
      ws.send(`X-RequestId:${uuidHex()}\r\nContent-Type:application/ssml+xml\r\nX-Timestamp:${now}\r\nPath:ssml\r\n\r\n${ssml}`);
    });
    ws.on('message', (data, isBinary) => {
      if (isBinary) parts.push(Buffer.from(data));
      else if (String(data).includes('Path:turn.end')) {
        const buf = Buffer.concat(parts);
        if (buf.length > 400) finish(resolve, buf);
        else finish(reject, new Error('tts empty audio'));
      }
    });
    ws.on('error', (e) => finish(reject, e));
    ws.on('close', () => finish(reject, new Error('tts closed early')));
  });
}


// ─── أصوات جيميني التعبيرية (ar-EG) ───
const EDGE_VOICE_NAMES = { salma: 'ar-EG-SalmaNeural' };
const GEMINI_VOICE_NAMES = { 'gemini-aoede': 'Aoede' };
// مفاتيح جيميني: الأساسية + أي مفتاح إضافي من مشروع Google آخر (حصة منفصلة لكل مشروع)
const geminiKeys = () => {
  const raw = [
    process.env.GEMINI_API_KEY,
    process.env.GOOGLE_AI_API_KEY,
    process.env.GOOGLE_GENERATIVE_AI_API_KEY,
    process.env.GEMINI_API_KEY_2,
    process.env.GOOGLE_AI_API_KEY_2,
    process.env.GEMINI_API_KEY_3,
    process.env.GOOGLE_AI_API_KEY_3,
    process.env.GEMINI_API_KEY_4,
    process.env.GOOGLE_AI_API_KEY_4,
    process.env.GEMINI_API_KEY_5,
    process.env.GOOGLE_AI_API_KEY_5,
    process.env.GEMINI_API_KEY_6,
    process.env.GOOGLE_AI_API_KEY_6,
  ];
  return [...new Set(raw.map((k) => String(k || '').trim()).filter(Boolean))];
};

function paceWords(ratePct) {
  if (ratePct >= 15) return 'at a brisk, lively but clear pace';
  if (ratePct >= 8) return 'at a comfortable, naturally fast pace';
  return 'at a calm, clear, moderate pace';
}
function isQuestion(text) {
  const t = String(text || '').trim();
  return /[؟?]\s*$/.test(t) || t.includes('؟');
}
function paceWordsAr(ratePct) {
  if (ratePct >= 15) return 'بسرعة سريعة وحماسية لكن واضحة تماماً';
  if (ratePct >= 8) return 'بسرعة طبيعية سريعة ومريحة';
  return 'بهدوء ووضوح وبسرعة معتدلة';
}
function styleText(text, ratePct) {
  return `تحدثي بصوت امرأة مصرية محترفة دافئة وطبيعية تماماً كأنك إنسانة حقيقية تتكلم، بلهجة عامية مصرية واضحة، كأنك مستشارة سوبر ماركت موثوقة تتحدث مع صاحب المحل، ${paceWordsAr(ratePct)}${isQuestion(text) ? '، وبنبرة سؤال طبيعية في النهاية' : ''}. اقرئي النص التالي فقط ولا تضيفي أي شيء آخر: ${text}`;
}
function styleShortAr(text, ratePct) {
  return `صوت امرأة مصرية محترفة دافئة وطبيعية تماماً كأنها إنسانة حقيقية، لهجة عامية مصرية واضحة، نبرة مستشارة سوبر ماركت ودودة وموثوقة، ${paceWordsAr(ratePct)}${isQuestion(text) ? '، وبنبرة سؤال طبيعية في النهاية' : ''}`;
}
function styleShort(text, ratePct) {
  return `warm professional Egyptian female voice, clear natural Egyptian Arabic dialect, friendly supermarket advisor tone, ${paceWords(ratePct)}${isQuestion(text) ? ', gentle questioning intonation at the end' : ''}`;
}
function pcmToWav(pcm, sampleRate = 24000) {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}
function bufferToAudio(buf, mimeHint) {
  if (buf.length >= 44 && buf.toString('ascii', 0, 4) === 'RIFF') return { buf, type: 'audio/wav' };
  const m = /rate=(\d+)/.exec(mimeHint || '');
  const rate = m ? Number(m[1]) : 24000;
  return { buf: pcmToWav(buf, rate), type: 'audio/wav' };
}
async function fetchJsonTimeout(url, opts, ms = 12000) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  try {
    const r = await fetch(url, { ...opts, signal: c.signal });
    const txt = await r.text();
    let json = null;
    try { json = JSON.parse(txt); } catch { }
    return { status: r.status, json, txt: txt.slice(0, 300) };
  } finally { clearTimeout(t); }
}
async function geminiGenerateContent(model, voiceName, text, ratePct, key, { ms = 12000, shape = 'prebuilt', lang = true, styledPart = false } = {}) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  const voiceConfig = shape === 'voice'
    ? { voice: voiceName }
    : { prebuiltVoiceConfig: { voiceName } };
  const speechConfig = { voiceConfig };
  if (lang) speechConfig.languageCode = 'ar-EG';
  // نص عادي دائماً: اللهجة المصرية في النص نفسه. أي تعليمات أسلوب (مدمجة في النص أو
  // speechMetadata) إما تُرفض على المجاني أو — الأخطر — تُقرأ بصوت عالٍ (شُوهِد حياً).
  const partObj = { text };
  const body = {
    contents: [{ parts: [partObj] }],
    generationConfig: {
      responseModalities: ['AUDIO'],
      speechConfig,
    },
  };
  const { status, json, txt } = await fetchJsonTimeout(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body) }, ms);
  if (status !== 200) { const e = new Error(`gemini ${model} ${status}: ${txt.slice(0, 180)}`); e.status = status; throw e; }
  const parts = json?.candidates?.[0]?.content?.parts || [];
  const part = parts.find((x) => x.inlineData?.data || x.inline_data?.data);
  const data = part?.inlineData?.data || part?.inline_data?.data;
  const mime = part?.inlineData?.mimeType || part?.inline_data?.mimeType || '';
  if (!data) throw new Error('gemini no audio data');
  return bufferToAudio(Buffer.from(data, 'base64'), mime);
}
async function geminiInteractions(model, voiceName, text, ratePct, key) {
  const url = 'https://generativelanguage.googleapis.com/v1beta/interactions';
  const body = {
    model,
    input: [{ type: 'user_input', content: [{ type: 'text', text, annotations: [{ type: 'speech_metadata', style: styleShort(text, ratePct) }] }] }],
    response_format: { type: 'audio' },
    generation_config: { speech_config: [{ voice: voiceName }] },
  };
  const { status, json, txt } = await fetchJsonTimeout(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body) });
  if (status !== 200) { const e = new Error(`gemini-interactions ${model} ${status}: ${txt.slice(0, 180)}`); e.status = status; throw e; }
  let data = null; let mime = '';
  for (const step of (json?.steps || [])) {
    for (const c of (step.content || [])) {
      if (c.data && String(c.data).length > 500) { data = c.data; mime = c.mime_type || c.mimeType || ''; break; }
    }
    if (data) break;
  }
  if (!data && json?.output_audio?.data) data = json.output_audio.data;
  if (!data) throw new Error('gemini interactions no audio');
  return bufferToAudio(Buffer.from(data, 'base64'), mime);
}
async function synthesizeGemini(text, { voiceName, ratePct }) {
  const keys = geminiKeys();
  if (!keys.length) throw new Error('gemini key missing');
  const started = Date.now();
  // ملاحظات مثبتة حياً:
  // - speechMetadata.style على المجاني يُسبّب رفضاً؛ الأسلوب يُدمج دائماً داخل النص (styleText).
  // - الحدود اليومية ١٠ طلبات/مشروع/موديل على المجاني (تتصفر منتصف ليل Pacific) + رفض عابر متذبذب
  //   (429/503 من ازدحام جوجل) ينجح غالباً بإعادة واحدة بعد ثوانٍ — لذا إعادة ×١ لكل شكل عند 429/503.
  const MODELS = [
    { id: 'gc38', model: 'gemini-3.8-flash-tts', shapes: [
      { name: 'gc38voice', opts: { ms: 15000, shape: 'voice', styledPart: false } } ] },
    { id: 'gc38lite', model: 'gemini-3.8-flash-lite-tts', shapes: [
      { name: 'gc38lite', opts: { ms: 12000, shape: 'voice', styledPart: false } } ] },
    { id: 'gc31', model: 'gemini-3.1-flash-tts-preview', shapes: [
      { name: 'gc31', opts: { ms: 15000, shape: 'prebuilt', styledPart: false, lang: false } },
      { name: 'gc31voice', opts: { ms: 12000, shape: 'voice', styledPart: false, lang: false } } ] },
    { id: 'flash25', model: 'gemini-2.5-flash-preview-tts', shapes: [
      { name: 'flash25', opts: { ms: 30000, shape: 'prebuilt', styledPart: false, lang: false } },
      { name: 'flash25lang', opts: { ms: 20000, shape: 'prebuilt', styledPart: false, lang: true } } ] },
    { id: 'pro25', model: 'gemini-2.5-pro-preview-tts', shapes: [
      { name: 'pro25', opts: { ms: 20000, shape: 'prebuilt', styledPart: false, lang: false } },
      { name: 'pro25voice', opts: { ms: 15000, shape: 'voice', styledPart: false, lang: false } } ] },
  ];
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function runModels(deadline) {
    let lastErr = null;
    let triedAny = false;
    const notes = [];
    for (const M of MODELS) {
      if (Date.now() > deadline) break;
      for (let ki = 0; ki < keys.length; ki++) {
        const ck = `${M.id}#${ki}`;
        if ((deadUntil.get(ck) || 0) > Date.now()) continue; // تبريد نشط لهذا الموديل+المفتاح
        triedAny = true;
        let throttled = false;
        for (const sh of M.shapes) {
          if (Date.now() > deadline) break;
          let shapeThrottled = false;
          for (let attempt = 0; attempt < 2; attempt++) {
            if (Date.now() > deadline) break;
            try {
              const out = sh.interactions
                ? await geminiInteractions(M.model, voiceName, text, ratePct, keys[ki])
                : await geminiGenerateContent(M.model, voiceName, text, ratePct, keys[ki], sh.opts);
              deadUntil.delete(ck);
              return { ...out, model: sh.name };
            } catch (e) {
              lastErr = e;
              const st = e?.status;
              if (st === 429 || st === 503) {
                notes.push(`${sh.name}:${st}${attempt === 0 ? '~retry' : ''}`);
                console.error('tts gemini attempt failed:', sh.name, String(e?.message || e).slice(0, 180));
                if (attempt === 0) { await sleep(1800); continue; } // رفض عابر غالباً: إعادة بعد تنفّس قصير
                shapeThrottled = true;
                deadUntil.set(ck, Date.now() + 300000); // فشل مزدوج: برّد ٥ دقائق ثم تابع للالتالي
                break;
              }
              notes.push(`${sh.name}:${st || String(e?.message || 'err').slice(0, 32)}`);
              console.error('tts gemini attempt failed:', sh.name, String(e?.message || e).slice(0, 180));
              break; // خطأ شكل/محتوى: جرّب الشكل التالي لنفس الموديل بنفس المفتاح
            }
          }
          if (shapeThrottled) { throttled = true; break; }
        }
        if (throttled) continue; // جرّب المفتاح التالي (مشروع آخر = سلة منفصلة)
      }
    }
    if (lastErr) lastErr.summary = notes.join(' | ').slice(0, 230);
    // كل المحاولات متخطاة بالتبريد ≠ نجاح: أعِد خطأ صريحاً بدل كائن بلا buf
    return { error: lastErr || Object.assign(new Error('all models cooled down'), { status: 429 }), triedAny, notes };
  }
  const res = await runModels(started + 42000);
  if (res && !res.error && res.buf) return res;
  throw (res?.error) || new Error('gemini failed');
}

// ─── أصل الطلب: تطبيقاتنا فقط (ويب/أندرويد/سطح مكتب/تطوير محلي) ───
const ALLOWED_ORIGINS = new Set([
  'https://ganaamarket.web.app',
  'https://ahmed-planner-705c5.web.app',
  'https://jannah-market-api-cyan.vercel.app',
  'https://localhost',
  'capacitor://localhost',
  'app://jannah-market',
]);
const isLocalOrigin = (o) => /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o || '');
const originOk = (req) => {
  const o = String(req.headers?.origin || '');
  if (!o || o === 'null') return true;
  return ALLOWED_ORIGINS.has(o) || isLocalOrigin(o);
};
const corsHeaders = (req) => {
  const h = {
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
  };
  const o = String(req.headers?.origin || '');
  if (o && (ALLOWED_ORIGINS.has(o) || isLocalOrigin(o))) {
    h['Access-Control-Allow-Origin'] = o;
    h['Vary'] = 'Origin';
  }
  return h;
};

// حد حماية بسيط من الإساءة (لكل نسخة دافئة من الدالة)
const hits = new Map();
// كاش ذاكرة لصوت جيميني المولّد: نفس النص بنفس السرعة لا يحرق الحصة مرتين (حتى ٤٠ مقطعاً / ٣٢MB)
const geminiAudioCache = new Map();
let geminiCacheBytes = 0;
// تبريد مؤقت (٤٥ ثانية) لكل موديل+مفتاح بعد رفض 429 — فلا تضيع الدفعات التالية وقتها على حصص مستنفدة
const deadUntil = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter((t) => now - t < 60000);
  arr.push(now);
  hits.set(ip, arr);
  if (hits.size > 4000) {
    // مسح المنتهية فقط — التصفير الشامل السابق كان يمحو عدادات المخالفين ويفتح تجاوز الحد
    for (const [k, v] of hits) if (!v.length || now - v[v.length - 1] > 60000) hits.delete(k);
    if (hits.size > 4000) {
      const it = hits.keys();
      for (let i = 0; i < 2000; i++) { const n = it.next(); if (n.done) break; hits.delete(n.value); }
    }
  }
  return arr.length > 90;
}

const MAX_BODY_BYTES = 128 * 1024; // النص الأقصى 1600 حرف — أي جسم أكبر إساءة/خطأ
function readBody(req) {
  if (req.body && typeof req.body === 'object') return Promise.resolve(req.body);
  if (typeof req.body === 'string' && req.body) {
    if (req.body.length > MAX_BODY_BYTES) return Promise.reject(Object.assign(new Error('payload_too_large'), { status: 413 }));
    try { return Promise.resolve(JSON.parse(req.body)); } catch { return Promise.resolve({}); }
  }
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let done = false;
    req.on('data', (c) => {
      if (done) return;
      total += c.length;
      if (total > MAX_BODY_BYTES) {
        done = true;
        reject(Object.assign(new Error('payload_too_large'), { status: 413 }));
        try { req.destroy?.(); } catch { }
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (done) return;
      done = true;
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); }
      catch { resolve({}); }
    });
    req.on('error', () => { if (!done) { done = true; resolve({}); } });
  });
}

export default async function handler(req, res) {
  const ch = corsHeaders(req);
  for (const [k, v] of Object.entries(ch)) res.setHeader(k, v);
  if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }
  if (!originOk(req)) {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.statusCode = 403;
    return res.end(JSON.stringify({ error: 'origin_not_allowed' }));
  }
  if (req.method !== 'POST') {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.statusCode = 405;
    return res.end(JSON.stringify({ error: 'method not allowed' }));
  }
  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown').split(',')[0].trim();
  if (rateLimited(ip)) {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.statusCode = 429;
    return res.end(JSON.stringify({ error: 'too many requests' }));
  }
  let body;
  try {
    body = await readBody(req);
  } catch (e) {
    if (e && e.status === 413) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.statusCode = 413;
      return res.end(JSON.stringify({ error: 'payload_too_large' }));
    }
    body = {};
  }
  const text = String(body.text || '').replace(/\s+/g, ' ').trim();
  if (!text || text.length > 1600) {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.statusCode = 400;
    return res.end(JSON.stringify({ error: 'text required (max 1600 chars)' }));
  }
  const clamp = (v, lo, hi, dflt) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
  };
  const ratePct = clamp(body.rate, -50, 100, 10);
  const pitchPct = clamp(body.pitch, -50, 50, 5);
  const voiceId = String(body.voice || 'gemini-aoede').slice(0, 40);
  const geminiVoiceName = GEMINI_VOICE_NAMES[voiceId];
  let geminiFailed = false;
  let geminiError = '';
  if (geminiVoiceName && geminiKeys().length) {
    const cacheKey = `${geminiVoiceName}|${ratePct}|${text}`;
    const cached = geminiAudioCache.get(cacheKey);
    if (cached) {
      res.setHeader('Content-Type', cached.type);
      res.setHeader('Content-Length', String(cached.buf.length));
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-TTS-Provider', cached.provider);
      res.statusCode = 200;
      return res.end(cached.buf);
    }
    try {
      const { buf, type, model } = await synthesizeGemini(text, { voiceName: geminiVoiceName, ratePct });
      if (!buf || !buf.length) throw new Error('empty gemini audio'); // حارس: رد بلا صوت = سقوط للاحتياطي
      const provider = `gemini:${geminiVoiceName}@${model || 'unknown'}`;
      geminiAudioCache.set(cacheKey, { buf, type, provider });
      geminiCacheBytes += buf.length;
      while (geminiAudioCache.size > 40 || geminiCacheBytes > 33554432) {
        const [oldKey, oldVal] = geminiAudioCache.entries().next().value;
        geminiAudioCache.delete(oldKey);
        geminiCacheBytes -= oldVal.buf.length;
      }
      res.setHeader('Content-Type', type);
      res.setHeader('Content-Length', String(buf.length));
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-TTS-Provider', provider);
      res.statusCode = 200;
      return res.end(buf);
    } catch (e) {
      geminiFailed = true;
      geminiError = String(e?.summary || e?.message || e).slice(0, 230);
      console.error('tts gemini fallback to edge:', geminiError);
    }
  }
  try {
    const edgeVoice = EDGE_VOICE_NAMES[voiceId] || 'ar-EG-SalmaNeural';
    const buf = await synthesize(text, { ratePct, pitchPct, voice: edgeVoice });
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Content-Length', String(buf.length));
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-TTS-Provider', `edge:${edgeVoice}${geminiFailed ? ':gemini-failed' : ''}`);
    if (geminiFailed && geminiError) console.error('gemini tts fallback (edge used):', geminiError); // للسجل فقط — لا هيدر للعميل
    res.statusCode = 200;
    return res.end(buf);
  } catch (e) {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.statusCode = 502;
    console.error('tts failed:', e?.message || e); // التفاصيل في سجل الخادم فقط — لا تُسرَّب للعميل
    return res.end(JSON.stringify({ error: 'tts failed' }));
  }
}
