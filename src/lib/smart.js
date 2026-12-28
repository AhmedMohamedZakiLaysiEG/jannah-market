// ─── محرك الإدخال الذكي المحلي (يعمل على الجهاز بالكامل — بدون نت وبدون تكلفة) ───
// يحوّل: (١) أي جملة حرة يكتبها المستخدم، (٢) أي باركود/QR ممسوح، إلى بيانات حقول جاهزة.
import { resolveProductByCode, decodeEgyptianInvoiceQR, money, num, daysUntil } from './utils.js';

export const normalizeDigits = (s) =>
  String(s ?? '')
    .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
    .replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
    .replace(/٬|,/g, (m, off, str) => (/\d/.test(str[off - 1] || '') && /\d/.test(str[off + 1] || '') ? '' : m))
    .replace(/٫/g, '.');

const stripAl = (s) => String(s || '').replace(/^ال/, '').trim();
const normKey = (s) => String(s || '').toLowerCase().replace(/[\s_]+/g, '');

const UNITS = ['قطعة', 'علبة', 'كيس', 'زجاجة', 'كانز', 'كجم', 'لتر', 'طبق', 'ربطة', 'برطمان'];
const UNIT_ALIASES = [
  ['كيلو', 'كجم'], ['كجم', 'كجم'], ['كجم.', 'كجم'], ['ازازة', 'زجاجة'], ['قارورة', 'زجاجة'], ['زجاجه', 'زجاجة'],
  ['كرتونه', 'علبة'], ['كرتونة', 'علبة'], ['علب', 'علبة'], ['اكياس', 'كيس'], ['أكياس', 'كيس'], ['كانزات', 'كانز'],
  ['برطامانات', 'برطمان'], ['اطباق', 'طبق'], ['أطباق', 'طبق'], ['ربطات', 'ربطة'], ['لتر', 'لتر'], ['مللي', null], ['مل', null],
];

export function smartIcon(name) {
  const t = String(name || '');
  const rules = [
    [/لبن|حليب|زبادي|رايب|جبنه|جبنة|قشطه|قشطة|زبدة|زبداه/, '🥛'],
    [/جبن|جبنه/, '🧀'],
    [/رز|أرز|ارز|سكر|دقيق|عدس|فول|بقول/, '🍚'],
    [/زيت|سمن/, '🫒'],
    [/بيبسي|كوكا|سودا|مشروب|عصير|كانز|مياه|ميه|فانتا|سبرايت/, '🥤'],
    [/شيكولات|بسكويت|حلويات|شيبسي|تسالي/, '🍫'],
    [/كلور|منظف|تنظيف|جافل/, '🧹'],
    [/شامبو|صابون|معقم|كريم/, '🧴'],
    [/خضار|فاكهه|فواكه|طماطم|خيار|ليمون/, '🍅'],
    [/بطاطس|بطاطا/, '🥔'],
    [/لحم|فراخ|دواجن|كبده|سجق/, '🍗'],
    [/عيش|فطير|توست|بقسماط|خبز/, '🥖'],
    [/بيض/, '🥚'],
    [/عسل|مربى|حلاوه|طحينه/, '🍯'],
    [/قهوه|نسكافيه/, '☕'],
    [/شاي|يانسون|كركديه/, '🍵'],
    [/مناديل|كلينكس/, '🧻'],
    [/بطاريه|بطارية|لمبه|لمبة/, '🔋'],
  ];
  for (const [re, ic] of rules) if (re.test(t)) return ic;
  return '📦';
}

export const suggestCategoryName = (name) => {
  const t = String(name || '');
  const rules = [
    [/لبن|حليب|زبادي|جبن|قشطه|قشطة|زبدة/, 'ألبان وأجبان'],
    [/زيت|سمن/, 'زيوت وسمن'],
    [/بيبسي|كوكا|عصير|مياه|مشروب/, 'مشروبات'],
    [/شيبسي|بسكويت|شيكولات|تسالي/, 'سناكس وحلويات'],
    [/شامبو|صابون|كلور|منظف|معجون|فرش/, 'عناية ومنظفات'],
    [/عيش|توست|فطير|بقسماط/, 'مخبوزات'],
    [/لحم|فراخ|سجق|كبده/, 'لحوم ودواجن'],
    [/رز|سكر|دقيق|عدس|فول|مكرونه|شعريه/, 'بقوليات وحبوب'],
    [/خضار|فاكهه|فواكه|بطاطس|طماطم/, 'خضروات وفواكه'],
    [/قهوه|شاي|نسكافيه/, 'قهوة وشاي'],
  ];
  for (const [re, n] of rules) if (re.test(t)) return n;
  return '';
};

