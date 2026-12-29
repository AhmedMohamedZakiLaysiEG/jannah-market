// ─── سجل التدقيق (Audit Trail) ───
// يُشتق تلقائياً من فروق كل تعديل على قاعدة البيانات (لا يحتاج لمسات في كل شاشة):
// فواتير جديدة/محذوفة، أوامر شراء واستلام، فتح/إغلاق ورديات، تغيّر أسعار مجمّع،
// تسويات مخزون يدوية، واستبدال قاعدة البيانات. يُدمج بالاتحاد عند المزامنة.
import { uid, money } from './utils.js';

export const AUDIT_TYPES = {
  sale: '🧾 مبيعات', ret: '↩️ مرتجعات', po: '🚚 مشتريات', shift: '🧾 ورديات الخزنة',
  price: '🏷️ أسعار', stock: '📦 مخزون', finance: '💰 مالية', data: '🗄️ بيانات', settings: '⚙️ إعدادات',
};

const byId = (list) => { const m = new Map(); (list || []).forEach((x) => { if (x?.id) m.set(x.id, x); }); return m; };

export function diffAudit(prev, next) {
  if (!prev || !next || prev === next) return [];
  const ev = [];
  const push = (type, label, detail = '') => ev.push({ id: uid('aud'), date: new Date().toISOString(), type, label, detail });
  const P = prev, N = next;

  // استبدال شامل للبيانات (استيراد/استرجاع): حدث واحد واضح بدل فيض فروق
  if ((P.sales?.length || 0) > 20 && (N.sales?.length || 0) < (P.sales.length || 0) * 0.5) {
    push('data', 'استبدال/استيراد قاعدة بيانات', `الفواتير ${P.sales.length} ← ${N.sales.length} · الأصناف ${P.products?.length || 0} ← ${N.products?.length || 0}`);
    return ev;
  }

  // المبيعات والمرتجعات
  const pSales = byId(P.sales), nSales = byId(N.sales);
  let newSales = 0, newRets = 0;
  nSales.forEach((s, id) => {
    if (pSales.has(id)) return;
    if (s.type === 'return') { newRets++; if (newRets <= 3) push('ret', `مرتجع ${s.invoiceNo || ''}`, `${money(Math.abs(Number(s.total) || 0))}`); }
    else { newSales++; if (newSales <= 8) push('sale', `فاتورة ${s.invoiceNo || ''}`, `${money(Number(s.total) || 0)} · ${s.payment || ''}`); }
  });
  if (newSales > 8) push('sale', `${newSales} فاتورة جديدة`, 'تجميع تلقائي');
  if (newRets > 3) push('ret', `${newRets} مرتجع جديد`, 'تجميع تلقائي');
  let delSales = 0; const delSalesEx = [];
  pSales.forEach((s, id) => { if (!nSales.has(id)) { delSales++; if (delSalesEx.length < 3) delSalesEx.push(`حذف فاتورة ${s.invoiceNo || ''} (${money(Number(s.total) || 0)})`); } });
  delSalesEx.forEach((x) => push('sale', x));
  if (delSales > 3) push('sale', `وحذف ${delSales} فاتورة إجمالاً`);

  // المشتريات
  const pPo = byId(P.purchases), nPo = byId(N.purchases);
  let poReceived = false;
  nPo.forEach((po, id) => {
    const before = pPo.get(id);
    if (!before) { push('po', `أمر شراء ${po.poNo || ''}`, `${money(Number(po.total) || 0)}`); return; }
    if (before.status !== 'مستلم' && po.status === 'مستلم') { poReceived = true; push('po', `استلام ${po.poNo || ''}`, `الإجمالي ${money(Number(po.total) || 0)}`); }
  });
  let delPo = 0;
  pPo.forEach((po, id) => { if (!nPo.has(id)) { delPo++; if (delPo <= 3) push('po', `حذف أمر شراء ${po.poNo || ''}`); } });

  // الورديات
  const pSh = byId(P.shifts), nSh = byId(N.shifts);
  nSh.forEach((sh, id) => {
    const before = pSh.get(id);
    if (!before) push('shift', `فتح وردية خزنة — ${sh.cashierName || ''}`, `افتتاحي ${money(Number(sh.openingFloat) || 0)}`);
    else if (!before.closedAt && sh.closedAt) push('shift', `إغلاق وردية — ${sh.cashierName || ''}`, `الفرق ${money(Number(sh.variance) || 0)}`);
  });

  // الأصناف: أسعار (مجمّع) + مخزون يدوي (فقط إن لم يكن التغيير بيعاً/شراءً)
  const pProd = byId(P.products), nProd = byId(N.products);
  const priceChanges = [];
  let stockChanges = 0; const stockEx = [];
  nProd.forEach((p, id) => {
    const before = pProd.get(id);
    if (!before) return;
    if (Math.abs((Number(p.price) || 0) - (Number(before.price) || 0)) > 0.001) priceChanges.push(`${p.name}: ${money(before.price)} ← ${money(p.price)}`);
    if (Math.abs((Number(p.stock) || 0) - (Number(before.stock) || 0)) > 0.001) {
      stockChanges++;
      if (stockEx.length < 4) stockEx.push(`${p.name} (${before.stock} ← ${p.stock})`);
    }
  });
  if (priceChanges.length) push('price', `تغيّر سعر ${priceChanges.length} صنف`, priceChanges.slice(0, 5).join('؛ '));
  const saleDriven = newSales > 0 || newRets > 0 || poReceived || [...nPo.values()].some((po) => !pPo.has(po.id));
  if (!saleDriven && stockChanges > 0) push('stock', `تسوية مخزون يدوية (${stockChanges} صنف)`, stockEx.join('؛ '));
  const newProds = [...nProd.keys()].filter((id) => !pProd.has(id)).length;
  const delProds = [...pProd.keys()].filter((id) => !nProd.has(id)).length;
  if (newProds) push('stock', `إضافة ${newProds} صنف`);
  if (delProds) push('stock', `حذف ${delProds} صنف من المخزون`);

  // مالية وإعدادات
  const newExp = Math.max(0, (N.expenses?.length || 0) - (P.expenses?.length || 0));
  if (newExp) push('finance', `تسجيل ${newExp} بند مالي`);
  const newPay = Math.max(0, (N.cashPayments?.length || 0) - (P.cashPayments?.length || 0));
  if (newPay) push('finance', `تسجيل ${newPay} دفعة نقدية`);
  const stChanged = [];
  if (P.settings?.taxRate !== N.settings?.taxRate) stChanged.push(`ضريبة ${P.settings?.taxRate}٪ ← ${N.settings?.taxRate}٪`);
  if (P.settings?.storeName !== N.settings?.storeName) stChanged.push(`اسم المتجر ← ${N.settings?.storeName || ''}`);
  if (P.settings?.taxIncluded !== N.settings?.taxIncluded) stChanged.push(`الضريبة ضمن السعر ${N.settings?.taxIncluded ? 'مفعّلة' : 'مضافة'}`);
  if (stChanged.length) push('settings', 'تغيّر إعداد أساسي', stChanged.join('؛ '));

  return ev.slice(0, 25);
}

export function auditReportText(list, storeName) {
  const lines = [`📋 سجل تدقيق عمليات ${storeName || 'جنة ماركت'}`, `عدد الأحداث: ${(list || []).length}`, ''];
  [...(list || [])].reverse().forEach((e) => {
    lines.push(`${e.date} — ${AUDIT_TYPES[e.type] || e.type}: ${e.label}${e.detail ? ` — ${e.detail}` : ''}`);
  });
  lines.push('', 'السجل يُشتق تلقائياً من جميع التعديلات على البيانات ويُزامَن بين الأجهزة.');
  return lines.join('\n');
}
