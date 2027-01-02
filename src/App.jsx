import { Component, Fragment, Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { EASE, SPRING } from './lib/motion.js';
import { seedDB, normalizeDB, EXISTING_KEY, mergeDBs3 } from './lib/data.js';
import { getSyncState, saveSyncState, genStoreId, genDeviceId, normalizeStoreCode, isValidStoreCode, codeFromHash, fingerprint, fetchRemote, pushRemote, fetchRemoteMeta, createPairingCode, dbHasRealData } from './lib/sync.js';
import { productAlerts, money, num } from './lib/utils.js';
import { createSnapshot, latestSnapshot } from './lib/backup.js';
import { idbGet, idbSet, idbSetDb } from './lib/idb.js';
import { maybeAutoDriveBackup } from './lib/driveBackup.js';
import { diffAudit, chainAuditEvents } from './lib/audit.js';
import { bootOta, checkAndDownloadOta, isNativeOta } from './lib/ota.js';
import { dataHealth } from './lib/health.js';
import { initPlatform } from './lib/platform.js';
import { webauthnAvailable, verifyBiometricAssertion } from './lib/webauthn.js';
import { verifySecret, hashSecret, needsUpgrade, employeeByPin, roleCan, firstAccessibleView } from './lib/auth.js';
import { sunThemeAt, getStoredCoords } from './lib/prayer.js';
import Dashboard from './views/Dashboard.jsx';
import POS from './views/POS.jsx';
const Products = lazy(() => import('./views/Products.jsx'));
const Inventory = lazy(() => import('./views/Inventory.jsx'));
const Purchases = lazy(() => import('./views/Purchases.jsx'));
const Sales = lazy(() => import('./views/Sales.jsx'));
const People = lazy(() => import('./views/People.jsx'));
const Employees = lazy(() => import('./views/Employees.jsx'));
const Finance = lazy(() => import('./views/Finance.jsx'));
const Reports = lazy(() => import('./views/Reports.jsx'));
const Settings = lazy(() => import('./views/Settings.jsx'));
import { Receipt, InvoiceA4, LabelsSheet } from './components/ui.jsx';
import LiveClock from './components/LiveClock.jsx';
import { normalizeArabic } from './lib/assistant.js';
import { loadUiPrefs, saveUiPrefs, applyUiPrefs } from './lib/uiPrefs.js';
import { APP_VERSION } from './lib/version.js';
import Assistant from './components/Assistant.jsx';

const agoText = (ts) => {
  const t = typeof ts === 'number' ? ts : Date.parse(ts || '');
  if (!Number.isFinite(t) || t <= 0) return '';
  const s = Math.max(0, Math.floor((Date.now() - t) / 1000));
  if (s < 45) return 'الآن';
  const m = Math.floor(s / 60);
  if (m < 60) return `قبل ${m} دقيقة`;
  const h = Math.floor(m / 60);
  if (h < 24) return `قبل ${h} ساعة`;
  return `قبل ${Math.floor(h / 24)} يوم`;
};

const cloneDB = (v) => { try { return structuredClone(v); } catch { try { return JSON.parse(JSON.stringify(v)); } catch { return v; } } };
const DB_META_KEY = 'jannah-market-db-meta-v1';
const JOURNAL_KEY = 'jannah-market-db-journal-v1';

const loadDB = () => {
  const tryParse = (raw) => {
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return null;
      return normalizeDB(parsed);
    } catch { return null; }
  };
  // ١) النسخة الرئيسية — مع تحقق البصمة ضد meta (يكشف الكتابة الناقصة أو المشوّهة)
  try {
    const raw = localStorage.getItem(EXISTING_KEY);
    let hashOk = true;
    try {
      const meta = JSON.parse(localStorage.getItem(DB_META_KEY) || 'null');
      if (meta?.hash && raw) hashOk = fingerprint(raw) === meta.hash;
    } catch { /* meta تالف — نثق بسلامة النسخة نفسها إن صلح تحليلها */ }
    const db = hashOk ? tryParse(raw) : null;
    if (db) {
      try {
        if (!Object.keys(db.attendance).length) {
          const legacy = JSON.parse(localStorage.getItem('jannah-attendance-v1') || '{}');
          if (legacy && typeof legacy === 'object') db.attendance = legacy;
        }
        if (!db.heldBills.length) {
          const held = JSON.parse(localStorage.getItem('jannah-held') || '[]');
          if (Array.isArray(held) && held.length) db.heldBills = held;
        }
      } catch { }
      return db;
    }
  } catch { }
  // ٢) سجل آخر كتابة سليمة (journal) — درع فوري ضد نسخة رئيسية مشوّهة
  try {
    const jdb = tryParse(localStorage.getItem(JOURNAL_KEY));
    if (jdb) return jdb;
  } catch { }
  // ٣) أحدث نقطة استعادة محفوظة
  try {
    const snap = latestSnapshot();
    if (snap?.db) return normalizeDB(snap.db);
  } catch { }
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
          <button type="button" className="btn" onClick={() => this.setState({ err: null })}>↩️ المحاولة مرة أخرى</button>
          <button type="button" className="btn ghost" onClick={() => window.location.reload()}>🔄 إعادة تحميل التطبيق</button>
        </div>
      </div>
    );
  }
}

// مفاتيح رقمية للتنقل السريع (١-٩ و٠ = التقارير) — Alt+رقم يبقى كما هو تاريخياً (١-٦)
const VIEW_KEYS = { dashboard: '1', pos: '2', products: '3', inventory: '4', purchases: '5', reports: '6', sales: '7', people: '8', employees: '9', treasury: '0' };
const VIEW_BY_KEY = Object.fromEntries(Object.entries(VIEW_KEYS).map(([v, k]) => [k, v]));
const NAV = [
  { id: 'dashboard', icon: '🏠', label: 'لوحة التحكم', grp: 'الرئيسية' },
  { id: 'assistant', icon: '👩‍💼', label: 'جنة — مستشارتك الذكية' },
  { id: 'pos', icon: '🛒', label: 'الكاشير POS', grp: 'البيع والعمليات' },
  { id: 'sales', icon: '🧾', label: 'المبيعات والمرتجعات' },
  { id: 'products', icon: '📦', label: 'الأصناف والتصنيفات', grp: 'المخزون والتوريد' },
  { id: 'inventory', icon: '🏭', label: 'المخزون والصـلاحية' },
  { id: 'purchases', icon: '🚚', label: 'المشتريات' },
  { id: 'people', icon: '👥', label: 'العملاء والموردون', grp: 'الأشخاص والفريق' },
  { id: 'employees', icon: '👔', label: 'الموظفون والورديات' },
  { id: 'treasury', icon: '💰', label: 'الخزينة والمصروفات', grp: 'المال والتقارير' },
  { id: 'reports', icon: '📊', label: 'التقارير والأرباح' },
  { id: 'settings', icon: '⚙️', label: 'الإعدادات والنسخ الاحتياطي', grp: 'النظام' },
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
  assistant: ['جنة — مستشارتك الذكية', 'اسأل جنة عن متجرك أو كلمها صوتاً — وستنفذ إجراءات كاملة بموافقتك'],
};

const RECENT_VIEWS_KEY = 'jannah-recent-views-v1';
const loadRecentViews = () => {
  try {
    const a = JSON.parse(localStorage.getItem(RECENT_VIEWS_KEY) || '[]');
    return Array.isArray(a) ? a.filter((id) => TITLES[id] && id !== 'assistant').slice(0, 4) : [];
  } catch { return []; }
};

const LOCKOUT_KEY = 'jm-lock-until';
function LockScreen({ storeName, tryUnlock, onLockoutEngaged, onUnlockedAfterFails, onBiometric, biometricEnabled, lockoutBaseSec = 30, lockoutMaxSec = 300 }) {
  const [pin, setPin] = useState('');
  const [err, setErr] = useState(false);
  const [attempts, setAttempts] = useState(0);
  const [bioBusy, setBioBusy] = useState(false);
  const [fails, setFails] = useState(0);
  const [lockUntil, setLockUntil] = useState(() => { try { return Number(sessionStorage.getItem(LOCKOUT_KEY)) || 0; } catch { return 0; } });
  const [now, setNow] = useState(Date.now());
  const lockedOut = lockUntil > now;
  const remainSec = Math.max(0, Math.ceil((lockUntil - now) / 1000));
  useEffect(() => {
    if (!lockedOut) return undefined;
    const iv = setInterval(() => setNow(Date.now()), 400);
    return () => clearInterval(iv);
  }, [lockedOut]);
  useEffect(() => { if (lockUntil && lockUntil <= now) { setLockUntil(0); try { sessionStorage.removeItem(LOCKOUT_KEY); } catch { } } }, [lockUntil, now]);
  const submit = () => {
    if (lockedOut) return;
    if (tryUnlock(pin)) {
      try { if (fails >= 3) onUnlockedAfterFails?.(fails); } catch { }
      setFails(0);
      try { sessionStorage.removeItem(LOCKOUT_KEY); } catch { }
      return;
    }
    setErr(true); setAttempts((a) => a + 1); setPin('');
    const nf = fails + 1;
    setFails(nf);
    if (nf >= 5) {
      const delaySec = Math.min(Math.max(5, lockoutMaxSec || 300), (Math.max(5, lockoutBaseSec || 30)) * Math.pow(2, nf - 5));
      const until = Date.now() + delaySec * 1000;
      setLockUntil(until); setNow(Date.now());
      try { sessionStorage.setItem(LOCKOUT_KEY, String(until)); } catch { }
      try { onLockoutEngaged?.(nf, delaySec); } catch { }
    }
  };
  const pressKey = (d) => { if (lockedOut) return; setErr(false); setPin((p) => (p.length < 12 ? p + d : p)); };
  return (
    <div className="lock-shell">
      <div className={`card lock-card glass-liquid${err ? ' shake-x' : ''}`} key={attempts} style={{ width: 'min(380px, 100%)', textAlign: 'center' }}>
        <img className="lock-logo" src="./logo.png" alt="" />
        <div className="lock-ic" aria-hidden="true">🔒</div>
        <h2 style={{ margin: '6px 0 2px' }}>{storeName || 'جنة ماركت'}</h2>
        <p style={{ color: 'var(--muted)', fontSize: 13.5, marginTop: 0 }}>التطبيق مقفل — أدخل رقم المالك السري للدخول الكامل، أو PIN موظفك للدخول بصلاحيات دورك</p>
        {lockedOut && (
          <div className="alertbox warn" role="alert" style={{ marginBottom: 10 }}>
            🛡️ قفل مؤقت ضد محاولات التخمين — إعادة المحاولة بعد <b>{remainSec}</b> ثانية. المحاولات الفاشلة المتتالية تُضاعف مدة القفل تدريجياً.
          </div>
        )}
        <form onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <input
            className="input" type="password" inputMode="numeric" autoFocus autoComplete="off" disabled={lockedOut}
            placeholder="الرقم السري" value={pin} aria-label="الرقم السري"
            onChange={(e) => { setPin(e.target.value); setErr(false); }}
            style={{ textAlign: 'center', fontSize: 20, letterSpacing: 4, marginBottom: 10 }}
          />
          <div className="pin-dots" aria-hidden="true">{[0,1,2,3,4,5].map((i) => <span key={i} className={pin.length > i ? 'on' : ''} />)}</div>
          {err && !lockedOut && <div style={{ color: 'var(--danger)', fontSize: 13, marginBottom: 8 }}>الرقم السري غير صحيح — حاول مجدداً{fails > 0 && fails < 5 ? ` (تبقّت ${5 - fails} محاولات قبل القفل المؤقت)` : ''}</div>}
          <div className="pin-pad" aria-label="لوحة أرقام القفل" style={lockedOut ? { opacity: .45, pointerEvents: 'none' } : undefined}>
            {[1,2,3,4,5,6,7,8,9].map((d) => <button key={d} type="button" aria-label={`رقم ${d}`} onClick={() => pressKey(String(d))}>{d}</button>)}
            <span aria-hidden="true" />
            <button type="button" aria-label="رقم صفر" onClick={() => pressKey('0')}>0</button>
            <button type="button" aria-label="مسح رقم" onClick={() => { setErr(false); setPin((p) => p.slice(0, -1)); }}>⌫</button>
          </div>
          <button type="submit" className="btn block" disabled={!pin || lockedOut}>🔓 فتح التطبيق</button>
          {biometricEnabled && (
            <button type="button" className="btn gold block" style={{ marginTop: 8 }} disabled={bioBusy || lockedOut} onClick={async () => {
              setBioBusy(true);
              const ok = await onBiometric?.().catch(() => false);
              setBioBusy(false);
              if (ok) { setFails(0); try { sessionStorage.removeItem(LOCKOUT_KEY); } catch { } }
            }}>
              {bioBusy ? 'جارٍ التحقق من البصمة…' : '🔐 افتح بالبصمة / الوجه'}
            </button>
          )}
        </form>
        <p style={{ color: 'var(--muted)', fontSize: 12, marginTop: 12, lineHeight: 1.9 }}>البيانات محفوظة بأمان على الجهاز والسحابة — القفل يمنع العبث العابر بالشاشات، والقفل المؤقت يمنع التخمين الآلي للرقم السري.</p>
      </div>
    </div>
  );
}

