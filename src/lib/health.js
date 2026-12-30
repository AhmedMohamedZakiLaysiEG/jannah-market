// ─── محرك صحة البيانات الذكي (2.48) ───
// فحص منطقي مؤسسي أعمق من السلامة البنيوية (integrity.js): تكرارات باركود وفواتير،
// أصناف يتيمة، مخزون سالب، تجاوز ائتمان، وكسر سلسلة التدقيق — بدرجة ١٠٠ وتوصيات تنقّل.

import { verifyAuditChain } from './audit.js';

const arr = (db, k) => (Array.isArray(db?.[k]) ? db[k] : []);
const numOf = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

export function dataHealth(db) {
  const issues = [];
  const products = arr(db, 'products');
  const activeP = products.filter((p) => p.active !== false);

  // باركود مكرر بين الأصناف النشطة
  const bc = new Map();
  for (const p of activeP) {
    const b = String(p.barcode || '').trim();
    if (b) bc.set(b, (bc.get(b) || 0) + 1);
  }
  const dupBc = [...bc.entries()].filter(([, n]) => n > 1);
  if (dupBc.length) {
    issues.push({ sev: 'high', icon: '🏷️', units: dupBc.length, view: 'products', title: `باركود مكرر في ${dupBc.length} صنف`, detail: `أمثلة: ${dupBc.slice(0, 3).map(([b, n]) => `${b} ×${n}`).join('، ')} — التكرار يربك الكاشير ومسح الباركود` });
  }

  // مخزون سالب
  const neg = activeP.filter((p) => numOf(p.stock) < 0);
  if (neg.length) {
    issues.push({ sev: 'med', icon: '📉', units: neg.length, view: 'inventory', title: `${neg.length} صنف بمخزون سالب`, detail: `أمثلة: ${neg.slice(0, 3).map((p) => p.name).join('، ')} — راجع تسويات الجرد` });
  }

  // فواتير تشير لأصناف محذوفة (يتيمة)
  const pIds = new Set(products.map((p) => p.id));
  let orphanSales = 0;
  for (const s of arr(db, 'sales')) {
    if ((s.items || []).some((it) => it.productId && !pIds.has(it.productId))) orphanSales++;
  }
  if (orphanSales) {
    issues.push({ sev: 'med', icon: '👻', units: orphanSales, view: 'sales', title: `${orphanSales} فاتورة بأصناف محذوفة من الكتالوج`, detail: 'فواتير تاريخية لأصناف لم تعد موجودة — لا خطر فوري، لكن الأرشيف يحتاج مراجعة دورية' });
  }

  // أرقام فواتير مكررة
  const inv = new Map();
  for (const s of arr(db, 'sales')) {
    const n = String(s.invNo || '').trim();
    if (n) inv.set(n, (inv.get(n) || 0) + 1);
  }
  const dupInv = [...inv.entries()].filter(([, n]) => n > 1);
  if (dupInv.length) {
    issues.push({ sev: 'high', icon: '🧾', units: dupInv.length, view: 'sales', title: `رقم فاتورة مكرر (${dupInv.length})`, detail: `أمثلة: ${dupInv.slice(0, 3).map(([n]) => n).join('، ')} — التكرار يكسر تتبع المراجعات الضريبية` });
  }

  // عملاء تجاوزوا حد الائتمان
  const over = arr(db, 'customers').filter((c) => numOf(c.balance) > 0 && numOf(c.creditLimit) > 0 && numOf(c.balance) > numOf(c.creditLimit));
  if (over.length) {
    issues.push({ sev: 'med', icon: '👤', units: over.length, view: 'people', title: `${over.length} عميل تجاوز حد الائتمان`, detail: `أمثلة: ${over.slice(0, 3).map((c) => c.name).join('، ')} — راجع حدود الائتمان أو حصّل المستحق` });
  }

  // سلسلة التدقيق
  const log = arr(db, 'auditLog');
  if (!log.length) {
    issues.push({ sev: 'med', icon: '📋', units: 1, view: 'reports', title: 'سجل التدقيق فارغ', detail: 'لا أحداث موثقة بعد — أي تعديل جديد سيُسجَّل مسلسلاً بالتجزئة تلقائياً' });
  } else {
    try {
      const v = verifyAuditChain(log);
      if (!v.ok) issues.push({ sev: 'high', icon: '📋', units: 1, view: 'reports', title: 'سلسلة التدقيق مكسورة', detail: 'توجد أحداث لا تطابق التجزئة المسلسلة — راجع التزامن أو أي عبث بالسجل' });
    } catch { /* التحقق نفسه لا يُسقط الفحص كله */ }
  }

  // أصناف تباع بخسارة أو بهامش معدوم
  const losers = activeP.filter((p) => numOf(p.cost) > 0 && numOf(p.price) > 0 && numOf(p.price) <= numOf(p.cost));
  if (losers.length) {
    issues.push({ sev: 'low', icon: '🏷️', units: losers.length, view: 'products', title: `${losers.length} صنف بسعر بيع ≤ التكلفة`, detail: `أمثلة: ${losers.slice(0, 3).map((p) => p.name).join('، ')} — كل بيع لهذه الأصناف يخسر` });
  }

  // مصاريف بلا تصنيف
  const noCat = arr(db, 'expenses').filter((e) => !(e.category || e.name));
  if (noCat.length > 3) {
    issues.push({ sev: 'low', icon: '💸', units: noCat.length, view: 'treasury', title: `${noCat.length} مصروف بلا تصنيف`, detail: 'تصنيف المصاريف يجعل تحليلات التكلفة أدق وأسرع' });
  }

  const deduct = issues.reduce((a, i) => a + (i.sev === 'high' ? Math.min(i.units || 1, 3) * 10 : i.sev === 'med' ? Math.min(i.units || 1, 5) * 4 : Math.min(i.units || 1, 5) * 1), 0);
  const sevRank = { high: 0, med: 1, low: 2 };
  issues.sort((a, b) => sevRank[a.sev] - sevRank[b.sev]);
  return { score: Math.max(0, 100 - deduct), issues, checkedAt: Date.now() };
}
