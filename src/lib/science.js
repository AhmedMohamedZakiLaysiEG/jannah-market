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

// ─── جولة 2.22: تنبؤ التسرب، أنماط الذروة، الانكماش، فعالية العروض، استثناءات الكاشير، تسعير مقترح، ولاء ───

// ─── مخاطر تسرب العملاء (Churn): آخر شراء مقابل الفاصل المعتاد بين مشترياته ───
export const CHURN_LEVELS = {
  safe: { label: 'آمن', cls: 'ok' },
  watch: { label: 'تحت المراقبة', cls: 'warn' },
  threat: { label: 'مهدّد بالتسرب', cls: 'warn' },
  gone: { label: 'محتمل المغادرة', cls: 'red' },
};

export function churnRisks(db) {
  const byId = new Map((db?.customers || []).filter((c) => c?.id).map((c) => [c.id, c]));
  const buys = new Map();
  (db?.sales || []).forEach((s) => {
    if (s.type === 'return' || !s.customerId || !byId.has(s.customerId)) return;
    const day = dayStrOf(s.date);
    if (!day) return;
    if (!buys.has(s.customerId)) buys.set(s.customerId, []);
    buys.get(s.customerId).push(day);
  });
  const today = todayStr();
  const rows = [];
  buys.forEach((days, id) => {
    const uniq = [...new Set(days)].sort();
    const c = byId.get(id);
    const last = uniq[uniq.length - 1];
    const recency = Math.max(0, Math.floor((Date.parse(today) - Date.parse(last)) / 86400000));
    let avgInterval = null;
    if (uniq.length >= 2) {
      let sum = 0;
      for (let i = 1; i < uniq.length; i++) sum += (Date.parse(uniq[i]) - Date.parse(uniq[i - 1])) / 86400000;
      avgInterval = sum / (uniq.length - 1);
    }
    let ratio = null, level = 'safe';
    if (avgInterval && avgInterval > 0) {
      ratio = Math.round((recency / avgInterval) * 100) / 100;
      level = ratio >= 2 ? 'gone' : ratio >= 1.5 ? 'threat' : ratio >= 1 ? 'watch' : 'safe';
    } else if (uniq.length === 1 && recency > 90) level = 'gone';
    else if (recency > 180) level = 'watch';
    rows.push({
      id, name: c.name || '', phone: c.phone || '', purchases: uniq.length,
      avgInterval: avgInterval == null ? null : Math.round(avgInterval * 10) / 10,
      recencyDays: recency, ratio, level,
    });
  });
  const rank = { gone: 0, threat: 1, watch: 2, safe: 3 };
  rows.sort((a, b) => (rank[a.level] - rank[b.level]) || ((b.ratio || 0) - (a.ratio || 0)));
  return rows;
}

// ─── أنماط المبيعات بالساعة واليوم (التشغيل حسب الذروة) ───
export const WEEKDAY_NAMES = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

export function hourlyPattern(db, days = 30) {
  const today = todayStr();
  const from = addDays(today, -(days - 1));
  const byHour = Array.from({ length: 24 }, (_, h) => ({ hour: h, revenue: 0, count: 0 }));
  const byWeekday = Array.from({ length: 7 }, (_, d) => ({ day: d, revenue: 0, count: 0 }));
  let total = 0, txns = 0;
  (db?.sales || []).forEach((s) => {
    if (s.type === 'return') return;
    const d = dayStrOf(s.date);
    if (!d || d < from) return;
    const dt = new Date(s.date);
    if (Number.isNaN(dt.getTime())) return;
    const rev = Number(s.total) || 0;
    byHour[dt.getHours()].revenue += rev;
    byHour[dt.getHours()].count++;
    byWeekday[dt.getDay()].revenue += rev;
    byWeekday[dt.getDay()].count++;
    total += rev;
    txns++;
  });
  const peakHour = byHour.reduce((a, x) => (x.revenue > byHour[a].revenue ? x.hour : a), 0);
  const peakDay = byWeekday.reduce((a, x) => (x.revenue > byWeekday[a].revenue ? x.day : a), 0);
  return {
    byHour: byHour.map((x) => ({ ...x, revenue: r2(x.revenue) })),
    byWeekday: byWeekday.map((x) => ({ ...x, revenue: r2(x.revenue) })),
    peakHour, peakDay, total: r2(total), txns, days,
  };
}