// ─── بوابة الترحيب: شاشة بداية باللوجو ثم — حسب المنصة:
// • المتصفح فقط: انتقال للصفحة الرئيسية /download ولا يُفتح التطبيق إلا بضغط «الدخول من المتصفح» هناك.
// • التطبيقات المثبّتة (APK/ويندوز): الترحيب ثم التطبيق مباشرة — لا صفحة تنزيل ولا متصفح هنا أبداً.
const isEmbeddedApp = () => {
  try {
    if (['app:', 'capacitor:', 'file:'].includes(window.location.protocol)) return true;
    const cap = window.Capacitor;
    return !!(cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform());
  } catch { return false; }
};
function WelcomeGate({ onDone, ms = 2600 }) {
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  useEffect(() => {
    const t = setTimeout(() => doneRef.current(), ms);
    return () => clearTimeout(t);
  }, [ms]);
  return (
    <div className="welcome-gate" role="button" tabIndex={0} aria-label="مرحباً بكم في مؤسسة جنة ماركت — اضغط للمتابعة"
      onClick={() => doneRef.current()}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); doneRef.current(); } }}>
      <img className="welcome-logo" src="./logo.png" alt="شعار جنة ماركت" />
      <h1 className="welcome-title">مرحباً بكم في مؤسسة جنة ماركت</h1>
      <p className="welcome-sub">منظومة إدارة السوبر ماركت المتكاملة</p>
      <div className="welcome-bar" aria-hidden="true"><i style={{ animationDuration: `${ms}ms` }} /></div>
      <p className="welcome-hint">اضغط في أي مكان للمتابعة</p>
    </div>
  );
}

