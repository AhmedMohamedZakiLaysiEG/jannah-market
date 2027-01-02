import { useEffect, useMemo, useState } from 'react';
import { money, num, uid, todayStr, fmtDate, dayStrOf, maskPhone } from '../lib/utils.js';
import { Modal, Empty, Field, ConfirmButton, Stat, SmartEntry } from '../components/ui.jsx';
import { parseSmartEmployee } from '../lib/smart.js';
import { cashierKpis, posExceptions, labourProductivity } from '../lib/science.js';
import { hashSecret, needsUpgrade, isLegacyHash, isV2Secret } from '../lib/crypto.js';

const ROLES = ['مدير', 'كاشير', 'أمين مخزن', 'محاسب', 'عامل توصيل', 'بائع'];

export default function Employees({ db, mutate, notify, printDoc }) {
  const [form, setForm] = useState(null);
  const att = db.attendance || {};
  const [shiftEmp, setShiftEmp] = useState(() => db.employees.find((e) => e.role === 'كاشير')?.id || '');
  const [shiftDate, setShiftDate] = useState(todayStr());

  const setAttendance = (empId, val) => {
    const today = todayStr();
    mutate((d) => {
      d.attendance = d.attendance || {};
      d.attendance[today] = { ...(d.attendance[today] || {}), [empId]: val };
    });
    notify(val === 'حاضر' ? 'تم تسجيل الحضور ✅' : `تم تسجيل: ${val}`);
  };

  useEffect(() => {
    if (shiftEmp && !db.employees.some((e) => e.id === shiftEmp)) setShiftEmp(db.employees[0]?.id || '');
  }, [db.employees]);

  const todayAtt = att[todayStr()] || {};

  const shiftReport = useMemo(() => {
    const mine = db.sales.filter((s) => s.cashierId === shiftEmp && dayStrOf(s.date) === shiftDate && s.type === 'sale');
    const rets = db.sales.filter((s) => s.cashierId === shiftEmp && dayStrOf(s.date) === shiftDate && s.type === 'return');
    const byPay = {};
    [...mine, ...rets].forEach((s) => { byPay[s.payment] = (byPay[s.payment] || 0) + (s.type === 'return' ? -s.total : s.total); });
    return { mine, rets, byPay, total: mine.reduce((a, s) => a + s.total, 0) - rets.reduce((a, s) => a + s.total, 0) };
  }, [db.sales, shiftEmp, shiftDate]);
  const ckKpis = useMemo(() => cashierKpis(db), [db]);
  const commissions = useMemo(() => ckKpis.map((k) => {
    const e = db.employees.find((x) => x.id === k.cashierId);
    const pct = Math.min(100, Math.max(0, Number(e?.commissionPct) || 0));
    return { employeeId: k.cashierId, name: e?.name || k.cashierName, profit: k.profit, pct, due: Math.round((k.profit * pct / 100) * 100) / 100 };
  }).filter((c) => c.pct > 0), [ckKpis, db.employees]);
  const exc = useMemo(() => posExceptions(db, 30), [db]);
  const labour = useMemo(() => labourProductivity(db, 30), [db]);
  const labourMap = useMemo(() => new Map(labour.map((l) => [l.employeeId, l])), [labour]);

  const printShift = () => {
    const emp = db.employees.find((e) => e.id === shiftEmp);
    printDoc('report', {
      title: `تقرير إقفال الوردية — ${emp?.name || ''} — ${fmtDate(shiftDate)}`,
      headers: ['البند', 'العدد', 'القيمة'],
      rows: [
        ['فواتير بيع', shiftReport.mine.length, money(shiftReport.mine.reduce((a, s) => a + s.total, 0))],
        ['مرتجعات', shiftReport.rets.length, money(shiftReport.rets.reduce((a, s) => a + s.total, 0))],
        ...Object.entries(shiftReport.byPay).map(([k, v]) => [`صافي مدفوعات ${k}`, '', money(v)]),
        ['صافي مبيعات الوردية', '', money(shiftReport.total)],
        ['النقدي المتوقع بالدرج', '', money(shiftReport.byPay['نقدي'] || 0)],
      ],
    });
  };

  const save = () => {
    if (!form.name.trim()) return notify('اكتب اسم الموظف', 'err');
    if (form.pin && form.pin.length < 6) return notify('رقم الموظف السري الجديد يجب أن يكون ٦ أحرف/أرقام على الأقل (سياسة أمان 2.63)', 'err');
    const existingEmp = form.id ? db.employees.find((x) => x.id === form.id) : null;
    const existingPin = existingEmp?.pin || '';
    // ترحيل فوري حيث أمكن: النص التراثي معروف فيُهشَّر بقوة الآن؛ الهاش القديم
    // 16-hex لا يمكن ترقيته دون معرفة الرقم (يُرقّى عند دخول الموظف التالي).
    const keptPin = !existingPin ? '' : (!needsUpgrade(existingPin) ? existingPin : (isLegacyHash(existingPin) ? existingPin : hashSecret(existingPin)));
    const payload = { ...form, salary: parseFloat(form.salary) || 0, commissionPct: Math.min(100, Math.max(0, parseFloat(form.commissionPct) || 0)), pin: form.pin ? hashSecret(form.pin) : keptPin };
    if (form.id) mutate((d) => { const e = d.employees.find((x) => x.id === form.id); if (e) Object.assign(e, payload); });
    else mutate((d) => d.employees.push({ ...payload, id: uid('emp') }));
    notify('تم حفظ الموظف ✅'); setForm(null);
  };

  const payroll = db.employees.filter((e) => e.active !== false).reduce((a, e) => a + (e.salary || 0), 0);

  return (
    <div>
      <div className="grid g3 stagger" style={{ marginBottom: 16 }}>
        <Stat label="إجمالي الموظفين" value={num(db.employees.length, 0)} hint={`النشطون: ${db.employees.filter((e) => e.active !== false).length}`} icon="👔" cls="riseIn" />
        <Stat label="إجمالي الرواتب الشهرية" value={money(payroll)} hint="لكل الموظفين النشطين" icon="💸" cls="gold riseIn" />
        <Stat label="حاضرون اليوم" value={num(Object.values(todayAtt).filter((v) => v === 'حاضر').length, 0)} hint="من شاشة الحضور بالأسفل" icon="✅" cls="blue riseIn" />
      </div>

      <div className="card">
        <div className="spread" style={{ marginBottom: 12 }}>
          <h3 style={{ margin: 0 }}>👔 الموظفون والصلاحيات</h3>
          <button type="button" className="btn sm" onClick={() => setForm({ name: '', role: 'كاشير', phone: '', salary: '', commissionPct: '', shift: 'صباحي', pin: '', hireDate: todayStr(), active: true })}>➕ موظف جديد</button>
        </div>
        <div className="tbl-wrap"><table>
          <thead><tr><th>الموظف</th><th>الدور</th><th>الوردية</th><th>الموبايل</th><th>الراتب الشهري</th><th>تاريخ التعيين</th><th>الحالة</th><th>إجراءات</th></tr></thead>
          <tbody>
            {db.employees.map((e, i) => (
              <tr key={e.id} style={{ animation: i < 16 ? `riseIn .4s var(--ease-out) ${0.03 * i}s backwards` : undefined, ...(e.active === false ? { opacity: .55 } : {}) }}>
                <td><b>{e.name}</b><div style={{ marginTop: 3 }}>{!e.pin
                  ? <span className="badge red" title="هذا الموظف بلا PIN — لا يستطيع الدخول بقفل التطبيق، وعيّن له رقماً من تعديل بياناته">بدون PIN ⚠️</span>
                  : isV2Secret(e.pin)
                    ? <span className="badge ok" title="PIN مخزّن بتجزئة قوية مملّحة v2 (SHA-256 ×٢٠٬٠٠٠)">PIN قوي v2 🔐</span>
                    : isLegacyHash(e.pin)
                      ? <span className="badge warn" title="هاش تراثي — سيُرقّى تلقائياً إلى v2 عند دخول الموظف التالي">PIN تراثي — سيُرقّى عند الدخول</span>
                      : <span className="badge warn" title="PIN مخزّن كنص تراثي — افتح تعديل الموظف واحفظه لترقيته فوراً إلى تجزئة قوية">PIN نصي تراثي ⚠️</span>}</div></td><td><span className="badge">{e.role}</span></td><td>{e.shift}</td>
                <td dir="ltr" style={{ textAlign: 'right' }}>{maskPhone(e.phone || '—', db.settings.maskPhones)}</td><td>{money(e.salary || 0)}</td><td>{e.hireDate ? fmtDate(e.hireDate) : '—'}</td>
                <td><span className={`badge ${e.active === false ? 'grey' : 'ok'}`}>{e.active === false ? 'غير نشط' : 'نشط'}</span></td>
                <td>
                  <div className="row" style={{ gap: 5, flexWrap: 'nowrap' }}>
                    <button type="button" className="btn ghost sm" aria-label="تعديل الموظف" onClick={() => setForm({ ...e, pin: '' })}>✏️</button>
                    <button type="button" className="btn ghost sm" onClick={() => { mutate((d) => { const x = d.employees.find((y) => y.id === e.id); if (x) x.active = x.active === false ? true : false; }); notify(e.active === false ? 'تم تفعيل الموظف' : 'تم إيقاف الموظف'); }}>{e.active === false ? 'تفعيل' : 'إيقاف'}</button>
                    <ConfirmButton label="🗑" className="btn danger sm" title={`حذف الموظف «${e.name}»؟`} onConfirm={() => { mutate((d) => { d.employees = d.employees.filter((x) => x.id !== e.id); }); notify('تم حذف الموظف'); }} />
                  </div>
                </td>
              </tr>
            ))}
            {db.employees.length === 0 && <tr><td colSpan={8}><Empty icon="👔" text="لا موظفين — أضف أول موظف" /></td></tr>}
          </tbody>
        </table></div>
        <div className="alertbox ok" style={{ marginTop: 10 }}>👔 الأدوار هنا لتنظيم الورديات والتقارير (الكاشير يظهر في إقفال الوردية، أمين المخزن في المشتريات...). ملحوظة: فعّل «قفل التطبيق برقم سري» من الإعدادات لمنع العبث العابر بالشاشات — وتبقى الأدوار هنا لتنظيم الورديات وتقارير الكاشيرات وربط المبيعات بموظفها.</div>
      </div>

      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(330px,1fr))' }}>
        <div className="card" style={{ marginBottom: 0 }}>
          <h3>🗓️ حضور اليوم — {fmtDate(todayStr())}</h3>
          {db.employees.filter((e) => e.active !== false).map((e) => (
            <div key={e.id} className="spread" style={{ padding: '8px 0', borderBottom: '1px dashed var(--line)' }}>
              <b style={{ fontSize: 14 }}>{e.name} <span className="badge grey">{e.role}</span></b>
              <div className="chips">
                {['حاضر', 'غياب', 'إجازة'].map((v) => <button key={v} style={{ padding: '5px 12px', fontSize: 12.5, borderRadius: 99, border: '1.5px solid var(--line)', background: todayAtt[e.id] === v ? (v === 'حاضر' ? 'var(--green)' : v === 'غياب' ? 'var(--danger)' : 'var(--warn)') : 'var(--card)', color: todayAtt[e.id] === v ? '#fff' : 'var(--ink)', fontWeight: 700, cursor: 'pointer' }} onClick={() => setAttendance(e.id, v)}>{v}</button>)}
              </div>
            </div>
          ))}
        </div>

        <div className="card" style={{ marginBottom: 0 }}>
          <h3>📊 أداء الكاشيرات المقارن (كل الفترة)</h3>
          <p style={{ fontSize: 12.5, color: 'var(--muted)', marginTop: 0 }}>قياس علمي للمسؤولية: مبيعات وربح ومرتجعات ومتوسط فاتورة لكل كاشير — راجع الأنماط المتكررة (مرتجعات عالية أو متوسطات منخفضة باستمرار) لا حدثاً واحداً.</p>
          <div className="tbl-wrap" style={{ maxHeight: 320, overflowY: 'auto' }}>
            <table>
              <thead><tr><th>الكاشير</th><th>فواتير</th><th>مرتجعات</th><th>صافي المبيعات</th><th>الربح التقديري</th><th>متوسط الفاتورة</th><th>ساعات (٣٠ يوم)</th><th>مبيعات/ساعة</th><th>أصناف مباعة</th></tr></thead>
              <tbody>
                {ckKpis.map((k) => (
                  <tr key={k.cashierId || 'none'}>
                    <td><b>{k.cashierName}</b></td><td>{num(k.sales, 0)}</td>
                    <td>{k.returns ? <span className="badge warn">{num(k.returns, 0)}</span> : num(0, 0)}</td>
                    <td>{money(k.net)}</td><td>{money(k.profit)}</td><td>{money(k.avgBasket)}</td><td>{num(labourMap.get(k.cashierId)?.hours ?? 0, 1)}</td><td>{labourMap.get(k.cashierId)?.salesPerHour != null ? money(labourMap.get(k.cashierId).salesPerHour) : '—'}</td><td>{num(k.items, 0)}</td>
                  </tr>
                ))}
                {ckKpis.length === 0 && <tr><td colSpan={9}><Empty text="لا مبيعات بعد" /></td></tr>}
              </tbody>
            </table>
          </div>
        </div>

                  <div className="card">
            <h3 style={{ marginTop: 0 }}>💰 عمولات الموظفين من الربح (آخر ٣٠ يوماً)</h3>
            {commissions.length === 0 ? (
              <p style={{ color: 'var(--muted)', fontSize: 13.5, lineHeight: 1.9, margin: 0 }}>لا عمولات مفعّلة بعد — افتح تعديل أي موظف وضَع «عمولة من الربح ٪» وستظهر مستحقاته هنا تلقائياً كلما باع.</p>
            ) : (
              <div className="tbl-wrap"><table>
                <thead><tr><th>الموظف</th><th>ربحه المحقق</th><th>النسبة</th><th>العمولة المستحقة</th></tr></thead>
                <tbody>
                  {commissions.map((c) => (
                    <tr key={c.employeeId}><td><b>{c.name}</b></td><td>{money(c.profit)}</td><td>{num(c.pct, 1)}٪</td><td><span className="badge gold">{money(c.due)}</span></td></tr>
                  ))}
                  <tr><td colSpan={3}><b>إجمالي المستحق</b></td><td><b>{money(commissions.reduce((a, c) => a + c.due, 0))}</b></td></tr>
                </tbody>
              </table></div>
            )}
          </div>

<div className="card" style={{ marginBottom: 0 }}>
          <h3>🚨 استثناءات الكاشير (EBR) — آخر {num(exc.days, 0)} يوماً</h3>
          <p style={{ fontSize: 12.5, color: 'var(--muted)', marginTop: 0, lineHeight: 1.9 }}>
            المرتجعات والخصومات فوق ٢٠٪ لكل ١٠٠٠ فاتورة — منهجية منع الانكماش العالمية تراجع الأعلى انحرافاً عن زملائه دورياً؛ الاستثناء قرينة للمراجعة لا إدانة.
          </p>
          <div className="tbl-wrap" style={{ maxHeight: 300, overflowY: 'auto' }}>
            <table>
              <thead><tr><th>الكاشير</th><th>فواتير</th><th>مرتجعات</th><th>قيمتها</th><th>خصومات &gt;٢٠٪</th><th>لكل ١٠٠٠ فاتورة</th></tr></thead>
              <tbody>
                {exc.byCashier.map((k) => (
                  <tr key={k.cashierId || 'none'}>
                    <td><b>{k.cashierName}</b></td><td>{num(k.txns, 0)}</td>
                    <td>{k.returns ? <span className="badge warn">{num(k.returns, 0)}</span> : num(0, 0)}</td>
                    <td>{money(k.returnsValue)}</td><td>{num(k.highDiscount, 0)}</td>
                    <td><span className={`badge ${k.excPer1000 >= 120 ? 'red' : k.excPer1000 >= 60 ? 'warn' : 'ok'}`}>{num(k.excPer1000, 0)}</span></td>
                  </tr>
                ))}
                {exc.byCashier.length === 0 && <tr><td colSpan={6}><Empty text="لا عمليات بعد" /></td></tr>}
              </tbody>
            </table>
          </div>
          {exc.flagged.length > 0 && <div style={{ marginTop: 8, fontSize: 12.5, color: 'var(--muted)' }}>أعلى الخصومات الفردية: {exc.flagged.slice(0, 5).map((f) => `${f.number} — ${f.cashierName} (${num(f.discountPct, 1)}٪)`).join(' · ')}</div>}
        </div>

        <div className="card" style={{ marginBottom: 0 }}>
          <h3>🔒 إقفال الوردية (تقرير Z)</h3>
          <div className="form-grid">
            <Field label="الكاشير"><select className="select" value={shiftEmp} onChange={(e) => setShiftEmp(e.target.value)}>{db.employees.map((e) => <option key={e.id} value={e.id}>{e.name} ({e.role})</option>)}</select></Field>
            <Field label="التاريخ"><input className="input" type="date" value={shiftDate} onChange={(e) => setShiftDate(e.target.value)} /></Field>
          </div>
          <div className="totals">
            <div><span>فواتير البيع ({shiftReport.mine.length})</span><span>{money(shiftReport.mine.reduce((a, s) => a + s.total, 0))}</span></div>
            <div><span>مرتجعات ({shiftReport.rets.length})</span><span style={{ color: 'var(--danger)' }}>- {money(shiftReport.rets.reduce((a, s) => a + s.total, 0))}</span></div>
            {Object.entries(shiftReport.byPay).map(([k, v]) => <div key={k}><span>صافي {k}</span><span>{money(v)}</span></div>)}
            <div className="grand"><span>صافي الوردية</span><span>{money(shiftReport.total)}</span></div>
            <div><span>النقدي المتوقع في الدرج</span><b style={{ color: 'var(--green)' }}>{money(shiftReport.byPay['نقدي'] || 0)}</b></div>
          </div>
          <button type="button" className="btn gold block" style={{ marginTop: 12 }} onClick={printShift}>🖨️ طباعة تقرير الوردية Z</button>
        </div>
      </div>

      {form && (
        <Modal title={form.id ? 'تعديل موظف' : '➕ موظف جديد'} onClose={() => setForm(null)}>
          <SmartEntry
            hint="مثال: كريم سامي كاشير راتب 6000 صباحي 01123456789"
            placeholder="اكتب بيانات الموظف في جملة واحدة..."
            onApply={(txt) => {
              const p = parseSmartEmployee(txt);
              setForm((f) => ({ ...f, ...(p.name ? { name: p.name } : {}), ...(p.phone ? { phone: p.phone } : {}), ...(p.salary != null ? { salary: p.salary } : {}), ...(p.role ? { role: p.role } : {}), ...(p.shift ? { shift: p.shift } : {}) }));
              notify((p.name || p.phone) ? 'تمت تعبئة بيانات الموظف ✨ راجع ثم احفظ' : 'لم أتعرف على الاسم أو الرقم — جرّب: الاسم وظيفته راتب 5000', (p.name || p.phone) ? 'ok' : 'err');
            }}
          />
          <div className="form-grid">
            <Field label="الاسم *"><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
            <Field label="الدور / الوظيفة"><select className="select" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>{ROLES.map((r) => <option key={r}>{r}</option>)}</select></Field>
            <Field label="الموبايل"><input className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
            <Field label="الراتب الشهري (ج.م)"><input className="input" type="number" value={form.salary} onChange={(e) => setForm({ ...form, salary: e.target.value })} /></Field>
            <Field label="عمولة من الربح ٪ (اختياري)"><input className="input" type="number" min="0" max="100" step="0.5" value={form.commissionPct ?? ''} onChange={(e) => setForm({ ...form, commissionPct: e.target.value })} placeholder="٠ = بدون عمولة" /></Field>
            <Field label="الوردية"><select className="select" value={form.shift} onChange={(e) => setForm({ ...form, shift: e.target.value })}><option>صباحي</option><option>مسائي</option><option>ليلي</option></select></Field>
            <Field label="تاريخ التعيين"><input className="input" type="date" value={form.hireDate || ''} onChange={(e) => setForm({ ...form, hireDate: e.target.value })} /></Field>
            <Field label="رمز PIN الموظف (اختياري)" hint="يُخزَّن مشفّراً — به يدخل الموظف التطبيق بصلاحيات دوره فقط (الإعدادات ← صلاحيات الأدوار). عند التعديل اتركه فارغاً للإبقاء على الحالي."><input className="input" value={form.pin || ''} onChange={(e) => setForm({ ...form, pin: e.target.value })} placeholder="اختياري" /></Field>
            <Field label="الحالة"><select className="select" value={form.active === false ? '0' : '1'} onChange={(e) => setForm({ ...form, active: e.target.value === '1' })}><option value="1">نشط</option><option value="0">غير نشط</option></select></Field>
          </div>
          <button type="button" className="btn block" onClick={save}>💾 حفظ الموظف</button>
        </Modal>
      )}
    </div>
  );
}
