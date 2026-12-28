// Fresh installs start completely empty — no demo catalog, customers or
// history. The owner adds their real data from the app screens.
// Existing installs from <= 1.0.1 carry demo records seeded earlier; those
// are removed ONCE by purgeDemoData() (see App loadDB), surgically by the
// known demo IDs so anything the user added themselves is preserved.

export const seedDB = () => ({
  settings: {
    storeName: 'جنة ماركت', owner: '', phone: '', address: '', taxId: '',
    taxRate: 14, taxIncluded: true, currency: 'ج.م',
    receiptMsg: 'شكراً لتسوقكم في جنة ماركت 🌿 نراكم قريباً!',
    invoiceSeq: 1, purchaseSeq: 1, openingBalance: 0,
    pointsPer100: 1, pointValue: 1, demoPurged: true,
  },
  categories: [], products: [], suppliers: [], customers: [], employees: [],
  coupons: [], sales: [], purchases: [], expenses: [], movements: [],
  cashPayments: [], attendance: {}, heldBills: [],
});

/* ---- One-time purge of the pre-1.0.2 demo dataset (by known seed IDs) ---- */
const DEMO = {
  products: new Set(['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8', 'p9', 'p10', 'p11', 'p12', 'p13', 'p14', 'p15', 'p16', 'p17', 'p18', 'p19', 'p20', 'p21', 'p22', 'p23', 'p24', 'p25', 'p26', 'p27', 'p28']),
  categories: new Set(['cat-dairy', 'cat-grocery', 'cat-oil', 'cat-drinks', 'cat-sweets', 'cat-clean', 'cat-care', 'cat-fresh', 'cat-meat', 'cat-bakery']),
  suppliers: new Set(['sup-juhayna', 'sup-savola', 'sup-united', 'sup-beity', 'sup-local']),
  customers: new Set(['cus-1', 'cus-2', 'cus-3', 'cus-4']),
  employees: new Set(['emp-1', 'emp-2', 'emp-3', 'emp-4', 'emp-5']),
  coupons: new Set(['cpn-1', 'cpn-2', 'cpn-3']),
  purchases: new Set(['po-seed-1', 'po-seed-2', 'po-seed-3']),
  expenses: [['كهرباء ومياه', 650], ['بنزين توصيل', 220], ['صيانة ثلاجة عرض', 900], ['أكياس تغليف وطباعة باركود', 380]],
  // Seed sales were generated as INV-1042 .. INV-1136 (95 invoices).
  salesFrom: 1042, salesTo: 1136,
};

export const purgeDemoData = (db) => {
  db.products = db.products.filter((p) => !DEMO.products.has(p.id));
  db.categories = db.categories.filter((c) => !DEMO.categories.has(c.id));
  db.products.forEach((p) => {
    if (DEMO.categories.has(p.categoryId)) p.categoryId = '';
    if (DEMO.suppliers.has(p.supplierId)) p.supplierId = '';
  });
  db.suppliers = db.suppliers.filter((s) => !DEMO.suppliers.has(s.id));
  db.customers = db.customers.filter((c) => !DEMO.customers.has(c.id));
  db.employees = db.employees.filter((e) => !DEMO.employees.has(e.id));
  db.coupons = db.coupons.filter((c) => !DEMO.coupons.has(c.id));
  db.purchases = db.purchases.filter((p) => !DEMO.purchases.has(p.id));
  db.sales = db.sales.filter((s) => {
    const m = /^INV-(\d+)$/.exec(s.invoiceNo || '');
    const n = m ? Number(m[1]) : NaN;
    return !(n >= DEMO.salesFrom && n <= DEMO.salesTo);
  });
  db.expenses = db.expenses.filter((e) => !DEMO.expenses.some(([t, a]) => e.title === t && Number(e.amount) === a));
  db.movements = db.movements.filter((m) => !DEMO.products.has(m.productId));
  return db;
};

export const EXISTING_KEY = 'jannah-market-db-v1';

const ARRAY_KEYS = ['categories', 'products', 'suppliers', 'customers', 'employees', 'coupons', 'sales', 'purchases', 'expenses', 'movements', 'cashPayments', 'heldBills'];
const SETTING_DEFAULTS = {
  storeName: 'جنة ماركت', owner: '', phone: '', address: '', taxId: '',
  taxRate: 14, taxIncluded: true, currency: 'ج.م',
  receiptMsg: 'شكراً لتسوقكم في جنة ماركت 🌿 نراكم قريباً!',
  invoiceSeq: 1, purchaseSeq: 1, openingBalance: 0, pointsPer100: 1, pointValue: 1,
  demoPurged: false,
};
const n2 = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/**
 * Merge any stored/imported payload onto safe defaults so old backups or
 * partially-corrupt data can never crash the views (missing arrays, string
 * numbers, missing items...). Also guarantees invoice/purchase sequences are
 * ahead of every existing number, preventing duplicate invoice numbers.
 */
export const normalizeDB = (raw) => {
  const src = raw && typeof raw === 'object' ? raw : {};
  const db = { settings: { ...SETTING_DEFAULTS, ...(src.settings && typeof src.settings === 'object' ? src.settings : {}) }, attendance: {} };
  for (const k of ARRAY_KEYS) db[k] = Array.isArray(src[k]) ? src[k] : [];
  if (src.attendance && typeof src.attendance === 'object' && !Array.isArray(src.attendance)) db.attendance = src.attendance;

  db.products = db.products.map((p) => ({
    ...p,
    name: String(p?.name ?? 'بدون اسم'),
    barcode: p?.barcode != null ? String(p.barcode) : '',
    sku: p?.sku != null ? String(p.sku) : '',
    stock: n2(p?.stock), cost: n2(p?.cost), price: n2(p?.price),
    wholesale: n2(p?.wholesale), minStock: n2(p?.minStock),
  }));
  db.sales = db.sales.map((s) => ({
    ...s,
    invoiceNo: String(s?.invoiceNo ?? ''),
    date: String(s?.date ?? ''),
    items: (Array.isArray(s?.items) ? s.items : []).map((it) => ({
      ...it, qty: n2(it?.qty), price: n2(it?.price), cost: n2(it?.cost), returnedQty: n2(it?.returnedQty),
    })),
    subtotal: n2(s?.subtotal), discount: n2(s?.discount), tax: n2(s?.tax), total: n2(s?.total), profit: n2(s?.profit),
  }));
  db.purchases = db.purchases.map((p) => ({
    ...p,
    poNo: String(p?.poNo ?? ''),
    date: String(p?.date ?? ''),
    paid: n2(p?.paid), total: n2(p?.total),
    items: (Array.isArray(p?.items) ? p.items : []).map((it) => ({
      ...it, qty: n2(it?.qty), cost: n2(it?.cost), returnedQty: n2(it?.returnedQty),
    })),
  }));
  db.expenses = db.expenses.map((e) => ({ ...e, amount: n2(e?.amount), date: String(e?.date ?? '') }));
  db.cashPayments = db.cashPayments.map((p) => ({ ...p, amount: n2(p?.amount), date: String(p?.date ?? '') }));
  db.customers = db.customers.map((c) => ({ ...c, balance: n2(c?.balance), creditLimit: n2(c?.creditLimit), points: n2(c?.points), lifetime: n2(c?.lifetime) }));
  db.suppliers = db.suppliers.map((s) => ({ ...s, balance: n2(s?.balance) }));
  db.heldBills = db.heldBills.map((h) => ({ ...h, cart: Array.isArray(h?.cart) ? h.cart : [] }));

  // Sequences must stay ahead of all existing document numbers.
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