// ─── الانكماش والهدر: تسويات المخزون السالبة بالتكلفة كنسبة من صافي المبيعات ───
export function shrinkageReport(db, days = 90) {
  const today = todayStr();
  const from = addDays(today, -(days - 1));
  const costOf = new Map((db?.products || []).filter((p) => p?.id).map((p) => [p.id, Number(p.cost) || 0]));
  let netSales = 0;
  (db?.sales || []).forEach((s) => {
    const d = dayStrOf(s.date);
    if (!d || d < from) return;
    netSales += s.type === 'return' ? -Math.abs(Number(s.total) || 0) : (Number(s.total) || 0);
  });
  const byReason = new Map();
  const byProduct = new Map();
  let negValue = 0, posValue = 0, count = 0;
  (db?.movements || []).forEach((m) => {
    if (m.type !== 'ADJUST') return;
    const d = dayStrOf(m.date);
    if (!d || d < from) return;
    const reason = String(m.reason || 'أخرى');
    if (reason.startsWith('مرتجع شراء')) return; // إرجاع موثّق للمورّد لا انكماشاً
    const qty = Number(m.qty) || 0;
    const val = qty * (costOf.get(m.productId) || 0);
    count++;
    if (val < 0) negValue += val; else posValue += val;
    const r = byReason.get(reason) || { reason, value: 0, qty: 0, count: 0 };
    r.value += val; r.qty += qty; r.count++;
    byReason.set(reason, r);
    if (val < 0) {
      const pr = byProduct.get(m.productId) || { productId: m.productId, name: m.productName || 'صنف محذوف', value: 0, qty: 0 };
      pr.value += val; pr.qty += qty;
      byProduct.set(m.productId, pr);
    }
  });
  const neg = Math.abs(r2(negValue));
  return {
    netSales: r2(netSales), lossValue: neg, surplusValue: r2(posValue), netAdjust: r2(negValue + posValue),
    shrinkPct: netSales > 0 ? Math.round((neg / netSales) * 1000) / 10 : null,
    movements: count,
    byReason: [...byReason.values()].map((x) => ({ ...x, value: r2(x.value) })).sort((a, b) => a.value - b.value),
    topLosses: [...byProduct.values()].map((x) => ({ ...x, value: r2(x.value) })).sort((a, b) => a.value - b.value).slice(0, 8),
  };
}

// ─── فعالية العروض: الرفع التدريجي مقابل خط الأساس وصافي الربح التقديري ───
export function promoEffectiveness(db) {
  const today = todayStr();
  const itemsByProduct = new Map();
  (db?.sales || []).forEach((s) => {
    if (s.type === 'return') return;
    const d = dayStrOf(s.date);
    if (!d) return;
    (s.items || []).forEach((it) => {
      if (!it?.productId) return;
      if (!itemsByProduct.has(it.productId)) itemsByProduct.set(it.productId, []);
      itemsByProduct.get(it.productId).push({ day: d, qty: Number(it.qty) || 0, price: Number(it.price) || 0 });
    });
  });
  const rows = [];
  (db?.products || []).forEach((p) => {
    const promo = Number(p.promoPrice) || 0;
    const price = Number(p.price) || 0;
    const from = String(p.promoFrom || '');
    if (!(promo > 0) || promo >= price || !from) return;
    const to = String(p.promoTo || '') || today;
    const baseFrom = addDays(from, -28);
    let baseQty = 0, promoQty = 0;
    (itemsByProduct.get(p.id) || []).forEach((x) => {
      if (x.day >= from && x.day <= to && Math.abs(x.price - promo) < 0.01) promoQty += x.qty;
      else if (x.day >= baseFrom && x.day < from) baseQty += x.qty;
    });
    const promoDays = Math.max(1, Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1);
    const baseDaily = baseQty / 28;
    const promoDaily = promoQty / promoDays;
    const liftPct = baseDaily > 0 ? Math.round(((promoDaily - baseDaily) / baseDaily) * 1000) / 10 : null;
    const promoMargin = promo - (Number(p.cost) || 0);
    const incrementalUnits = promoQty - baseDaily * promoDays;
    const discountGiven = (price - promo) * baseDaily * promoDays;
    rows.push({
      productId: p.id, name: p.name, icon: p.icon || '📦', from, to,
      active: today >= from && today <= to,
      price, promoPrice: promo,
      baseDaily: Math.round(baseDaily * 100) / 100, promoDaily: Math.round(promoDaily * 100) / 100,
      promoQty, liftPct, promoMargin: r2(promoMargin),
      netGain: r2(incrementalUnits * promoMargin - discountGiven),
    });
  });
  return rows.sort((a, b) => b.netGain - a.netGain);
}

// ─── استثناءات الكاشير (EBR): مرتجعات وخصومات عالية لكل ١٠٠٠ فاتورة ───
export function posExceptions(db, days = 30) {
  const today = todayStr();
  const from = addDays(today, -(days - 1));
  const empName = new Map((db?.employees || []).filter((e) => e?.id).map((e) => [e.id, e.name]));
  const by = new Map();
  const ensure = (id) => {
    if (!by.has(id)) by.set(id, { cashierId: id, cashierName: empName.get(id) || 'كاشير محذوف', txns: 0, returns: 0, returnsValue: 0, highDiscount: 0, discountValue: 0, redeemedPoints: 0 });
    return by.get(id);
  };
  const flagged = [];
  (db?.sales || []).forEach((s) => {
    const d = dayStrOf(s.date);
    if (!d || d < from) return;
    const c = ensure(s.cashierId || '');
    if (s.type === 'return') { c.returns++; c.returnsValue += Math.abs(Number(s.total) || 0); return; }
    c.txns++;
    const sub = Number(s.subtotal) || 0, disc = Number(s.discount) || 0;
    c.discountValue += disc;
    c.redeemedPoints += Number(s.pointsRedeemed) || 0;
    const pct = sub > 0 ? disc / sub : 0;
    if (pct > 0.2) {
      c.highDiscount++;
      flagged.push({ number: s.invoiceNo || s.number || '—', cashierName: c.cashierName, discountPct: Math.round(pct * 1000) / 10, discount: r2(disc), date: d });
    }
  });
  const rows = [...by.values()].map((c) => ({
    ...c, returnsValue: r2(c.returnsValue), discountValue: r2(c.discountValue),
    excPer1000: c.txns ? Math.round(((c.returns + c.highDiscount) / c.txns) * 1000) : 0,
  })).sort((a, b) => b.excPer1000 - a.excPer1000);
  const totals = rows.reduce((a, c) => { a.txns += c.txns; a.returns += c.returns; a.highDiscount += c.highDiscount; return a; }, { txns: 0, returns: 0, highDiscount: 0 });
  flagged.sort((a, b) => b.discountPct - a.discountPct);
  return { byCashier: rows, totals, flagged: flagged.slice(0, 8), days };
}

