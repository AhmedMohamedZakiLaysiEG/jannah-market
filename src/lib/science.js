// ─── علوم التجزئة التطبيقية (Retail Science) ───
// أدوات تحليلية مجربة علمياً في إدارة السوبر ماركت:
// • شرائح العملاء RFM (حداثة/تكرار/قيمة) بدرجات رتبية خماسية + إجراءات تسويقية لكل شريحة
// • تحليل سلة المشتريات (Support/Confidence/Lift) لاقتراحات إكمال السلة بالكاشير
// • إنتاجية المخزون: GMROI حسب القسم + البضاعة الراكدة المجمدة لرأس المال
// • مؤشرات الكاشير والمورّد (قياس أداء علمي لا انطباعات)
// • توقع مبيعات الأسبوع القادم (متوسط متحرك + اتجاه مقصوص)
// • فك باركود الميزان المصري (سعر/وزن مدمج، بادئة 2) + السعر الترويجي المجدول
import { dayStrOf, addDays, todayStr } from './utils.js';

const r2 = (v) => Math.round(v * 100) / 100;

// ─── السعر الترويجي المجدول ───
export function promoPriceOf(p, day) {
  const base = Number(p?.price) || 0;
  const promo = Number(p?.promoPrice) || 0;
  if (!(promo > 0)) return base;
  const d = day || todayStr();
  const from = String(p?.promoFrom || '');
  const to = String(p?.promoTo || '');
  if (from && d < from) return base;
  if (to && d > to) return base;
  return promo;
}
export const isPromoActive = (p, day) => {
  const promo = Number(p?.promoPrice) || 0;
  return promo > 0 && promoPriceOf(p, day) < (Number(p?.price) || 0);
};

// ─── شرائح العملاء RFM ───
export const RFM_SEGMENTS = {
  champions: { label: 'أبطال 🏆', action: 'كافئهم وأعطِهم أولوية (عينات/عروض مبكرة)' },
  loyal: { label: 'أوفياء 💚', action: 'برنامج ولاء وعروض حصرية' },
  bigSpenders: { label: 'كبار المنفقين 💰', action: 'حساب خاص وأسعار جملة' },
  new: { label: 'عملاء جدد 🌱', action: 'رسالة ترحيب وعرض أول شراء' },
  atRisk: { label: 'في خطر ⚠️', action: 'حملة استرجاع فورية بخصم محدود' },
  hibernating: { label: 'نائمون 😴', action: 'عرض استرجاع قوي أو إيقاف الإنفاق عليهم' },
  regular: { label: 'عاديون', action: 'ارفع تكرارهم بعروض السلة' },
};

export function rfmSegmentation(db) {
  const byId = new Map((db?.customers || []).filter((c) => c?.id).map((c) => [c.id, c]));
  const agg = new Map();
  (db?.sales || []).forEach((s) => {
    if (!s.customerId || !byId.has(s.customerId)) return;
    let a = agg.get(s.customerId);
    if (!a) {
      const c = byId.get(s.customerId);
      a = { id: s.customerId, name: c.name || '', phone: c.phone || '', freq: 0, monetary: 0, last: '' };
      agg.set(s.customerId, a);
    }
    if (s.type === 'return') { a.monetary -= Math.abs(Number(s.total) || 0); return; }
    const day = dayStrOf(s.date) || '';
    a.freq++;
    a.monetary += Number(s.total) || 0;
    if (day > a.last) a.last = day;
  });
  const today = todayStr();
  const rows = [...agg.values()].map((a) => ({
    ...a,
    monetary: r2(a.monetary),
    recencyDays: a.last ? Math.max(0, Math.floor((Date.parse(today) - Date.parse(a.last)) / 86400000)) : 9999,
  }));
  // درجات رتبية 1-5 (صف أول = الأفضل) — طريقة الرتب الأولى حتى مع التعادلات الكثيرة (مثل F=1)
  const score = (key, invert) => {
    const sorted = [...rows].sort((x, y) => (invert ? x[key] - y[key] : y[key] - x[key]));
    const n = sorted.length;
    const m = new Map();
    sorted.forEach((r, i) => { m.set(r.id, n <= 1 ? 3 : Math.min(5, Math.max(1, 5 - Math.floor((i / n) * 5)))); });
    return m;
  };
  const R = score('recencyDays', true), F = score('freq', false), M = score('monetary', false);
  rows.forEach((r) => {
    r.R = R.get(r.id); r.F = F.get(r.id); r.M = M.get(r.id);
    r.segment =
      (r.R >= 4 && r.F >= 4 && r.M >= 4) ? 'champions' :
      (r.R <= 2 && r.F >= 3) ? 'atRisk' :
      (r.R <= 1 && r.freq <= 2) ? 'hibernating' :
      (r.R === 5 && r.freq <= 2) ? 'new' :
      (r.F >= 4) ? 'loyal' :
      (r.M >= 5) ? 'bigSpenders' : 'regular';
  });
  rows.sort((a, b) => b.monetary - a.monetary);
  const counts = {};
  rows.forEach((r) => { counts[r.segment] = (counts[r.segment] || 0) + 1; });
  return { rows, counts };
}

