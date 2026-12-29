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
  poApprovalThreshold: 0, vatFiledMonths: [], bankSettlements: {}, rolePermissions: null, closedPeriods: [],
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
    items: (Array.isArray(s?.items) ? s.items : []).map((it) => ({
      ...cleanRecord(it), qty: n2(it?.qty), price: n2(it?.price), cost: n2(it?.cost), returnedQty: n2(it?.returnedQty),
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

// ─── دمج آمن لقاعدتي بيانات (محلي + سحابة) عند المزامنة ───
// الدفاتر الإلحاقية (مبيعات/مشتريات/مصروفات/حركات/دفعات/فواتير معلّقة) تُدمج
// بالاتحاد حسب المعرّف فلا يُفقد أي قيد أُدخل على أي جهاز. بقية الجداول وسلاسل
// الترقيم تأتي من النسخة الحديثة (السحابة) مع ضمان عدم تراجع تسلسل الفواتير.
const cloneSafe = (v) => { try { return structuredClone(v); } catch { return JSON.parse(JSON.stringify(v)); } };
const LEDGER_KEYS = ['sales', 'purchases', 'expenses', 'movements', 'cashPayments', 'heldBills', 'shifts', 'auditLog'];

export const mergeDBs = (remoteDb, localDb) => {
  const merged = normalizeDB(cloneSafe(remoteDb && typeof remoteDb === 'object' ? remoteDb : {}));
  const local = normalizeDB(cloneSafe(localDb && typeof localDb === 'object' ? localDb : {}));
  for (const k of LEDGER_KEYS) {
    const seen = new Set((merged[k] || []).map((x) => x?.id).filter(Boolean));
    for (const item of local[k] || []) {
      if (item?.id && !seen.has(item.id)) { merged[k].push(item); seen.add(item.id); }
    }
  }
  for (const k of ['sales', 'purchases', 'expenses', 'movements', 'cashPayments']) {
    if (Array.isArray(merged[k])) merged[k].sort((a, b) => String(a?.date || '').localeCompare(String(b?.date || '')));
  }
  let maxInv = 0, maxPo = 0;
  (merged.sales || []).forEach((s) => { const m = /^INV-(\d+)/.exec(s.invoiceNo || ''); if (m) maxInv = Math.max(maxInv, Number(m[1])); });
  (merged.purchases || []).forEach((p) => { const m = /^PO-(\d+)/.exec(p.poNo || ''); if (m) maxPo = Math.max(maxPo, Number(m[1])); });
  merged.settings.invoiceSeq = Math.max(n2(merged.settings.invoiceSeq), n2(local.settings.invoiceSeq), maxInv + 1);
  merged.settings.purchaseSeq = Math.max(n2(merged.settings.purchaseSeq), n2(local.settings.purchaseSeq), maxPo + 1);
  return merged;
};
