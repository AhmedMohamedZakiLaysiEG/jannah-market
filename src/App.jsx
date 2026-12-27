import { useEffect, useMemo, useRef, useState } from 'react';
import { seedDB, EXISTING_KEY } from './lib/data.js';
import { productAlerts } from './lib/utils.js';
import Dashboard from './views/Dashboard.jsx';
import POS from './views/POS.jsx';
import Products from './views/Products.jsx';
import Inventory from './views/Inventory.jsx';
import Purchases from './views/Purchases.jsx';
import Sales from './views/Sales.jsx';
import People from './views/People.jsx';
import Employees from './views/Employees.jsx';
import Finance from './views/Finance.jsx';
import Reports from './views/Reports.jsx';
import Settings from './views/Settings.jsx';
import { Receipt, InvoiceA4, LabelsSheet } from './components/ui.jsx';

const loadDB = () => {
  try {
    const raw = localStorage.getItem(EXISTING_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.settings && Array.isArray(parsed.products)) return parsed;
    }
  } catch { /* start fresh */ }
  return seedDB();
};

const NAV = [
  { id: 'dashboard', icon: '🏠', label: 'لوحة التحكم' },
  { id: 'pos', icon: '🛒', label: 'الكاشير POS' },
  { id: 'products', icon: '📦', label: 'الأصناف والتصنيفات' },
  { id: 'inventory', icon: '🏭', label: 'المخزون والصـلاحية' },
  { id: 'purchases', icon: '🚚', label: 'المشتريات' },
  { id: 'sales', icon: '🧾', label: 'المبيعات والمرتجعات' },
  { id: 'people', icon: '👥', label: 'العملاء والموردون' },
  { id: 'employees', icon: '👔', label: 'الموظفون والورديات' },
  { id: 'treasury', icon: '💰', label: 'الخزينة والمصروفات' },
  { id: 'reports', icon: '📊', label: 'التقارير والأرباح' },
  { id: 'settings', icon: '⚙️', label: 'الإعدادات والنسخ الاحتياطي' },
];

const TITLES = {
  dashboard: ['لوحة تحكم جنة ماركت', 'نظرة شاملة على المبيعات والمخزون والتنبيهات اليومية'],
  pos: ['نقطة البيع (الكاشير)', 'بيع سريع بالباركود — نقدي وبطاقة ومحفظة وآجل — مع طباعة فورية'],
  products: ['الأصناف والتصنيفات', 'كتالوج المنتجات وأسعار البيع والجملة والشراء وطباعة ملصقات الباركود'],
  inventory: ['المخزون والصلاحية', 'جرد فعلي وتسويات موثقة وتنبيهات نفاد وقرب انتهاء الصلاحية'],
  purchases: ['المشتريات والموردون', 'أوامر شراء واستلام يحدّث المخزون والتكلفة تلقائياً وسداد للموردين'],
  sales: ['المبيعات والمرتجعات', 'سجل الفواتير كاملاً مع إعادة طباعة ومرتجعات تعيد البضاعة للمخزون'],
  people: ['العملاء والموردون', 'حسابات آجل ونقاط ولاء وحدود ائتمان وكشوف حساب مفصلة'],
  employees: ['الموظفون والورديات', 'طاقم العمل والحضور اليومي وإقفال الوردية (تقرير Z) لكل كاشير'],
  treasury: ['الخزنة والمصروفات', 'رصيد نقدي لحظي من المبيعات والدفعات والمصروفات'],
  reports: ['التقارير والأرباح', 'مبيعات وأرباح الأصناف وتقييم المخزون وأرصدة العملاء والموردين — تصدير وطباعة'],
  settings: ['الإعدادات', 'بيانات المتجر والضريبة ونقاط الولاء وأكواد الخصم والنسخ الاحتياطي'],
};

