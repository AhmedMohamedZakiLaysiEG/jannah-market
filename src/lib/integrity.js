// ─── فحص سلامة البيانات (قراءة فقط — لا يُعدّل أي شيء) ───
// يكشف التكرارات والمراجع اليتيمة وعدم اتساق الإجماليات ومشاكل الترقيم
// قبل أن تتحول إلى خسائر، وينتج تقريراً قابلاً للتنزيل والمشاركة.
const MAX_EXAMPLES = 8;

export function integrityCheck(db) {
  const d = db && typeof db === 'object' ? db : {};
  const arr = (k) => (Array.isArray(d[k]) ? d[k] : []);
  const products = arr('products'), sales = arr('sales'), purchases = arr('purchases');
  const customers = arr('customers'), suppliers = arr('suppliers'), employees = arr('employees');
  const categories = arr('categories'), movements = arr('movements');

  const issues = [];
  const byType = new Map();
  const add = (severity, type, label, example) => {
    let it = byType.get(type);
    if (!it) { it = { severity, type, label, count: 0, examples: [] }; byType.set(type, it); issues.push(it); }
    it.count++;
    if (example && it.examples.length < MAX_EXAMPLES && !it.examples.includes(example)) it.examples.push(example);
  };

  // ── تكرار المعرّفات والباركودات وأرقام المستندات ──
  const dupIds = (list, label) => {
    const seen = new Set(), dup = new Set();
    list.forEach((x) => { const id = x?.id; if (!id) return; if (seen.has(id)) dup.add(id); seen.add(id); });
    dup.forEach((id) => add('error', `dup-id-${label}`, `معرّف مكرر في ${label}`, id));
  };
  dupIds(products, 'الأصناف'); dupIds(sales, 'الفواتير'); dupIds(purchases, 'أوامر الشراء');
  dupIds(customers, 'العملاء'); dupIds(suppliers, 'الموردون'); dupIds(employees, 'الموظفون');
  dupIds(categories, 'التصنيفات'); dupIds(arr('expenses'), 'المصروفات'); dupIds(arr('movements'), 'حركات المخزون');
  dupIds(arr('cashPayments'), 'الدفعات'); dupIds(arr('coupons'), 'أكواد الخصم');

  const dupValues = (list, get, severity, type, label) => {
    const groups = new Map();
    list.forEach((x) => { const v = get(x); if (!v) return; if (!groups.has(v)) groups.set(v, []); groups.get(v).push(x); });
    groups.forEach((g, v) => { if (g.length > 1) add(severity, type, label, `${v} (${g.length}×)`); });
  };
  dupValues(products.filter((p) => p?.active !== false), (p) => String(p?.barcode || '').trim(), 'error', 'dup-barcode', 'باركود مكرر بين أصناف نشطة');
  dupValues(products, (p) => String(p?.sku || '').trim(), 'warn', 'dup-sku', 'كود داخلي (SKU) مكرر');
  dupValues(sales, (s) => s?.invoiceNo, 'error', 'dup-invoice', 'رقم فاتورة مكرر');
  dupValues(purchases, (p) => p?.poNo, 'error', 'dup-po', 'رقم أمر شراء مكرر');

  // ── قيم سالبة أو غير منطقية بالأصناف ──
  products.forEach((p) => {
    if (!p) return;
    if (Number(p.stock) < 0) add('error', 'neg-stock', 'مخزون سالب', p.name);
    if (Number(p.price) < 0) add('error', 'neg-price', 'سعر بيع سالب', p.name);
    if (Number(p.cost) < 0) add('error', 'neg-cost', 'سعر شراء سالب', p.name);
    if ((Number(p.price) || 0) === 0 && p.active !== false) add('warn', 'zero-price', 'صنف نشط بلا سعر بيع', p.name);
    else if ((Number(p.cost) || 0) === 0 && Number(p.price) > 0) add('warn', 'zero-cost', 'صنف بلا تكلفة مسجلة (الربح غير معروف بدقة)', p.name);
  });

  // ── اتساق إجماليات الفواتير وبنودها ──
  const settings = d.settings || {};
  sales.forEach((s) => {
    if (!s) return;
    (Array.isArray(s.items) ? s.items : []).forEach((it) => {
      if (!(Number(it?.qty) > 0)) add('error', 'bad-item-qty', 'بند فاتورة بكمية صفر/سالبة', `${s.invoiceNo}: ${it?.name || ''}`);
      if (Number(it?.price) < 0) add('error', 'neg-item-price', 'بند فاتورة بسعر سالب', `${s.invoiceNo}: ${it?.name || ''}`);
    });
    const itemsSum = (Array.isArray(s.items) ? s.items : []).reduce((a, it) => a + (Number(it?.qty) || 0) * (Number(it?.price) || 0), 0);
    if (Math.abs(itemsSum - (Number(s.subtotal) || 0)) > 0.05) add('warn', 'subtotal-mismatch', 'مجموع بنود فاتورة لا يطابق مجموعها الفرعي', s.invoiceNo);
    const included = s.taxIncluded !== undefined ? s.taxIncluded : settings.taxIncluded;
    const net = (Number(s.subtotal) || 0) - (Number(s.discount) || 0);
    const expectedTotal = included ? net : net + (Number(s.tax) || 0);
    if (Math.abs(expectedTotal - (Number(s.total) || 0)) > 0.05 && Number(s.total) > 0) add('warn', 'total-mismatch', 'إجمالي فاتورة لا يطابق (المجموع − الخصم ± الضريبة)', s.invoiceNo);
    if (!Array.isArray(s.items) || !s.items.length) add('warn', 'empty-sale', 'فاتورة بلا بنود', s.invoiceNo);
  });

  // ── مراجع يتيمة (بيانات مرتبطة بأشخاص/أصناف محذوفة) ──
  const custIds = new Set(customers.map((c) => c?.id).filter(Boolean));
  const empIds = new Set(employees.map((e) => e?.id).filter(Boolean));
  const prodIds = new Set(products.map((p) => p?.id).filter(Boolean));
  const supIds = new Set(suppliers.map((s) => s?.id).filter(Boolean));
  sales.forEach((s) => {
    if (s?.customerId && !custIds.has(s.customerId)) add('warn', 'orphan-sale-customer', 'فاتورة لعميل غير موجود حالياً', s.invoiceNo);
    if (s?.cashierId && !empIds.has(s.cashierId)) add('warn', 'orphan-sale-cashier', 'فاتورة لكاشير غير موجود حالياً', s.invoiceNo);
    (Array.isArray(s?.items) ? s.items : []).forEach((it) => {
      if (it?.productId && !prodIds.has(it.productId)) add('warn', 'orphan-sale-product', 'بند فاتورة لصنف محذوف من المخزون', `${s.invoiceNo}: ${it.name || ''}`);
    });
  });
  purchases.forEach((p) => {
    if (p?.supplierId && !supIds.has(p.supplierId)) add('warn', 'orphan-po-supplier', 'أمر شراء لمورد غير موجود حالياً', p?.poNo);
  });
  movements.forEach((m) => {
    if (m?.productId && !prodIds.has(m.productId)) add('warn', 'orphan-movement', 'حركة مخزون لصنف محذوف', m?.productName || m?.productId);
  });

  // ── أرصدة سالبة وصلاحية منتهية بمخزون ──
  customers.forEach((c) => { if (Number(c?.balance) < 0) add('info', 'cust-negative', 'عميل برصيد دائن (سالب)', c?.name); });
  suppliers.forEach((s) => { if (Number(s?.balance) < 0) add('info', 'sup-negative', 'مورد برصيد سالب (دفعات زائدة مسجلة)', s?.name); });
  const today = new Date().toISOString().slice(0, 10);
  products.forEach((p) => {
    if (p?.expiry && Number(p.stock) > 0 && String(p.expiry).slice(0, 10) < today) add('warn', 'expired-stock', 'صنف منتهي الصلاحية وبالمخزون كمية', p.name);
  });

  // ── تسلسل الترقيم خلف المستندات الموجودة ──
  let maxInv = 0, maxPo = 0;
  sales.forEach((s) => { const m = /^INV-(\d+)/.exec(s?.invoiceNo || ''); if (m) maxInv = Math.max(maxInv, Number(m[1])); });
  purchases.forEach((p) => { const m = /^PO-(\d+)/.exec(p?.poNo || ''); if (m) maxPo = Math.max(maxPo, Number(m[1])); });
  if (Number(settings.invoiceSeq) <= maxInv) add('warn', 'seq-behind', 'عداد الفواتير خلف آخر رقم فاتورة موجود', `العداد ${settings.invoiceSeq} والأخير INV-${maxInv}`);
  if (Number(settings.purchaseSeq) <= maxPo) add('warn', 'po-seq-behind', 'عداد أوامر الشراء خلف آخر رقم موجود', `العداد ${settings.purchaseSeq} والأخير PO-${maxPo}`);

  // ── حجم البيانات وقرب حدود المزامنة ──
  let approxBytes = 0;
  try { approxBytes = JSON.stringify(d).length * 2; } catch { approxBytes = 0; }
  if (approxBytes > 20 * 1024 * 1024) add('warn', 'db-huge', 'قاعدة البيانات ضخمة وقرب حد المزامنة السحابية (24MB)', `${(approxBytes / 1048576).toFixed(1)}MB`);
  else if (approxBytes > 3.5 * 1024 * 1024) add('info', 'db-large', 'قاعدة بيانات كبيرة تُزامَن بالرفع المباشر تلقائياً', `${(approxBytes / 1048576).toFixed(1)}MB`);

  const rank = { error: 0, warn: 1, info: 2 };
  issues.sort((a, b) => (rank[a.severity] - rank[b.severity]) || (b.count - a.count));
  const sevCount = (sev) => issues.filter((i) => i.severity === sev).reduce((a, i) => a + i.count, 0);
  return {
    ok: !issues.some((i) => i.severity === 'error'),
    checkedAt: new Date().toISOString(),
    issues,
    errors: sevCount('error'), warnings: sevCount('warn'), infos: sevCount('info'),
    approxBytes,
    stats: {
      products: products.length, sales: sales.length, purchases: purchases.length,
      customers: customers.length, suppliers: suppliers.length, employees: employees.length,
      movements: movements.length, expenses: arr('expenses').length,
      shifts: arr('shifts').length, audit: arr('auditLog').length,
    },
  };
}