const findCatId = (db, text) => {
  if (!text) return '';
  const needle = normKey(stripAl(text));
  if (!needle) return '';
  const hit = (db.categories || []).find((c) => {
    const cn = normKey(stripAl(c.name));
    return cn && (cn.includes(needle) || needle.includes(cn));
  });
  return hit?.id || '';
};

const findPartyId = (db, list, text) => {
  if (!text || !list?.length) return '';
  const needle = normKey(stripAl(text));
  const hit = list.find((x) => { const n = normKey(stripAl(x.name)); return n && (n.includes(needle) || needle.includes(n)); });
  return hit?.id || '';
};

// استخراج قيمة رقمية بعد أي من الكلمات المفتاحية — يعيد {value, span}
const labeledNum = (t, keys) => {
  for (const k of keys) {
    const re = new RegExp(`(?:^|[\\s،:؛\\-\\(])و?${k}\\s*[:=]?\\s*(\\d+(?:\\.\\d+)?)`, 'i');
    const m = t.match(re);
    if (m) return { value: parseFloat(m[1]), span: [m.index, m.index + m[0].length] };
  }
  return null;
};

const labeledText = (t, keys, maxWords = 3) => {
  for (const k of keys) {
    const re = new RegExp(`(?:^|[\\s،:؛\\-])و?${k}\\s*[:=]?\\s*([^\\s،:؛\\-]{1,30}(?:\\s+[^\\s،:؛\\-]{1,30}){0,${maxWords - 1}})` , 'i');
    const m = t.match(re);
    if (m) return { value: m[1].trim(), span: [m.index, m.index + m[0].length] };
  }
  return null;
};

