import { useEffect, useState } from 'react';
import { money, num, fmtDate, fmtDateTime, barcodeRuns } from '../lib/utils.js';

export function Modal({ title, sub, onClose, children, wide }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && onClose) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose && onClose(); }}>
      <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true">
        <div className="spread">
          <div>
            <h3>{title}</h3>
            {sub && <div className="msub">{sub}</div>}
          </div>
          <button className="btn ghost sm" onClick={onClose} aria-label="إغلاق">✕ إغلاق</button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function ConfirmButton({ label = 'حذف', className = 'btn danger sm', title = 'تأكيد الحذف', text = 'هل أنت متأكد؟ لا يمكن التراجع.', onConfirm }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className={className} onClick={() => setOpen(true)}>{label}</button>
      {open && (
        <Modal title={title} sub={text} onClose={() => setOpen(false)}>
          <div className="alertbox warn">⚠️ سيتم تنفيذ الإجراء فوراً ولا يمكن التراجع عنه.</div>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button className="btn ghost" onClick={() => setOpen(false)}>إلغاء</button>
            <button className="btn danger" onClick={() => { setOpen(false); onConfirm(); }}>نعم، تأكيد</button>
          </div>
        </Modal>
      )}
    </>
  );
}

export function Stat({ label, value, hint, icon, cls = '' }) {
  return (
    <div className={`stat ${cls}`}>
      <div className="lbl">{label}</div>
      <div className="val">{value}</div>
      {hint && <div className="hint">{hint}</div>}
      {icon && <div className="big-ic">{icon}</div>}
    </div>
  );
}

export function Empty({ icon = '📭', text = 'لا توجد نتائج' }) {
  return <div className="empty"><div style={{ fontSize: 40 }}>{icon}</div><div>{text}</div></div>;
}

export function Field({ label, children, span }) {
  return (
    <div className="field" style={span ? { gridColumn: '1 / -1' } : undefined}>
      <label className="fl">{label}</label>
      {children}
    </div>
  );
}

export function Barcode({ code, height = 44 }) {
  // Real scannable barcode (EAN-13 / Code128-B) — see barcodeModules in utils.
  const runs = barcodeRuns(code);
  const quiet = 10; // quiet-zone modules each side — scanners need it
  const totalW = runs.reduce((a, b) => a + b, 0) + quiet * 2;
  let x = quiet;
  const rects = runs.map((w, i) => {
    const rx = x; x += w;
    return i % 2 === 0 ? <rect key={i} x={rx} y={0} width={w} height={height} fill="#111" /> : null;
  });
  return (
    <svg viewBox={`0 0 ${totalW} ${height}`} width="100%" preserveAspectRatio="none" style={{ maxWidth: 210, height }} aria-label={`barcode ${code}`}>
      <rect width={totalW} height={height} fill="#fff" />
      {rects}
    </svg>
  );
}

const partyName = (db, id, list) => list.find((x) => x.id === id)?.name || '';
const isReturn = (sale) => sale.type === 'return';
const taxIncludedOf = (db, sale) => (sale.taxIncluded !== undefined ? sale.taxIncluded : db.settings.taxIncluded);
const payLineOf = (sale) => {
  if (sale.tendered > 0) return `المُسلّم ${money(sale.tendered)} · الباقي ${money(sale.change)}`;
  if (sale.payment === 'آجل') return isReturn(sale) ? 'آجل — يُخصم من مستحق العميل' : 'آجل — يُسجّل على حساب العميل';
  return money(sale.total);
};

