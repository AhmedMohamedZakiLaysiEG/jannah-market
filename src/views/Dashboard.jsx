import { useMemo, useState, cloneElement } from 'react';
import { money, num, todayStr, addDays, fmtDate, dayStrOf, productAlerts, daysUntil } from '../lib/utils.js';
import { Stat, Empty, ProgressRing, AnimatedBar } from '../components/ui.jsx';
import LiveClock from '../components/LiveClock.jsx';
import { analyzeStore } from '../lib/analyses.js';
import { dataHealth } from '../lib/health.js';
import { buildAlerts } from '../lib/alerts.js';
import { DndContext, PointerSensor, KeyboardSensor, useSensor, useSensors, closestCenter } from '@dnd-kit/core';
import { SortableContext, useSortable, arrayMove, rectSortingStrategy, sortableKeyboardCoordinates } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';

const LEVEL_ICON = { urgent: '🔴', important: '🟠', opportunity: '💡', ok: '✅' };

// ترتيب بطاقات اللوحة (2.64): وضع تحرير بالسحب عبر dnd-kit — يُحفظ على الجهاز فقط
const TILE_IDS = ['salesToday', 'profitToday', 'monthSales', 'productsCount', 'stockValue', 'treasury', 'debtCustomers', 'paySuppliers', 'health', 'lowStock', 'expired'];
const DASH_ORDER_KEY = 'jm-dash-order-v1';
function loadDashOrder() {
  try {
    const raw = JSON.parse(localStorage.getItem(DASH_ORDER_KEY) || '[]');
    const valid = TILE_IDS.filter((id) => Array.isArray(raw) && raw.includes(id));
    return [...valid, ...TILE_IDS.filter((id) => !valid.includes(id))];
  } catch { return [...TILE_IDS]; }
}
function saveDashOrder(ids) { try { localStorage.setItem(DASH_ORDER_KEY, JSON.stringify(ids)); } catch { /* noop */ } }

function SortableTile({ id, arranging, children }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id, disabled: !arranging });
  return (
    <div ref={setNodeRef} className="dash-sort-wrap" style={{ transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.55 : 1, zIndex: isDragging ? 6 : undefined }}>
      {arranging && (
        <button type="button" className="drag-handle" {...attributes} {...listeners} aria-label="اسحب لإعادة ترتيب البطاقة">⠿</button>
      )}
      {arranging ? cloneElement(children, { onClick: undefined }) : children}
    </div>
  );
}