// ─── مقترحات تسعير ذكية: قائمة توصيات للمراجعة البشرية (رفع/تخفيض مبرر) ───
export function pricingSuggestions(db) {
  const today = todayStr();
  const from30 = addDays(today, -29);
  const lead = Number(db?.settings?.leadDays) > 0 ? Number(db.settings.leadDays) : 3;
  const sold30 = new Map();
  (db?.sales || []).forEach((s) => {
    if (s.type === 'return') return;
    const d = dayStrOf(s.date);
    if (!d || d < from30) return;
    (s.items || []).forEach((it) => { if (it?.productId) sold30.set(it.productId, (sold30.get(it.productId) || 0) + (Number(it.qty) || 0)); });
  });
  const rows = [];
  (db?.products || []).forEach((p) => {
    if (!p || p.active === false) return;
    const price = Number(p.price) || 0, cost = Number(p.cost) || 0, stock = Number(p.stock) || 0;
    if (!(price > 0) || !(cost >= 0)) return;
    const q30 = sold30.get(p.id) || 0;
    const velocity = q30 / 30;
    const cover = velocity > 0 ? stock / velocity : null;
    const marginPct = price > 0 ? ((price - cost) / price) * 100 : 0;
    const base = { productId: p.id, name: p.name, icon: p.icon || '📦', current: price, coverDays: cover == null ? null : Math.round(cover), velocity30: q30 };
    if (stock > 0 && velocity > 0 && cover != null && cover < lead + 3) {
      rows.push({ ...base, type: 'raise', suggested: Math.round(price * 1.05 * 100) / 100, weight: velocity * (cover < 2 ? 3 : 1), reason: `غطاء المخزون ${Math.round(cover)} يوم فقط مع طلب مرتفع — رفع طفيف يحمي الهامش ولا يكسر البيع` });
    } else if (stock > 0 && marginPct >= 0 && marginPct < 8 && velocity >= 1) {
      rows.push({ ...base, type: 'raise', suggested: Math.round(cost * 1.2 * 100) / 100, weight: velocity, reason: `هامش ربح ضعيف (${Math.round(marginPct)}٪) رغم دوران سريع — التسعير الحالي يسرّب الربح` });
    } else if (stock > 0 && cover != null && cover > 120 && stock * cost >= 300) {
      rows.push({ ...base, type: 'cut', suggested: Math.round(price * 0.9 * 100) / 100, weight: (stock * cost) / 100, reason: `بطيء الدوران: غطاء ${Math.round(cover)} يوم وقيمة مجمّدة ${Math.round(stock * cost)} ج.م — عرض مؤقت للتحريك` });
    }
  });
  return rows.sort((a, b) => b.weight - a.weight).slice(0, 12);
}

// ─── الولاء بالأرقام: الالتزام القائم (نقاط لم تُستبدل بعد) ومعدل الاستبدال ───
export function loyaltyStats(db) {
  const pv = Number(db?.settings?.pointValue) > 0 ? Number(db.settings.pointValue) : 1;
  let outstanding = 0, members = 0;
  (db?.customers || []).forEach((c) => {
    const pts = Number(c?.points) || 0;
    outstanding += pts;
    if (pts > 0) members++;
  });
  let earned = 0, redeemed = 0;
  (db?.sales || []).forEach((s) => {
    if (s.type === 'return') return;
    earned += Number(s.pointsEarned) || 0;
    redeemed += Number(s.pointsRedeemed) || 0;
  });
  return {
    customers: (db?.customers || []).length, members,
    outstandingPoints: outstanding, liabilityValue: r2(outstanding * pv),
    earned, redeemed,
    redemptionRate: earned > 0 ? Math.round((redeemed / earned) * 1000) / 10 : null,
  };
}

// ─── جولة 2.24 مؤسسية: مؤشرات تنفيذية، ضريبة قيمة مضافة، كارت صنف ٣٦٠، إنتاجية عمالة ───