export function Receipt({ db, sale }) {
  const s = db.settings;
  const customer = partyName(db, sale.customerId, db.customers);
  const cashier = partyName(db, sale.cashierId, db.employees);
  const included = taxIncludedOf(db, sale);
  return (
    <div className="receipt">
      <div style={{ textAlign: 'center', fontSize: 26 }}>🛒</div>
      <h4>{s.storeName}</h4>
      {isReturn(sale) && <div style={{ textAlign: 'center', fontWeight: 900, color: '#b91c1c', border: '1.5px solid #b91c1c', borderRadius: 8, padding: '3px 8px', marginTop: 4 }}>⚠️ إيصال مرتجع بيع</div>}
      <div className="c">
        {s.address}<br />
        تليفون: {s.phone} {s.taxId && <><br />رقم ضريبي: {s.taxId}</>}
      </div>
      <div className="dash" />
      <div className="spread" style={{ fontSize: 12 }}>
        <span>فاتورة: {sale.invoiceNo}</span><span>{fmtDateTime(sale.date)}</span>
      </div>
      <div className="spread" style={{ fontSize: 12 }}>
        <span>الكاشير: {cashier || '—'}</span><span>{customer ? `العميل: ${customer}` : 'زبون عابر'}</span>
      </div>
      <div className="dash" />
      <table>
        <tbody>
          {sale.items.map((it, i) => (
            <tr key={i}>
              <td style={{ width: '52%' }}>{it.name}<br /><span style={{ color: '#555', fontSize: 11 }}>{num(it.qty, 2)} × {money(it.price)}</span></td>
              <td style={{ textAlign: 'left', fontWeight: 700 }}>{money(it.qty * it.price)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="dash" />
      <div className="spread"><span>المجموع</span><b>{money(sale.subtotal)}</b></div>
      {sale.discount > 0 && <div className="spread"><span>خصم {sale.couponCode ? `(${sale.couponCode})` : ''}</span><b>- {money(sale.discount)}</b></div>}
      <div className="spread"><span>{included ? `شامل ضريبة القيمة المضافة ${s.taxRate}٪` : `ضريبة القيمة المضافة المضافة ${s.taxRate}٪`}</span><b>{money(sale.tax)}</b></div>
      <div className="total-row" style={{ marginTop: 6 }}><span>الإجمالي</span><span>{isReturn(sale) ? `- ${money(sale.total)}` : money(sale.total)}</span></div>
      <div className="spread"><span>الدفع: {sale.payment}</span><span>{payLineOf(sale)}</span></div>
      {sale.pointsRedeemed > 0 && <div className="c">نقاط ولاء مستبدلة: -{sale.pointsRedeemed} ⭐</div>}
      {sale.pointsEarned > 0 && <div className="c">نقاط ولاء مكتسبة: +{sale.pointsEarned} ⭐</div>}
      {sale.status && sale.status !== 'مكتملة' && !isReturn(sale) && <div className="c" style={{ fontWeight: 800 }}>حالة: {sale.status}</div>}
      <div className="dash" />
      <div className="c">{s.receiptMsg}</div>
      <div className="c" style={{ marginTop: 8 }}>
        <Barcode code={sale.invoiceNo} height={34} />
        <div style={{ letterSpacing: 2 }}>{sale.invoiceNo}</div>
      </div>
    </div>
  );
}

export function InvoiceA4({ db, sale }) {
  const s = db.settings;
  const customer = db.customers.find((c) => c.id === sale.customerId);
  const cashier = partyName(db, sale.cashierId, db.employees);
  const included = taxIncludedOf(db, sale);
  return (
    <div className="a4">
      <div className="spread">
        <div>
          <h4>{s.storeName} — {isReturn(sale) ? 'إشعار مرتجع بيع' : 'فاتورة ضريبية'}</h4>
          <div style={{ color: '#555', fontSize: 13 }}>{s.address} · تليفون: {s.phone}{s.taxId && ` · رقم ضريبي: ${s.taxId}`}</div>
        </div>
        <div style={{ textAlign: 'left' }}>
          <div><b>{sale.invoiceNo}</b></div>
          <div>{fmtDateTime(sale.date)}</div>
        </div>
      </div>
      <div className="dash" style={{ borderTop: '2px solid #0b6b3a', margin: '14px 0' }} />
      <div className="spread" style={{ fontSize: 13 }}>
        <span>العميل: <b>{customer ? customer.name : 'زبون عابر'}</b>{customer?.phone && ` — ${customer.phone}`}</span>
        <span>الكاشير: {cashier || '—'} · الدفع: {sale.payment}</span>
      </div>
      <div className="tbl-wrap" style={{ marginTop: 12 }}>
        <table>
          <thead><tr><th>#</th><th>الصنف</th><th>الكمية</th><th>السعر</th><th>الإجمالي</th></tr></thead>
          <tbody>
            {sale.items.map((it, i) => (
              <tr key={i}><td>{i + 1}</td><td>{it.name}</td><td>{num(it.qty, 2)} {it.unit || ''}</td><td>{money(it.price)}</td><td><b>{money(it.qty * it.price)}</b></td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <div style={{ maxWidth: 300, marginInlineStart: 'auto', marginTop: 14 }}>
        <div className="spread"><span>المجموع قبل الخصم</span><span>{money(sale.subtotal)}</span></div>
        {sale.discount > 0 && <div className="spread"><span>خصم</span><span>- {money(sale.discount)}</span></div>}
        <div className="spread"><span>{included ? `منه ضريبة القيمة المضافة ${s.taxRate}٪` : `ضريبة القيمة المضافة المضافة ${s.taxRate}٪`}</span><span>{money(sale.tax)}</span></div>
        <div className="spread" style={{ fontWeight: 900, fontSize: 17, color: '#063f22' }}><span>الإجمالي المستحق</span><span>{isReturn(sale) ? `- ${money(sale.total)}` : money(sale.total)}</span></div>
        <div className="spread" style={{ marginTop: 6 }}><span>طريقة الدفع</span><span>{payLineOf(sale)}</span></div>
      </div>
      <div style={{ marginTop: 26, color: '#555', fontSize: 12, textAlign: 'center' }}>{s.receiptMsg}</div>
    </div>
  );
}

export function LabelsSheet({ db, items }) {
  // items: [{product, qty}]
  const s = db.settings;
  const labels = [];
  items.forEach(({ product, qty }) => { for (let i = 0; i < Math.min(qty, 500) && labels.length < 1000; i++) labels.push(product); });
  return (
    <div>
      <div className="barcode-labels">
        {labels.map((p, i) => (
          <div className="blabel" key={i}>
            <div style={{ fontSize: 11, color: '#555' }}>{s.storeName}</div>
            <div className="bn">{p.name}</div>
            <Barcode code={p.barcode || p.id} height={40} />
            <div style={{ fontSize: 11, letterSpacing: 1 }}>{p.barcode}</div>
            <div className="bp">{money(p.price)}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
