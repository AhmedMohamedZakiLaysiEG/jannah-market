import { useMemo, useState } from 'react';
import { money, num, uid, fmtDate, fmtDateTime, daysUntil, productAlerts, exportCSV } from '../lib/utils.js';
import { Modal, Empty, Stat, Field } from '../components/ui.jsx';

const REASONS = ['تسوية جرد', 'هالك / تالف', 'كسر', 'انتهاء صلاحية', 'تصحيح إدخال', 'تحويل فرع', 'أخرى'];

export default function Inventory({ db, mutate, notify }) {
  const [tab, setTab] = useState('stock');
  const [q, setQ] = useState('');
  const [shown, setShown] = useState(120);
  const [adjust, setAdjust] = useState(null); 
  const [adjForm, setAdjForm] = useState({ qty: '', reason: 'تسوية جرد' });
  const [counts, setCounts] = useState({}); 
  const [movQ, setMovQ] = useState('');

  const stats = useMemo(() => {
    const act = db.products.filter((p) => p.active !== false);
    return {
      units: db.products.reduce((a, p) => a + p.stock, 0),
      valueCost: db.products.reduce((a, p) => a + p.stock * (p.cost || 0), 0),
      out: act.filter((p) => p.stock <= 0).length,
      low: act.filter((p) => p.stock > 0 && p.stock <= (p.minStock || 5)).length,
      expSoon: act.filter((p) => daysUntil(p.expiry) >= 0 && daysUntil(p.expiry) <= 30).length,
      expired: act.filter((p) => daysUntil(p.expiry) < 0).length,
    };
  }, [db.products]);

  const filtered = db.products.filter((p) => !q || p.name.includes(q) || (p.barcode || '').includes(q));
  const movements = [...db.movements].sort((a, b) => b.date.localeCompare(a.date)).filter((m) => !movQ || m.productName.includes(movQ));
  const expiryList = db.products.filter((p) => p.expiry && daysUntil(p.expiry) <= 30).sort((a, b) => daysUntil(a.expiry) - daysUntil(b.expiry));

  const applyAdjust = () => {
    const val = parseFloat(adjForm.qty);
    if (isNaN(val)) return notify('أدخل كمية صحيحة', 'err');
    if (adjust.mode === 'count' && val < 0) return notify('العدد الفعلي لا يمكن أن يكون سالباً', 'err');
    if (adjust.mode !== 'count' && (Number(adjust.product.stock) || 0) + val < 0) return notify('التسوية ستجعل المخزون سالباً — راجع الكمية', 'err');
    mutate((d) => {
      const p = d.products.find((x) => x.id === adjust.product.id); if (!p) return;
      const before = p.stock;
      const after = adjust.mode === 'count' ? Math.round(val * 100) / 100 : Math.round((before + val) * 100) / 100;
      if (after < 0) return;
      p.stock = after;
      d.movements.push({ id: uid('mov'), date: new Date().toISOString(), productId: p.id, productName: p.name, type: 'ADJUST', qty: Math.round((after - before) * 100) / 100, reason: adjForm.reason, balanceAfter: after });
    });
    notify('تم تحديث المخزون ✅'); setAdjust(null); setAdjForm({ qty: '', reason: 'تسوية جرد' });
  };

  const applyStocktake = () => {
    const entries = Object.entries(counts).filter(([, v]) => v !== '' && v != null);
    if (!entries.length) return notify('أدخل العدد الفعلي لصنف واحد على الأقل', 'err');
    let changed = 0, skipped = 0;
    mutate((d) => entries.forEach(([id, v]) => {
      const p = d.products.find((x) => x.id === id); if (!p) return;
      const actual = parseFloat(v); if (isNaN(actual) || actual < 0) { skipped++; return; }
      const diff = Math.round((actual - p.stock) * 100) / 100;
      if (diff !== 0) {
        p.stock = actual; changed++;
        d.movements.push({ id: uid('mov'), date: new Date().toISOString(), productId: p.id, productName: p.name, type: 'ADJUST', qty: diff, reason: 'جرد فعلي', balanceAfter: actual });
      }
    }));
    setCounts({}); notify(`تم اعتماد الجرد — عُدّلت ${changed} أصناف${skipped ? ` (تم تخطي ${skipped} بعدد سالب/غير صالح)` : ''} ✅`);
  };

  const exportStock = () => exportCSV('inventory.csv',
    ['الصنف', 'الباركود', 'التصنيف', 'الوحدة', 'المخزون', 'حد الطلب', 'تكلفة الوحدة', 'قيمة المخزون', 'الصلاحية'],
    db.products.map((p) => [p.name, p.barcode, db.categories.find((c) => c.id === p.categoryId)?.name || '', p.unit, p.stock, p.minStock, p.cost, Math.round(p.stock * p.cost * 100) / 100, p.expiry || '']));

  return (
    <div>
      <div className="grid g4" style={{ marginBottom: 16 }}>
        <Stat label="إجمالي الوحدات بالمخزون" value={num(stats.units, 0)} icon="📦" />
        <Stat label="قيمة المخزون بالتكلفة" value={money(stats.valueCost)} icon="🏭" cls="blue" />
        <Stat label="أصناف نافدة / منخفضة" value={`${stats.out} / ${stats.low}`} hint="تحتاج إعادة طلب من المورد" icon="🚨" cls="red" />
        <Stat label="قرب انتهاء / منتهي" value={`${stats.expSoon} / ${stats.expired}`} hint="خلال ٣٠ يوماً أو منتهي فعلاً" icon="⏰" cls="gold" />
      </div>

      <div className="tabs">
        <button type="button" className={tab === 'stock' ? 'on' : ''} onClick={() => setTab('stock')}>📦 جرد المخزون</button>
        <button type="button" className={tab === 'take' ? 'on' : ''} onClick={() => setTab('take')}>🧮 جرد فعلي سريع</button>
        <button type="button" className={tab === 'expiry' ? 'on' : ''} onClick={() => setTab('expiry')}>⏰ الصلاحية ({expiryList.length})</button>
        <button type="button" className={tab === 'mov' ? 'on' : ''} onClick={() => setTab('mov')}>📜 حركات المخزون</button>
      </div>

      {tab === 'stock' && (
        <div className="card">
          <div className="row" style={{ marginBottom: 12 }}>
            <div className="search"><span className="sic">🔍</span><input placeholder="بحث في المخزون..." value={q} onChange={(e) => setQ(e.target.value)} /></div>
            <button type="button" className="btn ghost" onClick={exportStock}>📤 تصدير المخزون CSV</button>
          </div>
          <div className="tbl-wrap">
            <table>
              <thead><tr><th>الصنف</th><th>المخزون الحالي</th><th>قيمة بالتكلفة</th><th>حد الطلب</th><th>الصلاحية</th><th>الحالة</th><th>تسوية سريعة</th></tr></thead>
              <tbody>
                {filtered.slice(0, shown).map((p) => {
                  const alerts = productAlerts(p);
                  return (
                    <tr key={p.id}>
                      <td><b style={{ fontSize: 17 }}>{p.icon}</b> <b>{p.name}</b><br /><span style={{ fontSize: 12, color: 'var(--muted)' }}>{p.barcode} · {p.unit}</span></td>
                      <td><b>{num(p.stock, 1)}</b></td>
                      <td>{money(p.stock * p.cost)}</td>
                      <td>{num(p.minStock, 0)}</td>
                      <td>{p.expiry ? `${fmtDate(p.expiry)} (${daysUntil(p.expiry) < 0 ? 'منتهي!' : `${daysUntil(p.expiry)} يوم`})` : '—'}</td>
                      <td>{alerts.length ? alerts.map((a, i) => <span key={i} className={`badge ${a.type === 'out' || a.type === 'expired' ? 'red' : a.type === 'expiry' ? 'gold' : 'warn'}`}>{a.label}</span>) : <span className="badge ok">متوفر</span>}</td>
                      <td>
                        <div className="row" style={{ gap: 5, flexWrap: 'nowrap' }}>
                          <button type="button" className="btn sm" onClick={() => { setAdjust({ product: p, mode: 'add' }); setAdjForm({ qty: '', reason: 'تسوية جرد' }); }}>± تعديل</button>
                          <button type="button" className="btn ghost sm" onClick={() => { setAdjust({ product: p, mode: 'count' }); setAdjForm({ qty: String(p.stock), reason: 'تسوية جرد' }); }}>🧮 عدد فعلي</button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filtered.length > shown && <tr><td colSpan={7}><button type="button" className="btn ghost block" onClick={() => setShown((v) => v + 120)}>عرض المزيد — باقي {filtered.length - shown} صنف</button></td></tr>}
                {filtered.length === 0 && <tr><td colSpan={7}><Empty text="لا نتائج" /></td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'take' && (
        <div className="card">
          <div className="alertbox ok">🧮 عدّ الأصناف على الطبيعة واكتب «العدد الفعلي» — سيحسب النظام الفرق تلقائياً ويوثّقه كحركة جرد. اترك الخانة فارغة لتجاهل الصنف.</div>
          <div className="tbl-wrap">
            <table>
              <thead><tr><th>الصنف</th><th>المخزون في النظام</th><th>العدد الفعلي</th><th>الفرق</th></tr></thead>
              <tbody>
                {db.products.filter((p) => p.active !== false).slice(0, shown).map((p) => {
                  const actual = counts[p.id];
                  const diff = actual === '' || actual == null ? null : Math.round((parseFloat(actual || 0) - p.stock) * 100) / 100;
                  return (
                    <tr key={p.id}>
                      <td><b>{p.icon}</b> {p.name}</td>
                      <td>{num(p.stock, 1)}</td>
                      <td style={{ width: 140 }}><input className="input" type="number" step="0.25" placeholder={num(p.stock, 1)} value={counts[p.id] ?? ''} onChange={(e) => setCounts({ ...counts, [p.id]: e.target.value })} /></td>
                      <td>{diff == null ? '—' : <span className={`badge ${diff === 0 ? 'ok' : diff > 0 ? 'gold' : 'red'}`}>{diff > 0 ? '+' : ''}{num(diff, 1)}</span>}</td>
                    </tr>
                  );
                })}
                {db.products.filter((p) => p.active !== false).length > shown && <tr><td colSpan={4}><button type="button" className="btn ghost block" onClick={() => setShown((v) => v + 120)}>عرض المزيد من الأصناف للجرد</button></td></tr>}
              </tbody>
            </table>
          </div>
          <button type="button" className="btn block" style={{ marginTop: 14 }} onClick={applyStocktake}>✅ اعتماد الجرد وتحديث المخزون</button>
        </div>
      )}

      {tab === 'expiry' && (
        <div className="card">
          <h3>⏰ أصناف تنتهي خلال ٣٠ يوماً (أو منتهية)</h3>
          {expiryList.length === 0 ? <Empty icon="✅" text="لا أصناف قاربت انتهاء الصلاحية" /> : (
            <div className="tbl-wrap"><table>
              <thead><tr><th>الصنف</th><th>الصلاحية</th><th>متبقي</th><th>المخزون</th><th>إجراء مقترح</th></tr></thead>
              <tbody>
                {expiryList.map((p) => {
                  const d = daysUntil(p.expiry);
                  return (
                    <tr key={p.id}>
                      <td><b>{p.icon}</b> {p.name}</td><td>{fmtDate(p.expiry)}</td>
                      <td><span className={`badge ${d < 0 ? 'red' : d <= 7 ? 'red' : 'warn'}`}>{d < 0 ? `منتهي منذ ${-d} يوم` : `${d} يوم`}</span></td>
                      <td>{num(p.stock, 1)} {p.unit}</td>
                      <td style={{ fontSize: 13 }}>{d < 0 ? '🗑️ أعدم الهالك من «تسوية سريعة»' : d <= 7 ? '🏷️ اعمل عرضاً وخصماً للبيع السريع' : '👀 راقب واستهلك الأقدم أولاً (FIFO)'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table></div>
          )}
        </div>
      )}

      {tab === 'mov' && (
        <div className="card">
          <div className="search" style={{ marginBottom: 12, maxWidth: 380 }}><span className="sic">🔍</span><input placeholder="ابحث بحركة صنف..." value={movQ} onChange={(e) => setMovQ(e.target.value)} /></div>
          <div className="tbl-wrap" style={{ maxHeight: 520, overflowY: 'auto' }}>
            <table>
              <thead><tr><th>التاريخ</th><th>الصنف</th><th>النوع</th><th>الكمية</th><th>السبب</th><th>الرصيد بعدها</th></tr></thead>
              <tbody>
                {movements.slice(0, 300).map((m) => (
                  <tr key={m.id}>
                    <td style={{ fontSize: 13 }}>{fmtDateTime(m.date)}</td><td><b>{m.productName}</b></td>
                    <td><span className={`badge ${m.type === 'IN' ? 'ok' : m.type === 'OUT' ? 'grey' : 'warn'}`}>{m.type === 'IN' ? 'وارد ↑' : m.type === 'OUT' ? 'منصرف ↓' : 'تسوية'}</span></td>
                    <td><b style={{ color: m.qty > 0 ? 'var(--ok)' : 'var(--danger)' }}>{m.qty > 0 ? '+' : ''}{num(m.qty, 1)}</b></td>
                    <td>{m.reason}</td><td>{num(m.balanceAfter, 1)}</td>
                  </tr>
                ))}
                {movements.length === 0 && <tr><td colSpan={6}><Empty text="لا حركات بعد" /></td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {adjust && (
        <Modal title={`${adjust.mode === 'count' ? '🧮 تسوية على العدد الفعلي' : '± تعديل مخزون'} — ${adjust.product.name}`} sub={`المخزون الحالي في النظام: ${num(adjust.product.stock, 1)} ${adjust.product.unit}`} onClose={() => setAdjust(null)}>
          <div className="form-grid">
            <Field label={adjust.mode === 'count' ? 'العدد الفعلي على الطبيعة' : 'الكمية (±) — سالب للخصم'}>
              <input className="input" type="number" step="0.25" value={adjForm.qty} onChange={(e) => setAdjForm({ ...adjForm, qty: e.target.value })} autoFocus />
            </Field>
            <Field label="سبب التسوية (يُوثّق في السجل)">
              <select className="select" value={adjForm.reason} onChange={(e) => setAdjForm({ ...adjForm, reason: e.target.value })}>{REASONS.map((r) => <option key={r}>{r}</option>)}</select>
            </Field>
          </div>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn ghost" onClick={() => setAdjust(null)}>إلغاء</button>
            <button type="button" className="btn" onClick={applyAdjust}>💾 تطبيق التسوية</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
