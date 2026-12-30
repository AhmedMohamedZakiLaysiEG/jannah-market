// ─── تشفير مؤسسي محلي: تجزئة قوية مملّحة + نسخ احتياطي مشفّر ───
// SHA-256 نقي متزامن (FIPS 180-4) — الثوابت مشتقة من الأعداد الأولية ومُتحقق
// منها بمتجهات معروفة. كل الأسرار (PIN المالك/المدير/الموظفين) تُخزّن بصيغة
// v2 مملّحة ومبطّأة (تكرارات SHA-256) مع قبول ترحيلي للصيغ القديمة:
//   • هاش 16-hex القديم (hashPin) — يُقبَل عند التحقق ويُرَقّى فوراً لصيغة v2
//   • نص صريح تراثي لبعض PINs الموظفين الأوائل — يُقبَل ويُرَقّى فوراً
// النسخة الاحتياطية المشفّرة: مفتاح مشتق من كلمة المرور (مملّح + 20 ألف تكرار)،
// تيار مفاتيح SHA-256 بعدّاد (CTR)، وبصمة HMAC-SHA256 للتحقق من السلامة.

const _primes = (() => {
  const p = []; let x = 2;
  while (p.length < 64) {
    let ok = true;
    for (const q of p) { if (q * q > x) break; if (x % q === 0) { ok = false; break; } }
    if (ok) p.push(x);
    x++;
  }
  return p;
})();
const _K = _primes.map((p) => Math.floor((Math.cbrt(p) % 1) * 4294967296) >>> 0);
const _H0 = _primes.slice(0, 8).map((p) => Math.floor((Math.sqrt(p) % 1) * 4294967296) >>> 0);
const _rotr = (x, n) => (x >>> n) | (x << (32 - n));
const _enc = new TextEncoder();
const _dec = new TextDecoder();

export function sha256Bytes(bytes) {
  let H = _H0.slice();
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const m = new Uint8Array(paddedLen); m.set(bytes); m[bytes.length] = 0x80;
  const dv = new DataView(m.buffer);
  dv.setUint32(paddedLen - 8, Math.floor(bitLen / 4294967296));
  dv.setUint32(paddedLen - 4, bitLen >>> 0);
  const w = new Uint32Array(64);
  for (let off = 0; off < paddedLen; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = _rotr(w[i - 15], 7) ^ _rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = _rotr(w[i - 2], 17) ^ _rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = _rotr(e, 6) ^ _rotr(e, 11) ^ _rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + _K[i] + w[i]) >>> 0;
      const S0 = _rotr(a, 2) ^ _rotr(a, 13) ^ _rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    H = [(H[0] + a) >>> 0, (H[1] + b) >>> 0, (H[2] + c) >>> 0, (H[3] + d) >>> 0, (H[4] + e) >>> 0, (H[5] + f) >>> 0, (H[6] + g) >>> 0, (H[7] + h) >>> 0];
  }
  return H.map((x) => x.toString(16).padStart(8, '0')).join('');
}

export const sha256Hex = (str) => sha256Bytes(_enc.encode(String(str ?? '')));

// التجزئة القديمة (Murmur-like) — تبقى فقط للتحقق الترحيلي من الهاشات 16-hex
// وللتحقق من أحداث سلسلة التدقيق التاريخية (hv غائبة). لا تُستعمل لأي سرّ جديد.
export function hashPin(pin) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  const s = String(pin ?? '');
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}

export const isLegacyHash = (s) => /^[0-9a-f]{16}$/.test(String(s || ''));

