import { Component, useEffect, useMemo, useRef, useState } from 'react';
import { seedDB, normalizeDB, purgeDemoData, EXISTING_KEY } from './lib/data.js';
import { getSyncState, saveSyncState, genStoreId, genDeviceId, normalizeStoreCode, isValidStoreCode, codeFromHash, fingerprint, fetchRemote, pushRemote } from './lib/sync.js';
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

const cloneDB = (v) => (typeof structuredClone === 'function' ? structuredClone(v) : JSON.parse(JSON.stringify(v)));

const loadDB = () => {
  try {
    const raw = localStorage.getItem(EXISTING_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        const db = normalizeDB(parsed);
        // One-time removal of the pre-1.0.2 demo dataset (user-added data is kept).
        if (!db.settings.demoPurged) { purgeDemoData(db); db.settings.demoPurged = true; }
        // One-time migrations from pre-1.0.1 storage keys (attendance & held bills
        // used to live outside the main DB and were missing from backups).
        try {
          if (!Object.keys(db.attendance).length) {
            const legacy = JSON.parse(localStorage.getItem('jannah-attendance-v1') || '{}');
            if (legacy && typeof legacy === 'object') db.attendance = legacy;
          }
          if (!db.heldBills.length) {
            const held = JSON.parse(localStorage.getItem('jannah-held') || '[]');
            if (Array.isArray(held) && held.length) db.heldBills = held;
          }
        } catch { /* legacy data unreadable — ignore */ }
        return db;
      }
    }
  } catch { /* start fresh */ }
  return normalizeDB(seedDB());
};

class ErrorBoundary extends Component {
  state = { err: null };
  static getDerivedStateFromError(err) { return { err }; }
  componentDidCatch(err) { console.error('View error:', err); }
  render() {
    if (!this.state.err) return this.props.children;
    return (
      <div className="card" style={{ textAlign: 'center', padding: 40 }}>
        <div style={{ fontSize: 48 }}>⚠️</div>
        <h3>حدث خطأ غير متوقع في هذه الشاشة</h3>
        <p style={{ color: 'var(--muted)' }}>بياناتك محفوظة كما هي — جرّب الشاشات الأخرى، أو أعد تحميل التطبيق.</p>
        <div className="row" style={{ justifyContent: 'center' }}>
          <button className="btn" onClick={() => this.setState({ err: null })}>↩️ المحاولة مرة أخرى</button>
          <button className="btn ghost" onClick={() => window.location.reload()}>🔄 إعادة تحميل التطبيق</button>
        </div>
      </div>
    );
  }
}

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
  settings: ['الإعدادات', 'بيانات المتجر والضريبة والمزامنة السحابية بين الموبايل والموقع وأكواد الخصم والنسخ الاحتياطي'],
};

