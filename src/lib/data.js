export const seedDB = () => ({
  settings: {
    storeName: 'جنة ماركت', owner: '', phone: '', address: '', taxId: '',
    taxRate: 14, taxIncluded: true, currency: 'ج.م',
    receiptMsg: '',
    invoiceSeq: 1, purchaseSeq: 1, openingBalance: 0,
    pointsPer100: 1, pointValue: 1,
    driveClientId: '', driveAuto: true, driveIntervalHours: 24, lastDriveBackup: 0,
  },
  categories: [], products: [], suppliers: [], customers: [], employees: [],
  coupons: [], sales: [], purchases: [], expenses: [], movements: [],
  cashPayments: [], attendance: {}, heldBills: [], shifts: [], auditLog: [],
});

export const EXISTING_KEY = 'jannah-market-db-v1';

const ARRAY_KEYS = ['categories', 'products', 'suppliers', 'customers', 'employees', 'coupons', 'sales', 'purchases', 'expenses', 'movements', 'cashPayments', 'heldBills', 'shifts', 'auditLog'];
const SETTING_DEFAULTS = {
  storeName: 'جنة ماركت', owner: '', phone: '', address: '', taxId: '',
  taxRate: 14, taxIncluded: true, currency: 'ج.م',
  receiptMsg: '',
  invoiceSeq: 1, purchaseSeq: 1, openingBalance: 0, pointsPer100: 1, pointValue: 1,
  driveClientId: '', driveAuto: true, driveIntervalHours: 24, lastDriveBackup: 0,
  leadDays: 3, orderCost: 50, holdingPct: 25, monthlyTarget: 0, appPinHash: '',
  managerPinHash: '', sensitiveDiscountPct: 30, sensitiveReturnValue: 5000, requirePoApproval: false,
  autoLockMinutes: 5, lockoutBaseSec: 30, lockoutMaxSec: 300, maskPhones: false, alertNotifications: false, biometric: null,
  poApprovalThreshold: 0, vatFiledMonths: [], bankSettlements: {}, rolePermissions: null, closedPeriods: [],
  wholesaleNeedsManager: false,
};
const n2 = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

// حماية من تلوث النموذج الأولي (Prototype Pollution) في الملفات المستوردة:
// أي مفاتيح خطرة في أي سجل قادم من JSON خارجي تُنزع قبل أي دمج/تعيين لاحق.
const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const cleanRecord = (rec) => {
  if (!rec || typeof rec !== 'object' || Array.isArray(rec)) return rec;
  let out = null;
  for (const k of Object.keys(rec)) {
    if (DANGEROUS_KEYS.has(k)) { if (!out) out = { ...rec }; delete out[k]; }
  }
  return out || rec;
};

