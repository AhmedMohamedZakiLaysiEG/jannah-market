import { money, num, todayStr, addDays, daysUntil, dayStrOf, productAlerts } from './utils.js';
import { parseSmartPerson, parseSmartEmployee, smartIcon } from './smart.js';
import { analyzeStore, analysisSpokenText, analysisSummaryText } from './analyses.js';

const cleanPhone = (v) => String(v || '').replace(/[^\d+]/g, '').slice(0, 16);

export const normalizeArabic = (s) =>
  String(s || '')
    .replace(/[ً-ٰٟـ]/g, '')
    .replace(/[إأآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
    .replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
    .toLowerCase()
    .replace(/[^\u0600-\u06FFa-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const arr = (db, k) => (Array.isArray(db?.[k]) ? db[k] : []);
const dayOf = (s) => dayStrOf(s?.date);
const numOf = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const signedTotal = (s) => (s.type === 'return' ? -Math.abs(numOf(s.total)) : numOf(s.total));
const signedProfit = (s) => (s.type === 'return' ? -Math.abs(numOf(s.profit)) : numOf(s.profit));
const round2 = (v) => Math.round(v * 100) / 100;

const VALID_VIEWS = ['dashboard', 'pos', 'products', 'inventory', 'purchases', 'sales', 'people', 'employees', 'treasury', 'reports', 'settings'];

export function matchProductByName(products, name) {
  const list = (products || []).filter((p) => p.active !== false);
  const exact = list.find((p) => normalizeArabic(p.name) === normalizeArabic(name));
  if (exact) return exact;
  return findEntities(list, String(name || ''), 'name', 0.5)[0]?.e || null;
}

export function parseCloudActions(text) {
  const src = String(text || '');
  const m = /```(?:json)?\s*([\s\S]*?)```\s*$/.exec(src);
  if (!m) return { cleanText: src, actions: [] };
  let parsed = null;
  try { parsed = JSON.parse(m[1]); } catch { return { cleanText: src, actions: [] }; }
  const cleanText = src.slice(0, m.index).trim() || src;
  const rawActions = Array.isArray(parsed?.actions) ? parsed.actions : [];
  const actions = [];
  for (const a of rawActions.slice(0, 4)) {
    if (!a || typeof a !== 'object') continue;
    if (a.type === 'navigate' && VALID_VIEWS.includes(a.view)) {
      actions.push({ type: 'navigate', view: a.view, label: 'فتح الشاشة ←' });
    } else if (a.type === 'addProduct') {
      const p = a.payload || {};
      if (String(p.name || '').trim().length >= 2 && Number(p.price) > 0) {
        actions.push({
          type: 'addProduct', label: 'تنفيذ: إضافة الصنف ✓',
          payload: {
            name: String(p.name).trim(), price: round2(Number(p.price)), cost: round2(Number(p.cost) || 0),
            wholesale: round2(Number(p.wholesale) || 0), stock: Math.max(0, Number(p.stock) || 0),
            unit: String(p.unit || 'قطعة'), barcode: String(p.barcode || '').trim(), sku: String(p.sku || '').trim(),
            brand: String(p.brand || '').trim(), expiry: String(p.expiry || '').slice(0, 10),
            minStock: Number.isFinite(Number(p.minStock)) && Number(p.minStock) >= 0 ? Math.round(Number(p.minStock)) : 5,
            icon: String(p.icon || '').trim() || smartIcon(String(p.name)),
            categoryId: '', category: String(p.category || p.categoryName || '').trim(), supplierName: String(p.supplierName || p.supplier || '').trim(),
          },
        });
      }
    } else if (a.type === 'addExpense') {
      const p = a.payload || {};
      if (Number(p.amount) > 0) {
        const METHODS_OK = ['من الخزنة', 'بطاقة', 'محفظة إلكترونية', 'تحويل بنكي'];
        actions.push({
          type: 'addExpense', label: p.kind === 'إيراد' ? 'تنفيذ: تسجيل الإيراد ✓' : 'تنفيذ: تسجيل المصروف ✓',
          payload: {
            title: String(p.title || 'مصروف').trim(), amount: round2(Number(p.amount)),
            category: String(p.category || 'أخرى'), kind: p.kind === 'إيراد' ? 'إيراد' : 'مصروف',
            method: METHODS_OK.includes(String(p.method || '')) ? String(p.method) : 'من الخزنة',
            date: todayStr(), notes: 'سُجّل عبر جنة (المساعد الذكي)',
          },
        });
      }
    } else if (a.type === 'adjustStock') {
      const p = a.payload || {};
      const name = String(p.productName || p.name || '').trim();
      if (!name) continue;
      if (p.mode === 'set' && Number.isFinite(Number(p.setTo))) {
        actions.push({ type: 'adjustStock', label: 'تنفيذ: ضبط المخزون ✓', payload: { productName: name, mode: 'set', setTo: Number(p.setTo) } });
      } else if (Number.isFinite(Number(p.delta)) && Number(p.delta) !== 0) {
        actions.push({ type: 'adjustStock', label: 'تنفيذ: تعديل المخزون ✓', payload: { productName: name, mode: 'add', delta: Number(p.delta) } });
      }
    } else if (a.type === 'addCategory') {
      const p = a.payload || {};
      const nm = String(p.name || '').trim();
      if (nm.length >= 2) {
        actions.push({ type: 'addCategory', label: 'تنفيذ: إضافة التصنيف ✓', payload: { name: nm, code: String(p.code || '').trim(), icon: String(p.icon || '').trim() || smartIcon(nm) } });
      }
    } else if (a.type === 'addCustomer' || a.type === 'addSupplier') {
      const p = a.payload || {};
      const nm = String(p.name || '').trim();
      const isSup = a.type === 'addSupplier';
      if (nm.length >= 2) {
        actions.push({
          type: a.type, label: isSup ? 'تنفيذ: إضافة المورد ✓' : 'تنفيذ: إضافة العميل ✓',
          payload: {
            name: nm, phone: cleanPhone(p.phone), address: String(p.address || '').trim(),
            company: isSup ? String(p.company || '').trim() : '', email: isSup ? String(p.email || '').trim() : '',
            balance: Math.max(0, round2(Number(p.balance) || 0)),
            creditLimit: isSup ? 0 : Math.max(0, round2(Number(p.creditLimit) || 0)),
          },
        });
      }
    } else if (a.type === 'addEmployee') {
      const p = a.payload || {};
      const nm = String(p.name || '').trim();
      const ROLES_OK = ['مدير', 'كاشير', 'أمين مخزن', 'محاسب', 'عامل توصيل', 'بائع'];
      if (nm.length >= 2) {
        actions.push({
          type: 'addEmployee', label: 'تنفيذ: إضافة الموظف ✓',
          payload: {
            name: nm, phone: cleanPhone(p.phone), salary: Math.max(0, round2(Number(p.salary) || 0)),
            role: ROLES_OK.includes(String(p.role || '')) ? String(p.role) : 'بائع',
            shift: ['صباحي', 'مسائي', 'ليلي'].includes(String(p.shift || '')) ? String(p.shift) : 'صباحي',
          },
        });
      }
    } else if (a.type === 'addIncome') {
      const p = a.payload || {};
      if (Number(p.amount) > 0) {
        actions.push({
          type: 'addExpense', label: 'تنفيذ: تسجيل الإيراد ✓',
          payload: {
            title: String(p.title || 'إيراد').trim(), amount: round2(Number(p.amount)),
            category: String(p.category || 'أخرى'), kind: 'إيراد', method: 'من الخزنة',
            date: todayStr(), notes: 'سُجّل عبر جنة (المساعد الذكي)',
          },
        });
      }
    } else if (a.type === 'updateProduct') {
      const p = a.payload || {};
      const nm = String(p.productName || p.name || '').trim();
      const upd = {};
      if (Number(p.price) > 0) upd.price = round2(Number(p.price));
      if (p.cost !== undefined && p.cost !== '' && Number.isFinite(Number(p.cost))) upd.cost = Math.max(0, round2(Number(p.cost)));
      if (Number(p.wholesale) > 0) upd.wholesale = round2(Number(p.wholesale));
      if (p.minStock !== undefined && p.minStock !== '' && Number.isFinite(Number(p.minStock))) upd.minStock = Math.max(0, Math.round(Number(p.minStock)));
      if (nm && Object.keys(upd).length) {
        actions.push({ type: 'updateProduct', label: 'تنفيذ: تحديث الصنف ✓', payload: { productName: nm, ...(p.productId ? { productId: String(p.productId) } : {}), ...upd } });
      }
    } else if (a.type === 'recordPayment') {
      const p = a.payload || {};
      const nm = String(p.partyName || p.name || '').trim();
      if (nm && Number(p.amount) > 0 && (p.partyType === 'customer' || p.partyType === 'supplier')) {
        actions.push({
          type: 'recordPayment', label: p.partyType === 'supplier' ? 'تنفيذ: سداد المورد ✓' : 'تنفيذ: تسجيل دفعة العميل ✓',
          payload: { partyType: p.partyType, partyName: nm, amount: round2(Number(p.amount)) },
        });
      }
    } else if (a.type === 'setAttendance') {
      const p = a.payload || {};
      const nm = String(p.employeeName || p.name || '').trim();
      if (nm && ['حاضر', 'غياب', 'إجازة'].includes(String(p.status || ''))) {
        actions.push({ type: 'setAttendance', label: 'تنفيذ: تسجيل الحضور ✓', payload: { employeeName: nm, status: String(p.status) } });
      }
    }
  }
  return { cleanText, actions };
}

const tokensOf = (text) => normalizeArabic(text).split(' ').filter((t) => t.length > 1);

const stripAl = (t) => (t.startsWith('ال') && t.length > 3 ? t.slice(2) : t);

function scoreName(qNorm, qTokens, name) {
  const nt = tokensOf(name).map(stripAl);
  if (!nt.length) return { hits: 0, coverage: 0, score: 0, nameLen: 0 };
  const qStripped = qTokens.map(stripAl);
  let hits = 0;
  for (const t of nt) {
    if (qStripped.includes(t) || (t.length >= 3 && qNorm.includes(t))) hits++;
  }
  const coverage = hits / nt.length;
  let score = coverage;
  if (hits === nt.length) score += 0.2;
  else if (hits >= 1 && coverage >= 0.3) score = Math.max(score, 0.55);
  return { hits, coverage, score, nameLen: nt.length };
}

function findEntities(list, question, key = 'name', min = 0.5) {
  const qNorm = normalizeArabic(question);
  const qStrippedNorm = qNorm.split(' ').map(stripAl).join(' ');
  const qTokens = qNorm.split(' ').filter((t) => t.length > 1);
  return (list || [])
    .map((e) => ({ e, ...scoreName(qStrippedNorm, qTokens, e?.[key]) }))
    .filter((x) => x.score >= min)
    .sort((a, b) => (b.coverage - a.coverage) || (b.hits - a.hits) || (a.nameLen - b.nameLen));
}

function periodOf(q) {
  const today = todayStr();
  const yesterday = addDays(today, -1);
  const m = /(\d+)\s*يوم/.exec(q);
  if (/امبارح|امس/.test(q)) return { id: 'yesterday', label: 'أمس', test: (d) => d === yesterday };
  if (/الاسبوع|اسبوع|7 ايام|سبعه ايام/.test(q)) {
    const from = addDays(today, -6);
    return { id: 'week', label: 'آخر 7 أيام', test: (d) => d >= from && d <= today };
  }
  if (/الشهر|شهر/.test(q)) {
    const prefix = today.slice(0, 7);
    return { id: 'month', label: 'هذا الشهر', test: (d) => d.startsWith(prefix) };
  }
  if (/السنه|سنه|العام/.test(q)) {
    const prefix = today.slice(0, 4);
    return { id: 'year', label: 'هذه السنة', test: (d) => d.startsWith(prefix) };
  }
  if (m) {
    const n = Math.min(365, Math.max(1, parseInt(m[1], 10) || 7));
    const from = addDays(today, -(n - 1));
    return { id: 'lastN', label: `آخر ${n} يوم`, test: (d) => d >= from && d <= today };
  }
  return { id: 'today', label: 'اليوم', test: (d) => d === today };
}

const hasPeriodWord = (q) => /اليوم|امبارح|امس|الاسبوع|اسبوع|الشهر|شهر|السنه|سنه|\d+\s*يوم/.test(q);

function summarizeSales(db, test) {
  const list = arr(db, 'sales').filter((s) => test(dayOf(s)));
  const sold = list.filter((s) => s.type !== 'return');
  const rets = list.filter((s) => s.type === 'return');
  const net = round2(list.reduce((a, s) => a + signedTotal(s), 0));
  const profit = round2(list.reduce((a, s) => a + signedProfit(s), 0));
  const tax = round2(list.reduce((a, s) => a + (s.type === 'return' ? -Math.abs(numOf(s.tax)) : numOf(s.tax)), 0));
  const count = sold.length;
  const byPayment = {};
  list.forEach((s) => { byPayment[s.payment || 'نقدي'] = (byPayment[s.payment || 'نقدي'] || 0) + signedTotal(s); });
  return { list, sold, rets, net, profit, tax, count, returnsValue: Math.abs(round2(rets.reduce((a, s) => a + signedTotal(s), 0))), avg: count ? round2(net / count) : 0, byPayment };
}

function productSalesAgg(db, test) {
  const map = new Map();
  for (const s of arr(db, 'sales')) {
    if (!test(dayOf(s))) continue;
    const sign = s.type === 'return' ? -1 : 1;
    for (const it of s.items || []) {
      const cur = map.get(it.productId) || { productId: it.productId, name: it.name || 'صنف', qty: 0, revenue: 0, profit: 0 };
      const qty = numOf(it.qty);
      cur.qty += sign * qty;
      cur.revenue += sign * qty * numOf(it.price);
      cur.profit += sign * qty * (numOf(it.price) - numOf(it.cost));
      map.set(it.productId, cur);
    }
  }
  return [...map.values()];
}

function lastSaleDays(db) {
  const map = new Map();
  for (const s of arr(db, 'sales')) {
    if (s.type === 'return') continue;
    const d = dayOf(s);
    for (const it of s.items || []) {
      const cur = map.get(it.productId);
      if (!cur || d > cur) map.set(it.productId, d);
    }
  }
  return map;
}

function reorderPlan(db) {
  const today = todayStr();
  const from30 = addDays(today, -29);
  const sold30 = new Map();
  for (const s of arr(db, 'sales')) {
    if (s.type === 'return') continue;
    const d = dayOf(s);
    if (d < from30 || d > today) continue;
    for (const it of s.items || []) sold30.set(it.productId, (sold30.get(it.productId) || 0) + numOf(it.qty));
  }
  const plan = [];
  for (const p of arr(db, 'products')) {
    if (p.active === false) continue;
    const stock = numOf(p.stock);
    const avgDay = (sold30.get(p.id) || 0) / 30;
    const daysLeft = avgDay > 0.02 ? stock / avgDay : Infinity;
    const alerts = productAlerts(p);
    const urgent = alerts.length > 0 || daysLeft <= 10;
    if (!urgent) continue;
    const byVelocity = Math.ceil(avgDay * 14) - Math.floor(stock);
    const byMin = Math.ceil(numOf(p.minStock) || 5) - Math.floor(stock);
    const suggest = Math.max(1, byVelocity, byMin);
    plan.push({ p, stock, avgDay, daysLeft, alerts, suggest });
  }
  plan.sort((a, b) => a.daysLeft - b.daysLeft);
  return plan;
}

export function safeBalanceLocal(db) {
  let bal = numOf(db?.settings?.openingBalance);
  for (const s of arr(db, 'sales')) if (s.payment === 'نقدي') bal += s.type === 'return' ? -Math.abs(numOf(s.total)) : numOf(s.total);
  for (const p of arr(db, 'cashPayments')) bal += p.partyType === 'customer' ? numOf(p.amount) : -numOf(p.amount);
  for (const e of arr(db, 'expenses')) {
    if (e.method !== 'من الخزنة') continue;
    bal += e.kind === 'إيراد' ? numOf(e.amount) : -numOf(e.amount);
  }
  return round2(bal);
}

// رؤى استباقية لشريط «جنة اليوم» أعلى لوحة المساعد — تنبيهات تشغيلية فورية من بيانات الجهاز
export function proactiveInsights(db) {
  const today = todayStr();
  const out = [];
  const products = arr(db, 'products').filter((p) => p.active !== false);
  const expiring7 = products.filter((p) => p.expiry && daysUntil(p.expiry) >= 0 && daysUntil(p.expiry) <= 7 && numOf(p.stock) > 0);
  if (expiring7.length) out.push({ icon: '⏰', text: `${num(expiring7.length, 0)} صنف صلاحيته خلال أسبوع`, ask: 'صلاحية ايه قربت؟' });
  const lowStock = products.filter((p) => numOf(p.minStock) > 0 && numOf(p.stock) <= numOf(p.minStock));
  if (lowStock.length) out.push({ icon: '📦', text: `${num(lowStock.length, 0)} صنف عند حد إعادة الطلب أو تحته`, ask: 'اطلب ايه؟' });
  const pendingPOs = arr(db, 'purchases').filter((p) => p.status !== 'مستلم');
  if (pendingPOs.length) out.push({ icon: '🚚', text: `${num(pendingPOs.length, 0)} أمر شراء بانتظار الاستلام`, ask: 'أوامر الشراء المعلقة' });
  const overLimit = arr(db, 'customers').filter((c) => numOf(c.balance) > 0 && numOf(c.creditLimit) > 0 && numOf(c.balance) >= numOf(c.creditLimit));
  if (overLimit.length) out.push({ icon: '👤', text: `${num(overLimit.length, 0)} عميل تجاوز حد الائتمان`, ask: 'مين عليه آجل؟' });
  const sT = summarizeSales(db, (d) => d === today);
  const sY = summarizeSales(db, (d) => d === addDays(today, -1));
  if (sT.net > 0 && sY.net > 0) {
    const pct = Math.abs(((sT.net - sY.net) / sY.net) * 100).toFixed(0);
    out.push({ icon: sT.net >= sY.net ? '📈' : '📉', text: `مبيعات اليوم ${sT.net >= sY.net ? 'أعلى من أمس بـ' : 'أقل من أمس بـ'} ${pct}٪`, ask: 'ملخص مبيعات اليوم' });
  }
  const lastMapIns = lastSaleDays(db);
  const staleIns = products.filter((p) => numOf(p.stock) > 0 && (!lastMapIns.get(p.id) || daysUntil(lastMapIns.get(p.id)) <= -30));
  if (staleIns.length) out.push({ icon: '📦', text: `${num(staleIns.length, 0)} صنف راكد بلا بيع من ٣٠ يوم+`, ask: 'الأصناف الراكدة عندي ايه؟' });
  const ptsHolders = arr(db, 'customers').filter((c) => numOf(c.points) > 0);
  if (ptsHolders.length) {
    const pvIns = numOf(db.settings?.pointValue);
    const totIns = ptsHolders.reduce((a, c) => a + numOf(c.points), 0);
    out.push({ icon: '⭐', text: `نقاط عملاء مستحقة ${num(totIns, 0)} نقطة (${money(totIns * pvIns)})`, ask: 'إجمالي نقاط العملاء كام؟' });
  }
  return out.slice(0, 4);
}

export function buildContext(db, opts = {}) {
  const today = todayStr();
  const pToday = periodOf('');
  const pWeek = periodOf('الاسبوع');
  const pMonth = periodOf('الشهر');
  const sToday = summarizeSales(db, pToday.test);
  const sMonth = summarizeSales(db, pMonth.test);
  const catName = (p) => arr(db, 'categories').find((c) => c.id === p.categoryId)?.name || p.category || 'بدون تصنيف';
  const top30 = productSalesAgg(db, (d) => d >= addDays(today, -29) && d <= today)
    .sort((a, b) => b.revenue - a.revenue).slice(0, 10)
    .map((t) => ({ name: t.name, qty: round2(t.qty), revenue: round2(t.revenue) }));
  const expiring = arr(db, 'products')
    .filter((p) => p.active !== false && p.expiry)
    .map((p) => ({ name: p.name, expiry: p.expiry, daysLeft: daysUntil(p.expiry), stock: numOf(p.stock) }))
    .filter((x) => x.daysLeft <= 30)
    .sort((a, b) => a.daysLeft - b.daysLeft).slice(0, opts.lite ? 8 : 15);
  const debtors = arr(db, 'customers')
    .filter((c) => numOf(c.balance) > 0)
    .sort((a, b) => numOf(b.balance) - numOf(a.balance)).slice(0, opts.lite ? 8 : 15)
    .map((c) => ({ name: c.name, balance: numOf(c.balance), creditLimit: numOf(c.creditLimit), points: numOf(c.points) }));
  const suppliers = arr(db, 'suppliers')
    .filter((s) => numOf(s.balance) > 0)
    .sort((a, b) => numOf(b.balance) - numOf(a.balance)).slice(0, 15)
    .map((s) => ({ name: s.name, balance: numOf(s.balance) }));
  const last = lastSaleDays(db);
  const dead = arr(db, 'products')
    .filter((p) => p.active !== false && numOf(p.stock) > 0)
    .map((p) => ({ name: p.name, stock: numOf(p.stock), lastSale: last.get(p.id) || '', valueCost: round2(numOf(p.stock) * numOf(p.cost)) }))
    .filter((x) => !x.lastSale || x.lastSale < addDays(today, -30));
  const monthPrefix = today.slice(0, 7);
  const byCat = new Map();
  productSalesAgg(db, (d) => d.startsWith(monthPrefix)).forEach((t) => {
    const p = arr(db, 'products').find((x) => x.id === t.productId);
    const name = p ? catName(p) : 'بدون تصنيف';
    byCat.set(name, (byCat.get(name) || 0) + t.revenue);
  });
  const attToday = db?.attendance?.[today] || {};
  return {
    store: { name: db?.settings?.storeName || 'جنة ماركت', taxRate: numOf(db?.settings?.taxRate), currency: db?.settings?.currency || 'ج.م' },
    generatedAt: new Date().toISOString(),
    today: { net: sToday.net, profit: sToday.profit, tax: sToday.tax, invoices: sToday.count, returns: sToday.rets.length, returnsValue: sToday.returnsValue, avgTicket: sToday.avg, byPayment: sToday.byPayment },
    weekNet: summarizeSales(db, pWeek.test).net,
    month: { net: sMonth.net, profit: sMonth.profit, invoices: sMonth.count },
    topProducts30d: top30,
    lowStock: reorderPlan(db).slice(0, opts.lite ? 12 : 20).map((r) => ({ name: r.p.name, stock: r.stock, minStock: numOf(r.p.minStock), daysLeft: Number.isFinite(r.daysLeft) ? Math.round(r.daysLeft) : null, suggestedOrderQty: r.suggest })),
    expiringSoon: expiring,
    debtors,
    totalReceivables: round2(debtors.reduce((a, c) => a + c.balance, 0)),
    suppliersPayable: suppliers,
    totalPayables: round2(suppliers.reduce((a, s) => a + s.balance, 0)),
    treasuryBalance: safeBalanceLocal(db),
    expensesMonth: round2(arr(db, 'expenses').filter((e) => String(e.date || '').startsWith(monthPrefix) && e.kind !== 'إيراد').reduce((a, e) => a + numOf(e.amount), 0)),
    categoriesRevenueMonth: [...byCat.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([name, revenue]) => ({ name, revenue: round2(revenue) })),
    pendingPurchases: arr(db, 'purchases').filter((p) => p.status === 'قيد الانتظار').length,
    deadStock: { count: dead.length, valueAtCost: round2(dead.reduce((a, x) => a + x.valueCost, 0)), examples: dead.slice(0, 5).map((x) => x.name) },
    attendanceToday: {
      present: arr(db, 'employees').filter((e) => attToday[e.id] === 'حاضر').map((e) => e.name),
      marked: Object.keys(attToday).length,
    },
    storeAnalysis: analysisSummaryText(analyzeStore(db, today)),
    productsCount: arr(db, 'products').filter((p) => p.active !== false).length,
    stockValueAtCost: round2(arr(db, 'products').reduce((a, p) => a + numOf(p.stock) * numOf(p.cost), 0)),
  };
}

const VIEW_WORDS = [
  ['pos', /كاشير|نقطه البيع|شاشه البيع/],
  ['products', /اصناف|منتجات|السلع|التصنيفات|كتالوج/],
  ['inventory', /مخزون|صلاحيه|جرد|التسويات/],
  ['purchases', /مشتريات|شراء البضاعه|اوامر الشراء/],
  ['sales', /المبيعات|الفواتير|سجل البيع|مرتجعات/],
  ['people', /العملاء|الموردين|الاجل|اشخاص/],
  ['employees', /الموظفين|العمال|الورديات|الحضور/],
  ['treasury', /الخزنه|المصروفات|الشؤون الماليه|الماليه/],
  ['reports', /التقارير|الارباح|الاحصائيات|التحليلات/],
  ['settings', /الاعدادات|النسخ الاحتياطي|المزامنه/],
  ['dashboard', /لوحه التحكم|الرئيسيه|الصفحه الرئيسيه/],
];

function numbersIn(q) {
  return (q.match(/\d+(?:\.\d+)?/g) || []).map(Number).filter((n) => Number.isFinite(n));
}

function parseAddProduct(db, raw, q) {
  const nameMatch = raw.match(/(?:اسمه|اسمها|اسم|المنتج|الصنف|منتج|صنف)\s+(.+?)(?=\s+(?:سعر|بسعر|بيتباع|يتباع|تكلف|شراء|شراه|كميت|كميه|مخزون|عندنا|معانا|بـ)|\s*\d|$)/i);
  const name = nameMatch
    ? nameMatch[1]
        .replace(/[،,:]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/^(اسمه|اسمها|اسمه|المنتج|الصنف|منتج|صنف)\s+/, '')
        .replace(/\s+(سعره|سعرها|سعر|تكلفته|تكلفتها|تكلفه)$/, '')
        .trim()
    : '';
  const nums = numbersIn(q);
  const grab = (re) => { const m = re.exec(q); return m ? Number(m[1]) : null; };
  let price = grab(/(?:سعره|سعرها|سعر|بيتباع|يتباع|بسعر)\s*(\d+(?:\.\d+)?)/);
  let cost = grab(/(?:تكلفته|تكلفتها|تكلفه|شراه|شراؤه|شراء|جملته|الجمله)\s*(\d+(?:\.\d+)?)/);
  let stock = grab(/(?:كميته|كميتها|كميه|مخزون|عندنا|معانا|رصيده)\s*(?:منه|منها)?\s*(\d+(?:\.\d+)?)/);
  if (price == null && nums.length) price = nums[0];
  if (cost == null && nums.length > 1) cost = nums[1];
  if (stock == null && nums.length > 2) stock = nums[2];
  const unitMatch = /(كيلو|لتر|قطعه|قطعة|علبه|علبة|كرتونه|كرتونة|كيس|زجاجه|زجاجة)/.exec(q);
  let categoryId = '';
  let category = '';
  for (const c of arr(db, 'categories')) {
    if (c?.name && normalizeArabic(q).includes(normalizeArabic(c.name))) { categoryId = c.id; category = c.name; break; }
  }
  return {
    name, price: price != null ? round2(price) : 0, cost: cost != null ? round2(cost) : 0,
    stock: stock != null ? Math.max(0, stock) : 0,
    unit: unitMatch ? unitMatch[1].replace('قطعة', 'قطعه').replace('علبة', 'علبه').replace('كرتونة', 'كرتونه').replace('زجاجة', 'زجاجه') : 'قطعة',
    categoryId, category,
  };
}

const EXPENSE_CATS = [
  ['إيجار', /ايجار/],
  ['مرافق (كهرباء/مياه)', /كهربا|مياه|ميه|غاز|نت|انترنت/],
  ['أجور ورواتب', /مرتب|راتب|اجور|أجور|رواتب/],
  ['صيانة', /صيانه|تصليح/],
  ['توصيل وبنزين', /بنزين|نقل|توصيل|مواصلات|ديزل/],
  ['ضرائب ورسوم', /ضرايب|ضرائب|رسوم|ترخيص/],
  ['هالك وخسائر', /هالك|خساره|خسارة|كسر|تلف/],
  ['تشغيل وخامات', /خامات|تشغيل|مستلزمات|ادوات/],
];

function parseAddExpense(raw, q) {
  const nums = numbersIn(q);
  const specific = /(?:مبلغ|قدره|ب)\s*(\d+(?:\.\d+)?)/.exec(q);
  let amount = specific ? Number(specific[1]) : (nums.length ? nums[0] : 0);
  if (/^\d+$/.test(String(amount)) && nums.length > 1 && amount < 10) amount = nums.find((n) => n >= 10) || amount;
  let category = 'أخرى';
  for (const [name, re] of EXPENSE_CATS) if (re.test(q)) { category = name; break; }
  let title = '';
  const m1 = raw.match(/على\s+(.+?)(?=\s*ب?\s*\d|\s+بـ?\s*\d|$)/);
  const m2 = raw.match(/(?:مصروف|المصروف)\s+(.+?)(?=\s*ب?\s*\d|\s+\d|$)/);
  const cand = (m1 && m1[1]) || (m2 && m2[1]) || '';
  title = cand.replace(/[،,:]/g, ' ').replace(/\d+([.,]\d+)?/g, ' ').replace(/\s+/g, ' ').trim();
  if (!title || title.length < 2) title = category === 'أخرى' ? 'مصروف مسجل عبر المساعد' : `مصروف ${category}`;
  return { title, amount: round2(amount || 0), category };
}

export function answerLocal(db, question, opts = {}) {
  const raw = String(question || '').trim();
  const q = normalizeArabic(raw);
  const today = todayStr();
  const reply = (text, intent, extra = {}) => ({
    text, intent,
    confident: extra.confident !== false,
    needsCloud: Boolean(extra.needsCloud),
    actions: extra.actions || [],
    suggestions: extra.suggestions || [],
  });
  const period = periodOf(q);
  const products = arr(db, 'products').filter((p) => p.active !== false);

  // ─── تنقّل فوري (2.47): «افتح الكاشير» ينقلك للقسم بزر تنفيذ جاهز ───
  {
    const NAV_INTENTS = [
      [/افتح الكاشير|روح الكاشير|شغل الكاشير|افتح نقطه البيع|روح نقطه البيع/, 'pos', '🛒 حاضر! دوس الزرار الجاي وهتتنقل للكاشير فوراً…'],
      [/افتح الاعدادات|روح الاعدادات|افتح الاعداد|روح الاعداد/, 'settings', '⚙️ حاضر! دوس الزرار الجاي وهتتنقل للإعدادات والنسخ…'],
      [/افتح المخزون|روح المخزون/, 'inventory', '📦 حاضر! دوس الزرار الجاي وهتتنقل للمخزون…'],
      [/افتح الاصناف|روح الاصناف/, 'products', '🏷️ حاضر! دوس الزرار الجاي وهتتنقل للأصناف…'],
      [/افتح التقارير|روح التقارير/, 'reports', '📊 حاضر! دوس الزرار الجاي وهتتنقل للتقارير…'],
      [/افتح العملاء|روح العملاء|افتح الموردين|روح الموردين/, 'people', '👥 حاضر! دوس الزرار الجاي وهتتنقل للعملاء والموردين…'],
      [/افتح الخزنه|روح الخزنه|افتح المصروفات|روح المصروفات/, 'treasury', '💰 حاضر! دوس الزرار الجاي وهتتنقل للخزنة والمصروفات…'],
      [/افتح المشتريات|روح المشتريات/, 'purchases', '🚚 حاضر! دوس الزرار الجاي وهتتنقل للمشتريات وأوامر الشراء…'],
      [/افتح الموظفين|روح الموظفين|افتح الورديات|روح الورديات/, 'employees', '👨‍💼 حاضر! دوس الزرار الجاي وهتتنقل للموظفين والورديات…'],
      [/افتح المبيعات|روح المبيعات/, 'sales', '🧾 حاضر! دوس الزرار الجاي وهتتنقل لسجل المبيعات…'],
      [/افتح لوحه التحكم|روح لوحه التحكم|ارجع للرئيسيه|افتح الرئيسيه/, 'dashboard', '🏠 حاضر! دوس الزرار الجاي وهتتنقل للوحة التحكم…'],
    ];
    for (const [re, view, text] of NAV_INTENTS) {
      if (re.test(q)) return reply(text, `nav.${view}`, { actions: [{ type: 'navigate', view, label: 'تنقّل دلوقتي ←' }] });
    }
  }

  if (/(اعلي هامش|احسن هامش|افضل هامش|اكتر صنف مكسب|اعلي ربح)/.test(q)) {
    const priced = products.filter((p) => numOf(p.price) > 0 && numOf(p.cost) > 0);
    if (!priced.length) return reply('🏷️ محتاج أسعار بيع وتكاليف مسجلة الأول عشان أحسب هوامش الأصناف.', 'margin.best');
    const best = [...priced].sort((a, b) => ((numOf(b.price) - numOf(b.cost)) / numOf(b.price)) - ((numOf(a.price) - numOf(a.cost)) / numOf(a.price)))[0];
    const m = ((numOf(best.price) - numOf(best.cost)) / numOf(best.price)) * 100;
    return reply(`🏆 أعلى هامش ربح عندك: «${best.name}» بهامش ${m.toFixed(1)}% (بيع ${money(best.price)} · تكلفة ${money(best.cost)}).`, 'margin.best', { actions: [{ type: 'navigate', view: 'products', label: 'مراجعة الأصناف ←' }] });
  }

  // مبيعات بحسب النوع (2.61): تجزئة (سعر الرف) مقابل جملة (سعر الجملة) — للفترة المطلوبة في السؤال
  const modeSalesAnswer = (mode) => {
    const per = period;
    const inMode = (s) => (s.saleType === 'wholesale' ? 'wholesale' : 'retail') === mode;
    const list = arr(db, 'sales').filter((s) => inMode(s) && per.test(dayOf(s)));
    const sold = list.filter((s) => s.type !== 'return');
    const netV = round2(list.reduce((x, s) => x + signedTotal(s), 0));
    const profitV = round2(list.reduce((x, s) => x + signedProfit(s), 0));
    const all = summarizeSales(db, per.test);
    const share = all.net > 0 ? ((netV / all.net) * 100).toFixed(1) : '0.0';
    const otherMode = mode === 'wholesale' ? 'retail' : 'wholesale';
    const otherName = otherMode === 'wholesale' ? 'الجملة' : 'التجزئة';
    const thisName = mode === 'wholesale' ? 'الجملة' : 'التجزئة';
    const thisIcon = mode === 'wholesale' ? '📦' : '🛍️';
    const lines = [
      `${thisIcon} مبيعات ${thisName} ${per.id === 'today' ? 'النهارده' : per.label}: ${money(netV)} صافي من ${num(sold.length, 0)} فاتورة.`,
      `• الربح التقديري: ${money(profitV)} · نسبتها من إجمالي مبيعات الفترة: ${share}٪.`,
      `• للمقارنة: مبيعات ${otherName} ${per.id === 'today' ? 'النهارده' : per.label} صافيها ${money(round2(all.net - netV))}.`,
    ];
    return reply(lines.join('\n'), 'mode.sales', { actions: [{ type: 'navigate', view: 'reports', label: 'فصل التجزئة والجملة في التقارير ←' }] });
  };

  const salesAnswer = (per, focus) => {
    const s = summarizeSales(db, per.test);
    const lines = [];
    if (focus === 'profit') {
      const margin = s.net > 0 ? ((s.profit / s.net) * 100).toFixed(1) : '0';
      lines.push(`📈 الربح التقديري ${per.id === 'today' ? 'النهارده' : per.label}: ${money(s.profit)} (بعد ما خصمنا تكلفة البضاعة).`);
      lines.push(`• صافي المبيعات: ${money(s.net)} بهامش ربح ${margin}% تقريباً.`);
    } else if (focus === 'tax') {
      lines.push(`🧾 الضريبة المدمجة في الأسعار (${numOf(db?.settings?.taxRate)}%) ${per.id === 'today' ? 'النهارده' : per.label}: ${money(s.tax)}.`);
      lines.push(`• صافي المبيعات شامل الضريبة: ${money(s.net)} — الربح قبل الضريبة مخصوماً منه التكلفة: ${money(s.profit)}.`);
    } else {
      lines.push(`💰 مبيعات ${per.id === 'today' ? 'النهارده' : per.label} الصافية: ${money(s.net)}`);
      lines.push(`• الربح التقديري: ${money(s.profit)} · الضريبة المدمجة: ${money(s.tax)}`);
      lines.push(`• عدد الفواتير: ${num(s.count, 0)}${s.rets.length ? ` · مرتجعات: ${num(s.rets.length, 0)} بقيمة ${money(s.returnsValue)}` : ''} · متوسط الفاتورة: ${money(s.avg)}`);
      if (per.id === 'today') {
        const y = summarizeSales(db, (d) => d === addDays(today, -1));
        if (y.count > 0 || y.net > 0) {
          const diff = s.net - y.net;
          const pct = y.net ? Math.abs((diff / y.net) * 100).toFixed(0) : null;
          lines.push(`• مقارنة بأمس (${money(y.net)}): ${diff >= 0 ? 'أعلى' : 'أقل'} بـ ${money(Math.abs(diff))}${pct ? ` (${pct}%)` : ''}.`);
        }
      }
      const top = productSalesAgg(db, per.test).sort((a, b) => b.revenue - a.revenue)[0];
      if (top) lines.push(`• الأعلى مبيعاً: «${top.name}» بقيمة ${money(round2(top.revenue))}.`);
    }
    return reply(lines.join('\n'), 'sales');
  };

  const productCard = (p) => {
    const sold30 = productSalesAgg(db, (d) => d >= addDays(today, -29) && d <= today).find((t) => t.productId === p.id);
    const margin = numOf(p.price) > 0 ? (((numOf(p.price) - numOf(p.cost)) / numOf(p.price)) * 100).toFixed(1) : null;
    const lines = [`📦 «${p.name}»`];
    lines.push(`• سعر البيع: ${money(p.price)}${numOf(p.wholesale) ? ` · الجملة: ${money(p.wholesale)}` : ''} · التكلفة: ${money(p.cost)}${margin ? ` (هامش ${margin}%)` : ''}`);
    lines.push(`• المخزون دلوقتي: ${num(numOf(p.stock), 1)} ${p.unit || 'قطعة'} (حد إعادة الطلب: ${num(numOf(p.minStock), 0)})`);
    if (p.expiry) lines.push(`• الصلاحية: ${p.expiry} (باقي ${daysUntil(p.expiry)} يوم)`);
    if (p.barcode) lines.push(`• الباركود: ${p.barcode}`);
    if (sold30) lines.push(`• اتباع آخر 30 يوم: ${num(sold30.qty, 1)} وحدة بقيمة ${money(round2(sold30.revenue))}.`);
    const alerts = productAlerts(p);
    if (alerts.length) lines.push(`• ⚠️ ${alerts.map((a) => a.label).join(' · ')}`);
    return lines.join('\n');
  };

  if (opts.lastIntent === 'sales' && q.length <= 40 && /^(اليوم|امبارح|امس|الاسبوع|اسبوع|الشهر|شهر|السنه|سنه|اخر|هذا)/.test(q)) {
    return salesAnswer(period, null);
  }

  if (/(حلل|حللي|تحليل شامل|خطة تطوير|خطه تطوير|طور المحل|تطوير المحل|طوّر المحل|راجع وضع|وضع المتجر|وضع المحل|ايه اللي ناقص المحل|المفروض اعمل ايه)/.test(q)) {
    const a = analyzeStore(db);
    const top = (a.topActions || []).filter((p) => p.level !== 'ok').slice(0, 3)
      .map((p) => `• ${p.title}`).join('\n');
    const losersAll = products.filter((x) => numOf(x.cost) > 0 && numOf(x.price) > 0 && numOf(x.price) <= numOf(x.cost));
    const topDebtorA = arr(db, 'customers').filter((c) => numOf(c.balance) > 0).sort((x, y) => numOf(y.balance) - numOf(x.balance))[0];
    const extraLines = [];
    if (losersAll.length) extraLines.push(`🔴 تنبيه هوامش: ${num(losersAll.length, 0)} صنف بيتباع بالتكلفة أو بخسارة (أولهم «${losersAll[0].name}») — قولي «راجع هوامش الأصناف» وأنا أظبطلك المقترحات.`);
    if (topDebtorA) extraLines.push(`👤 أكبر مديون: «${topDebtorA.name}» عليه ${money(topDebtorA.balance)} — تحصيله يحرّك السيولة.`);
    const sugA = ['اطلب ايه؟', 'مين عليه آجل؟'];
    if (losersAll.length) sugA.push('راجع هوامش الأصناف');
    if (topDebtorA) sugA.push('ايه البضاعة الراكدة؟');
    sugA.push('صلاحية ايه قربت؟', 'كم ربح الشهر؟');
    return reply([
      analysisSpokenText(a),
      top ? `\nأهم النقاط:\n${top}` : '',
      ...extraLines,
      'ولو حابب نفتح لوحة التحليل الكاملة بكل الأقسام، دوس الزر تحت 👇',
    ].filter(Boolean).join('\n'), 'analysis', { actions: [{ type: 'navigate', view: 'dashboard', label: 'فتح تحليل المتجر ←' }], suggestions: sugA.slice(0, 6) });
  }

  if (/(^|\s)(السلام عليكم|السلام|سلام|اهلا|هاي|مرحبا|صباح الخير|مساء الخير|hello|hi)(\s|$)/.test(q) || /(تقدر تعمل|ايه اللي تقدر|ساعدني|مساعده|ازاي تساعدني)/.test(q)) {
    return reply([
      `👋 أهلاً بيك في ${db?.settings?.storeName || 'جنة ماركت'}! أنا «جنة»، مستشارتك الذكية — خبيرة إدارة سوبر ماركت أخدم متجرك باحترافية وإبداع، وأقدر أساعدك في:`,
      '• 📊 المبيعات والأرباح لأي فترة: «كم مبيعات اليوم؟» «ربح الشهر كام؟»',
      '• 📦 حالة صنف: «سعر اللبن كام؟» «المخزون قرب يخلص؟» «صلاحية الجبن؟»',
      '• 👥 الآجل والموردون: «مين عليه فلوس؟» «علينا كام للموردين؟»',
      '• 💰 الخزنة والمصروفات: «معايا كام في الخزنة؟» «مصروفات الشهر»',
      '• 🧭 التنقل والإجراءات: «افتح شاشة المخزون» «ضيف صنف اسمه كذا سعره 25» «زود مخزون كذا بـ 10»',
      '• 🧾 مراجعة الهوامش والخساير: «راجع هوامش الأصناف»',
      '• 📦 البضاعة الراكدة والطلبية المقترحة: «ايه البضاعة الراكدة؟» «اعمل لي طلبية»',
      '• 🧠 تحليل شامل: «حلل وضع المتجر»',
      '📷 وصوّر فاتورة مورد أو صنف بزر الكاميرا في المحادثة وهستخرج بياناته (مع نموذج سحابي مفعّل).',
      'اكتب أو املِ صوتاً 🎤 — وقولي «حللي وضع المحل» وهعملك تحليل كامل للمبيعات والمخزون والآجل والسيولة مع خطة تطوير عملية. ولو النموذج السحابي مفعّل هجاوبك بأسلوب أذكى على الأسئلة العامة كمان.',
    ].join('\n'), 'help');
  }

  if (/(روح|افتح|وجهني|خدني|اعرض|وريني|انتقل|هات).{0,30}/.test(q) && /(شاشه|صفحه|قسم|ال|ل)?\s*(كاشير|مخزون|عملاء|موردين|اصناف|منتجات|مبيعات|مشتريات|خزنه|تقارير|موظفين|اعدادات|لوحه)/.test(q)) {
    for (const [view, re] of VIEW_WORDS) {
      if (re.test(q)) {
        return reply(`🧭 تمام، بنقلك لشاشة ${view === 'pos' ? 'الكاشير' : 'المطلوبة'}…`, 'navigate', { actions: [{ type: 'navigate', view, label: 'فتح الشاشة ←' }] });
      }
    }
  }

  if (/صور|كاميرا|التقط|صوره/.test(q)) {
    return reply([
      '📷 تمام! اضغط زر الكاميرا 📷 في نافذة المحادثة وابعت الصورة:',
      '• صورة فاتورة مورد → هستخرج الأصناف والكميات والأسعار وأقترح عليك إضافتها أو تحديث مخزونها بأزرار تنفيذ.',
      '• صورة منتج → أحدد الصنف من كتالوجك وأقولك سعره ومخزونه.',
      'ملحوظة: تحليل الصور بيتم بالنموذج السحابي (Gemini/GPT-4o/Claude...) — لو مش مفعّل لسه، فعّل مفتاحه من الإعدادات (خطوة مجانية واحدة).',
    ].join('\n'), 'photo.help');
  }

  if (/(ضيف|اضف|سجل|دخل).{0,20}(منتج|صنف)/.test(q) || /(منتج|صنف) جديد/.test(q)) {
    const parsed = parseAddProduct(db, raw, q);
    const existing = products.find((p) => normalizeArabic(p.name) === normalizeArabic(parsed.name));
    if (existing) {
      return reply(`ℹ️ الصنف «${existing.name}» موجود بالفعل بسعر ${money(existing.price)} ومخزون ${num(numOf(existing.stock), 1)}. لو عايز تعدّل السعر أو المخزون قولي بصيغة أوضح أو عدّله من شاشة الأصناف.`, 'addProduct.exists');
    }
    if (parsed.name.length >= 2 && parsed.price > 0) {
      return reply([
        `📝 هضيف صنف جديد بالبيانات دي:`,
        `• الاسم: ${parsed.name} · السعر: ${money(parsed.price)} · التكلفة: ${money(parsed.cost)} · الكمية: ${num(parsed.stock, 0)}`,
        'راجِع البيانات واضغط «تنفيذ» للإضافة، أو عدّل الصيغة وقولي من تاني.',
      ].join('\n'), 'addProduct.draft', { actions: [{ type: 'addProduct', label: 'تنفيذ: إضافة الصنف ✓', payload: parsed }] });
    }
    return reply('📝 محتاج اسم الصنف وسعره على الأقل. مثال: «ضيف منتج اسمه لبن بخيره سعره 32 تكلفته 28 كميته 20».', 'addProduct.help');
  }

  if (/(صرفت|سجل مصروف|سجلت مصروف|دفعنا|ادفع مصروف)/.test(q)) {
    const parsed = parseAddExpense(raw, q);
    if (parsed.amount > 0) {
      return reply(`📝 هسجّل مصروف: «${parsed.title}» بمبلغ ${money(parsed.amount)} (تصنيف: ${parsed.category} — من الخزنة). اضغط «تنفيذ» للتسجيل.`, 'addExpense.draft', { actions: [{ type: 'addExpense', label: 'تنفيذ: تسجيل المصروف ✓', payload: { ...parsed, kind: 'مصروف', method: 'من الخزنة', date: today, notes: 'سُجّل عبر المساعد الذكي' } }] });
    }
    return reply('📝 اكتب المبلغ كمان، مثال: «صرفت 500 على صيانة الثلاجة».', 'addExpense.help');
  }

  if (/(زود|زوّد|نقص|قلل|عدّل مخزون|عدل مخزون|مخزون).{0,10}/.test(q) && /(زود|نقص|قلل|بقي|بقا|اصبح)/.test(q)) {
    const cand = findEntities(products, raw, 'name', 0.5)[0];
    const setMatch = /(?:بقي|بقا|اصبح|يصبح|يكون)\s*(\d+(?:\.\d+)?)/.exec(q);
    const nums = numbersIn(q);
    if (cand) {
      if (setMatch) {
        return reply(`📝 هضبط مخزون «${cand.e.name}» من ${num(numOf(cand.e.stock), 1)} إلى ${num(Number(setMatch[1]), 1)}. اضغط «تنفيذ» للتأكيد.`, 'adjustStock.draft', { actions: [{ type: 'adjustStock', label: 'تنفيذ: ضبط المخزون ✓', payload: { productId: cand.e.id, productName: cand.e.name, mode: 'set', setTo: Number(setMatch[1]) } }] });
      }
      if (nums.length) {
        const delta = /نقص|قلل/.test(q) ? -nums[0] : nums[0];
        return reply(`📝 ه${delta >= 0 ? 'زوّد' : 'نقّص'} مخزون «${cand.e.name}» بـ ${num(Math.abs(delta), 1)} (الحالي: ${num(numOf(cand.e.stock), 1)}). اضغط «تنفيذ» للتأكيد.`, 'adjustStock.draft', { actions: [{ type: 'adjustStock', label: 'تنفيذ: تعديل المخزون ✓', payload: { productId: cand.e.id, productName: cand.e.name, mode: 'add', delta } }] });
      }
    }
    return reply('📦 حدّد الصنف والكمية بوضوح، مثال: «زوّد مخزون اللبن بـ 10» أو «مخزون السكر بقى 5».', 'adjustStock.help');
  }


  // ─── صلاحيات التنفيذ الكاملة بالكلام (مقترحات بموافقة المستخدم بزر «تنفيذ» — لا تنفيذ صامت أبداً) ───
  if (/(ضيف|اضف|سجل).{0,18}(عميل|زبون)/.test(q) || /^عميل جديد/.test(q)) {
    const p = parseSmartPerson(raw);
    if (p.name && p.name.length >= 2) {
      const dup = arr(db, 'customers').find((c) => (p.phone && String(c.phone || '').replace(/\D/g, '') === String(p.phone).replace(/\D/g, '')) || normalizeArabic(c.name) === normalizeArabic(p.name));
      if (dup) return reply(`ℹ️ العميل «${dup.name}» موجود بالفعل عندك${dup.phone ? ` برقم ${dup.phone}` : ''} — لو عايز تعدّل بياناته افتح شاشة العملاء والموردين.`, 'addCustomer.exists');
      return reply(`📝 هضيف عميل جديد: «${p.name}»${p.phone ? ` — موبايل ${p.phone}` : ''}${p.balance ? ` — رصيد آجل ${money(p.balance)}` : ''}${p.creditLimit ? ` — حد ائتمان ${money(p.creditLimit)}` : ''}.\nاضغط «تنفيذ» للإضافة، أو عدّل الصيغة وقولي من تاني.`, 'addCustomer.draft', { actions: [{ type: 'addCustomer', label: 'تنفيذ: إضافة العميل ✓', payload: { name: p.name, phone: p.phone || '', address: p.address || '', company: '', email: '', balance: p.balance || 0, creditLimit: p.creditLimit || 0 } }] });
    }
    return reply('📝 قولي اسم العميل على الأقل، مثال: «ضيف عميل محمد علي 01012345678».', 'addCustomer.help');
  }

  if (/(ضيف|اضف|سجل).{0,18}(مورد|شركه)/.test(q)) {
    const p = parseSmartPerson(raw);
    if (p.name && p.name.length >= 2) {
      const dup = arr(db, 'suppliers').find((x) => (p.phone && String(x.phone || '').replace(/\D/g, '') === String(p.phone).replace(/\D/g, '')) || normalizeArabic(x.name) === normalizeArabic(p.name));
      if (dup) return reply(`ℹ️ المورد «${dup.name}» موجود بالفعل عندك — لو عايز تعدّل بياناته افتح شاشة العملاء والموردين.`, 'addSupplier.exists');
      return reply(`📝 هضيف مورد جديد: «${p.name}»${p.phone ? ` — موبايل ${p.phone}` : ''}${p.balance ? ` — مستحق له حالياً ${money(p.balance)}` : ''}.\nاضغط «تنفيذ» للإضافة، أو عدّل الصيغة وقولي من تاني.`, 'addSupplier.draft', { actions: [{ type: 'addSupplier', label: 'تنفيذ: إضافة المورد ✓', payload: { name: p.name, phone: p.phone || '', address: p.address || '', company: '', email: p.email || '', balance: p.balance || 0, creditLimit: 0 } }] });
    }
    return reply('📝 قولي اسم المورد على الأقل، مثال: «ضيف مورد شركة النيل 01012345678».', 'addSupplier.help');
  }

  if (/(ضيف|اضف|سجل).{0,18}(موظف|عامل|كاشير جديد|كاشيره)/.test(q)) {
    const p = parseSmartEmployee(raw);
    if (p.name && p.name.length >= 2) {
      const dup = arr(db, 'employees').find((e) => (p.phone && String(e.phone || '').replace(/\D/g, '') === String(p.phone).replace(/\D/g, '')) || normalizeArabic(e.name) === normalizeArabic(p.name));
      if (dup) return reply(`ℹ️ «${dup.name}» موجود بالفعل في الموظفين — لو عايز تعدّل بياناته افتح شاشة الموظفين.`, 'addEmployee.exists');
      return reply(`📝 هضيف موظف جديد: «${p.name}»${p.role ? ` — ${p.role}` : ''}${p.salary ? ` — راتب ${money(p.salary)}` : ''}${p.shift ? ` — وردية ${p.shift}` : ''}${p.phone ? ` — موبايل ${p.phone}` : ''}.\nاضغط «تنفيذ» للإضافة، أو عدّل الصيغة وقولي من تاني.`, 'addEmployee.draft', { actions: [{ type: 'addEmployee', label: 'تنفيذ: إضافة الموظف ✓', payload: { name: p.name, phone: p.phone || '', salary: p.salary || 0, role: p.role || 'بائع', shift: p.shift || 'صباحي' } }] });
    }
    return reply('📝 قولي اسم الموظف على الأقل، مثال: «ضيف موظف كريم سامي كاشير راتب 6000 صباحي».', 'addEmployee.help');
  }

  if (/(ضيف|اضف|اعمل|انشئ|أسس).{0,18}(تصنيف|قسم)/.test(q)) {
    const codeM = raw.match(/\d{4,}/);
    const nm = raw.replace(/ضيف|اضف|اعمل|انشئ|أنشئ|تصنيف|قسم|جديد|اضافه|إضافة/g, ' ').replace(/\d{4,}/g, ' ').replace(/[،:؛\-–—|]/g, ' ').replace(/\s+/g, ' ').trim();
    if (nm.length >= 2) {
      const dup = arr(db, 'categories').find((c) => normalizeArabic(c.name) === normalizeArabic(nm));
      if (dup) return reply(`ℹ️ التصنيف «${dup.name}» موجود بالفعل عندك.`, 'addCategory.exists');
      return reply(`📝 هضيف تصنيف جديد: «${nm}»${codeM ? ` — كود ${codeM[0]}` : ''} بأيقونة ${smartIcon(nm)}.\nاضغط «تنفيذ» للإضافة، أو عدّل الصيغة وقولي من تاني.`, 'addCategory.draft', { actions: [{ type: 'addCategory', label: 'تنفيذ: إضافة التصنيف ✓', payload: { name: nm, code: codeM ? codeM[0] : '', icon: smartIcon(nm) } }] });
    }
    return reply('📝 قولي اسم التصنيف، مثال: «ضيف تصنيف مشروبات غازية».', 'addCategory.help');
  }

  {
    const priceField = /تكلفه|تكلفة/.test(q) ? 'cost' : (/جمله|جملة/.test(q) ? 'wholesale' : (/سعر/.test(q) ? 'price' : null));
    if (priceField && /(خلي|اجعل|غير|عدل|بقي|بقينا|يكون|اصبح|يبقي|يبقى)/.test(q)) {
      const cand = findEntities(products, raw, 'name', 0.5)[0];
      const nums = numbersIn(q);
      if (cand && nums.length) {
        const fieldLabel = priceField === 'price' ? 'سعر البيع' : priceField === 'cost' ? 'سعر الشراء' : 'سعر الجملة';
        return reply(`📝 هخلي ${fieldLabel} «${cand.e.name}» يبقى ${money(nums[0])} (حالياً: ${money(priceField === 'price' ? cand.e.price : priceField === 'cost' ? cand.e.cost : cand.e.wholesale)}).\nاضغط «تنفيذ» للتأكيد.`, 'updateProduct.draft', { actions: [{ type: 'updateProduct', label: 'تنفيذ: تحديث الصنف ✓', payload: { productId: cand.e.id, productName: cand.e.name, [priceField]: nums[0] } }] });
      }
      return reply('📝 حدّد الصنف والسعر الجديد بوضوح، مثال: «خلي سعر اللبن 35».', 'updateProduct.help');
    }
  }

  if (/(سجل(ي)?|سدد(نا|ت)?|استلم(ت|نا)|قبض(ت|نا)|خد(ت|نا)|دفع(نا|ت)).{0,35}(دفعه|فلوس|مبلغ|سداد|تحصيل|لشركه|لمورد|من العميل|للعميل|لـ)/.test(q) || /سددنا|سددت/.test(q)) {
    const supHit = findEntities(arr(db, 'suppliers'), raw, 'name', 0.5)[0];
    const custHit = findEntities(arr(db, 'customers'), raw, 'name', 0.5)[0];
    const amt = numbersIn(q)[0];
    let partyType = null; let party = null;
    if (supHit && (/مورد|شركه|سدد/.test(q) || !custHit)) { partyType = 'supplier'; party = supHit.e; }
    else if (custHit) { partyType = 'customer'; party = custHit.e; }
    if (party && amt > 0) {
      const isSup = partyType === 'supplier';
      return reply(`📝 هسجّل ${isSup ? 'سداد' : 'دفعة'} ${isSup ? 'للمورد' : 'من العميل'} «${party.name}» بمبلغ ${money(amt)}${isSup ? ' من الخزنة' : ' في الخزنة'} (المستحق الحالي: ${money(party.balance || 0)}).\nاضغط «تنفيذ» للتسجيل.`, 'recordPayment.draft', { actions: [{ type: 'recordPayment', label: isSup ? 'تنفيذ: سداد المورد ✓' : 'تنفيذ: تسجيل دفعة العميل ✓', payload: { partyType, partyName: party.name, amount: amt } }] });
    }
    return reply('📝 قولي اسم العميل أو المورد والمبلغ بوضوح، مثال: «سجل دفعة من محمد علي 500» أو «سددنا لشركة النيل 1000».', 'recordPayment.help');
  }

  if (/(سجل|علم|علّم).{0,20}(حضور|غياب|اجازه|اجازة|حاضر|غايب)/.test(q)) {
    const empHit = findEntities(arr(db, 'employees'), raw, 'name', 0.4)[0];
    const status = /غايب|غياب/.test(q) ? 'غياب' : (/اجازه|اجازة/.test(q) ? 'إجازة' : 'حاضر');
    if (empHit) {
      return reply(`📝 هسجّل «${empHit.e.name}» ${status} النهارده.\nاضغط «تنفيذ» للتأكيد.`, 'setAttendance.draft', { actions: [{ type: 'setAttendance', label: 'تنفيذ: تسجيل الحضور ✓', payload: { employeeName: empHit.e.name, status } }] });
    }
    return reply('📝 قولي اسم الموظف والحالة بوضوح، مثال: «سجل حضور كريم سامي» أو «سجل غياب فلان».', 'setAttendance.help');
  }

  const productHit = findEntities(products, raw, 'name', 0.5)[0];
  if (productHit && /(سعر|اسعار|بكام|مخزون|كميه|رصيد|موجود|عندك|فيه|متوفر|صلاحيته|صلاحيه|تكلفه|تكلفته|بكام|بكام)/.test(q)) {
    const second = findEntities(products, raw, 'name', 0.5)[1];
    let text = productCard(productHit.e);
    if (second && second.e.id !== productHit.e.id && second.score >= productHit.score - 0.05 && second.score >= 0.9) {
      text += `\n• 🤔 يمكن تقصد كمان: «${second.e.name}» — قولي الاسم كاملاً لو هو المطلوب.`;
    }
    return reply(text, 'product.lookup');
  }

  const cashierHit = findEntities(arr(db, 'employees'), raw, 'name', 0.6)[0];
  if (cashierHit && /(كاشير|وردي|ورديه|اشتغل|شغله|مبيعاته|بيع قد ايه|عمل ايه)/.test(q)) {
    const mine = arr(db, 'sales').filter((s) => s.cashierId === cashierHit.e.id && dayOf(s) === today);
    const total = mine.reduce((a, s) => a + signedTotal(s), 0);
    const prof = mine.reduce((a, s) => a + signedProfit(s), 0);
    return reply([
      `🧾 وردية «${cashierHit.e.name}» اليوم:`,
      `• مبيعاته: ${money(round2(total))} من ${num(mine.filter((s) => s.type !== 'return').length, 0)} فاتورة (${num(mine.filter((s) => s.type === 'return').length, 0)} مرتجع) — ربح تقديري ${money(round2(prof))}.`,
    ].join('\n'), 'cashier.shift');
  }

  const customerHit = findEntities(arr(db, 'customers'), raw, 'name', 0.6)[0];
  if (customerHit && /(عليه|رصيده|مديون|تسديد|هيدفع|عليه كام)/.test(q)) {
    const c = customerHit.e;
    const lines = [`👤 «${c.name}»: عليه آجل ${money(c.balance)}.`];
    if (numOf(c.creditLimit) > 0) lines.push(`• حد الائتمان: ${money(c.creditLimit)}`);
    if (numOf(c.points) > 0) lines.push(`• نقاط الولاء: ${num(c.points, 0)} نقطة`);
    return reply(lines.join('\n'), 'customer.lookup', { actions: [{ type: 'navigate', view: 'people', label: 'فتح العملاء والموردين ←' }] });
  }

  const supplierHit = findEntities(arr(db, 'suppliers'), raw, 'name', 0.6)[0];
  if (supplierHit && /(مورد|مستحق|علينا|عليه|رصيده|للمورد)/.test(q)) {
    return reply(`🚚 «${supplierHit.e.name}»: مستحق له في حساب الموردين ${money(supplierHit.e.balance)}.`, 'supplier.lookup', { actions: [{ type: 'navigate', view: 'people', label: 'فتح العملاء والموردين ←' }] });
  }

  if (/(جمله|جملة)/.test(q) && /(مبيعات|بيعنا|بعت|بيع كام|فاتور|شغل)/.test(q)) return modeSalesAnswer('wholesale');
  if (/(تجزيه|تجزئة|تجزئه)/.test(q) && /(مبيعات|بيعنا|بعت|بيع كام|فاتور|شغل)/.test(q)) return modeSalesAnswer('retail');

  if (/مبيعات|بيعنا|بعت كام|بيع كام|دخل/.test(q)) {
    const focus = /ربح|ارباح|مكسب/.test(q) ? 'profit' : (/ضريب/.test(q) ? 'tax' : null);
    return salesAnswer(period, focus);
  }

  // ─── استفسارات مؤسسية سريعة (2.46): قيمة المخزون، حالة الضريبة والفترة، المعلّقة، النقاط، تحصيل اليوم، أوامر معلقة ───
  if (/(قيمه المخزون|قيمة المخزون|المخزون بكام|قيمه البضاعه|قيمة البضاعة|البضاعه اللي عندي بكام|راس المال في المخزون|رأس المال في المخزون)/.test(q)) {
    const units = round2(products.reduce((a, p) => a + numOf(p.stock), 0));
    const atCost = round2(products.reduce((a, p) => a + numOf(p.stock) * numOf(p.cost), 0));
    const atSale = round2(products.reduce((a, p) => a + numOf(p.stock) * numOf(p.price), 0));
    return reply([
      `🏭 قيمة المخزون الآن (${num(products.length, 0)} صنف · ${num(units, 0)} وحدة):`,
      `• بالتكلفة: ${money(atCost)} — ده رأس المال الواقف في المخزون`,
      `• بسعر البيع: ${money(atSale)} — هامش متوقع ${money(round2(atSale - atCost))} عند بيع الكل`,
    ].join('\n'), 'inventory.value', { actions: [{ type: 'navigate', view: 'inventory', label: 'فتح المخزون ←' }] });
  }

  if (/(اتسجلت ضريبياً|اتسجلت ضريبي|تسجيل ضريبي|قدمت الضريبه|قدمت الضريبة|الشهر اتقفل|الشهر مقفول|اتقفل محاسبي|الفتره المحاسبيه|الفترة المحاسبية|قفلنا الشهر|اقرار ضريبي|إقرار ضريبي|الضريبه اتدفعت|الضريبة اتدفعت)/.test(q)) {
    const thisMonth = today.slice(0, 7);
    const filedArr = Array.isArray(db?.settings?.vatFiledMonths) ? db.settings.vatFiledMonths : [];
    const closedArr = (Array.isArray(db?.settings?.closedPeriods) ? db.settings.closedPeriods : []).map((pp) => (typeof pp === 'string' ? pp : pp?.month)).filter(Boolean);
    const lines = [`🧾 حالة شهر ${thisMonth}:`];
    lines.push(`• الإقرار الضريبي: ${filedArr.includes(thisMonth) ? '✅ مُقدَّم ومسجّل كمورَّد' : '⏳ لم يُسجَّل بعد كمورَّد — بعد تقديمه علّمه من شاشة «التقارير»'}`);
    lines.push(`• الفترة المحاسبية: ${closedArr.includes(thisMonth) ? '🔒 مقفولة — محمية من التعديلات اللاحقة' : '🔓 مفتوحة — التسجيلات الجديدة تُضاف طبيعياً'}`);
    if (closedArr.length) lines.push(`• فترات مقفولة مسجلة: ${num(closedArr.length, 0)} شهر (أحدثها: ${[...closedArr].slice(-3).join('، ')})`);
    if (filedArr.length) lines.push(`• أشهر مُقرَّة ضريبياً: ${num(filedArr.length, 0)} شهر`);
    return reply(lines.join('\n'), 'period.status', { actions: [{ type: 'navigate', view: 'reports', label: 'فتح التقارير ←' }] });
  }

  if (/(فواتير معلقه|فواتير معلقة|فواتير متعلقه|فاتوره معلقه|فاتورة معلقة|البيلات المعلقه|فواتير هولد)/.test(q)) {
    const held = arr(db, 'heldBills');
    if (!held.length) return reply('🧾 مفيش فواتير معلقة حالياً — الكاشير مكمّل كل بيعه.', 'heldBills', { actions: [{ type: 'navigate', view: 'pos', label: 'فتح الكاشير ←' }] });
    const total = round2(held.reduce((a, b) => a + numOf(b.total), 0));
    const lines = [`🧾 فواتير معلقة (${num(held.length, 0)}) بقيمة إجمالية ${money(total)}:`];
    held.slice(0, 5).forEach((b) => lines.push(`• ${b.customerName || 'عميل نقدي'} — ${money(numOf(b.total))}${b.date ? ` (${dayOf(b)})` : ''}`));
    lines.push('افتح الكاشير لاستكمال أي فاتورة أو إلغائها.');
    return reply(lines.join('\n'), 'heldBills', { actions: [{ type: 'navigate', view: 'pos', label: 'فتح الكاشير ←' }] });
  }

  if (/اجمالي نقاط|نقاط العملاء كام|قيمه النقاط|النقاط اللي علينا|مجموع النقاط|نقاط كام عند العملاء/.test(q)) {
    const pv2 = numOf(db.settings?.pointValue);
    let ptsAll = 0;
    let holdersAll = 0;
    for (const c of arr(db, 'customers')) { const pp = numOf(c.points); if (pp > 0) { ptsAll += pp; holdersAll += 1; } }
    if (!ptsAll) return reply('⭐ مفيش نقاط مستحقة على العملاء حالياً — كل أرصدة النقاط صفر.', 'points.total');
    return reply(`⭐ إجمالي نقاط ولاء العملاء: ${num(ptsAll, 0)} نقطة مستحقة عند ${num(holdersAll, 0)} عميل — قيمتها الاستبدالية ${money(ptsAll * pv2)}. دي التزامات مستقبلية عند الاستبدال، مش نقد خارج دلوقتي.`, 'points.total', { actions: [{ type: 'navigate', view: 'people', label: 'فتح العملاء ←' }] });
  }

  if (/(نقاط[^؟?]{0,30}(كام|عنده|عندها|الولاء)|كام نقطه|نقاط الولاء)/.test(q)) {
    const hit = findEntities(arr(db, 'customers'), raw, 'name', 0.6)[0];
    if (hit) {
      const c = hit.e;
      const pts = numOf(c.points);
      const val = round2(pts * (numOf(db?.settings?.pointValue) || 1));
      return reply([
        `⭐ نقاط ولاء «${c.name}»: ${num(pts, 0)} نقطة — قيمتها الاستبدالية ${money(val)}.`,
        numOf(c.balance) > 0 ? `• وعليه آجل حالياً ${money(c.balance)}.` : '• حسابه خالص من الآجل ✅',
      ].join('\n'), 'customer.points', { actions: [{ type: 'navigate', view: 'people', label: 'فتح العملاء والموردين ←' }] });
    }
    return reply('⭐ قولي اسم العميل وأنا أقولك نقاطه وقيمتها، مثال: «نقاط محمد كام؟».', 'customer.points.help');
  }

  if (/(اوامر الشراء المعلقه|اوامر شراء معلقه|أوامر الشراء المعلقة|طلبات الشراء المعلقه|لسه ما استلمنا|ما استلمتش|بانتظار الاستلام|اوامر الشراء لسه|اوامر شراء لسه)/.test(q)) {
    const pending = arr(db, 'purchases').filter((p) => p.status !== 'مستلم');
    if (!pending.length) return reply('🚚 مفيش أوامر شراء معلقة — كل اللي اتطلب وصل وتم استلامه.', 'po.pending', { actions: [{ type: 'navigate', view: 'purchases', label: 'فتح المشتريات ←' }] });
    const supName = (id) => arr(db, 'suppliers').find((s) => s.id === id)?.name || '—';
    const total = round2(pending.reduce((a, p) => a + numOf(p.total), 0));
    const lines = [`🚚 أوامر شراء بانتظار الاستلام (${num(pending.length, 0)}) بقيمة ${money(total)}:`];
    pending.slice(0, 6).forEach((p) => lines.push(`• ${p.poNo || 'أمر شراء'} — ${supName(p.supplierId)} · ${money(numOf(p.total))} · الحالة: ${p.status || 'بانتظار الاعتماد'}`));
    return reply(lines.join('\n'), 'po.pending', { actions: [{ type: 'navigate', view: 'purchases', label: 'فتح المشتريات ←' }] });
  }

  if (/(اتحصل كام|اتحصّل كام|كم اتحصل|استلمنا كام من العملاء|قبضنا كام النهارده|تحصيلات النهارده|تحصيلات النهاردة|لمينا كام)/.test(q)) {
    const pays = arr(db, 'cashPayments').filter((p) => p.partyType === 'customer' && dayOf(p) === today);
    const total = round2(pays.reduce((a, p) => a + numOf(p.amount), 0));
    return reply(`💵 تحصيلات العملاء النهارده: ${money(total)} من ${num(pays.length, 0)} دفعة نقدية دخلت الخزنة.`, 'collections.today', { actions: [{ type: 'navigate', view: 'treasury', label: 'فتح الخزنة ←' }] });
  }

  // ─── نوايا ذكية موسّعة (2.47) ───
  if (/اكبر عميل مديون|اكبر مديون|اعلى مديونه|اعلى مديونيه|اكبر اجل|مين اكبر واحد عليه|اكتر عميل عليه اجل/.test(q)) {
    const debtors = arr(db, 'customers').filter((c) => numOf(c.balance) > 0).sort((a, b) => numOf(b.balance) - numOf(a.balance));
    if (!debtors.length) return reply('✅ مفيش أي عميل عليه آجل حالياً — الديون صفر والسيولة نضيفة!', 'customer.topdebt');
    const totalDebt = debtors.reduce((a, c) => a + numOf(c.balance), 0);
    const lines = debtors.slice(0, 5).map((c, i) => `${i + 1}. «${c.name}» — عليه ${money(c.balance)}${numOf(c.creditLimit) > 0 ? ` من حد ائتمان ${money(c.creditLimit)}` : ''}`);
    return reply([`👤 أكبر العملاء المديونين (إجمالي الآجل ${money(totalDebt)}):`, ...lines, '', 'عايز تفاصيل عميل معين؟ قولي اسمه وهجيبلك رصيده وآخر حركاته.'].join('\n'), 'customer.topdebt', { actions: [{ type: 'navigate', view: 'people', label: 'فتح العملاء ←' }] });
  }

  if (/مصاريف الشهر|مصروفات الشهر|صرفنا كام في الشهر|مصاريف الشهر ده|صرفنا كام الشهر ده/.test(q)) {
    const prefixM = todayStr().slice(0, 7);
    const expsM = arr(db, 'expenses').filter((e) => String(e.date || '').startsWith(prefixM) && e.kind !== 'إيراد');
    if (!expsM.length) return reply('🧾 لسه مفيش مصاريف متسجلة الشهر ده — الصرف صفر حتى الآن.', 'expenses.month', { actions: [{ type: 'navigate', view: 'treasury', label: 'تسجيل مصروف ←' }] });
    const totalM = round2(expsM.reduce((a, e) => a + numOf(e.amount), 0));
    const byCat = new Map();
    for (const e of expsM) { const k = e.category || e.name || 'أخرى'; byCat.set(k, (byCat.get(k) || 0) + numOf(e.amount)); }
    const topCats = [...byCat.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
    return reply([`💸 مصاريف شهر ${prefixM} حتى الآن: ${money(totalM)} من ${num(expsM.length, 0)} عملية.`, ...topCats.map(([n, v], i) => `${i + 1}. ${n}: ${money(v)}`)].join('\n'), 'expenses.month', { actions: [{ type: 'navigate', view: 'treasury', label: 'فتح الخزنة والمصروفات ←' }] });
  }

  if (/احسن موظف|افضل موظف|احسن بائع|افضل بائع|ترتيب الموظفين|مبيعات الموظفين|مين احسن واحد بيبيع/.test(q)) {
    const aggE = new Map();
    for (const s of arr(db, 'sales')) {
      if (!period.test(dayOf(s))) continue;
      const cid = s.cashierId || '';
      if (!cid) continue;
      const cur = aggE.get(cid) || { sales: 0, profit: 0, n: 0 };
      cur.sales += signedTotal(s);
      cur.profit += signedProfit(s);
      cur.n += 1;
      aggE.set(cid, cur);
    }
    if (!aggE.size) return reply(`👨‍💼 لسه مفيش مبيعات منسوبة لكاشير (${period.label}) — اختر الكاشير عند البيع وهظهرلك الترتيب هنا.`, 'employees.rank');
    const nameOfE = (id) => arr(db, 'employees').find((e) => e.id === id)?.name || 'موظف';
    const medals = ['🥇', '🥈', '🥉', '4️⃣', '5️⃣'];
    const rankedE = [...aggE.entries()].sort((a, b) => b[1].sales - a[1].sales).slice(0, 5);
    return reply([`🏆 ترتيب الموظفين بالمبيعات (${period.label}):`, ...rankedE.map(([id, v], i) => `${medals[i] || '•'} «${nameOfE(id)}» — مبيعات ${money(v.sales)} · ربح ${money(v.profit)} · ${num(v.n, 0)} فاتورة`)].join('\n'), 'employees.rank', { actions: [{ type: 'navigate', view: 'employees', label: 'فتح الموظفين ←' }] });
  }

  if (/(هوامش الاصناف|هوامش الأصناف|هوامش الربح|اصناف خاسره|أصناف خاسرة|اصناف خاسرة|راجع الاسعار|راجع الأسعار|تحت التكلفه|تحت التكلفة|اسعار غلط|أسعار غلط)/.test(q)) {
    const priced = products.filter((p) => numOf(p.cost) > 0 && numOf(p.price) > 0);
    const marginOf = (p) => ((numOf(p.price) - numOf(p.cost)) / numOf(p.price)) * 100;
    const losers = priced.filter((p) => numOf(p.price) <= numOf(p.cost)).sort((a, b) => (numOf(b.stock) * numOf(b.cost)) - (numOf(a.stock) * numOf(a.cost)));
    const thin = priced.filter((p) => marginOf(p) > 0 && marginOf(p) < 12).sort((a, b) => marginOf(a) - marginOf(b));
    const badW = priced.filter((p) => numOf(p.wholesale) > numOf(p.price));
    if (!losers.length && !thin.length && !badW.length) return reply('✅ هوامش الربح سليمة — مفيش صنف بيتباع بخسارة ولا بهامش ضعيف أقل من 12%، وأسعار الجملة كلها أقل من القطاعي. زي الفل!', 'margin.audit', { actions: [{ type: 'navigate', view: 'products', label: 'فتح الأصناف ←' }] });
    const lines = ['🧾 مراجعة هوامش الربح للأصناف:'];
    if (losers.length) {
      lines.push(`• 🔴 ${num(losers.length, 0)} صنف بيتباع بالتكلفة أو بخسارة:`);
      losers.slice(0, 6).forEach((p) => lines.push(`   - ${p.name}: بيع ${money(p.price)} · تكلفة ${money(p.cost)} — سعر مقترح للبيع ${money(Math.ceil(numOf(p.cost) * 1.3))}`));
    }
    if (thin.length) {
      lines.push(`• 🟠 ${num(thin.length, 0)} صنف هامشه أقل من 12% (الأضعف):`);
      thin.slice(0, 5).forEach((p) => lines.push(`   - ${p.name}: هامش ${num(marginOf(p), 1)}% (بيع ${money(p.price)} · تكلفة ${money(p.cost)})`));
    }
    if (badW.length) lines.push(`• ⚠️ ${num(badW.length, 0)} صنف سعر جملته أعلى من بيع القطاعي: ${badW.slice(0, 3).map((p) => p.name).join('، ')}.`);
    lines.push('💡 عدّل الأسعار من شاشة الأصناف — المقترحات محسوبة بهامش ~30% فوق التكلفة عشان مصاريفك ورجيعك يطلعوا منها.');
    return reply(lines.join('\n'), 'margin.audit', { actions: [{ type: 'navigate', view: 'products', label: 'مراجعة الأسعار ←' }] });
  }

  if (/ربح|ارباح|مكسب|هامش/.test(q)) return salesAnswer(period, 'profit');
  if (/ضريب/.test(q)) return salesAnswer(period, 'tax');

  if (/(اكثر|اكتر|احسن|افضل) مبيع/.test(q) || /الاكثر مبيعا|اكثر المنتجات|احسن منتج|ترتيب/.test(q)) {
    const per = hasPeriodWord(q) ? period : periodOf('الشهر');
    const top = productSalesAgg(db, per.test).sort((a, b) => b.revenue - a.revenue).slice(0, 7);
    if (!top.length) return reply(`🏆 لا توجد مبيعات مسجلة ${per.label} بعد.`, 'topProducts');
    const lines = [`🏆 الأكثر مبيعاً ${per.label}:`];
    top.forEach((t, i) => lines.push(`${i + 1}) ${t.name} — ${num(t.qty, 1)} وحدة — ${money(round2(t.revenue))}`));
    return reply(lines.join('\n'), 'topProducts');
  }

  if (/(طلبيه|طلبية|اعمل لي طلب|اعملي طلب|جهز لي طلب|اطلب لي|قائمه مشتريات|قائمة مشتريات|مشتريات مقترحه|مشتريات مقترحة)/.test(q)) {
    const plan = reorderPlan(db).slice().sort((a, b) => (b.suggest * numOf(b.p.cost)) - (a.suggest * numOf(a.p.cost)));
    if (!plan.length) return reply('✅ مخزونك متوازن حالياً — مفيش حاجة مستعجلة للطلب. وقت ما تحتاجي اطلبي تاني وهحسبهالك من سرعة البيع على طول.', 'order.proposal', { actions: [{ type: 'navigate', view: 'purchases', label: 'فتح المشتريات ←' }] });
    let totalCost = 0;
    const lines = [`🧾 طلبية مقترحة جاهزة للتسجيل (${num(plan.length, 0)} صنف) — محسوب من سرعة بيع آخر ٣٠ يوم وحد إعادة الطلب:`];
    plan.slice(0, 10).forEach((r) => {
      const c = numOf(r.p.cost);
      if (c > 0) totalCost += r.suggest * c;
      lines.push(`• ${r.p.name}: اطلب ${num(r.suggest, 0)} ${r.p.unit || 'قطعة'}${c > 0 ? ` — ~${money(round2(r.suggest * c))}` : ' — بسعر المورد'}`);
    });
    if (plan.length > 10) lines.push(`• و${num(plan.length - 10, 0)} صنف تاني هتلاقيه في شاشة المخزون.`);
    lines.push(`💰 إجمالي الطلبية التقديري: ${money(round2(totalCost))} بأسعار التكلفة الحالية — أكّد السعر مع المورد وقت التسجيل.`);
    return reply(lines.join('\n'), 'order.proposal', { actions: [{ type: 'navigate', view: 'purchases', label: 'تسجيل الطلبية ←' }, { type: 'navigate', view: 'inventory', label: 'تفاصيل المخزون ←' }] });
  }

  if (/قرب يخلص|هيخلص|مخزون منخفض|نافد|ناقص في المخزون|اعاده طلب|إعادة طلب|محتاج اطلب|اطلب ايه|نازله/.test(q) || (/مخزون/.test(q) && /منخفض|قرب|نفد|خلص/.test(q))) {
    const plan = reorderPlan(db);
    if (!plan.length) return reply('✅ المخزون بأمان — لا توجد أصناف نافدة أو قريبة على النفاد حالياً.', 'lowStock', { actions: [{ type: 'navigate', view: 'inventory', label: 'فتح المخزون ←' }] });
    const lines = [`📦 أصناف قربت تخلص أو نافدة (${num(plan.length, 0)}):`];
    plan.slice(0, 12).forEach((r) => {
      const when = Number.isFinite(r.daysLeft)
        ? (r.daysLeft <= 0 ? 'نافد فعلياً' : `يكفي ~${num(r.daysLeft, 0)} يوم بالمعدل الحالي`)
        : r.alerts.map((a) => a.label).join('، ');
      lines.push(`• ${r.p.name}: متبقي ${num(r.stock, 1)} — ${when} — اقترح طلب ${num(r.suggest, 0)} ${r.p.unit || 'قطعة'}`);
    });
    lines.push('💡 المقترح محسوب من معدل مبيعات آخر 30 يوم + حد إعادة الطلب.');
    return reply(lines.join('\n'), 'lowStock.reorder', { actions: [{ type: 'navigate', view: 'inventory', label: 'فتح المخزون ←' }, { type: 'navigate', view: 'purchases', label: 'تسجيل طلبية شراء ←' }] });
  }

  if (/صلاحيه|صلاحية|منتهي|هينتهي|قرب ينتهي|انتهاء/.test(q)) {
    const list = products
      .filter((p) => p.expiry)
      .map((p) => ({ p, d: daysUntil(p.expiry) }))
      .filter((x) => x.d <= 30)
      .sort((a, b) => a.d - b.d);
    if (!list.length) return reply('✅ لا توجد أصناف منتهية أو قريبة من انتهاء الصلاحية (خلال 30 يوماً).', 'expiry', { actions: [{ type: 'navigate', view: 'inventory', label: 'فتح المخزون ←' }] });
    const lines = ['⏰ تنبيهات الصلاحية (خلال 30 يوماً أو منتهية):'];
    list.slice(0, 12).forEach(({ p, d }) => {
      lines.push(`• ${p.name}: ينتهي ${p.expiry} (${d < 0 ? `منتهي من ${num(-d, 0)} يوم` : d === 0 ? 'اليوم!' : `بعد ${num(d, 0)} يوم`}) — مخزون ${num(numOf(p.stock), 1)}`);
    });
    return reply(lines.join('\n'), 'expiry', { actions: [{ type: 'navigate', view: 'inventory', label: 'معالجة الصلاحية ←' }] });
  }

  if (/مين عليه|عليهم ايه|مديون|ديون العملاء|اجل العملاء|آجل العملاء|المديونين/.test(q) || (/اجل|آجل/.test(q) && /مين|عليهم|عملاء|ديون/.test(q))) {
    const debtors = arr(db, 'customers').filter((c) => numOf(c.balance) > 0).sort((a, b) => numOf(b.balance) - numOf(a.balance));
    const total = debtors.reduce((a, c) => a + numOf(c.balance), 0);
    if (!debtors.length) return reply('✅ مفيش آجل مستحق على أي عميل دلوقتي — الدنيا روقان.', 'debtors');
    const lines = [`👥 إجمالي الآجل اللي على العملاء: ${money(round2(total))} (${num(debtors.length, 0)} عميل):`];
    debtors.slice(0, 8).forEach((c) => {
      const near = numOf(c.creditLimit) > 0 && numOf(c.balance) >= numOf(c.creditLimit) * 0.8;
      lines.push(`• ${c.name}: ${money(c.balance)}${near ? ' — ⚠️ قرب حد الائتمان' : ''}`);
    });
    if (debtors.length > 8) lines.push(`• و${num(debtors.length - 8, 0)} عميل آخر…`);
    return reply(lines.join('\n'), 'debtors', { actions: [{ type: 'navigate', view: 'people', label: 'فتح حسابات العملاء ←' }] });
  }

  if (/مستحق|علينا|للموردين|حساب الموردين|مديون/.test(q) && /مورد/.test(q)) {
    const list = arr(db, 'suppliers').filter((s) => numOf(s.balance) > 0).sort((a, b) => numOf(b.balance) - numOf(a.balance));
    const total = list.reduce((a, s) => a + numOf(s.balance), 0);
    if (!list.length) return reply('✅ لا يوجد أي مستحق للموردين حالياً — كل الحسابات خالصة.', 'payables');
    const lines = [`🚚 إجمالي المستحق للموردين: ${money(round2(total))}:`];
    list.slice(0, 8).forEach((s) => lines.push(`• ${s.name}: ${money(s.balance)}`));
    return reply(lines.join('\n'), 'payables', { actions: [{ type: 'navigate', view: 'people', label: 'فتح حسابات الموردين ←' }] });
  }

  if (/توقع.*سيوله|توقعات.*سيوله|سيوله.*توقع|تدفق نقدي|كاش فلو|هقدر ادفع|وضع السيوله|خطه السيوله|سيوله الشهر/.test(q)) {
    const tNow = todayStr();
    const from30 = addDays(tNow, -29);
    const coll30 = arr(db, 'cashPayments').filter((p) => p.partyType === 'customer' && dayOf(p) >= from30 && dayOf(p) <= tNow).reduce((a, p) => a + numOf(p.amount), 0);
    const exp30 = arr(db, 'expenses').filter((e) => String(e.date || '') >= from30 && String(e.date || '') <= tNow && e.kind !== 'إيراد').reduce((a, e) => a + numOf(e.amount), 0);
    const avgColl = coll30 / 30;
    const avgExp = exp30 / 30;
    const netDaily = round2(avgColl - avgExp);
    const payables = arr(db, 'suppliers').reduce((a, s) => a + (numOf(s.balance) > 0 ? numOf(s.balance) : 0), 0);
    const arrears = arr(db, 'customers').reduce((a, c) => a + (numOf(c.balance) > 0 ? numOf(c.balance) : 0), 0);
    const balNow = safeBalanceLocal(db);
    const coverDays = netDaily > 0 && payables > 0 ? Math.round(payables / netDaily) : null;
    const verdict = coverDays !== null
      ? `بوتيرة التحصيل الحالية تقدر تغطي مستحقات الموردين في ~${num(coverDays, 0)} يوم من صافي التدفق — بشرط انتظام تحصيل الآجل.`
      : (payables === 0
        ? 'مفيش مستحقات موردين مفتوحة — السيولة مرتاحة من ناحية الموردين.'
        : 'المستحقات أعلى من صافي التدفق الحالي — سرّع تحصيل آجل العملاء قبل أي طلبات كبيرة جديدة.');
    return reply([
      '🔮 توقع السيولة (بناءً على آخر ٣٠ يوم):',
      `• متوسط تحصيلات العملاء يومياً: ${money(avgColl)} · متوسط المصروفات يومياً: ${money(avgExp)} · صافي متوقع: ${money(netDaily)} يومياً.`,
      `• الخزنة الآن: ${money(balNow)} · مستحق للموردين: ${money(payables)} · آجل قابل للتحصيل عند العملاء: ${money(arrears)}.`,
      `• ${verdict}`,
    ].join('\n'), 'cash.forecast', { actions: [{ type: 'navigate', view: 'treasury', label: 'فتح الخزنة ←' }] });
  }

  if (/خزنه|خزنة|سيوله|كاش معايا|معايا كام|رصيد الخزنه|النقديه/.test(q)) {
    const bal = safeBalanceLocal(db);
    const cashToday = arr(db, 'sales').filter((s) => dayOf(s) === today && s.payment === 'نقدي').reduce((a, s) => a + signedTotal(s), 0);
    const expToday = arr(db, 'expenses').filter((e) => e.date === today && e.method === 'من الخزنة').reduce((a, e) => a + (e.kind === 'إيراد' ? -numOf(e.amount) : numOf(e.amount)), 0);
    const collected = arr(db, 'cashPayments').filter((p) => p.partyType === 'customer' && dayOf(p) === today).reduce((a, p) => a + numOf(p.amount), 0);
    return reply([
      `💰 معاك في الخزنة نقداً دلوقتي: ${money(bal)}`,
      `• دخل اليوم نقداً: مبيعات ${money(round2(cashToday))} + تحصيل آجل ${money(round2(collected))}`,
      `• خرج اليوم من الخزنة: ${money(round2(expToday))} مصروفات وإيرادات`,
    ].join('\n'), 'treasury', { actions: [{ type: 'navigate', view: 'treasury', label: 'فتح الخزنة ←' }] });
  }

  if (/مصروفات|مصاريف|صرفنا/.test(q)) {
    const list = arr(db, 'expenses').filter((e) => period.test(String(e.date || '').slice(0, 10)) && e.kind !== 'إيراد');
    const total = list.reduce((a, e) => a + numOf(e.amount), 0);
    const byCat = new Map();
    list.forEach((e) => byCat.set(e.category || 'أخرى', (byCat.get(e.category || 'أخرى') || 0) + numOf(e.amount)));
    const lines = [`🧾 مصروفات ${period.label}: ${money(round2(total))} (${num(list.length, 0)} بند):`];
    [...byCat.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).forEach(([c, v]) => lines.push(`• ${c}: ${money(round2(v))}`));
    return reply(lines.join('\n'), 'expenses', { actions: [{ type: 'navigate', view: 'treasury', label: 'فتح المصروفات ←' }] });
  }

  if (/مشتريات|اشترينا|اوامر شراء|طلبات شراء|استلام/.test(q)) {
    const pending = arr(db, 'purchases').filter((p) => p.status === 'قيد الانتظار');
    const thisMonth = arr(db, 'purchases').filter((p) => periodOf('الشهر').test(dayOf(p)));
    const lines = [
      `🚚 المشتريات: ${num(pending.length, 0)} أمر قيد الانتظار.`,
      `• استلمنا هذا الشهر ${num(thisMonth.length, 0)} أمر بقيمة ${money(round2(thisMonth.reduce((a, p) => a + numOf(p.total), 0)))}.`,
    ];
    const last = [...arr(db, 'purchases')].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))[0];
    if (last) lines.push(`• آخر أمر: ${last.poNo || ''} بتاريخ ${dayStrOf(last.date)} بقيمة ${money(last.total)} (${last.status || ''}).`);
    return reply(lines.join('\n'), 'purchases', { actions: [{ type: 'navigate', view: 'purchases', label: 'فتح المشتريات ←' }] });
  }

  if (/مرتجع|مرتجعات|رجعنا/.test(q)) {
    const s = summarizeSales(db, period.test);
    return reply(`↩️ مرتجعات ${period.label}: ${num(s.rets.length, 0)} عملية بقيمة ${money(s.returnsValue)} (مخصومة أصلاً من صافي المبيعات).`, 'returns', { actions: [{ type: 'navigate', view: 'sales', label: 'فتح المبيعات ←' }] });
  }

  if (/حضور|حاضرين|غياب|غايب/.test(q)) {
    const att = db?.attendance?.[today] || {};
    const marked = arr(db, 'employees').filter((e) => att[e.id]).map((e) => `${e.name}: ${att[e.id]}`);
    const unmarked = arr(db, 'employees').filter((e) => !att[e.id]).map((e) => e.name);
    const lines = [`👔 حضور اليوم (${today}):`];
    if (marked.length) marked.forEach((m) => lines.push(`• ${m}`));
    else lines.push('• لم يتم تسجيل حضور بعد اليوم.');
    if (unmarked.length) lines.push(`• لم يُسجَّل لهم حضور: ${unmarked.join('، ')}`);
    return reply(lines.join('\n'), 'attendance', { actions: [{ type: 'navigate', view: 'employees', label: 'فتح الموظفين ←' }] });
  }

  if (/الساعه كام|الساعة كام|التاريخ|انهارده كام|اليوم ايه|يوم ايه/.test(q)) {
    const now = new Date();
    const dateText = new Intl.DateTimeFormat('ar-EG', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(now);
    const timeText = new Intl.DateTimeFormat('ar-EG', { hour: 'numeric', minute: '2-digit' }).format(now);
    return reply(`🕰️ النهاردة ${dateText} — والساعة الآن ${timeText}.`, 'clock');
  }

  if (/(راكد|ركود|مش بيتباع|مش بتتباع|بطيء الحركه|بطيء الحركة|بضاعه راكده|بضاعة راكدة|مخزون ميت|تصريف المخزون)/.test(q)) {
    const last = lastSaleDays(db);
    const dead = products
      .filter((p) => numOf(p.stock) > 0 && (!last.get(p.id) || last.get(p.id) < addDays(today, -45)))
      .map((p) => ({ p, lastDay: last.get(p.id) || null, val: round2(numOf(p.stock) * numOf(p.cost)) }))
      .sort((a, b) => b.val - a.val);
    if (!dead.length) return reply('✅ مفيش بضاعة راكدة — كل الأصناف اللي مخزونها موجود اتباعت خلال آخر ٤٥ يوم. حركة مخزون ممتازة، كمّلي كده!', 'deadStock', { actions: [{ type: 'navigate', view: 'inventory', label: 'فتح المخزون ←' }] });
    const totalVal = round2(dead.reduce((a, x) => a + x.val, 0));
    const lines = [`📦 بضاعة راكدة بدون بيع من ٤٥ يوم (${num(dead.length, 0)} صنف) — قيمة تكلفتها ${money(totalVal)} واقفة في المخزون:`];
    dead.slice(0, 8).forEach((x) => {
      const since = x.lastDay ? `آخر بيع من ${num(-daysUntil(x.lastDay), 0)} يوم` : 'لم يُبع من قبل';
      lines.push(`• ${x.p.name}: مخزون ${num(numOf(x.p.stock), 1)} ${x.p.unit || 'قطعة'} (${since}) — رابط رأس مال ${money(x.val)}`);
    });
    lines.push('💡 اقتراحي: نزّل الأوائل في عرض تصريفي أو خصم خفيف، ومتشتريش منها تاني إلا لما تتحرك.');
    return reply(lines.join('\n'), 'deadStock', { actions: [{ type: 'navigate', view: 'inventory', label: 'فتح المخزون ←' }, { type: 'navigate', view: 'products', label: 'مراجعة الأصناف ←' }] });
  }

  if (/حلل|تحليل|تقييم|ملخص|الوضع|نصيحه|نصايح|تقرير اليوم|ايه الاخبار|وضع المتجر/.test(q)) {
    const sT = summarizeSales(db, periodOf('').test);
    const sY = summarizeSales(db, (d) => d === addDays(today, -1));
    const sM = summarizeSales(db, periodOf('الشهر').test);
    const plan = reorderPlan(db);
    const urgent = plan.filter((r) => !Number.isFinite(r.daysLeft) || r.daysLeft <= 7);
    const expSoon = products.filter((p) => p.expiry && daysUntil(p.expiry) < 0);
    const last = lastSaleDays(db);
    const dead = products.filter((p) => numOf(p.stock) > 0 && (!last.get(p.id) || last.get(p.id) < addDays(today, -30)));
    const deadValue = round2(dead.reduce((a, p) => a + numOf(p.stock) * numOf(p.cost), 0));
    const debtTotal = round2(arr(db, 'customers').reduce((a, c) => a + Math.max(0, numOf(c.balance)), 0));
    const payTotal = round2(arr(db, 'suppliers').reduce((a, s) => a + Math.max(0, numOf(s.balance)), 0));
    const lines = [`👩‍💼 تحليل «جنة» الاستشاري — ${db?.settings?.storeName || 'جنة ماركت'} (من بيانات جهازك، بدون إنترنت):`];
    const deltaPct = sY.net > 0 ? ((sT.net - sY.net) / sY.net) * 100 : 0;
    lines.push(`• مبيعات النهارده ${money(sT.net)} بربح ${money(sT.profit)} (${num(sT.count, 0)} فاتورة)${sY.count ? ` — ${deltaPct >= 0 ? '⬆️ أعلى من أمس بـ' : '⬇️ أقل من أمس بـ'} ${num(Math.abs(deltaPct), 0)}%` : ''}.`);
    lines.push(`• هذا الشهر: ${money(sM.net)} بربح ${money(sM.profit)} · الخزنة الآن: ${money(safeBalanceLocal(db))}.`);
    if (urgent.length) lines.push(`• 🚨 ${num(urgent.length, 0)} صنف يحتاج طلب عاجل (أولهم: ${urgent.slice(0, 3).map((r) => r.p.name).join('، ')}).`);
    if (expSoon.length) lines.push(`• ⏰ ${num(expSoon.length, 0)} صنف منتهي الصلاحية يحتاج معالجة فورية.`);
    const soon7 = products.filter((p) => p.expiry && daysUntil(p.expiry) >= 0 && daysUntil(p.expiry) <= 7);
    if (soon7.length) lines.push(`• ⏳ ${num(soon7.length, 0)} صنف صلاحيته خلال أسبوع (${soon7.slice(0, 3).map((p) => p.name).join('، ')}${soon7.length > 3 ? '…' : ''}) — رتّب عرض أو تصريف سريع قبل ما تتلف.`);
    const losersN = products.filter((p) => numOf(p.cost) > 0 && numOf(p.price) > 0 && numOf(p.price) <= numOf(p.cost)).length;
    if (losersN) lines.push(`• 🔴 ${num(losersN, 0)} صنف بيتباع بالتكلفة أو بخسارة — اسأليني «راجع هوامش الأصناف» وأنا أظبطلك الأسعار المقترحة.`);
    const topDebtor = arr(db, 'customers').filter((c) => numOf(c.balance) > 0).sort((a, b) => numOf(b.balance) - numOf(a.balance))[0];
    if (topDebtor) lines.push(`• 👤 أكبر مديون: «${topDebtor.name}» عليه ${money(topDebtor.balance)} — تحصيله يحرّك السيولة.`);
    const dynSuggestions = ['اطلب ايه؟', 'مين عليه آجل؟'];
    if (losersN) dynSuggestions.push('راجع هوامش الأصناف');
    if (dead.length) dynSuggestions.push('ايه البضاعة الراكدة؟');
    dynSuggestions.push('صلاحية ايه قربت؟', 'كم ربح الشهر؟');
    if (debtTotal > 0) lines.push(`• 👥 آجل مستحق على العملاء: ${money(debtTotal)} — تابع التحصيل أولاً بأول.`);
    if (payTotal > 0) lines.push(`• 🚚 مستحق للموردين: ${money(payTotal)}.`);
    if (dead.length) lines.push(`• 📦 بضاعة راكدة (بدون بيع +30 يوم): ${num(dead.length, 0)} صنف بقيمة تكلفة ${money(deadValue)} — فكّر في عرض أو خصم لتصريفها.`);
    const top = productSalesAgg(db, periodOf('الشهر').test).sort((a, b) => b.profit - a.profit)[0];
    if (top) lines.push(`• 🏆 الأعلى ربحاً هذا الشهر: «${top.name}» (+${money(round2(top.profit))}).`);
    lines.push('💡 إن أردت التعمق في أي بند، اسأليني مثل: «مين عليه آجل؟» أو «اطلب ايه؟» — أنا جاهزة.');
    return reply(lines.join('\n'), 'insights', { suggestions: dynSuggestions.slice(0, 6) });
  }

  // ─── مهارات موسّعة 2.59: أرخص/أغلى صنف، عدد الأصناف، أعلى هامش، أكبر مورد، وإغلاق ودود ───
  if (/(ارخص صنف|ارخص منتج|ارخص حاجه|اغلي صنف|اغلي منتج|اغلي حاجه|اعلي سعر|اقل سعر)/.test(q)) {
    const cheap = /ارخص|اقل سعر/.test(q);
    const priced = products.filter((p) => numOf(p.price) > 0);
    if (!priced.length) return reply('🏷️ لسه مفيش أسعار بيع مسجلة لأي صنف — سجّل الأسعار الأول من شاشة الأصناف وهقولك على طول.', 'product.extremes');
    const sorted = [...priced].sort((a, b) => cheap ? numOf(a.price) - numOf(b.price) : numOf(b.price) - numOf(a.price));
    const top = sorted[0];
    const marginTxt = numOf(top.cost) > 0 && numOf(top.price) > 0 ? ` (تكلفة ${money(top.cost)} · هامش ${(((numOf(top.price) - numOf(top.cost)) / numOf(top.price)) * 100).toFixed(1)}%)` : (numOf(top.cost) > 0 ? ` (تكلفة ${money(top.cost)})` : '');
    return reply([
      `🏷️ ${cheap ? 'أرخص' : 'أغلى'} صنف عندك بسعر البيع: «${top.name}» بـ ${money(top.price)}${marginTxt}.`,
      `• مخزونه الحالي: ${num(numOf(top.stock), 1)} ${top.unit || 'قطعة'}${sorted[1] ? ` · اللي بعده: «${sorted[1].name}» بـ ${money(sorted[1].price)}` : ''}.`,
    ].join('\n'), 'product.extremes', { actions: [{ type: 'navigate', view: 'products', label: 'فتح الأصناف ←' }] });
  }

  if (/(كام صنف عندنا|عندنا كام صنف|عدد الاصناف|اجمالي الاصناف|كام منتج عندنا|عندنا كام منتج)/.test(q)) {
    const units = round2(products.reduce((a, p) => a + numOf(p.stock), 0));
    return reply(`📦 عندك ${num(products.length, 0)} صنف نشط في المخزون بإجمالي ${num(units, 1)} وحدة.`, 'products.count', { actions: [{ type: 'navigate', view: 'inventory', label: 'فتح المخزون ←' }] });
  }

  if (/(اكبر مورد|اكتر مورد بنشتري|مين اكبر مورد|اكبر موردين)/.test(q)) {
    const agg = new Map();
    for (const p of arr(db, 'purchases')) {
      const id = p.supplierId || '';
      if (!id) continue;
      const c = agg.get(id) || { total: 0, n: 0 };
      c.total += numOf(p.total); c.n += 1;
      agg.set(id, c);
    }
    if (!agg.size) return reply('🚚 لسه مفيش مشتريات مسجلة من موردين — سجّل أول أمر شراء وهيظهر الترتيب هنا.', 'supplier.top');
    const supName = (id) => arr(db, 'suppliers').find((s) => s.id === id)?.name || 'مورد';
    const ranked = [...agg.entries()].sort((a, b) => b[1].total - a[1].total).slice(0, 5);
    return reply([`🚚 أكبر موردينك بحجم المشتريات:`, ...ranked.map(([id, v], i) => `${i + 1}. «${supName(id)}» — ${money(round2(v.total))} من ${num(v.n, 0)} أمر شراء`)].join('\n'), 'supplier.top', { actions: [{ type: 'navigate', view: 'people', label: 'فتح حسابات الموردين ←' }] });
  }

  if (/(^|\s)(شكرا|شكراً|مشكور|تسلمي|تمام كده|خلاص تمام|اوك|أوكي)(\s|!|\.|$)/.test(q) && q.length <= 30) {
    return reply('🩷 العفو! أنا دايماً جاهزة — لو احتجت حاجة في محلك: مبيعات، مخزون، خزنة، آجل، أو تنفيذ إجراء، قولي على طول.', 'thanks');
  }

  if (productHit) return reply(productCard(productHit.e), 'product.card');

  return reply([
    '🤔 السؤال ده محتاج تحليل أعمق من بياناتي المحلية — وأنا جاهزة له بالنموذج السحابي.',
    'أنا أقدر أجاوب فوراً عن: المبيعات والأرباح لأي فترة، سعر ومخزون أي صنف، قرب النفاد والصلاحية، الآجل والموردين، الخزنة والمصروفات، المشتريات والحضور، وكمان أنفّذ إضافات وتعديلات بالكلام.',
    'فعّل نموذجاً سحابياً من الإعدادات (خطوة مجانية واحدة) عشان أجاوب على الأسئلة العامة والحسابات المركبة بأسلوب أذكى، أو جرّب صياغة تانية لسؤالك.',
  ].join('\n'), 'unknown', { confident: false, needsCloud: true });
}