// ─── مؤشرات مؤسسية: دوران المخزون وDIO وهامش ونمو وDSO/DPO/CCC ونفاذ البيع ───
export function institutionalKpis(db) {
  const today = todayStr();
  const from30 = addDays(today, -29);
  const monthCur = today.slice(0, 7);
  const monthPrev = (() => { const d = new Date(`${monthCur}-02T12:00:00`); d.setMonth(d.getMonth() - 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; })();
  let cogs30 = 0, net30 = 0, soldUnits30 = 0, curMonthNet = 0, prevMonthNet = 0, purch30 = 0;
  (db?.sales || []).forEach((s) => {
    const d = dayStrOf(s.date);
    if (!d) return;
    const sign = s.type === 'return' ? -1 : 1;
    const net = sign * Math.abs(Number(s.total) || 0);
    let cogs = 0;
    (s.items || []).forEach((it) => {
      cogs += (Number(it.qty) || 0) * (Number(it.cost) || 0);
      if (d >= from30) soldUnits30 += sign * (Number(it.qty) || 0);
    });
    if (d >= from30) { cogs30 += sign * cogs; net30 += net; }
    const m = d.slice(0, 7);
    if (m === monthCur) curMonthNet += net;
    else if (m === monthPrev) prevMonthNet += net;
  });
  (db?.purchases || []).forEach((p) => {
    if (p.status !== 'مستلم') return;
    const d = dayStrOf(p.date);
    if (d && d >= from30) purch30 += Number(p.total) || 0;
  });
  const active = (db?.products || []).filter((p) => p.active !== false);
  const invCostNow = active.reduce((a, p) => a + (Number(p.stock) || 0) * (Number(p.cost) || 0), 0);
  const stockUnits = active.reduce((a, p) => a + (Number(p.stock) || 0), 0);
  const avgInv = (invCostNow + Math.max(0, invCostNow + cogs30)) / 2;
  const turnover30 = avgInv > 0 ? cogs30 / avgInv : null;
  const receivables = (db?.customers || []).reduce((a, c) => a + Math.max(0, Number(c.balance) || 0), 0);
  const payables = (db?.suppliers || []).reduce((a, s) => a + Math.max(0, Number(s.balance) || 0), 0);
  const dio = turnover30 && turnover30 > 0 ? Math.round(30 / turnover30) : null;
  const dso = net30 > 0 ? Math.round((receivables / net30) * 30) : null;
  const dpoBase = purch30 > 0 ? purch30 : cogs30;
  const dpo = dpoBase > 0 ? Math.round((payables / dpoBase) * 30) : null;
  const ccc = dio != null && dso != null && dpo != null ? dio + dso - dpo : null;
  return {
    cogs30: r2(cogs30), net30: r2(net30), invCostNow: r2(invCostNow),
    turnoverAnnual: turnover30 == null ? null : Math.round(turnover30 * 12 * 10) / 10,
    dio,
    marginPct: net30 > 0 ? Math.round(((net30 - cogs30) / net30) * 1000) / 10 : null,
    growthPct: prevMonthNet > 0 ? Math.round(((curMonthNet - prevMonthNet) / prevMonthNet) * 1000) / 10 : null,
    curMonthNet: r2(curMonthNet), prevMonthNet: r2(prevMonthNet),
    receivables: r2(receivables), payables: r2(payables), dso, dpo, ccc,
    sellThrough30: (soldUnits30 + stockUnits) > 0 ? Math.round((Math.max(0, soldUnits30) / (Math.max(0, soldUnits30) + stockUnits)) * 1000) / 10 : null,
    stockUnits,
  };
}

// ─── تقرير ضريبة القيمة المضافة (تقديري من بيانات النظام): مخرجات − مدفوعة ───
export function vatReport(db, months = 6) {
  const rate = Number(db?.settings?.taxRate) > 0 ? Number(db.settings.taxRate) : 14;
  const incl = db?.settings?.taxIncluded !== false;
  const today = todayStr();
  const rows = [];
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(`${today.slice(0, 7)}-02T12:00:00`);
    d.setMonth(d.getMonth() - i);
    rows.push({ month: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, salesGross: 0, outputVat: 0, purchasesGross: 0, inputVat: 0 });
  }
  const byKey = new Map(rows.map((r) => [r.month, r]));
  (db?.sales || []).forEach((s) => {
    const d = dayStrOf(s.date);
    if (!d) return;
    const r = byKey.get(d.slice(0, 7));
    if (!r) return;
    const sign = s.type === 'return' ? -1 : 1;
    r.salesGross += sign * Math.abs(Number(s.total) || 0);
    let vat = Number(s.tax) || 0;
    if (!(vat > 0)) vat = incl ? Math.abs(Number(s.total) || 0) * rate / (100 + rate) : 0;
    r.outputVat += sign * Math.abs(vat);
  });
  (db?.purchases || []).forEach((p) => {
    if (p.status === 'ملغي') return;
    const d = dayStrOf(p.date);
    if (!d) return;
    const r = byKey.get(d.slice(0, 7));
    if (!r) return;
    const gross = Number(p.total) || 0;
    r.purchasesGross += gross;
    r.inputVat += incl ? gross * rate / (100 + rate) : gross * rate / 100;
  });
  rows.forEach((r) => {
    r.salesGross = r2(r.salesGross); r.outputVat = r2(r.outputVat);
    r.purchasesGross = r2(r.purchasesGross); r.inputVat = r2(r.inputVat);
    r.netDue = r2(r.outputVat - r.inputVat);
  });
  const totals = rows.reduce((a, r) => { a.outputVat += r.outputVat; a.inputVat += r.inputVat; a.netDue += r.netDue; return a; }, { outputVat: 0, inputVat: 0, netDue: 0 });
  return { rows, totals: { outputVat: r2(totals.outputVat), inputVat: r2(totals.inputVat), netDue: r2(totals.netDue) }, rate, incl };
}

