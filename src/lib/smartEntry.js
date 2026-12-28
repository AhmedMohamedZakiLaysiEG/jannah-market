// ─── محرك الإدخال الذكي السريع (2.11.0) ───
// بحث عربي متسامح، كشف تكرار، كمية مباشرة، تكلفة آخر شراء، متوسط مرجّح، سطور لصق جماعي.
// دوال نقية لا تعتمد على واجهة — قابلة للاختبار في Node مباشرة.

export const normSearchText = (s) => String(s ?? '')
  .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
  .replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
  .toLowerCase()
  .replace(/[ً-ٰٟ]/g, '')
  .replace(/[إأآ]/g, 'ا')
  .replace(/ى/g, 'ي')
  .replace(/ة/g, 'ه')
  .replace(/[ؤ]/g, 'و')
  .replace(/[ئ]/g, 'ي')
  .replace(/\s+/g, ' ')
  .trim();

// نص البحث الكامل: الصيغة العادية + نسخة بلا «ال» لكل كلمة، حتى «لبن» تجد «اللبن»
export const searchHaystack = (text) => {
  const base = normSearchText(text);
  if (!base) return '';
  const stripped = base.split(' ').map((t) => (t.startsWith('ال') && t.length > 4 ? t.slice(2) : t)).join(' ');
  return `${base} ${stripped}`;
};

const tokensOf = (q) => normSearchText(q).split(' ').filter(Boolean);

// درجة مطابقة عنصر واحد (الأعلى أفضل) — 0 = لا مطابقة متعددة الكلمات:
// كل كلمات البحث يجب أن تظهر في النص (بأي ترتيب)، مع مكافأة للبداية والاحتواء الكامل.
export function smartScore(query, text) {
  const q = normSearchText(query);
  const hay = searchHaystack(text);
  if (!q || !hay) return 0;
  const tokens = tokensOf(q);
  let score = 0;
  if (hay.includes(q)) score += 60;
  const words = hay.split(' ');
  let all = true;
  for (const t of tokens) {
    if (hay.includes(t)) {
      score += 12;
      if (words.some((w) => w.startsWith(t))) score += 6;
    } else { all = false; break; }
  }
  if (!all) return 0;
  if (words[0] && words[0].startsWith(tokens[0])) score += 8;
  return score;
}

// تصفية وترتيب قائمة حسب استعلام — getText(item) يعيد نص البحث (اسم/ماركة/باركود...)
// الباركود المطابق تماماً (أرقام) يتصدر دائماً.
export function smartFilter(items, query, getText) {
  const q = String(query || '').trim();
  if (!q) return items;
  const qDigits = normSearchText(q).replace(/[^0-9]/g, '');
  const scored = [];
  for (const it of items) {
    const text = getText(it) || '';
    const exactCode = qDigits.length >= 4 && normSearchText(text).replace(/[^0-9a-z]/g, '').includes(qDigits)
      && text.split(/\s+/).some((part) => normSearchText(part).replace(/[^0-9]/g, '') === qDigits);
    const s = exactCode ? 10000 : smartScore(q, text);
    if (s > 0) scored.push({ it, s });
  }
  scored.sort((a, b) => (b.s - a.s) || (String(a.it.name || '').length - String(b.it.name || '').length));
  return scored.map((x) => x.it);
}

// ── تحليل بادئة الكمية في الكاشير: «3×لبن» / «3x622...» / «لبن ×3» / «لبن*2» ──
export function parseQtyPrefix(input) {
  const t = String(input || '').trim();
  // صيغة بادئة: رقم × نص
  let m = t.match(/^(\d+(?:[.,]\d+)?)\s*[×✕xX\*]\s*(.+)$/);
  if (m) {
    const qty = parseFloat(m[1].replace(',', '.'));
    const rest = m[2].trim();
    if (qty > 0 && rest) return { qty, rest };
  }
  // صيغة لاحقة: نص × رقم
  m = t.match(/^(.+?)\s*[×✕xX\*]\s*(\d+(?:[.,]\d+)?)\s*$/);
  if (m) {
    const qty = parseFloat(m[2].replace(',', '.'));
    const rest = m[1].trim();
    if (qty > 0 && rest) return { qty, rest };
  }
  return null;
}

