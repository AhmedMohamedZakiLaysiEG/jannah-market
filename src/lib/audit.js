// ─── سجل التدقيق (Audit Trail) ───
// يُشتق تلقائياً من فروق كل تعديل على قاعدة البيانات (لا يحتاج لمسات في كل شاشة):
// فواتير جديدة/محذوفة، أوامر شراء واستلام، فتح/إغلاق ورديات، تغيّر أسعار مجمّع،
// تسويات مخزون يدوية، واستبدال قاعدة البيانات. يُدمج بالاتحاد عند المزامنة.
import { uid, money } from './utils.js';
import { hashPin } from './auth.js';
import { sha256Hex } from './crypto.js';

export const AUDIT_TYPES = {
  sale: '🧾 مبيعات', ret: '↩️ مرتجعات', po: '🚚 مشتريات', shift: '🧾 ورديات الخزنة',
  price: '🏷️ أسعار', stock: '📦 مخزون', finance: '💰 مالية', data: '🗄️ بيانات', settings: '⚙️ إعدادات', security: '🛡️ أمان',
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
  if ((P.settings?.closedPeriods || []).length !== (N.settings?.closedPeriods || []).length) stChanged.push(`الفترات المحاسبية المقفلة: ${(P.settings?.closedPeriods || []).length} ← ${(N.settings?.closedPeriods || []).length} شهر`);
  if (JSON.stringify(P.settings?.rolePermissions || null) !== JSON.stringify(N.settings?.rolePermissions || null)) stChanged.push('مصفوفة صلاحيات الأدوار');
  if (P.settings?.autoLockMinutes !== N.settings?.autoLockMinutes) stChanged.push(`القفل التلقائي عند الخمول ← ${N.settings?.autoLockMinutes ?? 5} دقيقة`);
  if (stChanged.length) push('settings', 'تغيّر إعداد أساسي', stChanged.join('؛ '));

  // أحداث أمنية: تدوير/ترحيل/إلغاء الأرقام السرية — تُوثَّق دون أي قيم سرية
  const appPinWas = P.settings?.appPinHash || '', appPinNow = N.settings?.appPinHash || '';
  if (appPinWas !== appPinNow) push('security', appPinNow ? 'تغيّر رقم قفل التطبيق (تدوير/ترحيل تشفيري)' : 'أُلغي قفل التطبيق بالرقم السري', 'لا تُسجَّل القيم السرية في السجل');
  const mgrPinWas = P.settings?.managerPinHash || '', mgrPinNow = N.settings?.managerPinHash || '';
  if (mgrPinWas !== mgrPinNow) push('security', mgrPinNow ? 'تغيّر رقم اعتماد المدير (تدوير/ترحيل تشفيري)' : 'أُلغي اعتماد المدير', 'لا تُسجَّل القيم السرية في السجل');
  const pEmpPins = byId(P.employees);
  let empPinEvents = 0;
  (N.employees || []).forEach((e) => {
    const before = pEmpPins.get(e.id);
    if (before && (before.pin || '') !== (e.pin || '')) {
      empPinEvents++;
      if (empPinEvents <= 3) push('security', `تغيّر PIN الموظف «${e.name || ''}»`, 'تدوير/ترحيل تشفيري — القيم غير مسجلة');
    }
  });
  if (empPinEvents > 3) push('security', `تغيّر PIN عدد ${empPinEvents} موظف`, 'تجميع تلقائي');

  return ev.slice(0, 25);
}

export function auditReportText(list, storeName) {
  const lines = [`📋 سجل تدقيق عمليات ${storeName || 'جنة ماركت'}`, `عدد الأحداث: ${(list || []).length}`, ''];
  [...(list || [])].reverse().forEach((e) => {
    lines.push(`${e.date} — ${AUDIT_TYPES[e.type] || e.type}: ${e.label}${e.detail ? ` — ${e.detail}` : ''}`);
  });
  const v = verifyAuditChain(list || []);
  lines.push('', `سلامة سلسلة التجزئة: ${v.ok ? 'سليمة ✓' : `مكسورة عند الحدث رقم ${v.brokenIndex + 1}`} (${v.checked} حدث موثّق بالسلسلة، ${v.legacy} تراثي قبل التفعيل، ${v.forks} تفرع دمج)`);
  lines.push('السجل يُشتق تلقائياً من جميع التعديلات على البيانات ويُزامَن بين الأجهزة.');
  return lines.join('\n');
}

// ─── سلسلة التجزئة المقاومة للعبث (Hash Chain) ───
// كل حدث جديد يحمل بصمة (hash) محسوبة من بصمة سابقه + محتواه: أي تعديل أو حذف
// لأي حدث قديم يكسر السلسلة عند موضعه ويُكشف بالتحقق فوراً. الأحداث القديمة
// (قبل التفعيل) تُحتسب «تراثية» ولا تُعتبر كسراً. عند دمج جهازين قد تتفرع
// السلسلة (حدثان بprev نفسه) فتُعامل كنقطة تفرع مشروعة لا كعبث.
const chainPayload = (e, prev) => [prev || '', e.date || '', e.type || '', e.label || '', e.detail || ''].join('|');

export function chainAuditEvents(existing, fresh) {
  let prev = '';
  for (let i = (existing || []).length - 1; i >= 0; i--) { if (existing[i]?.hash) { prev = existing[i].hash; break; } }
  return (fresh || []).map((e) => {
    // من 2.45: أحداث جديدة بـSHA-256 (hv:2). القديمة (16-hex) تُتحقق بالخوارزمية
    // التاريخية عند المراجعة فلا ينكسر أي أرشيف قائم.
    const chained = { ...e, prev, hv: 2 };
    chained.hash = sha256Hex(chainPayload(chained, prev));
    prev = chained.hash;
    return chained;
  });
}

const chainHashOf = (e) => (e.hv === 2 ? sha256Hex(chainPayload(e, e.prev || '')) : hashPin(chainPayload(e, e.prev || '')));

export function verifyAuditChain(list) {
  const arr = list || [];
  let anchor = false, lastHash = null, checked = 0, legacy = 0, forks = 0, brokenIndex = -1;
  const seen = new Set();
  for (let i = 0; i < arr.length; i++) {
    const e = arr[i];
    if (!e?.hash) { legacy++; continue; }
    if (!anchor) {
      anchor = true;
      if (chainHashOf(e) !== e.hash) { brokenIndex = i; break; }
      checked++; seen.add(e.hash); lastHash = e.hash;
      continue;
    }
    if (e.prev !== lastHash) {
      if (seen.has(e.prev)) forks++; // تفرع دمج أجهزة متزامنة — مشروع
      else { brokenIndex = i; break; }
    }
    if (chainHashOf(e) !== e.hash) { brokenIndex = i; break; }
    checked++; seen.add(e.hash); lastHash = e.hash;
  }
  return { ok: brokenIndex < 0, checked, legacy, forks, brokenIndex, total: arr.length };
}