// ─── كارت صنف موحد ٣٦٠: خط زمني بيع/شراء/تسويات ───
export function productCard(db, productId) {
  const p = (db?.products || []).find((x) => x.id === productId);
  if (!p) return null;
  const timeline = [];
  (db?.sales || []).forEach((s) => {
    (s.items || []).forEach((it) => {
      if (it.productId !== productId) return;
      timeline.push({ date: s.date, kind: s.type === 'return' ? 'return' : 'sale', ref: s.invoiceNo || '—', qty: Number(it.qty) || 0, price: Number(it.price) || 0, cost: Number(it.cost) || 0 });
    });
  });
  (db?.purchases || []).forEach((po) => {
    (po.items || []).forEach((it) => {
      if (it.productId !== productId) return;
      timeline.push({ date: po.date, kind: 'purchase', ref: po.poNo || '—', qty: Number(it.qty) || 0, price: Number(it.cost) || 0, cost: Number(it.cost) || 0 });
    });
  });
  (db?.movements || []).forEach((m) => {
    if (m.productId !== productId) return;
    timeline.push({ date: m.date, kind: 'move', ref: m.reason || 'تسوية', qty: Number(m.qty) || 0, price: Number(p.cost) || 0, cost: Number(p.cost) || 0 });
  });
  timeline.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const soldQty = timeline.filter((t) => t.kind === 'sale').reduce((a, t) => a + t.qty, 0);
  const boughtQty = timeline.filter((t) => t.kind === 'purchase').reduce((a, t) => a + t.qty, 0);
  return { product: p, timeline: timeline.slice(0, 60), soldQty, boughtQty, events: timeline.length, priceHistory: Array.isArray(p.priceHistory) ? [...p.priceHistory].reverse() : [] };
}

// ─── إنتاجية العمالة: مبيعات وربح لكل ساعة وردية فعلية ───
export function labourProductivity(db, days = 30) {
  const today = todayStr();
  const from = addDays(today, -(days - 1));
  const empName = new Map((db?.employees || []).filter((e) => e?.id).map((e) => [e.id, e.name]));
  const hours = new Map();
  (db?.shifts || []).forEach((sh) => {
    if (!sh.closedAt || !sh.openedAt || !sh.cashierId) return;
    const d = dayStrOf(sh.closedAt);
    if (!d || d < from) return;
    const h = (Date.parse(sh.closedAt) - Date.parse(sh.openedAt)) / 3600000;
    if (h > 0) hours.set(sh.cashierId, (hours.get(sh.cashierId) || 0) + h);
  });
  const salesBy = new Map();
  (db?.sales || []).forEach((s) => {
    if (s.type === 'return') return;
    const d = dayStrOf(s.date);
    if (!d || d < from) return;
    const cur = salesBy.get(s.cashierId || '') || { net: 0, profit: 0, txns: 0 };
    cur.net += Number(s.total) || 0;
    cur.profit += Number(s.profit) || 0;
    cur.txns++;
    salesBy.set(s.cashierId || '', cur);
  });
  const ids = new Set([...hours.keys(), ...salesBy.keys()]);
  return [...ids].map((id) => {
    const h = hours.get(id) || 0;
    const s = salesBy.get(id) || { net: 0, profit: 0, txns: 0 };
    return {
      employeeId: id, name: empName.get(id) || 'بدون اسم',
      hours: Math.round(h * 10) / 10, net: r2(s.net), profit: r2(s.profit), txns: s.txns,
      salesPerHour: h > 0 ? Math.round((s.net / h) * 10) / 10 : null,
      profitPerHour: h > 0 ? Math.round((s.profit / h) * 10) / 10 : null,
    };
  }).sort((a, b) => (b.salesPerHour || 0) - (a.salesPerHour || 0));
}

// ─── جولة 2.28: أعمار ديون FIFO، إغلاق يومي Z، تدقيق تسلسل الفواتير ───

// ─── أعمار الديون المستحقة: تخصيص FIFO (الدفعات تغطي الأقدم أولاً) + مطابقة مع الأرصدة ───
export function creditAging(db) {
  const today = todayStr();
  const names = new Map((db?.customers || []).filter((c) => c?.id).map((c) => [c.id, c.name]));
  const per = new Map();
  const ensure = (id) => { if (!per.has(id)) per.set(id, { sales: [], credits: 0 }); return per.get(id); };
  (db?.sales || []).forEach((s) => {
    if (!s.customerId) return;
    if (s.type === 'sale' && s.payment === 'آجل') ensure(s.customerId).sales.push({ date: dayStrOf(s.date) || '', amt: Math.abs(Number(s.total) || 0), inv: s.invoiceNo || '' });
    else if (s.type === 'return' && s.payment === 'آجل') ensure(s.customerId).credits += Math.abs(Number(s.total) || 0);
  });
  (db?.cashPayments || []).forEach((p) => {
    if (p.partyType === 'customer' && p.customerId && Number(p.amount) > 0) ensure(p.customerId).credits += Number(p.amount) || 0;
  });
  const bucketOf = (age) => (age <= 30 ? 'd30' : age <= 60 ? 'd60' : age <= 90 ? 'd90' : 'd90p');
  const buckets = { d30: 0, d60: 0, d90: 0, d90p: 0 };
  const rows = [];
  per.forEach((v, id) => {
    let pool = v.credits;
    const sorted = [...v.sales].sort((a, b) => String(a.date).localeCompare(String(b.date)));
    let oldest = null, remaining = 0;
    sorted.forEach((s) => {
      const covered = Math.min(pool, s.amt);
      pool -= covered;
      const rem = s.amt - covered;
      if (rem > 0.005) {
        remaining += rem;
        const diffDays = Math.round((Date.parse(today) - Date.parse(s.date)) / 86400000);
        const age = Number.isFinite(diffDays) ? Math.max(0, diffDays) : 0;
        buckets[bucketOf(age)] += rem;
        if (!oldest) oldest = { date: s.date, inv: s.inv, age };
      }
    });
    if (remaining > 0.005) rows.push({ customerId: id, name: names.get(id) || 'عميل محذوف', remaining: r2(remaining), oldestDate: oldest?.date || '', oldestInv: oldest?.inv || '', ageDays: oldest?.age ?? 0, bucket: bucketOf(oldest?.age ?? 0) });
  });
  rows.sort((a, b) => b.ageDays - a.ageDays || b.remaining - a.remaining);
  const grand = r2(buckets.d30 + buckets.d60 + buckets.d90 + buckets.d90p);
  const ledgerTotal = r2((db?.customers || []).reduce((a, c) => a + Math.max(0, Number(c.balance) || 0), 0));
  return { buckets: { d30: r2(buckets.d30), d60: r2(buckets.d60), d90: r2(buckets.d90), d90p: r2(buckets.d90p) }, grand, ledgerTotal, diff: r2(grand - ledgerTotal), rows };
}

