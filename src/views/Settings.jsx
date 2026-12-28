import { useRef, useState } from 'react';
import { money, num, uid, fmtDate, download, todayStr } from '../lib/utils.js';
import { seedDB } from '../lib/data.js';
import { Modal, Empty, Field, ConfirmButton } from '../components/ui.jsx';
import { safeBalance } from './Finance.jsx';

export default function Settings({ db, mutate, notify, replaceDB }) {
  const [form, setForm] = useState({ ...db.settings });
  const [couponForm, setCouponForm] = useState(null);
  const importRef = useRef(null);

  const saveSettings = () => {
    const taxRate = parseFloat(form.taxRate);
    if (!(taxRate >= 0 && taxRate <= 100)) return notify('نسبة الضريبة يجب أن تكون بين 0 و 100', 'err');
    const pointsPer100 = parseFloat(form.pointsPer100);
    if (!(pointsPer100 > 0)) return notify('«كل كم ج.م = نقطة» يجب أن تكون أكبر من صفر', 'err');
    const pointValue = parseFloat(form.pointValue);
    if (!(pointValue >= 0)) return notify('قيمة النقطة لا يمكن أن تكون سالبة', 'err');
    const openingBalance = parseFloat(form.openingBalance) || 0;
    if (openingBalance < 0) return notify('الرصيد الافتتاحي لا يمكن أن يكون سالباً', 'err');
    mutate((d) => Object.assign(d.settings, {
      ...form,
      taxRate, openingBalance, pointsPer100, pointValue,
      // Preserve live sequences — the form snapshot is stale by design.
      invoiceSeq: d.settings.invoiceSeq,
      purchaseSeq: d.settings.purchaseSeq,
    }));
    notify('تم حفظ الإعدادات ✅ ستنعكس على الكاشير والفواتير فوراً');
  };

  const exportBackup = () => {
    download(`jannah-market-backup-${todayStr()}.json`, JSON.stringify(db, null, 2), 'application/json');
    notify('تم تنزيل النسخة الاحتياطية 📦');
  };

  const importBackup = (e) => {
    const file = e.target.files?.[0]; if (!file) return;
    file.text().then((text) => {
      try {
        const parsed = JSON.parse(text);
        const required = ['products', 'sales', 'settings', 'categories'];
        if (!required.every((k) => k in parsed)) throw new Error('bad');
        if (!['products', 'sales', 'categories'].every((k) => Array.isArray(parsed[k])) || !parsed.settings || typeof parsed.settings !== 'object') throw new Error('bad');
        parsed.cashPayments = parsed.cashPayments || [];
        parsed.movements = parsed.movements || [];
        parsed.expenses = parsed.expenses || [];
        parsed.coupons = parsed.coupons || [];
        parsed.purchases = parsed.purchases || [];
        replaceDB(parsed);
        setForm({ ...parsed.settings });
        notify('تمت استعادة النسخة الاحتياطية بنجاح ✅');
      } catch { notify('الملف غير صالح — تأكد أنه نسخة احتياطية من هذا التطبيق', 'err'); }
    });
    e.target.value = '';
  };

  const emptyDB = () => ({
    settings: { storeName: 'جنة ماركت', owner: '', phone: '', address: '', taxId: '', taxRate: 14, taxIncluded: true, currency: 'ج.م', receiptMsg: 'شكراً لتسوقكم معنا 🌿', invoiceSeq: 1, purchaseSeq: 1, openingBalance: 0, pointsPer100: 1, pointValue: 1 },
    categories: [], products: [], suppliers: [], customers: [], employees: [], coupons: [], sales: [], purchases: [], expenses: [], movements: [], cashPayments: [], attendance: {}, heldBills: [],
  });

  const saveCoupon = () => {
    if (!couponForm.code.trim()) return notify('اكتب كود الخصم', 'err');
    const value = parseFloat(couponForm.value);
    if (!(value > 0)) return notify('أدخل قيمة خصم صحيحة أكبر من صفر', 'err');
    if (couponForm.type === 'percent' && value > 100) return notify('خصم النسبة لا يمكن أن يتجاوز 100٪', 'err');
    if (couponForm.end < couponForm.start) return notify('تاريخ انتهاء الكود قبل تاريخ بدئه', 'err');
    const code = couponForm.code.trim().toUpperCase();
    if (db.coupons.some((c) => c.code.toUpperCase() === code && c.id !== couponForm.id)) return notify('هذا الكود مستخدم من قبل — اختر كوداً آخر', 'err');
    const payload = { ...couponForm, code, value };
    if (couponForm.id) mutate((d) => { const c = d.coupons.find((x) => x.id === couponForm.id); if (c) Object.assign(c, payload); });
    else mutate((d) => d.coupons.push({ ...payload, id: uid('cpn') }));
    notify('تم حفظ كود الخصم ✅'); setCouponForm(null);
  };

  return (
    <div>
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(360px,1fr))' }}>
        <div className="card" style={{ marginBottom: 0 }}>
          <h3>🏪 بيانات المتجر والضريبة</h3>
          <div className="form-grid">
            <Field label="اسم المتجر"><input className="input" value={form.storeName} onChange={(e) => setForm({ ...form, storeName: e.target.value })} /></Field>
            <Field label="المالك / الإدارة"><input className="input" value={form.owner} onChange={(e) => setForm({ ...form, owner: e.target.value })} /></Field>
            <Field label="رقم التليفون"><input className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
            <Field label="العنوان"><input className="input" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></Field>
            <Field label="الرقم الضريبي"><input className="input" value={form.taxId} onChange={(e) => setForm({ ...form, taxId: e.target.value })} /></Field>
            <Field label="نسبة ضريبة القيمة المضافة ٪"><input className="input" type="number" value={form.taxRate} onChange={(e) => setForm({ ...form, taxRate: e.target.value })} /></Field>
            <Field label="طريقة الضريبة"><select className="select" value={form.taxIncluded ? '1' : '0'} onChange={(e) => setForm({ ...form, taxIncluded: e.target.value === '1' })}><option value="1">الأسعار شاملة الضريبة (تظهر محتواة بالفاتورة)</option><option value="0">تُضاف الضريبة على الإجمالي</option></select></Field>
            <Field label="رصيد افتتاحي للخزنة (ج.م)"><input className="input" type="number" value={form.openingBalance} onChange={(e) => setForm({ ...form, openingBalance: e.target.value })} /></Field>
            <Field label="رسالة أسفل الإيصال" span><input className="input" value={form.receiptMsg} onChange={(e) => setForm({ ...form, receiptMsg: e.target.value })} /></Field>
          </div>
          <button className="btn block" onClick={saveSettings}>💾 حفظ الإعدادات</button>
          <div className="alertbox ok" style={{ marginTop: 12 }}>💰 رصيد الخزنة الحالي المحسوب: <b>{money(safeBalance(db))}</b></div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="card" style={{ marginBottom: 0 }}>
            <h3>⭐ نظام نقاط الولاء</h3>
            <div className="form-grid">
              <Field label="كل كم ج.م شراء = نقطة؟ (كل ١٠٠ ج.م)"><input className="input" type="number" value={form.pointsPer100} onChange={(e) => setForm({ ...form, pointsPer100: e.target.value })} /></Field>
              <Field label="قيمة النقطة عند الاستبدال (ج.م)"><input className="input" type="number" step="0.25" value={form.pointValue} onChange={(e) => setForm({ ...form, pointValue: e.target.value })} /></Field>
            </div>
            <p style={{ fontSize: 13, color: 'var(--muted)', margin: '4px 0 0' }}>تُمنح النقاط تلقائياً عند البيع للعميل المسجل، ويمكنه استبدالها كخصم من شاشة الكاشير.</p>
          </div>

          <div className="card" style={{ marginBottom: 0 }}>
            <h3>📦 النسخ الاحتياطي واستعادة البيانات</h3>
            <p style={{ fontSize: 13.5, color: 'var(--muted)', lineHeight: 1.8 }}>كل بياناتك محفوظة على جهازك (محلياً). صدّر نسخة احتياطية بانتظام واحتفظ بها، واستعدها في أي وقت أو على جهاز آخر.</p>
            <div className="row">
              <button className="btn" onClick={exportBackup}>📥 تنزيل نسخة احتياطية JSON</button>
              <button className="btn ghost" onClick={() => importRef.current?.click()}>📤 استعادة من ملف</button>
              <input ref={importRef} type="file" accept=".json,application/json" hidden onChange={importBackup} />
            </div>
            <div className="row" style={{ marginTop: 14 }}>
              <ConfirmButton label="🔄 إعادة البيانات التجريبية" className="btn gold sm" title="استبدال كل البيانات بالبيانات التجريبية؟" text="سيتم حذف كل الأصناف والفواتير الحالية واستبدالها بالبيانات الافتراضية." onConfirm={() => { const fresh = seedDB(); replaceDB(fresh); setForm({ ...fresh.settings }); notify('تمت إعادة البيانات التجريبية'); }} />
              <ConfirmButton label="🗑️ مسح كل البيانات والبدء من الصفر" className="btn danger sm" title="مسح كل شيء نهائياً؟" text="ستصبح كل القوائم فارغة (أصناف وفواتير وعملاء). لا يمكن التراجع — نزّل نسخة احتياطية أولاً إن أردت." onConfirm={() => { const empty = emptyDB(); replaceDB(empty); setForm({ ...empty.settings }); notify('تم مسح البيانات — ابدأ بإضافة موظف كاشير وأصنافك من الشاشات المختصة'); }} />
            </div>
          </div>

          <div className="card" style={{ marginBottom: 0 }}>
            <h3>📱 التطبيق على الموبايل</h3>
            <ul style={{ fontSize: 14, lineHeight: 2, margin: 0, paddingInlineStart: 18 }}>
              <li><b>تثبيت فوري:</b> من متصفح الموبايل اختر «إضافة إلى الشاشة الرئيسية» — يعمل كتطبيق كامل بدون متجر تطبيقات (PWA).</li>
              <li><b>ملف APK:</b> المشروع مجهّز بـ Capacitor — ابنِ الـ APK من مجلد <code dir="ltr">android/</code> (انظر README).</li>
              <li><b>الكاميرا:</b> امسح باركود الأصناف من زر 📷 في الكاشير على الموبايل.</li>
              <li>إصدار جنة ماركت: <b>1.0.1</b> · يعمل بدون إنترنت بعد أول تحميل.</li>
            </ul>
          </div>
        </div>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <div className="spread" style={{ marginBottom: 12 }}>
          <h3 style={{ margin: 0 }}>🎟️ أكواد الخصم والعروض</h3>
          <button className="btn sm" onClick={() => setCouponForm({ code: '', desc: '', type: 'percent', value: '', start: todayStr(), end: todayStr(), active: true })}>➕ كود جديد</button>
        </div>
        <div className="tbl-wrap"><table>
          <thead><tr><th>الكود</th><th>الوصف</th><th>القيمة</th><th>النوع</th><th>من</th><th>إلى</th><th>الحالة</th><th></th></tr></thead>
          <tbody>
            {db.coupons.map((c) => {
              const valid = c.active && todayStr() >= c.start && todayStr() <= c.end;
              return (
                <tr key={c.id}>
                  <td><b dir="ltr">{c.code}</b></td><td>{c.desc}</td>
                  <td>{c.type === 'percent' ? `${num(c.value, 0)}٪` : money(c.value)}</td><td>{c.type === 'percent' ? 'نسبة ٪' : 'مبلغ ثابت'}</td>
                  <td>{fmtDate(c.start)}</td><td>{fmtDate(c.end)}</td>
                  <td><span className={`badge ${valid ? 'ok' : 'grey'}`}>{valid ? 'سارٍ ✓' : c.active ? 'منتهي' : 'موقوف'}</span></td>
                  <td>
                    <div className="row" style={{ gap: 5, flexWrap: 'nowrap' }}>
                      <button className="btn ghost sm" onClick={() => setCouponForm({ ...c })}>✏️</button>
                      <button className="btn ghost sm" onClick={() => { mutate((d) => { const x = d.coupons.find((y) => y.id === c.id); if (x) x.active = !x.active; }); }}>{c.active ? 'إيقاف' : 'تفعيل'}</button>
                      <ConfirmButton label="🗑" className="btn danger sm" title={`حذف كود ${c.code}؟`} onConfirm={() => { mutate((d) => { d.coupons = d.coupons.filter((x) => x.id !== c.id); }); notify('تم حذف الكود'); }} />
                    </div>
                  </td>
                </tr>
              );
            })}
            {db.coupons.length === 0 && <tr><td colSpan={8}><Empty icon="🎟️" text="لا أكواد خصم — أنشئ أول كود" /></td></tr>}
          </tbody>
        </table></div>
      </div>

      {couponForm && (
        <Modal title={couponForm.id ? 'تعديل كود خصم' : '🎟️ كود خصم جديد'} onClose={() => setCouponForm(null)}>
          <div className="form-grid">
            <Field label="الكود *"><input className="input" style={{ textTransform: 'uppercase' }} value={couponForm.code} onChange={(e) => setCouponForm({ ...couponForm, code: e.target.value })} placeholder="WELCOME10" /></Field>
            <Field label="الوصف"><input className="input" value={couponForm.desc} onChange={(e) => setCouponForm({ ...couponForm, desc: e.target.value })} /></Field>
            <Field label="النوع"><select className="select" value={couponForm.type} onChange={(e) => setCouponForm({ ...couponForm, type: e.target.value })}><option value="percent">نسبة مئوية ٪</option><option value="fixed">مبلغ ثابت ج.م</option></select></Field>
            <Field label="القيمة"><input className="input" type="number" value={couponForm.value} onChange={(e) => setCouponForm({ ...couponForm, value: e.target.value })} /></Field>
            <Field label="يبدأ من"><input className="input" type="date" value={couponForm.start} onChange={(e) => setCouponForm({ ...couponForm, start: e.target.value })} /></Field>
            <Field label="ينتهي في"><input className="input" type="date" value={couponForm.end} onChange={(e) => setCouponForm({ ...couponForm, end: e.target.value })} /></Field>
            <Field label="الحالة"><select className="select" value={couponForm.active === false ? '0' : '1'} onChange={(e) => setCouponForm({ ...couponForm, active: e.target.value === '1' })}><option value="1">مفعّل</option><option value="0">موقوف</option></select></Field>
          </div>
          <button className="btn block" onClick={saveCoupon}>💾 حفظ الكود</button>
        </Modal>
      )}
    </div>
  );
}
