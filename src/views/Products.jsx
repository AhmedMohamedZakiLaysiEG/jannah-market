import { useMemo, useRef, useState } from 'react';
import { money, num, uid, fmtDate, productAlerts, exportCSV, parseCSVProducts, daysUntil } from '../lib/utils.js';
import { Modal, Empty, ConfirmButton, Field, Barcode } from '../components/ui.jsx';

const UNITS = ['قطعة', 'علبة', 'كيس', 'زجاجة', 'كانز', 'كجم', 'لتر', 'طبق', 'ربطة', 'برطمان'];
const ICONS = ['📦', '🥛', '🧀', '🍚', '🫒', '🥤', '🍫', '🧹', '🧴', '🥦', '🍅', '🥩', '🍗', '🥖', '🥚', '🍯', '☕', '🍵', '🧼', '🥔'];

const emptyForm = (cats) => ({ name: '', barcode: '', sku: '', categoryId: cats[0]?.id || '', brand: '', unit: 'قطعة', cost: '', price: '', wholesale: '', stock: '', minStock: 5, expiry: '', supplierId: '', icon: '📦', active: true });

export default function Products({ db, mutate, notify, printDoc }) {
  const [tab, setTab] = useState('products');
  const [q, setQ] = useState('');
  const [catF, setCatF] = useState('all');
  const [statusF, setStatusF] = useState('all');
  const [form, setForm] = useState(null);
  const [labelOpen, setLabelOpen] = useState(false);
  const [catForm, setCatForm] = useState(null);
  const fileRef = useRef(null);

  const filtered = useMemo(() => db.products.filter((p) => {
    if (catF !== 'all' && p.categoryId !== catF) return false;
    if (q && !(p.name.includes(q) || (p.barcode || '').includes(q) || (p.sku || '').includes(q))) return false;
    if (statusF === 'low' && !(p.stock <= (p.minStock || 5) && p.stock > 0)) return false;
    if (statusF === 'out' && p.stock > 0) return false;
    if (statusF === 'expiry' && !(daysUntil(p.expiry) <= 30)) return false;
    if (statusF === 'inactive' && p.active !== false) return false;
    return true;
  }), [db.products, q, catF, statusF]);

  const save = () => {
    if (!form.name.trim()) return notify('اكتب اسم الصنف', 'err');
    if (!parseFloat(form.price)) return notify('اكتب سعر بيع صحيح', 'err');
    const payload = { ...form, name: form.name.trim(), cost: parseFloat(form.cost) || 0, price: parseFloat(form.price) || 0, wholesale: parseFloat(form.wholesale) || 0, stock: parseFloat(form.stock) || 0, minStock: parseFloat(form.minStock) || 0, barcode: String(form.barcode || '').trim() };
    if (form.id) {
      mutate((d) => { const p = d.products.find((x) => x.id === form.id); if (p) Object.assign(p, payload); });
      notify('تم تحديث الصنف ✅');
    } else {
      const p = { ...payload, id: uid('p') };
      mutate((d) => d.products.push(p));
      notify('تمت إضافة الصنف ✅');
    }
    setForm(null);
  };

  const onImport = (e) => {
    const file = e.target.files?.[0]; if (!file) return;
    file.text().then((text) => {
      const rows = parseCSVProducts(text);
      if (!rows.length) return notify('لم يتم العثور على صفوف صالحة في الملف', 'err');
      let added = 0;
      mutate((d) => rows.forEach((r) => {
        d.products.push({ id: uid('p'), name: r.name, barcode: r.barcode || String(Date.now() + added).slice(-8), sku: '', categoryId: d.categories[0]?.id || '', brand: '', unit: 'قطعة', cost: r.cost, price: r.price, wholesale: 0, stock: r.stock, minStock: 5, expiry: '', supplierId: '', icon: '📦', active: true });
        added++;
      }));
      notify(`تم استيراد ${added} صنف بنجاح 📥`); e.target.value = '';
    });
  };

  const exportProducts = () => exportCSV('products.csv',
    ['الاسم', 'الباركود', 'SKU', 'التصنيف', 'الماركة', 'الوحدة', 'سعر الشراء', 'سعر البيع', 'سعر الجملة', 'المخزون', 'حد الطلب', 'تاريخ الانتهاء'],
    filtered.map((p) => [p.name, p.barcode, p.sku, db.categories.find((c) => c.id === p.categoryId)?.name || '', p.brand, p.unit, p.cost, p.price, p.wholesale, p.stock, p.minStock, p.expiry || '']));

  return (
    <div>
      <div className="tabs">
        <button className={tab === 'products' ? 'on' : ''} onClick={() => setTab('products')}>📦 الأصناف ({num(db.products.length, 0)})</button>
        <button className={tab === 'cats' ? 'on' : ''} onClick={() => setTab('cats')}>🗂️ التصنيفات ({db.categories.length})</button>
      </div>

      {tab === 'cats' ? (
        <div className="card">
          <div className="spread" style={{ marginBottom: 12 }}>
            <h3 style={{ margin: 0 }}>تصنيفات الأقسام</h3>
            <button className="btn sm" onClick={() => setCatForm({ name: '', icon: '📦', color: '#0b6b3a' })}>➕ تصنيف جديد</button>
          </div>
          <div className="grid g3">
            {db.categories.map((c) => (
              <div key={c.id} className="stat" style={{ padding: 14 }}>
                <div className="spread">
                  <b><span style={{ fontSize: 22 }}>{c.icon}</span> {c.name}</b>
                  <span className="badge" style={{ background: c.color + '22', color: c.color }}>{db.products.filter((p) => p.categoryId === c.id).length} صنف</span>
                </div>
                <div className="row" style={{ marginTop: 10 }}>
                  <button className="btn ghost sm" onClick={() => setCatForm({ ...c })}>تعديل</button>
                  <ConfirmButton label="حذف" title={`حذف تصنيف «${c.name}»؟`} text="ستبقى الأصناف التابعة له دون تصنيف." onConfirm={() => { mutate((d) => { d.categories = d.categories.filter((x) => x.id !== c.id); d.products.forEach((p) => { if (p.categoryId === c.id) p.categoryId = ''; }); }); notify('تم حذف التصنيف'); }} />
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="card">
          <div className="row" style={{ marginBottom: 12 }}>
            <div className="search"><span className="sic">🔍</span><input placeholder="بحث بالاسم أو الباركود أو SKU..." value={q} onChange={(e) => setQ(e.target.value)} /></div>
            <select className="select" style={{ width: 175 }} value={catF} onChange={(e) => setCatF(e.target.value)}>
              <option value="all">كل التصنيفات</option>
              {db.categories.map((c) => <option key={c.id} value={c.id}>{c.icon} {c.name}</option>)}
            </select>
            <select className="select" style={{ width: 160 }} value={statusF} onChange={(e) => setStatusF(e.target.value)}>
              <option value="all">كل الحالات</option><option value="low">مخزون منخفض</option><option value="out">نافد</option><option value="expiry">قرب انتهاء الصلاحية</option><option value="inactive">غير مفعّل</option>
            </select>
          </div>
          <div className="row" style={{ marginBottom: 12 }}>
            <button className="btn" onClick={() => setForm(emptyForm(db.categories))}>➕ إضافة صنف</button>
            <button className="btn ghost" onClick={() => fileRef.current?.click()}>📥 استيراد CSV</button>
            <input ref={fileRef} type="file" accept=".csv,text/csv" hidden onChange={onImport} />
            <button className="btn ghost" onClick={exportProducts}>📤 تصدير CSV</button>
            <button className="btn gold" onClick={() => setLabelOpen(true)}>🏷️ طباعة ملصقات باركود</button>
            <span style={{ fontSize: 13, color: 'var(--muted)' }}>النتائج: {filtered.length} صنف</span>
          </div>
          <div className="tbl-wrap">
            <table>
              <thead><tr><th>الصنف</th><th>التصنيف</th><th>الشراء</th><th>البيع</th><th>الجملة</th><th>هامش الربح</th><th>المخزون</th><th>الصلاحية</th><th>تنبيهات</th><th>إجراءات</th></tr></thead>
              <tbody>
                {filtered.map((p) => {
                  const cat = db.categories.find((c) => c.id === p.categoryId);
                  const margin = p.price > 0 ? ((p.price - p.cost) / p.price) * 100 : 0;
                  const alerts = p.active === false ? [{ type: 'grey', label: 'غير مفعّل' }] : productAlerts(p);
                  return (
                    <tr key={p.id} style={p.active === false ? { opacity: .55 } : undefined}>
                      <td><b style={{ fontSize: 18 }}>{p.icon || '📦'}</b> <b>{p.name}</b><br /><span style={{ fontSize: 12, color: 'var(--muted)' }}>{p.brand ? `${p.brand} · ` : ''}{p.barcode || 'بدون باركود'} · {p.unit}</span></td>
                      <td>{cat ? `${cat.icon} ${cat.name}` : '—'}</td>
                      <td>{money(p.cost)}</td>
                      <td><b>{money(p.price)}</b></td>
                      <td>{p.wholesale > 0 ? money(p.wholesale) : '—'}</td>
                      <td><span className={`badge ${margin < 5 ? 'red' : margin < 15 ? 'warn' : 'ok'}`}>{num(margin, 0)}٪</span></td>
                      <td><b>{num(p.stock, 1)}</b> <span style={{ color: 'var(--muted)', fontSize: 12 }}>(حد {num(p.minStock, 0)})</span></td>
                      <td>{p.expiry ? fmtDate(p.expiry) : '—'}</td>
                      <td>{alerts.map((a, i) => <span key={i} className={`badge ${a.type === 'out' || a.type === 'expired' ? 'red' : a.type === 'expiry' ? 'gold' : a.type === 'grey' ? 'grey' : 'warn'}`}>{a.label}</span>)}</td>
                      <td>
                        <div className="row" style={{ gap: 5, flexWrap: 'nowrap' }}>
                          <button className="btn ghost sm" onClick={() => setForm({ ...p })}>✏️</button>
                          <button className="btn ghost sm" title="طباعة ملصق" onClick={() => printDoc('labels', [{ product: p, qty: 1 }])}>🏷️</button>
                          <ConfirmButton label="🗑" className="btn danger sm" title={`حذف «${p.name}»؟`} onConfirm={() => { mutate((d) => { d.products = d.products.filter((x) => x.id !== p.id); }); notify('تم حذف الصنف'); }} />
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filtered.length === 0 && <tr><td colSpan={10}><Empty icon="📦" text="لا توجد أصناف مطابقة — أضف صنفاً جديداً أو استورد CSV" /></td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {form && (
        <Modal title={form.id ? 'تعديل صنف' : '➕ إضافة صنف جديد'} sub="سعر الشراء ضروري لحساب الأرباح بدقة" onClose={() => setForm(null)} wide>
          <div className="form-grid">
            <Field label="اسم الصنف *"><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="مثال: أرز مصري ١ كجم" /></Field>
            <Field label="الماركة"><input className="input" value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })} /></Field>
            <Field label="الباركود"><input className="input" value={form.barcode} onChange={(e) => setForm({ ...form, barcode: e.target.value })} placeholder="622xxxxxxxxxx" /></Field>
            <Field label="SKU / كود داخلي"><input className="input" value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} /></Field>
            <Field label="التصنيف"><select className="select" value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })}><option value="">— بدون تصنيف —</option>{db.categories.map((c) => <option key={c.id} value={c.id}>{c.icon} {c.name}</option>)}</select></Field>
            <Field label="الوحدة"><select className="select" value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })}>{UNITS.map((u) => <option key={u}>{u}</option>)}</select></Field>
            <Field label="سعر الشراء (ج.م)"><input className="input" type="number" step="0.01" value={form.cost} onChange={(e) => setForm({ ...form, cost: e.target.value })} /></Field>
            <Field label="سعر البيع (ج.م) *"><input className="input" type="number" step="0.01" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} /></Field>
            <Field label="سعر الجملة (اختياري)"><input className="input" type="number" step="0.01" value={form.wholesale} onChange={(e) => setForm({ ...form, wholesale: e.target.value })} /></Field>
            <Field label="الكمية الحالية (المخزون)"><input className="input" type="number" step="0.25" value={form.stock} onChange={(e) => setForm({ ...form, stock: e.target.value })} /></Field>
            <Field label="حد إعادة الطلب (تنبيه)"><input className="input" type="number" value={form.minStock} onChange={(e) => setForm({ ...form, minStock: e.target.value })} /></Field>
            <Field label="تاريخ انتهاء الصلاحية"><input className="input" type="date" value={form.expiry || ''} onChange={(e) => setForm({ ...form, expiry: e.target.value })} /></Field>
            <Field label="المورد الافتراضي"><select className="select" value={form.supplierId} onChange={(e) => setForm({ ...form, supplierId: e.target.value })}><option value="">— اختياري —</option>{db.suppliers.map((s2) => <option key={s2.id} value={s2.id}>{s2.name}</option>)}</select></Field>
            <Field label="الأيقونة">
              <div className="chips">{ICONS.map((ic) => <button key={ic} className={form.icon === ic ? 'on' : ''} onClick={() => setForm({ ...form, icon: ic })}>{ic}</button>)}</div>
            </Field>
            <Field label="الحالة"><select className="select" value={form.active === false ? '0' : '1'} onChange={(e) => setForm({ ...form, active: e.target.value === '1' })}><option value="1">مفعّل (يظهر في الكاشير)</option><option value="0">غير مفعّل</option></select></Field>
          </div>
          {form.price && form.cost && <div className="alertbox ok">هامش الربح الحالي: <b>{num(((parseFloat(form.price) - parseFloat(form.cost)) / parseFloat(form.price)) * 100, 1)}٪</b> ({money(Math.max(0, (parseFloat(form.price) || 0) - (parseFloat(form.cost) || 0)))} للوحدة)</div>}
          {form.barcode && <div style={{ textAlign: 'center', margin: '8px 0' }}><Barcode code={form.barcode} height={52} /><div style={{ fontSize: 12, letterSpacing: 2 }}>{form.barcode}</div></div>}
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button className="btn ghost" onClick={() => setForm(null)}>إلغاء</button>
            <button className="btn" onClick={save}>💾 حفظ الصنف</button>
          </div>
        </Modal>
      )}

      {catForm && (
        <Modal title={catForm.id ? 'تعديل تصنيف' : 'تصنيف جديد'} onClose={() => setCatForm(null)}>
          <div className="form-grid">
            <Field label="اسم التصنيف *"><input className="input" value={catForm.name} onChange={(e) => setCatForm({ ...catForm, name: e.target.value })} /></Field>
            <Field label="الأيقونة"><div className="chips">{ICONS.map((ic) => <button key={ic} className={catForm.icon === ic ? 'on' : ''} onClick={() => setCatForm({ ...catForm, icon: ic })}>{ic}</button>)}</div></Field>
          </div>
          <button className="btn block" onClick={() => {
            if (!catForm.name.trim()) return notify('اكتب اسم التصنيف', 'err');
            if (catForm.id) mutate((d) => { const c = d.categories.find((x) => x.id === catForm.id); if (c) Object.assign(c, catForm); });
            else mutate((d) => d.categories.push({ ...catForm, id: uid('cat') }));
            notify('تم حفظ التصنيف ✅'); setCatForm(null);
          }}>💾 حفظ التصنيف</button>
        </Modal>
      )}

      {labelOpen && <LabelsModal db={db} onClose={() => setLabelOpen(false)} printDoc={printDoc} filtered={filtered} />}
    </div>
  );
}

