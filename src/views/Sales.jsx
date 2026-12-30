import { useMemo, useState } from 'react';
import { money, num, uid, fmtDateTime, todayStr, dayStrOf, exportCSV } from '../lib/utils.js';
import { Modal, Empty, Receipt, InvoiceShareButtons, PinPromptModal } from '../components/ui.jsx';
import { hashSecret } from '../lib/crypto.js';
const upgradeManagerPin = (mutate) => (pin) => mutate((d) => { d.settings.managerPinHash = hashSecret(pin); });

export default function Sales({ db, mutate, notify, printDoc }) {
  const [q, setQ] = useState('');
  const [shown, setShown] = useState(120);
  const [payF, setPayF] = useState('all');
  const [typeF, setTypeF] = useState('all'); // نوع البيع: الكل | تجزئة | جملة (2.61)
  const [pinGate, setPinGate] = useState(false);
  const [dateF, setDateF] = useState('');
  const [detail, setDetail] = useState(null);
  const [returnFor, setReturnFor] = useState(null);
  const [retMap, setRetMap] = useState({});

  const custById = useMemo(() => new Map(db.customers.map((c) => [c.id, c.name])), [db.customers]);
  const cashById = useMemo(() => new Map(db.employees.map((e) => [e.id, e.name])), [db.employees]);
  const custName = (id) => custById.get(id) || (id ? '—' : 'زبون عابر');
  const cashierName = (id) => cashById.get(id) || '—';

  const filtered = useMemo(() => db.sales.filter((s) => {
    if (payF !== 'all' && s.payment !== payF) return false;
    if (typeF !== 'all' && (s.saleType === 'wholesale' ? 'wholesale' : 'retail') !== typeF) return false;
    if (dateF && dayStrOf(s.date) !== dateF) return false;
    if (q && !(s.invoiceNo.toLowerCase().includes(q.toLowerCase()) || custName(s.customerId).includes(q) || cashierName(s.cashierId).includes(q))) return false;
    return true;
  }).sort((a, b) => b.date.localeCompare(a.date)), [db.sales, db.customers, db.employees, q, payF, typeF, dateF]);

  const today = todayStr();
  const todayNet = db.sales.filter((s) => dayStrOf(s.date) === today).reduce((a, s) => a + (s.type === 'return' ? -Math.abs(s.total) : s.total), 0);
  const returnsCount = db.sales.filter((s) => s.type === 'return').length;

  const exportSales = () => exportCSV('sales.csv',
    ['رقم الفاتورة', 'التاريخ', 'النوع', 'نوع البيع', 'العميل', 'الكاشير', 'عدد الأصناف', 'المجموع', 'الخصم', 'الضريبة', 'الإجمالي', 'الدفع', 'الحالة'],
    filtered.map((s) => [s.invoiceNo, s.date, s.type === 'return' ? 'مرتجع' : 'بيع', s.saleType === 'wholesale' ? 'جملة' : 'تجزئة', custName(s.customerId), cashierName(s.cashierId), s.items.length, s.subtotal, s.discount, s.tax, s.total, s.payment, s.status]));

  const openReturn = (sale) => {
    const m = {};
    sale.items.forEach((it, i) => { m[i] = Math.max(0, it.qty - (it.returnedQty || 0)); });
    setRetMap(m); setReturnFor(sale);
  };

  const doReturn = (force = false) => {
    const sale = returnFor;
    const lines = sale.items.map((it, i) => ({ it, idx: i, qty: parseFloat(retMap[i]) || 0 })).filter((x) => x.qty > 0);
    if (!lines.length) return notify('حدد كمية مرتجعة لصنف واحد على الأقل', 'err');
    for (const { it, qty } of lines) {
      if (qty > it.qty - (it.returnedQty || 0)) return notify(`كمية إرجاع «${it.name}» أكبر من المتبقي`, 'err');
    }
    const ratio = sale.subtotal > 0 ? (sale.discount || 0) / sale.subtotal : 0;
    let refundSubtotal = 0, refundCogs = 0;
    lines.forEach(({ it, qty }) => { refundSubtotal += qty * it.price; refundCogs += qty * (it.cost || 0); });
    const refundDisc = refundSubtotal * ratio;
    const refundNet = refundSubtotal - refundDisc;
    const saleIncluded = sale.taxIncluded !== undefined ? sale.taxIncluded : db.settings.taxIncluded;
    const origNet = saleIncluded ? sale.total : sale.total - (sale.tax || 0);
    const taxRatio = origNet > 0 ? (sale.tax || 0) / origNet : 0;
    let refundTax = refundNet * taxRatio;
    let refundTotal = saleIncluded ? refundNet : refundNet + refundTax;
    const priorReturns = db.sales.filter((x) => x.type === 'return' && (x.originalSaleId === sale.id || String(x.invoiceNo).startsWith(`${sale.invoiceNo}-R`)));
    const priorRefunded = priorReturns.reduce((a, x) => a + x.total, 0);
    const remainingRefund = Math.max(0, sale.total - priorRefunded);
    if (refundTotal > remainingRefund + 0.005) {
      const scale = refundTotal > 0 ? remainingRefund / refundTotal : 0;
      refundTax = Math.round(refundTax * scale * 100) / 100;
      refundTotal = remainingRefund;
    }
    if (force !== true && db.settings.managerPinHash && refundTotal > (Number(db.settings.sensitiveReturnValue) || 5000)) { setPinGate(true); return; }
    const refundProfit = (saleIncluded ? refundNet - refundTax : refundNet) - refundCogs * (1 - ratio);
    const retSuffix = priorReturns.length ? String(priorReturns.length + 1) : '';
    const retRecord = {
      id: uid('sale'), invoiceNo: `${sale.invoiceNo}-R${retSuffix}`, originalSaleId: sale.id, taxIncluded: saleIncluded, date: new Date().toISOString(),
      items: lines.map(({ it, qty }) => ({ ...it, qty, returnedQty: qty })),
      subtotal: Math.round(refundSubtotal * 100) / 100, discount: Math.round(refundDisc * 100) / 100,
      tax: Math.round(refundTax * 100) / 100, total: Math.round(refundTotal * 100) / 100, profit: Math.round(refundProfit * 100) / 100,
      payment: sale.payment === 'آجل' ? 'آجل' : sale.payment, tendered: 0, change: 0,
      customerId: sale.customerId, cashierId: sale.cashierId, status: 'مرتجع بيع', type: 'return', saleType: sale.saleType === 'wholesale' ? 'wholesale' : 'retail', pointsEarned: 0, pointsRedeemed: 0,
    };
    mutate((d) => {
      d.sales.push(retRecord);
      const orig = d.sales.find((x) => x.id === sale.id);
      if (orig) {
        lines.forEach(({ idx, qty }) => { orig.items[idx].returnedQty = (orig.items[idx].returnedQty || 0) + qty; });
        const fully = orig.items.every((it) => (it.returnedQty || 0) >= it.qty);
        orig.status = fully ? 'مرتجعة كلياً' : 'مرتجعة جزئياً';
      }
      lines.forEach(({ it, qty }) => {
        const p = d.products.find((x) => x.id === it.productId);
        if (p) { p.stock = Math.round((p.stock + qty) * 100) / 100; d.movements.push({ id: uid('mov'), date: retRecord.date, productId: p.id, productName: p.name, type: 'IN', qty, reason: `مرتجع بيع ${retRecord.invoiceNo}`, balanceAfter: p.stock }); }
      });
      if (sale.customerId) {
        const cu = d.customers.find((x) => x.id === sale.customerId);
        if (cu) {
          if (sale.payment === 'آجل') cu.balance = Math.round(((cu.balance || 0) - refundTotal) * 100) / 100;
          cu.lifetime = Math.max(0, (cu.lifetime || 0) - refundTotal);
          cu.points = Math.max(0, (cu.points || 0) - Math.floor(refundTotal / 100) * (d.settings.pointsPer100 || 1));
        }
      }
    });
    notify(`تم إنشاء مرتجع ${retRecord.invoiceNo} بقيمة ${money(refundTotal)} ✅ — أُعيدت البضاعة للمخزون`);
    setReturnFor(null); setDetail(null);
  };

  return (
    <div>
      <div className="grid g3 stagger" style={{ marginBottom: 16 }}>
        <div className="stat riseIn"><div className="lbl">صافي مبيعات اليوم</div><div className="val">{money(todayNet)}</div><div className="hint">بعد خصم المرتجعات</div></div>
        <div className="stat gold riseIn"><div className="lbl">إجمالي الفواتير المعروضة</div><div className="val">{num(filtered.length, 0)}</div><div className="hint">بيع ومرتجعات</div></div>
        <div className="stat red riseIn"><div className="lbl">مرتجعات مسجلة</div><div className="val">{num(returnsCount, 0)}</div><div className="hint">تُعيد البضاعة للمخزون تلقائياً</div></div>
      </div>

      <div className="card">
        <div className="row" style={{ marginBottom: 12 }}>
          <div className="search"><span className="sic">🔍</span><input placeholder="بحث برقم الفاتورة أو العميل أو الكاشير..." value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <select className="select" style={{ width: 150 }} value={typeF} onChange={(e) => setTypeF(e.target.value)} aria-label="نوع البيع">
            <option value="all">كل أنواع البيع</option><option value="retail">🛍️ تجزئة — سعر الرف</option><option value="wholesale">📦 جملة — سعر الجملة</option>
          </select>
          <select className="select" style={{ width: 150 }} value={payF} onChange={(e) => setPayF(e.target.value)}>
            <option value="all">كل طرق الدفع</option>{['نقدي', 'بطاقة', 'محفظة إلكترونية', 'آجل'].map((m) => <option key={m}>{m}</option>)}
          </select>
          <input className="input" style={{ width: 170 }} type="date" value={dateF} onChange={(e) => setDateF(e.target.value)} aria-label="تاريخ" />
          <button type="button" className="btn ghost" onClick={exportSales}>📤 تصدير CSV</button>
        </div>
        <div className="tbl-wrap">
          <table>
            <thead><tr><th>الفاتورة</th><th>التاريخ</th><th>العميل</th><th>الكاشير</th><th>الأصناف</th><th>الدفع</th><th>الإجمالي</th><th>الحالة</th><th>إجراءات</th></tr></thead>
            <tbody>
              {filtered.slice(0, shown).map((s, i) => (
                <tr key={s.id} style={{ animation: i < 12 ? `riseIn .35s var(--ease-out) ${0.025 * i}s backwards` : undefined, ...(s.type === 'return' ? { background: 'var(--danger-bg)' } : {}) }}>
                  <td><b>{s.invoiceNo}</b>{s.type === 'return' && <span className="badge red" style={{ marginInlineStart: 5 }}>مرتجع</span>}{s.saleType === 'wholesale' && <span className="badge gold" style={{ marginInlineStart: 5 }} title="بيع بالجملة — أسعار الجملة">📦 جملة</span>}</td>
                  <td style={{ fontSize: 13 }}>{fmtDateTime(s.date)}</td>
                  <td>{custName(s.customerId)}</td><td>{cashierName(s.cashierId)}</td>
                  <td>{s.items.length}</td><td>{s.payment}</td>
                  <td><b className={s.type === 'return' ? 'amt-strong ret' : 'amt-strong'}>{s.type === 'return' ? `- ${money(s.total)}` : money(s.total)}</b></td>
                  <td><span className={`badge ${s.status === 'مكتملة' ? 'ok' : s.status?.includes('كلياً') ? 'red' : 'warn'}`}>{s.status}</span></td>
                  <td>
                    <div className="row" style={{ gap: 5, flexWrap: 'nowrap' }}>
                      <button type="button" className="btn ghost sm" aria-label="عرض تفاصيل الفاتورة" onClick={() => setDetail(s)}>👁️</button>
                      <button type="button" className="btn ghost sm" title="طباعة إيصال" onClick={() => printDoc('receipt', s)}>🖨️</button>
                      <button type="button" className="btn ghost sm" title="فاتورة A4" onClick={() => printDoc('invoice', s)}>📄</button>
                      <InvoiceShareButtons db={db} sale={s} notify={notify} compact />
                      {s.type === 'sale' && s.status !== 'مرتجعة كلياً' && <button type="button" className="btn danger sm" onClick={() => openReturn(s)}>↩️ مرتجع</button>}
                    </div>
                  </td>
                </tr>
              ))}
              {filtered.length > shown && <tr><td colSpan={9}><button type="button" className="btn ghost block" onClick={() => setShown((v) => v + 120)}>عرض المزيد — باقي {filtered.length - shown} فاتورة</button></td></tr>}
              {filtered.length === 0 && <tr><td colSpan={9}><Empty icon="🧾" text="لا فواتير مطابقة" /></td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {detail && (
        <Modal title={`فاتورة ${detail.invoiceNo}`} sub={`${fmtDateTime(detail.date)} · ${detail.payment} · الحالة: ${detail.status}`} onClose={() => setDetail(null)} wide>
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(280px,1fr))' }}>
            <div>
              <table>
                <thead><tr><th>الصنف</th><th>الكمية</th><th>السعر</th><th>الإجمالي</th></tr></thead>
                <tbody>
                  {detail.items.map((it, i) => (
                    <tr key={i}><td>{it.name}<br /><span style={{ fontSize: 12, color: 'var(--muted)' }}>مُرجع: {num(it.returnedQty || 0, 1)} من {num(it.qty, 1)}</span></td><td>{num(it.qty, 1)}</td><td>{money(it.price)}</td><td><b>{money(it.qty * it.price)}</b></td></tr>
                  ))}
                </tbody>
              </table>
              <div className="totals" style={{ marginTop: 10 }}>
                <div><span>المجموع</span><span>{money(detail.subtotal)}</span></div>
                {detail.discount > 0 && <div><span>خصم</span><span>- {money(detail.discount)}</span></div>}
                <div><span>الضريبة المحتواة</span><span>{money(detail.tax)}</span></div>
                <div className="grand"><span>الإجمالي</span><span>{money(detail.total)}</span></div>
              </div>
              <div className="row" style={{ marginTop: 12 }}>
                {detail.type === 'sale' && detail.status !== 'مرتجعة كلياً' && <button type="button" className="btn danger" onClick={() => openReturn(detail)}>↩️ إنشاء مرتجع بيع</button>}
                <InvoiceShareButtons db={db} sale={detail} notify={notify} />
                <button type="button" className="btn ghost" onClick={() => printDoc('receipt', detail)}>🖨️ إيصال حراري</button>
                <button type="button" className="btn gold" onClick={() => printDoc('invoice', detail)}>📄 فاتورة ضريبية</button>
              </div>
            </div>
            <div>
              <Receipt db={db} sale={detail} />
            </div>
          </div>
        </Modal>
      )}

      {returnFor && (
        <Modal title={`↩️ مرتجع على فاتورة ${returnFor.invoiceNo}`} sub="حدد الكمية المرجعة لكل صنف — ستعود للمخزون ويُعدّل حساب العميل تلقائياً" onClose={() => setReturnFor(null)} wide>
          <table className="stack-table">
            <thead><tr><th>الصنف</th><th>المباع</th><th>المُرجع سابقاً</th><th>المتبقي</th><th style={{ width: 130 }}>كمية الإرجاع الآن</th><th>قيمة الاسترداد</th></tr></thead>
            <tbody>
              {returnFor.items.map((it, i) => {
                const left = Math.round((it.qty - (it.returnedQty || 0)) * 100) / 100;
                const qv = parseFloat(retMap[i]) || 0;
                return (
                  <tr key={i}>
                    <td><b>{it.name}</b></td><td>{num(it.qty, 1)}</td><td>{num(it.returnedQty || 0, 1)}</td><td>{num(left, 1)}</td>
                    <td><input className="input" type="number" step="0.25" min="0" max={left} value={retMap[i] ?? ''} onChange={(e) => setRetMap({ ...retMap, [i]: e.target.value })} /></td>
                    <td><b style={{ color: 'var(--danger)' }}>{money(qv * it.price)}</b></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="alertbox warn">💡 سيُحتسب الاسترداد بعد خصم نسبة خصم الفاتورة الأصلية إن وُجدت، وستُضاف البضاعة للمخزون فوراً.</div>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn ghost" onClick={() => setReturnFor(null)}>إلغاء</button>
            <button type="button" className="btn danger" onClick={doReturn}>✅ تأكيد المرتجع</button>
          </div>
        </Modal>
      )}
      {pinGate && returnFor && <PinPromptModal hash={db.settings.managerPinHash} title="👨‍💼 اعتماد المدير — مرتجع كبير" sub="قيمة هذا المرتجع تتجاوز حد الاعتماد المؤسسي — أدخل رقم المدير للتنفيذ." onClose={() => setPinGate(false)} onUpgrade={upgradeManagerPin(mutate)} onSuccess={() => { setPinGate(false); doReturn(true); }} />}
    </div>
  );
}