// ─── تحليل سلة المشتريات ───
export function basketPairs(db) {
  const sales = (db?.sales || []).filter((s) => s.type !== 'return');
  const total = sales.length;
  if (total < 5) return { pairs: [], total };
  const itemCount = new Map();
  const pairCount = new Map();
  const nameOf = new Map((db?.products || []).filter((p) => p?.id).map((p) => [p.id, p.name]));
  sales.forEach((s) => {
    const ids = [...new Set((s.items || []).map((it) => it?.productId).filter(Boolean))];
    ids.forEach((id) => {
      itemCount.set(id, (itemCount.get(id) || 0) + 1);
      if (!nameOf.has(id)) { const it = (s.items || []).find((x) => x.productId === id); if (it?.name) nameOf.set(id, it.name); }
    });
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const k = ids[i] < ids[j] ? `${ids[i]}|${ids[j]}` : `${ids[j]}|${ids[i]}`;
        pairCount.set(k, (pairCount.get(k) || 0) + 1);
      }
    }
  });
  const pairs = [];
  pairCount.forEach((count, k) => {
    if (count < 3) return;
    const [a, b] = k.split('|');
    const ca = itemCount.get(a) || 0, cb = itemCount.get(b) || 0;
    if (!ca || !cb) return;
    const support = count / total;
    const lift = support / ((ca / total) * (cb / total));
    if (lift <= 1) return;
    pairs.push({
      a, b, aName: nameOf.get(a) || a, bName: nameOf.get(b) || b, count,
      support: Math.round(support * 10000) / 10000,
      confidence: Math.round(Math.max(count / ca, count / cb) * 100) / 100,
      lift: Math.round(lift * 100) / 100,
    });
  });
  pairs.sort((x, y) => (y.lift * Math.log(1 + y.count)) - (x.lift * Math.log(1 + x.count)));
  return { pairs, total };
}

export function suggestForCartIds(pairs, cartIds, limit = 4) {
  const inCart = new Set(cartIds || []);
  const scored = new Map();
  (pairs || []).forEach((p) => {
    let other = null;
    if (inCart.has(p.a) && !inCart.has(p.b)) other = p.b;
    else if (inCart.has(p.b) && !inCart.has(p.a)) other = p.a;
    if (!other) return;
    const cur = scored.get(other) || { productId: other, score: 0, count: 0 };
    cur.score += p.lift * Math.log(1 + p.count);
    cur.count += p.count;
    scored.set(other, cur);
  });
  return [...scored.values()].sort((a, b) => b.score - a.score).slice(0, limit);
}

