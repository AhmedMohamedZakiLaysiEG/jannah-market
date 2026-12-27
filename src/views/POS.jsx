import { useEffect, useMemo, useRef, useState } from 'react';
import { money, num, uid, todayStr } from '../lib/utils.js';
import { Modal, Receipt, Empty } from '../components/ui.jsx';

const loadHeld = () => { try { return JSON.parse(localStorage.getItem('jannah-held') || '[]'); } catch { return []; } };

export default function POS({ db, mutate, notify, printDoc }) {
  const s = db.settings;
  const [query, setQuery] = useState('');
  const [catId, setCatId] = useState('all');
  const [cart, setCart] = useState([]);
  const [cashierId, setCashierId] = useState(() => db.employees.find((e) => e.active && e.role === 'كاشير')?.id || db.employees[0]?.id || '');
  const [customerId, setCustomerId] = useState('');
  const [payment, setPayment] = useState('نقدي');
  const [couponInput, setCouponInput] = useState('');
  const [coupon, setCoupon] = useState(null);
  const [manualDisc, setManualDisc] = useState('');
  const [discType, setDiscType] = useState('fixed');
  const [tendered, setTendered] = useState('');
  const [redeemPoints, setRedeemPoints] = useState(0);
  const [lastSale, setLastSale] = useState(null);
  const [held, setHeld] = useState(loadHeld);
  const [showHeld, setShowHeld] = useState(false);
  const [showCust, setShowCust] = useState(false);
  const [showQuickProd, setShowQuickProd] = useState(false);
  const [scanCam, setScanCam] = useState(false);
  const searchRef = useRef(null);
  const scanBuffer = useRef({ text: '', last: 0 });

  useEffect(() => { searchRef.current?.focus(); }, []);
  useEffect(() => { localStorage.setItem('jannah-held', JSON.stringify(held)); }, [held]);

  const activeCashiers = db.employees.filter((e) => e.active && ['كاشير', 'مدير'].includes(e.role));
  const customer = db.customers.find((c) => c.id === customerId);

  const filtered = useMemo(() => {
    const q = query.trim();
    return db.products.filter((p) => p.active !== false)
      .filter((p) => catId === 'all' || p.categoryId === catId)
      .filter((p) => !q || p.name.includes(q) || (p.barcode || '').includes(q) || (p.sku || '').toLowerCase().includes(q.toLowerCase()));
  }, [db.products, query, catId]);

  const addToCart = (p, qty = 1) => {
    if (!p) return;
    setCart((prev) => {
      const ex = prev.find((c) => c.productId === p.id);
      if (ex) {
        const nq = Math.round((ex.qty + qty) * 100) / 100;
        if (nq > p.stock && p.stock >= 0) { notify(`المخزون المتاح من «${p.name}» هو ${num(p.stock, 1)} فقط`, 'err'); return prev; }
        return prev.map((c) => c.productId === p.id ? { ...c, qty: nq } : c);
      }
      return [...prev, { productId: p.id, name: p.name, barcode: p.barcode, unit: p.unit, qty, price: p.price, cost: p.cost || 0 }];
    });
  };

  // hardware barcode scanner: fast keystrokes ending with Enter
  useEffect(() => {
    const onKey = (e) => {
      if (e.target.matches('input,textarea,select') && document.activeElement !== searchRef.current) return;
      const now = Date.now();
      if (now - scanBuffer.current.last > 120) scanBuffer.current.text = '';
      scanBuffer.current.last = now;
      if (e.key === 'Enter' && scanBuffer.current.text.length >= 3) {
        const code = scanBuffer.current.text; scanBuffer.current.text = '';
        const p = db.products.find((x) => x.barcode === code);
        if (p) { addToCart(p); setQuery(''); notify(`تمت إضافة: ${p.name}`); }
        return;
      }
      if (e.key.length === 1) scanBuffer.current.text += e.key;
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db.products]);

  const subtotal = cart.reduce((a, c) => a + c.qty * c.price, 0);
  const cogs = cart.reduce((a, c) => a + c.qty * c.cost, 0);
  let couponDisc = 0;
  if (coupon) couponDisc = coupon.type === 'percent' ? subtotal * coupon.value / 100 : Math.min(coupon.value, subtotal);
  let manual = parseFloat(manualDisc) || 0;
  if (discType === 'percent') manual = subtotal * manual / 100;
  manual = Math.min(manual, subtotal);
  const redeemValue = Math.min((parseFloat(redeemPoints) || 0) * (s.pointValue || 1), customer?.points || 0) ;
  const discount = Math.min(subtotal, couponDisc + manual + redeemValue);
  const netBeforeTax = subtotal - discount;
  const tax = s.taxIncluded ? netBeforeTax * (s.taxRate || 0) / (100 + (s.taxRate || 0)) : netBeforeTax * (s.taxRate || 0) / 100;
  const total = s.taxIncluded ? netBeforeTax : netBeforeTax + tax;
  const profit = (s.taxIncluded ? netBeforeTax - tax : netBeforeTax) - cogs * (subtotal > 0 ? netBeforeTax / subtotal : 1);
  const tenderedNum = parseFloat(tendered) || 0;
  const change = payment === 'نقدي' && tenderedNum > 0 ? tenderedNum - total : 0;

  const applyCoupon = () => {
    const code = couponInput.trim().toUpperCase();
    const c = db.coupons.find((x) => x.code.toUpperCase() === code && x.active);
    if (!c) return notify('كود الخصم غير موجود أو غير مفعّل', 'err');
    if (todayStr() < c.start || todayStr() > c.end) return notify('كود الخصم منتهي الصلاحية', 'err');
    setCoupon(c); notify(`تم تطبيق كود ${c.code} 🎉`);
  };

  const clearCart = () => { setCart([]); setCoupon(null); setCouponInput(''); setManualDisc(''); setTendered(''); setRedeemPoints(0); setCustomerId(''); setPayment('نقدي'); };

  const holdBill = () => {
    if (!cart.length) return notify('السلة فارغة', 'err');
    const label = `فاتورة ${new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })} — ${money(subtotal)}`;
    setHeld((h) => [{ id: uid('hold'), label, date: new Date().toISOString(), cart, customerId, payment, cashierId }, ...h]);
    clearCart(); notify('تم تعليق الفاتورة 📌');
  };

  const checkout = () => {
    if (!cart.length) return notify('أضف أصنافاً إلى السلة أولاً', 'err');
    if (!cashierId) return notify('اختر الكاشير المسؤول عن الوردية', 'err');
    if (payment === 'آجل' && !customer) return notify('اختر عميلاً مسجلاً للبيع الآجل', 'err');
    if (payment === 'آجل' && customer.creditLimit > 0 && customer.balance + total > customer.creditLimit)
      return notify(`تجاوز حد الائتمان للعميل (${money(customer.creditLimit)})`, 'err');
    if (payment === 'نقدي' && tenderedNum > 0 && tenderedNum < total) return notify('المبلغ المُسلّم أقل من الإجمالي', 'err');
    for (const c of cart) {
      const p = db.products.find((x) => x.id === c.productId);
      if (p && c.qty > p.stock) return notify(`المخزون لا يكفي: ${p.name} (متاح ${num(p.stock, 1)})`, 'err');
    }
    const paidCashPart = Math.max(0, total - redeemValue);
    const pointsEarned = Math.floor(paidCashPart / 100) * (s.pointsPer100 || 1);
    const sale = {
      id: uid('sale'), invoiceNo: `INV-${s.invoiceSeq}`, date: new Date().toISOString(),
      items: cart.map((c) => ({ productId: c.productId, name: c.name, barcode: c.barcode, unit: c.unit, qty: c.qty, price: c.price, cost: c.cost, returnedQty: 0 })),
      subtotal, discount, couponCode: coupon?.code || '', tax: Math.round(tax * 100) / 100, total: Math.round(total * 100) / 100,
      profit: Math.round(profit * 100) / 100, payment, tendered: payment === 'نقدي' ? tenderedNum : 0, change: Math.max(0, change),
      customerId: customerId || '', cashierId, status: 'مكتملة', type: 'sale',
      pointsEarned, pointsRedeemed: redeemValue > 0 ? Math.floor(redeemValue / (s.pointValue || 1)) : 0,
    };
    mutate((d) => {
      d.settings.invoiceSeq += 1;
      d.sales.push(sale);
      cart.forEach((c) => {
        const p = d.products.find((x) => x.id === c.productId);
        if (p) {
          p.stock = Math.round((p.stock - c.qty) * 100) / 100;
          d.movements.push({ id: uid('mov'), date: sale.date, productId: p.id, productName: p.name, type: 'OUT', qty: -c.qty, reason: `بيع ${sale.invoiceNo}`, balanceAfter: p.stock });
        }
      });
      if (customer) {
        const cu = d.customers.find((x) => x.id === customer.id);
        if (cu) {
          cu.lifetime = (cu.lifetime || 0) + paidCashPart;
          cu.lastPurchase = todayStr();
          cu.points = Math.max(0, (cu.points || 0) - sale.pointsRedeemed + pointsEarned);
          if (payment === 'آجل') cu.balance = (cu.balance || 0) + (total - redeemValue);
        }
      }
    });
    setLastSale(sale); clearCart(); setQuery('');
    notify(`تمت الفاتورة ${sale.invoiceNo} بنجاح ✅`);
    setTimeout(() => searchRef.current?.focus(), 50);
  };

  const pressKey = (k) => setTendered((t) => k === 'C' ? '' : k === '⌫' ? t.slice(0, -1) : (t + k).slice(0, 12));

  return (
    <div>
      <div className="pos-layout">
        <div>
          <div className="card" style={{ padding: 14 }}>
            <div className="row" style={{ marginBottom: 10 }}>
              <div className="search">
                <span className="sic">🔍</span>
                <input ref={searchRef} value={query} onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') { const p = filtered.find((x) => x.barcode === query.trim()) || filtered[0]; if (p) { addToCart(p); setQuery(''); } } }}
                  placeholder="ابحث بالاسم أو امسح الباركود (SCANNER)..." />
              </div>
              <button className="btn ghost" onClick={() => setScanCam(true)}>📷 كاميرا</button>
              <button className="btn gold" onClick={() => setShowQuickProd(true)}>➕ صنف سريع</button>
            </div>
            <div className="chips" style={{ marginBottom: 10 }}>
              <button className={catId === 'all' ? 'on' : ''} onClick={() => setCatId('all')}>الكل</button>
              {db.categories.map((c) => <button key={c.id} className={catId === c.id ? 'on' : ''} onClick={() => setCatId(c.id)}>{c.icon} {c.name}</button>)}
            </div>
            <div className="pos-products">
              {filtered.map((p) => {
                const cat = db.categories.find((c) => c.id === p.categoryId);
                const low = p.stock <= (p.minStock || 5);
                return (
                  <button key={p.id} className={`pos-item ${p.stock <= 0 ? 'out' : low ? 'low' : ''}`} onClick={() => { addToCart(p); }}>
                    {p.stock <= 0 && <span className="tag">نافد</span>}
                    {low && p.stock > 0 && <span className="tag" style={{ background: 'var(--warn)' }}>قرب النفاد</span>}
                    <div className="ic">{p.icon || cat?.icon || '📦'}</div>
                    <div className="nm">{p.name}</div>
                    <div className="pr">{money(p.price)}</div>
                    <div className="st">{p.unit} · مخزون {num(p.stock, 1)}{p.barcode ? ` · ${p.barcode}` : ''}</div>
                  </button>
                );
              })}
              {filtered.length === 0 && <Empty icon="🔍" text={query ? `لا نتائج عن «${query}» — جرّب «صنف سريع» لإضافة الباركود` : 'لا توجد أصناف في هذا التصنيف'} />}
            </div>
          </div>
        </div>

        <div className="cart">
          <div className="spread">
            <h3 style={{ margin: 0 }}>🧾 شاشة الكاشير</h3>
            <span className="badge gold">{cart.length} صنف</span>
          </div>
          <div className="form-grid" style={{ marginTop: 12, gridTemplateColumns: '1fr 1fr' }}>
            <div className="field" style={{ marginBottom: 0 }}>
              <label className="fl">الكاشير / الوردية</label>
              <select className="select" value={cashierId} onChange={(e) => setCashierId(e.target.value)}>
                {activeCashiers.map((e) => <option key={e.id} value={e.id}>{e.name} ({e.role})</option>)}
              </select>
            </div>
            <div className="field" style={{ marginBottom: 0 }}>
              <label className="fl">العميل</label>
              <div className="row" style={{ gap: 5 }}>
                <select className="select" style={{ flex: 1 }} value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
                  <option value="">زبون عابر</option>
                  {db.customers.filter((c) => c.active !== false).map((c) => <option key={c.id} value={c.id}>{c.name}{c.balance > 0 ? ` (عليه ${num(c.balance, 0)})` : ''}</option>)}
                </select>
                <button className="btn ghost sm" onClick={() => setShowCust(true)} title="عميل جديد">➕</button>
              </div>
            </div>
          </div>

          <div style={{ maxHeight: 290, overflowY: 'auto', marginTop: 8 }}>
            {cart.length === 0 && <Empty icon="🛒" text="السلة فارغة — اضغط على أي صنف أو امسح باركود" />}
            {cart.map((c) => (
              <div className="cart-row" key={c.productId}>
                <div>
                  <div className="nm">{c.name}</div>
                  <div className="meta">
                    <input type="number" step="0.25" min="0" value={c.price} style={{ width: 72, padding: '2px 6px' }}
                      onChange={(e) => setCart((prev) => prev.map((x) => x.productId === c.productId ? { ...x, price: parseFloat(e.target.value) || 0 } : x))} aria-label="السعر" /> ج.م
                    {' '}× {c.unit}
                  </div>
                </div>
                <div style={{ textAlign: 'left' }}>
                  <b>{money(c.qty * c.price)}</b>
                  <div className="qtyctl" style={{ marginTop: 3 }}>
                    <button onClick={() => setCart((p) => p.map((x) => x.productId === c.productId ? { ...x, qty: Math.round((x.qty + 1) * 100) / 100 } : x))}>+</button>
                    <input type="number" step="0.25" min="0" value={c.qty} onChange={(e) => {
                      const v = parseFloat(e.target.value) || 0;
                      setCart((p) => v <= 0 ? p.filter((x) => x.productId !== c.productId) : p.map((x) => x.productId === c.productId ? { ...x, qty: v } : x));
                    }} />
                    <button onClick={() => setCart((p) => p.map((x) => x.productId === c.productId ? { ...x, qty: Math.round((x.qty - 1) * 100) / 100 } : x).filter((x) => x.qty > 0))}>−</button>
                    <button onClick={() => setCart((p) => p.filter((x) => x.productId !== c.productId))} style={{ color: 'var(--danger)' }}>🗑</button>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="row" style={{ marginTop: 8 }}>
            <input className="input" style={{ flex: 1, textTransform: 'uppercase' }} placeholder="كود خصم (WELCOME10)" value={couponInput} onChange={(e) => setCouponInput(e.target.value)} />
            <button className="btn ghost sm" onClick={applyCoupon}>تطبيق</button>
            {coupon && <span className="badge ok">{coupon.code} ✓ <button style={{ border: 0, background: 'none', cursor: 'pointer' }} onClick={() => setCoupon(null)}>✕</button></span>}
          </div>
          <div className="row" style={{ marginTop: 6 }}>
            <select className="select" style={{ width: 105 }} value={discType} onChange={(e) => setDiscType(e.target.value)}>
              <option value="fixed">خصم ج.م</option><option value="percent">خصم ٪</option>
            </select>
            <input className="input" style={{ flex: 1 }} type="number" min="0" placeholder="خصم يدوي" value={manualDisc} onChange={(e) => setManualDisc(e.target.value)} />
          </div>
          {customer && customer.points > 0 && (
            <div className="row" style={{ marginTop: 6 }}>
              <span style={{ fontSize: 13 }}>⭐ نقاط العميل: <b>{num(customer.points, 0)}</b> (النقطة = {money(s.pointValue || 1)})</span>
              <input className="input" style={{ width: 110 }} type="number" min="0" max={customer.points} placeholder="استبدال" value={redeemPoints || ''} onChange={(e) => setRedeemPoints(e.target.value)} />
            </div>
          )}

          <div className="totals" style={{ marginTop: 10 }}>
            <div><span>المجموع</span><span>{money(subtotal)}</span></div>
            {discount > 0 && <div><span>الخصومات{coupon ? ` (${coupon.code})` : ''}</span><span style={{ color: 'var(--danger)' }}>- {money(discount)}</span></div>}
            <div><span>منه ضريبة القيمة المضافة {s.taxRate}٪ {s.taxIncluded ? '(شامل)' : '(يُضاف)'}</span><span>{money(tax)}</span></div>
            <div className="grand"><span>الإجمالي المستحق</span><span>{money(total)}</span></div>
            {payment === 'نقدي' && tenderedNum > 0 && <div><span>الباقي للعميل</span><b style={{ color: 'var(--green)' }}>{money(Math.max(0, change))}</b></div>}
          </div>

          <div className="field" style={{ marginTop: 10 }}>
            <label className="fl">طريقة الدفع</label>
            <div className="chips">
              {['نقدي', 'بطاقة', 'محفظة إلكترونية', 'آجل'].map((m) => <button key={m} className={payment === m ? 'on' : ''} onClick={() => setPayment(m)}>{m}{m === 'نقدي' ? ' 💵' : m === 'بطاقة' ? ' 💳' : m === 'محفظة إلكترونية' ? ' 📱' : ' 📒'}</button>)}
            </div>
          </div>
          {payment === 'نقدي' && (
            <>
              <input className="input" inputMode="decimal" placeholder="المبلغ المُسلّم من العميل (لحساب الباقي)" value={tendered} onChange={(e) => setTendered(e.target.value.replace(/[^0-9.]/g, ''))} />
              <div className="kbd-grid" style={{ marginTop: 8 }}>
                {[1, 2, 3, 4, 5, 6, 7, 8, 9, 0, '⌫', 'C'].map((k) => <button key={k} onClick={() => pressKey(String(k))}>{k}</button>)}
              </div>
              <div className="row" style={{ marginTop: 8 }}>
                <span style={{ fontSize: 12, color: 'var(--muted)' }}>إكمال سريع:</span>
                {[50, 100, 200, 500].filter((v) => v >= total).map((v) => <button key={v} className="btn ghost sm" onClick={() => setTendered(String(v))}>{v}</button>)}
                <button className="btn ghost sm" onClick={() => setTendered(String(Math.ceil(total)))}>⌈المستحق⌉</button>
              </div>
            </>
          )}

          <button className="btn block" style={{ fontSize: 18, padding: 14, marginTop: 14 }} onClick={checkout}>✅ إتمام البيع — {money(total)}</button>
          <div className="row" style={{ marginTop: 8 }}>
            <button className="btn ghost sm" style={{ flex: 1 }} onClick={holdBill}>📌 تعليق الفاتورة</button>
            <button className="btn ghost sm" style={{ flex: 1 }} onClick={() => setShowHeld(true)}>📂 المعلّقة ({held.length})</button>
            <button className="btn ghost sm" style={{ flex: 1 }} onClick={clearCart}>🧹 تفريغ</button>
          </div>
        </div>
      </div>

      {lastSale && (
        <Modal title={`تمت الفاتورة ${lastSale.invoiceNo} ✅`} sub={`${lastSale.payment} · ${money(lastSale.total)}${lastSale.change > 0 ? ` · الباقي للعميل ${money(lastSale.change)}` : ''}`} onClose={() => setLastSale(null)}>
          <Receipt db={db} sale={lastSale} />
          <div className="row" style={{ justifyContent: 'center', marginTop: 14 }}>
            <button className="btn" onClick={() => printDoc('receipt', lastSale)}>🖨️ طباعة الإيصال</button>
            <button className="btn gold" onClick={() => printDoc('invoice', lastSale)}>📄 فاتورة ضريبية A4</button>
            <button className="btn ghost" onClick={() => setLastSale(null)}>فاتورة جديدة</button>
          </div>
        </Modal>
      )}

      {showHeld && (
        <Modal title="الفواتير المعلّقة" sub="استرجع أي فاتورة لإكمال البيع" onClose={() => setShowHeld(false)}>
          {held.length === 0 && <Empty icon="📂" text="لا توجد فواتير معلّقة" />}
          {held.map((h) => (
            <div key={h.id} className="spread" style={{ padding: '10px 0', borderBottom: '1px dashed var(--line)' }}>
              <span><b>{h.label}</b><br /><span style={{ fontSize: 12, color: 'var(--muted)' }}>{h.cart.length} صنف</span></span>
              <span className="row">
                <button className="btn sm" onClick={() => { setCart(h.cart); setCustomerId(h.customerId || ''); setPayment(h.payment || 'نقدي'); setCashierId(h.cashierId || cashierId); setHeld((x) => x.filter((y) => y.id !== h.id)); setShowHeld(false); notify('تم استرجاع الفاتورة المعلّقة'); }}>استرجاع</button>
                <button className="btn danger sm" onClick={() => setHeld((x) => x.filter((y) => y.id !== h.id))}>حذف</button>
              </span>
            </div>
          ))}
        </Modal>
      )}

      {showCust && <QuickCustomer onClose={() => setShowCust(false)} mutate={mutate} notify={notify} onDone={(id) => { setCustomerId(id); setShowCust(false); }} goCustomersNote />}
      {showQuickProd && <QuickProduct onClose={() => setShowQuickProd(false)} db={db} mutate={mutate} notify={notify} onDone={(p) => { setShowQuickProd(false); addToCart(p); }} />}
      {scanCam && <CameraScan db={db} onClose={() => setScanCam(false)} onFound={(p) => { addToCart(p); notify(`تم مسح: ${p.name}`); }} notify={notify} />}
    </div>
  );
}

function QuickCustomer({ onClose, mutate, notify, onDone }) {
  const [f, setF] = useState({ name: '', phone: '' });
  return (
    <Modal title="عميل جديد سريع" sub="سيظهر فوراً في شاشة الكاشير" onClose={onClose}>
      <div className="form-grid">
        <div className="field"><label className="fl">الاسم *</label><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
        <div className="field"><label className="fl">الموبايل</label><input className="input" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></div>
      </div>
      <button className="btn block" onClick={() => {
        if (!f.name.trim()) return notify('اكتب اسم العميل', 'err');
        const id = uid('cus');
        mutate((d) => d.customers.push({ id, name: f.name, phone: f.phone, address: '', balance: 0, points: 0, lifetime: 0, creditLimit: 0, active: true, lastPurchase: '', notes: '' }));
        notify('تمت إضافة العميل ✅'); onDone(id);
      }}>حفظ العميل</button>
    </Modal>
  );
}

function QuickProduct({ onClose, db, mutate, notify, onDone }) {
  const [f, setF] = useState({ name: '', barcode: '', price: '', cost: '', stock: '1', unit: 'قطعة', categoryId: db.categories[0]?.id || '' });
  return (
    <Modal title="إضافة صنف سريع من الكاشير" sub="مفيد عند مسح باركود غير مسجل" onClose={onClose}>
      <div className="form-grid">
        <div className="field"><label className="fl">اسم الصنف *</label><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
        <div className="field"><label className="fl">الباركود</label><input className="input" value={f.barcode} onChange={(e) => setF({ ...f, barcode: e.target.value })} /></div>
        <div className="field"><label className="fl">سعر البيع *</label><input className="input" type="number" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} /></div>
        <div className="field"><label className="fl">سعر الشراء</label><input className="input" type="number" value={f.cost} onChange={(e) => setF({ ...f, cost: e.target.value })} /></div>
        <div className="field"><label className="fl">الكمية الابتدائية</label><input className="input" type="number" value={f.stock} onChange={(e) => setF({ ...f, stock: e.target.value })} /></div>
        <div className="field"><label className="fl">الوحدة</label>
          <select className="select" value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })}>{['قطعة', 'علبة', 'كيس', 'زجاجة', 'كجم', 'لتر', 'طبق', 'ربطة'].map((u) => <option key={u}>{u}</option>)}</select>
        </div>
        <div className="field"><label className="fl">التصنيف</label>
          <select className="select" value={f.categoryId} onChange={(e) => setF({ ...f, categoryId: e.target.value })}>{db.categories.map((c) => <option key={c.id} value={c.id}>{c.icon} {c.name}</option>)}</select>
        </div>
      </div>
      <button className="btn block" onClick={() => {
        if (!f.name.trim() || !parseFloat(f.price)) return notify('اكتب اسم الصنف وسعر البيع', 'err');
        const p = { id: uid('p'), name: f.name, barcode: f.barcode || String(Date.now()).slice(-8), sku: '', categoryId: f.categoryId, brand: '', unit: f.unit, cost: parseFloat(f.cost) || 0, price: parseFloat(f.price), wholesale: 0, stock: parseFloat(f.stock) || 0, minStock: 3, expiry: '', supplierId: '', icon: '📦', active: true };
        mutate((d) => d.products.push(p));
        notify('تمت إضافة الصنف وإضافته للسلة ✅'); onDone(p);
      }}>حفظ وإضافة للسلة</button>
    </Modal>
  );
}