export const normalizeDB = (raw) => {
  const src = raw && typeof raw === 'object' ? raw : {};
  const rawSettings = src.settings && typeof src.settings === 'object' ? src.settings : {};
  const settings = { ...SETTING_DEFAULTS };
  for (const k of Object.keys(SETTING_DEFAULTS)) if (k in rawSettings) settings[k] = rawSettings[k];
  const legacySeed = settings.owner === 'إدارة جنة ماركت'
    || settings.phone === '01012345678'
    || settings.address === 'الفيوم — الواسطى، شارع الجمهورية'
    || settings.address === 'الفيوم — الواسطي، شارع الجمهورية'
    || settings.taxId === '123-456-789';
  if (settings.owner === 'إدارة جنة ماركت') settings.owner = '';
  if (settings.phone === '01012345678') settings.phone = '';
  if (settings.address === 'الفيوم — الواسطى، شارع الجمهورية' || settings.address === 'الفيوم — الواسطي، شارع الجمهورية') settings.address = '';
  if (settings.taxId === '123-456-789') settings.taxId = '';
  if (legacySeed && Number(settings.openingBalance) === 5000) settings.openingBalance = 0;
  if (settings.receiptMsg === 'شكراً لتسوقكم في جنة ماركت 🌿 نراكم قريباً!') settings.receiptMsg = '';
  settings.driveAuto = true; // النسخ الاحتياطي التلقائي مفعّل دائماً بلا إيقاف
  const db = { settings, attendance: {} };
  for (const k of ARRAY_KEYS) db[k] = Array.isArray(src[k]) ? src[k] : [];
  if (src.attendance && typeof src.attendance === 'object' && !Array.isArray(src.attendance)) {
    db.attendance = {};
    for (const [k, v] of Object.entries(src.attendance)) if (!DANGEROUS_KEYS.has(k)) db.attendance[k] = v;
  }
  for (const k of ['categories', 'employees', 'coupons', 'movements']) db[k] = db[k].map(cleanRecord);

  db.products = db.products.map((p) => ({
    ...cleanRecord(p),
    name: String(p?.name ?? 'بدون اسم'),
    barcode: p?.barcode != null ? String(p.barcode) : '',
    sku: p?.sku != null ? String(p.sku) : '',
    stock: n2(p?.stock), cost: n2(p?.cost), price: n2(p?.price), promoPrice: n2(p?.promoPrice), promoFrom: String(p?.promoFrom ?? ''), promoTo: String(p?.promoTo ?? ''),
    wholesale: n2(p?.wholesale), minStock: n2(p?.minStock),
  }));
  db.sales = db.sales.map((s) => ({
    ...cleanRecord(s),
    invoiceNo: String(s?.invoiceNo ?? ''),
    date: String(s?.date ?? ''),
    saleType: s?.saleType === 'wholesale' ? 'wholesale' : 'retail',
    items: (Array.isArray(s?.items) ? s.items : []).map((it) => ({
      ...cleanRecord(it), qty: n2(it?.qty), price: n2(it?.price), cost: n2(it?.cost), returnedQty: n2(it?.returnedQty), wmode: it?.wmode === true,
    })),
    subtotal: n2(s?.subtotal), discount: n2(s?.discount), tax: n2(s?.tax), total: n2(s?.total), profit: n2(s?.profit),
  }));
  db.purchases = db.purchases.map((p) => ({
    ...cleanRecord(p),
    poNo: String(p?.poNo ?? ''),
    date: String(p?.date ?? ''),
    paid: n2(p?.paid), total: n2(p?.total),
    items: (Array.isArray(p?.items) ? p.items : []).map((it) => ({
      ...cleanRecord(it), qty: n2(it?.qty), cost: n2(it?.cost), returnedQty: n2(it?.returnedQty),
    })),
  }));
  db.expenses = db.expenses.map((e) => ({ ...cleanRecord(e), amount: n2(e?.amount), date: String(e?.date ?? '') }));
  db.cashPayments = db.cashPayments.map((p) => ({ ...cleanRecord(p), amount: n2(p?.amount), date: String(p?.date ?? '') }));
  db.customers = db.customers.map((c) => ({ ...cleanRecord(c), balance: n2(c?.balance), creditLimit: n2(c?.creditLimit), points: n2(c?.points), lifetime: n2(c?.lifetime) }));
  db.suppliers = db.suppliers.map((s) => ({ ...cleanRecord(s), balance: n2(s?.balance) }));
  db.heldBills = db.heldBills.map((h) => ({ ...cleanRecord(h), cart: (Array.isArray(h?.cart) ? h.cart : []).map(cleanRecord) }));
  db.shifts = (Array.isArray(src.shifts) ? src.shifts : []).map((s) => ({
    ...cleanRecord(s),
    cashierId: String(s?.cashierId ?? ''), cashierName: String(s?.cashierName ?? ''),
    openingFloat: n2(s?.openingFloat),
    countedCash: s?.countedCash == null ? null : n2(s.countedCash),
    expectedCash: s?.expectedCash == null ? null : n2(s.expectedCash),
    variance: s?.variance == null ? null : n2(s.variance),
    openedAt: String(s?.openedAt ?? ''), closedAt: String(s?.closedAt ?? ''),
  }));
  db.auditLog = (Array.isArray(src.auditLog) ? src.auditLog : []).map(cleanRecord).slice(-800);

  let maxInv = 0, maxPo = 0;
  db.sales.forEach((s) => { const m = /^INV-(\d+)/.exec(s.invoiceNo); if (m) maxInv = Math.max(maxInv, Number(m[1])); });
  db.purchases.forEach((p) => { const m = /^PO-(\d+)/.exec(p.poNo); if (m) maxPo = Math.max(maxPo, Number(m[1])); });
  const seq = (v, max) => Math.max(Number.isFinite(Number(v)) && Number(v) > 0 ? Math.floor(Number(v)) : 1, max + 1);
  db.settings.invoiceSeq = seq(db.settings.invoiceSeq, maxInv);
  db.settings.purchaseSeq = seq(db.settings.purchaseSeq, maxPo);
  db.settings.taxRate = n2(db.settings.taxRate);
  db.settings.openingBalance = n2(db.settings.openingBalance);
  db.settings.pointsPer100 = Number(db.settings.pointsPer100) > 0 ? Number(db.settings.pointsPer100) : 1;
  db.settings.pointValue = Number(db.settings.pointValue) > 0 ? Number(db.settings.pointValue) : 1;
  return db;
};