// ─── إنتاجية المخزون حسب القسم + البضاعة الراكدة ───
export function categoryProductivity(db) {
  const today = todayStr();
  const from90 = addDays(today, -89);
  const catOf = new Map((db?.products || []).filter((p) => p?.id).map((p) => [p.id, p.categoryId || '']));
  const nameOf = new Map((db?.categories || []).filter((c) => c?.id).map((c) => [c.id, c.name]));
  const byCat = new Map();
  const ensure = (id) => {
    if (!byCat.has(id)) byCat.set(id, { categoryId: id, name: nameOf.get(id) || 'بدون تصنيف', margin90: 0, revenue90: 0, inventoryCost: 0 });
    return byCat.get(id);
  };
  (db?.products || []).forEach((p) => {
    if (p && p.active !== false) ensure(catOf.get(p.id) || '').inventoryCost += (Number(p.stock) || 0) * (Number(p.cost) || 0);
  });
  (db?.sales || []).forEach((s) => {
    const day = dayStrOf(s.date);
    if (!day || day < from90) return;
    const sign = s.type === 'return' ? -1 : 1;
    (s.items || []).forEach((it) => {
      if (!it?.productId) return;
      const c = ensure(catOf.get(it.productId) || '');
      const q = sign * (Number(it.qty) || 0);
      c.revenue90 += q * (Number(it.price) || 0);
      c.margin90 += q * ((Number(it.price) || 0) - (Number(it.cost) || 0));
    });
  });
  return [...byCat.values()]
    .map((c) => ({
      ...c, margin90: r2(c.margin90), revenue90: r2(c.revenue90), inventoryCost: r2(c.inventoryCost),
      gmroi90: c.inventoryCost > 0 ? Math.round((c.margin90 / c.inventoryCost) * 100) / 100 : null,
    }))
    .sort((a, b) => b.margin90 - a.margin90);
}

export function deadStockList(db, days = 90) {
  const today = todayStr();
  const from = addDays(today, -(days - 1));
  const lastSaleDay = new Map();
  (db?.sales || []).forEach((s) => {
    if (s.type === 'return') return;
    const d = dayStrOf(s.date);
    if (!d) return;
    (s.items || []).forEach((it) => {
      if (it?.productId) {
        const cur = lastSaleDay.get(it.productId) || '';
        if (d > cur) lastSaleDay.set(it.productId, d);
      }
    });
  });
  const rows = (db?.products || [])
    .filter((p) => p && p.active !== false && (Number(p.stock) || 0) > 0 && (Number(p.cost) || 0) > 0)
    .map((p) => ({
      productId: p.id, name: p.name, icon: p.icon || '📦',
      stock: Number(p.stock) || 0, cost: Number(p.cost) || 0,
      value: r2((Number(p.stock) || 0) * (Number(p.cost) || 0)),
      lastSale: lastSaleDay.get(p.id) || '',
    }))
    .filter((r) => !r.lastSale || r.lastSale < from)
    .sort((a, b) => b.value - a.value);
  return { rows, totalValue: r2(rows.reduce((a, r) => a + r.value, 0)) };
}

// ─── مؤشرات أداء الكاشير ───
export function cashierKpis(db) {
  const nameOf = new Map((db?.employees || []).filter((e) => e?.id).map((e) => [e.id, e.name]));
  const m = new Map();
  const ensure = (id) => {
    if (!m.has(id)) m.set(id, { cashierId: id, cashierName: nameOf.get(id) || (id ? 'موظف محذوف' : 'غير مسجل'), sales: 0, returns: 0, net: 0, profit: 0, items: 0 });
    return m.get(id);
  };
  (db?.sales || []).forEach((s) => {
    const k = ensure(s.cashierId || '');
    const isRet = s.type === 'return';
    if (isRet) k.returns++; else k.sales++;
    k.net += isRet ? -Math.abs(Number(s.total) || 0) : (Number(s.total) || 0);
    k.profit += isRet ? -Math.abs(Number(s.profit) || 0) : (Number(s.profit) || 0);
    k.items += (s.items || []).reduce((a, it) => a + (Number(it.qty) || 0), 0);
  });
  return [...m.values()]
    .map((k) => ({ ...k, net: r2(k.net), profit: r2(k.profit), avgBasket: k.sales ? r2(k.net / k.sales) : 0 }))
    .sort((a, b) => b.net - a.net);
}

