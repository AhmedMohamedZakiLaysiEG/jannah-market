export const uid = (p = 'id') =>
  `${p}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

export const money = (n) => {
  const v = Number(n || 0);
  return `${v.toLocaleString('en-US', { maximumFractionDigits: 2, minimumFractionDigits: Number.isInteger(v) ? 0 : 2 })} ج.م`;
};

export const num = (n, d = 2) =>
  Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: d });

const pad2 = (v) => String(v).padStart(2, '0');
const toLocalStr = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

// يوم التقويم بتوقيت القاهرة — موحّد على كل الأجهزة مهما اختلفت منطقة الجهاز،
// ومتسق مع ساعة ومواقيت الصلاة. الtimestamps الكاملة (ISO) تُحوَّل لأيّ القاهرة،
// والتواريخ الصافية yyyy-mm-dd تبقى كما هي (هي أصلاً أيام تقويمية مقصودة).
const cairoDayFmt = new Intl.DateTimeFormat('en-CA-u-nu-latn', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' });
export const dayStrOf = (v) => {
  const s = String(v ?? '');
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s.length <= 10 ? s + 'T12:00:00Z' : s);
  if (Number.isNaN(d.getTime())) return s.slice(0, 10);
  const p = Object.fromEntries(cairoDayFmt.formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
};
export const todayStr = () => dayStrOf(new Date().toISOString());

export const addDays = (dateStr, days) => {
  const d = new Date(String(dateStr || '').slice(0, 10) + 'T12:00:00');
  if (Number.isNaN(d.getTime())) return todayStr();
  d.setDate(d.getDate() + (Number(days) || 0));
  return toLocalStr(d);
};

export const fmtDate = (s) => {
  if (!s) return '—';
  try {
    return new Intl.DateTimeFormat('ar-EG', { timeZone: 'Africa/Cairo', year: 'numeric', month: 'short', day: 'numeric' }).format(new Date(s.length <= 10 ? s + 'T12:00:00Z' : s));
  } catch { return s; }
};

export const fmtDateTime = (s) => {
  if (!s) return '—';
  try {
    return new Intl.DateTimeFormat('ar-EG', { timeZone: 'Africa/Cairo', year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(s));
  } catch { return s; }
};

export const daysUntil = (dateStr) => {
  if (!dateStr) return Infinity;
  const a = new Date(todayStr() + 'T12:00:00');
  const b = new Date(String(dateStr).slice(0, 10) + 'T12:00:00');
  if (Number.isNaN(b.getTime())) return Infinity;
  return Math.round((b - a) / 86400000);
};

export const productAlerts = (p) => {
  const out = [];
  const stock = Number(p.stock) || 0;
  if (stock <= 0) out.push({ type: 'out', label: 'نافد' });
  else if (stock <= (Number(p.minStock) || 5)) out.push({ type: 'low', label: `مخزون منخفض (${num(stock, 1)})` });
  const d = daysUntil(p.expiry);
  if (d < 0) out.push({ type: 'expired', label: 'منتهي الصلاحية!' });
  else if (d <= 30) out.push({ type: 'expiry', label: `ينتهي خلال ${d} يوم` });
  return out;
};

export const download = (filename, content, type = 'text/plain;charset=utf-8') => {
  const blob = content instanceof Blob ? content : new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 800);
};

export const exportCSV = (filename, headers, rows) => {
  // تحييد حقن الصيغ (CSV/Excel Formula Injection): خلايا تبدأ بـ = + - @ (بعد فراغات/تاب) تُنفَّذ كأوامر عند فتح الملف في Excel —
  // نبدأها بعلامة اقتباس مفردة فتظهر كنص آمن. الأرقام الصافية الصرفة لا تُمَس حتى لا تنكسر القيم الرقمية.
  const esc = (v) => {
    let s = String(v ?? '');
    if (!/^-?\d+(\.\d+)?$/.test(s) && /^[\t\r ]*[=+\-@]/.test(s)) s = `'${s}`;
    else if (/^[\t\r]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  };
  const csv = '﻿' + [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
  download(filename, csv, 'text/csv;charset=utf-8');
};


const tokenizeCSV = (text) => {
  const rows = [];
  let row = [], cur = '', inQ = false;
  const s = String(text || '');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inQ) {
      if (ch === '"') {
        if (s[i + 1] === '"') { cur += '"'; i++; }
        else inQ = false;
      } else cur += ch;
    } else if (ch === '"') inQ = true;
    else if (ch === ',') { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++;
      row.push(cur); rows.push(row); row = []; cur = '';
    } else cur += ch;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  return rows.filter((r) => r.some((c) => String(c).trim() !== ''));
};