function CameraScan({ db, onClose, onFound, notify }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let alive = true; let raf;
    (async () => {
      try {
        if (!('BarcodeDetector' in window)) { setErr('متصفحك لا يدعم مسح الباركود بالكاميرا — استخدم قارئ USB أو ابحث بالاسم.'); return; }
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        streamRef.current = stream;
        if (videoRef.current) { videoRef.current.srcObject = stream; await videoRef.current.play(); }
        const detector = new window.BarcodeDetector({ formats: ['ean_13', 'ean_8', 'code_128', 'upc_a', 'upc_e'] });
        const loop = async () => {
          if (!alive || !videoRef.current) return;
          try {
            const codes = await detector.detect(videoRef.current);
            if (codes?.length) {
              const p = db.products.find((x) => x.barcode === codes[0].rawValue);
              if (p) { onFound(p); onClose(); return; }
              notify(`باركود ${codes[0].rawValue} غير مسجل — أضفه بـ«صنف سريع»`, 'err'); onClose(); return;
            }
          } catch { /* keep scanning */ }
          raf = requestAnimationFrame(loop);
        };
        loop();
      } catch { if (alive) setErr('تعذّر فتح الكاميرا — تأكد من منح الإذن.'); }
    })();
    return () => { alive = false; cancelAnimationFrame(raf); streamRef.current?.getTracks().forEach((t) => t.stop()); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <Modal title="📷 مسح الباركود بالكاميرا" sub="وجّه الكاميرا نحو باركود الصنف" onClose={onClose}>
      {err ? <div className="alertbox warn">{err}</div> : <video ref={videoRef} style={{ width: '100%', borderRadius: 14, background: '#000' }} muted playsInline />}
      <button className="btn ghost block" style={{ marginTop: 10 }} onClick={onClose}>إغلاق الكاميرا</button>
    </Modal>
  );
}