export default function App() {
  const [db, setDb] = useState(loadDB);
  const dbRef = useRef(db);
  const [view, setView] = useState('dashboard');
  const [toasts, setToasts] = useState([]);
  const [print, setPrint] = useState(null);
  const toastId = useRef(0);
  const storageWarned = useRef(false);
  const printTimer = useRef(null);

  // ---- Cloud sync (phone APK <-> web app) ----
  const [syncInfo, setSyncInfo] = useState(() => getSyncState());
  const [syncStatus, setSyncStatus] = useState(() => (getSyncState().enabled ? 'syncing' : 'off'));
  const [pendingCode] = useState(() => codeFromHash());
  const syncInfoRef = useRef(syncInfo);
  const lastSyncedRef = useRef(null);
  const lastLocalEditRef = useRef(0);
  const syncTimerRef = useRef(null);
  const syncInFlightRef = useRef(false);
  const syncNowRef = useRef(null);

  useEffect(() => {
    try { localStorage.setItem(EXISTING_KEY, JSON.stringify(db)); }
    catch {
      if (!storageWarned.current) {
        storageWarned.current = true;
        const id = ++toastId.current;
        setToasts((t) => [...t, { id, msg: '⚠️ مساحة التخزين ممتلئة على الجهاز — لم تُحفظ آخر التعديلات! نزّل نسخة احتياطية من الإعدادات.', kind: 'err' }]);
      }
    }
    // Schedule a cloud upload when local data diverges from the synced copy.
    if (syncInfoRef.current.enabled) {
      const ser = JSON.stringify(db);
      if (ser !== lastSyncedRef.current) {
        lastLocalEditRef.current = Date.now();
        if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
        syncTimerRef.current = setTimeout(() => { void syncNowRef.current?.(); }, 1500);
      }
    }
  }, [db]);

  const notify = (msg, kind = 'ok') => {
    const id = ++toastId.current;
    setToasts((t) => [...t, { id, msg, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3800);
  };

  // Synchronous mutation: recipes run NOW against the latest snapshot, so
  // callers can safely read counters/flags they set inside the recipe.
  // (Previously recipes ran later inside React's updater, so e.g. "changed"
  // counts in stocktake/import were still 0 when the toast was shown.)
  const mutate = (recipe) => {
    const draft = cloneDB(dbRef.current);
    recipe(draft);
    dbRef.current = draft;
    setDb(draft);
  };

  const replaceDB = (newDb) => {
    const normalized = normalizeDB(cloneDB(newDb));
    if (!normalized.settings.demoPurged) { purgeDemoData(normalized); normalized.settings.demoPurged = true; }
    dbRef.current = normalized;
    setDb(normalized);
  };

  const go = (v) => { setView(v); window.scrollTo({ top: 0, behavior: 'smooth' }); };

  // ---------- cloud sync implementation ----------
  const updateSyncInfo = (patch) => {
    const next = { ...syncInfoRef.current, ...patch };
    syncInfoRef.current = next;
    saveSyncState(next);
    setSyncInfo(next);
    return next;
  };

  const applyRemote = (node) => {
    replaceDB(node.db);
    const ser = JSON.stringify(dbRef.current);
    lastSyncedRef.current = ser;
    updateSyncInfo({ rev: node.rev || 0, updatedAt: node.updatedAt || 0, lastSyncAt: Date.now(), hash: fingerprint(ser) });
  };

  const syncNow = async () => {
    const st = syncInfoRef.current;
    if (!st.enabled || !st.storeId) { setSyncStatus('off'); return false; }
    if (syncInFlightRef.current) return false;
    syncInFlightRef.current = true;
    setSyncStatus('syncing');
    try {
      const remote = await fetchRemote(st.storeId);
      const serNow = JSON.stringify(dbRef.current);
      const dirty = st.hash ? fingerprint(serNow) !== st.hash : (lastSyncedRef.current !== null && serNow !== lastSyncedRef.current);
      if (remote && remote.rev > (st.rev || 0)) {
        const localNewer = dirty && lastLocalEditRef.current > remote.updatedAt;
        if (!localNewer) {
          applyRemote(remote);
          if (dirty) notify('☁️ وصلت نسخة أحدث من السحابة (جهاز آخر) — تم تحديث بياناتك', 'ok');
          setSyncStatus('synced');
          return true;
        }
      }
      if (dirty || !remote) {
        const snapshot = cloneDB(dbRef.current);
        const node = await pushRemote(st.storeId, snapshot, st.deviceId, remote ? remote.rev : (st.rev || 0));
        const serSnap = JSON.stringify(snapshot);
        lastSyncedRef.current = serSnap;
        updateSyncInfo({ rev: node.rev, updatedAt: node.updatedAt, lastSyncAt: Date.now(), hash: fingerprint(serSnap) });
        setSyncStatus('synced');
        return true;
      }
      lastSyncedRef.current = serNow;
      setSyncStatus('synced');
      return true;
    } catch (e) {
      console.error('Sync failed:', e);
      setSyncStatus('error');
      return false;
    } finally {
      syncInFlightRef.current = false;
    }
  };
  syncNowRef.current = syncNow;

  const createSync = async () => {
    if (syncInFlightRef.current) throw new Error('المزامنة جارية الآن — انتظر ثوانٍ ثم حاول مرة أخرى');
    syncInFlightRef.current = true;
    setSyncStatus('syncing');
    try {
      let storeId = genStoreId();
      for (let i = 0; i < 3; i++) { const ex = await fetchRemote(storeId); if (!ex) break; storeId = genStoreId(); }
      const deviceId = syncInfoRef.current.deviceId || genDeviceId();
      updateSyncInfo({ storeId, deviceId, enabled: true, rev: 0, updatedAt: 0, hash: '' });
      const snapshot = cloneDB(dbRef.current);
      const node = await pushRemote(storeId, snapshot, deviceId, 0);
      const ser = JSON.stringify(snapshot);
      lastSyncedRef.current = ser;
      updateSyncInfo({ rev: node.rev, updatedAt: node.updatedAt, lastSyncAt: Date.now(), hash: fingerprint(ser) });
      setSyncStatus('synced');
      return storeId;
    } catch (e) {
      setSyncStatus('error');
      throw e instanceof Error && e.message ? e : new Error('تعذّر إنشاء المزامنة — تحقق من الإنترنت');
    } finally { syncInFlightRef.current = false; }
  };

  const pairSync = async (rawCode, mode = 'pull') => {
    const storeId = normalizeStoreCode(rawCode);
    if (!isValidStoreCode(storeId)) throw new Error('كود الربط غير صحيح — الصق الكود كما هو (يبدأ بـ jm-)');
    if (syncInFlightRef.current) throw new Error('المزامنة جارية الآن — انتظر ثوانٍ ثم حاول مرة أخرى');
    syncInFlightRef.current = true;
    setSyncStatus('syncing');
    try {
      const remote = await fetchRemote(storeId);
      if (!remote) throw new Error('لم يتم العثور على متجر بهذا الكود في السحابة — تأكد من الكود، وفعالية المزامنة على الجهاز الآخر');
      const deviceId = syncInfoRef.current.deviceId || genDeviceId();
      updateSyncInfo({ storeId, deviceId, enabled: true });
      if (mode === 'push') {
        const snapshot = cloneDB(dbRef.current);
        const node = await pushRemote(storeId, snapshot, deviceId, remote.rev);
        const ser = JSON.stringify(snapshot);
        lastSyncedRef.current = ser;
        updateSyncInfo({ rev: node.rev, updatedAt: node.updatedAt, lastSyncAt: Date.now(), hash: fingerprint(ser) });
      } else {
        applyRemote(remote);
      }
      setSyncStatus('synced');
      return storeId;
    } catch (e) {
      setSyncStatus('error');
      throw e instanceof Error && e.message ? e : new Error('تعذّر الربط — تحقق من الإنترنت والكود');
    } finally { syncInFlightRef.current = false; }
  };

  const resumeSync = async () => {
    updateSyncInfo({ enabled: true });
    lastSyncedRef.current = null;
    return syncNowRef.current?.();
  };

  const disableSync = () => {
    if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    updateSyncInfo({ enabled: false });
    setSyncStatus('off');
  };

  // Initial pull, then poll + resync on visibility/online.
  useEffect(() => {
    if (!syncInfoRef.current.enabled || !syncInfoRef.current.storeId) return undefined;
    void syncNow();
    const iv = setInterval(() => { if (document.visibilityState === 'visible') void syncNow(); }, 20000);
    const onVis = () => { if (document.visibilityState === 'visible') void syncNow(); };
    const onOnline = () => { void syncNow(); };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('online', onOnline);
    return () => {
      clearInterval(iv);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('online', onOnline);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const printDoc = (kind, payload) => {
    setPrint({ kind, payload, nonce: Date.now() });
    if (printTimer.current) clearTimeout(printTimer.current);
    printTimer.current = setTimeout(() => { try { window.print(); } catch { /* print unavailable in preview */ } }, 400);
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
          يعمل بدون إنترنت 📴 ويتزامن سحابياً مع الموقع عند توفر الاتصال ☁️
        </div>
      </aside>

      <main className="main">
        <div className="topbar">
          <div>
            <h2>{TITLES[view][0]}</h2>
            <div className="sub">{TITLES[view][1]}</div>
          </div>
          <div className="row">
            {syncInfo.storeId && (
              <button className="sync-chip" title="المزامنة السحابية بين الموبايل والموقع — اضغط للمزامنة الآن" onClick={() => void syncNow()}>
                {syncStatus === 'syncing' ? '☁️ جارٍ التزامن…' : syncStatus === 'error' ? '☁️ خطأ بالمزامنة — اضغط' : syncInfo.enabled ? '☁️ متزامن ✓' : '☁️ المزامنة متوقفة'}
              </button>
            )}
            <button className="btn gold" onClick={() => go('pos')}>🛒 كاشير سريع</button>
          </div>
        </div>

        <ErrorBoundary key={view}>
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
          {view === 'settings' && <Settings {...common} replaceDB={replaceDB} sync={{ info: syncInfo, status: syncStatus, pendingCode, onCreate: createSync, onPair: pairSync, onResume: resumeSync, onDisable: disableSync, onSyncNow: () => syncNow() }} />}
        </ErrorBoundary>
      </main>

      <div className="toast-wrap">
        {toasts.map((t) => <div key={t.id} className={`toast ${t.kind === 'err' ? 'err' : ''}`}>{t.msg}</div>)}
      </div>

      <div className={`print-area kind-${print?.kind || 'none'}`} key={print?.nonce || 0}>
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
