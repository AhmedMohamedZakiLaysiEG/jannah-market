import { useMemo, useRef, useState } from 'react';
import { money, num, uid, fmtDate, productAlerts, exportCSV, parseCSVProducts, daysUntil } from '../lib/utils.js';
import { Modal, Empty, ConfirmButton, Field, Barcode, CameraScanModal, SmartEntry } from '../components/ui.jsx';
import { parseSmartProduct, parseScanPayload, smartIcon } from '../lib/smart.js';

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
  const [scanMode, setScanMode] = useState(null);
  const fileRef = useRef(null);

  const filtered = useMemo(() => db.products.filter((p) => {
    if (catF !== 'all' && p.categoryId !== catF) return false;
    if (q && !(p.name.includes(q) || (p.barcode || '').includes(q) || (p.sku || '').toLowerCase().includes(q.toLowerCase()))) return false;
    if (statusF === 'low' && !(p.stock <= (p.minStock || 5) && p.stock > 0)) return false;
    if (statusF === 'out' && p.stock > 0) return false;
    if (statusF === 'expiry' && !(daysUntil(p.expiry) <= 30)) return false;
    if (statusF === 'inactive' && p.active !== false) return false;
    return true;
  }), [db.products, q, catF, statusF]);

  const save = () => {
    if (!form.name.trim()) return notify('اكتب اسم الصنف', 'err');
    const price = parseFloat(form.price);
    if (!(price > 0)) return notify('اكتب سعر بيع صحيح أكبر من صفر', 'err');
    const cost = parseFloat(form.cost) || 0;
    const wholesale = parseFloat(form.wholesale) || 0;
    const stock = parseFloat(form.stock) || 0;
    const minStock = parseFloat(form.minStock) || 0;
    if (cost < 0 || wholesale < 0 || stock < 0 || minStock < 0) return notify('الأسعار والكميات لا يمكن أن تكون سالبة', 'err');
    if (wholesale > 0 && wholesale > price) return notify('سعر الجملة أكبر من سعر البيع — راجع الأسعار', 'err');
    const barcode = String(form.barcode || '').trim();
    if (barcode && db.products.some((x) => x.barcode === barcode && x.id !== form.id)) return notify('هذا الباركود مسجل لصنف آخر بالفعل', 'err');
    const sku = String(form.sku || '').trim();
    if (sku && db.products.some((x) => (x.sku || '').toLowerCase() === sku.toLowerCase() && x.id !== form.id)) return notify('هذا الـSKU مسجل لصنف آخر بالفعل', 'err');
    const payload = { ...form, name: form.name.trim(), barcode, sku, cost, price, wholesale, stock, minStock };
    if (form.id) {
      mutate((d) => {
        const p = d.products.find((x) => x.id === form.id);
        if (!p) return;
        const before = Number(p.stock) || 0;
        Object.assign(p, payload);
        if (stock !== before) d.movements.push({ id: uid('mov'), date: new Date().toISOString(), productId: p.id, productName: p.name, type: 'ADJUST', qty: Math.round((stock - before) * 100) / 100, reason: 'تعديل كمية من شاشة الأصناف', balanceAfter: stock });
      });
      notify('تم تحديث الصنف ✅');
    } else {
      const p = { ...payload, id: uid('p') };
      mutate((d) => {
        d.products.push(p);
        if (stock > 0) d.movements.push({ id: uid('mov'), date: new Date().toISOString(), productId: p.id, productName: p.name, type: 'IN', qty: stock, reason: 'كمية افتتاحية عند إضافة الصنف', balanceAfter: stock });
      });
      notify('تمت إضافة الصنف ✅');
    }
    setForm(null);
  };


  const applyProductPatch = (base, patch) => {
    const next = { ...(base || {}) };
    for (const [k, v] of Object.entries(patch || {})) {
      if (v === undefined || v === null || v === '' || k.startsWith('_')) continue;
      if (k === 'categoryName' || k === 'supplierName' || k === 'suggestedCategory') continue;
      next[k] = v;
    }
    if (patch && patch.categoryId) next.categoryId = patch.categoryId;
    if (patch && patch.supplierId) next.supplierId = patch.supplierId;
    return next;
  };

  const handleScan = (raw) => {
    const res = parseScanPayload(raw, db);
    if (scanMode === 'newProduct' || scanMode === 'formProduct') {
      if (res.kind === 'invoice') { notify('هذا QR فاتورة إلكترونية وليس كود صنف', 'err'); return; }
      if (res.fields.existingId) {
        const p = db.products.find((x) => x.id === res.fields.existingId);
        notify(`الصنف مسجل أصلاً: ${p.name} — فتحته للتعديل`);
        setForm({ ...p });
        return;
      }
      if (res.kind === 'person') { notify('هذا QR لجهة اتصال — بياناته تُضاف من «الأشخاص»', 'err'); return; }
      const base = scanMode === 'newProduct' ? emptyForm(db.categories) : form;
      setForm(applyProductPatch(base, res.fields));
      notify((res.fields.barcode || res.fields.name) ? 'تمت تعبئة بيانات الصنف من المسح — راجع الأسعار ثم احفظ ✅' : 'تم المسح — أكمل اسم الصنف وسعر البيع');
      return;
    }
    if (scanMode === 'newCategory' || scanMode === 'formCategory') {
      const base = scanMode === 'newCategory' ? { name: '', icon: '📦', color: '#0b6b3a', code: '' } : (catForm || { name: '', icon: '📦', color: '#0b6b3a', code: '' });
      const next = { ...base };
      const codeVal = res.fields.code || res.fields.barcode || (/^\d{4,}$/.test(String(raw).trim()) ? String(raw).trim() : '');
      if (codeVal) next.code = String(codeVal);
      if (res.fields.name) next.name = res.fields.name;
      if (res.fields.categoryName) next.name = res.fields.categoryName;
      if (next.name) next.icon = smartIcon(next.name);
      setCatForm(next);
      notify(next.name ? 'تمت تعبئة التصنيف من المسح — راجع ثم احفظ ✅' : 'تم مسح كود التصنيف — اكتب اسم التصنيف ثم احفظ');
    }
  };

  const onImport = (e) => {
    const file = e.target.files?.[0]; if (!file) return;
    file.text().then((text) => {
      const rows = parseCSVProducts(text);
      if (!rows.length) return notify('لم يتم العثور على صفوف صالحة في الملف', 'err');
      const existingBarcodes = new Set(db.products.map((p) => p.barcode).filter(Boolean));
      const seen = new Set();
      let skipped = 0;
      const items = [];
      rows.forEach((r) => {
        const bc = String(r.barcode || '').trim();
        if (!(Number(r.price) > 0) || (bc && (existingBarcodes.has(bc) || seen.has(bc)))) { skipped++; return; }
        if (bc) seen.add(bc);
        items.push({
          id: uid('p'), name: r.name, barcode: bc || String(Date.now()).slice(-8) + items.length,
          sku: r.sku || '', categoryId: db.categories.find((c) => c.name === r.category)?.id || db.categories[0]?.id || '',
          brand: r.brand || '', unit: UNITS.includes(r.unit) ? r.unit : 'قطعة',
          cost: Math.max(0, r.cost || 0), price: r.price, wholesale: Math.max(0, r.wholesale || 0),
          stock: Math.max(0, r.stock || 0), minStock: Math.max(0, r.minStock || 0), expiry: r.expiry || '',
          supplierId: '', icon: '📦', active: true,
        });
      });
      if (items.length) mutate((d) => { items.forEach((p) => d.products.push(p)); });
      notify(items.length ? `تم استيراد ${items.length} صنف بنجاح 📥${skipped ? ` — تم تخطي ${skipped} (باركود مكرر أو بدون سعر بيع)` : ''}` : 'لم يُستورد شيء — كل الصفوف مكررة أو بدون سعر بيع صحيح', items.length ? 'ok' : 'err');
    }).catch(() => notify('تعذّرت قراءة الملف — تأكد أنه CSV صالح', 'err')).finally(() => { e.target.value = ''; });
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
            <button className="btn sm" onClick={() => setCatForm({ name: '', icon: '📦', color: '#0b6b3a', code: '' })}>➕ تصنيف جديد</button>
            <button className="btn gold sm" onClick={() => setScanMode('newCategory')}>📷 مسح لإضافة تصنيف</button>
          </div>
          <div className="grid g3">
            {db.categories.map((c) => (
              <div key={c.id} className="stat" style={{ padding: 14 }}>
                <div className="spread">
                  <b><span style={{ fontSize: 22 }}>{c.icon}</span> {c.name}</b>
                  <span className="badge" style={{ background: c.color + '22', color: c.color }}>{db.products.filter((p) => p.categoryId === c.id).length} صنف</span>
                  {c.code ? <span className="badge">🔖 {c.code}</span> : ''}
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
            <button className="btn gold" onClick={() => setScanMode('newProduct')}>📷 مسح باركود/QR وإضافة صنف</button>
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
                          <ConfirmButton label="🗑" className="btn danger sm" title={`حذف «${p.name}»؟`} onConfirm={() => {
                            if (db.purchases.some((po) => po.status === 'قيد الانتظار' && po.items.some((it) => it.productId === p.id))) return notify('لا يمكن حذف صنف مطلوب في أمر شراء لم يُستلم بعد — احذف البند من الأمر أولاً أو استلمه ثم احذف', 'err');
                            mutate((d) => { d.products = d.products.filter((x) => x.id !== p.id); }); notify('تم حذف الصنف');
                          }} />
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
          <SmartEntry
            hint="مثال: زيت عافية 750 مللي — باركود 6223001234567 — شراء 95 بيع 110 جملة 105 — كمية 24 — حد 5 — صلاحية 2027-01-15 — تصنيف زيوت — المورد شركة النيل"
            placeholder="اكتب بيانات الصنف في جملة واحدة أو امسح الباركود..."
            onScan={() => setScanMode('formProduct')}
            onApply={(txt) => {
              const patch = parseSmartProduct(txt, db);
              setForm(applyProductPatch(form, patch));
              notify(patch._filled && patch._filled.length ? `تمت تعبئة: ${patch._filled.join('، ')} ✨ راجع البيانات ثم احفظ` : 'لم أتعرف على بيانات كافية — جرّب صيغة أوضح مثل: الاسم شراء 10 بيع 12 كمية 5', patch._filled && patch._filled.length ? 'ok' : 'err');
            }}
          />
          <div className="form-grid">
            <Field label="اسم الصنف *"><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="اسم الصنف" /></Field>
            <Field label="الماركة"><input className="input" value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })} /></Field>
            <Field label="الباركود"><input className="input" value={form.barcode} onChange={(e) => setForm({ ...form, barcode: e.target.value })} placeholder="الباركود" /></Field>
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
          {Number(form.price) > 0 && form.cost !== '' && form.cost != null && <div className="alertbox ok">هامش الربح الحالي: <b>{num(((parseFloat(form.price) - parseFloat(form.cost)) / parseFloat(form.price)) * 100, 1)}٪</b> ({money(Math.max(0, (parseFloat(form.price) || 0) - (parseFloat(form.cost) || 0)))} للوحدة)</div>}
          {form.barcode && <div style={{ textAlign: 'center', margin: '8px 0' }}><Barcode code={form.barcode} height={52} /><div style={{ fontSize: 12, letterSpacing: 2 }}>{form.barcode}</div></div>}
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button className="btn ghost" onClick={() => setForm(null)}>إلغاء</button>
            <button className="btn" onClick={save}>💾 حفظ الصنف</button>
          </div>
        </Modal>
      )}

      {catForm && (
        <Modal title={catForm.id ? 'تعديل تصنيف' : 'تصنيف جديد'} onClose={() => setCatForm(null)}>
          <SmartEntry
            hint="مثال: ألبان وأجبان — أو امسح باركود/QR التصنيف وسيتم ملء الكود والاسم تلقائياً"
            placeholder="اسم التصنيف أو كوده..."
            scanLabel="📷 امسح كود التصنيف"
            onScan={() => setScanMode('formCategory')}
            onApply={(txt) => {
              const codeM = txt.match(/\d{4,}/);
              const nm = txt.replace(/\d{4,}/g, '').replace(/[،:؛\-–—|]/g, ' ').replace(/تصنيف|قسم|جديد|أضف|اضف/g, ' ').replace(/\s+/g, ' ').trim();
              setCatForm((cf) => ({ ...cf, name: nm || cf.name, code: codeM ? codeM[0] : (cf.code || ''), icon: smartIcon(nm || txt) }));
              notify('تمت تعبئة التصنيف ✨ راجع ثم احفظ');
            }}
          />
          <div className="form-grid">
            <Field label="كود التصنيف (من الباركود/QR)"><input className="input" value={catForm.code || ''} onChange={(e) => setCatForm({ ...catForm, code: e.target.value })} placeholder="يُملأ تلقائياً عند المسح" /></Field>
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
      {scanMode && (
        <CameraScanModal
          title={scanMode.includes('ategory') ? '📷 مسح كود التصنيف (باركود / QR)' : '📷 مسح باركود / QR لإضافة صنف'}
          sub={scanMode.includes('ategory') ? 'وجّه الكاميرا نحو كود التصنيف — سيتم ملء الكود والاسم تلقائياً' : 'وجّه الكاميرا نحو باركود أو QR الصنف — لو مسجل أصلاً سيُفتح للتعديل فوراً'}
          onClose={() => setScanMode(null)}
          onCode={handleScan}
        />
      )}
    </div>
  );
}

function LabelsModal({ db, onClose, printDoc, filtered }) {
  const [qtyMap, setQtyMap] = useState({});
  const items = filtered.slice(0, 60).filter((p) => (qtyMap[p.id] || 0) > 0).map((p) => ({ product: p, qty: Math.min(parseInt(qtyMap[p.id], 10) || 0, 500) }));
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
                <td><input className="input" type="number" min="0" max="500" value={qtyMap[p.id] || ''} placeholder="0" onChange={(e) => setQtyMap({ ...qtyMap, [p.id]: e.target.value })} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="row" style={{ justifyContent: 'space-between', marginTop: 12 }}>
        <span style={{ fontSize: 13, color: 'var(--muted)' }}>إجمالي الملصقات: <b>{items.reduce((a, i) => a + i.qty, 0)}</b></span>
        <span className="row">
          <button className="btn ghost" onClick={() => { const m = {}; filtered.slice(0, 60).forEach((p) => { m[p.id] = 1; }); setQtyMap(m); }}>تحديد الكل ×١</button>
          <button className="btn" disabled={!items.length} onClick={() => printDoc('labels', items)}>🖨️ طباعة الملصقات</button>
        </span>
      </div>
    </Modal>
  );
}
