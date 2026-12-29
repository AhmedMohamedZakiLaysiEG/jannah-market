// ─── ورديات الخزنة (Cash Shifts) ───
// دورة حياة الوردية: فتح برصيد افتتاحي ← مبيعات نقدية موسومة برقم الوردية ←
// إغلاق بعدّ نقدي أعمى (Blind Count) ← عجز/زيادة محسوب وموثّق لكل كاشير.
// المتوقع = الافتتاحي + مبيعات نقدية − مرتجعات نقدية + دفعات واردة − منصرفات بالخزنة.
const ts = (v) => { const t = Date.parse(v || ''); return Number.isFinite(t) ? t : null; };
const expTs = (e) => {
  if (!e?.date) return null;
  const s = String(e.date).includes('T') ? String(e.date) : `${e.date}T12:00:00`;
  return ts(s);
};
const r2 = (v) => Math.round(v * 100) / 100;

export const isOpenShift = (s) => !!s && !s.closedAt;
export const openShifts = (db) => (Array.isArray(db?.shifts) ? db.shifts : []).filter(isOpenShift);
export const openShiftFor = (db, cashierId = '') => {
  const list = openShifts(db);
  return list.find((s) => s.cashierId === cashierId) || list[list.length - 1] || null;
};

export function shiftTotals(db, shift) {
  const start = ts(shift?.openedAt);
  const end = shift?.closedAt ? (ts(shift.closedAt) ?? Infinity) : Infinity;
  const inWin = (t) => t != null && start != null && t >= start && t <= end;
  let cashSales = 0, salesCount = 0, cashIn = 0, cashOut = 0;
  (db?.sales || []).forEach((s) => {
    const belongs = s.shiftId ? s.shiftId === shift.id : inWin(ts(s.date));
    if (!belongs) return;
    salesCount++;
    if (s.payment === 'نقدي') cashSales += s.type === 'return' ? -Math.abs(Number(s.total) || 0) : (Number(s.total) || 0);
  });
  (db?.cashPayments || []).forEach((p) => {
    if (!inWin(ts(p.date))) return;
    if (p.partyType === 'customer') cashIn += Number(p.amount) || 0; else cashOut += Number(p.amount) || 0;
  });
  (db?.expenses || []).forEach((e) => {
    if (e.method !== 'من الخزنة' || !inWin(expTs(e))) return;
    if ((e.kind || 'مصروف') === 'إيراد') cashIn += Number(e.amount) || 0; else cashOut += Number(e.amount) || 0;
  });
  const expected = r2((Number(shift?.openingFloat) || 0) + cashSales + cashIn - cashOut);
  return { expected, cashSales: r2(cashSales), cashIn: r2(cashIn), cashOut: r2(cashOut), salesCount };
}

export function varianceOf(shift) {
  if (!shift?.closedAt || shift.countedCash == null) return null;
  const base = shift.expectedCash != null ? Number(shift.expectedCash) : null;
  return base == null ? null : r2((Number(shift.countedCash) || 0) - base);
}

// ملخص انحراف كل كاشير عبر الزمن (نمط متكرر = إشارة فحص، لا اتهام)
export function cashierVarianceTrend(db) {
  const m = new Map();
  (db?.shifts || []).filter((s) => s.closedAt).forEach((s) => {
    const v = varianceOf(s);
    if (v == null) return;
    const cur = m.get(s.cashierId) || { cashierId: s.cashierId, cashierName: s.cashierName || '—', shifts: 0, totalVariance: 0, shorts: 0 };
    cur.shifts++; cur.totalVariance = r2(cur.totalVariance + v);
    if (v < -0.5) cur.shorts++;
    m.set(s.cashierId, cur);
  });
  return [...m.values()].sort((a, b) => a.totalVariance - b.totalVariance);
}