// ─── دمج ثلاثي آمن (صفر فقدان بيانات) ───
// نسخة الأساس = آخر حالة متفق عليها بين هذا الجهاز والسحابة. لكل سجل في كل جدول:
//   • الجانبان متساويان ← أيٌّ منهما
//   • تغيّر جانب واحد فقط عن الأساس ← يُؤخذ المتغيّر
//   • تغيّر الجانبان ← الأحدث زمنياً بحقل السجل (updatedAt/date…) وإلا نسخة هذا الجهاز
//   • حُذف من جانب وبقي دون تغيير بالآخر ← الحذف نافذ (نية مؤكدة بالأساس)
//   • حُذف من جانب وتغيّر بالآخر ← يبقى المتغيّر (انحياز صريح لعدم الفقدان)
// بلا أساس (أول دمج): اتحاد كامل — لا يُحذف أي سجل من أي جانب.
const cloneSafe = (v) => { try { return structuredClone(v); } catch { return JSON.parse(JSON.stringify(v)); } };
const LEDGER_KEYS = ['sales', 'purchases', 'expenses', 'movements', 'cashPayments', 'heldBills', 'shifts', 'auditLog'];
const recTs = (r) => {
  if (!r || typeof r !== 'object') return 0;
  for (const k of ['updatedAt', 'modifiedAt', 'ts', 'createdAt', 'openedAt', 'date']) {
    const t = Date.parse(r[k] || '');
    if (Number.isFinite(t)) return t;
  }
  return 0;
};
const sameRec = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);


const isPlainObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
// دمج حقلي ثلاثي عند تعارض نفس السجل من الطرفين: كلٌّ يكسب الحقول التي غيّرها وحده عن الأساس،
// والحقل الذي تغيّر من الطرفين يفوز فيه صاحب أحدث طابع زمني. الكائنات البسيطة تُدمج بمستوى فرعي ثانٍ،
// والمصفوفات (items) ذرّية حفاظاً على اتساق الفواتير. هذا يمنع فقدان تعديلات لم يلمسها الطرف الآخر.
const mergeRecFields = (b, r, l, winner) => {
  const out = { ...r };
  const keys = new Set([...Object.keys(r || {}), ...Object.keys(l || {}), ...Object.keys(b || {})]);
  for (const k of keys) {
    const bk = b ? b[k] : undefined, rk = r ? r[k] : undefined, lk = l ? l[k] : undefined;
    if (sameRec(rk, lk)) { out[k] = cloneSafe(lk); continue; }
    if (b && sameRec(lk, bk)) { out[k] = cloneSafe(rk); continue; }
    if (b && sameRec(rk, bk)) { out[k] = cloneSafe(lk); continue; }
    if (isPlainObj(rk) && isPlainObj(lk) && isPlainObj(bk)) {
      const sub = { ...rk };
      for (const sk of new Set([...Object.keys(rk), ...Object.keys(lk), ...Object.keys(bk)])) {
        const sb = bk[sk], sr = rk[sk], sl = lk[sk];
        sub[sk] = sameRec(sr, sl) ? cloneSafe(sl) : (sameRec(sl, sb) ? cloneSafe(sr) : (sameRec(sr, sb) ? cloneSafe(sl) : cloneSafe(winner === 'r' ? sr : sl)));
        if (sub[sk] === undefined) delete sub[sk];
      }
      out[k] = sub;
    } else out[k] = cloneSafe(winner === 'r' ? rk : lk);
    if (out[k] === undefined) delete out[k];
  }
  return out;
};