const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const numField = (v) => {
  if (v == null) return 0;
  const s = String(v)
    .replace(/[٠-٩]/g, (d) => AR_DIGITS.indexOf(d))
    .replace(/[۰-۹]/g, (d) => FA_DIGITS.indexOf(d))
    .replace(/,/g, '').trim();
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : 0;
};

export const parseCSVProducts = (text) => {
  // سقف أمان: ملفات الاستيراد العملاقة قد تجمّد الجهاز — تُرفض قبل التحليل/الاستيراد
  if (String(text ?? '').length > 15000000) return [];
  const rows = tokenizeCSV(text);
  if (rows.length < 2) return [];
  const head = rows[0].map((h) => String(h).replace(/^\ufeff/, '').trim().toLowerCase());
  const find = (...needles) => head.findIndex((h) => needles.some((n) => h.includes(n)));
  const col = {};
  col.name = find('اسم', 'الصنف', 'name');
  col.barcode = find('باركود', 'barcode');
  col.sku = find('sku', 'كود داخلي');
  col.category = find('تصنيف', 'category');
  col.brand = find('ماركة', 'brand');
  col.unit = find('وحدة', 'unit');
  col.wholesale = find('جملة', 'wholesale');
  col.cost = find('شراء', 'تكلفة', 'cost');
  col.price = head.findIndex((h, i) =>
    i !== col.cost && i !== col.wholesale &&
    (h.includes('بيع') || h.includes('price') || (h.includes('سعر') && !h.includes('شراء') && !h.includes('تكلفة') && !h.includes('جملة'))));
  col.minStock = find('حد الطلب', 'minstock', 'حد إعادة');
  col.stock = find('مخزون', 'stock');
  if (col.stock < 0) col.stock = find('كمية', 'qty', 'quantity');
  col.expiry = find('انتهاء', 'صلاحية', 'expiry');
  const get = (r, i) => (i >= 0 ? String(r[i] ?? '').trim() : '');
  return rows.slice(1).map((r) => ({
    name: get(r, col.name),
    barcode: get(r, col.barcode),
    sku: get(r, col.sku),
    category: get(r, col.category),
    brand: get(r, col.brand),
    unit: get(r, col.unit),
    cost: numField(get(r, col.cost)),
    price: numField(get(r, col.price)),
    wholesale: numField(get(r, col.wholesale)),
    stock: numField(get(r, col.stock)),
    minStock: numField(get(r, col.minStock)),
    expiry: get(r, col.expiry).slice(0, 10),
  })).filter((r) => r.name).slice(0, 5000);
};

export const sumBy = (arr, fn) => arr.reduce((a, x) => a + (Number(fn(x)) || 0), 0);


const C128 = [
  '11011001100','11001101100','11001100110','10010011000',
  '10010001100','10001001100','10011001000','10011000100',
  '10001100100','11001001000','11001000100','11000100100',
  '10110011100','10011011100','10011001110','10111001100',
  '10011101100','10011100110','11001110010','11001011100',
  '11001001110','11011100100','11001110100','11101101110',
  '11101001100','11100101100','11100100110','11101100100',
  '11100110100','11100110010','11011011000','11011000110',
  '11000110110','10100011000','10001011000','10001000110',
  '10110001000','10001101000','10001100010','11010001000',
  '11000101000','11000100010','10110111000','10110001110',
  '10001101110','10111011000','10111000110','10001110110',
  '11101110110','11010001110','11000101110','11011101000',
  '11011100010','11011101110','11101011000','11101000110',
  '11100010110','11101101000','11101100010','11100011010',
  '11101111010','11001000010','11110001010','10100110000',
  '10100001100','10010110000','10010000110','10000101100',
  '10000100110','10110010000','10110000100','10011010000',
  '10011000010','10000110100','10000110010','11000010010',
  '11001010000','11110111010','11000010100','10001111010',
  '10100111100','10010111100','10010011110','10111100100',
  '10011110100','10011110010','11110100100','11110010100',
  '11110010010','11011011110','11011110110','11110110110',
  '10101111000','10100011110','10001011110','10111101000',
  '10111100010','11110101000','11110100010','10111011110',
  '10111101110','11101011110','11110101110','11010000100',
  '11010010000','11010011100',
];
const C128_STOP = '1100011101011';

const eanCheckDigit = (first12) => {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(first12[i]) * (i % 2 === 1 ? 3 : 1);
  return String((10 - (sum % 10)) % 10);
};

const EAN_L = ['0001101','0011001','0010011','0111101','0100011','0110001','0101111','0111011','0110111','0001011'];
const EAN_G = ['0100111','0110011','0011011','0100001','0011101','0111001','0000101','0010001','0001001','0010111'];
const EAN_R = EAN_L.map((p) => p.split('').map((b) => (b === '0' ? '1' : '0')).join(''));
const EAN_PARITY = ['LLLLLL','LLGLGG','LLGGLG','LLGGGL','LGLLGG','LGGLLG','LGGGLL','LGLGLG','LGLGGL','LGGLGL'];

