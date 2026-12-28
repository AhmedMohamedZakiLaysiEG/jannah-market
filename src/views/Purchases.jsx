import { useMemo, useState } from 'react';
import { money, num, uid, fmtDate, productAlerts } from '../lib/utils.js';
import { Modal, Empty, Field, ConfirmButton } from '../components/ui.jsx';

export default function Purchases({ db, mutate, notify }) {
  const [showForm, setShowForm] = useState(null);
  const [shown, setShown] = useState(120); 
  const [detailId, setDetailId] = useState(null);
  const detail = db.purchases.find((p) => p.id === detailId) || null;
  const [payFor, setPayFor] = useState(null);
  const [payAmt, setPayAmt] = useState('');
  const [retQty, setRetQty] = useState({});

  const lowProducts = db.products.filter((p) => p.active !== false && productAlerts(p).some((a) => a.type === 'low' || a.type === 'out'));
  const totalPayable = db.purchases.filter((p) => p.status === 'مستلم').reduce((a, p) => a + (p.total - p.paid), 0);

  const emptyLine = (p) => ({ productId: p?.id || '', name: p?.name || '', qty: '', cost: p?.cost || '', expiry: '' });

  const openSuggested = () => {
    const bySup = {};
    lowProducts.forEach((p) => { const k = p.supplierId || ''; (bySup[k] = bySup[k] || []).push(p); });
    const supId = Object.keys(bySup).sort((a, b) => bySup[b].length - bySup[a].length)[0] || '';
    const lines = (bySup[supId] || lowProducts).slice(0, 20).map((p) => ({ productId: p.id, name: p.name, qty: Math.max(1, Math.round(((p.minStock || 5) * 2 - p.stock) || 10)), cost: p.cost, expiry: '' }));
    setShowForm({ supplierId: supId, lines: lines.length ? lines : [emptyLine()], notes: 'أمر شراء مقترح تلقائياً من تنبيهات المخزون', paid: '', receiveNow: true });
  };

  const formTotal = (showForm?.lines || []).reduce((a, l) => a + (parseFloat(l.qty) || 0) * (parseFloat(l.cost) || 0), 0);

  const savePO = () => {
    const lines = showForm.lines.filter((l) => l.productId && parseFloat(l.qty) > 0);
    if (!showForm.supplierId) return notify('اختر المورد', 'err');
    if (!lines.length) return notify('أضف صنفاً واحداً على الأقل', 'err');
    if (lines.some((l) => !(parseFloat(l.cost) > 0))) return notify('أدخل تكلفة وحدة صحيحة أكبر من صفر لكل بند', 'err');
    const total = Math.round(lines.reduce((a, l) => a + parseFloat(l.qty) * parseFloat(l.cost), 0) * 100) / 100;
    const paid = Math.min(Math.max(0, parseFloat(showForm.paid) || 0), total);
    if (showForm.receiveNow) {
      const missing = lines.filter((l) => !db.products.some((p) => p.id === l.productId));
      if (missing.length) return notify(`لا يمكن الاستلام — أصناف غير موجودة بالمخزون: ${missing.map((l) => l.name).join('، ')}`, 'err');
    }
    const po = {
      id: uid('po'), poNo: `PO-${db.settings.purchaseSeq}`, date: new Date().toISOString().slice(0, 19),
      supplierId: showForm.supplierId, status: showForm.receiveNow ? 'مستلم' : 'قيد الانتظار',
      paid: showForm.receiveNow ? paid : 0, total, notes: showForm.notes || '',
      items: lines.map((l) => ({ productId: l.productId, name: l.name, qty: parseFloat(l.qty), cost: parseFloat(l.cost) || 0, expiry: l.expiry || '', returnedQty: 0 })),
    };
    mutate((d) => {
      d.settings.purchaseSeq += 1;
      d.purchases.push(po);
      if (po.status === 'مستلم') receiveInto(d, po, paid);
    });
    notify(showForm.receiveNow ? `تم استلام ${po.poNo} وتحديث المخزون 📥` : `تم إنشاء ${po.poNo} بانتظار التوصيل`);
    setShowForm(null);
  };

  const receiveInto = (d, po, paidNow = 0) => {
    po.items.forEach((it) => {
      const p = d.products.find((x) => x.id === it.productId);
      if (p) {
        p.stock = Math.round((p.stock + it.qty) * 100) / 100;
        if (it.cost > 0) p.cost = it.cost;
        if (it.expiry) p.expiry = it.expiry;
        d.movements.push({ id: uid('mov'), date: new Date().toISOString(), productId: p.id, productName: p.name, type: 'IN', qty: it.qty, reason: `استلام ${po.poNo}`, balanceAfter: p.stock });
      }
    });
    const sup = d.suppliers.find((x) => x.id === po.supplierId);
    if (sup) sup.balance = Math.round(((sup.balance || 0) + (po.total - paidNow)) * 100) / 100;
    if (paidNow > 0) d.cashPayments.push({ id: uid('pay'), date: new Date().toISOString(), partyType: 'supplier', partyId: po.supplierId, amount: paidNow, method: 'من الخزنة', notes: `دفعة عند استلام ${po.poNo}` });
  };

  const receivePO = (po) => {
    const missing = po.items.filter((it) => !db.products.some((p) => p.id === it.productId));
    if (missing.length) return notify(`لا يمكن الاستلام — أصناف محذوفة من المخزون: ${missing.map((m) => m.name).join('، ')}`, 'err');
    mutate((d) => {
      const x = d.purchases.find((p) => p.id === po.id); if (!x) return;
      x.status = 'مستلم'; receiveInto(d, x, 0);
    });
    notify(`تم استلام ${po.poNo} وإضافة البضاعة للمخزون ✅`); setDetailId(null);
  };

  const payPO = () => {
    const amt = parseFloat(payAmt);
    if (!amt || amt <= 0) return notify('أدخل مبلغاً صحيحاً', 'err');
    mutate((d) => {
      const po = d.purchases.find((p) => p.id === payFor.id); if (!po) return;
      const real = Math.max(0, Math.min(amt, po.total - po.paid));
      if (real <= 0) return;
      po.paid = Math.round((po.paid + real) * 100) / 100;
      const sup = d.suppliers.find((x) => x.id === po.supplierId);
      if (sup) sup.balance = Math.round(((sup.balance || 0) - real) * 100) / 100;
      d.cashPayments.push({ id: uid('pay'), date: new Date().toISOString(), partyType: 'supplier', partyId: po.supplierId, amount: real, method: 'من الخزنة', notes: `سداد ${po.poNo}` });
    });
    notify('تم السداد ✅'); setPayFor(null); setPayAmt('');
  };

  const returnItem = (po, idx) => {
    const qty = parseFloat(retQty[idx]) || 0;
    const it = po.items[idx];
    const remaining = it.qty - (it.returnedQty || 0);
    if (qty <= 0 || qty > remaining) return notify(`كمية الإرجاع يجب أن تكون بين 0 و ${num(remaining, 1)}`, 'err');
    const prod = db.products.find((pr) => pr.id === it.productId);
    if (prod && qty > prod.stock) return notify(`لا يمكن إرجاع ${num(qty, 1)} — المتوفر بالمخزون ${num(prod.stock, 1)} فقط (الباقي بيعته)`, 'err');
    mutate((d) => {
      const x = d.purchases.find((p) => p.id === po.id); const item = x.items[idx];
      item.returnedQty = (item.returnedQty || 0) + qty;
      const p = d.products.find((pr) => pr.id === item.productId);
      if (p) { p.stock = Math.round((p.stock - qty) * 100) / 100; d.movements.push({ id: uid('mov'), date: new Date().toISOString(), productId: p.id, productName: p.name, type: 'ADJUST', qty: -qty, reason: `مرتجع شراء ${x.poNo}`, balanceAfter: p.stock }); }
      const sup = d.suppliers.find((s2) => s2.id === x.supplierId);
      const val = Math.round(qty * item.cost * 100) / 100;
      if (sup) sup.balance = Math.round(((sup.balance || 0) - val) * 100) / 100;
      x.total = Math.round((x.total - val) * 100) / 100;
      if (x.paid > x.total) x.paid = x.total;
    });
    notify('تم إرجاع الصنف للمورد ✅'); setRetQty({});
  };

  const sorted = useMemo(() => [...db.purchases].sort((a, b) => b.date.localeCompare(a.date)), [db.purchases]);
  const supName = (id) => db.suppliers.find((s) => s.id === id)?.name || '—';

  return (
    <div>
      <div className="grid g3" style={{ marginBottom: 16 }}>
        <div className="stat"><div className="lbl">إجمالي أوامر الشراء</div><div className="val">{num(db.purchases.length, 0)}</div><div className="hint">بانتظار الاستلام: {db.purchases.filter((p) => p.status === 'قيد الانتظار').length}</div></div>
        <div className="stat gold"><div className="lbl">المتبقي للموردين (مستلم ولم يُسدد)</div><div className="val">{money(totalPayable)}</div><div className="big-ic">🚚</div></div>
        <div className="stat red"><div className="lbl">أصناف تحتاج إعادة طلب</div><div className="val">{num(lowProducts.length, 0)}</div><div className="hint">منخفضة أو نافدة بالمتجر</div></div>
      </div>

      <div className="card">
        <div className="row" style={{ marginBottom: 12 }}>
          <button type="button" className="btn" onClick={() => setShowForm({ supplierId: db.suppliers[0]?.id || '', lines: [emptyLine()], notes: '', paid: '', receiveNow: true })}>➕ أمر شراء جديد</button>
          <button type="button" className="btn gold" disabled={!lowProducts.length} onClick={openSuggested}>🤖 اقتراح شراء تلقائي ({lowProducts.length})</button>
        </div>
        <div className="tbl-wrap">
          <table>
            <thead><tr><th>رقم الأمر</th><th>التاريخ</th><th>المورد</th><th>الأصناف</th><th>الإجمالي</th><th>المسدد</th><th>المتبقي</th><th>الحالة</th><th>إجراءات</th></tr></thead>
            <tbody>
              {sorted.slice(0, shown).map((po) => (
                <tr key={po.id}>
                  <td><b>{po.poNo}</b></td><td>{fmtDate(po.date)}</td><td>{supName(po.supplierId)}</td>
                  <td>{po.items.length} صنف</td><td><b>{money(po.total)}</b></td><td>{money(po.paid)}</td>
                  <td>{po.total - po.paid > 0 ? <span className="badge warn">{money(po.total - po.paid)}</span> : <span className="badge ok">خالص ✓</span>}</td>
                  <td><span className={`badge ${po.status === 'مستلم' ? 'ok' : 'gold'}`}>{po.status}</span></td>
                  <td>
                    <div className="row" style={{ gap: 5, flexWrap: 'nowrap' }}>
                      <button type="button" className="btn ghost sm" onClick={() => { setDetailId(po); setRetQty({}); }}>👁️ تفاصيل</button>
                      {po.status === 'قيد الانتظار' && <button type="button" className="btn sm" onClick={() => receivePO(po)}>📥 استلام</button>}
                      {po.status === 'مستلم' && po.total > po.paid && <button type="button" className="btn gold sm" onClick={() => { setPayFor(po); setPayAmt(String(po.total - po.paid)); }}>💸 سداد</button>}
                    </div>
                  </td>
                </tr>
              ))}
              {sorted.length > shown && <tr><td colSpan={9}><button type="button" className="btn ghost block" onClick={() => setShown((v) => v + 120)}>عرض المزيد — باقي {sorted.length - shown} أمر</button></td></tr>}
              {sorted.length === 0 && <tr><td colSpan={9}><Empty icon="🚚" text="لا أوامر شراء بعد — أنشئ أول أمر من زر «أمر شراء جديد»" /></td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {showForm && (
        <Modal title="➕ أمر شراء / استلام بضاعة" sub="اختر منتجات من المخزون الحالي — أي منتج جديد يُضاف من شاشة الأصناف" onClose={() => setShowForm(null)} wide>
          <div className="form-grid">
            <Field label="المورد *"><select className="select" value={showForm.supplierId} onChange={(e) => setShowForm({ ...showForm, supplierId: e.target.value })}><option value="">— اختر المورد —</option>{db.suppliers.filter((s) => s.active !== false).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
            <Field label="ملاحظات"><input className="input" value={showForm.notes} onChange={(e) => setShowForm({ ...showForm, notes: e.target.value })} placeholder="ملاحظات" /></Field>
            <Field label="مدفوع مقدماً عند الاستلام (ج.م)"><input className="input" type="number" value={showForm.paid} onChange={(e) => setShowForm({ ...showForm, paid: e.target.value })} /></Field>
            <Field label="حالة الأمر"><select className="select" value={showForm.receiveNow ? '1' : '0'} onChange={(e) => setShowForm({ ...showForm, receiveNow: e.target.value === '1' })}><option value="1">استلام فوري الآن (يحدّث المخزون)</option><option value="0">طلب معلّق (لم يصل بعد)</option></select></Field>
          </div>
          <table>
            <thead><tr><th>الصنف</th><th style={{ width: 110 }}>الكمية</th><th style={{ width: 120 }}>تكلفة الوحدة</th><th style={{ width: 160 }}>تاريخ انتهاء (اختياري)</th><th>الإجمالي</th><th></th></tr></thead>
            <tbody>
              {showForm.lines.map((l, i) => (
                <tr key={i}>
                  <td>
                    <select className="select" value={l.productId} onChange={(e) => {
                      const p = db.products.find((x) => x.id === e.target.value);
                      setShowForm({ ...showForm, lines: showForm.lines.map((x, j) => j === i ? { ...x, productId: p?.id || '', name: p?.name || '', cost: p?.cost ?? x.cost } : x) });
                    }}>
                      <option value="">— اختر صنف —</option>
                      {db.products.filter((p) => p.active !== false).map((p) => <option key={p.id} value={p.id}>{p.icon} {p.name} (مخزون {num(p.stock, 1)})</option>)}
                    </select>
                  </td>
                  <td><input className="input" type="number" step="0.25" value={l.qty} onChange={(e) => setShowForm({ ...showForm, lines: showForm.lines.map((x, j) => j === i ? { ...x, qty: e.target.value } : x) })} /></td>
                  <td><input className="input" type="number" step="0.01" value={l.cost} onChange={(e) => setShowForm({ ...showForm, lines: showForm.lines.map((x, j) => j === i ? { ...x, cost: e.target.value } : x) })} /></td>
                  <td><input className="input" type="date" value={l.expiry} onChange={(e) => setShowForm({ ...showForm, lines: showForm.lines.map((x, j) => j === i ? { ...x, expiry: e.target.value } : x) })} /></td>
                  <td><b>{money((parseFloat(l.qty) || 0) * (parseFloat(l.cost) || 0))}</b></td>
                  <td><button type="button" className="btn danger sm" onClick={() => setShowForm({ ...showForm, lines: showForm.lines.filter((_, j) => j !== i) })}>🗑</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          <button type="button" className="btn ghost sm" style={{ margin: '10px 0' }} onClick={() => setShowForm({ ...showForm, lines: [...showForm.lines, emptyLine()] })}>➕ إضافة بند</button>
          <div className="spread" style={{ fontWeight: 900, fontSize: 17 }}>
            <span>إجمالي الأمر: {money(formTotal)}</span>
            <span className="row">
              <button type="button" className="btn ghost" onClick={() => setShowForm(null)}>إلغاء</button>
              <button type="button" className="btn" onClick={savePO}>💾 حفظ {showForm.receiveNow ? 'واستلام البضاعة' : 'أمر الشراء'}</button>
            </span>
          </div>
        </Modal>
      )}

      {detail && (
        <Modal title={`${detail.poNo} — ${supName(detail.supplierId)}`} sub={`${fmtDate(detail.date)} · الحالة: ${detail.status}${detail.notes ? ` · ${detail.notes}` : ''}`} onClose={() => setDetailId(null)} wide>
          <div className="tbl-wrap">
            <table>
              <thead><tr><th>الصنف</th><th>الكمية</th><th>التكلفة</th><th>الإجمالي</th>{detail.status === 'مستلم' && <th>مرتجع شراء</th>}</tr></thead>
              <tbody>
                {detail.items.map((it, i) => (
                  <tr key={i}>
                    <td><b>{it.name}</b><br /><span style={{ fontSize: 12, color: 'var(--muted)' }}>مرتجع سابقاً: {num(it.returnedQty || 0, 1)} · الصلاحية: {it.expiry || '—'}</span></td>
                    <td>{num(it.qty, 1)}</td><td>{money(it.cost)}</td><td><b>{money(it.qty * it.cost)}</b></td>
                    {detail.status === 'مستلم' && (
                      <td>
                        <div className="row" style={{ gap: 5, flexWrap: 'nowrap' }}>
                          <input className="input" style={{ width: 80 }} type="number" step="0.25" placeholder={String(it.qty - (it.returnedQty || 0))} value={retQty[i] || ''} onChange={(e) => setRetQty({ ...retQty, [i]: e.target.value })} />
                          <button type="button" className="btn danger sm" onClick={() => returnItem(detail, i)}>إرجاع</button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="spread" style={{ marginTop: 12, fontWeight: 800 }}>
            <span>الإجمالي: {money(detail.total)} · المسدد: {money(detail.paid)} · المتبقي: {money(detail.total - detail.paid)}</span>
            <span className="row">
              {detail.status === 'قيد الانتظار' && <button type="button" className="btn" onClick={() => receivePO(detail)}>📥 تأكيد الاستلام</button>}
              <button type="button" className="btn ghost" onClick={() => setDetailId(null)}>إغلاق</button>
            </span>
          </div>
        </Modal>
      )}

      {payFor && (
        <Modal title={`سداد ${payFor.poNo}`} sub={`المورد: ${supName(payFor.supplierId)} · المتبقي: ${money(payFor.total - payFor.paid)}`} onClose={() => setPayFor(null)}>
          <Field label="المبلغ المدفوع من الخزنة (ج.م)"><input className="input" type="number" value={payAmt} onChange={(e) => setPayAmt(e.target.value)} autoFocus /></Field>
          <button type="button" className="btn block" onClick={payPO}>💸 تأكيد السداد</button>
        </Modal>
      )}
    </div>
  );
}
