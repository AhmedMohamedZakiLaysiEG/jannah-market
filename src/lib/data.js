import { uid, todayStr, addDays } from './utils.js';

const C = {
  dairy: 'cat-dairy', grocery: 'cat-grocery', oil: 'cat-oil', drinks: 'cat-drinks',
  sweets: 'cat-sweets', clean: 'cat-clean', care: 'cat-care', fresh: 'cat-fresh',
  meat: 'cat-meat', bakery: 'cat-bakery',
};

export const seedDB = () => {
  const today = todayStr();
  const categories = [
    { id: C.dairy, name: 'ألبان وأجبان', icon: '🥛', color: '#0284c7' },
    { id: C.grocery, name: 'بقوليات وأرز وسكر', icon: '🍚', color: '#b45309' },
    { id: C.oil, name: 'زيوت وسمن', icon: '🫒', color: '#65a30d' },
    { id: C.drinks, name: 'مشروبات وعصائر', icon: '🥤', color: '#dc2626' },
    { id: C.sweets, name: 'حلويات وتسالي', icon: '🍬', color: '#db2777' },
    { id: C.clean, name: 'منظفات ومبيدات', icon: '🧹', color: '#7c3aed' },
    { id: C.care, name: 'عناية شخصية', icon: '🧴', color: '#0d9488' },
    { id: C.fresh, name: 'خضروات وفواكه', icon: '🥦', color: '#16a34a' },
    { id: C.meat, name: 'لحوم ودواجن ومجمدات', icon: '🥩', color: '#991b1b' },
    { id: C.bakery, name: 'مخبوزات', icon: '🥖', color: '#d97706' },
  ];

  const suppliers = [
    { id: 'sup-juhayna', name: 'جهينة', company: 'شركة جهينة للصناعات الغذائية', phone: '01012345678', email: 'sales@juhayna.com', address: 'القاهرة — المنطقة الصناعية', balance: 2752, active: true },
    { id: 'sup-savola', name: 'صافولا عافية', company: 'عافية للزيوت', phone: '01023456789', email: '', address: 'الإسكندرية', balance: 4080, active: true },
    { id: 'sup-united', name: 'المتحدة للتجارة', company: 'المتحدة لتوزيع المواد الغذائية', phone: '01034567890', email: 'orders@united-eg.com', address: 'الفيوم', balance: 0, active: true },
    { id: 'sup-beity', name: 'بيتي', company: 'البيتي للتجارة', phone: '01045678901', email: '', address: 'الجيزة', balance: 0, active: true },
    { id: 'sup-local', name: 'سوق الجملة المحلي', company: 'موزع محلي — الواسطى', phone: '01056789012', email: '', address: 'الواسطى، الفيوم', balance: 0, active: true },
  ];

  const P = (o) => ({
    active: true, wholesale: 0, minStock: 5, expiry: '', supplierId: 'sup-united', brand: '', ...o,
  });
  const products = [
    P({ id: 'p1', name: 'لبن جهينة كامل الدسم ١ لتر', barcode: '6221065123456', sku: 'MLK-001', categoryId: C.dairy, brand: 'جهينة', unit: 'لتر', cost: 36, price: 42, wholesale: 39.5, stock: 48, minStock: 12, expiry: addDays(today, 9), supplierId: 'sup-juhayna', icon: '🥛' }),
    P({ id: 'p2', name: 'جبنة قريش فلاحي ٥٠٠ جم', barcode: '6221065123457', sku: 'CHS-002', categoryId: C.dairy, brand: 'بيتي', unit: 'علبة', cost: 44, price: 52, wholesale: 49, stock: 18, minStock: 6, expiry: addDays(today, 12), supplierId: 'sup-beity', icon: '🧀' }),
    P({ id: 'p3', name: 'زبادي جهينة ١٧٠ جم', barcode: '6221065123458', sku: 'YGT-003', categoryId: C.dairy, brand: 'جهينة', unit: 'علبة', cost: 8.5, price: 11, stock: 60, minStock: 20, expiry: addDays(today, 6), supplierId: 'sup-juhayna', icon: '🍦' }),
    P({ id: 'p4', name: 'أرز مصري فاخر ١ كجم', barcode: '6222000112233', sku: 'RIC-001', categoryId: C.grocery, brand: 'الضحى', unit: 'كيس', cost: 32, price: 38, wholesale: 35.5, stock: 120, minStock: 20, icon: '🍚' }),
    P({ id: 'p5', name: 'سكر أبيض نقي ١ كجم', barcode: '6222000112234', sku: 'SUG-001', categoryId: C.grocery, brand: 'الضحى', unit: 'كيس', cost: 29, price: 34.5, stock: 95, minStock: 20, icon: '🍬' }),
    P({ id: 'p6', name: 'عدس أصفر ٥٠٠ جم', barcode: '6222000112235', sku: 'LEN-001', categoryId: C.grocery, unit: 'كيس', cost: 26, price: 31, stock: 4, minStock: 10, icon: '🫘' }),
    P({ id: 'p7', name: 'مكرونة قلم ٣٥٠ جم', barcode: '6222000112236', sku: 'PAS-001', categoryId: C.grocery, brand: 'الملكة', unit: 'علبة', cost: 15, price: 18.5, stock: 70, minStock: 12, expiry: addDays(today, 210), icon: '🍝' }),
    P({ id: 'p8', name: 'زيت قلية عافية ٨٠٠ مل', barcode: '6223000456789', sku: 'OIL-001', categoryId: C.oil, brand: 'عافية', unit: 'زجاجة', cost: 68, price: 79, wholesale: 74, stock: 36, minStock: 10, supplierId: 'sup-savola', expiry: addDays(today, 300), icon: '🫒' }),
    P({ id: 'p9', name: 'سمن بلدي فاخر ٧٠٠ جم', barcode: '6223000456790', sku: 'GHE-001', categoryId: C.oil, unit: 'علبة', cost: 155, price: 180, stock: 9, minStock: 4, expiry: addDays(today, 18), icon: '🧈' }),
    P({ id: 'p10', name: 'كوكاكولا ٣٣٠ مل كانز', barcode: '5449000000996', sku: 'DRK-001', categoryId: C.drinks, brand: 'كوكاكولا', unit: 'كانز', cost: 11, price: 14, wholesale: 12.5, stock: 144, minStock: 24, supplierId: 'sup-united', icon: '🥤' }),
    P({ id: 'p11', name: 'عصير جهينة مانجو ١ لتر', barcode: '6221065123999', sku: 'DRK-002', categoryId: C.drinks, brand: 'جهينة', unit: 'علبة', cost: 24, price: 29, stock: 30, minStock: 10, expiry: addDays(today, 45), supplierId: 'sup-juhayna', icon: '🧃' }),
    P({ id: 'p12', name: 'شاي العروسة ٤٠ فتلة', barcode: '6224000789012', sku: 'TEA-001', categoryId: C.drinks, brand: 'العروسة', unit: 'علبة', cost: 38, price: 45, stock: 25, minStock: 8, expiry: addDays(today, 180), icon: '🍵' }),
    P({ id: 'p13', name: 'بن محوج مطحون ٢٥٠ جم', barcode: '6224000789013', sku: 'COF-001', categoryId: C.drinks, unit: 'كيس', cost: 72, price: 85, stock: 14, minStock: 5, icon: '☕' }),
    P({ id: 'p14', name: 'شوكولاتة جلاكسي ٤٥ جم', barcode: '6225000111001', sku: 'CHC-001', categoryId: C.sweets, unit: 'قطعة', cost: 22, price: 26, stock: 40, minStock: 10, expiry: addDays(today, 90), icon: '🍫' }),
    P({ id: 'p15', name: 'شيبسي ملح ٩٠ جم', barcode: '6225000111002', sku: 'SNK-001', categoryId: C.sweets, brand: 'شيبسي', unit: 'كيس', cost: 8, price: 10, stock: 80, minStock: 20, expiry: addDays(today, 25), icon: '🥔' }),
    P({ id: 'p16', name: 'مسحوق غسيل بريل ١٫١ كجم', barcode: '6226000333444', sku: 'DET-001', categoryId: C.clean, brand: 'بريل', unit: 'كيس', cost: 58, price: 69, stock: 22, minStock: 6, icon: '🧺' }),
    P({ id: 'p17', name: 'صابون ديتول ١٢٥ جم', barcode: '6226000333445', sku: 'SOP-001', categoryId: C.clean, brand: 'ديتول', unit: 'قطعة', cost: 18, price: 22, stock: 35, minStock: 8, icon: '🧼' }),
    P({ id: 'p18', name: 'شامبو كلير ٤٠٠ مل', barcode: '6227000555666', sku: 'SHM-001', categoryId: C.care, brand: 'كلير', unit: 'زجاجة', cost: 85, price: 99, stock: 12, minStock: 5, expiry: addDays(today, 400), icon: '🧴' }),
    P({ id: 'p19', name: 'معجون أسنان كولجيت كبير', barcode: '6227000555667', sku: 'TPT-001', categoryId: C.care, brand: 'كولجيت', unit: 'علبة', cost: 34, price: 41, stock: 28, minStock: 8, icon: '🪥' }),
    P({ id: 'p20', name: 'طماطم بلدي (بالكيلو)', barcode: '2000001', sku: 'VEG-001', categoryId: C.fresh, unit: 'كجم', cost: 12, price: 17, stock: 45, minStock: 10, expiry: addDays(today, 3), supplierId: 'sup-local', icon: '🍅' }),
    P({ id: 'p21', name: 'بطاطس تحمير (بالكيلو)', barcode: '2000002', sku: 'VEG-002', categoryId: C.fresh, unit: 'كجم', cost: 9, price: 13.5, stock: 3, minStock: 15, expiry: addDays(today, 7), supplierId: 'sup-local', icon: '🥔' }),
    P({ id: 'p22', name: 'ليمون بلدي (بالكيلو)', barcode: '2000003', sku: 'FRU-001', categoryId: C.fresh, unit: 'كجم', cost: 28, price: 38, stock: 20, minStock: 5, expiry: addDays(today, 10), supplierId: 'sup-local', icon: '🍋' }),
    P({ id: 'p23', name: 'فراخ بلدي مبردة (بالكيلو)', barcode: '3000001', sku: 'MEA-001', categoryId: C.meat, unit: 'كجم', cost: 118, price: 139, stock: 16, minStock: 5, expiry: addDays(today, 2), supplierId: 'sup-local', icon: '🍗' }),
    P({ id: 'p24', name: 'لحمة بقري بلدي (بالكيلو)', barcode: '3000002', sku: 'MEA-002', categoryId: C.meat, unit: 'كجم', cost: 320, price: 375, stock: 8, minStock: 3, expiry: addDays(today, 1), supplierId: 'sup-local', icon: '🥩' }),
    P({ id: 'p25', name: 'عيش بلدي (ربطة ٥ أرغفة)', barcode: '4000001', sku: 'BRD-001', categoryId: C.bakery, unit: 'ربطة', cost: 6, price: 8, stock: 50, minStock: 15, expiry: addDays(today, 1), supplierId: 'sup-local', icon: '🫓' }),
    P({ id: 'p26', name: 'بيض بلدي (طبق ٣٠ بيضة)', barcode: '6221065765432', sku: 'EGG-001', categoryId: C.dairy, unit: 'طبق', cost: 135, price: 155, stock: 11, minStock: 4, expiry: addDays(today, 14), supplierId: 'sup-local', icon: '🥚' }),
    P({ id: 'p27', name: 'دقيق أبيض فاخر ١ كجم', barcode: '6222000112999', sku: 'FLR-001', categoryId: C.grocery, unit: 'كيس', cost: 21, price: 25.5, stock: 0, minStock: 15, icon: '🌾' }),
    P({ id: 'p28', name: 'عسل نحل طبيعي ٥٠٠ جم', barcode: '6228000777888', sku: 'HNY-001', categoryId: C.grocery, unit: 'برطمان', cost: 95, price: 115, stock: 7, minStock: 3, expiry: addDays(today, -2), icon: '🍯' }),
  ];

  const customers = [
    { id: 'cus-1', name: 'أم يوسف', phone: '01223456789', address: 'شارع الجمهورية، الواسطى', balance: 340, points: 128, lifetime: 12480, creditLimit: 1000, active: true, lastPurchase: addDays(today, -1), notes: 'عميلة دائمة — توصيل للمنزل' },
    { id: 'cus-2', name: 'مطعم أبو العز', phone: '01098765432', address: 'الميدان الرئيسي', balance: 2650, points: 640, lifetime: 58200, creditLimit: 5000, active: true, lastPurchase: today, notes: 'جملة — حساب شهري' },
    { id: 'cus-3', name: 'الحاج محمود السيد', phone: '01111222333', address: 'قرية منشأة ربيع', balance: 0, points: 42, lifetime: 4310, creditLimit: 500, active: true, lastPurchase: addDays(today, -3), notes: '' },
    { id: 'cus-4', name: 'سارة عبد الرحمن', phone: '01555666777', address: 'حي السلام', balance: 85, points: 17, lifetime: 1965, creditLimit: 300, active: true, lastPurchase: addDays(today, -2), notes: '' },
  ];

  const employees = [
    { id: 'emp-1', name: 'أحمد الشريف', role: 'مدير', phone: '01012340001', salary: 8000, shift: 'صباحي', active: true, hireDate: '2023-01-15', pin: '1234' },
    { id: 'emp-2', name: 'سارة محمد', role: 'كاشير', phone: '01012340002', salary: 4500, shift: 'صباحي', active: true, hireDate: '2024-03-01', pin: '2222' },
    { id: 'emp-3', name: 'كريم علي', role: 'كاشير', phone: '01012340003', salary: 4500, shift: 'مسائي', active: true, hireDate: '2024-06-10', pin: '3333' },
    { id: 'emp-4', name: 'يوسف حسن', role: 'أمين مخزن', phone: '01012340004', salary: 5000, shift: 'صباحي', active: true, hireDate: '2023-09-01', pin: '4444' },
    { id: 'emp-5', name: 'عمر فاروق', role: 'عامل توصيل', phone: '01012340005', salary: 3800, shift: 'مسائي', active: false, hireDate: '2025-02-01', pin: '' },
  ];

  const coupons = [
    { id: 'cpn-1', code: 'WELCOME10', desc: 'خصم ١٠٪ للعملاء الجدد', type: 'percent', value: 10, start: addDays(today, -7), end: addDays(today, 60), active: true },
    { id: 'cpn-2', code: 'JANNA20', desc: 'خصم ثابت ٢٠ ج.م', type: 'fixed', value: 20, start: addDays(today, -3), end: addDays(today, 30), active: true },
    { id: 'cpn-3', code: 'OLD50', desc: 'عرض منتهي للتجربة', type: 'percent', value: 50, start: addDays(today, -60), end: addDays(today, -30), active: true },
  ];

  // deterministic pseudo-random for demo history
  let s = 42;
  const rnd = () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  const sales = [];
  let invSeq = 1042;
  for (let d = 6; d >= 0; d--) {
    const day = addDays(today, -d);
    const count = d === 0 ? 9 : 12 + Math.floor(rnd() * 8);
    for (let i = 0; i < count; i++) {
      const items = [];
      const nItems = 1 + Math.floor(rnd() * 4);
      let subtotal = 0, cogs = 0;
      for (let j = 0; j < nItems; j++) {
        const p = pick(products.filter((x) => x.stock > 0));
        const qty = p.unit === 'كجم' ? Math.round((0.5 + rnd() * 2) * 2) / 2 : 1 + Math.floor(rnd() * 3);
        items.push({ productId: p.id, name: p.name, barcode: p.barcode, unit: p.unit, qty, price: p.price, cost: p.cost, returnedQty: 0 });
        subtotal += qty * p.price; cogs += qty * p.cost;
      }
      const tax = Math.round((subtotal * 14 / 114) * 100) / 100;
      // Prices are tax-included: profit = net revenue (ex-VAT) - COGS (matches POS).
      const profit = Math.round((subtotal - tax - cogs) * 100) / 100;
      sales.push({
        id: uid('sale'), invoiceNo: `INV-${invSeq++}`, date: `${day}T${String(9 + Math.floor(rnd() * 12)).padStart(2, '0')}:${String(Math.floor(rnd() * 60)).padStart(2, '0')}:00`,
        items, subtotal, discount: 0, couponCode: '', tax, total: subtotal, profit,
        payment: pick(['نقدي', 'نقدي', 'نقدي', 'بطاقة', 'محفظة إلكترونية']), tendered: 0, change: 0,
        customerId: rnd() > 0.7 ? pick(customers).id : '', cashierId: pick(['emp-2', 'emp-3']),
        status: 'مكتملة', pointsEarned: Math.floor(subtotal / 100), type: 'sale',
      });
    }
  }

  const purchases = [
    { id: 'po-seed-1', poNo: 'PO-301', date: addDays(today, -2), supplierId: 'sup-juhayna', status: 'مستلم', paid: 2000, items: [{ productId: 'p1', name: 'لبن جهينة كامل الدسم ١ لتر', qty: 100, cost: 36, returnedQty: 0 }, { productId: 'p11', name: 'عصير جهينة مانجو ١ لتر', qty: 48, cost: 24, returnedQty: 0 }], total: 4752, notes: 'توريد أسبوعي — سُدد جزء منه' },
    { id: 'po-seed-2', poNo: 'PO-302', date: addDays(today, -1), supplierId: 'sup-savola', status: 'مستلم', paid: 0, items: [{ productId: 'p8', name: 'زيت قلية عافية ٨٠٠ مل', qty: 60, cost: 68, returnedQty: 0 }], total: 4080, notes: '' },
    { id: 'po-seed-3', poNo: 'PO-303', date: today, supplierId: 'sup-local', status: 'قيد الانتظار', paid: 0, items: [{ productId: 'p4', name: 'أرز مصري فاخر ١ كجم', qty: 100, cost: 32, returnedQty: 0 }, { productId: 'p27', name: 'دقيق أبيض فاخر ١ كجم', qty: 80, cost: 21, returnedQty: 0 }], total: 4880, notes: 'بانتظار التوصيل غداً' },
  ];

  const expenses = [
    { id: uid('exp'), date: today, title: 'كهرباء ومياه', category: 'مرافق (كهرباء/مياه)', amount: 650, method: 'من الخزنة', notes: '' },
    { id: uid('exp'), date: addDays(today, -1), title: 'بنزين توصيل', category: 'توصيل وبنزين', amount: 220, method: 'من الخزنة', notes: 'طلبات منازل' },
    { id: uid('exp'), date: addDays(today, -3), title: 'صيانة ثلاجة عرض', category: 'صيانة', amount: 900, method: 'من الخزنة', notes: '' },
    { id: uid('exp'), date: addDays(today, -5), title: 'أكياس تغليف وطباعة باركود', category: 'تشغيل وخامات', amount: 380, method: 'من الخزنة', notes: '' },
  ];

  const movements = [
    { id: uid('mov'), date: addDays(today, -2) + 'T10:00:00', productId: 'p1', productName: 'لبن جهينة كامل الدسم ١ لتر', type: 'IN', qty: 100, reason: 'استلام PO-301', balanceAfter: 96 },
    { id: uid('mov'), date: addDays(today, -1) + 'T09:30:00', productId: 'p8', productName: 'زيت قلية عافية ٨٠٠ مل', type: 'IN', qty: 60, reason: 'استلام PO-302', balanceAfter: 60 },
    { id: uid('mov'), date: addDays(today, -1) + 'T18:00:00', productId: 'p28', productName: 'عسل نحل طبيعي ٥٠٠ جم', type: 'ADJUST', qty: -2, reason: 'هالك — انتهاء صلاحية', balanceAfter: 7 },
    { id: uid('mov'), date: today + 'T11:00:00', productId: 'p20', productName: 'طماطم بلدي (بالكيلو)', type: 'OUT', qty: -5, reason: 'بيع INV-أخيرة', balanceAfter: 45 },
  ];

  return {
    settings: {
      storeName: 'جنة ماركت', owner: 'إدارة جنة ماركت', phone: '01012345678',
      address: 'الفيوم — الواسطى، شارع الجمهورية', taxId: '123-456-789', taxRate: 14, taxIncluded: true,
      currency: 'ج.م', receiptMsg: 'شكراً لتسوقكم في جنة ماركت 🌿 نراكم قريباً!',
      invoiceSeq: invSeq, purchaseSeq: 304, openingBalance: 5000,
      pointsPer100: 1, pointValue: 1, lowStockDaysNote: '',
    },
    categories, products, suppliers, customers, employees, coupons,
    sales, purchases, expenses, movements,
    cashPayments: [], // دفعات للعملاء/الموردين {id,date,partyType,partyId,amount,method,notes}
  };
};

export const EXISTING_KEY = 'jannah-market-db-v1';

const ARRAY_KEYS = ['categories', 'products', 'suppliers', 'customers', 'employees', 'coupons', 'sales', 'purchases', 'expenses', 'movements', 'cashPayments', 'heldBills'];
const SETTING_DEFAULTS = {
  storeName: 'جنة ماركت', owner: '', phone: '', address: '', taxId: '',
  taxRate: 14, taxIncluded: true, currency: 'ج.م',
  receiptMsg: 'شكراً لتسوقكم في جنة ماركت 🌿 نراكم قريباً!',
  invoiceSeq: 1, purchaseSeq: 1, openingBalance: 0, pointsPer100: 1, pointValue: 1,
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