export function integrityReportText(db, result) {
  const s = db?.settings || {};
  const st = result.stats || {};
  const kb = result.approxBytes >= 1048576 ? `${(result.approxBytes / 1048576).toFixed(1)}MB` : `${Math.round(result.approxBytes / 1024)}KB`;
  const lines = [
    `🩺 تقرير سلامة بيانات ${s.storeName || 'جنة ماركت'}`,
    `وقت الفحص: ${result.checkedAt}`,
    `الحجم التقريبي: ${kb} · أصناف ${st.products} · فواتير ${st.sales} · أوامر شراء ${st.purchases} · عملاء ${st.customers} · موردون ${st.suppliers} · موظفون ${st.employees} · حركات مخزون ${st.movements} · مصروفات ${st.expenses} · ورديات ${st.shifts || 0} · أحداث تدقيق ${st.audit || 0}`,
    `النتيجة: أخطاء بنيوية ${result.errors} · تحذيرات ${result.warnings} · ملاحظات ${result.infos}`,
    '',
  ];
  if (!result.issues.length) lines.push('✅ لا توجد أي مشاكل — البيانات سليمة ومتسقة.');
  const sevName = { error: '🔴 أخطاء يجب إصلاحها', warn: '🟠 تحذيرات', info: 'ℹ️ ملاحظات' };
  ['error', 'warn', 'info'].forEach((sev) => {
    const list = result.issues.filter((i) => i.severity === sev);
    if (!list.length) return;
    lines.push(sevName[sev]);
    list.forEach((i) => lines.push(`- ${i.label}: ${i.count}${i.examples.length ? ` — أمثلة: ${i.examples.join('، ')}` : ''}`));
    lines.push('');
  });
  lines.push('الفحص قراءة فقط ولا يعدّل البيانات. الأخطاء البنيوية (تكرار معرّفات/باركودات/أرقام فواتير ومخزون أو أسعار سالبة) تُصلح من شاشات الأصناف والمبيعات المختصة.');
  return lines.join('\n');
}