export default function Dashboard({ db, go, askJanna }) {
  const today = todayStr();
  const [arranging, setArranging] = useState(false);
  const [order, setOrder] = useState(() => loadDashOrder());
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const onDragEnd = ({ active, over }) => {
    if (!over || active.id === over.id) return;
    setOrder((prev) => {
      const next = arrayMove(prev, prev.indexOf(active.id), prev.indexOf(over.id));
      saveDashOrder(next);
      return next;
    });
  };
  const monthPrefix = today.slice(0, 7);
  const health = useMemo(() => { try { return dataHealth(db); } catch { return null; } }, [db]);

  const data = useMemo(() => {
    const sold = db.sales.filter((s) => s.type === 'sale');
    const rets = db.sales.filter((s) => s.type === 'return');
    const netOf = (list) => list.reduce((a, s) => a + (s.type === 'return' ? -Math.abs(s.total) : s.total), 0);
    const profitOf = (list) => list.reduce((a, s) => a + (s.type === 'return' ? -Math.abs(s.profit || 0) : (s.profit || 0)), 0);
    const dayOf = (s) => dayStrOf(s.date);
    const todaySales = sold.filter((s) => dayOf(s) === today);
    const todayRets = rets.filter((s) => dayOf(s) === today);
    const monthSales = sold.filter((s) => dayOf(s).startsWith(monthPrefix));
    const monthRets = rets.filter((s) => dayOf(s).startsWith(monthPrefix));
    const stockValueCost = db.products.reduce((a, p) => a + p.stock * (p.cost || 0), 0);
    const stockValueSale = db.products.reduce((a, p) => a + p.stock * (p.price || 0), 0);
    const low = db.products.filter((p) => p.active !== false && productAlerts(p).length);
    const days = [];
    for (let d = 6; d >= 0; d--) {
      const day = addDays(today, -d);
      const v = netOf(db.sales.filter((s) => dayOf(s) === day));
      days.push({ day, v, pv: profitOf(db.sales.filter((s) => dayOf(s) === day)), label: d === 0 ? 'اليوم' : new Intl.DateTimeFormat('ar-EG', { weekday: 'short' }).format(new Date(day + 'T12:00:00')) });
    }
    const agg = new Map();
    const iconById = new Map(db.products.map((p) => [p.id, p.icon || '📦']));
    const addTop = (s, sign) => s.items.forEach((it) => {
      const cur = agg.get(it.productId) || { name: it.name, qty: 0, rev: 0, icon: iconById.get(it.productId) || '📦' };
      cur.qty += sign * (Number(it.qty) || 0); cur.rev += sign * (it.qty || 0) * (it.price || 0);
      agg.set(it.productId, cur);
    });
    sold.forEach((s) => addTop(s, 1));
    rets.forEach((s) => addTop(s, -1));
    const top = [...agg.values()].sort((a, b) => b.rev - a.rev).slice(0, 6);
    const cashSales = [...todaySales, ...todayRets].filter((s) => s.payment === 'نقدي').reduce((a, s) => a + (s.type === 'return' ? -Math.abs(s.total) : s.total), 0);
    const expensesToday = db.expenses.filter((e) => e.date === today && e.method === 'من الخزنة').reduce((a, e) => a + (e.kind === 'إيراد' ? -e.amount : e.amount), 0);
    const debtCustomers = db.customers.filter((c) => c.balance > 0).reduce((a, c) => a + c.balance, 0);
    const paySuppliers = db.suppliers.reduce((a, s) => a + Math.max(0, s.balance || 0), 0);
    const monthlyTarget = Number(db.settings.monthlyTarget) || 0;
    const monthNetVal = netOf([...monthSales, ...monthRets]);
    const monthProfitVal = profitOf([...monthSales, ...monthRets]);
    const targetPct = monthlyTarget > 0 ? Math.round((monthNetVal / monthlyTarget) * 100) : 0;
    const monthMarginPct = monthNetVal > 0 ? Math.round((monthProfitVal / monthNetVal) * 1000) / 10 : 0;
    return { todayNet: netOf([...todaySales, ...todayRets]), todayProfit: profitOf([...todaySales, ...todayRets]), todayCount: todaySales.length, monthNet: netOf([...monthSales, ...monthRets]), monthProfit: profitOf([...monthSales, ...monthRets]), stockValueCost, stockValueSale, low, days, top, cashSales, expensesToday, debtCustomers, paySuppliers, monthlyTarget, targetPct: Math.min(100, targetPct), monthMarginPct, lastSales: [...sold].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6), sparkSales: days.map((d) => d.v), sparkProfit: days.map((d) => d.pv) };
  }, [db, today, monthPrefix]);

  const maxDay = Math.max(...data.days.map((d) => d.v), 1);
  const hourNow = new Date().getHours();
  const greeting = hourNow < 12 ? 'صباح الخير' : hourNow < 18 ? 'نهارك سعيد' : 'مساء الخير';
  const todayLong = new Intl.DateTimeFormat('ar-EG', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
  const analysis = useMemo(() => analyzeStore(db), [db]);
  const alerts = useMemo(() => buildAlerts(db), [db]);

  const pendingApprovals = (db.purchases || []).filter((p) => p.status === 'بانتظار الاعتماد').length;

  const tileById = {
    salesToday: <Stat onClick={() => go('sales')} label="مبيعات اليوم (صافي)" value={money(data.todayNet)} hint={`${data.todayCount} فاتورة اليوم`} icon="💵" spark={data.sparkSales} />,
    profitToday: <Stat onClick={() => go('reports')} label="ربح اليوم التقديري" value={money(data.todayProfit)} hint="بعد خصم تكلفة البضاعة" icon="📈" cls="gold" spark={data.sparkProfit} />,
    monthSales: <Stat onClick={() => go('reports')} label="مبيعات هذا الشهر" value={money(data.monthNet)} hint={`ربح الشهر: ${money(data.monthProfit)}`} icon="🗓️" cls="blue" />,
    productsCount: <Stat onClick={() => go('products')} label="عدد الأصناف" value={num(db.products.filter((p) => p.active !== false).length, 0)} hint={`${num(db.products.reduce((a, p) => a + p.stock, 0), 0)} وحدة في المخزون`} icon="📦" />,
    stockValue: <Stat onClick={() => go('inventory')} label="قيمة المخزون (بالتكلفة)" value={money(data.stockValueCost)} hint={`بسعر البيع: ${money(data.stockValueSale)}`} icon="🏭" cls="blue" />,
    treasury: <Stat onClick={() => go('treasury')} label="خزنة اليوم (نقدي)" value={money(data.cashSales - data.expensesToday)} hint={`مصروفات اليوم: ${money(data.expensesToday)}`} icon="🧾" cls="gold" />,
    debtCustomers: <Stat onClick={() => go('people')} label="آجل على العملاء" value={money(data.debtCustomers)} hint={`${db.customers.filter((c) => c.balance > 0).length} عميل مديون`} icon="👥" cls="red" />,
    paySuppliers: <Stat onClick={() => go('people')} label="مستحق للموردين" value={money(data.paySuppliers)} hint={`${db.suppliers.length} مورد`} icon="🚚" />,
    health: <Stat onClick={() => go('settings')} label="صحة البيانات" value={health ? `${num(health.score, 0)}٪` : '—'} hint={health ? (health.issues.length ? `${num(health.issues.length, 0)} ملاحظة للمراجعة` : 'متسقة بالكامل ✓') : 'جارٍ الفحص'} icon="🩺" cls={health && health.score < 70 ? 'red' : 'gold'} />,
    lowStock: <Stat onClick={() => go('products')} label="أصناف تحتاج طلب" value={num(db.products.filter((p) => p.active !== false && productAlerts(p).length).length, 0)} hint="عند حد إعادة الطلب أو تحته" icon="📦" cls="red" />,
    expired: <Stat onClick={() => go('inventory')} label="منتهي الصلاحية" value={num(db.products.filter((p) => p.active !== false && p.expiry && daysUntil(p.expiry) < 0 && Number(p.stock) > 0).length, 0)} hint="أصناف مخزنة تجاوزت صلاحيتها" icon="⏰" cls="red" />,
  };

  return (
    <div>
      <LiveClock />
      <div className="spread dash-hero" style={{ margin: '4px 0 14px', flexWrap: 'wrap', gap: 8 }}>
        <div>
          <div className="dash-greet-t" style={{ fontSize: 21, fontWeight: 900, lineHeight: 1.35 }}>{greeting} {hourNow < 12 ? '☀️' : hourNow < 18 ? '🌤️' : '🌙'} — {db.settings.storeName || 'جنة ماركت'}</div>
          <div className="dash-greet-s" style={{ color: 'var(--muted)', fontSize: 13 }}>{todayLong}{data.todayCount > 0 ? ` · ${num(data.todayCount, 0)} فاتورة اليوم بمبيعات ${money(data.todayNet)}` : ' · يوم جديد مليء بالخير 🌿'}</div>
        </div>
        {data.monthlyTarget > 0 && data.targetPct >= 100 && <span className="badge gold" style={{ fontSize: 13, padding: '6px 12px' }}>🎉 حققت هدف الشهر!</span>}
      </div>
      {pendingApprovals > 0 && (
        <div className="alertbox warn" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', marginBottom: 16 }}>
          <span>👨‍💼 <b>بانتظار اعتمادك: {num(pendingApprovals, 0)} أمر شراء</b> — راجِع واعتمِد من المشتريات قبل الاستلام وتحديث المخزون.</span>
          <button type="button" className="btn gold sm" onClick={() => go('purchases')}>مراجعة الاعتمادات</button>
        </div>
      )}
      {db.products.length === 0 && (
        <div className="card" style={{ border: '2px dashed var(--gold)', background: 'var(--gold-soft)' }}>
          <h3 style={{ marginTop: 0 }}><span className="acc-ic" aria-hidden="true">👋</span> <span>أهلاً بك في جنة ماركت — التطبيق فارغ الآن بالكامل</span></h3>
          <p style={{ color: 'var(--ink)', lineHeight: 1.9, marginTop: 0 }}>ابدأ بإضافة موظف الكاشير وأصنافك، ثم يمكنك البيع فوراً من شاشة الكاشير.</p>
          <div className="row">
            <button type="button" className="btn" onClick={() => go('employees')}>👔 أولاً: إضافة موظف كاشير</button>
            <button type="button" className="btn gold" onClick={() => go('products')}>📦 إضافة أول صنف</button>
            <button type="button" className="btn ghost" onClick={() => go('purchases')}>🚚 تسجيل أول استلام بضاعة</button>
          </div>
        </div>
      )}
      <div className="arrange-bar">
        <button type="button" className={`btn sm ${arranging ? 'gold' : 'ghost'}`} onClick={() => setArranging((a) => !a)}>{arranging ? '✓ تم الترتيب' : '⇅ رتّب البطاقات'}</button>
        {arranging && <span className="hint-note">اسحب مقبض ⠿ في أي بطاقة لإعادة ترتيبها — يُحفظ الترتيب على هذا الجهاز</span>}
      </div>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={order} strategy={rectSortingStrategy}>
          <div className="grid g4 dash-stats stagger" style={{ marginBottom: 16 }}>
            {order.map((id) => (
              <SortableTile key={id} id={id} arranging={arranging}>{tileById[id]}</SortableTile>
            ))}
          </div>
        </SortableContext>
      </DndContext>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="spread">
          <h3 style={{ margin: 0 }}><span className="acc-ic" aria-hidden="true">🎯</span> <span>إدارة الشهر بالأهداف والأرقام</span></h3>
          {data.monthlyTarget > 0
            ? <span style={{ fontSize: 13.5 }}>تحقق الهدف: <b>{num(data.targetPct, 0)}٪</b> من {money(data.monthlyTarget)}</span>
            : <button type="button" className="btn ghost sm" onClick={() => go('settings')}>حدّد هدف مبيعات شهري من الإعدادات ←</button>}
        </div>
        {data.monthlyTarget > 0 && (
          <div className="spread" style={{ marginTop: 12, flexWrap: 'wrap', gap: 16, alignItems: 'center' }}>
            <ProgressRing value={data.monthNet} max={data.monthlyTarget} size={84} thickness={9} label={`${num(data.targetPct, 0)}٪`} sub="من الهدف" color="var(--green)" icon="🎯" />
            <div style={{ flex: 1, minWidth: 220 }}>
              <AnimatedBar value={data.monthNet} max={data.monthlyTarget} height={12} />
              <div className="spread" style={{ marginTop: 8, fontSize: 13.5, color: 'var(--muted)', flexWrap: 'wrap', gap: 8 }}>
                <span>مبيعات هذا الشهر (صافي): <b style={{ color: 'var(--ink)' }}>{money(data.monthNet)}</b></span>
                <span>ربح الشهر: <b style={{ color: 'var(--ink)' }}>{money(data.monthProfit)}</b></span>
                <span>هامش الربح: <b style={{ color: 'var(--ink)' }}>{num(data.monthMarginPct, 1)}٪</b></span>
                <span>قيمة المخزون: <b style={{ color: 'var(--ink)' }}>{money(data.stockValueCost)}</b></span>
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(320px,1fr))' }}>
        <div className="card" style={{ marginBottom: 0 }}>
          <h3><span className="acc-ic" aria-hidden="true">📊</span> <span>مبيعات آخر ٧ أيام</span></h3>
          <div className="chart">
            {data.days.map((d, i) => (
              <div className="col" key={d.day} title={`${fmtDate(d.day)}: ${money(d.v)}`} style={{ animation: `riseIn .5s var(--ease-out) ${0.04 * i}s backwards` }}>
                <div className="v">{d.v >= 1000 ? `${num(d.v / 1000, 1)}K` : num(d.v, 0)}</div>
                <div className={`bar ${d.day === today ? 'today' : ''}`} style={{ height: `${Math.max(3, (d.v / maxDay) * 118)}px` }} />
                <div className="d">{d.label}</div>
              </div>
            ))}
          </div>
          <div className="spread" style={{ marginTop: 10, fontSize: 13, color: 'var(--muted)' }}>
            <span>إجمالي الأسبوع: <b>{money(data.days.reduce((a, d) => a + d.v, 0))}</b></span>
            <button type="button" className="btn ghost sm" onClick={() => go('reports')}>كل التقارير ←</button>
          </div>
        </div>

        <div className="card" style={{ marginBottom: 0 }}>
          <h3><span className="acc-ic" aria-hidden="true">🏆</span> <span>الأكثر مبيعاً</span></h3>
          {data.top.length === 0 ? <Empty icon="🛒" text="لا توجد مبيعات بعد — ابدأ من شاشة الكاشير" /> : (
            <div className="stagger">
              {data.top.map((t, i) => (
            <div className="leader" key={i}>
              <div className={'rk' + (i === 0 ? ' medal1' : i === 1 ? ' medal2' : i === 2 ? ' medal3' : '')}>{i + 1}</div>
              <div style={{ fontSize: 22 }}>{t.icon}</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: 14, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.name}</div>
                <div style={{ fontSize: 12, color: 'var(--muted)' }}>بيع {num(t.qty, 1)} وحدة</div>
              </div>
              <b>{money(t.rev)}</b>
            </div>
          ))}
            </div>
          )}
        </div>
      </div>

      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(320px,1fr))', marginTop: 16 }}>
        <div className="card" style={{ marginBottom: 0 }}>
          <div className="spread"><h3 style={{ margin: 0 }}><span className="acc-ic" aria-hidden="true">🚨</span> <span>مركز التنبيهات ({data.low.length})</span></h3>
            <button type="button" className="btn ghost sm" onClick={() => go('inventory')}>المخزون ←</button></div>
          {alerts.length > 0 && (
            <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
              {alerts.slice(0, 6).map((a, i) => (
                <button key={i} type="button" className="spread alert-row" style={{ background: 'var(--warn-bg)', border: '1px solid var(--line)', borderRadius: 11, padding: '8px 12px', width: '100%', textAlign: 'start', cursor: 'pointer' }} onClick={() => go(a.view)}>
                  <span style={{ fontSize: 13.5 }}>{a.icon} {a.text}</span>
                  <span className={`badge ${a.sev === 'red' ? 'red' : a.sev === 'warn' ? 'warn' : 'grey'}`}>فتح ←</span>
                </button>
              ))}
            </div>
          )}
          {data.low.length === 0 ? <Empty icon="✅" text="لا توجد تنبيهات — المخزون والصلاحية بأمان" /> : (
            <div className="stagger" style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
              {data.low.slice(0, 8).map((p) => (
                <div key={p.id} className="spread alert-row" style={{ background: 'var(--warn-bg)', border: '1px solid var(--line)', borderRadius: 11, padding: '8px 12px' }}>
                  <span>{p.icon || '📦'} <b style={{ fontSize: 14 }}>{p.name}</b></span>
                  <span>
                    {productAlerts(p).map((a, i) => <span key={i} className={`badge ${a.type === 'out' || a.type === 'expired' ? 'red' : 'warn'}`} style={{ marginInlineStart: 4 }}>{a.label}</span>)}
                  </span>
                </div>
              ))}
              {data.low.length > 8 && <div style={{ fontSize: 13, color: 'var(--muted)' }}>وتنبيهات أخرى ({data.low.length - 8}) في شاشة المخزون…</div>}
            </div>
          )}
        </div>

        <div className="card" style={{ marginBottom: 0 }}>
          <div className="spread"><h3 style={{ margin: 0 }}><span className="acc-ic" aria-hidden="true">🧾</span> <span>أحدث الفواتير</span></h3>
            <button type="button" className="btn ghost sm" onClick={() => go('sales')}>كل الفواتير ←</button></div>
          <div className="tbl-wrap" style={{ marginTop: 8 }}>
            <table>
              <thead><tr><th>رقم</th><th>الوقت</th><th>الدفع</th><th>الإجمالي</th></tr></thead>
              <tbody>
                {data.lastSales.map((s, i) => (
                  <tr key={s.id} style={{ animation: `riseIn .4s var(--ease-out) ${0.04 * i}s backwards` }}><td><b>{s.invoiceNo}</b></td><td>{fmtDate(s.date)}</td><td>{s.payment}</td><td><b>{money(s.total)}</b></td></tr>
                ))}
                {data.lastSales.length === 0 && <tr><td colSpan={4}><Empty text="لا فواتير بعد" /></td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <div className="spread">
          <h3 style={{ margin: 0 }}>📊 تحليل «جنة» الشامل للمتجر
            {analysis.health && <span style={{ marginInlineStart: 8, fontSize: 12, background: 'var(--ok-bg)', color: 'var(--ok)', borderRadius: 999, padding: '2px 10px', fontWeight: 700 }}>نقاط الصحة: {num(analysis.health.score, 0)}/١٠٠ · {analysis.health.label}</span>}
          </h3>
          <button type="button" className="btn ghost sm" onClick={() => (askJanna ? askJanna('حللي متجري كله: المبيعات والمخزون والآجل والسيولة، وقوليلي أهم أولويات التطوير وخطة عملية') : go('assistant'))}>💬 خطتي مع جنة ←</button>
        </div>
        <p style={{ fontSize: 12.5, color: 'var(--muted)', margin: '6px 0 0' }}>تحليل منظم بيتجدد مع كل حركة في بياناتك — مبيعات وأرباح، منتجات ومخزون وصلاحية، آجل عملاء، موردون وسيولة، وفريق — مرتب بالأولوية: 🔴 عاجل ثم 🟠 مهم ثم 💡 فرصة.</p>
        <div className="stagger" style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
          {analysis.topActions.map((pt, i) => (
            <div key={i} className="spread insight-row" style={{ background: pt.level === 'urgent' ? 'var(--danger-bg)' : 'var(--ok-bg)', border: '1px solid var(--line)', borderRadius: 11, padding: '9px 12px', alignItems: 'flex-start' }}>
              <span style={{ fontSize: 14, lineHeight: 1.7 }}><b>{LEVEL_ICON[pt.level]} {pt.title}</b> — {pt.detail}</span>
            </div>
          ))}
        </div>
        {analysis.points.length > analysis.topActions.length && (
          <p style={{ fontSize: 12.5, color: 'var(--muted)', margin: '8px 0 0' }}>وعندك {num(analysis.points.length - analysis.topActions.length, 0)} نقطة تانية هتلاقيها في التحليل الكامل مع «جنة» ←</p>
        )}
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <h3><span className="acc-ic" aria-hidden="true">⚡</span> <span>إجراءات سريعة</span></h3>
        <div className="row qa-grid stagger">
          <button type="button" className="btn qa-btn" onClick={() => go('pos')}>🛒 فتح الكاشير POS</button>
          <button type="button" className="btn gold qa-btn" onClick={() => go('purchases')}>➕ استلام بضاعة / أمر شراء</button>
          <button type="button" className="btn ghost qa-btn" onClick={() => go('products')}>📦 إضافة صنف جديد</button>
          <button type="button" className="btn ghost qa-btn" onClick={() => go('treasury')}>💰 تسجيل مصروف / دفع مورد</button>
          <button type="button" className="btn ghost qa-btn" onClick={() => go('reports')}>📑 تقرير اليوم وإقفال الوردية</button>
        </div>
      </div>
    </div>
  );
}
