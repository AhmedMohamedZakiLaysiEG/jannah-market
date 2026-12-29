// ─── توصيات الشراء العلمية (Replenishment) ───
// منهجية قياسية لإدارة مخزون التجزئة:
// • طلب يومي متوسط (٣٠ يوماً) وانحراف معياري للطلب اليومي σ
// • تصنيف ABC بقيمة الاستهلاك السنوية (تكلفة × كمية مباعة مُسنّنة) — A حتى ٧٥٪ ثم B حتى ٩٥٪
// • تصنيف XYZ بمعامل الاختلاف CV=σ/المتوسط (X<0.5 مستقر، Y<1.0، Z متقلب)
// • مستوى خدمة حسب ABC: ‏A ‏98% (Z=2.05) — B ‏95% (1.65) — C ‏90% (1.28)
// • مخزون الأمان = Z × σ × √زمن التوريد
// • نقطة إعادة الطلب ROP = الطلب اليومي × زمن التوريد + مخزون الأمان
// • مستوى الطلب الأقصى (نظام دوري كل ٧ أيام) = طلب×(توريد+٧) + مخزون الأمان
// • الكمية الاقتصادية EOQ = √(2×D×S/H) مرجعاً للمفاضلة بين كلفة الطلب وكلفة الحيازة
import { dayStrOf, addDays, todayStr } from './utils.js';

const r2v = (v) => Math.round(v * 100) / 100;

export function computeReplenishment(db) {
  const s = db?.settings || {};
  const LT = Math.max(1, Number(s.leadDays) || 3);
  const review = 7; // فترة المراجعة الدورية (أيام)
  const orderCost = Math.max(0, Number(s.orderCost) || 50);
  const holdingPct = Math.max(1, Number(s.holdingPct) || 25);
  const today = todayStr();
  const d30 = addDays(today, -29), d90 = addDays(today, -89);

  const daily30 = new Map(), qty90 = new Map();
  const ensure = (id) => { if (!daily30.has(id)) daily30.set(id, new Map()); return daily30.get(id); };
  (db?.sales || []).forEach((sale) => {
    const day = dayStrOf(sale.date);
    if (!day) return;
    const sign = sale.type === 'return' ? -1 : 1;
    (sale.items || []).forEach((it) => {
      if (!it?.productId) return;
      const q = sign * (Number(it.qty) || 0);
      if (day >= d90 && day <= today) qty90.set(it.productId, (qty90.get(it.productId) || 0) + q);
      if (day >= d30 && day <= today) { const m = ensure(it.productId); m.set(day, (m.get(day) || 0) + q); }
    });
  });

  const onOrder = new Map();
  (db?.purchases || []).filter((p) => p.status === 'قيد الانتظار').forEach((p) => {
    (p.items || []).forEach((it) => { if (it?.productId) onOrder.set(it.productId, (onOrder.get(it.productId) || 0) + (Number(it.qty) || 0)); });
  });

  const lastSupplier = new Map();
  [...(db?.purchases || [])]
    .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')))
    .forEach((p) => (p.items || []).forEach((it) => { if (it?.productId) lastSupplier.set(it.productId, p.supplierId); }));
  const supName = new Map((db?.suppliers || []).map((x) => [x.id, x.name]));

  const prods = (db?.products || []).filter((p) => p && p.active !== false);
  const consVal = prods.map((p) => ({ id: p.id, val: Math.max(0, qty90.get(p.id) || 0) / 90 * 365 * (Number(p.cost) || 0) }));
  consVal.sort((a, b) => b.val - a.val);
  const totalVal = consVal.reduce((a, c) => a + c.val, 0);
  const abcMap = new Map();
  let cum = 0;
  consVal.forEach((c) => {
    cum += totalVal ? c.val / totalVal : 0;
    abcMap.set(c.id, !totalVal ? 'C' : cum <= 0.75 ? 'A' : cum <= 0.95 ? 'B' : 'C');
  });

  const zOf = { A: 2.05, B: 1.65, C: 1.28 };
  const daysArr = [];
  for (let i = 29; i >= 0; i--) daysArr.push(addDays(today, -i));

  const rows = prods.map((p) => {
    const m = daily30.get(p.id);
    const series = daysArr.map((d) => (m ? (m.get(d) || 0) : 0));
    const mean = series.reduce((a, b) => a + b, 0) / 30;
    const sigma = Math.sqrt(series.reduce((a, b) => a + (b - mean) * (b - mean), 0) / 30);
    const cv = mean > 0 ? sigma / mean : 0;
    const xyz = mean <= 0 ? 'Z' : cv < 0.5 ? 'X' : cv < 1 ? 'Y' : 'Z';
    const abc = abcMap.get(p.id) || 'C';
    const z = zOf[abc];
    const safetyStock = r2v(z * sigma * Math.sqrt(LT));
    const rop = Math.round(mean * LT + safetyStock);
    const orderUpTo = Math.round(mean * (LT + review) + safetyStock);
    const stock = Number(p.stock) || 0;
    const onOrd = onOrder.get(p.id) || 0;
    const suggestedQty = Math.max(0, Math.ceil(orderUpTo - stock - onOrd));
    const D = Math.max(0, qty90.get(p.id) || 0) / 90 * 365;
    const H = (holdingPct / 100) * (Number(p.cost) || 0);
    const eoq = (H > 0 && D > 0) ? Math.round(Math.sqrt(2 * D * orderCost / H)) : 0;
    const supplierId = lastSupplier.get(p.id) || p.supplierId || '';
    return {
      productId: p.id, name: p.name, barcode: p.barcode || '', icon: p.icon || '📦',
      stock, cost: Number(p.cost) || 0, price: Number(p.price) || 0,
      daily30: r2v(mean), daily90: r2v((qty90.get(p.id) || 0) / 90), sigma: r2v(sigma), cv: r2v(cv),
      abc, xyz, z, safetyStock, rop, orderUpTo, eoq, onOrder: onOrd, suggestedQty,
      daysCover: mean > 0 ? Math.round((stock / mean) * 10) / 10 : null,
      supplierId, supplierName: supName.get(supplierId) || '',
    };
  });
  return { rows, params: { leadDays: LT, reviewDays: review, orderCost, holdingPct, generatedFor: today } };
}

export function groupSuggestedOrders(rows) {
  const bySup = new Map();
  const skipped = [];
  (rows || []).filter((r) => r.suggestedQty > 0).forEach((r) => {
    if (!r.supplierId) { skipped.push(r); return; }
    if (!bySup.has(r.supplierId)) bySup.set(r.supplierId, { supplierId: r.supplierId, supplierName: r.supplierName, items: [] });
    bySup.get(r.supplierId).items.push({ productId: r.productId, name: r.name, qty: r.suggestedQty, cost: r.cost });
  });
  return { groups: [...bySup.values()], skipped };
}
