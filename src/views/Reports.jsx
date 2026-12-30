import { useMemo, useState } from 'react';
import { money, num, todayStr, addDays, fmtDate, dayStrOf, exportCSV } from '../lib/utils.js';
import { Empty, Stat, ConfirmButton, PinPromptModal, ProgressRing, AnimatedBar } from '../components/ui.jsx';
import { hashSecret } from '../lib/crypto.js';
const upgradeManagerPin = (mutate) => (pin) => mutate((d) => { d.settings.managerPinHash = hashSecret(pin); });
import { analyzeStore } from '../lib/analyses.js';
import { categoryProductivity, deadStockList, forecastSales, hourlyPattern, WEEKDAY_NAMES, shrinkageReport, promoEffectiveness, institutionalKpis, vatReport, invoiceSequenceAudit, periodCloseChecklist } from '../lib/science.js';
import { renderTableImage, shareImageBlob, canvasToBlob } from '../lib/invoiceImage.js';

const safeFileName = (t) => String(t || 'report').replace(/[^\u0600-\u06FF0-9A-Za-z _-]/g, '').trim().replace(/\s+/g, '-') || 'report';

function Section({ title, headers, rows, printDoc, rangeLabel, notify, storeName }) {
  const [imgBusy, setImgBusy] = useState(false);
  const shareAsImage = async () => {
    if (imgBusy) return;
    setImgBusy(true);
    try {
      const canvas = await renderTableImage({ title, subtitle: rangeLabel || '', headers, rows, storeName });
      const blob = await canvasToBlob(canvas);
      const st = await shareImageBlob(blob, `${safeFileName(title)}.png`, title, `تقرير ${title} — ${rangeLabel || ''}`);
      if (st === 'shared' || st === 'shared-text') notify?.('تمت مشاركة صورة التقرير ✅');
      else if (st === 'downloaded') notify?.('تم تنزيل صورة التقرير 🖼️');
    } catch { notify?.('تعذّر تجهيز صورة التقرير على هذا الجهاز', 'err'); }
    finally { setImgBusy(false); }
  };
  return (
    <div className="card">
      <div className="spread" style={{ marginBottom: 10 }}>
        <h3 style={{ margin: 0 }}>{title}</h3>
        <span className="row">
          <button type="button" className="btn ghost sm" disabled={imgBusy} onClick={shareAsImage} title="تصدير الجدول كصورة PNG ومشاركتها">{imgBusy ? '⏳' : '🖼️'} صورة</button>
          <button type="button" className="btn ghost sm" onClick={() => exportCSV(`${safeFileName(title)}.csv`, headers, rows)}>📤 CSV</button>
          <button type="button" className="btn ghost sm" onClick={() => printDoc('report', { title: `${title} — ${rangeLabel}`, headers, rows })}>🖨️ طباعة</button>
        </span>
      </div>
      <div className="tbl-wrap" style={{ maxHeight: 360, overflowY: 'auto' }}>
        <table>
          <thead><tr>{headers.map((h) => <th key={h}>{h}</th>)}</tr></thead>
          <tbody>
            {rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} style={j === 0 ? { fontWeight: 700 } : undefined}>{c}</td>)}</tr>)}
            {rows.length === 0 && <tr><td colSpan={headers.length}><Empty text="لا بيانات في هذه الفترة" /></td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function Reports({ db, mutate, printDoc, notify, currentEmp }) {
  const analysis = useMemo(() => analyzeStore(db), [db]);
  const kpis = analysis.kpis || {};
  const catProd = useMemo(() => categoryProductivity(db), [db]);
  const deadStock = useMemo(() => deadStockList(db, 90), [db]);
  const salesFc = useMemo(() => forecastSales(db), [db]);
  const patterns = useMemo(() => hourlyPattern(db, 30), [db]);
  const shrink = useMemo(() => shrinkageReport(db, 90), [db]);
  const promoEff = useMemo(() => promoEffectiveness(db), [db]);
  const instKpis = useMemo(() => institutionalKpis(db), [db]);
  const vat = useMemo(() => vatReport(db, 6), [db]);
  const invAudit = useMemo(() => invoiceSequenceAudit(db), [db]);
  const toggleVatFiled = (m) => {
    mutate((d) => {
      const arr = Array.isArray(d.settings.vatFiledMonths) ? d.settings.vatFiledMonths : [];
      d.settings.vatFiledMonths = arr.includes(m) ? arr.filter((x) => x !== m) : [...arr, m];
    });
    notify('تم تحديث حالة توريد الضريبة 🧾');
  };
  const closedOf = (m) => (db.settings.closedPeriods || []).find((pp) => (typeof pp === 'string' ? pp : pp.month) === m);
  const [reopenFor, setReopenFor] = useState(null);
  const closePeriod = (m) => {
    mutate((d) => {
      const arr = Array.isArray(d.settings.closedPeriods) ? d.settings.closedPeriods : [];
      if (!arr.some((pp) => (typeof pp === 'string' ? pp : pp.month) === m)) arr.push({ month: m, by: currentEmp?.name || 'الإدارة', at: new Date().toISOString() });
      d.settings.closedPeriods = arr;
    });
    notify(`🔐 أُقفل شهر ${m} محاسبياً — لن تُرحَّل فيه قيود جديدة، وأرقامه مجمّدة كما اعتمدتها`);
  };
  const openPeriod = (m) => {
    mutate((d) => { d.settings.closedPeriods = (d.settings.closedPeriods || []).filter((pp) => (typeof pp === 'string' ? pp : pp.month) !== m); });
    notify(`🔓 أُعيد فتح شهر ${m} — وثّق سبب إعادة الفتح في سجل التدقيق`);
  };
  const [period, setPeriod] = useState('month');
  const [from, setFrom] = useState(addDays(todayStr(), -29));
  const [to, setTo] = useState(todayStr());

  const range = useMemo(() => {
    const t = todayStr();
    if (period === 'today') return { f: t, t: t, label: 'اليوم' };
    if (period === 'week') return { f: addDays(t, -6), t, label: 'آخر ٧ أيام' };
    if (period === 'month') return { f: t.slice(0, 8) + '01', t, label: 'هذا الشهر' };
    if (period === 'year') return { f: t.slice(0, 5) + '01-01', t, label: 'هذا العام' };
    const [cf, ct] = from <= to ? [from, to] : [to, from];
    return { f: cf, t: ct, label: `${fmtDate(cf)} ← ${fmtDate(ct)}` };
  }, [period, from, to]);

  const inRange = (s) => { const d = dayStrOf(s.date); return d >= range.f && d <= range.t; };
  const sales = db.sales.filter((s) => s.type === 'sale' && inRange(s));
  const rets = db.sales.filter((s) => s.type === 'return' && inRange(s));
  const net = sales.reduce((a, s) => a + s.total, 0) - rets.reduce((a, s) => a + s.total, 0);
  const gross = sales.reduce((a, s) => a + s.total, 0);
  const profit = sales.reduce((a, s) => a + (s.profit || 0), 0) - rets.reduce((a, s) => a + (s.profit || 0), 0);
  const taxTotal = sales.reduce((a, s) => a + (s.tax || 0), 0) - rets.reduce((a, s) => a + (s.tax || 0), 0);
  // فصل التجزئة عن الجملة للفترة (2.61): صافي وربح كل نوع — والمرتجع يُخصم من نوع فاتورته الأصلية
  const modeAgg = { retail: { total: 0, profit: 0, count: 0 }, wholesale: { total: 0, profit: 0, count: 0 } };
  const addMode = (s, sign) => { const k = s.saleType === 'wholesale' ? 'wholesale' : 'retail'; modeAgg[k].total += sign * s.total; modeAgg[k].profit += sign * (s.profit || 0); if (sign > 0) modeAgg[k].count++; };
  sales.forEach((s) => addMode(s, 1)); rets.forEach((s) => addMode(s, -1));

  const byDay = useMemo(() => {
    const m = new Map();
    [...sales, ...rets].forEach((s) => {
      const d = dayStrOf(s.date);
      const cur = m.get(d) || { day: d, count: 0, ret: 0, total: 0, profit: 0 };
      if (s.type === 'return') { cur.ret += s.total; cur.total -= s.total; cur.profit -= (s.profit || 0); }
      else { cur.count++; cur.total += s.total; cur.profit += (s.profit || 0); }
      m.set(d, cur);
    });
    return [...m.values()].sort((a, b) => b.day.localeCompare(a.day));
  }, [sales, rets]);

  const byProduct = useMemo(() => {
    const factors = (s) => {
      const included = s.taxIncluded !== undefined ? s.taxIncluded : db.settings.taxIncluded;
      const net = s.subtotal > 0 ? s.subtotal - (s.discount || 0) : 0;
      const revNet = included ? net - (s.tax || 0) : net;
      return {
        revF: s.subtotal > 0 ? revNet / s.subtotal : 0,
        costF: s.subtotal > 0 ? net / s.subtotal : 0,
      };
    };
    const m = new Map();
    const iconById = new Map(db.products.map((p) => [p.id, p.icon || '📦']));
    const add = (s, sign) => {
      const { revF, costF } = factors(s);
      s.items.forEach((it) => {
        let cur = m.get(it.productId);
        if (!cur) { cur = { name: it.name, icon: iconById.get(it.productId) || '📦', qty: 0, rev: 0, cost: 0 }; m.set(it.productId, cur); }
        cur.qty += sign * it.qty;
        cur.rev += sign * it.qty * it.price * revF;
        cur.cost += sign * it.qty * (it.cost || 0) * costF;
      });
    };
    sales.forEach((s) => add(s, 1));
    rets.forEach((s) => add(s, -1));
    return [...m.values()].map((r) => ({ ...r, profit: r.rev - r.cost, margin: r.rev > 0 ? ((r.rev - r.cost) / r.rev) * 100 : 0 })).sort((a, b) => b.profit - a.profit);
  }, [sales, rets, db.products, db.settings.taxIncluded]);

  const byCategoryValue = useMemo(() => db.categories.map((c) => {
    const ps = db.products.filter((p) => p.categoryId === c.id);
    return { cat: `${c.icon} ${c.name}`, count: ps.length, units: ps.reduce((a, p) => a + p.stock, 0), atCost: ps.reduce((a, p) => a + p.stock * p.cost, 0), atSale: ps.reduce((a, p) => a + p.stock * p.price, 0) };
  }).sort((a, b) => b.atCost - a.atCost), [db]);

  const byCashier = useMemo(() => db.employees.map((e) => {
    const mine = sales.filter((s) => s.cashierId === e.id);
    const myRets = rets.filter((s) => s.cashierId === e.id);
    return { name: `${e.name} (${e.role})`, count: mine.length, total: mine.reduce((a, s) => a + s.total, 0) - myRets.reduce((a, s) => a + s.total, 0), profit: mine.reduce((a, s) => a + (s.profit || 0), 0) - myRets.reduce((a, s) => a + (s.profit || 0), 0) };
  }).sort((a, b) => b.total - a.total), [db.employees, sales, rets]);

  const expInRange = db.expenses.filter((e) => e.date >= range.f && e.date <= range.t && (e.kind || 'مصروف') !== 'إيراد');
  const expByCat = useMemo(() => {
    const m = new Map(); expInRange.forEach((e) => m.set(e.category, (m.get(e.category) || 0) + e.amount));
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [db.expenses, range]);

  const PeriodBtns = (
    <div className="tabs" style={{ marginBottom: 0 }}>
      {[['today', 'اليوم'], ['week', 'آخر ٧ أيام'], ['month', 'هذا الشهر'], ['year', 'هذا العام'], ['custom', 'مخصص']].map(([k, l]) => (
        <button key={k} className={period === k ? 'on' : ''} onClick={() => setPeriod(k)}>{l}</button>
      ))}
      {period === 'custom' && (
        <span className="row">
          <input className="input" style={{ width: 160 }} type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          <span>←</span>
          <input className="input" style={{ width: 160 }} type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </span>
      )}
    </div>
  );


  return (
    <div>
      <div className="card" style={{ padding: '14px 18px' }}>
        <div className="spread">
          <div><b style={{ fontSize: 16 }}>📅 فترة التقرير:</b> <span className="badge gold">{range.label} ({fmtDate(range.f)} ← {fmtDate(range.t)})</span></div>
          {PeriodBtns}
        </div>
      </div>

      <div className="grid g2 stagger" style={{ marginBottom: 16 }}>
        <div className="stat riseIn"><div className="lbl">🛍️ مبيعات التجزئة — {range.label}</div><div className="val">{money(modeAgg.retail.total)}</div><div className="hint">سعر الرف والعروض · {num(modeAgg.retail.count, 0)} فاتورة · ربح تقديري {money(modeAgg.retail.profit)} · الحصة {net > 0 ? num((modeAgg.retail.total / net) * 100, 1) : 0}٪</div></div>
        <div className="stat gold riseIn"><div className="lbl">📦 مبيعات الجملة — {range.label}</div><div className="val">{money(modeAgg.wholesale.total)}</div><div className="hint">سعر الجملة المضبوط لكل صنف · {num(modeAgg.wholesale.count, 0)} فاتورة · ربح تقديري {money(modeAgg.wholesale.profit)} · الحصة {net > 0 ? num((modeAgg.wholesale.total / net) * 100, 1) : 0}٪</div></div>
      </div>

      <div className="card">
        <div className="spread">
          <h3 style={{ margin: 0 }}>🎯 مؤشرات الأداء العلمية — منهجية إدارة المتجر</h3>
          <span className="badge gold">آخر ٣٠ يوم · تتجدد لحظياً</span>
        </div>
        <p style={{ color: 'var(--muted)', fontSize: 13.5, lineHeight: 1.8, margin: '8px 0 14px' }}>
          إدارة علمية مش تخمين: المؤشرات دي بتقيس صحة كل قرار — التسعير، الشراء، المخزون، التحصيل. القيم المرجعية المكتوبة تحت كل مؤشر هي استرشادية لمتاجر البقالة والسوبر ماركت، و«جنة» بتربطها ببيانات محلك في تحليلها الدوري.
        </p>
        <div className="grid g3 stagger" style={{ marginBottom: 12 }}>
          <Stat label="هامش الربح الإجمالي (٣٠ يوم)" value={kpis.marginPct30 != null ? `${num(kpis.marginPct30, 1)}٪` : '—'} hint="الربح ÷ صافي المبيعات بدون الضريبة · النموذجي للبقالة ١٥–٢٥٪" icon="📈" cls="riseIn" />
          <Stat label="دوران المخزون / سنة" value={kpis.turnover != null ? `${num(kpis.turnover, 1)} مرة` : '—'} hint={`تكلفة المبيعات ÷ المخزون · المستهدف ٨–١٢ مرة${kpis.daysSupply ? ` · تغطية ${num(kpis.daysSupply, 0)} يوم` : ''}`} icon="🔄" cls="gold riseIn" />
          <Stat label="عائد المخزون GMROI" value={kpis.gmroi != null ? num(kpis.gmroi, 2) : '—'} hint="إجمالي الربح السنوي ÷ قيمة المخزون · أكتر من ٢ يعني المخزون بيشتغل" icon="💹" cls="blue riseIn" />
          <Stat label="نسبة البضاعة الراكدة" value={`${num(kpis.deadRatioPct || 0, 1)}٪`} hint="راكد فوق شهر ÷ إجمالي قيمة المخزون · المستهدف أقل من ١٠٪" icon="🐌" cls="red riseIn" />
          <Stat label="أيام تحصيل الآجل" value={kpis.collectDays != null ? `${num(kpis.collectDays, 0)} يوم` : '—'} hint="مستحقات العملاء ÷ متوسط مبيعات اليوم · الأقل أفضل للسيولة" icon="⏳" cls="riseIn" />
          <Stat label="نقطة التعادل الشهرية (تقريبي)" value={kpis.breakEvenMonth ? money(kpis.breakEvenMonth) : '—'} hint="مصروفات الشهر ÷ هامش الربح · المبيعات الصافية اللازمة شهرياً لتغطيتها" icon="⚖️" cls="gold" />
        </div>
        {(() => {
          // درجة صحة مبنية على المؤشرات: هامش الربح، نسبة الراكد، دوران المخزون
          let score = 60;
          if (kpis.marginPct30 != null) score += (kpis.marginPct30 - 15) * 3;
          if (kpis.deadRatioPct != null) score -= (kpis.deadRatioPct - 10) * 4;
          if (kpis.turnover != null) score += (kpis.turnover - 8) * 4;
          score = Math.max(0, Math.min(100, Math.round(score)));
          const label = score >= 80 ? 'ممتاز' : score >= 60 ? 'جيد' : score >= 40 ? 'يحتاج تحسين' : 'ضعيف';
          const color = score >= 80 ? 'var(--green)' : score >= 60 ? 'var(--gold)' : 'var(--danger)';
          return (
            <div className="card" style={{ marginBottom: 12 }}>
              <div className="spread">
                <h3 style={{ margin: 0 }}><span className="acc-ic" aria-hidden="true">💚</span> <span>مؤشر الصحة الشامل للمتجر</span></h3>
                <span className="badge gold" style={{ fontSize: 13 }}>آخر ٣٠ يوم</span>
              </div>
              <div className="spread" style={{ marginTop: 12, flexWrap: 'wrap', gap: 16, alignItems: 'center' }}>
                <ProgressRing value={score} max={100} size={92} thickness={10} label={`${score}`} sub={`من ١٠٠ · ${label}`} color={color} icon="💚" />
                <div style={{ flex: 1, minWidth: 240 }}>
                  <AnimatedBar value={score} max={100} height={12} color={color} label="الصحة العامة" />
                  <div className="spread" style={{ marginTop: 8, fontSize: 13.5, color: 'var(--muted)', flexWrap: 'wrap', gap: 8 }}>
                    <span>هامش الربح: <b style={{ color: 'var(--ink)' }}>{kpis.marginPct30 != null ? `${num(kpis.marginPct30, 1)}٪` : '—'}</b></span>
                    <span>الراكد: <b style={{ color: 'var(--ink)' }}>{num(kpis.deadRatioPct || 0, 1)}٪</b></span>
                    <span>دوران المخزون: <b style={{ color: 'var(--ink)' }}>{kpis.turnover != null ? `${num(kpis.turnover, 1)}×` : '—'}</b></span>
                  </div>
                  <p style={{ fontSize: 12.5, color: 'var(--muted)', margin: '6px 0 0' }}>النتيجة الموزونة تجمع أهم مؤشرات التسعير والمخزون — اعمل على رفعها بالخطة مع «جنة».</p>
                </div>
              </div>
            </div>
          );
        })()}
        <div className="alertbox ok" style={{ marginBottom: 10 }}>
          🏅 <b>تصنيف ABC</b> لآخر ٣٠ يوم بحسب الربح: فئة <b>A</b> (نجوم الربح — عينك ومخزون الأمان عليهم دايماً): {analysis.abc?.A?.length ? analysis.abc.A.join('، ') : 'لا يوجد بعد'} · فئة B: {num(analysis.abc?.B?.length || 0, 0)} صنف · فئة C: {num(analysis.abc?.Ccount || 0, 0)} صنف (راجِعهم: يا يتحركوا بعروض يا يتشالوا من الطلبات).
        </div>
        <div className="alertbox warn" style={{ marginBottom: 0 }}>
          🔁 منهجية التطوير المستمر (PDCA): <b>خطّط</b> من المؤشرات دي ← <b>نفّذ</b> خطوة واحدة محددة ← <b>قيّم</b> أثرها بالأرقام أسبوعياً ← <b>حسّن</b> وكرّر. «جنة» بتطبق الدورة دي معاك في تحليلها الدوري.
        </div>
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>🏭 إنتاجية المخزون حسب القسم (GMROI) + البضاعة الراكدة</h3>
        <p style={{ color: 'var(--muted)', fontSize: 13, lineHeight: 1.9, marginTop: 0 }}>
          <b>GMROI</b> = هامش ربح آخر ٩٠ يوماً ÷ قيمة مخزون القسم بالتكلفة — يقيس كم جنيهاً ربحاً يولّده كل جنيه مجمّد بالمخزون.
          القسم تحت ٠٫٧ يستنزف سيولتك، وفوق ١٫٥ نجم يستحق مساحة أكبر. والراكد = أصناف بلا أي بيع منذ ٩٠ يوماً (نقّها بعروض أو أوقف طلبها).
        </p>
        <div className="tbl-wrap" style={{ maxHeight: 340, overflowY: 'auto' }}>
          <table>
            <thead><tr><th>القسم</th><th>مبيعات ٩٠ يوم</th><th>هامش ٩٠ يوم</th><th>مخزون بالتكلفة</th><th>GMROI</th></tr></thead>
            <tbody>
              {catProd.slice(0, 14).map((c) => (
                <tr key={c.categoryId || 'none'}>
                  <td><b>{c.name}</b></td><td>{money(c.revenue90)}</td><td>{money(c.margin90)}</td><td>{money(c.inventoryCost)}</td>
                  <td>{c.gmroi90 == null ? <span className="badge grey">—</span> : <span className={`badge ${c.gmroi90 >= 1.5 ? 'ok' : c.gmroi90 >= 0.7 ? 'warn' : 'red'}`}>{num(c.gmroi90, 2)}</span>}</td>
                </tr>
              ))}
              {catProd.length === 0 && <tr><td colSpan={5}><Empty text="لا بيانات مخزون أو مبيعات بعد" /></td></tr>}
            </tbody>
          </table>
        </div>
        {deadStock.rows.length ? (
          <div className="alertbox warn" style={{ marginTop: 12 }}>
            🐌 <b>بضاعة راكدة:</b> {num(deadStock.rows.length, 0)} صنف بقيمة <b>{money(deadStock.totalValue)}</b> ج.م مجمّدة بلا بيع منذ ٩٠ يوماً — صفِّها بخصومات (من «المخزون ← الصلاحية») أو أعدها للمورد.
            <div style={{ marginTop: 6, fontSize: 12.5 }}>{deadStock.rows.slice(0, 8).map((r) => `${r.icon} ${r.name} (${money(r.value)})`).join(' · ')}</div>
          </div>
        ) : <div className="alertbox ok" style={{ marginTop: 12 }}>✅ لا بضاعة راكدة منذ ٩٠ يوماً — المخزون دوّار وسليم.</div>}
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>🔮 توقع مبيعات الأسبوع القادم (متوسط متحرك + اتجاه)</h3>
        {salesFc.hasData ? (
          <>
            <div className="spread" style={{ flexWrap: 'wrap', gap: 10, fontSize: 14 }}>
              <span>المتوقع: <b style={{ fontSize: 19 }}>{money(salesFc.expected)}</b> ج.م</span>
              <span style={{ color: 'var(--muted)' }}>النطاق المحتمل: {money(salesFc.low)} — {money(salesFc.high)}</span>
              <span>متوسط اليوم (١٤ يوم): <b>{money(salesFc.dailyAvg)}</b></span>
              <span className={`badge ${salesFc.trendPct >= 0 ? 'ok' : 'red'}`}>{salesFc.trendPct >= 0 ? 'اتجاه صاعد ▲' : 'اتجاه هابط ▼'} {num(Math.abs(salesFc.trendPct), 1)}٪</span>
            </div>
            <p style={{ color: 'var(--muted)', fontSize: 12.5, margin: '8px 0 0', lineHeight: 1.9 }}>
              المنهجية: مبيعات آخر ٧ أيام معدّلة باتجاه آخر ١٤ يوم (مقصوص عند ±٣٠٪) — خطّط مشترياتك وتسعيرك العروضي حول هذا النطاق، وراجع الفرق الفعلي أسبوعياً لمعايرة توقعك (PDCA).
            </p>
          </>
        ) : <Empty icon="🔮" text="لا مبيعات كافية بعد لبناء توقع — سيظهر فوراً مع أول أسبوع مبيعات" />}
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>🕐 أنماط البيع بالساعة واليوم — ذروة التشغيل (آخر ٣٠ يوماً)</h3>
        <p style={{ color: 'var(--muted)', fontSize: 13, lineHeight: 1.9, marginTop: 0 }}>
          عزّز الكاشير عند الساعة <b>{num(patterns.peakHour, 0)}:٠٠</b> وخفّض العمالة في الهادئ — ذروة اليوم: <b>{WEEKDAY_NAMES[patterns.peakDay]}</b>. البيانات من {num(patterns.txns, 0)} فاتورة بإجمالي {money(patterns.total)} ج.م.
        </p>
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 3, height: 120, direction: 'ltr' }}>
          {patterns.byHour.map((h) => (
            <div key={h.hour} className="hbar" title={`${h.hour}:00 — ${money(h.revenue)} (${num(h.count, 0)} فاتورة)`} style={{ animationDelay: `${h.hour * 16}ms`, flex: 1, height: `${Math.max(3, (h.revenue / Math.max(...patterns.byHour.map((x) => x.revenue), 1)) * 100)}%`, background: h.hour === patterns.peakHour ? 'var(--gold)' : 'var(--green)', borderRadius: '4px 4px 0 0', opacity: h.revenue ? 1 : 0.25 }} />
          ))}
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10.5, color: 'var(--muted)', direction: 'ltr', marginTop: 3 }}>
          <span>00</span><span>06</span><span>12</span><span>18</span><span>23</span>
        </div>
        <div className="row" style={{ marginTop: 10 }}>
          {patterns.byWeekday.map((w) => (
            <span key={w.day} className={`badge ${w.day === patterns.peakDay ? 'gold' : 'grey'}`}>{WEEKDAY_NAMES[w.day]}: {money(w.revenue)}</span>
          ))}
        </div>
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>🔍 الانكماش والهدر (Shrinkage) — آخر ٩٠ يوماً</h3>
        <div className="spread" style={{ flexWrap: 'wrap', gap: 10, fontSize: 14 }}>
          <span>نسبة الانكماش: <b style={{ fontSize: 19, color: shrink.shrinkPct != null && shrink.shrinkPct > 3 ? 'var(--danger)' : shrink.shrinkPct != null && shrink.shrinkPct > 1.6 ? 'var(--gold)' : 'var(--green)' }}>{shrink.shrinkPct == null ? '—' : `${num(shrink.shrinkPct, 1)}٪`}</b></span>
          <span>قيمة الفاقد: <b>{money(shrink.lossValue)}</b> ج.م</span>
          <span style={{ color: 'var(--muted)' }}>فوائض جرد: {money(shrink.surplusValue)} ج.م</span>
          <span style={{ color: 'var(--muted)' }}>صافي المبيعات: {money(shrink.netSales)} ج.م</span>
        </div>
        <p style={{ color: 'var(--muted)', fontSize: 12.5, lineHeight: 1.9 }}>
          المرجع العالمي للبقالة: ١٫٦–٣٫١٪ من المبيعات، وأكبر مصدر عادةً الهالك والصلاحية — راقب الأسباب بالأسفل وعالج المتكرر لا العرضي.
        </p>
        {shrink.byReason.length ? (
          <div className="tbl-wrap" style={{ maxHeight: 260, overflowY: 'auto' }}>
            <table>
              <thead><tr><th>السبب</th><th>الكمية</th><th>العمليات</th><th>القيمة بالتكلفة</th></tr></thead>
              <tbody>
                {shrink.byReason.map((r) => (
                  <tr key={r.reason}><td><b>{r.reason}</b></td><td>{num(r.qty, 1)}</td><td>{num(r.count, 0)}</td><td>{money(r.value)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty text="لا تسويات مخزون مسجلة في ٩٠ يوماً" />}
        {shrink.topLosses.length > 0 && <div style={{ marginTop: 8, fontSize: 12.5, color: 'var(--muted)' }}>أكبر الأصناف فاقداً: {shrink.topLosses.slice(0, 5).map((x) => `${x.name} (−${money(Math.abs(x.value))})`).join(' · ')}</div>}
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>🏷️ فعالية العروض الترويجية — الربح الحقيقي لا المبيعات</h3>
        <p style={{ color: 'var(--muted)', fontSize: 13, lineHeight: 1.9, marginTop: 0 }}>
          كل عرض مقابل خط أساس آخر ٢٨ يوماً قبله: رفع الكمية اليومية و<b>صافي الربح التقديري</b> بعد خصم ما مُنح على ما كان سيُباع أصلاً. عالمياً ~٤٥٪ فقط من رفع العروض حقيقي — العرض الخاسر أوقفه فوراً.
        </p>
        {promoEff.length === 0 ? <Empty icon="🏷️" text="لا عروض ترويجية معرّفة حالياً — حدّد سعر عرض وتواريخه من الأصناف وستظهر فعاليته هنا تلقائياً" /> : (
          <div className="tbl-wrap" style={{ maxHeight: 320, overflowY: 'auto' }}>
            <table>
              <thead><tr><th>الصنف</th><th>نافذة العرض</th><th>أساسي/يوم</th><th>أثناء العرض/يوم</th><th>الرفع</th><th>هامش الوحدة بالعرض</th><th>صافي الربح التقديري</th></tr></thead>
              <tbody>
                {promoEff.map((r) => (
                  <tr key={r.productId}>
                    <td><b>{r.icon} {r.name}</b> {r.active && <span className="badge red">جارٍ 🏷️</span>}</td>
                    <td style={{ fontSize: 12.5 }}>{fmtDate(r.from)} ← {fmtDate(r.to)}</td>
                    <td>{num(r.baseDaily, 2)}</td><td>{num(r.promoDaily, 2)}</td>
                    <td>{r.liftPct == null ? '—' : <span className={`badge ${r.liftPct >= 20 ? 'ok' : r.liftPct >= 0 ? 'warn' : 'red'}`}>{r.liftPct >= 0 ? '+' : ''}{num(r.liftPct, 1)}٪</span>}</td>
                    <td>{money(r.promoMargin)}</td>
                    <td><span className={`badge ${r.netGain >= 0 ? 'ok' : 'red'}`}>{money(r.netGain)}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>🏛️ مؤشرات مؤسسية تنفيذية — صحة المتجر كله في ٨ أرقام</h3>
        <div className="grid g4" style={{ marginBottom: 4 }}>
          <div className="stat"><div className="lbl">دوران المخزون (سنوياً)</div><div className="val">{instKpis.turnoverAnnual == null ? '—' : `${num(instKpis.turnoverAnnual, 1)}×`}</div><div className="hint">بقالة قوية: ٨–١٤ مرة</div></div>
          <div className="stat gold"><div className="lbl">أيام بقاء المخزون DIO</div><div className="val">{instKpis.dio == null ? '—' : `${num(instKpis.dio, 0)} يوم`}</div><div className="hint">بقالة مثالية: ١٨–٤٥ يوماً</div></div>
          <div className="stat"><div className="lbl">هامش الربح (٣٠ يوم)</div><div className="val">{instKpis.marginPct == null ? '—' : `${num(instKpis.marginPct, 1)}٪`}</div><div className="hint">صافي ٣٠ يوم: {money(instKpis.net30)}</div></div>
          <div className="stat blue"><div className="lbl">نمو المبيعات الشهري</div><div className="val">{instKpis.growthPct == null ? '—' : `${instKpis.growthPct >= 0 ? '+' : ''}${num(instKpis.growthPct, 1)}٪`}</div><div className="hint">هذا الشهر مقابل السابق</div></div>
          <div className="stat"><div className="lbl">أيام التحصيل DSO</div><div className="val">{instKpis.dso == null ? '—' : `${num(instKpis.dso, 0)} يوم`}</div><div className="hint">آجل العملاء: {money(instKpis.receivables)}</div></div>
          <div className="stat"><div className="lbl">أيام السداد للموردين DPO</div><div className="val">{instKpis.dpo == null ? '—' : `${num(instKpis.dpo, 0)} يوم`}</div><div className="hint">مستحق للموردين: {money(instKpis.payables)}</div></div>
          <div className="stat gold"><div className="lbl">دورة النقدية CCC</div><div className="val">{instKpis.ccc == null ? '—' : `${num(instKpis.ccc, 0)} يوم`}</div><div className="hint">= DIO + DSO − DPO — الأقصر أفضل</div></div>
          <div className="stat"><div className="lbl">نفاذ البيع ٣٠ يوماً</div><div className="val">{instKpis.sellThrough30 == null ? '—' : `${num(instKpis.sellThrough30, 1)}٪`}</div><div className="hint">مباع ÷ (مباع + مخزون حالي)</div></div>
        </div>
        <p style={{ color: 'var(--muted)', fontSize: 12.5, lineHeight: 1.9, margin: '6px 0 0' }}>
          المنهجية: الدوران = تكلفة البضاعة المباعة ٣٠ يوماً ÷ متوسط المخزون بالتكلفة × ١٢. كل المقامات بالتكلفة لا بأسعار البيع (الخلط يضخّم النسبة بمقدار الهامش). DIO فوق ٤٥ يوماً يعني سيولة مجمدة في الرفوف.
        </p>
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>🧾 ضريبة القيمة المضافة — ملخص تقديري ({num(vat.rate, 0)}٪{vat.incl ? ' شامل الضريبة' : ' تُضاف للأسعار'})</h3>
        <p style={{ color: 'var(--muted)', fontSize: 13, lineHeight: 1.9, marginTop: 0 }}>
          ضريبة مخرجات مبيعاتك مقابل ضريبة مدفوعة مسجلة على المشتريات المستلمة — الصافي هو المستحق للدولة شهرياً، والسالب «رصيد دائن» يُرحّل. هذا تقدير من بيانات النظام لمتابعة سيولتك الضريبية — راجع محاسبك قبل أي إقرار رسمي.
        </p>
        <div className="tbl-wrap" style={{ maxHeight: 320, overflowY: 'auto' }}>
          <table>
            <thead><tr><th>الشهر</th><th>المبيعات</th><th>ضريبة المخرجات</th><th>المشتريات المستلمة</th><th>ضريبة مدفوعة</th><th>المستحق للدولة</th><th>حالة التوريد</th></tr></thead>
            <tbody>
              {vat.rows.map((r) => (
                <tr key={r.month}>
                  <td><b>{r.month}</b></td><td>{money(r.salesGross)}</td><td>{money(r.outputVat)}</td><td>{money(r.purchasesGross)}</td><td>{money(r.inputVat)}</td>
                  <td><span className={`badge ${r.netDue >= 0 ? 'red' : 'ok'}`}>{r.netDue >= 0 ? money(r.netDue) : `رصيد دائن ${money(Math.abs(r.netDue))}`}</span></td>
                  <td>{(db.settings.vatFiledMonths || []).includes(r.month) ? <span className="badge ok">✅ مورَّدة</span> : <button type="button" className="btn ghost sm" onClick={() => toggleVatFiled(r.month)}>تعليم كمورَّدة</button>}</td>
                </tr>
              ))}
              <tr><td><b>إجمالي {num(vat.rows.length, 0)} أشهر</b></td><td></td><td><b>{money(vat.totals.outputVat)}</b></td><td></td><td><b>{money(vat.totals.inputVat)}</b></td><td><b>{money(vat.totals.netDue)}</b></td></tr>
            </tbody>
          </table>
        </div>
      </div>

                  <div className="card">
        <h3 style={{ marginTop: 0 }}>🔐 قفل الفترة المحاسبية — إغلاق الشهر</h3>
        <p style={{ color: 'var(--muted)', fontSize: 13, lineHeight: 1.9, marginTop: 0 }}>
          بعد مراجعة الشهر وتسوياته أقفله محاسبياً: يمنع النظام ترحيل أي مصروف أو بند مالي بتاريخ داخل الشهر المقفل وحذف بنوده، فتبقى أرقامه مجمّدة كما اعتمدتها لمحاسبك. إعادة الفتح تتطلب رقم المدير وتُوثَّق تلقائياً في سجل التدقيق. عمود «الفحص» يحذّرك من النواقص قبل الإغلاق.
        </p>
        <div className="tbl-wrap"><table>
          <thead><tr><th>الشهر</th><th>فحص ما قبل الإغلاق</th><th>الحالة</th><th>إجراء</th></tr></thead>
          <tbody>
            {vat.rows.map((r) => {
              const closed = closedOf(r.month);
              const missing = closed ? [] : periodCloseChecklist(db, r.month).filter((c) => !c.ok);
              return (
                <tr key={r.month}>
                  <td><b>{r.month}</b></td>
                  <td>{closed ? <span style={{ color: 'var(--muted)' }}>—</span> : missing.length ? <span className="badge warn" title={missing.map((c) => `${c.label}${c.hint ? ` (${c.hint})` : ''}`).join(' · ')}>⚠️ ناقص: {missing.map((c) => c.label).join(' · ')}</span> : <span className="badge ok">✓ جاهز للإغلاق</span>}</td>
                  <td>{closed ? <span className="badge red">🔐 مقفلة{closed.by ? ` · ${closed.by}` : ''}</span> : <span className="badge grey">مفتوحة</span>}</td>
                  <td>{closed
                    ? <button type="button" className="btn ghost sm" onClick={() => { if (db.settings.managerPinHash) setReopenFor(r.month); else openPeriod(r.month); }}>🔓 إعادة فتح</button>
                    : <ConfirmButton label="🔐 إغلاق الشهر" className="btn sm" title={`إغلاق فترة ${r.month} محاسبياً؟`} text="سيمنع النظام ترحيل المصروفات والبنود المالية بتاريخ داخل هذا الشهر وحذف بنوده. يمكنك إعادة الفتح لاحقاً برقم المدير." onConfirm={() => closePeriod(r.month)} />}</td>
                </tr>
              );
            })}
          </tbody>
        </table></div>
        {reopenFor && <PinPromptModal hash={db.settings.managerPinHash} title="👨‍💼 إعادة فتح فترة محاسبية" sub={`إعادة فتح شهر ${reopenFor} تتطلب رقم المدير السري وستُوثَّق في سجل التدقيق.`} onClose={() => setReopenFor(null)} onUpgrade={upgradeManagerPin(mutate)} onSuccess={() => { const m = reopenFor; setReopenFor(null); openPeriod(m); }} />}
      </div>

<div className="card">
        <h3 style={{ marginTop: 0 }}>🔢 سلامة تسلسل أرقام الفواتير</h3>
        <p style={{ color: 'var(--muted)', fontSize: 13, lineHeight: 1.9, marginTop: 0 }}>
          أرقام الفواتير متسلسلة بلا فواصل في النظام السليم — أي رقم ناقص قد يعني فاتورة محذوفة أو مستنداً مفقوداً، والتكرار يعني خلل ترقيم. هذا الفحص يمسح كل فواتيرك الآن.
        </p>
        <div className="grid g4" style={{ marginBottom: 10 }}>
          <div className="stat"><div className="lbl">فواتير مرقمة</div><div className="val">{num(invAudit.count, 0)}</div><div className="hint">من {invAudit.min == null ? '—' : `INV-${invAudit.min}`} إلى {invAudit.max == null ? '—' : `INV-${invAudit.max}`}</div></div>
          <div className="stat gold"><div className="lbl">أرقام ناقصة</div><div className="val">{num(invAudit.missingCount, 0)}</div><div className="hint">{invAudit.missingCount === 0 ? 'التسلسل سليم ✓' : 'راجِع الفواتير الناقصة بالأسفل'}</div></div>
          <div className="stat"><div className="lbl">أرقام مكررة</div><div className="val">{num(invAudit.duplicates.length, 0)}</div><div className="hint">{invAudit.duplicates.length ? invAudit.duplicates.slice(0, 5).map((n) => `INV-${n}`).join('، ') : 'لا تكرار ✓'}</div></div>
        </div>
        {invAudit.missingSample.length > 0 && (
          <p style={{ fontSize: 12.5, margin: 0 }}><b>الناقص:</b> {invAudit.missingSample.map((n) => `INV-${n}`).join('، ')}{invAudit.missingCount > invAudit.missingSample.length ? ' …' : ''}</p>
        )}
      </div>

<div className="grid g4" style={{ marginBottom: 16 }}>
        <Stat label="صافي المبيعات بالفترة" value={money(net)} hint={`إجمالي قبل المرتجعات ${money(gross)}`} icon="💵" />
        <Stat label="صافي الربح التقديري" value={money(profit)} hint={`هامش: ${gross > 0 ? num((profit / gross) * 100, 1) : 0}٪ من المبيعات`} icon="📈" cls="gold" />
        <Stat label="عدد الفواتير / مرتجعات" value={`${sales.length} / ${rets.length}`} hint={sales.length ? `متوسط الفاتورة ${money(gross / sales.length)}` : ''} icon="🧾" cls="blue" />
        <Stat label="ضريبة القيمة المضافة بالفترة" value={money(taxTotal)} hint={`مصروفات الفترة: ${money(expInRange.reduce((a, e) => a + e.amount, 0))}`} icon="🏛️" cls="red" />
      </div>

      <Section notify={notify} storeName={db.settings.storeName} printDoc={printDoc} rangeLabel={range.label} title="📅 المبيعات اليومية" headers={['اليوم', 'فواتير', 'مبيعات إجمالية تقريبية', 'مرتجعات', 'صافي اليوم', 'ربح اليوم']}
        rows={byDay.map((d) => [fmtDate(d.day), d.count, money(d.total + d.ret), money(d.ret), money(d.total), money(d.profit)])} />

      <Section notify={notify} storeName={db.settings.storeName} printDoc={printDoc} rangeLabel={range.label} title="🏷️ أرباح الأصناف (مرتبة بالربح)" headers={['الصنف', 'المباع', 'الإيرادات', 'التكلفة', 'الربح', 'الهامش']}
        rows={byProduct.map((p) => [`${p.icon} ${p.name}`, num(p.qty, 1), money(p.rev), money(p.cost), money(p.profit), `${num(p.margin, 1)}٪`])} />

      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(340px,1fr))' }}>
        <Section notify={notify} storeName={db.settings.storeName} printDoc={printDoc} rangeLabel={range.label} title="🏆 الأكثر مبيعاً (بالكمية)" headers={['الصنف', 'الكمية', 'الإيرادات']}
          rows={[...byProduct].sort((a, b) => b.qty - a.qty).slice(0, 10).map((p) => [`${p.icon} ${p.name}`, num(p.qty, 1), money(p.rev)])} />
        <Section notify={notify} storeName={db.settings.storeName} printDoc={printDoc} rangeLabel={range.label} title="🐌 الأقل مبيعاً (بالكمية)" headers={['الصنف', 'الكمية', 'الإيرادات']}
          rows={[...byProduct].filter((p) => p.qty > 0).sort((a, b) => a.qty - b.qty).slice(0, 10).map((p) => [`${p.icon} ${p.name}`, num(p.qty, 1), money(p.rev)])} />
      </div>

      <Section notify={notify} storeName={db.settings.storeName} printDoc={printDoc} rangeLabel={range.label} title="🏭 تقييم المخزون حسب التصنيف" headers={['التصنيف', 'عدد الأصناف', 'الوحدات', 'القيمة بالتكلفة', 'القيمة بسعر البيع', 'ربح متوقع']}
        rows={byCategoryValue.map((r) => [r.cat, r.count, num(r.units, 0), money(r.atCost), money(r.atSale), money(r.atSale - r.atCost)])} />

      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(340px,1fr))' }}>
        <Section notify={notify} storeName={db.settings.storeName} printDoc={printDoc} rangeLabel={range.label} title="👥 أرصدة العملاء (الآجل)" headers={['العميل', 'الموبايل', 'المستحق عليه', 'النقاط']}
          rows={db.customers.filter((c) => c.balance > 0).sort((a, b) => b.balance - a.balance).map((c) => [c.name, c.phone || '—', money(c.balance), num(c.points, 0)])} />
        <Section notify={notify} storeName={db.settings.storeName} printDoc={printDoc} rangeLabel={range.label} title="🚚 أرصدة الموردين (المستحق لهم)" headers={['المورد', 'الموبايل', 'المستحق له']}
          rows={db.suppliers.filter((sp) => sp.balance > 0).sort((a, b) => b.balance - a.balance).map((sp) => [sp.name, sp.phone || '—', money(sp.balance)])} />
      </div>

      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(340px,1fr))' }}>
        <Section notify={notify} storeName={db.settings.storeName} printDoc={printDoc} rangeLabel={range.label} title="👔 أداء الكاشيرين بالفترة" headers={['الموظف', 'فواتير', 'صافي المبيعات', 'الربح']}
          rows={byCashier.filter((c) => c.count > 0).map((c) => [c.name, c.count, money(c.total), money(c.profit)])} />
        <Section notify={notify} storeName={db.settings.storeName} printDoc={printDoc} rangeLabel={range.label} title="💸 مصروفات الفترة حسب التصنيف" headers={['التصنيف', 'المبلغ']}
          rows={expByCat.map(([c, a]) => [c, money(a)])} />
      </div>

      <div className="alertbox ok">📌 ملاحظة الأرباح: تُحسب بعد خصم تكلفة البضاعة المباعة (سعر الشراء المسجل لكل صنف) ونسبة الخصم المؤثرة على الفاتورة — كلما حدّثت أسعار الشراء من أوامر الشراء كان التقرير أدق.</div>
    </div>
  );
}
