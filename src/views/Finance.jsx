import { useMemo, useState } from 'react';
import { money, num, uid, fmtDate, fmtDateTime, todayStr, addDays, dayStrOf } from '../lib/utils.js';
import { dailyClose, dailyCloseText, isPeriodClosed } from '../lib/science.js';
import { Modal, Empty, Field, ConfirmButton, Stat, SmartEntry, ProgressRing, AnimatedBar } from '../components/ui.jsx';
import { parseSmartExpense } from '../lib/smart.js';
import { shiftTotals, varianceOf, cashierVarianceTrend, isOpenShift } from '../lib/shifts.js';

const CATS = ['مرافق (كهرباء/مياه)', 'إيجار', 'أجور ورواتب', 'صيانة', 'توصيل وبنزين', 'تشغيل وخامات', 'ضرائب ورسوم', 'هالك وخسائر', 'أخرى'];
const METHODS = ['من الخزنة', 'بطاقة', 'محفظة إلكترونية', 'تحويل بنكي'];

export function safeBalance(db) {
  let bal = db.settings.openingBalance || 0;
  db.sales.forEach((s) => { if (s.payment === 'نقدي') bal += s.type === 'return' ? -Math.abs(s.total) : s.total; });
  db.cashPayments.forEach((p) => { bal += p.partyType === 'customer' ? p.amount : -p.amount; });
  db.expenses.forEach((e) => {
    if (e.method !== 'من الخزنة') return;
    bal += (e.kind === 'إيراد') ? e.amount : -e.amount;
  });
  return Math.round(bal * 100) / 100;
}