export default function App() {
  const [db, setDb] = useState(loadDB);
  const [view, setView] = useState('dashboard');
  const [toasts, setToasts] = useState([]);
  const [print, setPrint] = useState(null);
  const toastId = useRef(0);

  useEffect(() => {
    try { localStorage.setItem(EXISTING_KEY, JSON.stringify(db)); } catch { /* storage full */ }
  }, [db]);

  const notify = (msg, kind = 'ok') => {
    const id = ++toastId.current;
    setToasts((t) => [...t, { id, msg, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3800);
  };

  const mutate = (recipe) => setDb((prev) => {
    const draft = structuredClone(prev);
    recipe(draft);
    return draft;
  });

  const replaceDB = (newDb) => setDb(newDb);

  const go = (v) => { setView(v); window.scrollTo({ top: 0, behavior: 'smooth' }); };

  const printDoc = (kind, payload) => {
    setPrint({ kind, payload, nonce: Date.now() });
    setTimeout(() => { try { window.print(); } catch { /* print unavailable in preview */ } }, 400);
  };

  const lowCount = useMemo(() => db.products.filter((p) => p.active !== false && productAlerts(p).length).length, [db.products]);
  const pendingPO = db.purchases.filter((p) => p.status === 'قيد الانتظار').length;
  const badges = { inventory: lowCount, purchases: pendingPO };

  const common = { db, mutate, notify, printDoc, go };

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="logo">🛒</div>
          <div>
            <h1>{db.settings.storeName || 'جنة ماركت'}</h1>
            <small>نظام إدارة السوبر ماركت المتكامل</small>
          </div>
        </div>
        <nav className="nav">
          {NAV.map((n) => (
            <button key={n.id} className={view === n.id ? 'active' : ''} onClick={() => go(n.id)}>
              <span className="ic">{n.icon}</span>
              <span>{n.label}</span>
              {badges[n.id] > 0 && <span className="badge">{badges[n.id]}</span>}
            </button>
          ))}
        </nav>
        <div className="foot">
          {db.settings.address}<br />
          {db.settings.phone && <>📞 <span dir="ltr">{db.settings.phone}</span><br /></>}
          ضريبة القيمة المضافة: {db.settings.taxRate}٪<br />
          يعمل بالكامل بدون إنترنت بعد التثبيت 📱
        </div>
      </aside>

      <main className="main">
        <div className="topbar">
          <div>
            <h2>{TITLES[view][0]}</h2>
            <div className="sub">{TITLES[view][1]}</div>
          </div>
          <button className="btn gold" onClick={() => go('pos')}>🛒 كاشير سريع</button>
        </div>

        {view === 'dashboard' && <Dashboard {...common} />}
        {view === 'pos' && <POS {...common} />}
        {view === 'products' && <Products {...common} />}
        {view === 'inventory' && <Inventory {...common} />}
        {view === 'purchases' && <Purchases {...common} />}
        {view === 'sales' && <Sales {...common} />}
        {view === 'people' && <People {...common} />}
        {view === 'employees' && <Employees {...common} />}
        {view === 'treasury' && <Finance {...common} />}
        {view === 'reports' && <Reports {...common} />}
        {view === 'settings' && <Settings {...common} replaceDB={replaceDB} />}
      </main>

      <div className="toast-wrap">
        {toasts.map((t) => <div key={t.id} className={`toast ${t.kind === 'err' ? 'err' : ''}`}>{t.msg}</div>)}
      </div>

      <div className="print-area" key={print?.nonce || 0}>
        {print?.kind === 'receipt' && <Receipt db={db} sale={print.payload} />}
        {print?.kind === 'invoice' && <InvoiceA4 db={db} sale={print.payload} />}
        {print?.kind === 'labels' && <LabelsSheet db={db} items={print.payload} />}
        {print?.kind === 'report' && (
          <div className="a4">
            <h4>{print.payload.title}</h4>
            <div style={{ color: '#555', fontSize: 12, marginBottom: 10 }}>{db.settings.storeName} · {db.settings.phone}</div>
            <table>
              <thead><tr>{print.payload.headers.map((h) => <th key={h}>{h}</th>)}</tr></thead>
              <tbody>
                {print.payload.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