// ── كشف الأصناف المشابهة (منع التكرار العرضي عند الإدخال) ──
export function findSimilarProducts(products, name, excludeId = '', limit = 3) {
  const target = normSearchText(name);
  if (target.length < 2) return [];
  const tTokens = new Set(tokensOf(target).map((t) => (t.startsWith('ال') && t.length > 4 ? t.slice(2) : t)));
  const scored = [];
  for (const p of products || []) {
    if (!p || p.id === excludeId) continue;
    const pn = normSearchText(p.name);
    if (!pn) continue;
    let score = 0;
    if (pn === target) score = 100;
    else {
      const pTokens = new Set(pn.split(' ').filter(Boolean).map((t) => (t.startsWith('ال') && t.length > 4 ? t.slice(2) : t)));
      let shared = 0;
      tTokens.forEach((t) => { if (pTokens.has(t)) shared++; });
      const ratio = shared / Math.max(1, Math.min(tTokens.size, pTokens.size));
      if (ratio >= 0.99 && Math.min(tTokens.size, pTokens.size) >= 1 && shared >= 1) score = 60 + shared * 5;
      else if (shared >= 2 || (shared >= 1 && Math.min(tTokens.size, pTokens.size) === 1)) score = Math.round(ratio * 50);
      if (pn.includes(target) || target.includes(pn)) score = Math.max(score, 55);
    }
    if (score >= 25) scored.push({ p, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((x) => x.p);
}

export const findExactProductByName = (products, name) => {
  const target = normSearchText(name);
  if (!target) return null;
  return (products || []).find((p) => normSearchText(p.name) === target) || null;
};

// ── آخر تكلفة شراء لصنف من أوامر مستلمة ──
export function lastPurchaseCost(db, productId) {
  const pos = (db?.purchases || []).filter((po) => po.status === 'مستلم' && (po.items || []).some((it) => it.productId === productId));
  if (!pos.length) return null;
  pos.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  for (const po of pos) {
    const it = po.items.find((x) => x.productId === productId);
    if (it && Number(it.cost) > 0) return { cost: Number(it.cost), poNo: po.poNo || '', date: po.date || '', supplierId: po.supplierId || '' };
  }
  return null;
}

// ── المتوسط المرجّح لتكلفة الصنف عند استلام دفعة جديدة ──
export function weightedAvgCost(oldStock, oldCost, qty, newCost) {
  const os = Number(oldStock) || 0, oc = Number(oldCost) || 0, q = Number(qty) || 0, nc = Number(newCost) || 0;
  if (!(nc > 0)) return Math.round(oc * 100) / 100;
  if (!(os > 0) || !(oc > 0)) return Math.round(nc * 100) / 100;
  return Math.round(((os * oc + q * nc) / (os + q)) * 100) / 100;
}

// ── باركود داخلي فريد (لا يتصادم مع أي باركود حالي) ──
export function genUniqueBarcode(products) {
  const used = new Set((products || []).map((p) => String(p.barcode || '').trim()).filter(Boolean));
  const base = String(Date.now()).slice(-9);
  for (let n = 0; n < 1000; n++) {
    const cand = `2${base}${String(n).padStart(2, '0')}`.slice(0, 13);
    if (!used.has(cand)) return cand;
  }
  let n = 1000;
  while (used.has(String(n))) n++;
  return `2${n}`;
}

// ── تحليل سطر إدخال سريع/لصق جماعي: «الاسم | شراء | بيع | كمية (| جملة)» بفواصل | أو Tab أو ، ──
const numOrNull = (v) => {
  if (v == null || String(v).trim() === '') return null;
  const n = parseFloat(normSearchText(String(v)).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

export function parseQuickLine(line) {
  const raw = String(line || '');
  const parts = raw.split(/[|\t]/).length >= 2 ? raw.split(/[|\t]/) : raw.split(',');
  const name = String(parts[0] || '').trim();
  const hasSep = parts.length >= 2;
  return {
    name,
    cost: hasSep ? numOrNull(parts[1]) : null,
    price: hasSep ? numOrNull(parts[2]) : null,
    qty: hasSep ? numOrNull(parts[3]) : null,
    wholesale: hasSep ? numOrNull(parts[4]) : null,
  };
}

export function parseQuickList(text) {
  return String(text || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => ({ raw: l, ...parseQuickLine(l) }));
}

// ── كشف تكرار الأشخاص (نفس الموبايل أو الاسم المطبّع) ──
export const phoneKey = (phone) => {
  let d = String(phone || '').replace(/[^0-9٠-٩]/g, '').replace(/[٠-٩]/g, (x) => '٠١٢٣٤٥٦٧٨٩'.indexOf(x));
  if (d.startsWith('20') && d.length > 10) d = d.slice(2);
  if (d.startsWith('0020')) d = d.slice(4);
  return d.length >= 9 ? d.slice(-10) : d;
};

export function findDuplicateParty(list, person, excludeId = '') {
  if (!person) return null;
  const pk = phoneKey(person.phone);
  const nn = normSearchText(person.name);
  return (list || []).find((x) => {
    if (!x || x.id === excludeId) return false;
    if (pk && phoneKey(x.phone) === pk) return true;
    if (nn && normSearchText(x.name) === nn) return true;
    return false;
  }) || null;
}