export const mergeDBs3 = (baseDb, remoteDb, localDb) => {
  const base = baseDb && typeof baseDb === 'object' ? normalizeDB(cloneSafe(baseDb)) : null;
  const remote = normalizeDB(cloneSafe(remoteDb && typeof remoteDb === 'object' ? remoteDb : {}));
  const local = normalizeDB(cloneSafe(localDb && typeof localDb === 'object' ? localDb : {}));
  const byId = (arr) => { const m = new Map(); (arr || []).forEach((x) => { if (x && x.id) m.set(x.id, x); }); return m; };
  const merged = cloneSafe(remote);
  for (const k of ARRAY_KEYS) {
    const bm = base ? byId(base[k]) : null;
    const rm = byId(remote[k]);
    const lm = byId(local[k]);
    const ids = new Set([...rm.keys(), ...lm.keys(), ...(bm ? bm.keys() : [])]);
    const out = [];
    for (const id of ids) {
      const b = bm ? bm.get(id) : undefined;
      const r = rm.get(id);
      const l = lm.get(id);
      let pick;
      if (r !== undefined && l !== undefined) {
        if (sameRec(r, l)) pick = r;
        else if (b !== undefined && sameRec(l, b)) pick = r;
        else if (b !== undefined && sameRec(r, b)) pick = l;
        else {
          const tr = recTs(r), tl = recTs(l);
          // تعارض حقيقي على نفس السجل: دمج حقلي بأساس ثلاثي (لا فقدان لتعديلات الطرف الآخر)، وبدونه حسم بالطابع الزمني
          pick = b !== undefined ? mergeRecFields(b, r, l, tr > tl ? 'r' : 'l') : (tr !== tl ? (tr > tl ? r : l) : l);
        }
      } else if (r !== undefined || l !== undefined) {
        const only = r !== undefined ? r : l;
        if (b !== undefined && sameRec(only, b)) pick = undefined; // حُذف من جانب وبقي دون تغيير ← حذف مقصود
        else pick = only;
      }
      if (pick !== undefined) out.push(cloneSafe(pick));
    }
    merged[k] = out;
  }
  for (const k of ['sales', 'purchases', 'expenses', 'movements', 'cashPayments']) {
    if (Array.isArray(merged[k])) merged[k].sort((a, b) => String(a?.date || '').localeCompare(String(b?.date || '')));
  }
  // الحضور: دمج مفتاح-مفتاح بنفس قواعد الأساس
  {
    const ba = base ? base.attendance : {};
    const ra = remote.attendance || {};
    const la = local.attendance || {};
    const att = {};
    for (const key of new Set([...Object.keys(ra), ...Object.keys(la), ...Object.keys(ba)])) {
      const b = ba[key], r = ra[key], l = la[key];
      if (r !== undefined && l !== undefined) att[key] = sameRec(r, l) ? r : (b !== undefined && sameRec(l, b) ? r : (b !== undefined && sameRec(r, b) ? l : l));
      else if (r !== undefined || l !== undefined) {
        const only = r !== undefined ? r : l;
        if (!(b !== undefined && sameRec(only, b))) att[key] = only;
      }
    }
    merged.attendance = att;
  }
  // الإعدادات: مفتاحاً مفتاحاً — والفترات المقفلة وشهور الضريبة والتسويات تُدمج بالاتحاد فلا تُفقد أبداً
  {
    const bs = base ? base.settings : {};
    const rs = remote.settings || {};
    const ls = local.settings || {};
    const st = { ...rs };
    for (const key of Object.keys(ls)) {
      const b = bs[key], r = rs[key], l = ls[key];
      if (sameRec(r, l)) st[key] = l;
      else if (b !== undefined && sameRec(l, b)) st[key] = r;
      else if (b !== undefined && sameRec(r, b)) st[key] = l;
      else if (key === 'closedPeriods') {
        const byMonth = new Map();
        [...(Array.isArray(r) ? r : []), ...(Array.isArray(l) ? l : [])].forEach((pp) => { const m = typeof pp === 'string' ? pp : pp?.month; if (m) byMonth.set(m, pp); });
        st[key] = [...byMonth.values()];
      } else if (key === 'vatFiledMonths') {
        st[key] = [...new Set([...(Array.isArray(r) ? r : []), ...(Array.isArray(l) ? l : [])])];
      } else if (key === 'bankSettlements' && r && l && typeof r === 'object' && typeof l === 'object') {
        const out = { ...r };
        for (const d of Object.keys(l)) {
          const bb = bs[key] ? bs[key][d] : undefined;
          out[d] = (bb !== undefined && sameRec(l[d], bb) && r[d] !== undefined) ? r[d] : l[d];
        }
        st[key] = out;
      } else st[key] = l;
    }
    merged.settings = st;
  }
  // حراس التسلسل: لا تراجع أبداً في ترقيم الفواتير وأوامر الشراء
  let maxInv = 0, maxPo = 0;
  (merged.sales || []).forEach((s) => { const m = /^INV-(\d+)/.exec(s.invoiceNo || ''); if (m) maxInv = Math.max(maxInv, Number(m[1])); });
  (merged.purchases || []).forEach((pp) => { const m = /^PO-(\d+)/.exec(pp.poNo || ''); if (m) maxPo = Math.max(maxPo, Number(m[1])); });
  merged.settings.invoiceSeq = Math.max(n2(remote.settings.invoiceSeq), n2(local.settings.invoiceSeq), maxInv + 1);
  merged.settings.purchaseSeq = Math.max(n2(remote.settings.purchaseSeq), n2(local.settings.purchaseSeq), maxPo + 1);
  return merged;
};

export const mergeDBs = (remoteDb, localDb) => mergeDBs3(null, remoteDb, localDb);