// ─── بطاقة أداء المورّد (توريد فعلي + استيفاء) ───
export function supplierScorecards(db) {
  const m = new Map();
  (db?.suppliers || []).forEach((s) => {
    if (s?.id) m.set(s.id, { supplierId: s.id, name: s.name || '', orders: 0, received: 0, pending: 0, total: 0, leadSum: 0, leadCount: 0, fillOrdered: 0, fillReceived: 0, balance: Number(s.balance) || 0 });
  });
  (db?.purchases || []).forEach((p) => {
    let sc = m.get(p.supplierId);
    if (!sc) {
      sc = { supplierId: p.supplierId, name: 'مورد لم يعد مسجلاً', orders: 0, received: 0, pending: 0, total: 0, leadSum: 0, leadCount: 0, fillOrdered: 0, fillReceived: 0, balance: 0 };
      m.set(p.supplierId, sc);
    }
    sc.orders++;
    sc.total += Number(p.total) || 0;
    if (p.status === 'مستلم') {
      sc.received++;
      const t0 = Date.parse(p.date || ''), t1 = Date.parse(p.receivedAt || '');
      if (Number.isFinite(t0) && Number.isFinite(t1) && t1 > t0) { sc.leadSum += (t1 - t0) / 86400000; sc.leadCount++; }
      const got = Array.isArray(p.receivedItems) && p.receivedItems.length ? p.receivedItems : p.items;
      (p.items || []).forEach((it, i) => {
        sc.fillOrdered += Number(it.qty) || 0;
        sc.fillReceived += Number(got?.[i]?.qty) || 0;
      });
    } else sc.pending++;
  });
  return [...m.values()]
    .map((sc) => ({
      ...sc, total: r2(sc.total),
      avgLeadDays: sc.leadCount ? Math.round((sc.leadSum / sc.leadCount) * 10) / 10 : null,
      fillRate: sc.fillOrdered > 0 ? Math.round((sc.fillReceived / sc.fillOrdered) * 1000) / 10 : null,
    }))
    .sort((a, b) => b.total - a.total);
}

// ─── توقع مبيعات الأسبوع القادم (متوسط متحرك + اتجاه مقصوص ±30٪) ───
export function forecastSales(db) {
  const today = todayStr();
  const startDay = addDays(today, -27);
  const startTs = Date.parse(startDay);
  const totals = new Array(28).fill(0);
  (db?.sales || []).forEach((s) => {
    const d = dayStrOf(s.date);
    if (!d) return;
    const idx = Math.round((Date.parse(d) - startTs) / 86400000);
    if (idx >= 0 && idx < 28) totals[idx] += s.type === 'return' ? -Math.abs(Number(s.total) || 0) : (Number(s.total) || 0);
  });
  const sum = (arr) => arr.reduce((a, b) => a + b, 0);
  const sumLast7 = sum(totals.slice(21)), sumPrev7 = sum(totals.slice(14, 21));
  const mean14 = sum(totals.slice(14)) / 14;
  const trend = sumPrev7 > 0 ? Math.max(-0.3, Math.min(0.3, (sumLast7 - sumPrev7) / sumPrev7)) : 0;
  const expected = r2(Math.max(0, sumLast7 * (1 + trend)));
  return {
    expected, low: r2(expected * 0.8), high: r2(expected * 1.2),
    dailyAvg: r2(mean14), trendPct: Math.round(trend * 1000) / 10,
    hasData: totals.some((v) => v !== 0),
  };
}

// ─── باركود الميزان المصري (EAN-13 ببادئة 2: ‏PLU خمس خانات + مبلغ مدمج) ───
function ean13Ok(c) {
  let sum = 0;
  for (let i = 0; i < 12; i++) { const d = Number(c[i]); sum += i % 2 === 0 ? d : d * 3; }
  return (10 - (sum % 10)) % 10 === Number(c[12]);
}

export function decodeScaleBarcode(code, products) {
  const c = String(code || '').replace(/\D/g, '');
  if (c.length !== 13 || c[0] !== '2' || !ean13Ok(c)) return null;
  const plu = c.slice(1, 6);
  const amountRaw = c.slice(6, 12);
  const list = products || [];
  const pluN = parseInt(plu, 10);
  const product = list.find((x) => String(x?.sku || '') === plu)
    || list.find((x) => { const sn = parseInt(String(x?.sku || ''), 10); return Number.isFinite(sn) && sn === pluN; })
    || list.find((x) => String(x?.barcode || '').slice(0, 6) === c.slice(0, 6));
  if (!product) return null;
  const embeddedPrice = parseInt(amountRaw, 10) / 100;
  const price = Number(product.price) || 0;
  if (!(embeddedPrice > 0) || !(price > 0)) return null;
  const qty = Math.round((embeddedPrice / price) * 1000) / 1000;
  if (!(qty > 0)) return null;
  return { product, qty, embeddedPrice, plu };
}