function LabelsModal({ db, onClose, printDoc, filtered }) {
  const [qtyMap, setQtyMap] = useState({});
  const items = filtered.filter((p) => (qtyMap[p.id] || 0) > 0).map((p) => ({ product: p, qty: parseInt(qtyMap[p.id], 10) || 0 }));
  return (
    <Modal title="🏷️ طباعة ملصقات الباركود" sub="حدد عدد الملصقات لكل صنف ثم اطبع — تصلح للطابعات الحرارية" onClose={onClose} wide>
      <div className="tbl-wrap" style={{ maxHeight: 380, overflowY: 'auto' }}>
        <table>
          <thead><tr><th>معاينة</th><th>الصنف</th><th>السعر</th><th style={{ width: 120 }}>عدد الملصقات</th></tr></thead>
          <tbody>
            {filtered.slice(0, 60).map((p) => (
              <tr key={p.id}>
                <td style={{ width: 150 }}><Barcode code={p.barcode || p.id} height={30} /></td>
                <td><b>{p.name}</b><br /><span style={{ fontSize: 12, color: 'var(--muted)' }}>{p.barcode}</span></td>
                <td>{money(p.price)}</td>
                <td><input className="input" type="number" min="0" value={qtyMap[p.id] || ''} placeholder="0" onChange={(e) => setQtyMap({ ...qtyMap, [p.id]: e.target.value })} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="row" style={{ justifyContent: 'space-between', marginTop: 12 }}>
        <span style={{ fontSize: 13, color: 'var(--muted)' }}>إجمالي الملصقات: <b>{items.reduce((a, i) => a + i.qty, 0)}</b></span>
        <span className="row">
          <button className="btn ghost" onClick={() => { const m = {}; filtered.forEach((p) => { m[p.id] = 1; }); setQtyMap(m); }}>تحديد الكل ×١</button>
          <button className="btn" disabled={!items.length} onClick={() => printDoc('labels', items)}>🖨️ طباعة الملصقات</button>
        </span>
      </div>
    </Modal>
  );
}