// ─── تقرير الإغلاق اليومي (Z-Report): مبيعات اليوم بكل وسائلها + خزنة + ورديات ───
export function dailyClose(db, dateStr) {
  const d = dateStr || todayStr();
  let grossSales = 0, returnsTotal = 0, discountTotal = 0, taxTotal = 0, profit = 0, salesCount = 0, returnsCount = 0;
  const byPay = { 'نقدي': 0, 'بطاقة': 0, 'محفظة إلكترونية': 0, 'آجل': 0, 'أخرى': 0 };
  (db?.sales || []).forEach((s) => {
    if (dayStrOf(s.date) !== d) return;
    const sign = s.type === 'return' ? -1 : 1;
    const tot = Math.abs(Number(s.total) || 0);
    if (s.type === 'return') { returnsTotal += tot; returnsCount++; } else { grossSales += tot; salesCount++; }
    discountTotal += sign * (Number(s.discount) || 0);
    taxTotal += sign * (Number(s.tax) || 0);
    profit += sign * (Number(s.profit) || 0);
    byPay[s.payment] = (byPay[s.payment] || 0) + sign * tot;
    if (byPay[s.payment] === undefined) byPay['أخرى'] += sign * tot;
  });
  if (byPay['أخرى'] === 0) delete byPay['أخرى'];
  let countedCash = 0, expectedCash = 0, shiftVariance = 0, shiftsCount = 0;
  (db?.shifts || []).forEach((sh) => {
    if (!sh.closedAt || dayStrOf(sh.closedAt) !== d) return;
    shiftsCount++;
    if (sh.countedCash != null) countedCash += Number(sh.countedCash) || 0;
    if (sh.expectedCash != null) expectedCash += Number(sh.expectedCash) || 0;
    if (sh.variance != null) shiftVariance += Number(sh.variance) || 0;
  });
  let expensesOut = 0, incomeIn = 0;
  (db?.expenses || []).forEach((e) => {
    if (dayStrOf(e.date) !== d) return;
    if (e.kind === 'إيراد') incomeIn += Number(e.amount) || 0; else expensesOut += Number(e.amount) || 0;
  });
  let supplierPaid = 0, customerCollected = 0;
  (db?.cashPayments || []).forEach((p) => {
    if (dayStrOf(p.date) !== d) return;
    if (p.partyType === 'supplier') supplierPaid += Number(p.amount) || 0;
    else if (p.partyType === 'customer') customerCollected += Number(p.amount) || 0;
  });
  const payOut = {};
  Object.entries(byPay).forEach(([k, v]) => { payOut[k] = r2(v); });
  return {
    date: d, grossSales: r2(grossSales), returnsTotal: r2(returnsTotal), netSales: r2(grossSales - returnsTotal),
    discountTotal: r2(discountTotal), taxTotal: r2(taxTotal), profit: r2(profit), salesCount, returnsCount,
    byPay: payOut,
    cardExpected: r2((byPay['بطاقة'] || 0) + (byPay['محفظة إلكترونية'] || 0)), cashExpected: r2(byPay['نقدي'] || 0), creditExpected: r2(byPay['آجل'] || 0),
    countedCash: r2(countedCash), expectedCash: r2(expectedCash), shiftVariance: r2(shiftVariance), shiftsCount,
    expensesOut: r2(expensesOut), incomeIn: r2(incomeIn), supplierPaid: r2(supplierPaid), customerCollected: r2(customerCollected),
  };
}

export function dailyCloseText(db, dateStr) {
  const z = dailyClose(db, dateStr);
  const bp = z.byPay;
  return [
    `🧾 تقرير الإغلاق اليومي — ${z.date}`,
    `المبيعات: ${z.salesCount} فاتورة بإجمالي ${z.grossSales} ج.م`,
    `المرتجعات: ${z.returnsCount} بمبلغ ${z.returnsTotal} ج.م`,
    `صافي المبيعات: ${z.netSales} ج.م | الخصومات: ${z.discountTotal} | الضريبة: ${z.taxTotal}`,
    `الربح التقديري: ${z.profit} ج.م`,
    `حسب الدفع — نقدي: ${bp['نقدي'] || 0} | بطاقة: ${bp['بطاقة'] || 0} | محفظة: ${bp['محفظة إلكترونية'] || 0} | آجل: ${bp['آجل'] || 0}`,
    `مصروفات اليوم: ${z.expensesOut} | إيرادات أخرى: ${z.incomeIn}`,
    `سداد موردين: ${z.supplierPaid} | تحصيل عملاء: ${z.customerCollected}`,
    `ورديات مغلقة: ${z.shiftsCount} | النقدي المعدود: ${z.countedCash} | فرق الورديات: ${z.shiftVariance}`,
  ].join('\n');
}