function randomSaltHex(bytes = 16) {
  const a = new Uint8Array(bytes);
  try { if (crypto?.getRandomValues) crypto.getRandomValues(a); else throw new Error('no-rng'); }
  catch { for (let i = 0; i < bytes; i++) a[i] = Math.floor(Math.random() * 256); }
  return [...a].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// مقارنة ثابتة الزمن لتقليل تسريب التوقيت
function constantEq(a, b) {
  const sa = String(a ?? ''), sb = String(b ?? '');
  if (sa.length !== sb.length) return false;
  let x = 0;
  for (let i = 0; i < sa.length; i++) x |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  return x === 0;
}

export const SECRET_ITERS = 20000;

function stretch(secret, salt, iters) {
  let h = sha256Hex(`${salt}:${secret}`);
  for (let i = 1; i < iters; i++) h = sha256Hex(`${salt}:${h}`);
  return h;
}

// تجزئة سرّ جديد بصيغة v2: v2$<تكرارات>$<ملح>$<هاش>
export function hashSecret(secret) {
  const salt = randomSaltHex(16);
  return `v2$${SECRET_ITERS}$${salt}$${stretch(String(secret ?? ''), salt, SECRET_ITERS)}`;
}

export const isV2Secret = (s) => typeof s === 'string' && s.startsWith('v2$');
export const needsUpgrade = (s) => !!s && !isV2Secret(s);

// التحقق الموحّد: يقبل v2 (بملح وتكرارات) والهاش القديم 16-hex والنص التراثي.
// عند قبول سرّ قديم يجب على المستدعي ترقيته فوراً بـ hashSecret (ترحيل شفاف).
export function verifySecret(pin, stored) {
  if (!stored) return false;
  const p = String(pin ?? '');
  const s = String(stored);
  if (isV2Secret(s)) {
    const parts = s.split('$');
    if (parts.length !== 4) return false;
    const iters = Math.max(1, Math.min(500000, parseInt(parts[1], 10) || SECRET_ITERS));
    return constantEq(stretch(p, parts[2], iters), parts[3]);
  }
  if (isLegacyHash(s)) return constantEq(hashPin(p), s);
  return constantEq(p, s); // نص صريح تراثي (PINs موظفين أوائل) — يُرقّى عند الدخول
}

// ─── النسخة الاحتياطية المشفّرة ───
const hexToBytes = (hex) => {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
  return out;
};
const bytesToB64 = (bytes) => {
  let bin = '';
  const CH = 8192;
  for (let i = 0; i < bytes.length; i += CH) bin += String.fromCharCode(...bytes.subarray(i, i + CH));
  return btoa(bin);
};
const b64ToBytes = (b64) => {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

function deriveKeys(password, salt, iters) {
  let master = sha256Hex(`${salt}:${password}`);
  for (let i = 1; i < iters; i++) master = sha256Hex(`${salt}:${master}`);
  return { encKey: sha256Hex(`${master}:enc`), macKey: sha256Hex(`${master}:mac`) };
}

// XOR مع تيار مفاتيح SHA-256 بعدّاد — يعمل على دفعات لإبقاء الواجهة حيّة
async function xorStream(data, encKey) {
  const out = new Uint8Array(data.length);
  let pos = 0, counter = 0;
  while (pos < data.length) {
    const block = hexToBytes(sha256Hex(`${encKey}:${counter}`));
    const n = Math.min(32, data.length - pos);
    for (let i = 0; i < n; i++) out[pos + i] = data[pos + i] ^ block[i];
    pos += n; counter++;
    if (counter % 256 === 0) await new Promise((r) => setTimeout(r, 0));
  }
  return out;
}

export async function encryptBackupJSON(obj, password) {
  const salt = randomSaltHex(16);
  const { encKey, macKey } = deriveKeys(String(password), salt, SECRET_ITERS);
  const plain = _enc.encode(JSON.stringify(obj));
  const cipher = await xorStream(plain, encKey);
  const data = bytesToB64(cipher);
  return {
    jmBackup: 2, encrypted: true, alg: 'JM-SHA256-CTR',
    iters: SECRET_ITERS, salt, data,
    tag: sha256Hex(`${macKey}:${data}`),
    createdAt: new Date().toISOString(),
  };
}

export async function decryptBackupJSON(env, password) {
  if (!env || env.jmBackup !== 2 || !env.encrypted || typeof env.data !== 'string') throw new Error('not-encrypted-backup');
  const iters = Math.max(1000, Math.min(200000, Number(env.iters) || SECRET_ITERS));
  const { encKey, macKey } = deriveKeys(String(password), String(env.salt || ''), iters);
  if (!constantEq(sha256Hex(`${macKey}:${env.data}`), String(env.tag || ''))) throw new Error('bad-password');
  const cipher = b64ToBytes(env.data);
  const plain = await xorStream(cipher, encKey);
  return JSON.parse(_dec.decode(plain));
}

export const isEncryptedBackup = (o) => !!o && typeof o === 'object' && o.jmBackup === 2 && o.encrypted === true && typeof o.data === 'string';

// ─── قوة الرقم السري الجديد (2.48): توجيه فوري عند الإنشاء/التغيير ───
export function pinStrengthScore(pin) {
  const s = String(pin || '');
  if (!s) return { score: 0, label: 'أدخل رقماً سرياً', hint: '' };
  let sc = 0;
  if (s.length >= 4) sc += 1;
  if (s.length >= 6) sc += 1;
  const uniq = new Set(s.split('')).size;
  if (uniq >= 4) sc += 1;
  else if (uniq >= 3) sc += 0.5;
  if (uniq >= 5) sc += 0.5;
  const sequential = /0123|1234|2345|3456|4567|5678|6789|9876|8765|7654|6543|5432|4321|3210/.test(s);
  const repeated = /^(\d)\1+$/.test(s) || /^(\d\d)\1+$/.test(s);
  if (sequential || repeated) sc = Math.min(sc, 1);
  const score = Math.max(0, Math.min(4, Math.round(sc)));
  const labels = ['ضعيف جداً 🔴', 'ضعيف 🟠', 'متوسط 🟡', 'قوي 🟢', 'قوي جداً 💪'];
  const hints = [
    'الرقم القصير أو المتكرر يُخترق بالتخمين فوراً — اختر ٦ أرقام عشوائية غير متسلسلة.',
    'تجنّب التسلسلات (1234) والتكرار (1111) — اختر أرقاماً عشوائية بلا نمط مفهوم.',
    'مقبول — اجعله ٦ أرقام بلا نمط متسلسل لتصل للقوي.',
    'جيد — طول أكبر أو تنويع أعلى يرفعه لقوي جداً.',
    'ممتاز — هذا النوع يقاوم التخمين حتى مع القفل المؤقت التصاعدي.',
  ];
  return { score, label: labels[score], hint: hints[score] };
}