const ean13Modules = (digits13) => {
  const parity = EAN_PARITY[Number(digits13[0])];
  let out = '101';
  for (let i = 0; i < 6; i++) {
    const d = Number(digits13[i + 1]);
    out += parity[i] === 'L' ? EAN_L[d] : EAN_G[d];
  }
  out += '01010';
  for (let i = 0; i < 6; i++) out += EAN_R[Number(digits13[i + 7])];
  out += '101';
  return out;
};

export const barcodeModules = (code) => {
  const raw = String(code ?? '').trim() || '000000';
  if (/^\d{13}$/.test(raw) && eanCheckDigit(raw.slice(0, 12)) === raw[12]) return ean13Modules(raw);
  if (/^\d{12}$/.test(raw)) return ean13Modules('0' + raw); 
  const txt = raw.split('').map((ch) => {
    const c = ch.charCodeAt(0);
    return c >= 32 && c <= 126 ? ch : '?';
  }).join('');
  const values = [104]; 
  for (const ch of txt) values.push(ch.charCodeAt(0) - 32);
  let checksum = values[0];
  for (let i = 1; i < values.length; i++) checksum += i * values[i];
  values.push(checksum % 103);
  return values.map((v) => C128[v]).join('') + C128_STOP;
};

export const barcodeRuns = (code) => {
  const mods = barcodeModules(code);
  const runs = [];
  let cur = mods[0], n = 1;
  for (let i = 1; i < mods.length; i++) {
    if (mods[i] === cur) n++;
    else { runs.push(n); cur = mods[i]; n = 1; }
  }
  runs.push(n);
  return runs;
};

export const barcodeBars = (code) => barcodeRuns(code);

export const resolveProductByCode = (code, products) => {
  const raw = String(code ?? '').trim();
  if (!raw) return null;
  const list = products || [];
  const byBarcode = (c) => (c == null || c === '' ? null : list.find((p) => p.barcode && String(p.barcode) === String(c)));
  const bySku = (c) => (c == null || c === '' ? null : list.find((p) => (p.sku || '').toLowerCase() === String(c).toLowerCase()));
  let p = byBarcode(raw) || bySku(raw);
  if (p) return p;
  if (raw.startsWith('{')) {
    try {
      const j = JSON.parse(raw);
      p = byBarcode(j.barcode || j.code) || bySku(j.sku || j.code);
      if (p) return p;
    } catch {  }
  }
  if (/^https?:\/\//i.test(raw)) {
    try {
      const u = new URL(raw);
      for (const k of ['barcode', 'code', 'sku', 'product', 'item', 'id']) {
        const v = u.searchParams.get(k);
        if (v) { p = byBarcode(v) || bySku(v); if (p) return p; }
      }
      const seg = u.pathname.split('/').filter(Boolean).pop();
      if (seg) { p = byBarcode(decodeURIComponent(seg)) || bySku(decodeURIComponent(seg)); if (p) return p; }
    } catch {  }
  }
  const latin = raw.replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
  for (const m of latin.matchAll(/\d{8,14}/g)) {
    p = byBarcode(m[0]);
    if (p) return p;
  }
  for (const tok of raw.split(/\s+/)) {
    p = byBarcode(tok) || bySku(tok);
    if (p) return p;
  }
  return null;
};

export const decodeEgyptianInvoiceQR = (code) => {
  try {
    const clean = String(code ?? '').trim().replace(/[^A-Za-z0-9+/=]/g, '');
    if (clean.length < 8) return null;
    const bin = atob(clean);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    const fields = {};
    let i = 0;
    while (i + 1 < bytes.length) {
      const tag = bytes[i], len = bytes[i + 1];
      if (tag < 1 || tag > 5 || i + 2 + len > bytes.length) break;
      fields[tag] = new TextDecoder().decode(bytes.slice(i + 2, i + 2 + len));
      i += 2 + len;
    }
    if (!fields[1] && !fields[4]) return null;
    if (fields[4] && Number.isNaN(Number(fields[4]))) return null;
    return { seller: fields[1] || '', taxId: fields[2] || '', date: fields[3] || '', total: fields[4] || '', vat: fields[5] || '' };
  } catch { return null; }
};

// إخفاء وسط رقم الهاتف بالعرض فقط (البيانات الأصلية لا تُمس) — 0100•••21
export const maskPhone = (v, enabled) => {
  const s = String(v || '');
  if (!enabled || s.length <= 5) return s;
  return `${s.slice(0, 4)}•••${s.slice(-2)}`;
};