// ─── تدقيق تسلسل أرقام الفواتير: فواصل وتكرار ───
export function invoiceSequenceAudit(db) {
  const seq = new Map();
  (db?.sales || []).forEach((s) => {
    if (s.type === 'return') return;
    const m = /^INV-(\d+)$/.exec(String(s.invoiceNo || ''));
    if (!m) return;
    const n = Number(m[1]);
    seq.set(n, (seq.get(n) || 0) + 1);
  });
  const nums = [...seq.keys()].sort((a, b) => a - b);
  const duplicates = nums.filter((n) => seq.get(n) > 1);
  const min = nums.length ? nums[0] : null;
  const max = nums.length ? nums[nums.length - 1] : null;
  const missingCount = nums.length ? (max - min + 1) - nums.length : 0;
  const missingSample = [];
  if (nums.length) {
    const present = new Set(nums);
    const cap = Math.min(max, min + 5000);
    for (let n = min; n <= cap && missingSample.length < 30; n++) if (!present.has(n)) missingSample.push(n);
  }
  return { count: nums.length, min, max, missingCount, missingSample, duplicates };
}

// ─── بطاقة أداء الموردين (Supplier Scorecard) ───
// درجة مركبة ٠–١٠٠ من ثلاثة مكونات مقاسة من بيانات النظام نفسه:
// التسليم في الوقت ٣٥٪ (استلام فعلي خلال زمن التوريد المخطط)، الامتلاء ٣٥٪
// (المستلم فعلياً ÷ المطلوب بأمر الشراء)، انتظام المهلة ٣٠٪ (انحراف مهل التوريد).
// كل مكون يتحول لنقاط ٠–١ بين «أرضية» و«هدف» ثم تُوزن المكونات المتاحة.
const daysBetween = (a, b) => {
  const x = Date.parse(a || ''), y = Date.parse(b || '');
  return Number.isFinite(x) && Number.isFinite(y) ? Math.round(((y - x) / 86400000) * 10) / 10 : null;
};

export function supplierScorecard(db) {
  const LT = Math.max(1, Number(db?.settings?.leadDays) || 3);
  const supName = new Map((db?.suppliers || []).map((s) => [s.id, s.name]));
  const paysBySup = new Map();
  (db?.cashPayments || []).filter((p) => p.partyType === 'supplier' && p.partyId).forEach((p) => {
    const a = paysBySup.get(p.partyId) || []; a.push(p); paysBySup.set(p.partyId, a);
  });
  const bySup = new Map();
  (db?.purchases || []).forEach((po) => {
    if (!po?.supplierId) return;
    const a = bySup.get(po.supplierId) || []; a.push(po); bySup.set(po.supplierId, a);
  });
  const scale = (v, floor, top) => {
    if (v == null || !Number.isFinite(v)) return null;
    const t = (Number(v) - floor) / Math.max(0.0001, top - floor);
    return Math.max(0, Math.min(1, t));
  };
  const rows = [...bySup.entries()].map(([supplierId, pos]) => {
    const received = pos.filter((p) => p.status === 'مستلم');
    const leads = [];
    received.forEach((p) => { const l = daysBetween(p.date, p.receivedAt || ''); if (l != null && l >= 0) leads.push(l); });
    const onTimePct = leads.length ? Math.round((leads.filter((l) => l <= LT).length / leads.length) * 1000) / 10 : null;
    const avgLead = leads.length ? Math.round((leads.reduce((a, b) => a + b, 0) / leads.length) * 10) / 10 : null;
    const leadStd = leads.length > 1
      ? Math.round(Math.sqrt(leads.reduce((a, l) => a + (l - avgLead) ** 2, 0) / leads.length) * 10) / 10
      : (leads.length === 1 ? 0 : null);
    let ordQty = 0, gotQty = 0;
    received.forEach((p) => (p.items || []).forEach((it) => {
      ordQty += Number(it.qty) || 0;
      const g = (p.receivedItems || []).find((r) => r.productId === it.productId);
      gotQty += g ? (Number(g.qty) || 0) : (Number(it.qty) || 0);
    }));
    const fillPct = ordQty > 0 ? Math.round((gotQty / ordQty) * 1000) / 10 : null;
    const payDays = [];
    received.forEach((p) => {
      if ((Number(p.paid) || 0) < (Number(p.total) || 0) - 0.01) return;
      const pay = (paysBySup.get(supplierId) || [])
        .filter((x) => String(x.notes || '').includes(p.poNo || '§§غير موجود§§'))
        .sort((a, b) => String(b.date).localeCompare(String(a.date)))[0];
      const d = pay ? daysBetween(p.receivedAt || p.date, pay.date) : null;
      if (d != null && d >= 0) payDays.push(d);
    });
    const avgPayDays = payDays.length ? Math.round((payDays.reduce((a, b) => a + b, 0) / payDays.length) * 10) / 10 : null;
    const spend = Math.round(pos.reduce((a, p) => a + (Number(p.total) || 0), 0) * 100) / 100;
    const onTimePts = scale(onTimePct, 70, 100);
    const fillPts = scale(fillPct, 80, 100);
    let leadPts = null;
    if (leadStd != null) leadPts = scale(-leadStd, -7, 0);
    else if (avgLead != null) leadPts = scale(-avgLead, -(LT * 3), -LT);
    let score = null;
    const parts = [[onTimePts, 35], [fillPts, 35], [leadPts, 30]].filter(([v]) => v != null);
    if (parts.length) {
      const wsum = parts.reduce((a, [, w]) => a + w, 0);
      score = Math.round((parts.reduce((a, [v, w]) => a + v * w, 0) / wsum) * 100); // نقاط ٠–١٠٠
    }
    const grade = score == null ? null : score >= 85 ? 'A' : score >= 70 ? 'B' : score >= 55 ? 'C' : 'D';
    return { supplierId, name: supName.get(supplierId) || '—', orders: pos.length, spend, received: received.length, onTimePct, avgLead, leadStd, fillPct, avgPayDays, score, grade };
  });
  return rows.sort((a, b) => b.spend - a.spend);
}

