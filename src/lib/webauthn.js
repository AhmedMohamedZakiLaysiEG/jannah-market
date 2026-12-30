// ─── الفتح البيومتري WebAuthn (2.52) ───
// مفاتيح مرور (Passkeys) قياسية: المفتاح الخاص لا يغادر المُحقِّق أبداً (بصمة/وجه/شاشة قفل)،
// والتطبيق يخزّن المفتاح العام فقط ويتحقق من التوقيع ECDSA P-256 محلياً عبر WebCrypto.
// الرقم السري يبقى دائماً وسيلة دخول احتياطية — البصمة إضافة لا استبدال.

export const webauthnAvailable = () => {
  try { return typeof window !== 'undefined' && !!window.PublicKeyCredential && !!navigator.credentials?.create && !!navigator.credentials?.get; }
  catch { return false; }
};

const bytesToB64url = (bytes) => {
  let s = '';
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i++) s += String.fromCharCode(arr[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

const b64urlToBytes = (str) => {
  const b64 = String(str || '').replace(/-/g, '+').replace(/_/g, '/');
  const pad = b64.length % 4 ? '='.repeat(4 - (b64.length % 4)) : '';
  const bin = atob(b64 + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

export { bytesToB64url, b64urlToBytes };

// تسجيل بصمة جديدة على هذا الجهاز/المتصفح — يعيد { credId, pubJwk, enrolledAt, transports }
export async function enrollBiometric(label = 'مالك جنة ماركت') {
  if (!webauthnAvailable()) throw new Error('WebAuthn غير متاح في هذا المتصفح/الجهاز');
  const challenge = crypto.getRandomValues(new Uint8Array(32));
  const userId = crypto.getRandomValues(new Uint8Array(16));
  const cred = await navigator.credentials.create({
    publicKey: {
      challenge,
      rp: { name: 'جنة ماركت', id: window.location.hostname },
      user: { id: userId, name: label, displayName: label },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
      attestation: 'none',
      authenticatorSelection: { userVerification: 'required', residentKey: 'preferred' },
      timeout: 60000,
    },
  });
  const pub = cred?.response?.getPublicKey?.();
  if (!pub) throw new Error('المتصفح لا يوفّر المفتاح العام (getPublicKey) — حدّث المتصفح');
  const pubJwk = await crypto.subtle.exportKey('jwk', pub);
  let transports = [];
  try { transports = cred.response.getTransports?.() || []; } catch { }
  return { credId: bytesToB64url(new Uint8Array(cred.rawId)), pubJwk, enrolledAt: Date.now(), transports };
}

// التحقق البيومتري الكامل: طلب توقيع من المُحقِّق ثم تحقق محلي من التوقيع والتحدي والأعلام
export async function verifyBiometricAssertion(stored) {
  if (!stored?.credId || !stored?.pubJwk || !webauthnAvailable()) return false;
  const challenge = crypto.getRandomValues(new Uint8Array(32));
  const assertion = await navigator.credentials.get({
    publicKey: {
      challenge,
      rpId: window.location.hostname,
      allowCredentials: [{ type: 'public-key', id: b64urlToBytes(stored.credId) }],
      userVerification: 'required',
      timeout: 60000,
    },
  });
  if (!assertion?.response) return false;
  return verifyAssertionSignature(
    stored.pubJwk,
    new Uint8Array(assertion.response.authenticatorData),
    new Uint8Array(assertion.response.clientDataJSON),
    new Uint8Array(assertion.response.signature),
    challenge,
  );
}

// تحقق نقي من توقيع Assertion (قابل للاختبار في Node): توقيع ECDSA على authData ‖ SHA-256(clientData)
// مع فحص: نوع العملية webauthn.get + تطابق التحدي + علمَي الحضور UP والتحقق UV.
export async function verifyAssertionSignature(pubJwk, authenticatorData, clientDataJSON, signature, expectedChallenge) {
  try {
    const auth = authenticatorData instanceof Uint8Array ? authenticatorData : new Uint8Array(authenticatorData);
    const clientBytes = clientDataJSON instanceof Uint8Array ? clientDataJSON : new Uint8Array(clientDataJSON);
    const sig = signature instanceof Uint8Array ? signature : new Uint8Array(signature);
    if (auth.length < 37) return false;
    const client = JSON.parse(new TextDecoder().decode(clientBytes));
    if (client.type !== 'webauthn.get') return false;
    if (expectedChallenge && client.challenge !== bytesToB64url(expectedChallenge)) return false;
    const flags = auth[32];
    if (!(flags & 0x01) || !(flags & 0x04)) return false; // UP + UV إلزاميان
    const hash = await crypto.subtle.digest('SHA-256', clientBytes);
    const signed = new Uint8Array(auth.length + hash.byteLength);
    signed.set(auth);
    signed.set(new Uint8Array(hash), auth.length);
    const key = await crypto.subtle.importKey('jwk', pubJwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    return await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, sig, signed);
  } catch { return false; }
}