const parseDateText = (t) => {
  const iso = t.match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (iso) return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;
  const dmy = t.match(/(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
  if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  return '';
};

// ── ١) تحليل جملة حرة إلى بيانات صنف ──
export function parseSmartProduct(rawText, db) {
  const t = normalizeDigits(rawText || '');
  const patch = {};
  const filled = [];
  const spans = [];
  const take = (field, r, label) => { if (r && !Number.isNaN(r.value)) { patch[field] = r.value; filled.push(label); spans.push(r.span); } };

  take('wholesale', labeledNum(t, ['سعر الجملة', 'جملة', 'بالجملة']), 'سعر الجملة');
  take('cost', labeledNum(t, ['سعر الشراء', 'الشراء', 'تكلفة', 'التكلفه', 'التكلفة', 'اشتريت ب', 'اشتريت بـ', 'شراء', 'بكام اشتريت']), 'سعر الشراء');
  take('price', labeledNum(t, ['سعر البيع', 'البيع', 'أبيع ب', 'ابيع ب', 'بيع ب', 'ببيع ب', 'بيع', 'سعر بيع']), 'سعر البيع');
  take('stock', labeledNum(t, ['المخزون', 'مخزون', 'الكمية', 'الكميه', 'رصيد', 'عندي', 'كمية', 'متاح', 'رصيدي']), 'الكمية');
  take('minStock', labeledNum(t, ['حد إعادة الطلب', 'اعادة الطلب', 'إعادة الطلب', 'حد الطلب', 'الحد', 'حد', 'تنبيه']), 'حد إعادة الطلب');

  // باركود / SKU
  const codeLabeled = t.match(/(?:باركود|Barcode|رمز)\s*[:#=\-]?\s*([A-Za-z0-9]{4,})/i);
  const skuLabeled = t.match(/(?:SKU|كود داخلي|الكود الداخلي)\s*[:#=\-]?\s*([A-Za-z0-9-]{2,})/i);
  const genericCode = codeLabeled?.[1] || (t.match(/(?:^|[\s#])(\d{8,14})(?![\d.])/) || [])[1] || '';
  if (genericCode) { patch.barcode = genericCode; filled.push('الباركود'); spans.push([t.indexOf(genericCode), t.indexOf(genericCode) + genericCode.length]); }
  if (skuLabeled) { patch.sku = skuLabeled[1]; filled.push('SKU'); }

  // سعر عام (بدون تسمية) لو لسه مفيش سعر بيع: «سعر 32» أو «بـ32»
  if (patch.price == null) {
    const g = labeledNum(t, ['سعر', 'بـ', 'ب']);
    // نتأكد أن الرقم مش كمية/سنة: نقبل أول رقم عشري صغير نسبياً بعد «سعر»
    const gm = t.match(/سعر\s*[:=]?\s*(\d+(?:\.\d+)?)/i);
    if (gm) { patch.price = parseFloat(gm[1]); filled.push('سعر البيع'); }
    else if (g && patch.cost != null && g.value !== patch.cost) { patch.price = g.value; filled.push('سعر البيع'); spans.push(g.span); }
  }
  // لو فيه رقمين حقيقيين فقط بعد «x» أو «×» نمط «50 × 28»: كمية × تكلفة
  const mult = t.match(/(\d+(?:\.\d+)?)\s*[×x]\s*(\d+(?:\.\d+)?)/i);
  if (mult && patch.stock == null && patch.cost == null) {
    patch.stock = parseFloat(mult[1]); patch.cost = parseFloat(mult[2]);
    filled.push('الكمية', 'سعر الشراء'); spans.push([mult.index, mult.index + mult[0].length]);
  }

  // الوحدة
  for (const [alias, unit] of UNIT_ALIASES) {
    const idx = t.indexOf(alias);
    if (idx >= 0) { if (unit) { patch.unit = unit; filled.push('الوحدة'); } spans.push([idx, idx + alias.length]); break; }
  }
  for (const u of UNITS) if (!patch.unit && new RegExp(`(^|[\\s])${u}([\\s،]|$)`).test(t)) { patch.unit = u; filled.push('الوحدة'); break; }

  // تصنيف / مورد / ماركة / صلاحية
  const catT = labeledText(t, ['تصنيف', 'قسم', 'القسم', 'التصنيف']);
  if (catT) {
    patch.categoryName = catT.value.replace(/[.\s]+$/, '');
    spans.push(catT.span);
    const cid = findCatId(db, patch.categoryName);
    if (cid) { patch.categoryId = cid; filled.push('التصنيف'); }
  }
  const supT = labeledText(t, ['المورد', 'مورد']);
  if (supT) {
    patch.supplierName = supT.value.replace(/[.\s]+$/, '');
    spans.push(supT.span);
    const sid = findPartyId(db, db.suppliers, patch.supplierName);
    if (sid) { patch.supplierId = sid; filled.push('المورد'); }
  }
  const brandT = labeledText(t, ['ماركة', 'الماركة', 'شركة', 'الشركة', 'براند']);
  if (brandT && !patch.supplierName) { patch.brand = brandT.value.replace(/[.\s]+$/, ''); filled.push('الماركة'); spans.push(brandT.span); }
  else if (brandT) { spans.push(brandT.span); }

  const exp = parseDateText(t);
  if (exp) { patch.expiry = exp; filled.push('الصلاحية'); }

  // الاسم: النص بعد حذف الأجزاء المسماة والأرقام والكلمات المفتاحية
  let rest = t;
  const sorted = spans.sort((a, b) => b[0] - a[0]);
  for (const [a, b] of sorted) rest = rest.slice(0, a) + ' ' + rest.slice(b);
  rest = rest
    .replace(/\d{4}-\d{2}-\d{2}|\d{1,2}[-/]\d{1,2}[-/]\d{4}/g, ' ')
    .replace(/\d+(?:\.\d+)?/g, ' ')
    .replace(/أضف|اضف|صنف جديد|صنف|جديد|إضافة|اضافة/g, ' ')
    .replace(/مللي|مل|جرام|جم|مم|سم/g, ' ')
    .replace(/[،:؛\-–—|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  // حذف كلمات مفتاحية متبقية
  rest = rest.replace(/^(شراء|بيع|جملة|سعر|تكلفة|مخزون|كمية|باركود|تصنيف|مورد|صلاحية|انتهاء|حد|ماركة|شركة|عندي|اشتريت|وببيع|أبيع|ابيع)\s+/g, '').trim();
  rest = rest.replace(/\s+(شراء|بيع|جملة|سعر|تكلفة|مخزون|كمية|باركود|تصنيف|مورد|صلاحية|انتهاء|حد|ماركة|شركة|عندي|اشتريت|وببيع|أبيع|ابيع|ب)\s+/g, ' ').replace(/\s+/g, ' ').trim();
  rest = rest.replace(/\s+(شراء|بيع|جملة|سعر|تكلفة|مخزون|كمية|باركود|تصنيف|مورد|صلاحية|انتهاء|حد|ماركة|شركة|عندي|اشتريت|وببيع|أبيع|ابيع)$/, '').trim();
  if (rest && rest.length >= 2) { patch.name = rest; filled.push('الاسم'); }

  if (!patch.icon) patch.icon = smartIcon(patch.name || t);
  if (!patch.categoryId && patch.name) {
    const sug = suggestCategoryName(patch.name);
    if (sug) { const cid = findCatId(db, sug); if (cid) { patch.categoryId = cid; filled.push('تصنيف مقترح'); } patch.suggestedCategory = sug; }
  }
  patch._filled = [...new Set(filled)];
  return patch;
}

// ── ٢) تحليل أي باركود/QR ممسوح إلى بيانات ──
export function parseScanPayload(raw, db) {
  const text = String(raw ?? '').trim();
  const out = { kind: 'raw', fields: {}, raw: text };
  if (!text) return out;

  // فاتورة إلكترونية مصرية؟
  const inv = decodeEgyptianInvoiceQR(text);
  if (inv && !/^\{/.test(text) && !/^https?:\/\//i.test(text)) { out.kind = 'invoice'; out.fields = inv; return out; }

  // موجود أصلاً؟
  const existing = resolveProductByCode(text, db?.products || []);
  if (existing) { out.kind = 'existing'; out.fields = { existingId: existing.id, barcode: existing.barcode || '', name: existing.name }; return out; }

  // vCard (QR جهة اتصال)
  if (/BEGIN:VCARD/i.test(text)) {
    out.kind = 'person';
    const fn = text.match(/^FN(?:;[^:]*)?:(.+)$/im)?.[1] || text.match(/^N(?:;[^:]*)?:([^;]+)/im)?.[1] || '';
    const tel = text.match(/TEL(?:;[^:]*)?:([+\d][\d\s-]*)/i)?.[1] || '';
    const org = text.match(/^ORG(?:;[^:]*)?:(.+)$/im)?.[1] || '';
    out.fields = { name: fn.trim(), phone: normalizeDigits(tel).replace(/[\s-]/g, ''), company: org.split(';')[0].trim() };
    return out;
  }
  // MECARD
  if (/^MECARD:/i.test(text)) {
    out.kind = 'person';
    out.fields = {
      name: (text.match(/N:([^;]+)/i)?.[1] || '').replace(/\\,/g, ',').trim(),
      phone: normalizeDigits(text.match(/TEL:([^;]+)/i)?.[1] || '').replace(/[\s-]/g, ''),
    };
    return out;
  }

  // JSON
  if (/^\s*[\[{]/.test(text)) {
    try {
      const j = JSON.parse(text);
      const o = Array.isArray(j) ? (j[0] || {}) : j;
      const pick = (...keys) => { for (const k of keys) if (o[k] !== undefined && o[k] !== '') return o[k]; return undefined; };
      const name = pick('name', 'product', 'item', 'title', 'productName', 'الاسم', 'اسم الصنف');
      const price = pick('price', 'sellPrice', 'salePrice', 'sellingPrice', 'سعر', 'البيع', 'سعر البيع');
      const cost = pick('cost', 'purchasePrice', 'costPrice', 'شراء', 'التكلفة', 'سعر الشراء');
      const wholesale = pick('wholesale', 'wholesalePrice', 'جملة', 'سعر الجملة');
      const stock = pick('stock', 'qty', 'quantity', 'المخزون', 'الكمية');
      const code = pick('barcode', 'code', 'الباركود');
      const sku = pick('sku', 'SKU', 'الكود الداخلي');
      const categoryName = pick('category', 'categoryName', 'التصنيف', 'القسم');
      const unitRaw = String(pick('unit', 'الوحدة') || '');
      const expiry = pick('expiry', 'exp', 'expiration', 'الصلاحية');
      out.kind = 'product';
      out.fields = {
        name: name ? String(name) : '',
        price: price != null ? Number(price) : undefined,
        cost: cost != null ? Number(cost) : undefined,
        wholesale: wholesale != null ? Number(wholesale) : undefined,
        stock: stock != null ? Number(stock) : undefined,
        barcode: code != null ? String(code) : (sku != null && !name ? String(sku) : ''),
        sku: sku != null ? String(sku) : '',
        unit: UNITS.includes(unitRaw) ? unitRaw : undefined,
        brand: pick('brand', 'ماركة', 'الشركة') ? String(pick('brand', 'ماركة', 'الشركة')) : '',
        expiry: expiry ? String(expiry).slice(0, 10) : '',
        supplierName: pick('supplier', 'المورد') ? String(pick('supplier', 'المورد')) : '',
        categoryName: categoryName ? String(categoryName) : '',
      };
      const cid = findCatId(db, out.fields.categoryName);
      if (cid) out.fields.categoryId = cid;
      const sid = findPartyId(db, db?.suppliers, out.fields.supplierName);
      if (sid) out.fields.supplierId = sid;
      if (!out.fields.name && out.fields.phone) out.kind = 'person';
      return out;
    } catch { /* نكمل للتحليل النصي */ }
  }

  // URL بباراميترز
  if (/^https?:\/\//i.test(text)) {
    try {
      const u = new URL(text);
      const g = (...ks) => { for (const k of ks) { const v = u.searchParams.get(k); if (v) return v; } return ''; };
      const code = g('barcode', 'code', 'sku', 'product', 'item');
      const name = g('name', 'productName', 'title');
      const price = g('price', 'cost') ? g('price') : '';
      out.kind = 'product';
      out.fields = {
        barcode: normalizeDigits(code), name: normalizeDigits(name),
        price: price ? Number(normalizeDigits(price)) : undefined,
        cost: g('cost') ? Number(normalizeDigits(g('cost'))) : undefined,
        categoryName: g('category', 'التصنيف'),
      };
      const cid = findCatId(db, out.fields.categoryName);
      if (cid) out.fields.categoryId = cid;
      return out;
    } catch { /* fallback */ }
  }

  const t = normalizeDigits(text);

  // مفصول بعلامات | أو ؛ : «الاسم|32|28|6223...»
  if (/[|؛;]/.test(t)) {
    const parts = t.split(/[|؛;]/).map((x) => x.trim()).filter(Boolean);
    const isNum = (x) => /^\d+(?:\.\d+)?$/.test(x);
    const nums = parts.filter(isNum).map(Number);
    const words = parts.filter((x) => !isNum(x) && !/^\d{8,14}$/.test(x));
    const codePart = parts.find((x) => /^\d{8,14}$/.test(x)) || '';
    out.kind = 'product';
    out.fields = { name: words[0] || '', barcode: codePart, price: nums[0], cost: nums[1] };
    return out;
  }

  // باركود صافي أو نص حر
  const codeMatch = t.match(/\d{8,14}/);
  const letters = t.replace(/[\d\s+\-()]/g, '').trim();
  out.kind = 'product';
  out.fields = { barcode: codeMatch ? codeMatch[0] : (letters ? '' : t), name: letters.length >= 3 ? t.replace(/\d{8,14}/g, '').trim() : '' };
  // لو النص جملة كاملة فيها أسعار/كميات، مرّره على محلل الجمل
  if (letters.length >= 3 && /شراء|بيع|سعر|كمية|مخزون/.test(t)) {
    const p = parseSmartProduct(text, db);
    out.fields = { ...p, barcode: p.barcode || out.fields.barcode };
    delete out.fields._filled;
  }
  // هاتف داخل النص؟ (QR عميل/مورد)
  const phone = t.match(/(?:\+?2)?01[0-9]{9}/)?.[0];
  if (phone && letters.length >= 2) { out.kind = 'person'; out.fields = { name: letters, phone }; }
  return out;
}

// ── ٣) تحليل جملة لعميل/مورد ──
export function parseSmartPerson(rawText) {
  const t = normalizeDigits(rawText || '');
  const patch = {};
  const phone = t.match(/(?:\+?2)?01[0-9]{9}/)?.[0] || t.match(/\d{8,11}/)?.[0] || '';
  if (phone) patch.phone = phone.replace(/^2(?=01)/, '');
  const email = t.match(/[\w.+-]+@[\w-]+\.[\w.]+/)?.[0];
  if (email) patch.email = email;
  const addr = labeledText(t, ['العنوان', 'عنوان', 'المنطقة', 'يسكن في', 'في'], 4);
  if (addr && !/^(عميل|مورد|جديد)$/.test(addr.value)) patch.address = addr.value.split(/\s+(رصيد|حد|عليه|له|موبايل|تليفون|جنيه)\b/)[0].trim();
  let name = t
    .replace(email || '§', ' ')
    .replace(phone || '§', ' ')
    .replace(/أضف|اضف|ضيف|سجل|سجّل|عميل جديد|مورد جديد|عميل|مورد|جديد|الاسم|اسمه|اسمهاه|هو|هي/g, ' ')
    .replace(/عنوان|العنوان|منطقة|المنطقة/g, ' ')
    .replace(/[،:؛\-–—|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (addr) name = name.replace(addr.value, ' ').replace(/\s+/g, ' ').trim();
  if (name.length >= 2) patch.name = name;
  const amt = labeledNum(t, ['رصيد', 'مستحق', 'عليه', 'له', 'عليه آجل', 'آجل']);
  if (amt) patch.balance = amt.value;
  const lim = labeledNum(t, ['حد الائتمان', 'الحد', 'حد']);
  if (lim) patch.creditLimit = lim.value;
  return patch;
}

// ── ٤) تحليل جملة لمصروف/إيراد ──
const EXPENSE_CATS = ['مرافق (كهرباء/مياه)', 'إيجار', 'أجور ورواتب', 'صيانة', 'توصيل وبنزين', 'تشغيل وخامات', 'ضرائب ورسوم', 'هالك وخسائر', 'أخرى'];
export function parseSmartExpense(rawText) {
  const t = normalizeDigits(rawText || '');
  const patch = {};
  const amt = labeledNum(t, ['بمبلغ', 'مبلغ', 'دفعت', 'صرفت', 'قبضت', 'استلمت', 'دفعت له', 'بـ', 'ب'])
    || (() => { const m = t.match(/(\d+(?:\.\d+)?)/); return m ? { value: parseFloat(m[1]), span: [m.index, m.index + m[0].length] } : null; })();
  if (amt) patch.amount = amt.value;
  const roundedSpan = amt ? amt.span : null;
  if (/إيراد|دخل|قبضت|استلمت|وصلني|إيرادات/.test(t)) patch.kind = 'إيراد';
  let method = '';
  if (/فيزا|بطاق|ماستر|كارت/.test(t)) method = 'بطاقة';
  else if (/فودافون|انستا|محفظ|فوري|اورانج|اتصالات/.test(t)) method = 'محفظة إلكترونية';
  else if (/تحويل|بنك|حساب بنكي/.test(t)) method = 'تحويل بنكي';
  else if (/كاش|نقد|خزنه|خزنة|من الدرج/.test(t)) method = 'من الخزنة';
  if (method) patch.method = method;
  const catRules = [
    [/كهرب|مياه|غاز|نت|انترنت|تليفون|مرافق/, 'مرافق (كهرباء/مياه)'],
    [/إيجار|ايجار|محل.*شهر|بدل/, 'إيجار'],
    [/مرتب|رواتب|أجور|اجور|موظف/, 'أجور ورواتب'],
    [/صيان|تصليح|إصلاح|اصلاح|سباك|كهربائي/, 'صيانة'],
    [/بنزين|سولار|توصيل|شحن|ديليفري|وقود/, 'توصيل وبنزين'],
    [/خامات|أكياس|اكياس|علب|أكياس|مستلزم|كراتين|أدوات/, 'تشغيل وخامات'],
    [/ضرائب|ضرايب|رسوم|تراخيص|دمغه|دمغة/, 'ضرائب ورسوم'],
    [/هالك|كسر|تالف|خسارة|خساره|منتهي الصلاح/, 'هالك وخسائر'],
  ];
  for (const [re, c] of catRules) if (re.test(t)) { patch.category = c; break; }
  let title = t;
  if (roundedSpan) title = title.slice(0, roundedSpan[0]) + ' ' + title.slice(roundedSpan[1]);
  title = title
    .replace(/دفعت|صرفت|قبضت|استلمت|مصروف|إيراد|ايرد|بمبلغ|مبلغ|جنيه|ج\.م|ج م|من الخزنة|كاش|فيزا|بطاقة|بطاقه|محفظة|تحويل/g, ' ')
    .replace(/[،:؛\-–—|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (title.length >= 2) patch.title = title;
  if (!patch.category) patch.category = 'أخرى';
  return patch;
}

// ── ٥) تحليل جملة لموظف ──
export function parseSmartEmployee(rawText) {
  const t = normalizeDigits(rawText || '');
  const patch = {};
  const phone = t.match(/(?:\+?2)?01[0-9]{9}/)?.[0];
  if (phone) patch.phone = phone.replace(/^2(?=01)/, '');
  const sal = labeledNum(t, ['راتب', 'مرتب', 'الأجر', 'الاجر', 'أجر', 'قبضه', 'بقبض']);
  if (sal) patch.salary = sal.value;
  if (/كاشير/.test(t)) patch.role = 'كاشير';
  else if (/مدير/.test(t)) patch.role = 'مدير';
  else if (/محاسب/.test(t)) patch.role = 'محاسب';
  else if (/مخزن|أمين/.test(t)) patch.role = 'أمين مخزن';
  else if (/توصيل|طيار|ديليفري/.test(t)) patch.role = 'عامل توصيل';
  else if (/بائع|بيع/.test(t)) patch.role = 'بائع';
  if (/صباح/.test(t)) patch.shift = 'صباحي';
  else if (/مسائ/.test(t)) patch.shift = 'مسائي';
  else if (/ليلي|ليل/.test(t)) patch.shift = 'ليلي';
  let name = t
    .replace(phone || '§', ' ')
    .replace(/أضف|اضف|ضيف|سجل|سجّل|موظف|جديد|الاسم|اسمه|راتبه|مرتبه|وظيفته|دوره/g, ' ')
    .replace(/\d+(?:\.\d+)?/g, ' ')
    .replace(/كاشير|مدير|محاسب|أمين مخزن|أمين|مخزن|عامل توصيل|توصيل|بائعة|بايعه|بائع|صباحي|مسائي|ليلي|صباح|مساء|ليل|راتب|مرتب/g, ' ')
    .replace(/[،:؛\-–—|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (name.length >= 2) patch.name = name;
  return patch;
}

export { EXPENSE_CATS };

// ── ٦) رؤى ذكية فورية من بيانات المتجر (تحليل محلي بلا نت) ──
export function smartInsights(db) {
  const out = [];
  const products = db.products || [];
  const sales = (db.sales || []).filter((x) => x.type === 'sale');
  const since30 = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);

  const soldIds = new Set();
  sales.forEach((s) => { if ((s.date || '').slice(0, 10) >= since30) (s.items || []).forEach((it) => soldIds.add(it.productId)); });
  const dead = products.filter((p) => p.active !== false && (Number(p.stock) || 0) > 0 && !soldIds.has(p.id));
  const deadValue = dead.reduce((a, p) => a + (Number(p.stock) || 0) * (Number(p.cost) || 0), 0);
  if (dead.length && deadValue > 0) {
    const top = [...dead].sort((a, b) => (b.stock * b.cost) - (a.stock * a.cost))[0];
    out.push({ icon: '💤', text: `لديكِ ${num(dead.length, 0)} صنف راكد لم يُبع منذ شهر بقيمة تكلفة ${money(deadValue)} — أبرزها «${top.name}». جرّبي عرضاً أو خصماً لتحريكه.` });
  }

  const losers = products.filter((p) => p.active !== false && (Number(p.price) || 0) > 0 && (Number(p.cost) || 0) >= (Number(p.price) || 0));
  if (losers.length) out.push({ icon: '⚠️', text: `تنبيه تسعير: ${num(losers.length, 0)} صنف سعر شرائه >= سعر بيعه (${losers.slice(0, 3).map((p) => p.name).join('، ')}${losers.length > 3 ? '…' : ''}) — راجعي الأسعار قبل أن تخسري فيها.` });

  const soon = products.filter((p) => p.expiry && daysUntil(p.expiry) >= 0 && daysUntil(p.expiry) <= 7 && (Number(p.stock) || 0) > 0);
  if (soon.length) out.push({ icon: '⏰', text: `صلاحية قريبة جداً: ${num(soon.length, 0)} صنف ينتهي خلال أسبوع (${soon.slice(0, 3).map((p) => p.name).join('، ')}) — روّجي لها أو خصّصيها قبل انتهائها.` });

  const over = (db.customers || []).filter((c) => (Number(c.creditLimit) || 0) > 0 && (Number(c.balance) || 0) > (Number(c.creditLimit) || 0));
  if (over.length) out.push({ icon: '🧾', text: `عملاء تجاوزوا حد الائتمان: ${over.slice(0, 3).map((c) => c.name).join('، ')}${over.length > 3 ? '…' : ''} — يُفضّل تحصيل جزء من أرصدتهم قبل بيع جديد بالآجل.` });

  const agg = new Map();
  const monthPrefix = new Date().toISOString().slice(0, 7);
  sales.filter((s) => (s.date || '').startsWith(monthPrefix)).forEach((s) => (s.items || []).forEach((it) => {
    const cur = agg.get(it.productId) || { name: it.name, qty: 0, profit: 0 };
    cur.qty += Number(it.qty) || 0;
    cur.profit += (Number(it.qty) || 0) * ((Number(it.price) || 0) - (Number(it.cost) || 0));
    agg.set(it.productId, cur);
  }));
  const ranked = [...agg.values()].filter((x) => x.profit > 0).sort((a, b) => b.profit - a.profit);
  if (ranked.length) {
    const best = ranked[0];
    out.push({ icon: '🏆', text: `نجم ربح هذا الشهر: «${best.name}» حقق ربحاً تقديرياً ${money(best.profit)} من بيع ${num(best.qty, 0)} وحدة — تأكدي أن مخزونه كافٍ وأنه ظاهر دائماً في الكاشير.` });
  }

  const debt = (db.customers || []).reduce((a, c) => a + Math.max(0, Number(c.balance) || 0), 0);
  const stockCost = products.reduce((a, p) => a + (Number(p.stock) || 0) * (Number(p.cost) || 0), 0);
  if (stockCost > 0 && debt > stockCost * 0.5) out.push({ icon: '💰', text: `الآجل عند العملاء (${money(debt)}) تجاوز نصف قيمة المخزون بالتكلفة (${money(stockCost)}) — تحصيل الآجل الآن سيحرر سيولة لشراء أصناف أسرع دوراناً.` });

  if (!out.length) out.push({ icon: '✅', text: 'أنا مطمئنة على وضع المتجر الآن: لا ركود خطير ولا خسائر تسعير ولا صلاحيات مهددة. واصلي على هذا الأداء.' });
  return out.slice(0, 6);
}