// ─── جودة البيانات (Data Quality) ───
// اكتمال البيانات التشغيلية الحرجة: باركود، تكلفة، سعر، قسم صالح — وتكرارات ونواقص أطراف.
export function dataQuality(db) {
  const prods = (db?.products || []).filter((p) => p && p.active !== false);
  const catIds = new Set((db?.categories || []).map((c) => c.id));
  const bcCount = new Map();
  prods.forEach((p) => { const b = String(p.barcode || '').trim(); if (b) bcCount.set(b, (bcCount.get(b) || 0) + 1); });
  const dupExtra = [...bcCount.values()].filter((n) => n > 1).reduce((a, n) => a + (n - 1), 0);
  const complete = prods.filter((p) => String(p.barcode || '').trim() && Number(p.cost) > 0 && Number(p.price) > 0 && catIds.has(p.categoryId)).length;
  const checks = [
    { key: 'barcode', label: 'أصناف بلا باركود', count: prods.filter((p) => !String(p.barcode || '').trim()).length },
    { key: 'dupBarcode', label: 'باركودات مكررة (نسخ إضافية)', count: dupExtra },
    { key: 'cost', label: 'أصناف بلا تكلفة شراء', count: prods.filter((p) => !(Number(p.cost) > 0)).length },
    { key: 'price', label: 'أصناف بلا سعر بيع', count: prods.filter((p) => !(Number(p.price) > 0)).length },
    { key: 'category', label: 'أصناف بلا قسم صالح', count: prods.filter((p) => !catIds.has(p.categoryId)).length },
    { key: 'negStock', label: 'أصناف بمخزون سالب', count: prods.filter((p) => (Number(p.stock) || 0) < 0).length },
    { key: 'custPhone', label: 'عملاء بلا رقم هاتف', count: (db?.customers || []).filter((c) => !String(c.phone || '').trim()).length },
    { key: 'supPhone', label: 'موردون بلا رقم هاتف', count: (db?.suppliers || []).filter((s) => !String(s.phone || '').trim()).length },
  ];
  const base = prods.length ? (complete / prods.length) * 100 : 100;
  const score = Math.max(0, Math.min(100, Math.round(base - dupExtra * 2)));
  return { score, total: prods.length, complete, checks, issues: checks.reduce((a, c) => a + c.count, 0) };
}

// ─── قفل الفترة المحاسبية (Period Lock) ───
export function monthKeyOf(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'object' && typeof v.month === 'string') return v.month;
  const s = String(v);
  const m = /^(\d{4}-\d{2})/.exec(s);
  if (m) return m[1];
  const d = dayStrOf(s);
  return d ? d.slice(0, 7) : null;
}

export function isPeriodClosed(db, dateVal) {
  const m = monthKeyOf(dateVal);
  if (!m) return false;
  return (db?.settings?.closedPeriods || []).some((p) => monthKeyOf(p) === m);
}

// قائمة فحوص ما قبل إغلاق شهر: تسلسل فواتير، تسويات بنك، مطابقة أعمار ديون، توريد ضريبي
export function periodCloseChecklist(db, month) {
  const inv = invoiceSequenceAudit(db);
  const expectedDays = new Set();
  (db?.sales || []).forEach((s) => {
    if (s.payment !== 'بطاقة' && s.payment !== 'محفظة إلكترونية') return;
    const d = dayStrOf(s.date);
    if (d && d.startsWith(month)) expectedDays.add(d);
  });
  const settled = db?.settings?.bankSettlements || {};
  const missingDays = [...expectedDays].filter((d) => !settled[d]);
  const aging = creditAging(db);
  return [
    { key: 'seq', label: 'تسلسل أرقام الفواتير سليم', ok: inv.missingCount === 0 && inv.duplicates.length === 0, hint: inv.missingCount ? `${inv.missingCount} رقم ناقص` : (inv.duplicates.length ? `${inv.duplicates.length} تكرار` : '') },
    { key: 'settle', label: 'تسويات البطاقة مسجلة لأيام الشهر', ok: missingDays.length === 0, hint: missingDays.length ? `${missingDays.length} يوم بلا تسوية` : '' },
    { key: 'aging', label: 'أعمار الديون مطابقة للأرصدة', ok: Math.abs(aging.diff) < 0.01, hint: Math.abs(aging.diff) >= 0.01 ? `فرق ${Math.round(Math.abs(aging.diff) * 100) / 100}` : '' },
    { key: 'vat', label: 'الشهر معلّم كمورّد ضريبياً', ok: (db?.settings?.vatFiledMonths || []).includes(month), hint: '' },
  ];
}
