// ─── مركز التنبيهات الموحّد (Exception Management) ───
// يجمّع كل الاستثناءات التشغيلية في قائمة واحدة قصيرة قابلة للنقر تنقل لشاشتها:
// مخزون (نافد/منخفض/سالب/منتهي وقريب الانتهاء)، ورديات مفتوحة طويلاً أو بعجز،
// ائتمان عملاء متجاوز، أوامر شراء متأخرة عن زمن التوريد المعتاد.
import { daysUntil, num } from './utils.js';
import { openShifts, varianceOf } from './shifts.js';

export function buildAlerts(db) {
  const out = [];
  const prods = (db?.products || []).filter((p) => p && p.active !== false);
  let outCount = 0, lowCount = 0, expiredCount = 0, negNames = [], expSoonVal = 0;
  prods.forEach((p) => {
    const st = Number(p.stock) || 0;
    if (st < 0) { if (negNames.length < 3) negNames.push(p.name); }
    else if (st <= 0) outCount++;
    else if (st <= (Number(p.minStock) || 5)) lowCount++;
    const d = daysUntil(p.expiry);
    if (st > 0 && d < 0) expiredCount++;
    else if (st > 0 && d >= 0 && d <= 7) expSoonVal += st * (Number(p.cost) || 0);
  });
  if (negNames.length) out.push({ sev: 'red', icon: '⛔', text: `مخزون سالب يجب تسويته: ${negNames.join('، ')}`, view: 'inventory' });
  if (outCount) out.push({ sev: 'red', icon: '🔴', text: `${num(outCount, 0)} صنف نافد تماماً من المخزون`, view: 'inventory' });
  if (lowCount) out.push({ sev: 'warn', icon: '🟠', text: `${num(lowCount, 0)} صنف تحت حد الطلب الأدنى`, view: 'inventory' });
  if (expiredCount) out.push({ sev: 'red', icon: '⏰', text: `${num(expiredCount, 0)} صنف منتهي الصلاحية وبالمخزون كمية — أتلفه أو صفِّره`, view: 'inventory' });
  if (expSoonVal > 0) out.push({ sev: 'warn', icon: '🏷️', text: `بضاعة تنتهي خلال ٧ أيام بقيمة تكلفة ${num(expSoonVal, 0)} ج.م — صفِّها بخصم`, view: 'inventory' });

  const now = Date.now();
  openShifts(db).forEach((s) => {
    const ageH = (now - Date.parse(s.openedAt || '')) / 3600000;
    if (Number.isFinite(ageH) && ageH > 12) out.push({ sev: 'warn', icon: '🧾', text: `وردية ${s.cashierName || ''} مفتوحة منذ ${num(Math.floor(ageH), 0)} ساعة دون إغلاق`, view: 'treasury' });
  });
  const closed = (db?.shifts || []).filter((s) => s.closedAt).sort((a, b) => String(b.closedAt).localeCompare(String(a.closedAt)));
  if (closed.length) {
    const v = varianceOf(closed[0]);
    if (v != null && v < -1) out.push({ sev: 'red', icon: '💸', text: `آخر إقفال وردية (${closed[0].cashierName || ''}) بعجز ${num(Math.abs(v), 0)} ج.م — راجع الفرق`, view: 'treasury' });
    else if (v != null && v > 1) out.push({ sev: 'info', icon: '💰', text: `آخر إقفال وردية بزيادة ${num(v, 0)} ج.م عن المتوقع`, view: 'treasury' });
  }

  const over = (db?.customers || []).filter((c) => c && Number(c.creditLimit) > 0 && Number(c.balance) > Number(c.creditLimit));
  if (over.length) out.push({ sev: 'warn', icon: '👥', text: `${num(over.length, 0)} عميل تجاوز حد الائتمان المسموح`, view: 'people' });

  const LT = Math.max(1, Number(db?.settings?.leadDays) || 3);
  const latePo = (db?.purchases || []).filter((p) => p.status === 'قيد الانتظار' && p.date && (now - Date.parse(p.date)) / 86400000 > LT + 3);
  if (latePo.length) out.push({ sev: 'warn', icon: '🚚', text: `${num(latePo.length, 0)} أمر شراء متأخر عن زمن التوريد المعتاد (${latePo.slice(0, 3).map((p) => p.poNo).join('، ')})`, view: 'purchases' });

  const rank = { red: 0, warn: 1, info: 2 };
  return out.sort((a, b) => rank[a.sev] - rank[b.sev]);
}
