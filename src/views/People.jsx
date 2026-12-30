import { useMemo, useState } from 'react';
import { money, num, uid, fmtDate, fmtDateTime, maskPhone } from '../lib/utils.js';
import { rfmSegmentation, RFM_SEGMENTS, churnRisks, CHURN_LEVELS, loyaltyStats, creditAging, supplierScorecard } from '../lib/science.js';
import { Modal, Empty, Field, ConfirmButton, CameraScanModal, SmartEntry } from '../components/ui.jsx';
import { parseSmartPerson, parseScanPayload } from '../lib/smart.js';
import { smartFilter, findDuplicateParty } from '../lib/smartEntry.js';
import { waLinkForPhone } from '../lib/invoiceImage.js';

export default function People({ db, mutate, notify }) {
  const [tab, setTab] = useState('customers');
  const rfm = useMemo(() => rfmSegmentation(db), [db]);
  const segBadge = { champions: 'gold', loyal: 'ok', bigSpenders: 'gold', new: 'warn', atRisk: 'red', hibernating: 'grey', regular: 'grey' };
  const churns = useMemo(() => churnRisks(db), [db]);
  const loyalty = useMemo(() => loyaltyStats(db), [db]);
  const churnThreats = churns.filter((c) => c.level !== 'safe');
  const [q, setQ] = useState('');
  const [custForm, setCustForm] = useState(null);
  const [supForm, setSupForm] = useState(null);
  const [statement, setStatement] = useState(null); 
  const [payFor, setPayFor] = useState(null);
  const [payAmt, setPayAmt] = useState('');
  const [scanKind, setScanKind] = useState(null);

  const f = (list) => smartFilter(list, q, (x) => `${x.name} ${x.phone || ''}`);
  const dupCust = custForm ? findDuplicateParty(db.customers, custForm, custForm.id || '') : null;
  const dupSup = supForm ? findDuplicateParty(db.suppliers, supForm, supForm.id || '') : null;

  const payParty = () => {
    const amtRaw = parseFloat(payAmt);
    if (!(amtRaw > 0)) return notify('أدخل مبلغاً صحيحاً أكبر من صفر', 'err');
    const amt = Math.min(amtRaw, Math.max(0, Number(payFor.party.balance) || 0));
    if (amt <= 0) return notify('لا يوجد رصيد مستحق لهذا الطرف', 'err');
    const cappedNote = amtRaw > amt ? ` (تم تسجيل المستحق فقط ${money(amt)})` : '';
    if (payFor.kind === 'customer') {
      mutate((d) => {
        const c = d.customers.find((x) => x.id === payFor.party.id); if (!c) return;
        c.balance = Math.max(0, Math.round(((c.balance || 0) - amt) * 100) / 100);
        d.cashPayments.push({ id: uid('pay'), date: new Date().toISOString(), partyType: 'customer', partyId: c.id, amount: amt, method: 'نقدي بالخزنة', notes: 'سداد آجل' });
      });
      notify(`تم تسجيل دفعة العميل ✅ راحت الخزنة${cappedNote}`);
    } else {
      mutate((d) => {
        const sup = d.suppliers.find((x) => x.id === payFor.party.id); if (!sup) return;
        let left = amt;
        const pos = d.purchases.filter((p) => p.supplierId === sup.id && p.status === 'مستلم' && p.paid < p.total).sort((a, b) => a.date.localeCompare(b.date));
        for (const po of pos) { const due = po.total - po.paid; const part = Math.min(due, left); po.paid = Math.round((po.paid + part) * 100) / 100; left = Math.round((left - part) * 100) / 100; if (left <= 0) break; }
        sup.balance = Math.max(0, Math.round(((sup.balance || 0) - amt) * 100) / 100);
        d.cashPayments.push({ id: uid('pay'), date: new Date().toISOString(), partyType: 'supplier', partyId: sup.id, amount: amt, method: 'من الخزنة', notes: 'سداد مورد' });
      });
      notify(`تم سداد المورد من الخزنة ✅${cappedNote}`);
    }
    setPayFor(null); setPayAmt('');
  };


  const handlePersonScan = (raw) => {
    const res = parseScanPayload(raw, db);
    const f = res.fields || {};
    const name = f.name || f.title || '';
    const phone = f.phone || '';
    if (!name && !phone) { notify('الكود الممسوح لا يحتوي اسماً أو رقم موبايل — امسح QR جهة اتصال', 'err'); return; }
    if (scanKind === 'customer') setCustForm((cf) => ({ ...cf, name: name || cf.name, phone: phone || cf.phone }));
    else if (scanKind === 'supplier') setSupForm((sf) => ({ ...sf, name: name || sf.name, phone: phone || sf.phone, company: f.company || sf.company }));
    notify('تمت تعبئة البيانات من المسح ✨ راجع ثم احفظ');
  };

  const saveCustomer = () => {
    if (!custForm.name.trim()) return notify('اكتب اسم العميل', 'err');
    const dup = findDuplicateParty(db.customers, custForm, custForm.id || '');
    if (dup) return notify(`يوجد عميل مسجل بنفس الموبايل أو الاسم: «${dup.name}»${dup.phone ? ` (${dup.phone})` : ''} — عدّله من هناك بدل إنشاء مكرر`, 'err');
    const payload = { ...custForm, creditLimit: Math.max(0, parseFloat(custForm.creditLimit) || 0), balance: Math.max(0, parseFloat(custForm.balance) || 0), points: Math.max(0, parseFloat(custForm.points) || 0) };
    if (custForm.id) mutate((d) => { const c = d.customers.find((x) => x.id === custForm.id); if (c) Object.assign(c, payload); });
    else mutate((d) => d.customers.push({ ...payload, id: uid('cus'), lifetime: 0, lastPurchase: '' }));
    notify('تم حفظ العميل ✅'); setCustForm(null);
  };

  const saveSupplier = () => {
    if (!supForm.name.trim()) return notify('اكتب اسم المورد', 'err');
    const dup = findDuplicateParty(db.suppliers, supForm, supForm.id || '');
    if (dup) return notify(`يوجد مورد مسجل بنفس الموبايل أو الاسم: «${dup.name}»${dup.phone ? ` (${dup.phone})` : ''} — عدّله من هناك بدل إنشاء مكرر`, 'err');
    const payload = { ...supForm, balance: Math.max(0, parseFloat(supForm.balance) || 0) };
    if (supForm.id) mutate((d) => { const s2 = d.suppliers.find((x) => x.id === supForm.id); if (s2) Object.assign(s2, payload); });
    else mutate((d) => d.suppliers.push({ ...payload, id: uid('sup'), active: true }));
    notify('تم حفظ المورد ✅'); setSupForm(null);
  };

  const partySales = (party, kind) => kind === 'customer'
    ? db.sales.filter((s) => s.customerId === party.id).sort((a, b) => b.date.localeCompare(a.date))
    : db.purchases.filter((p) => p.supplierId === party.id).sort((a, b) => b.date.localeCompare(a.date));
  const partyPays = (party, kind) => db.cashPayments.filter((p) => p.partyType === kind && p.partyId === party.id).sort((a, b) => b.date.localeCompare(a.date));
  const stmtRows = (party, kind) => {
    const rows = [];
    partySales(party, kind).forEach((x) => {
      let debit = '—', credit = '—', label;
      if (kind === 'customer') {
        const isRet = x.type === 'return';
        label = `${isRet ? 'مرتجع بيع' : 'فاتورة بيع'} ${x.invoiceNo} (${x.items.length} صنف)`;
        if (x.payment === 'آجل') { if (isRet) credit = money(x.total); else debit = money(x.total); }
        else { if (isRet) debit = money(x.total); else credit = money(x.total); }
      } else {
        label = `أمر شراء ${x.poNo} (${x.items.length} صنف)`;
        debit = money(x.total); credit = money(x.paid || 0);
      }
      rows.push({ date: x.date, label, debit, credit, meta: kind === 'customer' ? x.payment : x.status });
    });
    partyPays(party, kind).forEach((x) => rows.push({
      date: x.date, label: x.notes || 'دفعة',
      debit: kind === 'supplier' ? money(x.amount) : '—',
      credit: kind === 'customer' ? money(x.amount) : '—',
      meta: x.method,
    }));
    return rows.sort((a, b) => b.date.localeCompare(a.date));
  };
  const currentStmtRows = statement ? stmtRows(statement.party, statement.kind) : [];
  const stmtWaText = statement ? [
    `🧾 كشف حساب ${db.settings.storeName || 'جنة ماركت'} — ${statement.party.name}`,
    `الرصيد الحالي: ${money(statement.party.balance || 0)} ${statement.kind === 'customer' ? 'مستحق عليكم' : 'مستحق لكم'}`,
    '────────────',
    ...currentStmtRows.slice(0, 15).map((x) => `${fmtDate(x.date)} · ${x.label} · مدين ${x.debit} · دائن ${x.credit}`),
    currentStmtRows.length > 15 ? `… و${currentStmtRows.length - 15} عملية أخرى في كشف الحساب الكامل` : null,
  ].filter(Boolean).join('\n') : '';

  const aging = useMemo(() => creditAging(db), [db]);
  const supScores = useMemo(() => supplierScorecard(db), [db]);
  return (
    <div>
      <div className="tabs">
        <button type="button" className={tab === 'customers' ? 'on' : ''} onClick={() => setTab('customers')}>👥 العملاء ({db.customers.length})</button>
        <button type="button" className={tab === 'suppliers' ? 'on' : ''} onClick={() => setTab('suppliers')}>🚚 الموردون ({db.suppliers.length})</button>
      </div>
      <div className="search" style={{ marginBottom: 14, maxWidth: 420 }}><span className="sic">🔍</span><input placeholder="بحث بالاسم أو الموبايل..." value={q} onChange={(e) => setQ(e.target.value)} /></div>

      {tab === 'customers' ? (
        <div className="card">
          <div className="spread" style={{ marginBottom: 12 }}>
            <h3 style={{ margin: 0 }}>العملاء — آجل ونقاط ولاء وكشف حساب</h3>
            <button type="button" className="btn sm" onClick={() => setCustForm({ name: '', phone: '', address: '', type: 'تجزئة', creditLimit: 0, balance: 0, points: 0, active: true, notes: '' })}>➕ عميل جديد</button>
          </div>
                      {aging.rows.length > 0 && (
              <div style={{ marginBottom: 14 }}>
                <b>⏳ أعمار ديون العملاء (FIFO) — من الأقدم</b>
                <div className="row" style={{ margin: '8px 0', flexWrap: 'wrap' }}>
                  <span className="badge ok">٠–٣٠ يوم: {money(aging.buckets.d30)}</span>
                  <span className="badge gold">٣١–٦٠: {money(aging.buckets.d60)}</span>
                  <span className="badge warn">٦١–٩٠: {money(aging.buckets.d90)}</span>
                  <span className="badge red">+٩٠: {money(aging.buckets.d90p)}</span>
                  <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>{aging.diff === 0 ? '✅ مطابقة لإجمالي أرصدة العملاء' : `⚠️ فرق تسوية عن الأرصدة: ${money(Math.abs(aging.diff))}`}</span>
                </div>
                <div className="tbl-wrap" style={{ maxHeight: 240, overflowY: 'auto' }}>
                  <table>
                    <thead><tr><th>العميل</th><th>الدين المتبقي</th><th>أقدم فاتورة</th><th>العمر</th><th>الشريحة</th></tr></thead>
                    <tbody>
                      {aging.rows.slice(0, 15).map((r) => (
                        <tr key={r.customerId}>
                          <td><b>{r.name}</b></td><td>{money(r.remaining)}</td>
                          <td style={{ fontSize: 12.5 }}>{r.oldestInv} · {r.oldestDate}</td>
                          <td>{num(r.ageDays, 0)} يوم</td>
                          <td><span className={`badge ${r.bucket === 'd30' ? 'ok' : r.bucket === 'd60' ? 'gold' : r.bucket === 'd90' ? 'warn' : 'red'}`}>{r.bucket === 'd30' ? '٠–٣٠' : r.bucket === 'd60' ? '٣١–٦٠' : r.bucket === 'd90' ? '٦١–٩٠' : '+٩٠ يوم'}</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
<div className="tbl-wrap"><table>
            <thead><tr><th>العميل</th><th>الموبايل</th><th>الرصيد الآجل (عليه)</th><th>حد الائتمان</th><th>النقاط ⭐</th><th>إجمالي مشترياته</th><th>آخر شراء</th><th>إجراءات</th></tr></thead>
            <tbody>
              {f(db.customers).map((c) => (
                <tr key={c.id} style={c.active === false ? { opacity: .55 } : undefined}>
                  <td><b>{c.name}</b>{c.notes && <><br /><span style={{ fontSize: 12, color: 'var(--muted)' }}>{c.notes}</span></>}<br /><span style={{ fontSize: 12, color: 'var(--muted)' }}>{c.address}</span></td>
                  <td dir="ltr" style={{ textAlign: 'right' }}>{maskPhone(c.phone || '—', db.settings.maskPhones)}</td>
                  <td>{c.balance > 0 ? <span className="badge red">{money(c.balance)}</span> : <span className="badge ok">خالص ✓</span>}</td>
                  <td>{c.creditLimit > 0 ? money(c.creditLimit) : 'بدون حد'}</td>
                  <td><span className="badge gold">⭐ {num(c.points, 0)}</span></td>
                  <td>{money(c.lifetime || 0)}</td>
                  <td>{c.lastPurchase ? fmtDate(c.lastPurchase) : '—'}</td>
                  <td>
                    <div className="row" style={{ gap: 5, flexWrap: 'wrap' }}>
                      <button type="button" className="btn ghost sm" onClick={() => setStatement({ kind: 'customer', party: c })}>📑 كشف حساب</button>
                      {waLinkForPhone(c.phone) && (
                        <a className="btn ghost sm" style={{ textDecoration: 'none' }} target="_blank" rel="noreferrer"
                          href={waLinkForPhone(c.phone, c.balance > 0 ? `مرحباً ${c.name}، معاك ${db.settings.storeName || 'جنة ماركت'} — تذكير ودي بأن عليك رصيد آجل بقيمة ${money(c.balance)}. شكراً لتعاملك معنا 🌿` : `مرحباً ${c.name}، معاك ${db.settings.storeName || 'جنة ماركت'} — شكراً لتعاملك معنا 🌿`)}
                          title="مراسلة واتساب" aria-label={`واتساب ${c.name}`}>💬</a>
                      )}
                      {c.balance > 0 && <button type="button" className="btn sm" onClick={() => { setPayFor({ kind: 'customer', party: c }); setPayAmt(String(c.balance)); }}>💰 دفعة</button>}
                      <button type="button" className="btn ghost sm" aria-label="تعديل العميل" onClick={() => setCustForm({ ...c })}>✏️</button>
                      <ConfirmButton label="🗑" className="btn danger sm" title={`حذف العميل «${c.name}»؟`} text={c.balance > 0 ? `تنبيه: عليه رصيد آجل ${money(c.balance)}.` : 'سيُحذف العميل نهائياً.'} onConfirm={() => { if (c.balance > 0) return notify('لا يمكن حذف عميل عليه رصيد آجل — سجّل دفعة السداد أولاً', 'err'); mutate((d) => { d.customers = d.customers.filter((x) => x.id !== c.id); }); notify('تم حذف العميل'); }} />
                    </div>
                  </td>
                </tr>
              ))}
              {f(db.customers).length === 0 && <tr><td colSpan={8}><Empty icon="👥" text="لا عملاء بعد — أضف أول عميل" /></td></tr>}
            </tbody>
          </table></div>
          <h3 style={{ margin: '18px 0 4px' }}>🎯 شرائح العملاء العلمية (RFM) — الحداثة × التكرار × القيمة</h3>
          <p style={{ fontSize: 13, color: 'var(--muted)', marginTop: 0, lineHeight: 1.9 }}>
            درجات رتبية من ١ إلى ٥ لكل بُعد تُحتسب من توزيع عملائك أنفسهم، ثم تُصنّف الشريحة مع إجراء تسويقي مقترح.
            «في خطر» تعني: كانوا أوفياء ثم ابتعدوا — استرجعهم الآن قبل أن ينسوك. «أبطال» يستحقون المكافأة لا الخصومات العشوائية.
          </p>
          <div className="row" style={{ marginBottom: 10 }}>
            {Object.entries(RFM_SEGMENTS).map(([k, v]) => (
              <span key={k} className={`badge ${segBadge[k] || 'grey'}`}>{v.label}: {num(rfm.counts[k] || 0, 0)}</span>
            ))}
          </div>
          {rfm.rows.length === 0 ? <Empty icon="🎯" text="لا مبيعات مسجلة لعملاء بعد — ستظهر الشرائح فور تسجيل مبيعات موثقة بعملاء" /> : (
            <div className="tbl-wrap" style={{ maxHeight: 380, overflowY: 'auto' }}>
              <table>
                <thead><tr><th>العميل</th><th>الشريحة</th><th>RFM</th><th>آخر شراء</th><th>مرات</th><th>إجمالي المُشترى</th><th>الإجراء المقترح</th></tr></thead>
                <tbody>
                  {rfm.rows.slice(0, 60).map((r) => (
                    <tr key={r.id}>
                      <td><b>{r.name}</b></td>
                      <td><span className={`badge ${segBadge[r.segment] || 'grey'}`}>{RFM_SEGMENTS[r.segment]?.label}</span></td>
                      <td dir="ltr" style={{ textAlign: 'right' }}>{r.R}{r.F}{r.M}</td>
                      <td>{r.last ? fmtDate(r.last) : '—'} <span style={{ color: 'var(--muted)', fontSize: 12 }}>({num(r.recencyDays, 0)} يوم)</span></td>
                      <td>{num(r.freq, 0)}</td>
                      <td>{money(r.monetary)}</td>
                      <td style={{ fontSize: 12.5 }}>{RFM_SEGMENTS[r.segment]?.action}
                        {r.segment === 'atRisk' && r.phone ? <> {' '}<a className="btn ghost sm" style={{ textDecoration: 'none' }} target="_blank" rel="noreferrer" href={waLinkForPhone(r.phone, `مرحباً ${r.name}، وحشتنا في ${db.settings.storeName || 'جنة ماركت'} 🌿 ليك عندنا عرض خاص لأحلى العملاء — نورنا قريباً!`)}>💬 استرجاع بواتساب</a></> : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <h3 style={{ margin: '18px 0 4px' }}>🚨 مخاطر تسرب العملاء (Churn) + الولاء بالأرقام</h3>
          <p style={{ fontSize: 13, color: 'var(--muted)', marginTop: 0, lineHeight: 1.9 }}>
            نقارن أيام «آخر شراء» بالفاصل المعتاد بين مشتريات كل عميل: من تجاوز ضعفي فاصلته المعتاد فهو غالباً غادر دون إخبارك — استرجعه برسالة قبل أن يعتاد منافسك.
          </p>
          <div className="grid g4 stagger" style={{ marginBottom: 12 }}>
            <div className="stat riseIn"><div className="lbl">عملاء لديهم نقاط</div><div className="val">{num(loyalty.members, 0)}</div><div className="hint">من {num(loyalty.customers, 0)} عميل مسجل</div></div>
            <div className="stat gold riseIn"><div className="lbl">نقاط قائمة لم تُستبدل</div><div className="val">{num(loyalty.outstandingPoints, 0)}</div><div className="hint">التزام مستقبلي على المتجر</div></div>
            <div className="stat riseIn"><div className="lbl">قيمة الالتزام بالنقاط</div><div className="val">{money(loyalty.liabilityValue)}</div><div className="hint">النقاط × قيمة النقطة بالإعدادات</div></div>
            <div className="stat riseIn"><div className="lbl">معدل استبدال النقاط</div><div className="val">{loyalty.redemptionRate == null ? '—' : `${num(loyalty.redemptionRate, 1)}٪`}</div><div className="hint">المُستبدل ÷ المُكتسب تاريخياً</div></div>
          </div>
          {churnThreats.length === 0 ? <Empty icon="💚" text="لا مؤشرات تسرب حالياً — عملاؤك في مواعيدهم المعتادة" /> : (
            <div className="tbl-wrap" style={{ maxHeight: 340, overflowY: 'auto' }}>
              <table>
                <thead><tr><th>العميل</th><th>الخطر</th><th>آخر شراء</th><th>فاصل معتاد</th><th>مشتريات</th><th>الإجراء</th></tr></thead>
                <tbody>
                  {churnThreats.slice(0, 15).map((c, i) => (
                    <tr key={c.id} style={{ animation: `riseIn .4s var(--ease-out) ${0.03 * i}s backwards` }}>
                      <td><b>{c.name}</b></td>
                      <td><span className={`badge ${CHURN_LEVELS[c.level]?.cls || 'grey'}`}>{CHURN_LEVELS[c.level]?.label}{c.ratio != null ? ` ×${num(c.ratio, 1)}` : ''}</span></td>
                      <td>منذ {num(c.recencyDays, 0)} يوم</td>
                      <td>{c.avgInterval == null ? 'شراء واحد' : `كل ${num(c.avgInterval, 1)} يوم`}</td>
                      <td>{num(c.purchases, 0)}</td>
                      <td>{(c.level === 'gone' || c.level === 'threat') && c.phone ? <a className="btn ghost sm" style={{ textDecoration: 'none' }} target="_blank" rel="noreferrer" href={waLinkForPhone(c.phone, `مرحباً ${c.name}، وحشتنا في ${db.settings.storeName || 'جنة ماركت'} 🌿 ليك عندنا عرض خاص لأحلى العملاء — نورنا قريباً!`)}>💬 استرجاع بواتساب</a> : <span style={{ color: 'var(--muted)', fontSize: 12 }}>مراقبة</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <>
        <div className="card">
          <div className="spread" style={{ marginBottom: 12 }}>
            <h3 style={{ margin: 0 }}>الموردون — مستحقات وكشف حساب</h3>
            <button type="button" className="btn sm" onClick={() => setSupForm({ name: '', company: '', phone: '', email: '', address: '', balance: 0, active: true })}>➕ مورد جديد</button>
          </div>
          <div className="tbl-wrap"><table>
            <thead><tr><th>المورد</th><th>الاتصال</th><th>إجمالي مشترياتنا منه</th><th>المستحق له (علينا)</th><th>إجراءات</th></tr></thead>
            <tbody>
              {f(db.suppliers).map((sp) => {
                const totalBuy = db.purchases.filter((p) => p.supplierId === sp.id).reduce((a, p) => a + p.total, 0);
                return (
                  <tr key={sp.id} style={sp.active === false ? { opacity: .55 } : undefined}>
                    <td><b>{sp.name}</b><br /><span style={{ fontSize: 12, color: 'var(--muted)' }}>{sp.company}</span></td>
                    <td><span dir="ltr">{sp.phone}</span><br /><span style={{ fontSize: 12, color: 'var(--muted)' }}>{sp.address}</span></td>
                    <td>{money(totalBuy)}</td>
                    <td>{sp.balance > 0 ? <span className="badge warn">{money(sp.balance)}</span> : <span className="badge ok">خالص ✓</span>}</td>
                    <td>
                      <div className="row" style={{ gap: 5, flexWrap: 'wrap' }}>
                        <button type="button" className="btn ghost sm" onClick={() => setStatement({ kind: 'supplier', party: sp })}>📑 كشف حساب</button>
                        {waLinkForPhone(sp.phone) && (
                          <a className="btn ghost sm" style={{ textDecoration: 'none' }} target="_blank" rel="noreferrer"
                            href={waLinkForPhone(sp.phone, sp.balance > 0 ? `مرحباً ${sp.name}، معاك ${db.settings.storeName || 'جنة ماركت'} — لكم عندنا مستحقات بقيمة ${money(sp.balance)}. شكراً لتعاملكم معنا 🌿` : `مرحباً ${sp.name}، معاك ${db.settings.storeName || 'جنة ماركت'} — شكراً لتعاملكم معنا 🌿`)}
                            title="مراسلة واتساب" aria-label={`واتساب ${sp.name}`}>💬</a>
                        )}
                        {sp.balance > 0 && <button type="button" className="btn gold sm" onClick={() => { setPayFor({ kind: 'supplier', party: sp }); setPayAmt(String(sp.balance)); }}>💸 سداد</button>}
                        <button type="button" className="btn ghost sm" aria-label="تعديل المورد" onClick={() => setSupForm({ ...sp })}>✏️</button>
                        <ConfirmButton label="🗑" className="btn danger sm" title={`حذف المورد «${sp.name}»؟`} onConfirm={() => { if (sp.balance > 0 || db.purchases.some((p) => p.supplierId === sp.id && p.status === 'مستلم' && p.paid < p.total)) return notify('لا يمكن حذف مورد له مستحقات — سدّد أرصدته أولاً', 'err'); mutate((d) => { d.suppliers = d.suppliers.filter((x) => x.id !== sp.id); }); notify('تم حذف المورد'); }} />
                      </div>
                    </td>
                  </tr>
                );
              })}
              {f(db.suppliers).length === 0 && <tr><td colSpan={5}><Empty icon="🚚" text="لا موردين بعد" /></td></tr>}
            </tbody>
          </table></div>
        </div>

        <div className="card" style={{ marginTop: 16 }}>
          <h3 style={{ marginTop: 0 }}>🏆 بطاقة أداء الموردين (Scorecard)</h3>
          <p style={{ color: 'var(--muted)', fontSize: 13, lineHeight: 1.9, marginTop: 0 }}>
            درجة مركبة من بيانات الاستلام الفعلية: التسليم في الوقت ٣٥٪ (استلام خلال زمن التوريد المخطط {num(Number(db.settings.leadDays) || 3, 0)} أيام) + الامتلاء ٣٥٪ (المستلم ÷ المطلوب) + انتظام المهلة ٣٠٪. التصنيف: <b>A</b> ممتاز (٨٥+) · <b>B</b> جيد (٧٠+) · <b>C</b> مقبول (٥٥+) · <b>D</b> يحتاج مراجعة. راجِع المورد C/D فصلياً بخطة تحسين موثقة بدل الإحساس.
          </p>
          {supScores.length === 0 ? (
            <Empty icon="🚚" text="لا مشتريات مسجلة بعد — ستظهر بطاقات الأداء مع أول الاستلامات" />
          ) : (
            <div className="tbl-wrap"><table>
              <thead><tr><th>المورد</th><th>أوامر / مستلمة</th><th>مشترياتنا منه</th><th>في الوقت</th><th>الامتلاء</th><th>متوسط المهلة</th><th>سدادنا له</th><th>الدرجة</th></tr></thead>
              <tbody>
                {supScores.map((r) => (
                  <tr key={r.supplierId}>
                    <td><b>{r.name}</b></td>
                    <td>{num(r.orders, 0)} / {num(r.received, 0)}</td>
                    <td>{money(r.spend)}</td>
                    <td>{r.onTimePct == null ? '—' : <span className={`badge ${r.onTimePct >= 95 ? 'ok' : r.onTimePct >= 80 ? 'gold' : 'red'}`}>{num(r.onTimePct, 1)}٪</span>}</td>
                    <td>{r.fillPct == null ? '—' : <span className={`badge ${r.fillPct >= 98 ? 'ok' : r.fillPct >= 90 ? 'gold' : 'red'}`}>{num(r.fillPct, 1)}٪</span>}</td>
                    <td>{r.avgLead == null ? '—' : `${num(r.avgLead, 1)} يوم`}</td>
                    <td>{r.avgPayDays == null ? '—' : `${num(r.avgPayDays, 0)} يوم`}</td>
                    <td>{r.score == null ? <span className="badge grey">غير مقيّم</span> : <span className={`badge ${r.grade === 'A' ? 'ok' : r.grade === 'B' ? 'gold' : r.grade === 'C' ? 'warn' : 'red'}`}>{r.grade} · {num(r.score, 0)}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}
        </div>
        </>
      )}

      {custForm && (
        <Modal title={custForm.id ? 'تعديل عميل' : '➕ عميل جديد'} onClose={() => setCustForm(null)}>
          <SmartEntry
            hint="مثال: محمد علي 01012345678 — عنوان مدينة نصر — رصيد 500 — حد الائتمان 2000"
            placeholder="اكتب اسم العميل ورقمه في جملة واحدة..."
            scanLabel="📷 امسح QR العميل"
            onScan={() => setScanKind('customer')}
            onApply={(txt) => {
              const p = parseSmartPerson(txt);
              setCustForm((cf) => ({ ...cf, ...(p.name ? { name: p.name } : {}), ...(p.phone ? { phone: p.phone } : {}), ...(p.address ? { address: p.address } : {}), ...(p.balance != null ? { balance: p.balance } : {}), ...(p.creditLimit != null ? { creditLimit: p.creditLimit } : {}) }));
              notify((p.name || p.phone) ? 'تمت تعبئة بيانات العميل ✨ راجع ثم احفظ' : 'لم أتعرف على الاسم أو الرقم — جرّب: الاسم 01012345678', (p.name || p.phone) ? 'ok' : 'err');
            }}
          />
          <div className="form-grid">
            <Field label="الاسم *"><input className="input" value={custForm.name} onChange={(e) => setCustForm({ ...custForm, name: e.target.value })} /></Field>
            <Field label="نوع العميل (التسعير التلقائي)"><select className="select" value={custForm.type === 'جملة' ? 'جملة' : 'تجزئة'} onChange={(e) => setCustForm({ ...custForm, type: e.target.value })}><option value="تجزئة">تجزئة — سعر الرف</option><option value="جملة">جملة — سعر الجملة بالصنف</option></select></Field>
            <Field label="الموبايل"><input className="input" value={custForm.phone} onChange={(e) => setCustForm({ ...custForm, phone: e.target.value })} /></Field>
            <Field label="العنوان"><input className="input" value={custForm.address} onChange={(e) => setCustForm({ ...custForm, address: e.target.value })} /></Field>
            <Field label="رصيد آجل مستحق عليه (ج.م)"><input className="input" type="number" value={custForm.balance} onChange={(e) => setCustForm({ ...custForm, balance: e.target.value })} /></Field>
            <Field label="حد الائتمان الأقصى (0 = بدون حد)"><input className="input" type="number" value={custForm.creditLimit} onChange={(e) => setCustForm({ ...custForm, creditLimit: e.target.value })} /></Field>
            <Field label="نقاط الولاء الحالية"><input className="input" type="number" value={custForm.points} onChange={(e) => setCustForm({ ...custForm, points: e.target.value })} /></Field>
            <Field label="الحالة"><select className="select" value={custForm.active === false ? '0' : '1'} onChange={(e) => setCustForm({ ...custForm, active: e.target.value === '1' })}><option value="1">مفعّل</option><option value="0">غير مفعّل</option></select></Field>
            <Field label="ملاحظات"><input className="input" value={custForm.notes || ''} onChange={(e) => setCustForm({ ...custForm, notes: e.target.value })} /></Field>
          </div>
          {dupCust && <div className="alertbox warn">⚠️ «{dupCust.name}» مسجل أصلاً{dupCust.phone ? ` بالموبايل ${dupCust.phone}` : ''} — الحفظ سيُمنع منعاً للتكرار، عدّله من القائمة</div>}
          <button type="button" className="btn block" onClick={saveCustomer}>💾 حفظ العميل</button>
        </Modal>
      )}

      {supForm && (
        <Modal title={supForm.id ? 'تعديل مورد' : '➕ مورد جديد'} onClose={() => setSupForm(null)}>
          <SmartEntry
            hint="مثال: شركة النيل 01012345678 — أو امسح QR المورد (vCard)"
            placeholder="اكتب اسم المورد ورقمه في جملة واحدة..."
            scanLabel="📷 امسح QR المورد"
            onScan={() => setScanKind('supplier')}
            onApply={(txt) => {
              const p = parseSmartPerson(txt);
              setSupForm((sf) => ({ ...sf, ...(p.name ? { name: p.name } : {}), ...(p.phone ? { phone: p.phone } : {}), ...(p.address ? { address: p.address } : {}), ...(p.email ? { email: p.email } : {}), ...(p.balance != null ? { balance: p.balance } : {}) }));
              notify((p.name || p.phone) ? 'تمت تعبئة بيانات المورد ✨ راجع ثم احفظ' : 'لم أتعرف على الاسم أو الرقم — جرّب: الاسم 01012345678', (p.name || p.phone) ? 'ok' : 'err');
            }}
          />
          <div className="form-grid">
            <Field label="الاسم التجاري *"><input className="input" value={supForm.name} onChange={(e) => setSupForm({ ...supForm, name: e.target.value })} /></Field>
            <Field label="الشركة"><input className="input" value={supForm.company} onChange={(e) => setSupForm({ ...supForm, company: e.target.value })} /></Field>
            <Field label="الموبايل"><input className="input" value={supForm.phone} onChange={(e) => setSupForm({ ...supForm, phone: e.target.value })} /></Field>
            <Field label="الإيميل"><input className="input" value={supForm.email} onChange={(e) => setSupForm({ ...supForm, email: e.target.value })} /></Field>
            <Field label="العنوان"><input className="input" value={supForm.address} onChange={(e) => setSupForm({ ...supForm, address: e.target.value })} /></Field>
            <Field label="المستحق له حالياً (علينا)"><input className="input" type="number" value={supForm.balance} onChange={(e) => setSupForm({ ...supForm, balance: e.target.value })} /></Field>
            <Field label="الحالة"><select className="select" value={supForm.active === false ? '0' : '1'} onChange={(e) => setSupForm({ ...supForm, active: e.target.value === '1' })}><option value="1">مفعّل</option><option value="0">غير مفعّل</option></select></Field>
          </div>
          {dupSup && <div className="alertbox warn">⚠️ «{dupSup.name}» مسجل أصلاً{dupSup.phone ? ` بالموبايل ${dupSup.phone}` : ''} — الحفظ سيُمنع منعاً للتكرار، عدّله من القائمة</div>}
          <button type="button" className="btn block" onClick={saveSupplier}>💾 حفظ المورد</button>
        </Modal>
      )}

{scanKind && (
        <CameraScanModal title="📷 مسح QR جهة الاتصال" sub="وجّه الكاميرا نحو QR العميل/المورد — سيتم ملء الاسم والموبايل تلقائياً" onClose={() => setScanKind(null)} onCode={handlePersonScan} />
      )}
      {payFor && (
        <Modal title={payFor.kind === 'customer' ? `💰 دفعة من ${payFor.party.name}` : `💸 سداد ${payFor.party.name}`} sub={payFor.kind === 'customer' ? `الرصيد المستحق عليه: ${money(payFor.party.balance)} — ستُضاف للخزنة` : `المستحق له: ${money(payFor.party.balance)} — ستُخصم من الخزنة`} onClose={() => setPayFor(null)}>
          <Field label="المبلغ (ج.م)"><input className="input" type="number" value={payAmt} onChange={(e) => setPayAmt(e.target.value)} autoFocus /></Field>
          <button type="button" className="btn block" onClick={payParty}>✅ تأكيد العملية</button>
        </Modal>
      )}

      {statement && (
        <Modal title={`📑 كشف حساب — ${statement.party.name}`} sub={statement.kind === 'customer' ? `الرصيد الحالي المستحق عليه: ${money(statement.party.balance)}` : `المستحق له حالياً: ${money(statement.party.balance)}`} onClose={() => setStatement(null)} wide>
          <h3 style={{ fontSize: 15 }}>العمليات</h3>
          <div className="tbl-wrap" style={{ maxHeight: 320, overflowY: 'auto' }}>
            <table>
              <thead><tr><th>التاريخ</th><th>البيان</th><th>مدين</th><th>دائن</th><th>الطريقة / الحالة</th></tr></thead>
              <tbody>
                {currentStmtRows.map((x, i) => (
                  <tr key={i}>
                    <td>{fmtDateTime(x.date)}</td>
                    <td>{x.label}</td>
                    <td>{x.debit}</td>
                    <td>{x.credit}</td>
                    <td>{x.meta}</td>
                  </tr>
                ))}
                {currentStmtRows.length === 0 && <tr><td colSpan={5}><Empty text="لا عمليات مسجلة بعد" /></td></tr>}
              </tbody>
            </table>
          </div>
          <div className="alertbox ok" style={{ marginTop: 12 }}>الرصيد الحالي: <b>{money(statement.party.balance || 0)}</b> {statement.kind === 'customer' ? 'مستحق على العميل' : 'مستحق للمورد'}</div>
          <div className="row">
            {waLinkForPhone(statement.party.phone, stmtWaText) && (
              <a className="btn gold" style={{ textDecoration: 'none' }} target="_blank" rel="noreferrer" href={waLinkForPhone(statement.party.phone, stmtWaText)}>💬 إرسال كشف الحساب واتساب</a>
            )}
            <button type="button" className="btn ghost" onClick={() => setStatement(null)}>إغلاق</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
