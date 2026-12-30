import { useMemo, useState } from 'react';
import { money, num, uid, fmtDate, fmtDateTime, daysUntil, productAlerts, exportCSV, todayStr, addDays } from '../lib/utils.js';
import { Modal, Empty, Stat, Field, ConfirmButton, ProgressRing, AnimatedBar } from '../components/ui.jsx';
import { computeReplenishment, groupSuggestedOrders } from '../lib/replenish.js';

const REASONS = ['تسوية جرد', 'هالك / تالف', 'كسر', 'انتهاء صلاحية', 'تصحيح إدخال', 'تحويل فرع', 'أخرى'];

export default function Inventory({ db, mutate, notify }) {
  const [tab, setTab] = useState('stock');
  const [q, setQ] = useState('');
  const [shown, setShown] = useState(120);
  const [adjust, setAdjust] = useState(null); 
  const [adjForm, setAdjForm] = useState({ qty: '', reason: 'تسوية جرد' });
  const [counts, setCounts] = useState({}); 
  const [movQ, setMovQ] = useState('');
  const [replShown, setReplShown] = useState(150);
  const repl = useMemo(() => computeReplenishment(db), [db]);
  const replRows = useMemo(() => repl.rows.filter((r) => r.suggestedQty > 0).sort((a, b) => (a.daysCover ?? 1e9) - (b.daysCover ?? 1e9)), [repl]);
  // جرد دوري مجدول حسب ABC: ‏A كل ٧ أيام — B كل ٣٠ — C كل ٩٠ (حتمي ببصمة الصنف فلا يتغير بأرشفة البيانات)
  const dueCounts = useMemo(() => {
    const abcMap = new Map(repl.rows.map((r) => [r.productId, r.abc]));
    const dayKey = todayStr();
    const doy = Math.floor((Date.parse(dayKey) - Date.parse(`${dayKey.slice(0, 4)}-01-01`)) / 86400000);
    const period = { A: 7, B: 30, C: 90 };
    return db.products.filter((p) => p.active !== false).filter((p) => {
      let h = 0; const s = String(p.id); for (let i = 0; i < s.length; i++) h += s.charCodeAt(i);
      const per = period[abcMap.get(p.id) || 'C'] || 90;
      return ((doy + h) % per) === 0;
    }).slice(0, 40);
  }, [db.products, repl.rows]);
  const batches = useMemo(() => db.purchases.flatMap((po) => (po.items || []).filter((it) => it.expiry).map((it) => {
    const got = (po.receivedItems || []).find((r) => r.productId === it.productId);
    return { name: it.name, supplierId: po.supplierId, poNo: po.poNo, receivedAt: po.receivedAt || po.date || '', expiry: it.expiry, qty: got ? got.qty : it.qty, status: po.status };
  })).sort((a, b) => String(a.expiry).localeCompare(String(b.expiry))).slice(0, 100), [db.purchases]);
  const createSuggestedOrders = () => {
    const { groups, skipped } = groupSuggestedOrders(repl.rows);
    if (!groups.length) return notify(skipped.length ? `الأصناف المقترحة (${skipped.length}) بلا مورد سابق — حدّد موردها من استلامات سابقة أو أضفها يدوياً` : 'لا توصيات شراء حالياً — المخزون يكفي فوق نقطة إعادة الطلب', 'err');
    let awaiting = 0;
    mutate((d) => {
      const apprThresh = Number(d.settings.poApprovalThreshold) || 0;
      groups.forEach((g) => {
        const total = Math.round(g.items.reduce((a, it) => a + it.qty * it.cost, 0) * 100) / 100;
        const needsApproval = !!d.settings.requirePoApproval && !(apprThresh > 0 && total <= apprThresh);
        if (needsApproval) awaiting += 1;
        d.purchases.push({
          id: uid('po'), poNo: `PO-${d.settings.purchaseSeq}`, date: new Date().toISOString(),
          supplierId: g.supplierId, status: needsApproval ? 'بانتظار الاعتماد' : 'قيد الانتظار', paid: 0, total,
          approvedBy: !needsApproval && d.settings.requirePoApproval && apprThresh > 0 ? 'اعتماد تلقائي — تحت حد القيمة 👨‍💼' : '',
          notes: 'أمر شراء مجمّع تلقائياً من توصيات التوريد العلمية',
          items: g.items.map((it) => ({ ...it, expiry: '', returnedQty: 0 })),
        });
        d.settings.purchaseSeq += 1;
      });
    });
    notify(`أُنشئ ${num(groups.length, 0)} أمر شراء مجمّع بالمورد من التوصيات 🚚${awaiting ? ` — منها ${num(awaiting, 0)} بانتظار اعتماد المدير 👨‍💼` : ''}${skipped.length ? ` (تُرك ${num(skipped.length, 0)} صنف بلا مورد محدد)` : ''}`);
  };
  const markdown = (prod, pct) => {
    const newPrice = Math.round((Number(prod.price) || 0) * (1 - pct / 100) * 100) / 100;
    if (!(newPrice > 0)) return notify('سعر الصنف صفري أصلاً', 'err');
    mutate((d) => { const x = d.products.find((z) => z.id === prod.id); if (!x) return; x.price = newPrice; if ((Number(x.wholesale) || 0) >= newPrice) x.wholesale = 0; });
    notify(`🏷️ خُفّض سعر «${prod.name}» ${pct}٪ إلى ${money(newPrice)} — لتصريف ما قارب الانتهاء`);
  };
  const writeOffExpired = (prod) => {
    mutate((d) => {
      const x = d.products.find((z) => z.id === prod.id); if (!x) return;
      const old = Number(x.stock) || 0; x.stock = 0;
      d.movements.push({ id: uid('mov'), date: new Date().toISOString(), productId: x.id, productName: x.name, type: 'ADJUST', qty: -old, reason: 'إتلاف منتهي الصلاحية', balanceAfter: 0 });
    });
    notify(`🗑️ أُتلف المنتهي من «${prod.name}» وصُفّر مخزونه ووثّق بالحركات`);
  };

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
      <div className="grid g4 stagger" style={{ marginBottom: 16 }}>
        <Stat label="إجمالي الوحدات بالمخزون" value={num(stats.units, 0)} icon="📦" cls="riseIn" />
        <Stat label="قيمة المخزون بالتكلفة" value={money(stats.valueCost)} icon="🏭" cls="blue riseIn" />
        <Stat label="أصناف نافدة / منخفضة" value={`${stats.out} / ${stats.low}`} hint="تحتاج إعادة طلب من المورد" icon="🚨" cls="red riseIn" />
        <Stat label="قرب انتهاء / منتهي" value={`${stats.expSoon} / ${stats.expired}`} hint="خلال ٣٠ يوماً أو منتهي فعلاً" icon="⏰" cls="gold riseIn" />
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="spread">
          <h3 style={{ margin: 0 }}><span className="acc-ic" aria-hidden="true">📦</span> <span>حالة المخزون</span></h3>
          <span style={{ fontSize: 13.5 }}>نسبة الأصناف السليمة مقابل التنبيهات</span>
        </div>
        {(() => {
          const act = db.products.filter((p) => p.active !== false);
          const total = act.length;
          const issueCount = act.filter((p) => productAlerts(p).length > 0).length;
          const healthy = total > 0 ? Math.max(0, Math.min(100, Math.round(((total - issueCount) / total) * 100))) : 100;
          const color = healthy >= 80 ? 'var(--green)' : healthy >= 60 ? 'var(--gold)' : 'var(--danger)';
          return (
            <div className="spread" style={{ marginTop: 12, flexWrap: 'wrap', gap: 16, alignItems: 'center' }}>
              <ProgressRing value={healthy} max={100} size={88} thickness={10} label={`${healthy}٪`} sub="سليم" color={color} icon="📦" />
              <div style={{ flex: 1, minWidth: 220 }}>
                <AnimatedBar value={healthy} max={100} height={12} color={color} label="المخزون السليم" />
                <div className="spread" style={{ marginTop: 8, fontSize: 13.5, color: 'var(--muted)', flexWrap: 'wrap', gap: 8 }}>
                  <span>الأصناف النشطة: <b style={{ color: 'var(--ink)' }}>{total}</b></span>
                  <span>نافدة / منخفضة: <b style={{ color: 'var(--ink)' }}>{stats.out + stats.low}</b></span>
                  <span>صلاحية: <b style={{ color: 'var(--ink)' }}>{stats.expSoon + stats.expired}</b></span>
                </div>
                <p style={{ fontSize: 12.5, color: 'var(--muted)', margin: '6px 0 0' }}>كلما اقتربت النسبة من ١٠٠٪، المخزون بأمان — راجع التنبيهات وخطط الشراء للحفاظ عليها.</p>
              </div>
            </div>
          );
        })()}
      </div>

      <div className="tabs">
        <button type="button" className={tab === 'stock' ? 'on' : ''} onClick={() => setTab('stock')}>📦 جرد المخزون</button>
        <button type="button" className={tab === 'take' ? 'on' : ''} onClick={() => setTab('take')}>🧮 جرد فعلي سريع</button>
        <button type="button" className={tab === 'expiry' ? 'on' : ''} onClick={() => setTab('expiry')}>⏰ الصلاحية ({expiryList.length})</button>
        <button type="button" className={tab === 'replen' ? 'on' : ''} onClick={() => setTab('replen')}>🎯 توصيات الشراء ({num(replRows.length, 0)})</button>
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
          {dueCounts.length ? (
            <div className="alertbox warn" style={{ marginBottom: 12 }}>
              📅 <b>جرد دوري مجدول مستحق اليوم ({num(dueCounts.length, 0)} صنف حسب فئات ABC: ‏A أسبوعي · B شهري · C ربع سنوي):</b>{' '}
              {dueCounts.slice(0, 25).map((p) => p.name).join('، ')}{dueCounts.length > 25 ? ` … و${num(dueCounts.length - 25, 0)} أخرى` : ''}
              <div style={{ fontSize: 12.5, marginTop: 4 }}>عدّ هذه الأصناف واكتب أعدادها الفعلية بالجدول بالأسفل أولاً — الجرد الدوري المستمر يكشف الانكماش (Shrinkage) أولاً بأول.</div>
            </div>
          ) : <div className="alertbox ok" style={{ marginBottom: 12 }}>📅 لا جرد دوري مجدول مستحق اليوم ضمن قائمة الأصناف — انتهز الفرصة لأي عدّ عشوائي للأصناف مرتفعة القيمة.</div>}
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
                      <td style={{ fontSize: 13 }}>
                        {d < 0 ? <span>🗑️ منتهٍ — أتلفه الآن <ConfirmButton label="🗑️ إتلاف المنتهي" className="btn danger sm" title="إتلاف بضاعة منتهية الصلاحية" text={`سيُصفَّر مخزون «${p.name}» (${num(p.stock, 1)}) ويُوثَّق كحركة إتلاف. لا يمكن التراجع.`} onConfirm={() => writeOffExpired(p)} /></span>
                          : d <= 7 ? <span>🏷️ صفِّره سريعاً قبل الانتهاء{' '}<button type="button" className="btn ghost sm" onClick={() => markdown(p, 10)}>خصم ١٠٪</button> <button type="button" className="btn ghost sm" onClick={() => markdown(p, 20)}>خصم ٢٠٪</button> <button type="button" className="btn gold sm" onClick={() => markdown(p, 30)}>خصم ٣٠٪</button></span>
                          : <span>👀 راقب واستهلك الأقدم أولاً (FEFO) {' '}<button type="button" className="btn ghost sm" onClick={() => markdown(p, 10)}>خصم ١٠٪</button></span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table></div>
          )}
          <h3 style={{ marginTop: 16 }}>🧾 تتبع دفعات الشراء بالصلاحية (منشأ كل دفعة ومورّدها)</h3>
          {batches.length === 0 ? <Empty icon="🧾" text="لا دفعات موثقة بصلاحية بعد — ستظهر هنا من أوامر الشراء ذات تواريخ الصلاحية" /> : (
            <div className="tbl-wrap" style={{ maxHeight: 340, overflowY: 'auto' }}>
              <table>
                <thead><tr><th>الصنف</th><th>المورد</th><th>أمر الشراء</th><th>الاستلام</th><th>صلاحية الدفعة</th><th>الكمية المستلمة</th><th>الحالة</th></tr></thead>
                <tbody>
                  {batches.map((b, i) => (
                    <tr key={i}>
                      <td><b>{b.name}</b></td>
                      <td>{db.suppliers.find((s) => s.id === b.supplierId)?.name || '—'}</td>
                      <td>{b.poNo}</td>
                      <td style={{ fontSize: 12.5 }}>{b.receivedAt ? fmtDate(b.receivedAt) : '—'}</td>
                      <td>{fmtDate(b.expiry)} <span className={`badge ${daysUntil(b.expiry) < 0 ? 'red' : daysUntil(b.expiry) <= 30 ? 'warn' : 'grey'}`}>{daysUntil(b.expiry) < 0 ? 'منتهية' : `بعد ${num(daysUntil(b.expiry), 0)} يوم`}</span></td>
                      <td>{num(b.qty, 1)}</td>
                      <td>{b.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'replen' && (
        <div className="card">
          <h3 style={{ marginTop: 0 }}>🎯 توصيات الشراء العلمية — نقطة إعادة طلب ومخزون أمان وكمية اقتصادية لكل صنف</h3>
          <div className="alertbox ok" style={{ lineHeight: 1.9 }}>
            المنهجية: متوسط بيع يومي وانحراف معياري من آخر ٣٠ يوماً ← تصنيف <b>ABC</b> بقيمة الاستهلاك و<b>XYZ</b> باستقرار الطلب ← مخزون الأمان = عامل الخدمة (A:‏98٪، B:‏95٪، C:‏90٪) × الانحراف × √زمن التوريد ← نقطة إعادة الطلب = الطلب اليومي × زمن التوريد + الأمان ← الكمية المقترحة لرفع المخزون (+طلبات مفتوحة) إلى مستوى تغطية (توريد + مراجعة ٧ أيام). الكمية الاقتصادية <b>EOQ</b> معروضة للمفاضلة بين كلفة الطلب وكلفة الحيازة. زمن التوريد الحالي <b>{num(repl.params.leadDays, 0)} يوم</b> وكلفة الطلب <b>{money(repl.params.orderCost)}</b> وحيازة <b>{num(repl.params.holdingPct, 0)}٪/سنة</b> — عدّلها من «الإعدادات ← التخطيط والمخزون العلمي».
          </div>
          <div className="spread" style={{ margin: '12px 0' }}>
            <span style={{ fontSize: 13.5 }}>أصناف تحتاج إعادة طلب: <b>{num(replRows.length, 0)}</b> · إجمالي قيمة مقترحة: <b>{money(replRows.reduce((a, r) => a + r.suggestedQty * r.cost, 0))}</b></span>
            <button type="button" className="btn sm" onClick={createSuggestedOrders} disabled={!replRows.length}>🚚 إنشاء أوامر شراء مجمّعة بالمورد</button>
          </div>
          {replRows.length === 0 ? <Empty icon="✅" text="لا توصيات شراء — كل الأصناف فوق نقطة إعادة الطلب بمخزونها والطلبات المفتوحة" /> : (
            <div className="tbl-wrap" style={{ maxHeight: 560, overflowY: 'auto' }}>
              <table>
                <thead><tr><th>الصنف</th><th>المخزون</th><th>بيع/يوم</th><th>أيام التغطية</th><th>نقطة إعادة الطلب</th><th>مخزون الأمان</th><th>التصنيف</th><th>الكمية المقترحة</th><th>EOQ</th><th>آخر مورد</th></tr></thead>
                <tbody>
                  {replRows.slice(0, replShown).map((r) => (
                    <tr key={r.productId}>
                      <td><b>{r.icon}</b> {r.name}</td>
                      <td>{num(r.stock, 1)}</td>
                      <td>{num(r.daily30, 1)}</td>
                      <td><span className={`badge ${r.daysCover != null && r.daysCover <= 3 ? 'red' : r.daysCover != null && r.daysCover <= 7 ? 'warn' : 'grey'}`}>{r.daysCover == null ? '—' : `${num(r.daysCover, 1)} يوم · ينفد ${fmtDate(addDays(todayStr(), Math.max(0, Math.floor(r.daysCover))))}`}</span></td>
                      <td>{num(r.rop, 0)}</td>
                      <td>{num(r.safetyStock, 1)}</td>
                      <td><span className={`badge ${r.abc === 'A' ? 'red' : r.abc === 'B' ? 'warn' : 'grey'}`}>{r.abc}{r.xyz}</span></td>
                      <td><b>{num(r.suggestedQty, 0)}</b> × {money(r.cost)}</td>
                      <td>{r.eoq ? num(r.eoq, 0) : '—'}</td>
                      <td>{r.supplierName || '—'}</td>
                    </tr>
                  ))}
                  {replRows.length > replShown && <tr><td colSpan={10}><button type="button" className="btn ghost block" onClick={() => setReplShown((v) => v + 150)}>عرض المزيد من التوصيات ({num(replRows.length - replShown, 0)} متبقية)</button></td></tr>}
                </tbody>
              </table>
            </div>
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
