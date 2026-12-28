import { useEffect, useRef, useState } from 'react';
import { money, num, uid, fmtDate, fmtDateTime, download, todayStr } from '../lib/utils.js';
import { seedDB } from '../lib/data.js';
import { fetchSyncHealth } from '../lib/sync.js';
import { Modal, Empty, Field, ConfirmButton } from '../components/ui.jsx';
import { safeBalance } from './Finance.jsx';

export default function Settings({ db, mutate, notify, replaceDB, sync, openAssistant }) {
  const [form, setForm] = useState({ ...db.settings });
  const [couponForm, setCouponForm] = useState(null);
  const importRef = useRef(null);
  const [pairCode, setPairCode] = useState(sync?.pendingCode || '');
  const [syncBusy, setSyncBusy] = useState(false);
  const [apiHealth, setApiHealth] = useState('checking');
  const [assistantProviders, setAssistantProviders] = useState(null);

  useEffect(() => {
    let alive = true;
    fetchSyncHealth()
      .then((h) => { if (alive) { setApiHealth('online'); setAssistantProviders(Array.isArray(h?.assistant?.providers) ? h.assistant.providers : []); } })
      .catch(() => { if (alive) setApiHealth('offline'); });
    return () => { alive = false; };
  }, []);

  const syncStateText = !sync?.info?.storeId
    ? 'غير مفعّلة بعد'
    : !sync.info.enabled
      ? 'متوقفة مؤقتاً (الكود محفوظ)'
      : sync.status === 'syncing'
        ? 'جارٍ التزامن الآن…'
        : sync.status === 'error'
          ? 'يوجد خطأ — تحقق من الإنترنت ثم اضغط «مزامنة الآن»'
          : 'مفعّلة ومتزامنة ✓';
  const lastSyncText = sync?.info?.lastSyncAt ? fmtDateTime(new Date(sync.info.lastSyncAt).toISOString()) : '—';

  const copySyncCode = async () => {
    try { await navigator.clipboard.writeText(sync.info.storeId); notify('تم نسخ كود الربط ✅ الصقه على الجهاز الآخر'); }
    catch { notify('انسخ الكود يدوياً من الخانة بالأعلى', 'err'); }
  };
  const runSyncAction = async (fn, okMsg) => {
    if (syncBusy) return;
    setSyncBusy(true);
    try { await fn(); if (okMsg) notify(okMsg); }
    catch (e) { notify(e?.message || 'حدث خطأ أثناء المزامنة', 'err'); }
    finally { setSyncBusy(false); }
  };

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

  const emptyDB = () => seedDB();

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
            <h3>☁️ المزامنة السحابية (الموبايل ↔ الموقع)</h3>
            <p style={{ fontSize: 13.5, color: 'var(--muted)', lineHeight: 1.8 }}>
              اربط نسخة الـAPK على الموبايل بنسخة الموقع <b dir="ltr">ganaamarket.web.app</b> بكود ربط واحد:
              أي تعديل (بيع، صنف، مصروف…) على أي جهاز يصل إلى الآخر خلال ثوانٍ أثناء فتح التطبيق،
              وبدون إنترنت تُحفظ البيانات محلياً ثم تُزامَن تلقائياً عند عودة الاتصال.
            </p>
            <div className="alertbox ok">الحالة: <b>{syncStateText}</b> · آخر مزامنة: {lastSyncText}</div>
            <p style={{ fontSize: 13, color: 'var(--muted)', margin: '8px 0 0' }}>
              ☁️ خدمة المزامنة عبر Vercel:{' '}
              {apiHealth === 'online'
                ? <b style={{ color: 'var(--ok)' }}>متصلة ✓</b>
                : apiHealth === 'offline'
                  ? <b style={{ color: 'var(--warn)' }}>غير متاحة حالياً — المزامنة المباشرة تعمل كاحتياطي</b>
                  : 'جارٍ التحقق…'}
            </p>

            {sync?.info?.storeId ? (
              <>
                <Field label="🔑 كود ربط هذا المتجر (سري — لا تشاركه مع أحد)"><input className="input sync-code" dir="ltr" readOnly value={sync.info.storeId} onFocus={(e) => e.target.select()} /></Field>
                <div className="row">
                  <button className="btn sm" onClick={copySyncCode}>📋 نسخ الكود</button>
                  {sync.info.enabled
                    ? <button className="btn ghost sm" disabled={syncBusy} onClick={() => runSyncAction(() => sync.onSyncNow(), 'تمت المزامنة الآن ✅')}>🔄 مزامنة الآن</button>
                    : <button className="btn sm" disabled={syncBusy} onClick={() => runSyncAction(() => sync.onResume(), 'تم استئناف المزامنة ☁️')}>▶️ استئناف المزامنة</button>}
                  {sync.info.enabled && <button className="btn ghost sm" onClick={() => { sync.onDisable(); notify('تم إيقاف المزامنة — الكود محفوظ ويمكن الاستئناف لاحقاً'); }}>⏸️ إيقاف المزامنة</button>}
                  <a className="btn ghost sm" href={`https://ganaamarket.web.app/#sync=${sync.info.storeId}`} target="_blank" rel="noreferrer">🌐 فتح الموقع بالكود جاهزاً</a>
                </div>
                <p style={{ fontSize: 13, color: 'var(--muted)', lineHeight: 1.9, marginBottom: 0 }}>
                  على الجهاز الآخر افتح «الإعدادات ← المزامنة السحابية»، الصق هذا الكود، واختر «سحب نسخة السحابة» ليأخذ بياناتك الحالية —
                  بعدها كل جهازين مربوطين بنفس الكود يعملان على نسخة واحدة دائماً.
                </p>
              </>
            ) : (
              <>
                <Field label="🔑 كود الربط من جهاز آخر (انسخه من إعدادات ذلك الجهاز)"><input className="input sync-code" dir="ltr" value={pairCode} onChange={(e) => setPairCode(e.target.value)} placeholder="jm-…" /></Field>
                <div className="row">
                  <ConfirmButton label="⬇️ سحب نسخة السحابة إلى هذا الجهاز" className="btn sm" title="استبدال بيانات هذا الجهاز؟" text="سيتم استبدال بيانات هذا الجهاز الحالية بنسخة السحابة المرتبطة بالكود. نزّل نسخة احتياطية JSON أولاً إن كانت لديك بيانات على هذا الجهاز لا تريد فقدها." onConfirm={() => runSyncAction(() => sync.onPair(pairCode, 'pull'), 'تم الربط وسحب بيانات السحابة بنجاح ☁️')} />
                  <ConfirmButton label="⬆️ رفع بيانات هذا الجهاز إلى السحابة" className="btn danger sm" title="استبدال نسخة السحابة؟" text="سيتم رفع بيانات هذا الجهاز فوق نسخة السحابة الحالية (استبدال كامل لنسخة الأجهزة الأخرى). استخدم هذا الخيار إذا كانت بيانات هذا الجهاز هي الأحدث." onConfirm={() => runSyncAction(() => sync.onPair(pairCode, 'push'), 'تم رفع بياناتك إلى السحابة واستبدال النسخة السحابية ☁️')} />
                </div>
                <div className="alertbox warn" style={{ marginTop: 12 }}>ليس لديك كود بعد؟ أنشئ متجراً جديداً من هذا الجهاز — ستُرفع بياناته الحالية ويظهر كود ربط يمكنك إدخاله على أي جهاز آخر (الموبايل أو الموقع).</div>
                <ConfirmButton label="✨ إنشاء متجر جديد ورفع بيانات هذا الجهاز" className="btn sm gold" title="إنشاء متجر مزامنة جديد؟" text="سيتم إنشاء كود ربط جديد ورفع بيانات هذا الجهاز الحالية إلى السحابة. ستجد الكود بالأعلى لربط الأجهزة الأخرى به." onConfirm={() => runSyncAction(() => sync.onCreate(), 'تم إنشاء متجر المزامنة ورفع البيانات ☁️ انسخ كود الربط للأجهزة الأخرى')} />
              </>
            )}
          </div>

          <div className="card" style={{ marginBottom: 0 }}>
            <h3>👩‍💼 جنة — مستشارتك الذكية متعددة النماذج</h3>
            <p style={{ fontSize: 13.5, color: 'var(--muted)', lineHeight: 1.8 }}>
              «جنة» مستشارتك الذكية في إدارة السوبر ماركت — عقلية استشارية محترفة ومبدعة تقرأ بيانات متجرك وتجاوب فوراً عن المبيعات والأرباح والمخزون والصلاحية والآجل والخزنة،
              وينفّذ إجراءات بالكلام أو الصوت (إضافة صنف، تسجيل مصروف، تعديل مخزون، تنقّل بين الشاشات)،
              ويحلّل صور فواتير الموردين والأصناف بالنموذج السحابي البصري.
              يعمل بالمحلي فوراً وبدون إنترنت، وعند تفعيل نموذج سحابي يجيب أيضاً على الأسئلة العامة والتحليلات المركبة ويقترح إجراءات تنفيذ منظمة.
            </p>
            <div className="alertbox ok">
              {assistantProviders === null
                ? 'جارٍ التحقق من حالة النماذج السحابية…'
                : assistantProviders.some((p) => p.configured)
                  ? <>النماذج السحابية المتاحة الآن: <b>{assistantProviders.filter((p) => p.configured).map((p) => `${p.name} (${p.strongModel})`).join(' · ')}</b> — يختار التطبيق الأقوى منها تلقائياً مع رجوع فوري للمحلي عند أي عطل.</>
                  : <>يعمل حالياً بالمحلي الفوري 📱 — أضف مفتاح نموذج سحابي (الخطوات بالأسفل) لتفعيل قدرات أعمق.</>}
            </div>
            <p style={{ fontSize: 13, color: 'var(--muted)', lineHeight: 1.9 }}>
              لتفعيل نموذج قوي مجاني: افتح <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">Google AI Studio</a> وأنشئ مفتاح API مجاني،
              ثم في Vercel بمشروع <b dir="ltr">jannah-market-api</b> ← Settings ← Environment Variables أضف المتغير <b dir="ltr">GEMINI_API_KEY</b> ونفّذ Redeploy.
              يدعم المساعد أيضاً <span dir="ltr">OPENAI_API_KEY</span> و<span dir="ltr">ANTHROPIC_API_KEY</span> و<span dir="ltr">XAI_API_KEY</span> (Grok) و<span dir="ltr">DEEPSEEK_API_KEY</span> و<span dir="ltr">OPENROUTER_API_KEY</span> و<span dir="ltr">MISTRAL_API_KEY</span> و<span dir="ltr">NVIDIA_API_KEY</span> و<span dir="ltr">GROQ_API_KEY</span> بنفس الطريقة — أضف أياً منها وسيُفضّل الأقوى المتاح دائماً، مع رجوع فوري للمحلي عند أي عطل. كما يدعم التطبيق بوابة Vercel AI Gateway بمفتاح <span dir="ltr">AI_GATEWAY_API_KEY</span> من لوحة Vercel (AI Gateway ← API Keys) للوصول لأقوى النماذج عبر Vercel نفسه بحد إنفاق شهري آمن — فعّل رصيد البوابة من لوحة Vercel عند الحاجة.
              في نافذة المساعد يمكنك اختيار الوضع: تلقائي / الأقوى سحابياً / سريع سحابياً / محلي فقط.
            </p>
            <button className="btn sm gold" onClick={() => openAssistant?.()}>👩‍💼 كلّم جنة الآن</button>
          </div>

          <div className="card" style={{ marginBottom: 0 }}>
            <h3>📦 النسخ الاحتياطي واستعادة البيانات</h3>
            <p style={{ fontSize: 13.5, color: 'var(--muted)', lineHeight: 1.8 }}>كل بياناتك محفوظة على جهازك (محلياً)، ومع تفعيل المزامنة السحابية بالأعلى توجد نسخة إضافية في السحابة. صدّر نسخة احتياطية JSON بانتظام أيضاً كأرشيف مستقل، واستعدها في أي وقت أو على جهاز آخر.</p>
            <div className="row">
              <button className="btn" onClick={exportBackup}>📥 تنزيل نسخة احتياطية JSON</button>
              <button className="btn ghost" onClick={() => importRef.current?.click()}>📤 استعادة من ملف</button>
              <input ref={importRef} type="file" accept=".json,application/json" hidden onChange={importBackup} />
            </div>
            <div className="row" style={{ marginTop: 14 }}>
              <ConfirmButton label="🗑️ مسح كل البيانات والبدء من الصفر" className="btn danger sm" title="مسح كل شيء نهائياً؟" text="ستصبح كل القوائم فارغة (أصناف وفواتير وعملاء). لا يمكن التراجع — نزّل نسخة احتياطية أولاً إن أردت." onConfirm={() => { const empty = emptyDB(); replaceDB(empty); setForm({ ...empty.settings }); notify('تم مسح البيانات — ابدأ بإضافة موظف كاشير وأصنافك من الشاشات المختصة'); }} />
            </div>
          </div>

          <div className="card" style={{ marginBottom: 0 }}>
            <h3>📱 التطبيق على الموبايل</h3>
            <ul style={{ fontSize: 14, lineHeight: 2, margin: 0, paddingInlineStart: 18 }}>
              <li><b>الكاميرا:</b> امسح باركود الأصناف وQR من زر 📷 في شاشة الكاشير — بالكاميرا أو بقارئ USB/بلوتوث.</li>
              <li><b>المزامنة:</b> اربط هذا الجهاز بالموقع <span dir="ltr">ganaamarket.web.app</span> من قسم «المزامنة السحابية» بالأعلى ليعمل الجهازان على بيانات واحدة.</li>
              <li><b>بدون إنترنت:</b> يعمل التطبيق كاملاً دون اتصال، وتُستكمل المزامنة تلقائياً عند عودة الاتصال.</li>
              <li>إصدار جنة ماركت: <b>1.2.8</b></li>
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
            <Field label="الكود *"><input className="input" style={{ textTransform: 'uppercase' }} value={couponForm.code} onChange={(e) => setCouponForm({ ...couponForm, code: e.target.value })} placeholder="كود الخصم" /></Field>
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
