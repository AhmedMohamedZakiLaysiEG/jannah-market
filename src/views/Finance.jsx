import { useMemo, useState } from 'react';
import { money, num, uid, fmtDate, fmtDateTime, todayStr } from '../lib/utils.js';
import { Modal, Empty, Field, ConfirmButton, Stat, SmartEntry } from '../components/ui.jsx';
import { parseSmartExpense } from '../lib/smart.js';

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
  const [form, setForm] = useState(null);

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
    const payload = { ...form, amount: Math.round(amt * 100) / 100 };
    if (form.id) mutate((d) => { const e = d.expenses.find((x) => x.id === form.id); if (e) Object.assign(e, payload); });
    else mutate((d) => d.expenses.push({ ...payload, id: uid('exp') }));
    notify('تم حفظ البند المالي ✅'); setForm(null);
  };

  return (
    <div>
      <div className="grid g4" style={{ marginBottom: 16 }}>
        <Stat label="رصيد الخزنة الآن (نقدي)" value={money(stats.balance)} hint={`منها مبيعات نقدية صافية ${money(stats.cashSales)}`} icon="💰" cls="gold" />
        <Stat label="دفعات واردة من العملاء" value={money(stats.custIn)} hint="سداد آجل سابق" icon="👥" cls="blue" />
        <Stat label="مدفوعات للموردين" value={money(stats.supOut)} hint="من الخزنة" icon="🚚" />
        <Stat label="مصروفات هذا الشهر" value={money(stats.expMonth)} hint={`إيرادات أخرى: ${money(stats.incMonth)}`} icon="🧾" cls="red" />
      </div>

      <div className="tabs">
        <button type="button" className={tab === 'expenses' ? 'on' : ''} onClick={() => setTab('expenses')}>💸 المصروفات والإيرادات</button>
        <button type="button" className={tab === 'mov' ? 'on' : ''} onClick={() => setTab('mov')}>📜 حركة الخزنة</button>
        <button type="button" className={tab === 'cats' ? 'on' : ''} onClick={() => setTab('cats')}>📊 المصروفات حسب النوع</button>
      </div>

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
                      <button type="button" className="btn ghost sm" onClick={() => setForm({ ...e })}>✏️</button>
                      <ConfirmButton label="🗑" className="btn danger sm" title="حذف هذا البند؟" onConfirm={() => { mutate((d) => { d.expenses = d.expenses.filter((x) => x.id !== e.id); }); notify('تم الحذف وتحديث الخزنة'); }} />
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
    </div>
  );
}