export default function Finance({ db, mutate, notify }) {
  const [tab, setTab] = useState('expenses');
  const [closeDate, setCloseDate] = useState(todayStr());
  const zClose = useMemo(() => dailyClose(db, closeDate), [db, closeDate]);
  const settleRows = useMemo(() => {
    const rows = [];
    for (let i = 0; i < 14; i++) {
      const date = addDays(todayStr(), -i);
      let expected = 0;
      (db.sales || []).forEach((s) => {
        if (dayStrOf(s.date) !== date) return;
        if (s.payment !== 'بطاقة' && s.payment !== 'محفظة إلكترونية') return;
        expected += (s.type === 'return' ? -1 : 1) * Math.abs(Number(s.total) || 0);
      });
      rows.push({ date, expected: Math.round(expected * 100) / 100 });
    }
    return rows;
  }, [db]);
  const saveSettlement = (date) => {
    const inp = document.getElementById('settle-' + date);
    const v = parseFloat(inp?.value);
    if (!(v >= 0)) return notify('أدخل المبلغ المستلم فعلياً من البنك', 'err');
    mutate((d) => { d.settings.bankSettlements = { ...(d.settings.bankSettlements || {}), [date]: { received: v, at: new Date().toISOString() } }; });
    notify(`تم حفظ تسوية ${date} ✅`);
  };
  const copyClose = async () => {
    try { await navigator.clipboard.writeText(dailyCloseText(db, closeDate)); notify('تم نسخ تقرير الإغلاق اليومي 📋'); }
    catch { notify('تعذّر النسخ التلقائي في هذا المتصفح', 'err'); }
  };
  const [form, setForm] = useState(null);
  const [shiftCashier, setShiftCashier] = useState('');
  const [shiftFloat, setShiftFloat] = useState('');
  const [closeFor, setCloseFor] = useState(null);
  const [counted, setCounted] = useState('');
  const shiftEmployees = db.employees.filter((e) => e.active !== false && ['كاشير', 'مدير'].includes(e.role));
  const empOptions = shiftEmployees.length ? shiftEmployees : db.employees.filter((e) => e.active !== false);
  const openShift = () => {
    const emp = empOptions.find((e) => e.id === (shiftCashier || empOptions[0]?.id));
    if (!emp) return notify('أضف موظف كاشير أولاً من «الموظفون»', 'err');
    if ((db.shifts || []).some((s) => isOpenShift(s) && s.cashierId === emp.id)) return notify(`للكاشير «${emp.name}» وردية مفتوحة بالفعل — أغلقها أولاً`, 'err');
    const fl = Math.max(0, parseFloat(shiftFloat) || 0);
    mutate((d) => {
      d.shifts = d.shifts || [];
      d.shifts.push({ id: uid('shf'), cashierId: emp.id, cashierName: emp.name, openingFloat: Math.round(fl * 100) / 100, openedAt: new Date().toISOString(), closedAt: '', status: 'مفتوحة', countedCash: null, expectedCash: null, variance: null });
    });
    setShiftFloat('');
    notify(`فُتحت وردية خزنة للكاشير ${emp.name} برصيد افتتاحي ${money(fl)} 🧾`);
  };
  const submitClose = () => {
    if (!closeFor) return;
    const ctd = parseFloat(counted);
    if (!(ctd >= 0)) return notify('أدخل النقد الذي عدَدته فعلياً في الدرج (رقم صحيح ≥ صفر)', 'err');
    const totals = shiftTotals(db, closeFor);
    const variance = Math.round((ctd - totals.expected) * 100) / 100;
    mutate((d) => {
      const sh = (d.shifts || []).find((x) => x.id === closeFor.id);
      if (!sh) return;
      sh.closedAt = new Date().toISOString(); sh.status = 'مغلقة';
      sh.countedCash = Math.round(ctd * 100) / 100; sh.expectedCash = totals.expected; sh.variance = variance;
    });
    setCloseFor(null); setCounted('');
    if (variance < -0.5) notify(`أُغلقت الوردية — عجز بالدرج ${money(Math.abs(variance))} عن المتوقع (المتوقع ${money(totals.expected)}) — راجع حركة الوردية`, 'err');
    else if (variance > 0.5) notify(`أُغلقت الوردية — زيادة بالدرج ${money(variance)} عن المتوقع (المتوقع ${money(totals.expected)})`);
    else notify(`أُغلقت الوردية والدرج مطابق تماماً للمتوقع ${money(totals.expected)} ✅`);
  };

  const stats = useMemo(() => {
    const month = todayStr().slice(0, 7);
    const expMonth = db.expenses.filter((e) => (e.date || '').startsWith(month) && (e.kind || 'مصروف') !== 'إيراد').reduce((a, e) => a + e.amount, 0);
    const incMonth = db.expenses.filter((e) => (e.date || '').startsWith(month) && e.kind === 'إيراد').reduce((a, e) => a + e.amount, 0);
    const custIn = db.cashPayments.filter((p) => p.partyType === 'customer').reduce((a, p) => a + p.amount, 0);
    const supOut = db.cashPayments.filter((p) => p.partyType === 'supplier').reduce((a, p) => a + p.amount, 0);
    const cashSales = db.sales.filter((s) => s.payment === 'نقدي').reduce((a, s) => a + (s.type === 'return' ? -Math.abs(s.total) : s.total), 0);
    return { expMonth, incMonth, custIn, supOut, cashSales, balance: safeBalance(db) };
  }, [db]);

  const movements = useMemo(() => {
    const list = [];
    db.sales.filter((s) => s.payment === 'نقدي').forEach((s) => list.push({ date: s.date, label: s.type === 'return' ? `مرتجع ${s.invoiceNo}` : `بيع ${s.invoiceNo}`, amount: s.type === 'return' ? -Math.abs(s.total) : s.total }));
    db.cashPayments.forEach((p) => {
      const name = p.partyType === 'customer' ? db.customers.find((c) => c.id === p.partyId)?.name : db.suppliers.find((c) => c.id === p.partyId)?.name;
      list.push({ date: p.date, label: `${p.partyType === 'customer' ? 'دفعة عميل' : 'سداد مورد'} — ${name || ''} ${p.notes || ''}`, amount: p.partyType === 'customer' ? p.amount : -p.amount });
    });
    db.expenses.filter((e) => e.method === 'من الخزنة').forEach((e) => list.push({ date: (e.date || todayStr()) + 'T12:00:00', label: `${e.kind === 'إيراد' ? 'إيراد' : 'مصروف'} — ${e.title} (${e.category})`, amount: e.kind === 'إيراد' ? e.amount : -e.amount }));
    return list.sort((a, b) => b.date.localeCompare(a.date));
  }, [db]);

  const byCategory = useMemo(() => {
    const m = new Map();
    db.expenses.filter((e) => (e.kind || 'مصروف') !== 'إيراد').forEach((e) => m.set(e.category, (m.get(e.category) || 0) + e.amount));
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [db.expenses]);

  const save = () => {
    if (!form.title.trim()) return notify('اكتب اسم البند', 'err');
    const amt = parseFloat(form.amount);
    if (!(amt > 0)) return notify('أدخل مبلغاً صحيحاً أكبر من صفر', 'err');
    if (isPeriodClosed(db, form.date)) return notify('⛔ هذا الشهر مقفل محاسبياً — لا يمكن ترحيل بند بتاريخ داخله. أعد فتح الفترة من «التقارير ← قفل الفترة» إن لزم.', 'err');
    const payload = { ...form, amount: Math.round(amt * 100) / 100 };
    if (form.id) mutate((d) => { const e = d.expenses.find((x) => x.id === form.id); if (e) Object.assign(e, payload); });
    else mutate((d) => d.expenses.push({ ...payload, id: uid('exp') }));
    notify('تم حفظ البند المالي ✅'); setForm(null);
  };

  return (
    <div>
      <div className="grid g4 stagger" style={{ marginBottom: 16 }}>
        <Stat label="رصيد الخزنة الآن (نقدي)" value={money(stats.balance)} hint={`منها مبيعات نقدية صافية ${money(stats.cashSales)}`} icon="💰" cls="gold riseIn" />
        <Stat label="دفعات واردة من العملاء" value={money(stats.custIn)} hint="سداد آجل سابق" icon="👥" cls="blue riseIn" />
        <Stat label="مدفوعات للموردين" value={money(stats.supOut)} hint="من الخزنة" icon="🚚" cls="riseIn" />
        <Stat label="مصروفات هذا الشهر" value={money(stats.expMonth)} hint={`إيرادات أخرى: ${money(stats.incMonth)}`} icon="🧾" cls="red riseIn" />
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="spread">
          <h3 style={{ margin: 0 }}><span className="acc-ic" aria-hidden="true">💧</span> <span>مؤشر سيولة الخزنة</span></h3>
          <span style={{ fontSize: 13.5 }}>الرصيد مقابل المصروفات الشهرية</span>
        </div>
        <div className="spread" style={{ marginTop: 12, flexWrap: 'wrap', gap: 16, alignItems: 'center' }}>
          <ProgressRing
            value={stats.balance}
            max={Math.max(stats.balance, stats.expMonth, 1)}
            size={88} thickness={10}
            label={`${Math.round(stats.balance / Math.max(stats.balance, stats.expMonth, 1) * 100)}٪`}
            sub="سيولة"
            color={stats.balance >= stats.expMonth ? 'var(--green)' : 'var(--gold)'}
            icon="💧"
          />
          <div style={{ flex: 1, minWidth: 220 }}>
            <AnimatedBar value={stats.balance} max={Math.max(stats.balance, stats.expMonth, 1)} height={12} color={stats.balance >= stats.expMonth ? 'var(--green)' : 'var(--gold)'} label="نسبة السيولة" />
            <div className="spread" style={{ marginTop: 8, fontSize: 13.5, color: 'var(--muted)', flexWrap: 'wrap', gap: 8 }}>
              <span>الرصيد النقدي: <b style={{ color: 'var(--ink)' }}>{money(stats.balance)}</b></span>
              <span>المصروفات الشهرية: <b style={{ color: 'var(--ink)' }}>{money(stats.expMonth)}</b></span>
              <span>السيولة أعلى من المصروفات: <b style={{ color: stats.balance >= stats.expMonth ? 'var(--green)' : 'var(--warn)' }}>{stats.balance >= stats.expMonth ? 'نعم ✓' : 'لا'}</b></span>
            </div>
          </div>
        </div>
      </div>

      <div className="tabs">
        <button type="button" className={tab === 'expenses' ? 'on' : ''} onClick={() => setTab('expenses')}>💸 المصروفات والإيرادات</button>
        <button type="button" className={tab === 'mov' ? 'on' : ''} onClick={() => setTab('mov')}>📜 حركة الخزنة</button>
        <button type="button" className={tab === 'cats' ? 'on' : ''} onClick={() => setTab('cats')}>📊 المصروفات حسب النوع</button>
        <button type="button" className={tab === 'shifts' ? 'on' : ''} onClick={() => setTab('shifts')}>🧾 ورديات الخزنة</button>
        <button type="button" className={tab === 'close' ? 'on' : ''} onClick={() => setTab('close')}>🧾 إغلاق يومي وتسويات</button>
      </div>

      {tab === 'shifts' && (
        <div className="card">
          <h3>🧾 ورديات الخزنة — لكل كاشير ورديته ودرجه وفرقه الموثّق</h3>
          <div className="alertbox ok">
            المنهجية العلمية للضبط النقدي: تُفتح الوردية برصيد افتتاحي (فكة الدرج) ← تُوسم كل مبيعات الكاشير برقم الوردية تلقائياً من شاشة الكاشير ← عند الإغلاق يُعدّ النقد <b>دون رؤية المتوقع</b> (عدّ أعمى) ثم يُحسب الفرق: <b>الفرق = العدّ الفعلي − المتوقع</b> حيث المتوقع = الافتتاحي + مبيعات نقدية صافية + دفعات واردة − منصرفات من الخزنة.
          </div>
          <div className="form-grid" style={{ margin: '12px 0' }}>
            <Field label="الكاشير">
              <select className="select" value={shiftCashier || empOptions[0]?.id || ''} onChange={(e) => setShiftCashier(e.target.value)}>
                {empOptions.map((e) => <option key={e.id} value={e.id}>{e.name} ({e.role})</option>)}
              </select>
            </Field>
            <Field label="النقد الافتتاحي بالدرج (ج.م) — الفكة">
              <input className="input" type="number" min="0" value={shiftFloat} onChange={(e) => setShiftFloat(e.target.value)} placeholder="مثال: 500" />
            </Field>
          </div>
          <button type="button" className="btn" onClick={openShift} disabled={!empOptions.length}>🧾 فتح وردية خزنة جديدة</button>
          <div className="tbl-wrap" style={{ marginTop: 14, maxHeight: 480, overflowY: 'auto' }}>
            <table>
              <thead><tr><th>الكاشير</th><th>الفتح</th><th>الإغلاق</th><th>الافتتاحي</th><th>المتوقع نقدياً</th><th>العدّ الفعلي</th><th>الفرق</th><th>مبيعات الفترة</th><th>إجراء</th></tr></thead>
              <tbody>
                {[...(db.shifts || [])].sort((a, b) => String(b.openedAt).localeCompare(String(a.openedAt))).slice(0, 60).map((s) => {
                  const tot = shiftTotals(db, s);
                  const v = varianceOf(s);
                  return (
                    <tr key={s.id}>
                      <td><b>{s.cashierName || '—'}</b>{isOpenShift(s) ? ' <span className="badge gold">مفتوحة</span>' : ''}</td>
                      <td style={{ fontSize: 12.5 }}>{fmtDateTime(s.openedAt)}</td>
                      <td style={{ fontSize: 12.5 }}>{s.closedAt ? fmtDateTime(s.closedAt) : '—'}</td>
                      <td>{money(s.openingFloat || 0)}</td>
                      <td><b>{money(s.expectedCash != null ? s.expectedCash : tot.expected)}</b></td>
                      <td>{s.countedCash != null ? <b>{money(s.countedCash)}</b> : '—'}</td>
                      <td>{v == null ? '—' : <span className={`badge ${v < -0.5 ? 'red' : v > 0.5 ? 'warn' : 'ok'}`}>{v > 0 ? '+' : ''}{money(v)}</span>}</td>
                      <td>{num(tot.salesCount, 0)} فاتورة · نقدي {money(tot.cashSales)}</td>
                      <td>{isOpenShift(s) && <button type="button" className="btn sm" onClick={() => { setCloseFor(s); setCounted(''); }}>🔒 إغلاق وعدّ</button>}</td>
                    </tr>
                  );
                })}
                {!(db.shifts || []).length && <tr><td colSpan={9}><Empty text="لا ورديات بعد — افتح أول وردية خزنة بالأعلى" /></td></tr>}
              </tbody>
            </table>
          </div>
          {cashierVarianceTrend(db).length > 0 && (
            <div style={{ marginTop: 14 }}>
              <b style={{ fontSize: 14 }}>📈 اتجاه فروق الكاشيرات عبر الزمن (نمط متكرر يستحق المراجعة)</b>
              <div className="tbl-wrap" style={{ marginTop: 8 }}>
                <table>
                  <thead><tr><th>الكاشير</th><th>ورديات مغلقة</th><th>إجمالي الفرق</th><th>مرات عجز</th></tr></thead>
                  <tbody>
                    {cashierVarianceTrend(db).map((r) => (
                      <tr key={r.cashierId}><td><b>{r.cashierName}</b></td><td>{num(r.shifts, 0)}</td>
                        <td><b style={{ color: r.totalVariance < -0.5 ? 'var(--danger)' : 'inherit' }}>{money(r.totalVariance)}</b></td><td>{num(r.shorts, 0)}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'close' && (
        <>
          <div className="card">
            <div className="spread" style={{ flexWrap: 'wrap', gap: 10, marginBottom: 8 }}>
              <h3 style={{ margin: 0 }}>🧾 إغلاق الخزنة اليومي (Z-Report)</h3>
              <div className="row" style={{ alignItems: 'center' }}>
                <input className="input" type="date" style={{ maxWidth: 175 }} value={closeDate} onChange={(e) => setCloseDate(e.target.value)} aria-label="تاريخ الإغلاق" />
                <button type="button" className="btn sm" onClick={copyClose}>📋 نسخ التقرير</button>
              </div>
            </div>
            <div className="grid g4">
              <div className="stat"><div className="lbl">صافي مبيعات اليوم</div><div className="val">{money(zClose.netSales)}</div><div className="hint">{num(zClose.salesCount, 0)} فاتورة بيع · {num(zClose.returnsCount, 0)} مرتجع</div></div>
              <div className="stat gold"><div className="lbl">الربح التقديري</div><div className="val">{money(zClose.profit)}</div><div className="hint">خصومات {money(zClose.discountTotal)} · ضريبة {money(zClose.taxTotal)}</div></div>
              <div className="stat"><div className="lbl">نقدي متوقع بالخزنة</div><div className="val">{money(zClose.cashExpected)}</div><div className="hint">معدود بالورديات {money(zClose.countedCash)}</div></div>
              <div className="stat blue"><div className="lbl">على البطاقة والمحفظة</div><div className="val">{money(zClose.cardExpected)}</div><div className="hint">بطاقة {money(zClose.byPay['بطاقة'] || 0)} · محفظة {money(zClose.byPay['محفظة إلكترونية'] || 0)}</div></div>
              <div className="stat"><div className="lbl">مصروفات اليوم</div><div className="val">{money(zClose.expensesOut)}</div><div className="hint">سداد موردين {money(zClose.supplierPaid)}</div></div>
              <div className="stat"><div className="lbl">تحصيل عملاء</div><div className="val">{money(zClose.customerCollected)}</div><div className="hint">آجل جديد {money(zClose.creditExpected)}</div></div>
              <div className="stat"><div className="lbl">فرق الورديات</div><div className="val">{money(zClose.shiftVariance)}</div><div className="hint">{num(zClose.shiftsCount, 0)} وردية مغلقة</div></div>
              <div className="stat"><div className="lbl">إيرادات أخرى</div><div className="val">{money(zClose.incomeIn)}</div><div className="hint">غير المبيعات</div></div>
            </div>
          </div>

          <div className="card" style={{ marginTop: 16 }}>
            <h3 style={{ marginTop: 0 }}>🏦 تسوية البطاقة والمحفظة مع البنك (Clearing)</h3>
            <p style={{ color: 'var(--muted)', fontSize: 13, lineHeight: 1.9, marginTop: 0 }}>
              «المبيع بالبطاقة» ليس نقداً بالخزنة بعد — يصل للبنك صافياً بعد رسومه خلال أيام. سجّل ما وصلك فعلياً كل يوم ليظهر أي فرق (رسوم/مرفوضات/تأخير) فوراً.
            </p>
            <div className="tbl-wrap"><table>
              <thead><tr><th>اليوم</th><th>متوقع بالبطاقة والمحفظة</th><th>وصل للبنك فعلياً</th><th>الفرق</th><th></th></tr></thead>
              <tbody>
                {settleRows.map((r) => {
                  const saved = (db.settings.bankSettlements || {})[r.date];
                  const received = saved ? Number(saved.received) || 0 : null;
                  const diff = received == null ? null : Math.round((received - r.expected) * 100) / 100;
                  return (
                    <tr key={r.date}>
                      <td><b>{r.date}</b>{r.date === todayStr() && <span className="badge gold" style={{ marginInlineStart: 6 }}>اليوم</span>}</td>
                      <td>{money(r.expected)}</td>
                      <td><input id={`settle-${r.date}`} className="input" type="number" min="0" step="1" style={{ maxWidth: 150 }} defaultValue={saved ? saved.received : ''} placeholder="—" aria-label={`المستلم فعلياً يوم ${r.date}`} /></td>
                      <td>{diff == null ? <span style={{ color: 'var(--muted)' }}>لم يُسجَّل بعد</span> : diff === 0 ? <span className="badge ok">مطابق ✓</span> : <span className="badge red">فرق {money(diff)}</span>}</td>
                      <td><button type="button" className="btn ghost sm" onClick={() => saveSettlement(r.date)}>حفظ التسوية</button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table></div>
          </div>
        </>
      )}

      {tab === 'expenses' && (
        <div className="card">
          <div className="spread" style={{ marginBottom: 12 }}>
            <h3 style={{ margin: 0 }}>المصروفات والإيرادات التشغيلية</h3>
            <span className="row">
              <button type="button" className="btn sm" onClick={() => setForm({ title: '', category: CATS[0], amount: '', kind: 'مصروف', method: 'من الخزنة', date: todayStr(), notes: '' })}>➕ بند جديد</button>
              <button type="button" className="btn gold sm" onClick={() => setForm({ title: '', category: 'أخرى', amount: '', kind: 'إيراد', method: 'من الخزنة', date: todayStr(), notes: '' })}>➕ إيراد</button>
            </span>
          </div>
          <div className="tbl-wrap"><table>
            <thead><tr><th>التاريخ</th><th>البند</th><th>التصنيف</th><th>النوع</th><th>المبلغ</th><th>الطريقة</th><th></th></tr></thead>
            <tbody>
              {[...db.expenses].sort((a, b) => b.date.localeCompare(a.date)).map((e) => (
                <tr key={e.id}>
                  <td>{fmtDate(e.date)}</td>
                  <td><b>{e.title}</b>{e.notes && <><br /><span style={{ fontSize: 12, color: 'var(--muted)' }}>{e.notes}</span></>}</td>
                  <td>{e.category}</td>
                  <td><span className={`badge ${e.kind === 'إيراد' ? 'ok' : 'red'}`}>{e.kind === 'إيراد' ? 'إيراد ↑' : 'مصروف ↓'}</span></td>
                  <td><b style={{ color: e.kind === 'إيراد' ? 'var(--ok)' : 'var(--danger)' }}>{money(e.amount)}</b></td>
                  <td>{e.method}</td>
                  <td>
                    <div className="row" style={{ gap: 5, flexWrap: 'nowrap' }}>
                      <button type="button" className="btn ghost sm" aria-label="تعديل البند" onClick={() => setForm({ ...e })}>✏️</button>
                      <ConfirmButton label="🗑" className="btn danger sm" title="حذف هذا البند؟" onConfirm={() => { if (isPeriodClosed(db, e.date)) return notify('⛔ هذا البند داخل فترة مقفلة محاسبياً — لا يمكن حذفه. أعد فتح الفترة أولاً من التقارير.', 'err'); mutate((d) => { d.expenses = d.expenses.filter((x) => x.id !== e.id); }); notify('تم الحذف وتحديث الخزنة'); }} />
                    </div>
                  </td>
                </tr>
              ))}
              {db.expenses.length === 0 && <tr><td colSpan={7}><Empty icon="💸" text="لا مصروفات مسجلة" /></td></tr>}
            </tbody>
          </table></div>
        </div>
      )}

      {tab === 'mov' && (
        <div className="card">
          <h3>📜 حركة الخزنة النقدية (تُحسب تلقائياً من المبيعات النقدية والدفعات والمصروفات)</h3>
          <div className="tbl-wrap" style={{ maxHeight: 520, overflowY: 'auto' }}>
            <table>
              <thead><tr><th>التاريخ</th><th>البيان</th><th>وارد</th><th>منصرف</th></tr></thead>
              <tbody>
                {movements.slice(0, 400).map((m, i) => (
                  <tr key={i}>
                    <td style={{ fontSize: 13 }}>{fmtDateTime(m.date)}</td><td>{m.label}</td>
                    <td>{m.amount > 0 ? <b style={{ color: 'var(--ok)' }}>{money(m.amount)}</b> : '—'}</td>
                    <td>{m.amount < 0 ? <b style={{ color: 'var(--danger)' }}>{money(-m.amount)}</b> : '—'}</td>
                  </tr>
                ))}
                {movements.length === 0 && <tr><td colSpan={4}><Empty text="لا حركات نقدية بعد" /></td></tr>}
              </tbody>
            </table>
          </div>
          <div className="alertbox ok" style={{ marginTop: 10 }}>الرصيد الحالي بالخزنة: <b>{money(stats.balance)}</b> (رصيد افتتاحي {money(db.settings.openingBalance || 0)})</div>
        </div>
      )}

      {tab === 'cats' && (
        <div className="card">
          <h3>📊 إجمالي المصروفات حسب التصنيف (كل الفترة)</h3>
          {byCategory.length === 0 ? <Empty text="لا مصروفات" /> : byCategory.map(([cat, amt]) => {
            const pct = db.expenses.reduce((a, e) => a + ((e.kind || 'مصروف') !== 'إيراد' ? e.amount : 0), 0) || 1;
            return (
              <div key={cat} style={{ marginBottom: 12 }}>
                <div className="spread"><span><b>{cat}</b> <span style={{ color: 'var(--muted)', fontSize: 12 }}>({num((amt / pct) * 100, 0)}٪)</span></span><b>{money(amt)}</b></div>
                <div className="progress"><i style={{ width: `${Math.min(100, (amt / pct) * 100)}%` }} /></div>
              </div>
            );
          })}
        </div>
      )}

      {form && (
        <Modal title={form.id ? 'تعديل بند مالي' : form.kind === 'إيراد' ? '➕ إيراد جديد' : '➕ مصروف جديد'} onClose={() => setForm(null)}>
          <SmartEntry
            hint="مثال: دفعت 250 إيجار محل كاش — أو: مصروف بنزين 300 فيزا — أو: قبضت 500 إيراد خردة تحويل"
            placeholder="اكتب المصروف/الإيراد في جملة واحدة..."
            onApply={(txt) => {
              const p = parseSmartExpense(txt);
              setForm((f) => ({ ...f, ...(p.title ? { title: p.title } : {}), ...(p.amount != null ? { amount: p.amount } : {}), ...(p.category ? { category: p.category } : {}), ...(p.method ? { method: p.method } : {}), ...(p.kind ? { kind: p.kind } : {}) }));
              notify((p.title || p.amount != null) ? 'تمت تعبئة البند المالي ✨ راجع ثم احفظ' : 'لم أتعرف على المبلغ أو العنوان — جرّب: دفعت 250 ...', (p.title || p.amount != null) ? 'ok' : 'err');
            }}
          />
          <div className="form-grid">
            <Field label="النوع"><select className="select" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}><option>مصروف</option><option>إيراد</option></select></Field>
            <Field label="عنوان البند *"><input className="input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="عنوان البند" /></Field>
            <Field label="التصنيف"><select className="select" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{CATS.map((c) => <option key={c}>{c}</option>)}</select></Field>
            <Field label="المبلغ (ج.م) *"><input className="input" type="number" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></Field>
            <Field label="طريقة الدفع / التحصيل"><select className="select" value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value })}>{METHODS.map((m) => <option key={m}>{m}</option>)}</select></Field>
            <Field label="التاريخ"><input className="input" type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></Field>
            <Field label="ملاحظات"><input className="input" value={form.notes || ''} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
          </div>
          <div className="alertbox ok">اختر «من الخزنة» ليؤثر البند مباشرة في رصيد الخزنة المعروض.</div>
          <button type="button" className="btn block" onClick={save}>💾 حفظ البند</button>
        </Modal>
      )}

      {closeFor && (
        <Modal title={`إغلاق وردية ${closeFor.cashierName || ''}`} sub="عُدّ النقد الفعلي بالدرج الآن واكتب رقمه — لن يظهر لك المتوقع إلا بعد التأكيد (عدّ أعمى ضد التلاعب)" onClose={() => setCloseFor(null)}>
          <Field label="النقد الفعلي المعدود بالدرج (ج.م)">
            <input className="input" type="number" min="0" value={counted} onChange={(e) => setCounted(e.target.value)} autoFocus placeholder="مثال: 4750" />
          </Field>
          <div className="row" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
            <button type="button" className="btn ghost" onClick={() => setCloseFor(null)}>إلغاء</button>
            <button type="button" className="btn" onClick={submitClose}>🔒 تأكيد الإغلاق وحساب الفرق</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
