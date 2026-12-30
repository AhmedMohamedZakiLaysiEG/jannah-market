// ─── محلل GS1 Application Identifiers (2.52) ───
// يفك رموز GS1-128/DataMatrix/QR المركّبة: (01) GTIN · (17) صلاحية · (15) أفضل قبل ·
// (11) إنتاج · (10) تشغيلة · (21) تسلسلي · (30)/(37) عدد · (310n) وزن صافي كجم · (320n) رطل.
// يدعم الصيغتين: بين قوسين (01)0952... وصيغة مدمجة بفواصل FNC1 (\x1d) أو بلا فواصل للحقول ثابتة الطول.
// المرجع: GS1 Application Identifiers — https://ref.gs1.org/ai/user-guide.html

const FIXED = { '00': 18, '01': 14, '02': 14, '11': 6, '13': 6, '15': 6, '16': 6, '17': 6, '30': 8, '37': 8 };
const VARIABLE = { '10': 20, '21': 20, '240': 30, '241': 30, '242': 6, '250': 30, '251': 30, '253': 20, '254': 20 };
const DATE_AIS = { '11': 'prodDate', '13': 'packDate', '15': 'bestBefore', '16': 'sellBy', '17': 'expiry' };

// تحقق خانة GTIN/EAN (12/13/14 رقماً) بخوارزمية GS1 القياسية
export function gtinCheckDigitValid(code) {
  const s = String(code || '').replace(/\D/g, '');
  if (s.length < 12 || s.length > 14) return false;
  let sum = 0;
  const check = Number(s.slice(-1));
  const body = s.slice(0, -1);
  for (let i = 0; i < body.length; i++) {
    const d = Number(body[body.length - 1 - i]);
    sum += i % 2 === 0 ? d * 3 : d;
  }
  return (10 - (sum % 10)) % 10 === check;
}

const gs1Date = (v) => {
  const s = String(v || '');
  if (!/^\d{6}$/.test(s)) return null;
  const yy = 2000 + Number(s.slice(0, 2));
  const mm = Number(s.slice(2, 4));
  let dd = Number(s.slice(4, 6));
  if (!(mm >= 1 && mm <= 12)) return null;
  if (dd === 0) dd = new Date(yy, mm, 0).getDate(); // اليوم 00 = آخر يوم بالشهر (قاعدة GS1)
  const dt = new Date(Date.UTC(yy, mm - 1, dd));
  if (dt.getUTCMonth() !== mm - 1 || dt.getUTCDate() !== dd) dd = new Date(yy, mm, 0).getDate();
  const pad = (n) => String(n).padStart(2, '0');
  return `${yy}-${pad(mm)}-${pad(Math.min(dd, new Date(yy, mm, 0).getDate()))}`;
};

const applyField = (out, ai, val) => {
  if (DATE_AIS[ai]) { const iso = gs1Date(val); if (iso) out[DATE_AIS[ai]] = iso; return; }
  if (ai === '01') out.gtin = val;
  else if (ai === '02') out.contentGtin = val;
  else if (ai === '00') out.sscc = val;
  else if (ai === '10') out.batch = val;
  else if (ai === '21') out.serial = val;
  else if (ai === '30') out.varCount = Number(val);
  else if (ai === '37') out.count = Number(val);
  else if (/^310\d$/.test(ai)) { const dec = Number(ai.slice(3)); out.netWeightKg = Number(val) / 10 ** dec; }
  else if (/^320\d$/.test(ai)) { const dec = Number(ai.slice(3)); out.netWeightLb = Number(val) / 10 ** dec; out.netWeightKg = Math.round(out.netWeightLb * 0.45359237 * 1000) / 1000; }
  else out[`ai_${ai}`] = val;
};

const weightLen = (ai) => (/^31[0-5]\d$/.test(ai) || /^32[0-5]\d$/.test(ai) ? 6 : 0);

// parseGS1(raw) → كائن الحقول أو null إن لم يكن كود GS1 مركباً مفهوماً
export function parseGS1(raw) {
  const rawStr = String(raw || '').trim();
  if (!rawStr) return null;
  const out = {};
  // نمط الأقواس: (01)09521101530001(17)251231(10)ABC
  if (rawStr.includes('(')) {
    const parts = rawStr.split(/\((\d{2,4})\)/).filter(Boolean);
    // parts تأتي [قبل?, ai, val, ai, val...]
    for (let i = 0; i < parts.length; i++) {
      if (!/^\d{2,4}$/.test(parts[i])) continue;
      const ai = parts[i];
      const val = String(parts[i + 1] || '').replace(/\x1d/g, '').trim();
      if (val) applyField(out, ai, val);
      i++;
    }
    return (out.gtin || out.netWeightKg != null || out.batch) ? out : null;
  }
  // نمط مدمج: بادئة معروفة إلزامية (وإلا فهو EAN عادي لا GS1 مركب)
  let s = rawStr.replace(/^[\x1d\x00-\x1f]+/, '');
  let guard = 0;
  while (s.length >= 2 && guard++ < 24) {
    let ai = null;
    let fixedLen = 0;
    const four = s.slice(0, 4);
    if (weightLen(four)) { ai = four; fixedLen = 6; }
    else {
      const two = s.slice(0, 2);
      if (FIXED[two]) { ai = two; fixedLen = FIXED[two]; }
      else if (VARIABLE[two]) { ai = two; fixedLen = 0; }
      else if (VARIABLE[s.slice(0, 3)]) { ai = s.slice(0, 3); fixedLen = 0; }
      else break;
    }
    s = s.slice(ai.length);
    if (fixedLen) {
      if (s.length < fixedLen) return null;
      applyField(out, ai, s.slice(0, fixedLen));
      s = s.slice(fixedLen).replace(/^\x1d/, '');
    } else {
      const max = VARIABLE[ai] || 30;
      const sepIdx = s.indexOf('\x1d');
      const take = sepIdx >= 0 ? Math.min(sepIdx, max) : max;
      const val = s.slice(0, take);
      if (!val) break;
      applyField(out, ai, val);
      s = s.slice(take).replace(/^\x1d/, '');
    }
  }
  return (out.gtin || out.netWeightKg != null || out.batch) ? out : null;
}