export default function App() {
  const [db, setDb] = useState(loadDB);
  const dbRef = useRef(db);
  const [locked, setLocked] = useState(() => { try { return !!db.settings.appPinHash && sessionStorage.getItem('jm-unlocked') !== '1'; } catch { return !!db.settings.appPinHash; } });
  const [currentEmp, setCurrentEmp] = useState(() => { try { const e = JSON.parse(sessionStorage.getItem('jm-current-employee') || 'null'); return e && e.id ? e : null; } catch { return null; } });
  const applyEmployee = (emp) => {
    setCurrentEmp(emp);
    try {
      if (emp) sessionStorage.setItem('jm-current-employee', JSON.stringify({ id: emp.id, name: emp.name, role: emp.role }));
      else sessionStorage.removeItem('jm-current-employee');
    } catch { }
  };
  const lockNow = () => { try { sessionStorage.removeItem('jm-unlocked'); sessionStorage.removeItem('jm-current-employee'); } catch { } setCurrentEmp(null); setLocked(true); };

  // قفل تلقائي بالخمول (أمان مؤسسي): بعد autoLockMinutes بلا نشاط يُقفل التطبيق
  // تلقائياً ويُطلب الرقم السري مجدداً — يعمل فقط عند وجود قفل مفعّل.
  useEffect(() => {
    if (locked) return undefined;
    let last = Date.now();
    const bump = () => { last = Date.now(); };
    const evs = ['pointerdown', 'keydown', 'touchstart', 'wheel'];
    evs.forEach((e) => window.addEventListener(e, bump, { passive: true }));
    const iv = setInterval(() => {
      const mins = Number(dbRef.current.settings.autoLockMinutes ?? 5);
      if (!dbRef.current.settings.appPinHash || !(mins > 0)) return;
      if (Date.now() - last > mins * 60000) { notify('🔒 قفل تلقائي — انتهت مهلة الخمول'); lockNow(); }
    }, 4000);
    return () => { evs.forEach((e) => window.removeEventListener(e, bump)); clearInterval(iv); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locked]);
  const [view, setView] = useState('dashboard');
  const [navCollapsed, setNavCollapsed] = useState(() => { try { return localStorage.getItem('jannah-nav-collapsed-v1') === '1'; } catch { return false; } });
  const toggleNavCollapsed = () => setNavCollapsed((v) => { const nv = !v; try { localStorage.setItem('jannah-nav-collapsed-v1', nv ? '1' : '0'); } catch { } return nv; });
  const [toasts, setToasts] = useState([]);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState('');
  const [paletteIndex, setPaletteIndex] = useState(0);
  const [posJump, setPosJump] = useState(null);
  const paletteInputRef = useRef(null);
  const [keysHelpOpen, setKeysHelpOpen] = useState(false);
  const [uiPrefs, setUiPrefsState] = useState(() => loadUiPrefs());
  useEffect(() => { applyUiPrefs(uiPrefs); }, [uiPrefs]);
  const setUiPrefs = (patch) => { const next = saveUiPrefs(patch); setUiPrefsState(next); return next; };
  const [recentViews, setRecentViews] = useState(loadRecentViews);
  useEffect(() => {
    if (view === 'assistant' || !TITLES[view]) return;
    setRecentViews((prev) => {
      const next = [view, ...prev.filter((x) => x !== view)].slice(0, 4);
      if (JSON.stringify(next) === JSON.stringify(prev)) return prev;
      try { localStorage.setItem(RECENT_VIEWS_KEY, JSON.stringify(next)); } catch { }
      return next;
    });
  }, [view]);
  const viewRef = useRef(view);
  const [viewDir, setViewDir] = useState(0);
  const goRef = useRef(null);
  const canViewRef = useRef(null);
  const [, setNowTick] = useState(0);
  const [print, setPrint] = useState(null);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [showTop, setShowTop] = useState(false);
  const [askPreset, setAskPreset] = useState(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const toastId = useRef(0);
  const storageWarned = useRef(false);
  const idbTimerRef = useRef(null);
  const journalAtRef = useRef(0);
  const bootIdbCheckedRef = useRef(false);
  const lastSavedSerRef = useRef('');
  // لقطة بيانات تعريف الحفظ لحظة أول رسم — قبل أن تكتب تأثيرات التحميل أي شيء (حتى لا تفسد مقارنة «الأحدث»)
  const mountMetaRef = useRef(undefined);
  if (mountMetaRef.current === undefined) {
    try { mountMetaRef.current = JSON.parse(localStorage.getItem(DB_META_KEY) || 'null'); } catch { mountMetaRef.current = null; }
  }
  const printTimer = useRef(null);

  const [syncInfo, setSyncInfo] = useState(() => getSyncState());
  const [syncStatus, setSyncStatus] = useState(() => (getSyncState().enabled ? 'syncing' : 'off'));
  const [pendingCode] = useState(() => codeFromHash());
  const [embeddedApp] = useState(() => isEmbeddedApp());
  const [enteredApp, setEnteredApp] = useState(() => {
    try {
      if (new URLSearchParams(window.location.search).has('enter')) { sessionStorage.setItem('jm-entered', '1'); return true; }
      return sessionStorage.getItem('jm-entered') === '1';
    } catch { return false; }
  });
  const goToLanding = () => {
    try {
      const h = window.location.hash || '';
      window.location.replace('/download/' + (h.includes('sync=') ? h : ''));
    } catch { window.location.replace('/download/'); }
  };
  const handleWelcomeDone = () => {
    // مثبّت (APK/ويندوز): بعد الترحيب يدخل التطبيق مباشرة وبلا أي صفحة تنزيل أو متصفح
    if (isEmbeddedApp()) {
      try { sessionStorage.setItem('jm-entered', '1'); } catch { }
      setEnteredApp(true);
    } else goToLanding();
  };
  const syncInfoRef = useRef(syncInfo);
  const lastSyncedRef = useRef(null);
  const lastLocalEditRef = useRef(0);
  const syncTimerRef = useRef(null);
  const syncInFlightRef = useRef(false);
  const syncNowRef = useRef(null);
  const syncBaseRef = useRef(null); // { storeId, db } آخر حالة متفق عليها مع السحابة — أساس الدمج الثلاثي
  const syncRetryRef = useRef(null);
  const syncBackoffRef = useRef(0);
  const provisioningRef = useRef(false);

  // حفظ محلي مُخنق زمنياً (2.51): التسلسل الكامل للبيانات الضخمة لا يحدث عند كل تعديل بل مرة كل 700ms
  // من آخر تعديل — يمنع تجميد الواجهة أثناء الكتابة الشاقة، مع تفريغ فوري عند إخفاء/إغلاق الصفحة (صفر فقدان).
  const saveTimerRef = useRef(null);
  const flushSaveRef = useRef(null);
  useEffect(() => {
    const flush = () => {
      saveTimerRef.current = null;
      let serDb = '';
      try { serDb = JSON.stringify(dbRef.current); } catch { return; }
      let savedLocal = false;
      try {
        const nowJ = Date.now();
        if (nowJ - journalAtRef.current > 30000) {
          const prevRaw = localStorage.getItem(EXISTING_KEY);
          let prevOk = false;
          try { const mPrev = JSON.parse(localStorage.getItem(DB_META_KEY) || 'null'); prevOk = !!prevRaw && (!mPrev?.hash || fingerprint(prevRaw) === mPrev.hash); } catch { prevOk = false; }
          if (prevOk && prevRaw !== serDb) { localStorage.setItem(JOURNAL_KEY, prevRaw); journalAtRef.current = nowJ; }
        }
      } catch { }
      try { localStorage.setItem(EXISTING_KEY, serDb); savedLocal = true; }
      catch {
        let recovered = false;
        try { localStorage.removeItem('jannah-tts-cache-v1'); } catch { }
        try {
          const snaps = JSON.parse(localStorage.getItem('jannah-market-snapshots-v1') || '[]');
          if (Array.isArray(snaps) && snaps.length > 2) localStorage.setItem('jannah-market-snapshots-v1', JSON.stringify(snaps.slice(0, 2)));
        } catch { }
        try {
          const csnaps = JSON.parse(localStorage.getItem('jannah-market-chats-snapshots-v1') || '[]');
          if (Array.isArray(csnaps) && csnaps.length > 1) localStorage.setItem('jannah-market-chats-snapshots-v1', JSON.stringify(csnaps.slice(0, 1)));
        } catch { }
        try { localStorage.setItem(EXISTING_KEY, serDb); recovered = true; } catch { }
        if (!recovered && !storageWarned.current) {
          storageWarned.current = true;
          const id = ++toastId.current;
          setToasts((t) => [...t, { id, msg: '⚠️ مساحة تخزين المتصفح المحلي ممتلئة — بياناتك محفوظة بأمان في التخزين الدائم الاحتياطي (IndexedDB)، وصدّر نسخة JSON من الإعدادات لأرشيف مستقل.', kind: 'err' }]);
        }
        savedLocal = recovered;
      }
      if (savedLocal) {
        lastSavedSerRef.current = serDb;
        storageWarned.current = false;
        try { localStorage.setItem(DB_META_KEY, JSON.stringify({ writeAt: Date.now(), hash: fingerprint(serDb) })); } catch { }
      }
      if (syncInfoRef.current.storeId && serDb && serDb !== lastSyncedRef.current) {
        lastLocalEditRef.current = Date.now();
        if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
        syncTimerRef.current = setTimeout(() => { void syncNowRef.current?.(); }, 300);
      }
    };
    flushSaveRef.current = flush;
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(flush, 700);
    if (idbTimerRef.current) clearTimeout(idbTimerRef.current);
    const scheduleIdb = () => {
      if (!bootIdbCheckedRef.current) { idbTimerRef.current = setTimeout(scheduleIdb, 300); return; }
      idbSetDb(db).catch(() => { });
    };
    idbTimerRef.current = setTimeout(scheduleIdb, 400);
    if (!syncInfoRef.current.storeId) maybeAutoProvision(db);
  }, [db]);

  // تفريغ الحفظ فوراً عند إخفاء الصفحة أو إغلاقها — لا نافذة فقدان مهما كان الإغلاق مفاجئاً
  useEffect(() => {
    const flushNow = () => { try { flushSaveRef.current?.(); } catch { } };
    const onVis = () => { if (document.visibilityState === 'hidden') flushNow(); };
    window.addEventListener('beforeunload', flushNow);
    window.addEventListener('pagehide', flushNow);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.removeEventListener('beforeunload', flushNow);
      window.removeEventListener('pagehide', flushNow);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  // تعدد التبويبات: تبويب آخر حفظ نسخة أحدث بينما هذا بلا تعديلات معلّقة ← تُعتمد فوراً بدل أن يكتب فوقها لاحقاً
  useEffect(() => {
    const onStorage = (e) => {
      if (e.key !== EXISTING_KEY || !e.newValue) return;
      try {
        if (lastSavedSerRef.current && JSON.stringify(dbRef.current) !== lastSavedSerRef.current) return; // تعديلات محلية لم تُحفظ بعد — لا نستبدلها
        if (e.newValue === lastSavedSerRef.current) return;
        const incoming = normalizeDB(JSON.parse(e.newValue));
        dbRef.current = incoming;
        setDb(incoming);
        lastSavedSerRef.current = e.newValue;
        notify('🔄 تم اعتماد أحدث نسخة من التبويب المفتوح الآخر — بياناتك متزامنة بين النوافذ');
        if (syncInfoRef.current.storeId) setTimeout(() => { void syncNowRef.current?.(); }, 300);
      } catch { }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  // تنبيهات سطح المكتب الاختيارية: ملاحظات صحة حرجة (High) مرة واحدة يومياً عند تفعيلها ومنح إذن المتصفح
  const healthNotifiedRef = useRef('');
  useEffect(() => {
    if (locked || !db.settings.alertNotifications) return;
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    const dayKey = new Date().toISOString().slice(0, 10);
    if (healthNotifiedRef.current === dayKey) return;
    try {
      const h = dataHealth(dbRef.current);
      const crit = (h.issues || []).filter((i) => i.sev === 'high');
      if (crit.length) {
        healthNotifiedRef.current = dayKey;
        new Notification('🧬 تنبيه صحة البيانات — جنة ماركت', { body: crit.slice(0, 3).map((i) => `${i.icon} ${i.title}`).join('\n'), tag: 'jannah-health-alert' });
      }
    } catch { }
  }, [locked, db.settings.alertNotifications, db]);


  // تجربة المنصات (2.50): ضبط data-platform/data-form على الجذر + حارس زر الرجوع بالموبايل والتطبيقات الأصلية —
  // أول رجوع يعود للوحة الرئيسية، والثاني (من اللوحة) يخرج من التطبيق طبيعياً بدل الخروج المفاجئ من أي قسم.
  useEffect(() => initPlatform(), []);
  useEffect(() => {
    const pl = document.documentElement.dataset.platform || '';
    const native = pl === 'windows' || pl === 'android';
    const mobileForm = document.documentElement.dataset.form === 'mobile';
    if (!native && !mobileForm) return undefined;
    const pushGuard = () => { try { history.pushState({ jmBackGuard: 1 }, '', location.href); } catch { } };
    pushGuard();
    const onPop = () => {
      const cur = document.querySelector('.app-shell')?.dataset?.view || 'dashboard';
      if (cur !== 'dashboard') { goRef.current?.('dashboard'); pushGuard(); }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // نقطة استعادة عند كل تشغيل (تُمنع التكرار إن لم تتغير البيانات) + نسخ درايف التلقائي الدوري
  const driveCheckedRef = useRef(0);
  useEffect(() => {
    try { createSnapshot(dbRef.current, 'بداية التشغيل'); } catch { }
  }, []);

  // استرجاع من المرآة الدائمة (IndexedDB) إن كانت أحدث من نسخة localStorage
  useEffect(() => {
    const serAtMount = JSON.stringify(dbRef.current);
    let alive = true;
    (async () => {
      try {
        const rec = await idbGet('db');
        if (!alive || !rec?.db || !rec.savedAt) return;
        if (JSON.stringify(dbRef.current) !== serAtMount) return; // عدّل المستخدم بالفعل — لا نستبدل تعديلاته
        const meta = mountMetaRef.current;
        if (rec.savedAt > ((meta && meta.writeAt) || 0) + 1000) {
          const restored = normalizeDB(cloneDB(rec.db));
          dbRef.current = restored;
          setDb(restored);
          notify('🛟 تم العثور على نسختك الأحدث في التخزين الدائم الاحتياطي واستعادتها — لم تُفقد أي بيانات');
        }
      } catch { } finally {
        bootIdbCheckedRef.current = true;
      }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const snapNow = () => {
      try { createSnapshot(dbRef.current, 'عند إخفاء/إغلاق التطبيق'); } catch { }
      try { idbSetDb(dbRef.current); } catch { }
      try { void syncNowRef.current?.(); } catch { }
    };
    const onVis = () => { if (document.visibilityState === 'hidden') snapNow(); };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('beforeunload', snapNow);
    window.addEventListener('pagehide', snapNow);
    return () => { document.removeEventListener('visibilitychange', onVis); window.removeEventListener('beforeunload', snapNow); window.removeEventListener('pagehide', snapNow); };
  }, []);
  useEffect(() => {
    const settings = db.settings || {};
    if (!settings.driveAuto || !settings.driveClientId) return undefined;
    const now = Date.now();
    const intervalMs = Math.max(1, Number(settings.driveIntervalHours) || 24) * 3600000;
    if (now - (Number(settings.lastDriveBackup) || 0) < intervalMs || now - driveCheckedRef.current < 60000) return undefined;
    driveCheckedRef.current = now;
    let alive = true;
    (async () => {
      const uploaded = await maybeAutoDriveBackup(dbRef.current, dbRef.current.settings);
      if (alive && uploaded) {
        mutate((d) => { d.settings.lastDriveBackup = Date.now(); });
        notify('☁️ تم رفع النسخة الاحتياطية التلقائية إلى جوجل درايف بنجاح');
      }
    })();
    return () => { alive = false; };
  }, [db.settings?.driveAuto, db.settings?.driveClientId, db.settings?.driveIntervalHours, db.settings?.lastDriveBackup]);

  // لقطة تلقائية كل ٥ دقائق عند أي تغيير (تُمنع التكرارات) + فحص نسخ درايف الدوري
  useEffect(() => {
    const tick = () => {
      try { createSnapshot(dbRef.current, 'تلقائي دوري — كل ٥ دقائق'); } catch { }
      const st = dbRef.current.settings || {};
      if (st.driveAuto && st.driveClientId) {
        void maybeAutoDriveBackup(dbRef.current, st).then((uploaded) => {
          if (uploaded) {
            mutate((d) => { d.settings.lastDriveBackup = Date.now(); });
            notify('☁️ تم رفع النسخة الاحتياطية التلقائية إلى جوجل درايف بنجاح');
          }
        }).catch(() => { });
      }
    };
    const iv = setInterval(tick, 5 * 60000);
    return () => clearInterval(iv);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const notify = (msg, kind = 'ok') => {
    const id = ++toastId.current;
    setToasts((t) => [...t, { id, msg, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3800);
  };

  // شبكة أمان أخيرة: أي خطأ غير ملتقط يُسجّل ويُنبّه مرة واحدة كل دقيقة بدل انهيار صامت —
  // البيانات محفوظة دائماً (حفظ فوري + مرآة دائمة + لقطات)، فالتحذير هنا إعلام لا إنذار فقدان
  useEffect(() => {
    let lastWarn = 0;
    const onErr = (e) => {
      console.error('App caught error:', e?.message || e?.reason || e);
      const now = Date.now();
      if (now - lastWarn > 60000) {
        lastWarn = now;
        notify('⚠️ حدث خطأ غير متوقع وتم حفظ بياناتك بأمان — أكمل عملك، وإن تكرر أعد تحميل التطبيق', 'err');
      }
    };
    const onRej = (ev) => onErr(ev);
    window.addEventListener('error', onErr);
    window.addEventListener('unhandledrejection', onRej);
    return () => { window.removeEventListener('error', onErr); window.removeEventListener('unhandledrejection', onRej); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // تحديثات OTA داخل APK: تطبيق المُعلَّق عند الإقلاع + فحص خلفي دوري صامت (والتزامن الفوري عند عودة الاتصال/الظهور)
  useEffect(() => {
    let alive = true;
    bootOta(notify).catch(() => { });
    const t = setTimeout(() => { if (alive) checkAndDownloadOta(notify).catch(() => { }); }, 6000);
    return () => { alive = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const fire = () => {
      try { if (!syncInfoRef.current.storeId) maybeAutoProvision(dbRef.current); } catch { }
      try { void syncNowRef.current?.(); } catch { }
      if (isNativeOta()) void checkAndDownloadOta(notify).catch(() => { });
    };
    const onVis = () => { if (document.visibilityState === 'visible') fire(); };
    window.addEventListener('online', fire);
    document.addEventListener('visibilitychange', onVis);
    return () => { window.removeEventListener('online', fire); document.removeEventListener('visibilitychange', onVis); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const mutate = (recipe) => {
    const draft = cloneDB(dbRef.current);
    recipe(draft);
    dbRef.current = draft;
    setDb(draft);
  };

  // سجل التدقيق: اشتقاق تلقائي من فروق كل تعديل (يتجاهل auditLog نفسه فلا يدور في حلقة)
  const prevDbRef = useRef(null);
  useEffect(() => {
    const prev = prevDbRef.current;
    prevDbRef.current = db;
    if (!prev || prev === db) return;
    try {
      const events = diffAudit(prev, db);
      if (events.length) {
        const chainedEvents = chainAuditEvents(db.auditLog || [], events);
        const nd = { ...db, auditLog: [...(db.auditLog || []), ...chainedEvents].slice(-800) };
        prevDbRef.current = nd; dbRef.current = nd; setDb(nd);
      }
    } catch { }
  }, [db]);

  // فتح بيومتري (WebAuthn): تحقق توقيع محلي كامل ثم نفس مسار فتح المالك — والرقم السري يبقى احتياطياً دائماً
  const tryBiometricUnlock = async () => {
    const stored = dbRef.current.settings.biometric;
    if (!stored?.credId || !webauthnAvailable()) return false;
    const ok = await verifyBiometricAssertion(stored).catch(() => false);
    if (!ok) { notify('🔐 لم يُتحقق من البصمة على هذا الجهاز — استخدم الرقم السري', 'err'); return false; }
    applyEmployee(null);
    try { sessionStorage.setItem('jm-unlocked', '1'); } catch { }
    setLocked(false);
    notify('👑 فتح بالبصمة — مرحباً بعودتك');
    return true;
  };

  const appendSecurityAudit = (label, detail) => {
    try {
      mutate((d) => {
        const ev = chainAuditEvents(d.auditLog || [], [{ id: `aud-${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`, date: new Date().toISOString(), type: 'security', label, detail }]);
        d.auditLog = [...(d.auditLog || []), ...ev].slice(-800);
      });
    } catch { }
  };

  const replaceDB = (newDb) => {
    try { createSnapshot(dbRef.current, 'قبل الاستبدال الكامل للبيانات'); } catch { }
    const normalized = normalizeDB(cloneDB(newDb));
    dbRef.current = normalized;
    setDb(normalized);
  };

  const canView = (id) => {
    if (!currentEmp || id === 'assistant') return true;
    return roleCan(currentEmp.role, id, dbRef.current.settings?.rolePermissions);
  };
  const go = (v) => {
    if (v === 'assistant') { setAssistantOpen(true); return; }
    if (!TITLES[v]) return;
    if (!canView(v)) { notify(`⛔ صلاحيات دورك «${currentEmp.role}» لا تسمح بفتح هذا القسم — راجع الإدارة إن لزم`, 'err'); return; }
    try { if (navigator.vibrate) navigator.vibrate(6); } catch { }
    const orderIdx = NAV.map((n) => n.id);
    const fromI = orderIdx.indexOf(view);
    const toI = orderIdx.indexOf(v);
    if (fromI >= 0 && toI >= 0 && fromI !== toI) setViewDir(toI > fromI ? 1 : -1);
    setView(v); window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  goRef.current = go;
  canViewRef.current = canView;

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
    saveSyncBase(syncInfoRef.current.storeId, dbRef.current);
    updateSyncInfo({ rev: node.rev || 0, updatedAt: node.updatedAt || 0, lastSyncAt: Date.now(), hash: fingerprint(ser), enabled: true });
  };

  // نسخة الأساس: تُحفظ في مرآة دائمة بعد كل مزامنة ناجحة لتكون مرجع الدمج الثلاثي — بلا أساس لا دمج آمن
  const saveSyncBase = (storeId, dbObj) => {
    try {
      const clone = cloneDB(dbObj);
      syncBaseRef.current = { storeId: storeId || '', db: clone };
      idbSet('sync-base', { storeId: storeId || '', db: clone, at: Date.now() }).catch(() => { });
    } catch { }
  };
  const baseForStore = (storeId) => (syncBaseRef.current && syncBaseRef.current.storeId === storeId ? syncBaseRef.current.db : null);
  useEffect(() => {
    (async () => {
      try {
        const rec = await idbGet('sync-base');
        if (rec && rec.db && typeof rec.db === 'object') syncBaseRef.current = { storeId: rec.storeId || '', db: rec.db };
      } catch { }
    })();
  }, []);

  // إعادة محاولة تلقائية بتراجع زمني عند أي فشل (انقطاع/سحابة) — طالما بقيت تعديلات غير مرفوعة
  const cancelSyncRetry = () => {
    if (syncRetryRef.current) { clearTimeout(syncRetryRef.current); syncRetryRef.current = null; }
    syncBackoffRef.current = 0;
  };
  const scheduleSyncRetry = () => {
    if (!syncInfoRef.current.storeId) return;
    if (syncRetryRef.current) clearTimeout(syncRetryRef.current);
    const steps = [4000, 12000, 30000, 90000, 180000];
    const delay = steps[Math.min(syncBackoffRef.current, steps.length - 1)];
    syncBackoffRef.current += 1;
    syncRetryRef.current = setTimeout(() => { syncRetryRef.current = null; void syncNowRef.current?.(); }, delay);
  };

  const afterSync = (syncedDb, node) => {
    const ser = JSON.stringify(syncedDb);
    lastSyncedRef.current = ser;
    saveSyncBase(syncInfoRef.current.storeId, syncedDb);
    updateSyncInfo({ rev: node.rev || 0, updatedAt: node.updatedAt || 0, lastSyncAt: Date.now(), hash: fingerprint(ser), enabled: true });
    setSyncStatus('synced');
    cancelSyncRetry();
  };

  // التحقق بعد الرفع: رقم المراجعة بالسحابة يجب أن يساوي ما رفعناه — وإلا فقد سبقنا جهاز آخر فندمج من جديد
  const verifyPushed = async (storeId, rev) => {
    try {
      const meta = await fetchRemoteMeta(storeId);
      return !meta || meta.rev === rev;
    } catch { return true; }
  };

  // محرك المزامنة التلقائية: سحب ← دمج ثلاثي (أبداً لا استبدال أعمى) ← رفع ← تحقق — وحلقات إعادة عند السباق بين الأجهزة
  const syncNowInner = async () => {
    const st0 = syncInfoRef.current;
    if (!st0.storeId) { setSyncStatus('off'); return false; }
    if (syncInFlightRef.current) return false;
    syncInFlightRef.current = true;
    setSyncStatus('syncing');
    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        const st = syncInfoRef.current;
        const localDb = dbRef.current;
        const serNow = JSON.stringify(localDb);
        const dirty = st.hash ? fingerprint(serNow) !== st.hash : lastSyncedRef.current !== serNow;
        if (!dirty && attempt === 0) {
          try {
            const meta = await fetchRemoteMeta(st.storeId);
            if (meta && meta.rev === (st.rev || 0)) {
              lastSyncedRef.current = serNow;
              cancelSyncRetry();
              setSyncStatus('synced');
              return true;
            }
          } catch { /* نفشل بالأمان: نكمل للسحب الكامل بالأسفل */ }
        }
        const remote = await fetchRemote(st.storeId);
        const knownRev = st.rev || 0;
        if (!remote) {
          // السحابة فارغة تماماً (جهاز أول): الرفع الكامل آمن لأنه لا يطمس شيئاً
          const pushed = cloneDB(localDb);
          const node = await pushRemote(st.storeId, pushed, st.deviceId, knownRev);
          if (!(await verifyPushed(st.storeId, node.rev))) continue;
          afterSync(pushed, node);
          return true;
        }
        const remoteAdvanced = remote.rev > knownRev;
        if (dirty && remoteAdvanced) {
          // الجانبان تقدّما: دمج ثلاثي بلا أي استبدال — مع لقطتي أمان من الجانبين قبل أي شيء
          try { createSnapshot(remote.db, 'نسخة السحابة الواردة — قبل الدمج التلقائي'); } catch { }
          try { createSnapshot(localDb, 'نسخة هذا الجهاز — قبل الدمج التلقائي مع السحابة'); } catch { }
          const merged = mergeDBs3(baseForStore(st.storeId), remote.db, localDb);
          replaceDB(merged);
          const pushed = cloneDB(dbRef.current);
          const node = await pushRemote(st.storeId, pushed, st.deviceId, remote.rev);
          if (!(await verifyPushed(st.storeId, node.rev))) continue;
          afterSync(pushed, node);
          if (attempt === 0) notify('☁️ تم دمج بيانات هذا الجهاز مع السحابة تلقائياً بأمان — كل القيود من الجانبين محفوظة');
          return true;
        }
        if (dirty) {
          // السحابة عند نفس الأساس أو خلفه: رفعنا لا يطمس أي عمل جديد من جهاز آخر
          const pushed = cloneDB(localDb);
          const node = await pushRemote(st.storeId, pushed, st.deviceId, remote.rev);
          if (!(await verifyPushed(st.storeId, node.rev))) continue;
          afterSync(pushed, node);
          return true;
        }
        if (remoteAdvanced) {
          try { createSnapshot(remote.db, 'نسخة السحابة المستلمة تلقائياً'); } catch { }
          applyRemote(remote);
          cancelSyncRetry();
          return true;
        }
        lastSyncedRef.current = serNow;
        cancelSyncRetry();
        setSyncStatus('synced');
        return true;
      }
      setSyncStatus('error');
      scheduleSyncRetry();
      return false;
    } catch (e) {
      console.warn('Sync failed (سيُعاد تلقائياً):', e?.message || e);
      setSyncStatus('error');
      scheduleSyncRetry();
      return false;
    } finally {
      syncInFlightRef.current = false;
    }
  };

  // قائد مزامنة واحد لكل تبويبات المتصفح (Web Locks): تبويب واحد يتولى المزامنة والبقية تتخطى —
  // يمنع سباق رفع/سحب متزامن بين النوافذ. عند غياب الدعم (بيئة قديمة) يُتابع كالمعتاد.
  const syncNow = async () => {
    try {
      if (typeof navigator !== 'undefined' && navigator.locks?.request) {
        const res = await navigator.locks.request('jannah-market-sync-leader', { mode: 'exclusive', ifAvailable: true }, async (lock) => {
          if (!lock) return null;
          return syncNowInner();
        });
        return res === null ? false : res;
      }
    } catch { }
    return syncNowInner();
  };
  syncNowRef.current = syncNow;

  const createSync = async () => {
    if (syncInFlightRef.current) throw new Error('المزامنة جارية الآن — انتظر ثوانٍ ثم حاول مرة أخرى');
    syncInFlightRef.current = true;
    setSyncStatus('syncing');
    try {
      const deviceId = syncInfoRef.current.deviceId || genDeviceId();
      let storeId = '';
      try { storeId = await createPairingCode(cloneDB(dbRef.current), deviceId); }
      catch {
        storeId = genStoreId();
        for (let i = 0; i < 3; i++) { const ex = await fetchRemote(storeId); if (!ex) break; storeId = genStoreId(); }
      }
      updateSyncInfo({ storeId, deviceId, enabled: true, rev: 0, updatedAt: 0, hash: '' });
      const snapshot = cloneDB(dbRef.current);
      const node = await pushRemote(storeId, snapshot, deviceId, 0);
      afterSync(snapshot, node);
      return storeId;
    } catch (e) {
      setSyncStatus('error');
      throw e instanceof Error && e.message ? e : new Error('تعذّر إنشاء المزامنة — تحقق من الإنترنت');
    } finally { syncInFlightRef.current = false; }
  };

  // الربط بكود قائم: دمج ثلاثي دائم بين هذا الجهاز والسحابة — لا سحبَ أعمى ولا رفعَ أعمى (صفر فقدان)
  const pairSync = async (rawCode) => {
    const storeIdNew = normalizeStoreCode(rawCode);
    if (!isValidStoreCode(storeIdNew)) throw new Error('كود الربط غير صحيح — الصق الكود كما هو (يبدأ بـ jm-)');
    if (syncInFlightRef.current) throw new Error('المزامنة جارية الآن — انتظر ثوانٍ ثم حاول مرة أخرى');
    syncInFlightRef.current = true;
    setSyncStatus('syncing');
    try {
      const remote = await fetchRemote(storeIdNew);
      if (!remote) throw new Error('لم يتم العثور على متجر بهذا الكود في السحابة — تأكد من الكود، وفعالية المزامنة على الجهاز الآخر');
      const deviceId = syncInfoRef.current.deviceId || genDeviceId();
      try { createSnapshot(remote.db, 'نسخة السحابة — قبل الربط والدمج'); } catch { }
      try { createSnapshot(dbRef.current, 'نسخة هذا الجهاز — قبل الربط والدمج'); } catch { }
      const sameStore = syncInfoRef.current.storeId === storeIdNew;
      const merged = mergeDBs3(sameStore ? baseForStore(storeIdNew) : null, remote.db, dbRef.current);
      replaceDB(merged);
      updateSyncInfo({ storeId: storeIdNew, deviceId, enabled: true, provisionAttempts: 0 });
      const pushed = cloneDB(dbRef.current);
      const node = await pushRemote(storeIdNew, pushed, deviceId, remote.rev);
      afterSync(pushed, node);
      // إن سبقنا جهاز آخر أثناء الرفع، دورة المزامنة التالية تدمج في ثوانٍ
      setTimeout(() => { void syncNowRef.current?.(); }, 800);
      return storeIdNew;
    } catch (e) {
      setSyncStatus('error');
      throw e instanceof Error && e.message ? e : new Error('تعذّر الربط — تحقق من الإنترنت والكود');
    } finally { syncInFlightRef.current = false; }
  };

  // تفعيل تلقائي شامل: جهاز جديد بلا كود — عند أول قيد حقيقي (بيع/شراء/مصروف/دفعة) يُنشأ كود
  // مزامنة ويُرتبط تلقائياً (حتى ٦ محاولات، بإعادة عند عودة الاتصال) — الربط اليدوي يبقى متاحاً للانضمام لمتجر قائم
  const maybeAutoProvision = (dbObj) => {
    try {
      const st = syncInfoRef.current;
      if (st.storeId || provisioningRef.current) return;
      if ((Number(st.provisionAttempts) || 0) >= 6) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      if (!dbHasRealData(dbObj)) return;
      provisioningRef.current = true;
      updateSyncInfo({ provisionAttempts: (Number(st.provisionAttempts) || 0) + 1, lastProvisionAt: Date.now() });
      createSync()
        .then(() => { notify('☁️ تم تفعيل المزامنة السحابية التلقائية على هذا الجهاز — كل تعديلاتك تُرفع وتُسحب تلقائياً من الآن'); })
        .catch(() => { /* صامت: تُعاد المحاولة عند التعديل التالي أو عودة الاتصال */ })
        .finally(() => { provisioningRef.current = false; });
    } catch { provisioningRef.current = false; }
  };

  const resumeSync = async () => {
    updateSyncInfo({ enabled: true });
    lastSyncedRef.current = null;
    return syncNowRef.current?.();
  };

  const disableSync = () => {
    cancelSyncRetry();
    if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    updateSyncInfo({ enabled: false });
    setSyncStatus('off');
  };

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
  }, [syncInfo.enabled, syncInfo.storeId]);

  // ─── المظهر: تلقائي (شروق→نهاري، مغرب→ليلي بالمواقيت الفلكية) / نهاري / ليلي ───
  const computeAutoTheme = () => { try { return sunThemeAt(Date.now(), getStoredCoords()); } catch { return { theme: 'light', sunriseLabel: '07:00 ص', maghribLabel: '06:00 م' }; } };
  const [themeMode, setThemeModeState] = useState(() => {
    try {
      const m = localStorage.getItem('jannah-theme-mode');
      if (m === 'auto' || m === 'dark' || m === 'light') return m;
    } catch { }
    return 'auto';
  });
  const [autoTheme, setAutoTheme] = useState(() => computeAutoTheme());
  const theme = themeMode === 'auto' ? autoTheme.theme : themeMode;
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem('jannah-theme', theme);
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute('content', theme === 'dark' ? '#0b140e' : '#063f22');
    } catch { }
  }, [theme]);
  useEffect(() => {
    if (themeMode !== 'auto') return undefined;
    const refresh = () => setAutoTheme((prev) => {
      const next = computeAutoTheme();
      return next.theme === prev.theme && next.sunriseLabel === prev.sunriseLabel && next.maghribLabel === prev.maghribLabel ? prev : next;
    });
    refresh();
    const iv = setInterval(refresh, 30000);
    const onCoords = () => refresh();
    const onVis = () => { if (document.visibilityState === 'visible') refresh(); };
    try { window.addEventListener('jannah-coords', onCoords); } catch { }
    document.addEventListener('visibilitychange', onVis);
    return () => { clearInterval(iv); try { window.removeEventListener('jannah-coords', onCoords); } catch { } document.removeEventListener('visibilitychange', onVis); };
  }, [themeMode]);
  const setThemeMode = (m, announce = true) => {
    const mode = m === 'dark' || m === 'light' ? m : 'auto';
    try { localStorage.setItem('jannah-theme-mode', mode); } catch { }
    setThemeModeState(mode);
    if (mode === 'auto') setAutoTheme(computeAutoTheme());
    try { navigator.vibrate?.(12); } catch { }
    if (announce) {
      const resolved = mode === 'auto' ? computeAutoTheme() : { theme: mode };
      notify(mode === 'auto'
        ? `🌓 المظهر التلقائي مفعّل — الآن ${resolved.theme === 'dark' ? 'ليلي 🌙' : 'نهاري ☀️'} (يتبدل عند الشروق ${resolved.sunriseLabel} والمغرب ${resolved.maghribLabel})`
        : mode === 'dark' ? '🌙 الوضع الليلي مفعّل — اضغط زر المظهر مجدداً للنهاري ثم التلقائي' : '☀️ الوضع النهاري مفعّل — اضغط زر المظهر مجدداً لليلي ثم التلقائي');
    }
  };
  const cycleTheme = () => {
    const order = ['light', 'dark', 'auto'];
    setThemeMode(order[(order.indexOf(themeMode) + 1) % order.length]);
  };
  const toggleTheme = cycleTheme;

  const progressRef = useRef(null);
  useEffect(() => {
    const el = progressRef.current;
    if (!el) return undefined;
    const onScroll = () => {
      const h = document.documentElement;
      const max = h.scrollHeight - h.clientHeight;
      const p = max > 0 ? Math.min(1, Math.max(0, h.scrollTop / max)) : 0;
      el.style.transform = `scaleX(${p})`;
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  useEffect(() => {
    const onScrollTop = () => setShowTop(window.scrollY > 650);
    onScrollTop();
    window.addEventListener('scroll', onScrollTop, { passive: true });
    return () => window.removeEventListener('scroll', onScrollTop);
  }, []);
  const scrollTop = () => {
    const reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
  };
  useEffect(() => { viewRef.current = view; }, [view]);
  useEffect(() => { const i = setInterval(() => setNowTick((x) => x + 1), 30000); return () => clearInterval(i); }, []);
  useEffect(() => {
    if (!paletteOpen) return undefined;
    setPaletteQuery(''); setPaletteIndex(0);
    const tm = setTimeout(() => paletteInputRef.current?.focus(), 40);
    return () => clearTimeout(tm);
  }, [paletteOpen]);
  useEffect(() => {
    const typing = () => { const a = document.activeElement; const tg = a?.tagName; return tg === 'INPUT' || tg === 'TEXTAREA' || tg === 'SELECT' || a?.isContentEditable; };
    const onKey = (e) => {
      const k = String(e.key || '');
      if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'k' && e.shiftKey) { e.preventDefault(); setMenuOpen(false); setPaletteOpen(true); return; }
      if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'k') { e.preventDefault(); setMenuOpen(false); setAssistantOpen(true); return; }
      if (e.key === 'Escape') { setMenuOpen(false); setPaletteOpen(false); setKeysHelpOpen(false); return; }
      if (e.altKey && /^[1-6]$/.test(k)) { e.preventDefault(); go(['dashboard', 'pos', 'products', 'inventory', 'purchases', 'reports'][Number(k) - 1]); return; }
      if (k === '?' && !typing() && !document.querySelector('.overlay, [role="dialog"]')) { e.preventDefault(); setKeysHelpOpen(true); return; }
      // تنقّل رقمي مباشر ١-٩/٠ عند عدم الكتابة بأي حقل وعدم وجود نوافذ مفتوحة
      if (!typing() && !e.ctrlKey && !e.metaKey && !e.altKey && VIEW_BY_KEY[k] && !document.querySelector('.overlay, [role="dialog"]')) { e.preventDefault(); go(VIEW_BY_KEY[k]); return; }
      if ((k === '/' || k === '÷') && !typing() && viewRef.current !== 'pos') { e.preventDefault(); setPaletteOpen(true); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  // تموّج لمسي (Ripple) على الأزرار والعناصر التفاعلية — إحساس مادي بكل ضغطة
  useEffect(() => {
    if (typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    const onDown = (e) => {
      const el = e.target.closest?.('.btn, .bb-btn, .nav button, .pos-item, .set-tab, .set-index-item, .stat.clickable, .qa-btn, .j-node');
      if (!el || el.disabled) return;
      const r = el.getBoundingClientRect();
      if (!r.width) return;
      const s = document.createElement('span');
      s.className = 'ripple';
      const d = Math.max(r.width, r.height) * 2.1;
      s.style.width = `${d}px`; s.style.height = `${d}px`;
      s.style.left = `${e.clientX - r.left - d / 2}px`;
      s.style.top = `${e.clientY - r.top - d / 2}px`;
      el.appendChild(s);
      setTimeout(() => s.remove(), 680);
    };
    document.addEventListener('pointerdown', onDown, { passive: true });
    return () => document.removeEventListener('pointerdown', onDown);
  }, []);
  // تنقّل بالسحب الأفقي على الموبايل بين الأقسام المتتالية (RTL: يساراً = التالي)
  useEffect(() => {
    let sx = 0, sy = 0;
    const start = (e) => { const t = e.touches?.[0]; if (t) { sx = t.clientX; sy = t.clientY; } };
    const end = (e) => {
      const t = e.changedTouches?.[0];
      if (!t || !goRef.current) return;
      const dx = t.clientX - sx, dy = t.clientY - sy;
      if (Math.abs(dx) < 70 || Math.abs(dy) > 42) return;
      if (viewRef.current === 'pos') return;
      const tgt = e.target;
      if (tgt.closest?.('input,textarea,select,.tbl-wrap,.chips,.set-tabs,.set-layout,.nav,.bottombar,.overlay,[role="dialog"],.pos-products,.cart,.chart,[class*="asst"]')) return;
      const order = NAV.map((n) => n.id).filter((id) => id !== 'assistant' && (!canViewRef.current || canViewRef.current(id)));
      const i = order.indexOf(viewRef.current);
      if (i < 0) return;
      const next = dx < 0 ? order[i + 1] : order[i - 1];
      if (next) goRef.current(next);
    };
    window.addEventListener('touchstart', start, { passive: true });
    window.addEventListener('touchend', end, { passive: true });
    return () => { window.removeEventListener('touchstart', start); window.removeEventListener('touchend', end); };
  }, []);

  const printDoc = (kind, payload) => {
    setPrint({ kind, payload, nonce: Date.now() });
    if (printTimer.current) clearTimeout(printTimer.current);
    printTimer.current = setTimeout(() => { try { window.print(); } catch {  } }, 400);
  };

  const lowCount = useMemo(() => db.products.filter((p) => p.active !== false && productAlerts(p).length).length, [db.products]);
  const pendingPO = db.purchases.filter((p) => p.status === 'قيد الانتظار').length;
  const badges = { inventory: lowCount, purchases: pendingPO };
  const totalBadges = lowCount + pendingPO;

  const paletteItems = useMemo(() => {
    const q = normalizeArabic(paletteQuery.trim());
    const views = NAV.filter((n) => n.id !== 'assistant' && canView(n.id)).map((n) => ({ kind: 'view', id: n.id, icon: n.icon, title: n.label, hint: 'قسم' }));
    const actions = [
      { kind: 'action', id: 'act-pos', icon: '🛒', title: 'فتح الكاشير الآن', hint: 'إجراء سريع', action: 'pos' },
      { kind: 'action', id: 'act-sync', icon: '☁️', title: syncInfo.enabled ? 'مزامنة الآن' : 'فتح إعدادات المزامنة', hint: 'إجراء سريع', action: 'sync' },
      { kind: 'action', id: 'act-theme', icon: themeMode === 'auto' ? '🌓' : theme === 'dark' ? '☀️' : '🌙', title: 'تبديل المظهر', hint: themeMode === 'auto' ? `الآن ${theme === 'dark' ? 'ليلي' : 'نهاري'}` : themeMode === 'dark' ? 'الوضع الليلي' : 'الوضع النهاري', action: 'theme' },
      { kind: 'action', id: 'act-snap', icon: '🛟', title: 'إنشاء نقطة استعادة الآن', hint: 'حماية البيانات', action: 'snapshot' },
      { kind: 'action', id: 'act-jana', icon: '👩‍💼', title: 'كلّم جنة', hint: 'مساعدة ذكية', action: 'jana' },
      { kind: 'action', id: 'act-set', icon: '⚙️', title: 'فتح الإعدادات', hint: 'قسم', action: 'settings' },
    ];
    const match = (s) => normalizeArabic(String(s || '')).includes(q);
    if (!q) {
      const recentItems = recentViews.filter((id) => id !== 'pos').map((id) => {
        const n = NAV.find((x) => x.id === id);
        return n ? { kind: 'view', id: n.id, icon: n.icon, title: n.label, hint: 'أخيراً ⏱️' } : null;
      }).filter(Boolean);
      const rest = views.filter((v) => v.id !== 'pos' && !recentViews.includes(v.id));
      return [...actions, ...recentItems, ...rest];
    }
    const matchedActions = actions.filter((a) => match(a.title) || match(a.hint));
    const taken = new Set(matchedActions.map((a) => a.action).filter((x) => ['pos', 'settings'].includes(x)));
    const prods = db.products.filter((pr) => pr.active !== false && (normalizeArabic(pr.name || '').includes(q) || String(pr.barcode || '').includes(q) || normalizeArabic(pr.sku || '').includes(q))).slice(0, 8)
      .map((pr) => ({ kind: 'product', id: pr.id, icon: pr.icon || '📦', title: pr.name, hint: `${money(pr.price)} · مخزون ${num(pr.stock, 0)}` }));
    const custs = db.customers.filter((c) => normalizeArabic(c.name || '').includes(q) || String(c.phone || '').includes(q)).slice(0, 5)
      .map((c) => ({ kind: 'customer', id: c.id, icon: '👤', title: c.name, hint: c.phone || 'عميل' }));
    const sups = db.suppliers.filter((s) => normalizeArabic(s.name || '').includes(q) || String(s.phone || '').includes(q)).slice(0, 5)
      .map((s) => ({ kind: 'supplier', id: s.id, icon: '🚚', title: s.name, hint: s.phone || 'مورد' }));
    return [...matchedActions, ...prods, ...custs, ...sups, ...views.filter((v) => !taken.has(v.id) && match(v.title))];
  }, [db, paletteQuery, recentViews, syncInfo.enabled, themeMode, theme, currentEmp]);
  const choosePaletteItem = (it) => {
    if (!it) return;
    setPaletteOpen(false);
    if (it.kind === 'action') {
      if (it.action === 'pos') go('pos');
      else if (it.action === 'sync') { if (syncInfo.storeId) void syncNow(); else go('settings'); }
      else if (it.action === 'theme') cycleTheme();
      else if (it.action === 'snapshot') { try { createSnapshot(dbRef.current, 'نقطة استعادة يدوية من البحث الشامل'); notify('تم إنشاء نقطة الاستعادة 🛟'); } catch { notify('تعذّر إنشاء نقطة الاستعادة الآن', 'err'); } }
      else if (it.action === 'jana') setAssistantOpen(true);
      else if (it.action === 'settings') go('settings');
    }
    else if (it.kind === 'view') go(it.id);
    else if (it.kind === 'customer' || it.kind === 'supplier') go('people');
    else if (view === 'pos') window.dispatchEvent(new CustomEvent('jm-add-product', { detail: it.id }));
    else { setPosJump({ id: it.id, nonce: Date.now() }); go('pos'); }
  };

  const common = { db, mutate, notify, printDoc, go, openAssistant: () => setAssistantOpen(true), openPalette: () => { setMenuOpen(false); setPaletteOpen(true); }, askJanna: (text) => { setAskPreset({ text, nonce: Date.now() }); setAssistantOpen(true); }, themeMode, theme, autoTheme, setThemeMode, uiPrefs, setUiPrefs, currentEmp };

  if (!enteredApp) return <WelcomeGate onDone={handleWelcomeDone} ms={embeddedApp ? 1700 : 2600} />;

  if (locked && db.settings.appPinHash) {
    return (
      <LockScreen
        storeName={db.settings.storeName}
        lockoutBaseSec={Number(db.settings.lockoutBaseSec) || 30}
        lockoutMaxSec={Number(db.settings.lockoutMaxSec) || 300}
        onLockoutEngaged={(nf, delaySec) => appendSecurityAudit('قفل مؤقت ضد التخمين — محاولات فاشلة', `${nf} محاولات متتالية خاطئة — فُرض قفل ${delaySec} ثانية`)}
        onUnlockedAfterFails={(nf) => appendSecurityAudit('فتح ناجح بعد محاولات فاشلة', `${nf} محاولات فاشلة قبل الفتح الصحيح`)}
        biometricEnabled={!!db.settings.biometric?.credId}
        onBiometric={tryBiometricUnlock}
        tryUnlock={(pin) => {
          if (verifySecret(pin, db.settings.appPinHash)) {
            // ترحيل شفاف: هاش قديم مقبول يُستبدل فوراً بصيغة v2 المملّحة
            if (needsUpgrade(db.settings.appPinHash)) mutate((d) => { d.settings.appPinHash = hashSecret(pin); });
            applyEmployee(null);
            try { sessionStorage.setItem('jm-unlocked', '1'); } catch { }
            setLocked(false);
            notify('👑 مرحباً بعودتك — دخول المالك بصلاحيات كاملة');
            return true;
          }
          const emp = employeeByPin(db, pin);
          if (emp) {
            if (needsUpgrade(emp.pin)) mutate((d) => { const e = (d.employees || []).find((x) => x.id === emp.id); if (e) e.pin = hashSecret(pin); });
            applyEmployee(emp);
            try { sessionStorage.setItem('jm-unlocked', '1'); } catch { }
            setLocked(false);
            if (!roleCan(emp.role, 'dashboard', db.settings.rolePermissions)) setView(firstAccessibleView(emp.role, db.settings.rolePermissions));
            notify(`👤 مرحباً ${emp.name} — تعمل الآن بدور «${emp.role}» وصلاحياته`);
            return true;
          }
          return false;
        }}
      />
    );
  }

  return (
    <div className={`app-shell${navCollapsed ? ' collapsed' : ''}`} data-view={view}>
      <div className="scroll-progress anim" ref={progressRef} aria-hidden="true" />
      <div className={`ambient ambient-${view}`} aria-hidden="true"><span className="ambient-orb o1" /><span className="ambient-orb o2" /><span className="ambient-orb o3" /></div>
      <a className="skip-link" href="#main-content">تخطَّ إلى المحتوى الرئيسي ⏭️</a>
      <aside className="sidebar">
        <div className="brand">
          <div className="logo"><img src="./logo.png" alt="جنة ماركت" /><span className="brand-live" aria-hidden="true" /></div>
          <div className="brand-txt">
            <h1>{db.settings.storeName || 'جنة ماركت'}</h1>
            <small>نظام إدارة السوبر ماركت المتكامل</small>
          </div>
        </div>
        <nav className="nav">
          {NAV.filter((n) => canView(n.id)).map((n) => (
            <Fragment key={n.id}>
              {n.grp && <div className="nav-grp">{n.grp}</div>}
              <button className={view === n.id ? 'active' : ''} aria-current={view === n.id ? 'page' : undefined} title={VIEW_KEYS[n.id] ? `${n.label} — مفتاح سريع ${VIEW_KEYS[n.id]}` : n.label} onClick={() => (n.id === 'assistant' ? setAssistantOpen(true) : go(n.id))}>
                <span className="ic">{n.icon}</span>
                <span className="nav-lbl">{n.label}</span>
                {badges[n.id] > 0 && <span className="badge">{badges[n.id]}</span>}
              </button>
            </Fragment>
          ))}
        </nav>
        <button type="button" className="side-status" onClick={() => { if (syncInfo.storeId) void syncNow(); else go('settings'); }} title={syncInfo.storeId ? 'المزامنة السحابية — اضغط للمزامنة الآن' : 'فتح إعدادات المزامنة'} aria-label="حالة المزامنة السحابية">
          <span className="side-status-ic" aria-hidden="true">{syncStatus === 'syncing' ? '☁️' : syncStatus === 'error' ? '⚠️' : syncInfo.enabled ? '✅' : '☁️'}</span>
          <span className="side-status-tx"><b>{syncStatus === 'syncing' ? 'جارٍ التزامن…' : syncStatus === 'error' ? 'خطأ بالمزامنة' : syncInfo.enabled ? 'متصل ومتزامن ✓' : syncInfo.storeId ? 'المزامنة متوقفة' : 'فعّل المزامنة'}</b><small>{syncInfo.lastSyncAt ? `آخر مزامنة ${agoText(syncInfo.lastSyncAt)}` : `الإصدار ${APP_VERSION} · اضغط للمتابعة`}</small></span>
        </button>
        <button type="button" className="nav-collapse-btn side-search-btn" onClick={() => setPaletteOpen(true)} aria-label="فتح البحث الشامل من القائمة الجانبية">
          <span className="ic" aria-hidden="true">🔍</span>
          <span className="nl-txt">بحث شامل</span>
          <span className="side-kbd" aria-hidden="true">/</span>
        </button>
        <button type="button" className="nav-collapse-btn side-search-btn" onClick={() => setKeysHelpOpen(true)} aria-label="فتح مساعدة اختصارات لوحة المفاتيح">
          <span className="ic" aria-hidden="true">⌨️</span>
          <span className="nl-txt">اختصارات</span>
          <span className="side-kbd" aria-hidden="true">?</span>
        </button>
        {db.settings.appPinHash && (
          <button type="button" className="nav-collapse-btn" onClick={lockNow} aria-label="قفل التطبيق الآن">
            <span className="ic">🔒</span>
            <span className="nl-txt">قفل التطبيق</span>
          </button>
        )}
        <button type="button" className="nav-collapse-btn" onClick={toggleNavCollapsed} aria-label={navCollapsed ? 'توسيع القائمة الجانبية' : 'طيّ القائمة الجانبية لمساحة أكبر'}>
          <span className="ic">{navCollapsed ? '»' : '«'}</span>
          <span className="nl-txt">{navCollapsed ? 'توسيع' : 'طيّ القائمة'}</span>
        </button>
        <div className="foot">
          {db.settings.address && <>{db.settings.address}<br /></>}
          {db.settings.phone && <>📞 <span dir="ltr">{db.settings.phone}</span><br /></>}
          ضريبة القيمة المضافة: {db.settings.taxRate}٪<br />
          يعمل بدون إنترنت 📴 ويتزامن سحابياً مع الموقع عند توفر الاتصال ☁️<br />⌨️ دوس <kbd dir="ltr">Ctrl+K</kbd> لفتح «جنة» بسرعة<br />⌨️ مفاتيح <kbd dir="ltr">1–9</kbd> و<kbd dir="ltr">0</kbd> تنقّل سريع — <kbd dir="ltr">/</kbd> بحث شامل
        </div>
      </aside>

      <main className="main" id="main-content" tabIndex={-1}>
        <div className="mobile-brand">
          <div className="logo"><img src="./logo.png" alt="" /></div>
          <div className="mobile-brand-txt">
            <h1>{db.settings.storeName || 'جنة ماركت'}</h1>
            <small>إدارة السوبر ماركت المتكاملة</small>
          </div>
          <LiveClock compact />
        </div>
        <div className="topbar glass-top">
          <div className="top-title">
            <div className="crumb" aria-label="مسار التنقل"><span>جنة ماركت</span><span aria-hidden="true">‹</span><span>{NAV.find((n) => n.id === view)?.grp || 'الرئيسية'}</span></div>
            <h2>{TITLES[view][0]}</h2>
            <div className="sub">{TITLES[view][1]}</div>
          </div>
          <div className="row">
            <LiveClock compact />
            <button type="button" className="sync-chip" onClick={() => setPaletteOpen(true)} title="بحث شامل سريع — صنف أو قسم أو عميل (/)" aria-label="فتح البحث الشامل">🔍<span className="pal-lbl"> بحث</span></button>
            {syncInfo.storeId && (
              <button type="button" className="sync-chip" title="المزامنة السحابية بين الموبايل والموقع — اضغط للمزامنة الآن" onClick={() => void syncNow()}>
                {syncStatus === 'syncing' ? '☁️ جارٍ التزامن…' : syncStatus === 'error' ? '☁️ خطأ بالمزامنة — اضغط' : syncInfo.enabled ? <>☁️ متزامن ✓{syncInfo.lastSyncAt ? <span className="sync-ago"> · {agoText(syncInfo.lastSyncAt)}</span> : null}</> : '☁️ المزامنة متوقفة'}
              </button>
            )}
            <button type="button" className="sync-chip theme-chip" title={`المظهر: اضغط للتبديل (نهاري ← ليلي ← تلقائي).\nالتلقائي: نهاري من الشروق ${autoTheme.sunriseLabel} وليلي من المغرب ${autoTheme.maghribLabel}`} onClick={toggleTheme} aria-label="تبديل المظهر بين النهاري والليلي والتلقائي">
              <span className="theme-chip-ic" key={themeMode + theme}>{themeMode === 'auto' ? '🌓' : theme === 'dark' ? '🌙' : '☀️'}</span>
              {themeMode === 'auto' ? ` تلقائي·${theme === 'dark' ? 'ليلي' : 'نهاري'}` : theme === 'dark' ? ' ليلي' : ' نهاري'}
            </button>
            {view !== 'pos' && <button type="button" className="btn gold" onClick={() => go('pos')}>🛒 كاشير سريع</button>}
          </div>
        </div>

        <ErrorBoundary key={view}>
          <Suspense fallback={<div className="view-loading" role="status">⏳ جارٍ تحميل القسم بسرعة…</div>}>
          <AnimatePresence mode="wait" initial={false}>
          <motion.div className={`view-anim dir${viewDir}`} key={view}
            initial={{ opacity: 0, x: viewDir >= 0 ? 18 : -18, y: 8 }}
            animate={{ opacity: 1, x: 0, y: 0 }}
            exit={{ opacity: 0, x: viewDir >= 0 ? -12 : 12, transition: { duration: 0.16, ease: EASE.inOut } }}
            transition={{ duration: 0.26, ease: EASE.outQuint }}>
          {view === 'dashboard' && <Dashboard {...common} />}
          {view === 'pos' && <POS {...common} jumpProductId={posJump?.id || ''} jumpNonce={posJump?.nonce || 0} />}
          {view === 'products' && <Products {...common} />}
          {view === 'inventory' && <Inventory {...common} />}
          {view === 'purchases' && <Purchases {...common} />}
          {view === 'sales' && <Sales {...common} />}
          {view === 'people' && <People {...common} />}
          {view === 'employees' && <Employees {...common} />}
          {view === 'treasury' && <Finance {...common} />}
          {view === 'reports' && <Reports {...common} />}
          {view === 'settings' && <Settings {...common} replaceDB={replaceDB} sync={{ info: syncInfo, status: syncStatus, pendingCode, onCreate: createSync, onPair: pairSync, onResume: resumeSync, onDisable: disableSync, onSyncNow: () => syncNow() }} />}
          </motion.div>
          </AnimatePresence>
          </Suspense>
        </ErrorBoundary>
      </main>


      <nav className="bottombar" aria-label="التنقل الرئيسي بالموبايل">
        {canView('dashboard') && (
          <button type="button" className={`bb-btn ${view === 'dashboard' ? 'on' : ''}`} aria-current={view === 'dashboard' ? 'page' : undefined} onClick={() => go('dashboard')}>
            <span className="bic">🏠</span><span>الرئيسية</span>
          </button>
        )}
        {canView('products') && (
          <button type="button" className={`bb-btn ${view === 'products' ? 'on' : ''}`} aria-current={view === 'products' ? 'page' : undefined} onClick={() => go('products')}>
            <span className="bic">📦</span><span>الأصناف</span>
          </button>
        )}
        <div className={`bb-pos-wrap${view === 'pos' ? ' on' : ''}`}>
          <button type="button" className="bb-pos" onClick={() => go('pos')} aria-label="الكاشير — نقطة البيع">🛒</button>
          <span className="bb-pos-lbl">الكاشير</span>
        </div>
        <button type="button" className="bb-btn" onClick={() => setAssistantOpen(true)}>
          <span className="bic">👩‍💼</span><span>جنة</span>
        </button>
        <button type="button" className={`bb-btn ${menuOpen ? 'on' : ''}`} onClick={() => setMenuOpen(true)}>
          <span className="bic">☰{totalBadges > 0 && <span className="bb-badge">{totalBadges}</span>}</span><span>المزيد</span>
        </button>
      </nav>

      {menuOpen && (
        <div className="menu-sheet-overlay" onClick={(e) => { if (e.target === e.currentTarget) setMenuOpen(false); }}>
          <div className="menu-sheet" role="dialog" aria-modal="true" aria-label="كل أقسام التطبيق">
            <div className="spread" style={{ marginBottom: 14 }}>
              <b style={{ color: 'var(--green-dark)', fontSize: 16 }}>🧭 كل أقسام «جنة ماركت»</b>
              <button type="button" className="btn ghost sm" autoFocus onClick={() => setMenuOpen(false)}>✕ إغلاق</button>
            </div>
            <div className="menu-quick">
              <button type="button" onClick={() => { setMenuOpen(false); setPaletteOpen(true); }}><span aria-hidden="true">🔍</span> بحث شامل</button>
              <button type="button" onClick={() => { setMenuOpen(false); if (syncInfo.storeId) void syncNow(); else go('settings'); }}><span aria-hidden="true">☁️</span> مزامنة الآن</button>
              <button type="button" onClick={() => { setMenuOpen(false); cycleTheme(); }}><span aria-hidden="true">🌓</span> تبديل المظهر</button>
              <button type="button" onClick={() => { setMenuOpen(false); setKeysHelpOpen(true); }}><span aria-hidden="true">⌨️</span> اختصارات</button>
            </div>
            {recentViews.filter((id) => id !== view).length > 0 && (
              <div className="menu-recent">
                <div className="menu-recent-h">⏱️ وصلت هنا أخيراً</div>
                <div className="row" style={{ gap: 7 }}>
                  {recentViews.filter((id) => id !== view).map((id) => {
                    const n = NAV.find((x) => x.id === id);
                    return n ? <button type="button" key={id} className="menu-recent-chip" onClick={() => { setMenuOpen(false); go(id); }}><span aria-hidden="true">{n.icon}</span> {n.label}</button> : null;
                  })}
                </div>
              </div>
            )}
            <div className="menu-grid stagger">
              {NAV.filter((n) => canView(n.id)).map((n, i) => (
                <button type="button" key={n.id} className={`menu-item riseIn ${view === n.id && n.id !== 'assistant' ? 'on' : ''}`} style={{ animationDelay: `${Math.min(0.04 * i, 0.4)}s` }} onClick={() => { setMenuOpen(false); if (n.id === 'assistant') setAssistantOpen(true); else go(n.id); }}>
                  <span className="mic">{n.icon}</span>
                  <span>{n.label}</span>
                  {badges[n.id] > 0 && <span className="mbadge">{badges[n.id]}</span>}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      <Assistant db={db} mutate={mutate} notify={notify} go={go} open={assistantOpen} onOpenChange={setAssistantOpen} askPreset={askPreset} />

      {showTop && view !== 'pos' && (
        <button type="button" className="to-top" onClick={scrollTop} aria-label="العودة للأعلى" title="العودة للأعلى">⬆️</button>
      )}

      <div className="toast-wrap" aria-live="polite">
        <AnimatePresence>
          {toasts.map((t) => (
            <motion.div key={t.id} layout initial={{ opacity: 0, y: 16, scale: 0.95 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 10, scale: 0.96 }} transition={SPRING.toast} className={`toast ${t.kind === 'err' ? 'err' : ''}`} role="status">
              <span className="toast-ic" aria-hidden="true">{t.kind === 'err' ? '⚠️' : '✓'}</span>
              <span>{t.msg}</span>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
      {paletteOpen && (
        <div className="palette-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) setPaletteOpen(false); }}>
          <div className="palette" role="dialog" aria-modal="true" aria-label="بحث شامل سريع">
            <div style={{ padding: 14, borderBottom: '1px solid var(--line)' }}>
              <input ref={paletteInputRef} className="input" placeholder="🔍 ابحث عن صنف، قسم، عميل، مورد… جرّب: سكر" value={paletteQuery}
                onChange={(e) => { setPaletteQuery(e.target.value); setPaletteIndex(0); }}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') { e.preventDefault(); setPaletteIndex((i) => Math.min(paletteItems.length - 1, i + 1)); }
                  else if (e.key === 'ArrowUp') { e.preventDefault(); setPaletteIndex((i) => Math.max(0, i - 1)); }
                  else if (e.key === 'Enter') { e.preventDefault(); choosePaletteItem(paletteItems[paletteIndex]); }
                }} aria-label="بحث شامل" />
            </div>
            <div className="palette-list stagger">
              {paletteItems.length === 0 && <div style={{ padding: '18px 10px', textAlign: 'center', color: 'var(--muted)' }}>لا نتائج — جرّب اسماً آخر 🌿</div>}
              {paletteItems.map((it, i) => (
                <button type="button" key={it.kind + it.id} className={`palette-item riseIn${i === paletteIndex ? ' sel' : ''}`} style={{ animationDelay: `${Math.min(0.03 * i, 0.3)}s` }} onMouseEnter={() => setPaletteIndex(i)} onClick={() => choosePaletteItem(it)}>
                  <span className="palette-ic" aria-hidden="true">{it.icon}</span><span className="palette-t">{it.title}</span><span className="ph">{it.hint}</span>
                </button>
              ))}
            </div>
            <div style={{ padding: '9px 14px', borderTop: '1px solid var(--line)', fontSize: 11.5, color: 'var(--muted)' }}>↑↓ تنقل · Enter فتح · ESC إغلاق · / بحث شامل · Ctrl+K جنة · Alt+1..6 أقسام رئيسية · اسم الصنف = إضافة فورية للسلة</div>
          </div>
        </div>
      )}


      {keysHelpOpen && (
        <div className="keys-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) setKeysHelpOpen(false); }}>
          <div className="keys-card" role="dialog" aria-modal="true" aria-label="اختصارات لوحة المفاتيح">
            <div className="spread">
              <h3 style={{ margin: 0 }}>⌨️ اختصارات لوحة المفاتيح</h3>
              <button type="button" className="btn ghost sm" onClick={() => setKeysHelpOpen(false)} aria-label="إغلاق مساعدة الاختصارات">✕ إغلاق</button>
            </div>
            <div className="keys-grid">
              <div className="keys-row"><kbd>Ctrl+K</kbd><span>فتح «جنة» — المساعدة الذكية</span></div>
              <div className="keys-row"><kbd>Ctrl+Shift+K</kbd><span>البحث الشامل: أقسام وأصناف وعملاء وموردون</span></div>
              <div className="keys-row"><kbd>/</kbd><span>البحث الشامل أيضاً (أثناء عدم الكتابة)</span></div>
              <div className="keys-row"><kbd>1–9 · 0</kbd><span>تنقّل فوري بين الأقسام: ١ لوحة التحكم · ٢ الكاشير · ٣ الأصناف · ٤ المخزون · ٥ المشتريات · ٦ التقارير · ٧ المبيعات · ٨ العملاء · ٩ الموظفون · ٠ الخزنة</span></div>
              <div className="keys-row"><kbd>Alt+1…6</kbd><span>الأقسام الرئيسية الستة</span></div>
              <div className="keys-row"><kbd>↑↓ Enter</kbd><span>التنقل والفتح داخل البحث الشامل — واسم الصنف يُضاف للسلة فوراً من أي مكان</span></div>
              <div className="keys-row"><kbd>Enter</kbd><span>في بحث الكاشير: إضافة الصنف مباشرة (يدعم 3× للكمية وباركود الميزان)</span></div>
              <div className="keys-row"><kbd>?</kbd><span>فتح هذه المساعدة</span></div>
              <div className="keys-row"><kbd>Esc</kbd><span>إغلاق النافذة العلوية</span></div>
            </div>
            <p className="keys-note">تلميح: مفاتيح الأرقام و«/» و«؟» تعمل أثناء عدم الكتابة في أي حقل — حتى لا تتعارض أبداً مع البحث أو الإدخال. وعلى الموبايل: اسحب أفقياً للتنقل بين الأقسام المتتالية.</p>
          </div>
        </div>
      )}

      <div className={`print-area kind-${print?.kind || 'none'}`} key={print?.nonce || 0}>
        {print?.kind === 'receipt' && <Receipt db={db} sale={print.payload} />}
        {print?.kind === 'invoice' && <InvoiceA4 db={db} sale={print.payload} />}
        {print?.kind === 'labels' && <LabelsSheet db={db} items={print.payload} />}
        {print?.kind === 'report' && (
          <div className="a4">
            <img className="report-logo" src="./logo.png" alt="" />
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
