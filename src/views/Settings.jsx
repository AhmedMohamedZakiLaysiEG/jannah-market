import { useEffect, useMemo, useRef, useState, Fragment } from 'react';
import { money, num, uid, fmtDate, fmtDateTime, download, todayStr } from '../lib/utils.js';
import { seedDB, EXISTING_KEY } from '../lib/data.js';
import { fetchSyncHealth } from '../lib/sync.js';
import { Modal, Empty, Field, ConfirmButton, Segmented, PinPromptModal } from '../components/ui.jsx';
import { safeBalance } from './Finance.jsx';
import { listSnapshots, createSnapshot, snapshotStats, listChatSnapshots, createChatSnapshot } from '../lib/backup.js';
import { idbGet } from '../lib/idb.js';
import { normalizeRoleMatrix, VIEW_PERMISSIONS, ROLE_NAMES } from '../lib/auth.js';
import { hashSecret, verifySecret, isV2Secret, encryptBackupJSON, decryptBackupJSON, isEncryptedBackup } from '../lib/crypto.js';
import { AUDIT_TYPES, auditReportText, verifyAuditChain } from '../lib/audit.js';
import { dataQuality } from '../lib/science.js';
import { getOtaStatus, checkAndDownloadOta, rollbackOtaNow, compareVersions } from '../lib/ota.js';
import { APP_VERSION } from '../lib/version.js';
import { normalizeArabic } from '../lib/assistant.js';
import { integrityCheck, integrityReportText } from '../lib/integrity.js';
import { dataHealth } from '../lib/health.js';
import { pinStrengthScore } from '../lib/crypto.js';
import { GEMINI_USER_KEY } from '../lib/speech.js';
import { platformInfo, PLATFORM_LABELS, FORM_LABELS } from '../lib/platform.js';
import { enrollBiometric, webauthnAvailable } from '../lib/webauthn.js';
import { requestDriveToken, uploadBackupToDrive, listDriveBackups, downloadDriveBackup, getStoredDriveToken } from '../lib/driveBackup.js';

export default function Settings({ db, mutate, notify, replaceDB, sync, openAssistant, openPalette, go, currentEmp, themeMode = 'auto', theme = 'light', autoTheme, setThemeMode, uiPrefs = { textSize: 'normal', density: 'comfortable', motion: 'system', touchTargets: 'normal' }, setUiPrefs }) {
  const [form, setForm] = useState({ ...db.settings });
  const [couponForm, setCouponForm] = useState(null);
  const importRef = useRef(null);
  const [geminiKeyDraft, setGeminiKeyDraft] = useState(() => { try { return localStorage.getItem(GEMINI_USER_KEY) || ''; } catch { return ''; } });
  const saveGeminiKey = () => {
    try { localStorage.setItem(GEMINI_USER_KEY, geminiKeyDraft.trim()); notify('🔐 حُفظ مفتاح صوت جنة المباشر على هذا الجهاز فقط'); }
    catch { notify('تعذّر حفظ المفتاح على هذا الجهاز', 'err'); }
  };
  const clearGeminiKey = () => {
    try { localStorage.removeItem(GEMINI_USER_KEY); } catch { }
    setGeminiKeyDraft(''); notify('أُزيل مفتاح الصوت المباشر — صوت جنة الآن عبر خادم الصوت (سلمى)');
  };
  const [pairCode, setPairCode] = useState(sync?.pendingCode || '');
  const [syncBusy, setSyncBusy] = useState(false);
  const [apiHealth, setApiHealth] = useState('checking');
  const [assistantProviders, setAssistantProviders] = useState(null);
  const [snapshots, setSnapshots] = useState(() => listSnapshots());
  const [pwaPrompt, setPwaPrompt] = useState(null);
  const [pwaInstalled, setPwaInstalled] = useState(() => { try { return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true; } catch { return false; } });
  useEffect(() => {
    const onPrompt = (e) => { e.preventDefault(); setPwaPrompt(e); };
    const onInstalled = () => { setPwaInstalled(true); setPwaPrompt(null); };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => { window.removeEventListener('beforeinstallprompt', onPrompt); window.removeEventListener('appinstalled', onInstalled); };
  }, []);
  const installPwa = async () => {
    if (!pwaPrompt) return;
    try { pwaPrompt.prompt(); const choice = await pwaPrompt.userChoice; if (choice?.outcome === 'accepted') notify('تم تثبيت التطبيق على الشاشة الرئيسية 📲'); }
    catch { notify('جرّب من قائمة متصفح كروم: «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية»', 'err'); }
    setPwaPrompt(null);
  };
  const autoInfo = autoTheme || { sunriseLabel: '—', maghribLabel: '—' };
  const [health, setHealth] = useState(null);
  const extraHealth = useMemo(() => { try { return dataHealth(db); } catch { return null; } }, [db]);
  const [storageInfo, setStorageInfo] = useState(null);
  useEffect(() => {
    let alive = true;
    try { navigator.storage?.estimate?.().then((est) => { if (alive) setStorageInfo({ usage: Number(est?.usage) || 0, quota: Number(est?.quota) || 0 }); }).catch(() => { }); } catch { }
    return () => { alive = false; };
  }, []);
  const localDbBytes = (() => { try { return (localStorage.getItem(EXISTING_KEY) || '').length * 2; } catch { return 0; } })();
  const fmtMB = (b) => (!b ? '0MB' : b >= 1048576 ? `${(b / 1048576).toFixed(1)}MB` : `${Math.max(1, Math.round(b / 1024))}KB`);
  const runHealth = () => {
    const r = integrityCheck(db);
    setHealth(r);
    if (r.errors > 0) notify(`اكتمل الفحص — توجد ${r.errors} مشاكل بنيوية تحتاج إصلاحاً (التفاصيل بالأسفل)`, 'err');
    else if (r.warnings > 0) notify(`اكتمل الفحص — لا أخطاء بنيوية، ويوجد ${r.warnings} تحذير للمراجعة`);
    else notify('اكتمل الفحص — بياناتك سليمة بالكامل ✅');
  };
  const downloadHealth = () => {
    if (!health) return;
    download(`integrity-report-${todayStr()}.txt`, integrityReportText(db, health), 'text/plain;charset=utf-8');
    notify('تم تنزيل تقرير السلامة 🩺');
  };
  const [idbInfo, setIdbInfo] = useState(null);
  useEffect(() => { idbGet('db').then((r) => { if (r?.savedAt) setIdbInfo({ at: r.savedAt }); }).catch(() => { }); }, []);
  const [driveForm, setDriveForm] = useState({ driveClientId: db.settings.driveClientId || '', driveAuto: Boolean(db.settings.driveAuto), driveIntervalHours: db.settings.driveIntervalHours || 24 });
  const [planForm, setPlanForm] = useState({ leadDays: db.settings.leadDays ?? 3, orderCost: db.settings.orderCost ?? 50, holdingPct: db.settings.holdingPct ?? 25, monthlyTarget: db.settings.monthlyTarget ?? 0 });
  const [setTab, setSetTab] = useState('store');
  const [setQuery, setSetQuery] = useState('');
  const [savedFlash, setSavedFlash] = useState('');
  const [recentSearches, setRecentSearches] = useState(() => { try { const a = JSON.parse(localStorage.getItem('jannah-settings-recents-v1') || '[]'); return Array.isArray(a) ? a.filter((x) => typeof x === 'string').slice(0, 5) : []; } catch { return []; } });
  const [activeSec, setActiveSec] = useState('storeData');
  const [previewDevice, setPreviewDevice] = useState('desktop');
  const flashSaved = (k) => { setSavedFlash(k); window.setTimeout(() => setSavedFlash((cur) => (cur === k ? '' : cur)), 1800); };
  const SET_TABS = [
    { key: 'store', label: '🏪 المتجر والمظهر', count: 5 },
    { key: 'sync', label: '☁️ التزامن والنسخ الاحتياطي', count: 4 },
    { key: 'security', label: '🔒 الأمان والاعتماد', count: 6 },
    { key: 'system', label: '⚙️ النظام والذكاء', count: 4 },
  ];
  const SET_SECTIONS = {
    storeData: { tab: 'store', title: 'بيانات المتجر والضريبة', desc: 'الاسم والهوية والضريبة ورصيد الخزنة الافتتاحي', kws: 'متجر ضريبة عنوان تليفون هاتف مالك إدارة رصيد افتتاحي إيصال فاتورة خزنة رقم ضريبي' },
    theme: { tab: 'store', title: 'المظهر', desc: 'نهاري وليلي يتبدلان مع الشمس تلقائياً', kws: 'مظهر نهاري ليلي ثيم ألوان شروق مغرب تلقائي داكن فاتح' },
    uxSec: { tab: 'store', title: 'تجربة الاستخدام والواجهة', desc: 'حجم النص والكثافة والحركة وأهداف اللمس في كل الشاشات', kws: 'تجربة استخدام واجهة خط حجم نص كثافة حركة لمس مريح مدمج أزرار سهولة وصول' },
    loyalty: { tab: 'store', title: 'نظام نقاط الولاء', desc: 'اكتساب النقاط وقيمتها عند الاستبدال', kws: 'ولاء نقاط استبدال مكافآت عميل' },
    couponsSec: { tab: 'store', title: 'أكواد الخصم والعروض', desc: 'أكواد تعمل بالكاشير بتواريخ صلاحية', kws: 'أكواد خصم عروض كوبونات قسائم كود' },
    syncCloud: { tab: 'sync', title: 'المزامنة السحابية', desc: 'مزامنة تلقائية كاملة بين أجهزتك — بلا أزرار وبلا فقدان بيانات', kws: 'مزامنة سحابة ربط أجهزة كود متجر تزامن اندرويد ايفون رفع سحب' },
    otaSec: { tab: 'sync', title: 'تحديثات التطبيق التلقائية', desc: 'نسخة واحدة دائماً في أحدث إصدار عبر OTA', kws: 'تحديثات تطبيق تلقائية نسخة جديدة تنزيل ترقية apk' },
    backupSec: { tab: 'sync', title: 'النسخ الاحتياطي واستعادة البيانات', desc: 'نقاط استعادة وملفات نسخ كاملة', kws: 'نسخ احتياطي استعادة ملف تنزيل استيراد تصدير نقطة' },
    driveSec: { tab: 'sync', title: 'النسخ الاحتياطي التلقائي إلى Google Drive', desc: 'رفع دوري تلقائي لنسخك إلى درايف', kws: 'جوجل درايف سحابة رفع تلقائي google درايف' },
    secScore: { tab: 'security', title: 'مؤشر الأمان المؤسسي', desc: 'درجة موزونة لجاهزية الضوابط الأمنية مع توصيات إصلاح فورية', kws: 'مؤشر أمان درجة حماية ضوابط تقييم أمني ثغرات توصيات' },
    privacySec: { tab: 'security', title: 'الخصوصية وإخفاء البيانات', desc: 'إخفاء أوساط أرقام الهواتف في العرض حماية من النظر العابر', kws: 'خصوصية إخفاء هواتف بيانات شخصية حماية عرض' },
    appLock: { tab: 'security', title: 'قفل التطبيق برقم سري', desc: 'حماية فتح التطبيق برقم سري', kws: 'قفل رقم سري أمان حماية كلمة مرور' },
    managerSec: { tab: 'security', title: 'اعتماد المدير للعمليات الحساسة', desc: 'فصل مهام وحدود اعتماد مؤسسية', kws: 'اعتماد مدير خصومات مرتجعات موافقة صلاحية فصل مهام حدود' },
    roleSec: { tab: 'security', title: 'صلاحيات الأدوار — من يرى ماذا', desc: 'مصفوفة صلاحيات لكل دور وظيفي عند دخول الموظفين بـPIN', kws: 'صلاحيات أدوار rbac مصفوفة من يرى ماذا كاشير محاسب أمين مخزن موظف دخول pin وصول أقسام' },
    auditSec: { tab: 'security', title: 'سجل التدقيق', desc: 'من فعل ماذا ومتى — تلقائياً', kws: 'سجل تدقيق أحداث من فعل ماذا متى مراقبة تاريخ' },
    janaSec: { tab: 'system', title: 'جنة مستشارتك الذكية', desc: 'حالة النماذج السحابية والمساعد الذكي', kws: 'جنة مساعد ذكاء اصطناعي نماذج محادثة مستشارة' },
    planningSec: { tab: 'system', title: 'التخطيط والمخزون العلمي', desc: 'زمن التوريد وكلفة الطلب والحيازة والهدف الشهري', kws: 'تخطيط مخزون علمي هدف شهري توريد طلب شراء كلفة حيازة' },
    healthSec: { tab: 'system', title: 'سلامة البيانات وسعة التخزين', desc: 'فحص بنيوي كامل وحجم بياناتك وسعتها', kws: 'سلامة صحة بيانات تخزين سعة حجم أخطاء فحص' },
    mobileSec: { tab: 'system', title: 'التطبيق على الموبايل', desc: 'تثبيت التطبيق وتحمل أحدث APK', kws: 'موبايل تطبيق جوال تثبيت هاتف شاشة رئيسية apk تحميل' },
  };
  const secVisible = (key) => {
    const meta = SET_SECTIONS[key];
    if (!meta) return true;
    const q = normalizeArabic(setQuery.trim());
    if (!q) return setTab === meta.tab;
    return normalizeArabic(`${meta.title} ${meta.kws}`).includes(q);
  };
  const anySecVisible = Object.keys(SET_SECTIONS).some((k) => secVisible(k));
  const searchMatches = setQuery.trim() ? Object.keys(SET_SECTIONS).filter((k) => secVisible(k)) : [];
  useEffect(() => {
    const q = setQuery.trim();
    if (q.length < 2 || !searchMatches.length) return undefined;
    const tm = window.setTimeout(() => {
      setRecentSearches((prev) => {
        const next = [q, ...prev.filter((x) => normalizeArabic(x) !== normalizeArabic(q))].slice(0, 5);
        try { localStorage.setItem('jannah-settings-recents-v1', JSON.stringify(next)); } catch { }
        return next;
      });
    }, 900);
    return () => window.clearTimeout(tm);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setQuery]);
  // تتبّع حيّ أثناء التمرير: القسم الظاهر حالياً يُضاء بفهرس الأقسام تلقائياً
  useEffect(() => {
    let raf = 0;
    const onScroll = () => {
      if (raf) return;
      raf = window.requestAnimationFrame(() => {
        raf = 0;
        const secs = [...document.querySelectorAll('[data-set-section]')];
        if (!secs.length) return;
        let current = secs[0].dataset.setSection;
        for (const el of secs) {
          if (el.getBoundingClientRect().top <= 200) current = el.dataset.setSection;
          else break;
        }
        if (current) setActiveSec((prev) => (prev === current ? prev : current));
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { window.removeEventListener('scroll', onScroll); if (raf) window.cancelAnimationFrame(raf); };
  }, []);
  // تلوين مصطلح البحث داخل عناوين نتائج البحث
  const hlTitle = (txt) => {
    const q = setQuery.trim();
    if (!q) return txt;
    const i = txt.indexOf(q);
    return i < 0 ? txt : (<>{txt.slice(0, i)}<mark className="set-mark">{txt.slice(i, i + q.length)}</mark>{txt.slice(i + q.length)}</>);
  };
  const jumpToSection = (keyName) => {
    const meta = SET_SECTIONS[keyName];
    if (!meta) return;
    setActiveSec(keyName);
    if (setQuery.trim()) { setSetQuery(''); setSetTab(meta.tab); }
    else if (meta.tab !== setTab) setSetTab(meta.tab);
    window.setTimeout(() => {
      document.getElementById('setsec-' + keyName)?.scrollIntoView({ behavior: document.documentElement?.dataset?.motion === 'reduced' ? 'auto' : 'smooth', block: 'start' });
    }, 90);
  };
  const dbSizeMB = useMemo(() => { try { return JSON.stringify(db).length / 1048576; } catch { return 0; } }, [db]);
  const dq = useMemo(() => dataQuality(db), [db]);
  const lastSnapAt = snapshots.reduce((m, sn) => Math.max(m, Number(sn?.at) || 0), 0);
  const savePlan = (silent = false) => {
    const leadDays = Math.round(parseFloat(planForm.leadDays) || 0);
    const orderCost = parseFloat(planForm.orderCost) || 0;
    const holdingPct = parseFloat(planForm.holdingPct) || 0;
    const monthlyTarget = Math.max(0, parseFloat(planForm.monthlyTarget) || 0);
    if (!(leadDays >= 1 && leadDays <= 60)) return notify('زمن التوريد يجب أن يكون بين ١ و٦٠ يوماً', 'err');
    if (!(holdingPct > 0 && holdingPct <= 100)) return notify('كلفة الحيازة يجب أن تكون أكبر من صفر وأقل من ١٠٠٪ سنوياً', 'err');
    mutate((d) => { d.settings.leadDays = leadDays; d.settings.orderCost = Math.round(orderCost * 100) / 100; d.settings.holdingPct = holdingPct; d.settings.monthlyTarget = Math.round(monthlyTarget * 100) / 100; });
    flashSaved('plan');
    if (!silent) notify('حُفظت قيم التخطيط — ستُستخدم فوراً في توصيات الشراء وأهداف لوحة التحكم 🎯');
  };
  const [pinForm, setPinForm] = useState({ cur: '', next: '', confirm: '' });
  const [mPinForm, setMPinForm] = useState({ cur: '', next: '', confirm: '' });
  const managerPinActive = !!db.settings.managerPinHash;
  const [sensDisc, setSensDisc] = useState(String(db.settings.sensitiveDiscountPct ?? 30));
  const [sensRet, setSensRet] = useState(String(db.settings.sensitiveReturnValue ?? 5000));
  const [reqApproval, setReqApproval] = useState(!!db.settings.requirePoApproval);
  const [wsNeedsMgr, setWsNeedsMgr] = useState(!!db.settings.wholesaleNeedsManager);
  const [poThresh, setPoThresh] = useState(String(db.settings.poApprovalThreshold ?? 0));
  const [roleDraft, setRoleDraft] = useState(() => normalizeRoleMatrix(db.settings.rolePermissions));
  const pinActive = !!db.settings.appPinHash;
  // ─── مؤشر جاهزية الإعدادات + حالة كل قسم + كشف التغييرات غير المحفوظة ───
  const readinessItems = [
    { key: 'store', done: Boolean(db.settings.storeName && db.settings.phone && db.settings.address), label: db.settings.storeName && db.settings.phone && db.settings.address ? 'بيانات المتجر مكتملة' : 'أكمل بيانات المتجر الأساسية', section: 'storeData' },
    { key: 'sync', done: Boolean(sync?.info?.storeId), label: sync?.info?.storeId ? 'المزامنة التلقائية مفعّلة ✓' : 'اربط أجهزتك أو سجّل أول قيد لتفعيلها', section: 'syncCloud' },
    { key: 'lock', done: pinActive, label: pinActive ? 'قفل التطبيق مفعّل' : 'فعّل قفل التطبيق برقم سري', section: 'appLock' },
    { key: 'manager', done: managerPinActive, label: managerPinActive ? 'اعتماد المدير مفعّل' : 'فعّل اعتماد المدير للعمليات الحساسة', section: 'managerSec' },
    { key: 'backup', done: lastSnapAt > 0 || Boolean(db.settings.lastDriveBackup), label: lastSnapAt ? 'لديك نسخة استعادة محفوظة' : 'أنشئ أول نقطة استعادة', section: 'backupSec' },
    { key: 'health', done: health ? health.errors === 0 : null, label: health ? (health.errors === 0 ? 'فحص السلامة سليم' : 'لديك مشاكل سلامة تحتاج مراجعة') : 'شغّل فحص سلامة البيانات', section: 'healthSec' },
  ];
  const readinessDone = readinessItems.filter((i) => i.done === true).length;
  const readinessPct = Math.round((readinessDone / readinessItems.length) * 100);
  const nextReadiness = readinessItems.find((i) => i.done !== true) || readinessItems[0];
  const tabDoneMap = { store: readinessItems[0].done === true, sync: readinessItems[1].done === true || readinessItems[4].done === true, security: readinessItems[2].done === true && readinessItems[3].done === true, system: readinessItems[5].done === true };
  const sectionState = (keyName) => {
    switch (keyName) {
      case 'storeData': { const ok = Boolean(db.settings.storeName && db.settings.phone && db.settings.address); return { done: ok, label: ok ? 'مكتمل' : 'ناقص بيانات' }; }
      case 'theme': return { done: true, label: themeMode === 'auto' ? 'تلقائي مع الشمس' : themeMode === 'dark' ? 'ليلي دائماً' : 'نهاري دائماً' };
      case 'uxSec': { const custom = uiPrefs.textSize !== 'normal' || uiPrefs.density !== 'comfortable' || uiPrefs.motion !== 'system' || uiPrefs.touchTargets !== 'normal'; return { done: null, label: custom ? 'مخصّصة على هذا الجهاز' : 'الافتراضية' }; }
      case 'loyalty': { const ok = Number(db.settings.pointsPer100) > 0; return { done: ok, label: ok ? 'مفعّل' : 'القيم غير مضبوطة' }; }
      case 'couponsSec': { const ok = (db.coupons || []).some((c) => c.active && todayStr() >= c.start && todayStr() <= c.end); return { done: ok, label: ok ? 'أكواد سارية' : 'لا أكواد سارية' }; }
      case 'syncCloud': { const ok = Boolean(sync?.info?.enabled); return { done: ok, label: ok ? 'مفعّلة' : sync?.info?.storeId ? 'متوقفة' : 'غير مربوطة' }; }
      case 'otaSec': return { done: null, label: `الإصدار ${APP_VERSION}` };
      case 'backupSec': return { done: lastSnapAt > 0, label: lastSnapAt ? 'محفوظة' : 'لا نقاط بعد' };
      case 'driveSec': { const ok = Boolean(db.settings.lastDriveBackup); return { done: ok, label: ok ? 'آخر رفع محفوظ' : db.settings.driveClientId ? 'جاهز للرفع' : 'غير مربوط' }; }
      case 'appLock': return { done: pinActive, label: pinActive ? 'مفعّل' : 'معطّل' };
      case 'privacySec': return { done: !!db.settings.maskPhones, label: db.settings.maskPhones ? 'الهواتف مخفية' : 'الهواتف ظاهرة' };
      case 'secScore': return { done: secScoreData.score >= 80, label: `الأمان ${num(secScoreData.score, 0)}٪` };
      case 'managerSec': return { done: managerPinActive, label: managerPinActive ? 'مفعّل' : 'معطّل' };
      case 'roleSec': { const custom = JSON.stringify(normalizeRoleMatrix(db.settings.rolePermissions)) !== JSON.stringify(normalizeRoleMatrix(null)); return { done: custom ? true : null, label: custom ? 'مصفوفة مخصّصة' : 'الافتراضيات' }; }
      case 'auditSec': return { done: (db.auditLog || []).length > 0, label: `${num((db.auditLog || []).length, 0)} حدث` };
      case 'janaSec': { const ok = (assistantProviders || []).some((pp) => pp.configured); return { done: ok, label: ok ? 'سحابي متاح' : 'المحلي يعمل' }; }
      case 'planningSec': return { done: Number(db.settings.monthlyTarget) > 0, label: Number(db.settings.monthlyTarget) > 0 ? 'هدف محدد' : 'بلا هدف شهري' };
      case 'healthSec': return { done: health ? health.errors === 0 : null, label: health ? (health.errors === 0 ? 'سليم' : `${num(health.errors, 0)} مشكلة`) : 'لم يُفحص بعد' };
      case 'mobileSec': return { done: pwaInstalled, label: pwaInstalled ? 'مثبّت على الجهاز' : 'جاهز للتثبيت' };
      default: return { done: null, label: '' };
    }
  };
  const sameVal = (a, b) => String(a ?? '') === String(b ?? '');
  const storeDirty = ['storeName', 'owner', 'phone', 'address', 'taxId', 'taxRate', 'taxIncluded', 'openingBalance', 'receiptMsg', 'pointsPer100', 'pointValue'].some((k) => !sameVal(form[k], db.settings[k]));
  const roleCustom = JSON.stringify(normalizeRoleMatrix(db.settings.rolePermissions)) !== JSON.stringify(normalizeRoleMatrix(null));
  const previewTaxRate = Math.min(100, Math.max(0, Number(form.taxRate) || 0));
  const previewSubtotal = 200;
  const previewTax = form.taxIncluded ? previewSubtotal - previewSubtotal / (1 + previewTaxRate / 100) : previewSubtotal * previewTaxRate / 100;
  const previewTotal = form.taxIncluded ? previewSubtotal : previewSubtotal + previewTax;
  const planDirty = Number(planForm.leadDays) !== Number(db.settings.leadDays ?? 3) || Number(planForm.orderCost) !== Number(db.settings.orderCost ?? 50) || Number(planForm.holdingPct) !== Number(db.settings.holdingPct ?? 25) || Number(planForm.monthlyTarget) !== Number(db.settings.monthlyTarget ?? 0);
  const sensDirty = !sameVal(sensDisc, db.settings.sensitiveDiscountPct ?? 30) || !sameVal(sensRet, db.settings.sensitiveReturnValue ?? 5000) || reqApproval !== !!db.settings.requirePoApproval || !sameVal(poThresh, db.settings.poApprovalThreshold ?? 0) || wsNeedsMgr !== !!db.settings.wholesaleNeedsManager;
  const driveDirty = String(driveForm.driveClientId || '').trim() !== String(db.settings.driveClientId || '').trim() || Number(driveForm.driveIntervalHours) !== Number(db.settings.driveIntervalHours || 24);
  const roleDirty = JSON.stringify(roleDraft) !== JSON.stringify(normalizeRoleMatrix(db.settings.rolePermissions));
  const dirtyGroups = [storeDirty && 'المتجر والولاء', planDirty && 'التخطيط العلمي', sensDirty && 'حدود الاعتماد', driveDirty && 'نسخ درايف', roleDirty && 'صلاحيات الأدوار'].filter(Boolean);
  const hasDirty = dirtyGroups.length > 0;
  const quickSnapshot = () => { try { createSnapshot(db, 'نقطة استعادة يدوية من مركز تحكم الإعدادات'); refreshSnapshots(); notify('تم حفظ نقطة الاستعادة الآن 🛟'); } catch { notify('تعذّر حفظ نقطة الاستعادة الآن', 'err'); } };
  const resetDirty = () => {
    setForm({ ...db.settings });
    setPlanForm({ leadDays: db.settings.leadDays ?? 3, orderCost: db.settings.orderCost ?? 50, holdingPct: db.settings.holdingPct ?? 25, monthlyTarget: db.settings.monthlyTarget ?? 0 });
    setSensDisc(String(db.settings.sensitiveDiscountPct ?? 30)); setSensRet(String(db.settings.sensitiveReturnValue ?? 5000)); setReqApproval(!!db.settings.requirePoApproval); setPoThresh(String(db.settings.poApprovalThreshold ?? 0)); setWsNeedsMgr(!!db.settings.wholesaleNeedsManager);
    setDriveForm({ driveClientId: db.settings.driveClientId || '', driveAuto: Boolean(db.settings.driveAuto), driveIntervalHours: db.settings.driveIntervalHours || 24 });
    setRoleDraft(normalizeRoleMatrix(db.settings.rolePermissions));
    notify('↩️ تم التراجع عن كل التغييرات غير المحفوظة');
  };
  // بوابة أمنية مؤسسية: من جلسة موظف (غير المالك) لا تتغير الأرقام السرية ولا
  // الصلاحيات ولا حدود الاعتماد ولا النسخ الاحتياطية إلا باعتماد رقم المدير.
  const [secGate, setSecGate] = useState(false);
  const secPendingRef = useRef(null);
  const guardSec = (fn) => { if (!currentEmp || !db.settings.managerPinHash) return fn(); secPendingRef.current = fn; setSecGate(true); };
  const pinStrength = (s) => !s ? 'غير مفعّل' : (isV2Secret(s) ? 'قوي — v2 (ملح عشوائي + ٢٠٬٠٠٠ تكرار SHA-256) ✓' : 'تراثي — يُرقّى تلقائياً إلى v2 عند أول تحقق ناجح');
  const appPinStrength = pinStrengthScore(pinForm.next);
  const mgrPinStrength = pinStrengthScore(mPinForm.next);
  // مؤشر الأمان المؤسسي (2.46): درجة موزونة ١٠٠ = ضوابط مكتملة، مع توصية لكل عامل ناقص
  const secScoreData = useMemo(() => {
    const s = db.settings;
    let chainOk = false;
    try { const v = verifyAuditChain(db.auditLog || []); chainOk = v.ok && v.checked > 0; } catch { }
    const factors = [
      { icon: '🔒', label: 'قفل التطبيق برقم سري', done: !!s.appPinHash, points: 20, sec: 'appLock', fix: 'فعّل رقم قفل التطبيق' },
      { icon: '🔐', label: 'تجزئة قوية v2 لقفل التطبيق', done: !!s.appPinHash && isV2Secret(s.appPinHash), points: 10, sec: 'appLock', fix: 'هاش تراثي — سيُرقّى تلقائياً عند أول فتح ناجح' },
      { icon: '👨‍💼', label: 'اعتماد المدير للعمليات الحساسة', done: !!s.managerPinHash, points: 20, sec: 'managerSec', fix: 'فعّل رقم اعتماد المدير (فصل مهام)' },
      { icon: '🔐', label: 'تجزئة قوية v2 لاعتماد المدير', done: !!s.managerPinHash && isV2Secret(s.managerPinHash), points: 10, sec: 'managerSec', fix: 'سيُرقّى هاش المدير عند أول اعتماد ناجح' },
      { icon: '⏱️', label: 'القفل التلقائي عند الخمول', done: Number(s.autoLockMinutes ?? 5) > 0, points: 10, sec: 'appLock', fix: 'فعّل القفل التلقائي عند الخمول' },
      { icon: '📋', label: 'سلسلة التدقيق سليمة وموثقة', done: chainOk, points: 15, sec: 'auditSec', fix: 'راجع سلامة سلسلة التجزئة بسجل التدقيق' },
      { icon: '🛡️', label: 'مصفوفة صلاحيات أدوار مخصصة', done: roleCustom, points: 10, sec: 'roleSec', fix: 'خصّص صلاحيات الأدوار بدل الافتراضيات' },
      { icon: '💾', label: 'نقطة استعادة أو نسخ سحابي', done: (snapshots || []).length > 0 || !!s.lastDriveBackup, points: 5, sec: 'backupSec', fix: 'أنشئ نقطة استعادة الآن من مركز النسخ' },
    ];
    return { factors, score: factors.reduce((a, f) => a + (f.done ? f.points : 0), 0) };
  }, [db.settings, db.auditLog, snapshots, roleCustom]);
  const applyPin = () => guardSec(() => {
    if (pinActive && !verifySecret(pinForm.cur, db.settings.appPinHash)) return notify('الرقم السري الحالي غير صحيح', 'err');
    if (!pinForm.next || pinForm.next.length < 6) return notify('الرقم السري الجديد يجب أن يكون ٦ أرقام/حروف على الأقل (سياسة أمان 2.63)', 'err');
    if (pinForm.next !== pinForm.confirm) return notify('تأكيد الرقم السري غير مطابق', 'err');
    mutate((d) => { d.settings.appPinHash = hashSecret(pinForm.next); });
    setPinForm({ cur: '', next: '', confirm: '' });
    notify('🔒 تم تفعيل قفل التطبيق — سيُطلب الرقم السري عند كل فتح جديد للتطبيق');
});
  const disablePin = () => guardSec(() => {
    if (!verifySecret(pinForm.cur, db.settings.appPinHash)) return notify('أدخل الرقم السري الحالي أولاً لإلغاء القفل', 'err');
    mutate((d) => { d.settings.appPinHash = ''; });
    setPinForm({ cur: '', next: '', confirm: '' });
    notify('تم إلغاء قفل التطبيق 🔓');
});
  const applyManagerPin = () => guardSec(() => {
    if (managerPinActive && !verifySecret(mPinForm.cur, db.settings.managerPinHash)) return notify('رقم المدير الحالي غير صحيح', 'err');
    if (!mPinForm.next || mPinForm.next.length < 6) return notify('رقم المدير الجديد يجب أن يكون ٦ أحرف على الأقل (سياسة أمان 2.63)', 'err');
    if (mPinForm.next !== mPinForm.confirm) return notify('تأكيد رقم المدير غير مطابق', 'err');
    mutate((d) => { d.settings.managerPinHash = hashSecret(mPinForm.next); });
    setMPinForm({ cur: '', next: '', confirm: '' });
    notify('تم حفظ رقم اعتماد المدير 👨‍💼');
});
  const disableManagerPin = () => guardSec(() => {
    if (!verifySecret(mPinForm.cur, db.settings.managerPinHash)) return notify('أدخل رقم المدير الحالي أولاً لإلغائه', 'err');
    mutate((d) => { d.settings.managerPinHash = ''; });
    setMPinForm({ cur: '', next: '', confirm: '' });
    notify('أُلغي اعتماد المدير — الضوابط معطّلة');
});
  const saveSensitive = (silent = false) => guardSec(() => {
    const dp = parseFloat(sensDisc), rv = parseFloat(sensRet), pt = parseFloat(poThresh) || 0;
    if (!(dp >= 0 && dp <= 100)) return notify('نسبة الخصم يجب أن تكون بين ٠ و١٠٠', 'err');
    if (!(rv >= 0)) return notify('حد قيمة المرتجع يجب أن يكون صفراً أو أكثر', 'err');
    if (!(pt >= 0)) return notify('حد الاعتماد التلقائي يجب أن يكون صفراً أو أكثر', 'err');
    mutate((d) => { d.settings.sensitiveDiscountPct = dp; d.settings.sensitiveReturnValue = rv; d.settings.requirePoApproval = reqApproval; d.settings.poApprovalThreshold = pt; d.settings.wholesaleNeedsManager = wsNeedsMgr; });
    flashSaved('sens');
    if (!silent) notify('تم حفظ ضوابط الاعتماد المؤسسي ✅');
});
  const saveRoleMatrix = (silent = false) => guardSec(() => {
    mutate((d) => { d.settings.rolePermissions = roleDraft; });
    flashSaved('roles');
    if (!silent) notify('✅ تم حفظ مصفوفة صلاحيات الأدوار — تُطبَّق من تسجيل الدخول التالي للموظفين');
});
  const lockNow = () => { try { sessionStorage.removeItem('jm-unlocked'); sessionStorage.removeItem('jm-current-employee'); } catch { } window.location.reload(); };
  const [auditFilter, setAuditFilter] = useState('all');
  const [auditVerify, setAuditVerify] = useState(null);
  const [otaStatus, setOtaStatus] = useState(() => getOtaStatus());
  const [otaBusy, setOtaBusy] = useState(false);
  const runOtaCheck = async () => {
    setOtaBusy(true);
    const r = await checkAndDownloadOta(notify, { force: true });
    setOtaBusy(false);
    if (r?.error) notify(r.error, 'err');
    else if (r?.upToDate) notify(`أنت على أحدث نسخة (${r.activeVersion}) — لا تحديثات جديدة ✅`);
    else if (r?.webOnly) notify(`أحدث نسخة ويب هي ${r.latestVersion} — نسخة المتصفح تحدّث نفسها تلقائياً، وتطبيق APK يلتقطها لاسلكياً في الخلفية`);
    setOtaStatus(getOtaStatus(r?.latestVersion ? { latestVersion: r.latestVersion } : {}));
  };
  // تصدير ملخص إعدادات رسمي (جاهزية + بيانات + أمان) — وثيقة مؤسسية قابلة للمشاركة والأرشفة
  const exportSettingsSummary = () => {
    const s = db.settings;
    const lines = [
      '═════════════════════════════════════════════',
      `   ملخص إعدادات «${s.storeName || 'جنة ماركت'}»`,
      `   أُنشئ: ${fmtDateTime(new Date().toISOString())} · الإصدار ${APP_VERSION}`,
      '═════════════════════════════════════════════', '',
      '── بيانات المتجر والضريبة ──',
      `الاسم: ${s.storeName || '—'}`, `المالك / الإدارة: ${s.owner || '—'}`, `التليفون: ${s.phone || '—'}`, `العنوان: ${s.address || '—'}`,
      `الرقم الضريبي: ${s.taxId || '—'}`, `ضريبة القيمة المضافة: ${s.taxRate ?? '—'}٪ (${s.taxIncluded ? 'شاملة بالأسعار' : 'تُضاف على الإجمالي'})`, '',
      '── المزامنة والنسخ التلقائي ──',
      `المزامنة السحابية: ${sync?.info?.enabled ? 'مفعّلة وتلقائية دائمة' : 'غير مفعّلة'}`, `حجم البيانات المحلي: ${num(dbSizeMB, 2)} MB`,
      `آخر نقطة استعادة: ${lastSnapAt ? fmtDateTime(new Date(lastSnapAt).toISOString()) : 'لا توجد بعد'}`, '',
      '── الأمان والحوكمة ──',
      `قفل التطبيق برقم سري: ${pinActive ? 'مفعّل' : 'معطّل'} — ${pinStrength(db.settings.appPinHash)}`, `اعتماد المدير (Maker-Checker): ${managerPinActive ? 'مفعّل' : 'معطّل'} — ${pinStrength(db.settings.managerPinHash)}`, `القفل التلقائي عند الخمول: ${Number(db.settings.autoLockMinutes ?? 5) > 0 ? `كل ${Number(db.settings.autoLockMinutes ?? 5)} دقيقة` : 'معطّل'}`, `مؤشر الأمان المؤسسي: ${num(secScoreData.score, 0)}٪`, `قفل مؤقت ضد التخمين بعد ٥ محاولات فاشلة (تصاعدي حتى ${num(Number(db.settings.lockoutMaxSec) || 300, 0)} ثانية)`,
      `صلاحيات الأدوار: ${roleCustom ? 'مصفوفة مخصّصة' : 'افتراضية'}`, `أحداث سجل التدقيق الموثّقة: ${num((db.auditLog || []).length, 0)}`, '',
      '── جاهزية الإعدادات الأساسية ──',
      ...readinessItems.map((it) => `${it.done === true ? '[✓]' : '[ ]'} ${it.label}`),
      '', `نسبة اكتمال الجاهزية: ${num(readinessPct, 0)}٪`, '',
      '— تقرير تلقائي من مركز تحكم جنة ماركت —',
    ];
    download(`settings-summary-${todayStr()}.txt`, lines.join('\n'), 'text/plain;charset=utf-8');
    notify('تم تصدير ملخص الإعدادات الرسمي ✅');
  };
  const runOtaRollback = async () => {
    try { await rollbackOtaNow(); notify('تمت العودة لنسخة التطبيق الأصلية المدمجة — سيُعاد تحميل الواجهة الآن'); }
    catch { notify('تعذّرت العودة للنسخة الأصلية الآن', 'err'); }
  };
  const auditList = (db.auditLog || []).filter((e) => auditFilter === 'all' || e.type === auditFilter).slice(-200).reverse();
  const exportAudit = () => {
    download(`audit-log-${todayStr()}.txt`, auditReportText(db.auditLog || [], db.settings.storeName), 'text/plain;charset=utf-8');
    notify('تم تنزيل سجل التدقيق 📋');
  };
  const [driveBusy, setDriveBusy] = useState(false);
  const [driveFiles, setDriveFiles] = useState(null);
  const driveConnected = Boolean(getStoredDriveToken());
  const chatsImportRef = useRef(null);
  const [chatSnapshots, setChatSnapshots] = useState(() => listChatSnapshots());
  const chatsCount = (() => { try { const b = JSON.parse(localStorage.getItem('jannah-market-chats-v1') || 'null'); return Array.isArray(b?.conversations) ? b.conversations.length : 0; } catch { return 0; } })();

  useEffect(() => {
    let alive = true;
    fetchSyncHealth()
      .then((h) => { if (alive) { setApiHealth('online'); setAssistantProviders(Array.isArray(h?.assistant?.providers) ? h.assistant.providers : []); } })
      .catch(() => { if (alive) setApiHealth('offline'); });
    return () => { alive = false; };
  }, []);

  const syncStateText = !sync?.info?.storeId
    ? 'غير مفعّلة بعد على هذا الجهاز — اربط كود متجرك بالأسفل، أو سجّل أول قيد حقيقي وستُفعَّل تلقائياً'
    : sync.status === 'syncing'
      ? 'المزامنة التلقائية تعمل الآن…'
      : sync.status === 'error'
        ? 'تعذّر الاتصال مؤقتاً — ستُعاد المحاولة تلقائياً بتراجع زمني، وبياناتك محفوظة بأمان على الجهاز ولن تُفقد'
        : 'مفعّلة تلقائياً بالكامل ✓ — رفع فوري عند أي تعديل، وسحب ودمج كل ٢٠ ثانية بلا أي أزرار';
  const lastSyncText = sync?.info?.lastSyncAt ? fmtDateTime(new Date(sync.info.lastSyncAt).toISOString()) : '—';
  const lastLocalSnapText = useMemo(() => { try { const s = listSnapshots(); return s.length ? fmtDateTime(new Date(s[0].at).toISOString()) : '—'; } catch { return '—'; } }, [db]);
  const lastDriveText = db.settings.lastDriveBackup ? fmtDateTime(new Date(db.settings.lastDriveBackup).toISOString()) : 'غير مهيّأ بعد';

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

  const saveSettings = (silent = false) => {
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
    flashSaved('store');
    if (!silent) notify('تم حفظ الإعدادات ✅ ستنعكس على الكاشير والفواتير فوراً');
  };

  const saveAllSettings = () => {
    if (storeDirty) {
      const tr = parseFloat(form.taxRate);
      if (!(tr >= 0 && tr <= 100)) return notify('نسبة الضريبة يجب أن تكون بين 0 و 100', 'err');
      if (!(parseFloat(form.pointsPer100) > 0)) return notify('«كل كم ج.م = نقطة» يجب أن تكون أكبر من صفر', 'err');
      if (!(parseFloat(form.pointValue) >= 0)) return notify('قيمة النقطة لا يمكن أن تكون سالبة', 'err');
      if ((parseFloat(form.openingBalance) || 0) < 0) return notify('الرصيد الافتتاحي لا يمكن أن يكون سالباً', 'err');
    }
    if (planDirty) {
      const ld = Math.round(parseFloat(planForm.leadDays) || 0);
      if (!(ld >= 1 && ld <= 60)) return notify('زمن التوريد يجب أن يكون بين ١ و٦٠ يوماً', 'err');
      const hp = parseFloat(planForm.holdingPct) || 0;
      if (!(hp > 0 && hp <= 100)) return notify('كلفة الحيازة يجب أن تكون أكبر من صفر وأقل من ١٠٠٪ سنوياً', 'err');
    }
    if (sensDirty) {
      const dp = parseFloat(sensDisc), rv = parseFloat(sensRet), pt = parseFloat(poThresh) || 0;
      if (!(dp >= 0 && dp <= 100)) return notify('نسبة الخصم يجب أن تكون بين ٠ و١٠٠', 'err');
      if (!(rv >= 0)) return notify('حد قيمة المرتجع يجب أن يكون صفراً أو أكثر', 'err');
      if (!(pt >= 0)) return notify('حد الاعتماد التلقائي يجب أن يكون صفراً أو أكثر', 'err');
    }
    if (storeDirty) saveSettings(true);
    if (planDirty) savePlan(true);
    if (sensDirty) saveSensitive(true);
    if (roleDirty) saveRoleMatrix(true);
    if (driveDirty) saveDriveSettings();
    notify('✅ تم حفظ كل التغييرات المعلّقة — ستنعكس فوراً على كل الشاشات');
  };

  const [bkExportOpen, setBkExportOpen] = useState(false);
  const [bkPw, setBkPw] = useState(''); const [bkPw2, setBkPw2] = useState(''); const [bkBusy, setBkBusy] = useState(false); const [bkErr, setBkErr] = useState('');
  const exportBackupPlain = () => guardSec(() => { download(`jannah-market-backup-${todayStr()}.json`, JSON.stringify(db, null, 2), 'application/json'); notify('تم تنزيل النسخة النصية 📦 — ليست مشفّرة، احفظها في مكان آمن'); });
  const exportBackup = () => guardSec(() => { setBkPw(''); setBkPw2(''); setBkErr(''); setBkExportOpen(true); });
  const doExportEncrypted = async () => {
    if (bkPw.length < 6) { setBkErr('كلمة مرور النسخة يجب أن تكون ٦ أحرف على الأقل'); return; }
    if (bkPw !== bkPw2) { setBkErr('تأكيد كلمة المرور غير مطابق'); return; }
    setBkBusy(true); setBkErr('');
    try {
      const env = await encryptBackupJSON(db, bkPw);
      download(`jannah-market-backup-encrypted-${todayStr()}.json`, JSON.stringify(env, null, 2), 'application/json');
      notify('تم تنزيل النسخة المشفّرة 🔐 — بدون كلمة المرور لا يستطيع أحد قراءتها');
      setBkExportOpen(false);
    } catch { setBkErr('تعذّر إنشاء النسخة المشفّرة — حاول مجدداً'); }
    finally { setBkBusy(false); }
  };

  const applyImportedDB = (parsed) => {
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
  };
  const [impEnv, setImpEnv] = useState(null); const [impPw, setImpPw] = useState(''); const [impBusy, setImpBusy] = useState(false); const [impErr, setImpErr] = useState('');
  const doImportEncrypted = async () => {
    if (!impEnv) return;
    setImpBusy(true); setImpErr('');
    try {
      const parsed = await decryptBackupJSON(impEnv, impPw);
      applyImportedDB(parsed);
      setImpEnv(null); setImpPw('');
      notify('تمت استعادة النسخة المشفّرة بنجاح ✅');
    } catch (e) { setImpErr(e?.message === 'bad-password' ? 'كلمة المرور غير صحيحة — لم يتغيّر شيء في بياناتك' : 'تعذّرت قراءة النسخة — تأكد من سلامة الملف'); }
    finally { setImpBusy(false); }
  };
  const importBackup = (e) => {
    const file = e.target.files?.[0]; if (!file) return;
    if (file.size > 80 * 1024 * 1024) { notify('الملف أكبر من ٨٠MB — رُفض حمايةً للجهاز. صدّر نسخة أحدث من التطبيق نفسه فهي أصغر وأسلم.', 'err'); e.target.value = ''; return; }
    file.text().then((text) => {
      guardSec(() => {
        try {
          const parsed = JSON.parse(text);
          if (isEncryptedBackup(parsed)) { setImpEnv(parsed); setImpPw(''); setImpErr(''); return; }
          applyImportedDB(parsed);
          notify('تمت استعادة النسخة الاحتياطية بنجاح ✅');
        } catch { notify('الملف غير صالح — تأكد أنه نسخة احتياطية من هذا التطبيق', 'err'); }
      });
    });
    e.target.value = '';
  };


  const refreshSnapshots = () => setSnapshots(listSnapshots());
  const saveDriveSettings = (extra = {}) => {
    mutate((d) => Object.assign(d.settings, { driveClientId: driveForm.driveClientId.trim(), driveAuto: true, driveIntervalHours: Math.max(1, Number(driveForm.driveIntervalHours) || 24), ...extra }));
  };
  const connectDrive = async () => {
    if (driveBusy) return;
    setDriveBusy(true);
    try {
      saveDriveSettings();
      await requestDriveToken(driveForm.driveClientId);
      notify('تم ربط جوجل درايف بنجاح ☁️ فعّل «النسخ التلقائي» وسيتم رفع نسخ دورية تلقائياً');
      setDriveFiles(null);
    } catch (e) { notify(e?.message || 'تعذّر ربط جوجل درايف', 'err'); }
    finally { setDriveBusy(false); }
  };
  const backupToDriveNow = async () => {
    if (driveBusy) return;
    setDriveBusy(true);
    try {
      saveDriveSettings();
      const up = await uploadBackupToDrive(db);
      mutate((d) => { d.settings.lastDriveBackup = Date.now(); });
      notify(`تم رفع النسخة إلى درايف: ${up.name} ☁️`);
      setDriveFiles(null);
    } catch (e) { notify(e?.message || 'تعذّر رفع النسخة إلى درايف', 'err'); }
    finally { setDriveBusy(false); }
  };
  const refreshDriveList = async () => {
    if (driveBusy) return;
    setDriveBusy(true);
    try { setDriveFiles(await listDriveBackups(8)); }
    catch { notify('تعذّر قراءة نسخ درايف — تحقق من الاتصال ثم حاول مجدداً', 'err'); }
    finally { setDriveBusy(false); }
  };
  const restoreFromDrive = async (file) => {
    if (driveBusy) return;
    setDriveBusy(true);
    try {
      const parsed = await downloadDriveBackup(file.id);
      if (!parsed || typeof parsed !== 'object' || !('products' in parsed) || !('sales' in parsed)) throw new Error('bad');
      replaceDB(parsed);
      setForm((f) => ({ ...f, ...(parsed.settings || {}) }));
      notify('تمت استعادة النسخة من درايف بنجاح ✅ (حُفظت نسخة من بياناتك الحالية كنقطة استعادة)');
    } catch { notify('تعذّرت استعادة النسخة من درايف — تحقق من الاتصال وحاول مجدداً', 'err'); }
    finally { setDriveBusy(false); }
  };


  const exportChats = () => {
    try {
      const raw = localStorage.getItem('jannah-market-chats-v1');
      if (!raw) return notify('لا توجد محادثات محفوظة بعد', 'err');
      download(`jannah-chats-backup-${todayStr()}.json`, raw, 'application/json');
      notify('تم تصدير كل محادثات جنة 📦');
    } catch { notify('تعذّر تصدير المحادثات', 'err'); }
  };
  const importChats = (e) => {
    const file = e.target.files?.[0]; if (!file) return;
    if (file.size > 25 * 1024 * 1024) { notify('ملف المحادثات أكبر من ٢٥MB — رُفض حمايةً للجهاز.', 'err'); e.target.value = ''; return; }
    file.text().then((text) => {
      try {
        const parsed = JSON.parse(text);
        if (!parsed || !Array.isArray(parsed.conversations)) throw new Error('bad');
        try { const cur = JSON.parse(localStorage.getItem('jannah-market-chats-v1') || 'null'); if (cur) createChatSnapshot(cur, 'قبل استيراد محادثات'); } catch { }
        localStorage.setItem('jannah-market-chats-v1', JSON.stringify(parsed));
        notify('تم استيراد المحادثات بنجاح ✅ سيُعاد تحميل التطبيق');
        setTimeout(() => window.location.reload(), 900);
      } catch { notify('الملف غير صالح — تأكد أنه نسخة محادثات من هذا التطبيق', 'err'); }
    });
    e.target.value = '';
  };
  const restoreLatestChatSnapshot = () => {
    const snaps = listChatSnapshots();
    if (!snaps.length) return notify('لا توجد لقطات محادثات بعد', 'err');
    try { localStorage.setItem('jannah-market-chats-v1', JSON.stringify(snaps[0].book)); } catch { notify('تعذّرت الاستعادة — مساحة التخزين ممتلئة غالباً', 'err'); return; }
    notify('تمت استعادة آخر لقطة محادثات ✅ سيُعاد تحميل التطبيق');
    setTimeout(() => window.location.reload(), 900);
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
    <div className="settings-page">
            <div className="card set-hero">
        <div className="set-hero-grid">
          <div className="set-hero-main">
            <div className="set-eyebrow">🎛️ مركز تحكم المتجر · الإصدار {APP_VERSION}</div>
            <h3 style={{ margin: '0 0 4px', fontSize: 22 }}><span className="set-sec-ic" aria-hidden="true">⚙️</span> <span>إعدادات المتجر</span></h3>
            <p style={{ margin: 0, color: 'var(--muted)', fontSize: 13.5, lineHeight: 1.8 }}>كل أدوات <b>{db.settings.storeName || 'جنة ماركت'}</b> في مكان واحد منظم — ابحث للوصول لأي إعداد في ثوانٍ، وتابع جاهزية متجرك من المؤشر، واحفظ كل التغييرات المعلّقة بضغطة واحدة من الرصيف بالأسفل.</p>
            <div className="set-chips" style={{ marginTop: 10 }}>
              <span className="set-chip">📦 الإصدار {APP_VERSION}</span>
              {currentEmp && <span className="set-chip warn">👤 تعمل الآن بـ: {currentEmp.name} ({currentEmp.role})</span>}
              <button type="button" className={`set-chip${sync?.info?.enabled ? ' ok' : ''}`} onClick={() => jumpToSection('syncCloud')}>{sync?.info?.enabled ? `☁️ متصلة · آخر مزامنة ${lastSyncText}` : '☁️ المزامنة غير مفعّلة بعد'}</button>
              <button type="button" className={`set-chip${pinActive ? ' warn' : ''}`} onClick={() => jumpToSection('appLock')}>{pinActive ? '🔒 قفل التطبيق مفعّل' : '🔓 قفل التطبيق معطّل'}</button>
              <button type="button" className={`set-chip${managerPinActive ? ' warn' : ''}`} onClick={() => jumpToSection('managerSec')}>{managerPinActive ? '👨‍💼 اعتماد المدير مفعّل' : '👨‍💼 اعتماد المدير معطّل'}</button>
              <span className="set-chip">💾 حجم البيانات {num(dbSizeMB, 1)} MB</span>
              <button type="button" className="set-chip" onClick={exportSettingsSummary}>🖨️ تصدير ملخص الإعدادات</button>
              <button type="button" className="set-chip" onClick={() => jumpToSection('backupSec')}>{lastSnapAt ? `🕘 آخر نسخة احتياطية ${fmtDateTime(new Date(lastSnapAt).toISOString())}` : '🕘 لا نسخ احتياط محلي بعد'}</button>
            </div>
          </div>
          <div className="set-ready">
            <div className="ready-ring" style={{ '--ready-pct': readinessPct }} role="img" aria-label={`جاهزية الإعدادات ${num(readinessPct, 0)} بالمئة — ${num(readinessDone, 0)} من ${num(readinessItems.length, 0)} مكتمل`}>
              <b key={readinessPct} className="ready-num">{num(readinessPct, 0)}٪</b><small>جاهز</small>
            </div>
            <div className="set-ready-tx">
              <b>جاهزية متجرك</b>
              <span>{num(readinessDone, 0)} من {num(readinessItems.length, 0)} إعدادات أساسية مكتملة</span>
              <button type="button" className="btn gold sm" onClick={() => jumpToSection(nextReadiness.section)}>التالي: {nextReadiness.label} ←</button>
            </div>
          </div>
        </div>
        <div className="set-journey" aria-label="رحلة إعداد المتجر — اضغط أي خطوة للانتقال إليها">
          {readinessItems.map((it, i) => (
            <Fragment key={it.key}>
              {i > 0 && <span className={`j-link${readinessItems[i - 1].done === true ? ' done' : ''}`} aria-hidden="true" />}
              <button type="button" className={`j-node${it.done === true ? ' done' : ''}${nextReadiness.key === it.key && it.done !== true ? ' cur' : ''}`} onClick={() => jumpToSection(it.section)} title={it.label} aria-label={it.label}>
                <span className="j-ic">{it.done === true ? '✓' : num(i + 1, 0)}</span>
                <span className="j-lbl">{it.label}</span>
              </button>
            </Fragment>
          ))}
        </div>
        <div className="set-quick" aria-label="إجراءات سريعة">
          <button type="button" className="set-quick-btn" onClick={() => go?.('pos')}><span className="qa-ic" aria-hidden="true">🛒</span><span><b>الكاشير</b><small>بيع سريع الآن</small></span></button>
          <button type="button" className="set-quick-btn" onClick={() => { if (sync?.info?.enabled) runSyncAction(() => sync.onSyncNow(), 'تمت المزامنة الآن ✅'); else jumpToSection('syncCloud'); }}><span className="qa-ic" aria-hidden="true">☁️</span><span><b>{sync?.info?.enabled ? 'مزامنة الآن' : 'فعّل المزامنة'}</b><small>{sync?.info?.enabled ? `آخر مزامنة ${lastSyncText}` : 'اربط كل أجهزتك'}</small></span></button>
          <button type="button" className="set-quick-btn" onClick={quickSnapshot}><span className="qa-ic" aria-hidden="true">🛟</span><span><b>نقطة استعادة</b><small>احفظ نسخة فورية</small></span></button>
          <button type="button" className="set-quick-btn" onClick={() => { jumpToSection('healthSec'); window.setTimeout(() => runHealth(), 450); }}><span className="qa-ic" aria-hidden="true">🩺</span><span><b>فحص السلامة</b><small>بياناتك سليمة؟</small></span></button>
          <button type="button" className="set-quick-btn" onClick={() => openPalette?.()}><span className="qa-ic" aria-hidden="true">🔍</span><span><b>بحث شامل</b><small>صنف أو قسم أو عميل</small></span></button>
          <button type="button" className="set-quick-btn" onClick={() => openAssistant?.()}><span className="qa-ic" aria-hidden="true">👩‍💼</span><span><b>كلّم جنة</b><small>مساعدتك الذكية</small></span></button>
        </div>
        <div className="set-search">
          <span aria-hidden="true" style={{ fontSize: 17 }}>🔍</span>
          <input id="settings-search" className="input" value={setQuery} onChange={(e) => setSetQuery(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { setSetQuery(''); e.currentTarget.blur(); } }} placeholder="ابحث في الإعدادات… مثال: ضريبة · مزامنة · اعتماد مدير · نسخ احتياطي" aria-label="بحث في الإعدادات" />
          {setQuery && <button type="button" className="btn ghost sm" onClick={() => setSetQuery('')}>مسح ✕</button>}
          <kbd className="set-kbd" aria-hidden="true">Esc</kbd>
        </div>
        {!setQuery.trim() && (
          <div className="set-presets" aria-label="اختصارات سريعة للأقسام المهمة">
            <span>⚡ قفز سريعاً إلى:</span>
            {[['syncCloud', '☁️ المزامنة والنسخ'], ['roleSec', '🛡️ الصلاحيات'], ['managerSec', '👨‍💼 الاعتماد'], ['healthSec', '🩺 السلامة والجودة'], ['backupSec', '💾 النسخ الاحتياطي'], ['storeData', '🏪 بيانات المتجر']].map(([k, label]) => (
              <button key={k} type="button" className="set-preset-chip" onClick={() => jumpToSection(k)}>{label}</button>
            ))}
          </div>
        )}
        {setQuery.trim() ? (
          <div className="set-results">
            <span>وجدنا {num(searchMatches.length, 0)} قسماً مطابقاً:</span>
            {searchMatches.map((k) => <button key={k} type="button" className="set-result-chip" onClick={() => jumpToSection(k)}>{hlTitle(SET_SECTIONS[k].title)} ←</button>)}
          </div>
        ) : recentSearches.length > 0 ? (
          <div className="set-results">
            <span>🕘 أحدث عمليات بحثك:</span>
            {recentSearches.map((q) => <button key={q} type="button" className="set-result-chip ghost" onClick={() => setSetQuery(q)}>{q}</button>)}
          </div>
        ) : null}
      </div>
      <div className={`set-tabs${setQuery.trim() ? ' dim' : ''}`} role="tablist" aria-label="أقسام الإعدادات">
        {SET_TABS.map((tb) => (
          <button key={tb.key} type="button" role="tab" aria-selected={setTab === tb.key} className={`set-tab${setTab === tb.key ? ' sel' : ''}`} onClick={() => { setSetQuery(''); setSetTab(tb.key); }}><span className={`set-tab-dot${tabDoneMap[tb.key] ? ' done' : ''}`} title={tabDoneMap[tb.key] ? 'إعدادات هذا التبويب الأساسية مكتملة' : 'يوجد إعداد أساسي ناقص بهذا التبويب'} aria-hidden="true" />{tb.label}<span className="set-tab-n">{num(tb.count, 0)}</span></button>
        ))}
      </div>
      <div className="set-layout">
        <aside className="set-index" aria-label="فهرس أقسام الإعدادات">
          <div className="set-index-h">{setQuery.trim() ? '🔍 نتائج البحث' : `📑 ${SET_TABS.find((tb) => tb.key === setTab)?.label || ''}`}</div>
          {!setQuery.trim() && (() => { const secs = Object.entries(SET_SECTIONS).filter(([, m]) => m.tab === setTab); const pct = Math.round((secs.filter(([k]) => sectionState(k).done === true).length / Math.max(1, secs.length)) * 100); return (<><div className="set-index-prog" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="اكتمال إعدادات هذا التبويب"><i style={{ width: pct + '%' }} /></div><div className="set-index-prog-tx">اكتمال هذا التبويب: {num(pct, 0)}٪</div></>); })()}
          {Object.entries(SET_SECTIONS).filter(([k, m]) => (setQuery.trim() ? searchMatches.includes(k) : m.tab === setTab)).map(([k, m], idx) => {
            const st = sectionState(k);
            const dirty = k === 'storeData' || k === 'loyalty' ? storeDirty : k === 'planningSec' ? planDirty : k === 'managerSec' ? sensDirty : k === 'driveSec' ? driveDirty : k === 'roleSec' ? roleDirty : false;
            return (
              <button key={k} type="button" className={`set-index-item${activeSec === k ? ' sel' : ''}`} aria-current={activeSec === k ? 'true' : undefined} onClick={() => jumpToSection(k)}>
                <span className="set-index-n">{num(idx + 1, 0)}</span>
                <span className="set-index-tx"><b>{m.title}</b><small>{m.desc}</small></span>
                <span className={`set-dot ${st.done === true ? 'done' : st.done === false ? 'todo' : 'auto'}`} title={st.label} aria-label={st.label} />
                {dirty && <span className="set-dirty-dot" title="لديك تغييرات غير محفوظة هنا" aria-label="تغييرات غير محفوظة" />}
              </button>
            );
          })}
          {!setQuery.trim() && <div className="set-index-foot">اضغط أي قسم للقفز إليه مباشرة — النقطة الخضراء تعني اكتماله، والحمراء تعني أنه يحتاج انتباهك.</div>}
        </aside>
      <div className="set-stack">
      {secVisible('storeData') && (
<div id={"setsec-storeData"} data-set-section="storeData" className="card set-card riseIn" style={{ marginBottom: 0 }}>
          <h3><span className="set-sec-ic" aria-hidden="true">🏪</span> <span>بيانات المتجر والضريبة</span></h3>
          <div className="form-grid">
            <Field label="اسم المتجر"><input className="input" value={form.storeName} onChange={(e) => setForm({ ...form, storeName: e.target.value })} /></Field>
            <Field label="المالك / الإدارة"><input className="input" value={form.owner} onChange={(e) => setForm({ ...form, owner: e.target.value })} /></Field>
            <Field label="رقم التليفون"><input className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
            <Field label="العنوان"><input className="input" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></Field>
            <Field label="الرقم الضريبي"><input className="input" value={form.taxId} onChange={(e) => setForm({ ...form, taxId: e.target.value })} /></Field>
            <Field label="نسبة ضريبة القيمة المضافة ٪" hint="في مصر غالباً ١٤٪ — تنعكس فوراً على الفواتير والتقارير."><input className="input" type="number" value={form.taxRate} onChange={(e) => setForm({ ...form, taxRate: e.target.value })} /></Field>
            <Field label="طريقة الضريبة"><select className="select" value={form.taxIncluded ? '1' : '0'} onChange={(e) => setForm({ ...form, taxIncluded: e.target.value === '1' })}><option value="1">شاملة الضريبة (محتواة بالفاتورة)</option><option value="0">تُضاف الضريبة على الإجمالي</option></select></Field>
            <Field label="رصيد افتتاحي للخزنة (ج.م)" hint="النقد الموجود بالخزنة عند بدء استخدام التطبيق."><input className="input" type="number" value={form.openingBalance} onChange={(e) => setForm({ ...form, openingBalance: e.target.value })} /></Field>
            <Field label="رسالة أسفل الإيصال" span hint="تظهر أسفل كل إيصال وفاتورة مطبوعة — مثل «شكراً لزيارتكم» أو سياسة الاستبدال."><input className="input" value={form.receiptMsg} onChange={(e) => setForm({ ...form, receiptMsg: e.target.value })} /></Field>
          </div>
          <button type="button" className={`btn block${savedFlash === 'store' ? ' saved-ok' : ''}`} onClick={saveSettings}>{savedFlash === 'store' ? '✅ تم الحفظ بنجاح' : '💾 حفظ الإعدادات'}</button>
          <div className="alertbox ok" style={{ marginTop: 12 }}>💰 رصيد الخزنة الحالي المحسوب: <b>{money(safeBalance(db))}</b></div>
          <div className="receipt-zone">
            <div className="receipt-head"><span aria-hidden="true">🧾</span><b>معاينة حية لفاتورة متجرك</b><small>كل ما تكتبه بالأعلى يظهر هنا فوراً — قبل الحفظ</small></div>
            <div className="receipt-preview" role="img" aria-label="معاينة حيّة لشكل الفاتورة ببيانات متجرك الحالية">
              <img className="receipt-logo" src="./logo.png" alt="" />
              <b className="receipt-name">{form.storeName || 'اسم المتجر'}</b>
              {form.address && <span>{form.address}</span>}
              {form.phone && <span dir="ltr">{form.phone}</span>}
              {form.taxId && <span>الرقم الضريبي: {form.taxId}</span>}
              <div className="receipt-sep" aria-hidden="true" />
              <div className="receipt-row"><span>صنف تجريبي ×٢</span><b>{money(previewSubtotal)}</b></div>
              <div className="receipt-row"><span>ضريبة {num(previewTaxRate, 0)}٪{form.taxIncluded ? ' (شاملة)' : ' (تُضاف)'}</span><b>{money(previewTax)}</b></div>
              <div className="receipt-row total"><span>الإجمالي</span><b>{money(previewTotal)}</b></div>
              <div className="receipt-sep" aria-hidden="true" />
              <span className="receipt-msg">{form.receiptMsg || 'شكراً لزيارتكم 🌿'}</span>
              <div className="receipt-tail" aria-hidden="true" />
            </div>
          </div>
        </div>
      )}
      {secVisible('theme') && (
<div id={"setsec-theme"} data-set-section="theme" className="card set-card riseIn" style={{ marginBottom: 0 }}>
            <h3><span className="set-sec-ic" aria-hidden="true">🎨</span> <span>المظهر — نهاري وليلي تلقائياً</span></h3>
            <p style={{ fontSize: 13.5, color: 'var(--muted)', lineHeight: 1.9, marginTop: 0 }}>
              «تلقائي» يبدّل التطبيق وحده مع الشمس: <b>نهاري من الشروق</b> و<b>ليلي من المغرب</b>،
              محسوباً فلكياً من مواقيت الصلاة وموقعك المحفوظ ({autoInfo.sunriseLabel} ← {autoInfo.maghribLabel} اليوم) — بلا أي تدخل منك.
            </p>
            <div className="theme-tiles" role="group" aria-label="اختيار وضع المظهر">
              <button type="button" className={`theme-tile${themeMode === 'auto' ? ' sel' : ''}`} aria-pressed={themeMode === 'auto'} onClick={() => setThemeMode?.('auto')}>
                <span className="tt-preview tt-auto"><i style={{ height: '45%' }} /><i style={{ height: '80%' }} /><i style={{ height: '60%' }} /></span>
                <span className="tt-lbl">🌓 تلقائي (شروق/مغرب)</span>
              </button>
              <button type="button" className={`theme-tile${themeMode === 'light' ? ' sel' : ''}`} aria-pressed={themeMode === 'light'} onClick={() => setThemeMode?.('light')}>
                <span className="tt-preview tt-light"><i style={{ height: '45%' }} /><i style={{ height: '80%' }} /><i style={{ height: '60%' }} /></span>
                <span className="tt-lbl">☀️ نهاري دائماً</span>
              </button>
              <button type="button" className={`theme-tile${themeMode === 'dark' ? ' sel' : ''}`} aria-pressed={themeMode === 'dark'} onClick={() => setThemeMode?.('dark')}>
                <span className="tt-preview tt-dark"><i style={{ height: '45%' }} /><i style={{ height: '80%' }} /><i style={{ height: '60%' }} /></span>
                <span className="tt-lbl">🌙 ليلي دائماً</span>
              </button>
            </div>
            <div className="alertbox ok" style={{ marginTop: 12 }}>
              {themeMode === 'auto'
                ? <>الوضع الآن: <b>{theme === 'dark' ? 'ليلي 🌙 — يضيء وحده عند الشروق' : 'نهاري ☀️ — يُعتّم وحده عند المغرب'}</b> (الشروق {autoInfo.sunriseLabel} · المغرب {autoInfo.maghribLabel})</>
                : <>الوضع اليدوي مفعّل: <b>{theme === 'dark' ? 'ليلي 🌙' : 'نهاري ☀️'}</b> — اختر «تلقائي» ليتبدل مع الشمس كل يوم دون لمس شيء.</>}
            </div>
            <p style={{ fontSize: 12.5, color: 'var(--muted)', lineHeight: 1.9, margin: '4px 0 0' }}>
              ⌨️ اختصارات سريعة: <b dir="ltr">Ctrl+K</b> لفتح «جنة» · <b dir="ltr">Esc</b> لإغلاق النافذة العلوية · <b dir="ltr">Enter</b> في بحث الكاشير لإضافة الصنف مباشرة · قارئ الباركود يعمل بمسح الكود والضغط على Enter في أي مكان بالكاشير.
            </p>
          </div>
      )}
            {secVisible('uxSec') && (
<div id="setsec-uxSec" data-set-section="uxSec" className="card set-card riseIn" style={{ marginBottom: 0 }}>
            <h3><span className="set-sec-ic" aria-hidden="true">🎛️</span> <span>تجربة الاستخدام والواجهة</span></h3>
            <p className="set-desc">اضبط الواجهة على يدك — تُطبَّق التغييرات <b>فوراً على كل الشاشات</b> (لوحة التحكم والكاشير وكل الأقسام) وتُحفظ على هذا الجهاز.</p>
            <div className="ux-grid">
              <div className="ux-item">
                <b>🔤 حجم النص</b><span>مناسب للقراءة السريعة أو أكبر لراحة العين</span>
                <Segmented ariaLabel="حجم النص" value={uiPrefs.textSize} onChange={(v) => setUiPrefs?.({ textSize: v })} options={[{ value: 'normal', label: 'عادي' }, { value: 'large', label: 'كبير' }, { value: 'xlarge', label: 'كبير جداً' }]} />
              </div>
              <div className="ux-item">
                <b>🧱 كثافة الواجهة</b><span>مريحة وواسعة أو مدمجة لعرض أكثر</span>
                <Segmented ariaLabel="كثافة الواجهة" value={uiPrefs.density} onChange={(v) => setUiPrefs?.({ density: v })} options={[{ value: 'comfortable', label: 'مريحة' }, { value: 'compact', label: 'مدمجة' }]} />
              </div>
              <div className="ux-item">
                <b>🎞️ الحركة والانتقالات</b><span>حسب نظام جهازك أو كاملة أو مخففة تماماً</span>
                <Segmented ariaLabel="الحركة والانتقالات" value={uiPrefs.motion} onChange={(v) => setUiPrefs?.({ motion: v })} options={[{ value: 'system', label: 'حسب الجهاز' }, { value: 'full', label: 'كاملة' }, { value: 'reduced', label: 'مخففة' }]} />
              </div>
              <div className="ux-item">
                <b>👆 أهداف اللمس</b><span>أزرار أكبر أسهل في اللمس السريع بالمتجر</span>
                <Segmented ariaLabel="أهداف اللمس" value={uiPrefs.touchTargets} onChange={(v) => setUiPrefs?.({ touchTargets: v })} options={[{ value: 'normal', label: 'عادية' }, { value: 'large', label: 'كبيرة' }]} />
              </div>
            </div>
            <div className="theme-preview-wrap">
              <div className="spread" style={{ flexWrap: 'wrap', gap: 8 }}>
                <b>🖥️ معاينة حيّة للواجهة</b>
                <Segmented ariaLabel="جهاز المعاينة" value={previewDevice} onChange={setPreviewDevice} options={[{ value: 'desktop', label: '🖥️ كمبيوتر' }, { value: 'mobile', label: '📱 موبايل' }]} />
              </div>
              <div className={`theme-preview ${previewDevice}`} aria-hidden="true">
                <div className="tp-side"><i /><i /><i /></div>
                <div className="tp-main">
                  <div className="tp-bar" />
                  <div className="tp-cards"><span /><span /><span /></div>
                  <div className="tp-line" /><div className="tp-line short" />
                </div>
              </div>
              <p style={{ fontSize: 12.5, color: 'var(--muted)', lineHeight: 1.9, margin: '6px 0 0' }}>المعاينة تعكس مظهرك الحالي ({theme === 'dark' ? 'ليلي 🌙' : 'نهاري ☀️'}) وحجم النص والكثافة اللذين اخترتهما فوق — جرّب التبديل وشاهد الفرق فوراً.</p>
            </div>
            <div className="row" style={{ marginTop: 12 }}>
              <button type="button" className="btn ghost sm" onClick={() => { setUiPrefs?.({ textSize: 'normal', density: 'comfortable', motion: 'system', touchTargets: 'normal' }); notify('↺ أُعيدت تجربة الاستخدام للوضع الافتراضي'); }}>↺ إعادة ضبط تجربة الاستخدام</button>
              <button type="button" className="btn ghost sm" onClick={() => openPalette?.()}>🔍 جرّب البحث الشامل</button>
              <button type="button" className="btn ghost sm" onClick={() => go?.('pos')}>🛒 جرّبها بالكاشير الآن</button>
            </div>
          </div>
      )}
{secVisible('loyalty') && (
<div id={"setsec-loyalty"} data-set-section="loyalty" className="card set-card riseIn" style={{ marginBottom: 0 }}>
            <h3><span className="set-sec-ic" aria-hidden="true">⭐</span> <span>نظام نقاط الولاء</span></h3>
            <div className="form-grid">
              <Field label="كل كم ج.م شراء = نقطة؟ (كل ١٠٠ ج.م)" hint="مثال: ١٠٠ تعني نقطة واحدة مقابل كل ١٠٠ جنيه شراء."><input className="input" type="number" value={form.pointsPer100} onChange={(e) => setForm({ ...form, pointsPer100: e.target.value })} /></Field>
              <Field label="قيمة النقطة عند الاستبدال (ج.م)"><input className="input" type="number" step="0.25" value={form.pointValue} onChange={(e) => setForm({ ...form, pointValue: e.target.value })} /></Field>
            </div>
            <p style={{ fontSize: 13, color: 'var(--muted)', margin: '4px 0 0' }}>تُمنح النقاط تلقائياً عند البيع للعميل المسجل، ويمكنه استبدالها كخصم من شاشة الكاشير.</p>
          </div>
      )}
      {secVisible('syncCloud') && (
<div id={"setsec-syncCloud"} data-set-section="syncCloud" className="card set-card riseIn" style={{ marginBottom: 0 }}>
            <h3><span className="set-sec-ic" aria-hidden="true">☁️</span> <span>المزامنة السحابية (الموبايل ↔ الموقع)</span></h3>
            <p style={{ fontSize: 13.5, color: 'var(--muted)', lineHeight: 1.8 }}>
              <b>المزامنة تلقائية بالكامل</b> بعد الربط مرة واحدة بكود المتجر: كل تعديل (بيع، صنف، مصروف…) يُرفع خلال ثوانٍ،
              وأي تعديل من جهاز آخر (الموبايل APK أو الموقع أو ويندوز) يصلك خلال ٢٠ ثانية — بلا أزرار وبلا تدخل منك.
              عند اختلاف الأجهزة لا يُستبدل شيء أبداً: <b>دمج ثلاثي آمن</b> يحتفظ بكل القيود والسجلات من الجانبين مع تحقق من كل رفع وإعادة محاولة تلقائية عند انقطاع الاتصال،
              وبدون إنترنت تُحفظ البيانات محلياً بـ٤ طبقات حماية.
            </p>
            <div className="alertbox ok">الحالة: <b>{syncStateText}</b> · آخر مزامنة سحابية: {lastSyncText}</div>
            <div style={{ marginTop: 10 }}>
              {[
                ['💾 آخر نسخة احتياطية محلية تلقائية', lastLocalSnapText, 'لقطة كل ٥ دقائق + قبل أي دمج أو استبدال — تُستعاد من قسم النسخ بالأسفل'],
                ['🗄️ مرآة التخزين الدائم (هذا الجهاز)', idbInfo ? fmtDateTime(new Date(idbInfo.at).toISOString()) : '—', 'تعمل مهما كبرت البيانات أو امتلأت مساحة المتصفح'],
                ['☁️ آخر نسخ احتياطي إلى جوجل درايف', lastDriveText, 'تلقائي حسب الفاصل المحدد بقسم النسخ الاحتياطي بالأسفل'],
              ].map(([label, val, hint]) => (
                <div key={label} className="spread" style={{ padding: '6px 0', borderTop: '1px dashed var(--line)' }}>
                  <span style={{ fontSize: 13 }}><b>{label}:</b> {val}<br /><span style={{ color: 'var(--muted)', fontSize: 12 }}>{hint}</span></span>
                </div>
              ))}
            </div>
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
                  <button type="button" className="btn sm" onClick={copySyncCode}>📋 نسخ الكود</button>
                  <button type="button" className="btn ghost sm" disabled={syncBusy} onClick={() => runSyncAction(() => sync.onSyncNow(), 'تمت المزامنة الآن ✅')}>🔄 مزامنة الآن (اختياري)</button>
                  <a className="btn ghost sm" href={`https://ganaamarket.web.app/#sync=${sync.info.storeId}`} target="_blank" rel="noreferrer">🌐 فتح الموقع بالكود جاهزاً</a>
                </div>
                <p style={{ fontSize: 13, color: 'var(--muted)', lineHeight: 1.9, marginBottom: 0 }}>
                  على الجهاز الآخر افتح «الإعدادات ← المزامنة السحابية»، الصق هذا الكود واضغط «ربط ودمج بأمان» —
                  بعدها يعمل كل جهاز مربوط بنفس الكود على نسخة واحدة دائماً وبمزامنة تلقائية كاملة، بلا أي فقدان لأي قيد من أي جهاز.
                </p>
              </>
            ) : (
              <>
                <Field label="🔑 كود الربط من جهاز آخر (انسخه من إعدادات ذلك الجهاز)"><input className="input sync-code" dir="ltr" value={pairCode} onChange={(e) => setPairCode(e.target.value)} placeholder="jm-…" /></Field>
                <div className="row">
                  <ConfirmButton label="🔗 ربط الكود ودمج البيانات بأمان" className="btn sm" title="ربط ودمج بأمان — بلا أي استبدال" text="سيُدمج كل ما على هذا الجهاز مع نسخة السحابة المرتبطة بالكود دون حذف أو استبدال أي شيء من الجانبين، وتُحفظ نسخة احتياطية من الجانبين قبل الدمج. بعد الربط تصبح المزامنة تلقائية بالكامل للأبد." onConfirm={() => runSyncAction(() => sync.onPair(pairCode), 'تم الربط والدمج بأمان — بيانات الجهازين مدموجة كاملة الآن ☁️')} />
                </div>
                <div className="alertbox warn" style={{ marginTop: 12 }}>ليس لديك كود بعد؟ أنشئ متجراً جديداً من هذا الجهاز واربط أجهزتك الأخرى به — أو تجاهل كل شيء: سجّل أول قيد حقيقي (بيع/شراء/مصروف) وسيُنشأ كود المزامنة ويُفعَّل تلقائياً دون لمس أي زر.</div>
                <ConfirmButton label="✨ إنشاء متجر جديد ورفع بيانات هذا الجهاز" className="btn sm gold" title="إنشاء متجر مزامنة جديد؟" text="سيتم إنشاء كود ربط جديد ورفع بيانات هذا الجهاز الحالية إلى السحابة. ستجد الكود بالأعلى لربط الأجهزة الأخرى به." onConfirm={() => runSyncAction(() => sync.onCreate(), 'تم إنشاء متجر المزامنة ورفع البيانات ☁️ انسخ كود الربط للأجهزة الأخرى')} />
              </>
            )}
          </div>
      )}
      {secVisible('janaSec') && (
<div id={"setsec-janaSec"} data-set-section="janaSec" className="card set-card riseIn" style={{ marginBottom: 0 }}>
            <h3><span className="set-sec-ic" aria-hidden="true">👩‍💼</span> <span>جنة — مستشارتك الذكية متعددة النماذج</span></h3>
            <p style={{ fontSize: 13.5, color: 'var(--muted)', lineHeight: 1.8 }}>
              «جنة» مستشارتك الذكية في إدارة السوبر ماركت — عقلية استشارية محترفة ومبدعة تقرأ بيانات متجرك وتجاوب فوراً عن المبيعات والأرباح والمخزون والصلاحية والآجل والخزنة،
              وينفّذ إجراءات كاملة بالكلام أو الصوت بموافقتك (إضافة وتعديل أصناف وتصنيفات، عملاء وموردون وموظفون، مصروفات ومدفوعات آجل، تعديل مخزون وأسعار، تسجيل حضور، وتنقّل بين الشاشات)،
              ويحلّل صور فواتير الموردين والأصناف بالنموذج السحابي البصري.
              يعمل بالمحلي فوراً وبدون إنترنت، وعند تفعيل نموذج سحابي يجيب أيضاً على الأسئلة العامة والتحليلات المركبة ويقترح إجراءات تنفيذ منظمة.
            </p>
            <div className="alertbox ok">
              {assistantProviders === null
                ? 'جارٍ التحقق من حالة النماذج السحابية…'
                : assistantProviders.some((p) => p.configured)
                  ? <>النماذج السحابية المتاحة الآن: <b>{assistantProviders.filter((p) => p.configured).map((p) => p.name).join(' · ')}</b> — يختار التطبيق الأقوى منها تلقائياً مع رجوع فوري للمحلي عند أي عطل.</>
                  : <>يعمل حالياً بالمحلي الفوري 📱 — أضف مفتاح نموذج سحابي (الخطوات بالأسفل) لتفعيل قدرات أعمق.</>}
            </div>
            <p style={{ fontSize: 13, color: 'var(--muted)', lineHeight: 1.9 }}>
              لتفعيل نموذج قوي مجاني: افتح <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">Google AI Studio</a> وأنشئ مفتاح API مجاني،
              ثم في Vercel بمشروع <b dir="ltr">jannah-market-api</b> ← Settings ← Environment Variables أضف المتغير <b dir="ltr">GEMINI_API_KEY</b> ونفّذ Redeploy.
              يدعم المساعد أيضاً <span dir="ltr">OPENAI_API_KEY</span> و<span dir="ltr">ANTHROPIC_API_KEY</span> و<span dir="ltr">XAI_API_KEY</span> (Grok) و<span dir="ltr">DEEPSEEK_API_KEY</span> و<span dir="ltr">OPENROUTER_API_KEY</span> و<span dir="ltr">MISTRAL_API_KEY</span> و<span dir="ltr">NVIDIA_API_KEY</span> و<span dir="ltr">GROQ_API_KEY</span> بنفس الطريقة — أضف أياً منها وسيُفضّل الأقوى المتاح دائماً، مع رجوع فوري للمحلي عند أي عطل. كما يدعم التطبيق مزوّد Pollinations المجاني تماماً وبدون أي مفتاح أو بطاقة كخط أخير قبل الرجوع للمحلي — لا يُستخدم أي مزوّد مدفوع في التطبيق إطلاقاً.
              في نافذة المساعد يمكنك اختيار الوضع: تلقائي / الأقوى سحابياً / سريع سحابياً / محلي فقط.
            </p>
            <div className="form-grid" style={{ marginBottom: 10 }}>
              <Field label="مفتاح Gemini لصوت جنة المباشر (Aoede) — اختياري"><input className="input" type="password" dir="ltr" autoComplete="off" placeholder="الصق المفتاح من Google AI Studio" value={geminiKeyDraft} onChange={(e) => setGeminiKeyDraft(e.target.value)} /></Field>
            </div>
            <div className="row" style={{ marginBottom: 12 }}>
              <button type="button" className="btn sm" onClick={saveGeminiKey}>💾 حفظ المفتاح على هذا الجهاز</button>
              {geminiKeyDraft && <button type="button" className="btn ghost sm" onClick={clearGeminiKey}>🗑️ إزالة المفتاح</button>}
              <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>🔒 يُحفظ على جهازك فقط — لا يُرفع لأي حزمة ولا يُزامَن. بدونه يعمل صوت جنة بسلمى العصبية عبر خادم الصوت تلقائياً.</span>
            </div>
            <button type="button" className="btn sm gold" onClick={() => openAssistant?.()}>👩‍💼 كلّم جنة الآن</button>
          </div>
      )}
      {secVisible('otaSec') && (
<div id={"setsec-otaSec"} data-set-section="otaSec" className="card set-card riseIn" style={{ marginBottom: 0 }}>
            <h3><span className="set-sec-ic" aria-hidden="true">🔄</span> <span>تحديثات التطبيق التلقائية — APK واحد دائماً في أحدث نسخة</span></h3>
            <p style={{ fontSize: 13.5, color: 'var(--muted)', lineHeight: 1.9, marginTop: 0 }}>
              من الآن <b>لا حاجة لإعادة تثبيت نسخ جديدة</b>: يتحقق التطبيق من خادم التحديثات عند كل فتح (وبعد عودة الاتصال)،
              ينزّل نسخة الويب الجديدة في الخلفية بعد التحقق من بصمتها الرقمية SHA-256، ويطبقها تلقائياً عند إعادة فتح التطبيق.
              إن تعذّر إقلاع أي تحديث يتراجع التطبيق وحده لنسخته الأصلية بأمان. إعادة تثبيت APK تبقى فقط لتغييرات نادرة في طبقة النظام.
              {!otaStatus.native && ' (في نسخة المتصفح/PWA التحديث تلقائي أصلاً عبر Service Worker — هذه البطاقة لإصدار APK).'}
            </p>
            <div style={{ fontSize: 13.5, lineHeight: 2, background: 'var(--green-light)', borderRadius: 10, padding: '8px 12px', marginBottom: 10 }}>
              📦 نسخة هذا الـAPK المدمجة: <b>{otaStatus.bundledVersion}</b>
              {' '}· النسخة العاملة الآن: <b>{otaStatus.activeVersion}</b>
              {otaStatus.pendingVersion ? <> · بانتظار التطبيق عند الفتح القادم: <b>{otaStatus.pendingVersion}</b></> : ' · لا تحديثات معلّقة'}
              {otaStatus.latestVersion && compareVersions(otaStatus.latestVersion, otaStatus.activeVersion) > 0 ? <> · أحدث نسخة على الخادم: <b>{otaStatus.latestVersion}</b></> : ''}
            </div>
            <div className="row">
              <button type="button" className="btn sm" onClick={runOtaCheck} disabled={otaBusy}>{otaBusy ? '⏳ جارٍ التحقق والتجهيز…' : '🔄 التحقق من تحديث الآن'}</button>
              {compareVersions(otaStatus.activeVersion, otaStatus.bundledVersion) > 0 && (
                <ConfirmButton label="↩️ العودة لنسخة الـAPK الأصلية" className="btn ghost sm" title="التراجع عن تحديثات OTA؟" text="سيتوقف التطبيق عن تحميل الحزم المحدّثة من المجلد المحلي ويعود فوراً للنسخة المدمجة داخل الـAPK الحالي. بياناتك لا تتأثر." onConfirm={runOtaRollback} />
              )}
              <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>النسخة الحالية للواجهة: ‏{APP_VERSION}</span>
            </div>
          </div>
      )}
      {secVisible('planningSec') && (
<div id={"setsec-planningSec"} data-set-section="planningSec" className="card set-card riseIn" style={{ marginBottom: 0 }}>
            <h3><span className="set-sec-ic" aria-hidden="true">🎯</span> <span>التخطيط والمخزون العلمي</span></h3>
            <p style={{ fontSize: 13.5, color: 'var(--muted)', lineHeight: 1.9, marginTop: 0 }}>
              تُستخدم هذه القيم في «توصيات الشراء» بشاشة المخزون (نقطة إعادة طلب ومخزون أمان وكمية اقتصادية EOQ)
              وفي «إدارة الشهر بالأهداف» بلوحة التحكم. زمن التوريد = متوسط الأيام من طلبك للمورد حتى الاستلام الفعلي على الرف.
            </p>
            <div className="form-grid">
              <Field label="زمن التوريد المعتاد (أيام)"><input className="input" type="number" min="1" max="60" value={planForm.leadDays} onChange={(e) => setPlanForm({ ...planForm, leadDays: e.target.value })} /></Field>
              <Field label="هدف مبيعات شهري (ج.م) — ٠ يعني بلا هدف"><input className="input" type="number" min="0" value={planForm.monthlyTarget} onChange={(e) => setPlanForm({ ...planForm, monthlyTarget: e.target.value })} /></Field>
              <Field label="كلفة تنفيذ أمر شراء واحد (ج.م)"><input className="input" type="number" min="0" value={planForm.orderCost} onChange={(e) => setPlanForm({ ...planForm, orderCost: e.target.value })} /></Field>
              <Field label="كلفة حيازة المخزون السنوية (٪ من قيمة التكلفة)"><input className="input" type="number" min="1" max="100" value={planForm.holdingPct} onChange={(e) => setPlanForm({ ...planForm, holdingPct: e.target.value })} /></Field>
            </div>
            <button type="button" className={`btn sm${savedFlash === 'plan' ? ' saved-ok' : ''}`} onClick={savePlan}>{savedFlash === 'plan' ? '✅ تم الحفظ' : '💾 حفظ قيم التخطيط'}</button>
          </div>
      )}
      {secVisible('secScore') && (
<div id={"setsec-secScore"} data-set-section="secScore" className="card set-card riseIn" style={{ marginBottom: 0 }}>
            <h3><span className="set-sec-ic" aria-hidden="true">🛡️</span> <span>مؤشر الأمان المؤسسي</span></h3>
            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'flex-start' }}>
              <div className="ready-ring" style={{ '--ready-pct': secScoreData.score }} role="img" aria-label={`مؤشر الأمان المؤسسي ${num(secScoreData.score, 0)} بالمئة`}>
                <b key={secScoreData.score} className="ready-num">{num(secScoreData.score, 0)}٪</b><small>أمان</small>
              </div>
              <div className="set-posture" style={{ flex: 1, minWidth: 260 }} aria-label="عوامل مؤشر الأمان">
                {secScoreData.factors.map((f) => (
                  <button key={f.label} type="button" className={`posture-tile${f.done ? ' ok' : ' warn'}`} onClick={() => jumpToSection(f.sec)} title={`${f.label}: ${f.done ? 'مكتمل' : f.fix} — اضغط للانتقال`}>
                    <span className="posture-ic" aria-hidden="true">{f.done ? '✅' : f.icon}</span>
                    <span className="posture-tx"><b>{f.label}</b><small>{f.done ? `${num(f.points, 0)} نقطة مكتملة` : f.fix}</small></span>
                    <span className={`posture-dot${f.done ? '' : ' todo'}`} aria-hidden="true" />
                  </button>
                ))}
              </div>
            </div>
            <p style={{ fontSize: 12.5, color: 'var(--muted)', margin: '8px 0 0', lineHeight: 1.9 }}>
              درجة موزونة من ١٠٠ تقيس جاهزية الضوابط المؤسسية لمتجرك: أقفال التطبيق والاعتماد، قوة التجزئة، القفل التلقائي، سلامة سلسلة التدقيق، تخصيص الصلاحيات، ووجود نسخ استعادة. كل عامل ناقص يعرض التوصية — واضغطه للانتقال الفوري لإصلاحه.
            </p>
          </div>
      )}
      {secVisible('privacySec') && (
<div id={"setsec-privacySec"} data-set-section="privacySec" className="card set-card riseIn" style={{ marginBottom: 0 }}>
            <h3><span className="set-sec-ic" aria-hidden="true">🔒</span> <span>الخصوصية وإخفاء البيانات</span></h3>
            <p style={{ fontSize: 13, color: 'var(--muted)', lineHeight: 1.8 }}>حماية بيانات العملاء والموظفين من النظر العابر على الشاشات المشتركة: عند التفعيل تُخفى أوساط أرقام الهواتف في كل العروض (مثال: 0100•••21) — البيانات الأصلية محفوظة كاملة ولا تتغير، والإخفاء سطحي للعرض فقط.</p>
            <label className="set-switch-row">
              <span>إخفاء وسط أرقام الهواتف في العرض</span>
              <input type="checkbox" className="perm-check" checked={!!db.settings.maskPhones} aria-label="إخفاء أرقام الهواتف بالعرض" onChange={(e) => mutate((d) => { d.settings.maskPhones = e.target.checked; })} />
            </label>
            <p style={{ fontSize: 12, color: 'var(--muted)', margin: '4px 0 0', lineHeight: 1.8 }}>المخوّلون يرون الرقم كاملاً عند التعديل من بيانات العميل/الموظف — الإخفاء للعرض العام فقط ولا يؤثر على الاتصال أو واتساب.</p>
            <label className="set-switch-row" style={{ marginTop: 8 }}>
              <span>تنبيهات سطح المكتب لملاحظات الصحة الحرجة</span>
              <input type="checkbox" className="perm-check" checked={!!db.settings.alertNotifications} aria-label="تنبيهات الصحة الحرجة" onChange={(e) => mutate((d) => { d.settings.alertNotifications = e.target.checked; })} />
            </label>
            <div style={{ marginTop: 4 }}>
              <button type="button" className="btn ghost sm" onClick={async () => { try { if (typeof Notification === 'undefined') { notify('هذا المتصفح لا يدعم إشعارات سطح المكتب', 'err'); return; } const perm = await Notification.requestPermission(); notify(perm === 'granted' ? 'تم منح إذن الإشعارات 🔔 — فعّل المفتاح أعلاه لتصلك تنبيهات الصحة الحرجة' : 'لم يُمنح إذن الإشعارات — اسمح به من إعدادات متصفحك ثم حاول مجدداً', perm === 'granted' ? '' : 'err'); } catch { notify('تعذّر طلب إذن الإشعارات في هذا المتصفح', 'err'); } }}>🔔 تفعيل إشعارات المتصفح</button>
              <span style={{ fontSize: 12, color: 'var(--muted)', marginInlineStart: 8 }}>تصلك مرة يومياً بحد أقصى عند وجود ملاحظات خطورة عالية (صلاحية منتهية، باركود مكرر…)</span>
            </div>
          </div>
      )}
      {secVisible('appLock') && (
<div id={"setsec-appLock"} data-set-section="appLock" className="card set-card riseIn" style={{ marginBottom: 0 }}>
            <h3><span className="set-sec-ic" aria-hidden="true">🔒</span> <span>قفل التطبيق برقم سري</span></h3>
            <div className="set-posture" aria-label="الوضع الأمني الحالي للمتجر">
              {[
                { icon: '🔒', label: 'قفل التطبيق', val: pinActive ? 'مفعّل' : 'معطّل', ok: pinActive, sec: 'appLock' },
                { icon: '👨‍💼', label: 'اعتماد المدير', val: managerPinActive ? 'مفعّل' : 'معطّل', ok: managerPinActive, sec: 'managerSec' },
                { icon: '🛡️', label: 'صلاحيات الأدوار', val: roleCustom ? 'مصفوفة مخصّصة' : 'افتراضية', ok: roleCustom, sec: 'roleSec' },
                { icon: '📋', label: 'سجل التدقيق', val: `${num((db.auditLog || []).length, 0)} حدث موثّق`, ok: (db.auditLog || []).length > 0, sec: 'auditSec' },
                { icon: '⏱️', label: 'القفل التلقائي', val: pinActive ? (Number(db.settings.autoLockMinutes ?? 5) > 0 ? `كل ${num(Number(db.settings.autoLockMinutes ?? 5), 0)} دقيقة` : 'معطّل') : 'بلا قفل', ok: pinActive && Number(db.settings.autoLockMinutes ?? 5) > 0, sec: 'appLock' },
              ].map((t) => (
                <button key={t.label} type="button" className={`posture-tile${t.ok ? ' ok' : ' warn'}`} onClick={() => jumpToSection(t.sec)} title={`${t.label}: ${t.val} — اضغط للانتقال`}>
                  <span className="posture-ic" aria-hidden="true">{t.icon}</span>
                  <span className="posture-tx"><b>{t.label}</b><small>{t.val}</small></span>
                  <span className={`posture-dot${t.ok ? '' : ' todo'}`} aria-hidden="true" />
                </button>
              ))}
            </div>
            <p style={{ fontSize: 13.5, color: 'var(--muted)', lineHeight: 1.9, marginTop: 0 }}>
              {pinActive
                ? 'القفل <b>مفعّل</b> — يُطلب الرقم السري عند فتح التطبيق في نافذة/جلسة جديدة، ويوجد زر «قفل التطبيق» بالقائمة الجانبية. يُخزَّن الرقم كهاش فقط ولا يظهر نصه في أي نسخة احتياطية.'
                : 'فعّل رقماً سرياً ليُطلب عند فتح التطبيق — يمنع العبث العابر بالشاشات والأسعار عند ترك الجهاز. بياناتك محفوظة دائماً على الجهاز والسحابة على أي حال.'}
              <br /><b style={{ color: 'var(--danger)' }}>⚠️ احفظ الرقم السري في مكان آمن: لا يوجد أي استرجاع له بعد نسيانه.</b>
            </p>
            <div className="form-grid">
              {pinActive && <Field label="الرقم السري الحالي"><input className="input" type="password" autoComplete="off" value={pinForm.cur} onChange={(e) => setPinForm({ ...pinForm, cur: e.target.value })} /></Field>}
              <Field label={pinActive ? 'الرقم السري الجديد (٦+)' : 'الرقم السري الجديد (٦+)' }><input className="input" type="password" autoComplete="off" value={pinForm.next} onChange={(e) => setPinForm({ ...pinForm, next: e.target.value })} /></Field>
              {pinForm.next && <div className={`pin-strength s${appPinStrength.score}`} role="status"><b>قوة الرقم الجديد: {appPinStrength.label}</b>{appPinStrength.score < 4 && <span> — {appPinStrength.hint}</span>}</div>}
              <Field label="تأكيد الرقم السري الجديد"><input className="input" type="password" autoComplete="off" value={pinForm.confirm} onChange={(e) => setPinForm({ ...pinForm, confirm: e.target.value })} /></Field>
            </div>
            <div className="row">
              <button type="button" className="btn sm" onClick={applyPin}>{pinActive ? '🔑 تغيير الرقم السري' : '🔒 تفعيل القفل'}</button>
              {pinActive && <ConfirmButton label="🔓 إلغاء القفل نهائياً" className="btn ghost sm" title="إلغاء قفل التطبيق؟" text="سيُحذف الرقم السري ولن يُطلب عند فتح التطبيق بعد الآن. يمكنك إعادة تفعيله في أي وقت." onConfirm={disablePin} />}
              {pinActive && <button type="button" className="btn ghost sm" onClick={lockNow}>🔒 قفل الآن</button>}
            </div>
            <div className="alertbox ok" style={{ marginTop: 12, fontSize: 13, lineHeight: 2 }}>
              🛡️ <b>حالة تشفير الأسرار:</b> قفل التطبيق — {pinStrength(db.settings.appPinHash)}<br />
              👨‍💼 <b>اعتماد المدير:</b> {pinStrength(db.settings.managerPinHash)}<br />
              👤 <b>الجلسة الحالية:</b> {currentEmp ? `${currentEmp.name} (${currentEmp.role})` : 'المالك 👑 بصلاحيات كاملة'}
            </div>
            <div className="form-grid" style={{ marginTop: 10 }}>
              <Field label="قفل تلقائي عند الخمول (دقائق — ٠ = إيقاف)"><select className="select" value={Number(db.settings.autoLockMinutes ?? 5)} onChange={(e) => mutate((d) => { d.settings.autoLockMinutes = Math.max(0, Number(e.target.value) || 0); })}>{[0, 1, 2, 5, 10, 15, 30].map((m) => <option key={m} value={m}>{m === 0 ? 'معطّل' : `كل ${m} دقيقة`}</option>)}</select></Field>
            </div>
            <p style={{ fontSize: 12.5, color: 'var(--muted)', margin: '4px 0 0', lineHeight: 1.9 }}>بعد ٥ محاولات فاشلة على شاشة القفل يفرض التطبيق قفلاً مؤقتاً متصاعداً (يبدأ ٣٠ ثانية ويتضاعف حتى ٥ دقائق) ضد تخمين الرقم السري. ومن جلسة موظف لا يمكن تغيير الأرقام السرية أو الصلاحيات أو حدود الاعتماد أو تصدير/استيراد النسخ إلا بعد اعتماد رقم المدير.</p>
          </div>
      )}
      {secVisible('managerSec') && (
<div id={"setsec-managerSec"} data-set-section="managerSec" className="card set-card riseIn" style={{ marginBottom: 0 }}>
            <h3><span className="set-sec-ic" aria-hidden="true">👨‍💼</span> <span>اعتماد المدير للعمليات الحساسة (فصل مهام Maker-Checker)</span></h3>
            <p style={{ fontSize: 13.5, color: 'var(--muted)', lineHeight: 1.9, marginTop: 0 }}>
              الضابط المؤسسي الأول: الخصومات فوق الحد، والمرتجعات فوق القيمة، لا تُنفّذ إلا برقم المدير — فلا يستطيع كاشير منفرد تمرير خصم كبير أو مرتجعاً ضخماً دون علم الإدارة.
              و«اعتماد أوامر الشراء» يجعل كل طلب شراء يمر بموافقتك قبل الاستلام وتحديث المخزون. بدون رقم مدير لا تُفرض أي بوابات (توافق خلفي كامل).
            </p>
            <div className="form-grid">
              {managerPinActive && <Field label="رقم المدير الحالي"><input className="input" type="password" autoComplete="off" value={mPinForm.cur} onChange={(e) => setMPinForm({ ...mPinForm, cur: e.target.value })} /></Field>}
              <Field label="رقم المدير الجديد (٦+)"><input className="input" type="password" autoComplete="off" value={mPinForm.next} onChange={(e) => setMPinForm({ ...mPinForm, next: e.target.value })} /></Field>
              {mPinForm.next && <div className={`pin-strength s${mgrPinStrength.score}`} role="status"><b>قوة رقم المدير الجديد: {mgrPinStrength.label}</b>{mgrPinStrength.score < 4 && <span> — {mgrPinStrength.hint}</span>}</div>}
              <div style={{ borderTop: '1px dashed var(--line)', marginTop: 12, paddingTop: 10 }}>
                <div className="spread" style={{ fontSize: 13.5 }}><span>🔐 الفتح بالبصمة / الوجه (WebAuthn)</span><b>{db.settings.biometric?.credId ? 'مفعّل ✓' : 'غير مفعّل'}</b></div>
                <p style={{ fontSize: 12.5, color: 'var(--muted)', lineHeight: 1.9, margin: '4px 0 8px' }}>مفاتيح مرور قياسية: البصمة نفسها لا تُحفظ أبداً — يُحفظ المفتاح العام فقط ويُتحقق من التوقيع محلياً. الرقم السري يبقى احتياطياً دائماً، والتفعيل لكل جهاز على حدة.</p>
                {webauthnAvailable() ? (db.settings.biometric?.credId ? (
                  <button type="button" className="btn ghost sm" onClick={() => mutate((d) => { d.settings.biometric = null; })}>إلغاء تفعيل البصمة</button>
                ) : (
                  <button type="button" className="btn gold sm" onClick={async () => { try { const b = await enrollBiometric(); mutate((d) => { d.settings.biometric = b; }); notify('تم تفعيل الفتح بالبصمة على هذا الجهاز ✅'); } catch { notify('تعذّر التفعيل البيومتري — تأكد من دعم الجهاز/المتصفح للبصمة', 'err'); } }}>👆 فعّل البصمة على هذا الجهاز</button>
                )) : <p style={{ fontSize: 12.5, color: 'var(--muted)', margin: 0 }}>هذا المتصفح/الجهاز لا يدعم WebAuthn — يبقى الرقم السري وسيلة الدخول.</p>}
              </div>

              <Field label="تأكيد رقم المدير الجديد"><input className="input" type="password" autoComplete="off" value={mPinForm.confirm} onChange={(e) => setMPinForm({ ...mPinForm, confirm: e.target.value })} /></Field>
              <Field label="حد نسبة الخصم للاعتماد (٪)"><input className="input" type="number" min="0" max="100" step="1" value={sensDisc} onChange={(e) => setSensDisc(e.target.value)} /></Field>
              <Field label="حد قيمة المرتجع للاعتماد (ج.م)"><input className="input" type="number" min="0" step="50" value={sensRet} onChange={(e) => setSensRet(e.target.value)} /></Field>
              <Field label="اعتماد أوامر الشراء قبل الاستلام"><select className="select" value={reqApproval ? '1' : '0'} onChange={(e) => setReqApproval(e.target.value === '1')}><option value="1">مفعّل — كل أمر ينتظر اعتمادك</option><option value="0">معطّل — استلام مباشر</option></select></Field>
              <Field label="اعتماد تلقائي لأوامر الشراء تحت (ج.م) — ٠ = الكل بالاعتماد"><input className="input" type="number" min="0" step="50" value={poThresh} onChange={(e) => setPoThresh(e.target.value)} /></Field>
              <Field label="اعتماد المدير لإتمام البيع بالجملة"><select className="select" value={wsNeedsMgr ? '1' : '0'} onChange={(e) => setWsNeedsMgr(e.target.value === '1')}><option value="1">مفعّل — البيع بالجملة يحتاج رقم المدير</option><option value="0">معطّل — البيع بالجملة مباشر</option></select></Field>
            </div>
            <div className="row">
              <button type="button" className="btn sm gold" onClick={applyManagerPin}>{managerPinActive ? '🔑 تغيير رقم المدير' : '👨‍💼 تفعيل اعتماد المدير'}</button>
              <button type="button" className={`btn sm${savedFlash === 'sens' ? ' saved-ok' : ''}`} onClick={saveSensitive}>{savedFlash === 'sens' ? '✅ تم الحفظ' : '💾 حفظ حدود الاعتماد'}</button>
              {managerPinActive && <ConfirmButton label="إلغاء اعتماد المدير" className="btn ghost sm" title="إلغاء بوابات المدير؟" text="ستُحذف بوابات الاعتماد ولن تُطلب أرقام سرية للخصومات والمرتجعات بعد الآن. يمكنك إعادة التفعيل في أي وقت." onConfirm={disableManagerPin} />}
            </div>
            <p style={{ fontSize: 12, color: 'var(--muted)', margin: '8px 0 0' }}>رقم المدير مستقل عن قفل التطبيق ويُخزّن كهاش فقط — لا يظهر نصه في أي نسخة احتياطية.</p>
          </div>
      )}
            {secVisible('roleSec') && (
<div id="setsec-roleSec" data-set-section="roleSec" className="card set-card riseIn" style={{ marginBottom: 0 }}>
            <h3><span className="set-sec-ic" aria-hidden="true">🛡️</span> <span>صلاحيات الأدوار — من يرى ماذا</span></h3>
            <p className="set-desc">كل موظف يدخل برقم <b>PIN</b> الخاص به (من شاشة «الموظفون») يرى الأقسام المسموحة لدوره فقط ولا يصل لغيرها — والقاعدة: <b>ما لم يُمنح صراحةً يُمنع</b>. دخول المالك برقم قفل التطبيق يبقى كامل الصلاحيات دائماً ولا يمكن قفله من هنا. التعديلات تُحفظ من رصيف الحفظ بالأسفل وتُطبَّق من تسجيل دخول الموظف التالي.</p>
            <div className="tbl-wrap matrix-wrap"><table>
              <thead><tr><th>الدور</th>{VIEW_PERMISSIONS.map((pp) => <th key={pp.key}>{pp.label}</th>)}</tr></thead>
              <tbody>
                {ROLE_NAMES.map((role) => (
                  <tr key={role}>
                    <td><b>{role}</b></td>
                    {VIEW_PERMISSIONS.map((pp) => (
                      <td key={pp.key}><input type="checkbox" className="perm-check" checked={!!roleDraft[role]?.[pp.key]} aria-label={`صلاحية ${pp.label} لدور ${role}`} onChange={(e) => setRoleDraft((prev) => ({ ...prev, [role]: { ...prev[role], [pp.key]: e.target.checked } }))} /></td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table></div>
            <div className="row" style={{ marginTop: 12 }}>
              <button type="button" className={`btn sm${savedFlash === 'roles' ? ' saved-ok' : ''}`} onClick={() => saveRoleMatrix()}>{savedFlash === 'roles' ? '✅ تم الحفظ' : '💾 حفظ مصفوفة الصلاحيات'}</button>
              <button type="button" className="btn ghost sm" onClick={() => { setRoleDraft(normalizeRoleMatrix(null)); notify('↺ أُعيدت المصفوفة للافتراضيات في المسودة — احفظها لتطبيقها'); }}>↺ استعادة الافتراضيات</button>
            </div>
            <p style={{ fontSize: 12.5, color: 'var(--muted)', lineHeight: 1.9, margin: '10px 0 0' }}>
              الافتراضيات المؤسسية: <b>الكاشير</b> للكاشير والمبيعات فقط · <b>أمين المخزن</b> للأصناف والمخزون والمشتريات · <b>المحاسب</b> للخزنة والتقارير والعملاء · <b>عامل التوصيل</b> للعملاء فقط. اعتماد المدير للعمليات الحساسة (خصومات/مرتجعات/دفعات كبيرة) يبقى منفصلاً تماماً برقمه السري في قسم الاعتماد — حتى المدير الدوري لا يعتمد لنفسه.
            </p>
          </div>
      )}
{secVisible('auditSec') && (
<div id={"setsec-auditSec"} data-set-section="auditSec" className="card set-card riseIn" style={{ marginBottom: 0 }}>
            <h3><span className="set-sec-ic" aria-hidden="true">📋</span> <span>سجل التدقيق — من فعل ماذا ومتى</span></h3>
            <p style={{ fontSize: 13.5, color: 'var(--muted)', lineHeight: 1.9, marginTop: 0 }}>
              يُشتق تلقائياً من كل تعديل على البيانات: فواتير ومرتجعات، أوامر شراء واستلامات، فتح/إغلاق ورديات الخزنة بفروقها،
              تغيّرات الأسعار، تسويات المخزون اليدوية، واستيرادات البيانات. يُزامَن بين الأجهزة ويُحتفظ بآخر ٨٠٠ حدث.
            </p>
            <div className="row" style={{ marginBottom: 6 }}>
              <select className="select" style={{ maxWidth: 220 }} value={auditFilter} onChange={(e) => setAuditFilter(e.target.value)} aria-label="تصفية السجل">
                <option value="all">كل الأحداث</option>
                {Object.entries(AUDIT_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              <button type="button" className="btn ghost sm" onClick={exportAudit}>⬇️ تنزيل السجل (.txt)</button>
              <ConfirmButton label="🗑️ مسح السجل" className="btn ghost sm" title="مسح سجل التدقيق؟" text="سيُحذف سجل الأحداث الحالي من هذا الجهاز (وستُزامن الحالة الفارغة). ستُسجَّل الأحداث الجديدة من الآن." onConfirm={() => mutate((d) => { d.auditLog = []; })} />
            </div>
            <div className="row" style={{ marginBottom: 6 }}>
              <button type="button" className="btn gold sm" onClick={() => { const v = verifyAuditChain(db.auditLog || []); setAuditVerify(v); notify(v.ok ? `✅ سلسلة التدقيق سليمة — ${num(v.checked, 0)} حدث موثّق` : `⛔ سلسلة التدقيق مكسورة عند الحدث رقم ${num(v.brokenIndex + 1, 0)}`, v.ok ? 'ok' : 'err'); }}>🔗 التحقق من سلسلة التجزئة</button>
              <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>🔗 {num((db.auditLog || []).filter((e) => e.hash).length, 0)} حدث موثّق بسلسلة Hash — أي عبث بأي حدث قديم يكسر السلسلة ويُكشف فوراً.</span>
            </div>
            {auditVerify && (
              <div className={`alertbox ${auditVerify.ok ? 'ok' : 'warn'}`} style={{ marginBottom: 10 }}>
                نتيجة التحقق: <b>{auditVerify.ok ? 'السلسلة سليمة ✅' : 'مكسورة ⛔'}</b> — موثّقة بالسلسلة {num(auditVerify.checked, 0)} · تراثية قبل التفعيل {num(auditVerify.legacy, 0)} · تفرعات دمج أجهزة {num(auditVerify.forks, 0)}{auditVerify.ok ? '' : ` · أول كسر عند الحدث رقم ${num(auditVerify.brokenIndex + 1, 0)} من ${num(auditVerify.total, 0)}`}
              </div>
            )}
            {auditList.length === 0 ? <Empty icon="📋" text="لا أحداث مسجلة بعد في هذا النوع — ستظهر العمليات هنا فور حدوثها" /> : (
              <div style={{ maxHeight: 360, overflowY: 'auto' }}>
                {auditList.map((e) => (
                  <div key={e.id} className="spread" style={{ padding: '7px 0', borderTop: '1px solid var(--line)', alignItems: 'flex-start' }}>
                    <span style={{ fontSize: 13 }}><b>{AUDIT_TYPES[e.type] || e.type}: {e.label}</b>
                      {e.detail && <><br /><span style={{ color: 'var(--muted)', fontSize: 12 }}>{e.detail}</span></>}
                    </span>
                    <span style={{ fontSize: 11.5, color: 'var(--muted)', whiteSpace: 'nowrap' }}>{fmtDateTime(e.date)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
      )}
      {secVisible('healthSec') && (
<div id={"setsec-healthSec"} data-set-section="healthSec" className="card set-card riseIn" style={{ marginBottom: 0 }}>
            <h3><span className="set-sec-ic" aria-hidden="true">🩺</span> <span>سلامة البيانات وسعة التخزين</span></h3>
            <p style={{ fontSize: 13.5, color: 'var(--muted)', lineHeight: 1.9, marginTop: 0 }}>
              فحص شامل <b>للقراءة فقط</b> (لا يعدّل أي بيان): تكرار الباركودات وأرقام الفواتير والمعرّفات،
              مخزون أو أسعار سالبة، إجماليات فواتير غير متسقة، مراجع لأشخاص/أصناف محذوفة،
              وترقيم المستندات وحجم قاعدة البيانات وقربها من حدود المزامنة السحابية — حتى يظل التشغيل اليومي الشاق آمناً مهما كبرت البيانات.
            </p>
            <div className="row">
              <button type="button" className="btn sm" onClick={runHealth}>🩺 تشغيل فحص السلامة الآن</button>
              {health && <button type="button" className="btn ghost sm" onClick={downloadHealth}>⬇️ تنزيل التقرير (.txt)</button>}
            </div>
            <p style={{ fontSize: 13, color: 'var(--ink)', background: 'var(--green-light)', borderRadius: 10, padding: '8px 12px', margin: '10px 0 0', lineHeight: 1.9 }}>
              💾 قاعدة بياناتك الحالية على الجهاز ≈ <b>{fmtMB(localDbBytes)}</b>
              {storageInfo && storageInfo.quota > 0 ? <> · سعة تخزين الجهاز المستخدمة: <b>{fmtMB(storageInfo.usage)}</b> من <b>{fmtMB(storageInfo.quota)}</b> ({Math.min(100, Math.round((storageInfo.usage / storageInfo.quota) * 100))}٪) — والمرآة الدائمة في التخزين الاحتياطي تعمل بجانبها مهما كبرت البيانات.</> : ' — والمرآة الدائمة في التخزين الاحتياطي تحفظ نسختك بجانبها مهما كبرت البيانات.'}
            </p>
            <div style={{ marginTop: 16 }}>
              <div className="spread"><b>📊 جودة البيانات</b><span className={`badge ${dq.score >= 85 ? 'ok' : dq.score >= 65 ? 'gold' : 'red'}`}>{num(dq.score, 0)}٪</span></div>
              <div className="progress" style={{ margin: '8px 0' }} role="img" aria-label={`جودة البيانات ${num(dq.score, 0)} بالمئة`}><i style={{ width: `${dq.score}%` }} /></div>
              <p style={{ fontSize: 12.5, color: 'var(--muted)', lineHeight: 1.9, margin: '0 0 6px' }}>أصناف مكتملة (باركود + تكلفة + سعر + قسم صالح): <b>{num(dq.complete, 0)}</b> من {num(dq.total, 0)} — أصلح النواقص من شاشات «الأصناف» و«العملاء والموردون» لترتفع الدرجة.</p>
              {dq.checks.filter((c) => c.count > 0).map((c) => (
                <div key={c.key} className="spread" style={{ padding: '5px 0', borderTop: '1px dashed var(--line)' }}>
                  <span style={{ fontSize: 13 }}>{c.label}</span><span className="badge warn">{num(c.count, 0)}</span>
                </div>
              ))}
              {dq.issues === 0 && <div className="alertbox ok" style={{ marginTop: 8 }}>✅ لا نواقص بيانات — كل الأصناف والأطراف مكتملة.</div>}
            </div>
            {extraHealth && (
              <div style={{ marginTop: 12 }}>
                <div className={`alertbox ${extraHealth.score >= 90 ? 'ok' : extraHealth.score >= 60 ? 'warn' : ''}`} style={{ marginBottom: 10 }}>
                  🧬 الدرجة المنطقية للبيانات: <b>{num(extraHealth.score, 0)}٪</b>
                  {' '}— {extraHealth.issues.length === 0 ? 'لا ملاحظات منطقية — كل شيء متسق ✅' : `${num(extraHealth.issues.length, 0)} ملاحظة تحتاج مراجعة (الأعلى خطورة أولاً)`}
                </div>
                {extraHealth.issues.map((iss, i) => (
                  <div key={`${iss.title}-${i}`} className="spread" style={{ padding: '7px 0', borderTop: '1px solid var(--line)', alignItems: 'flex-start' }}>
                    <span style={{ fontSize: 13 }}><b>{iss.icon} {iss.title}</b><br /><span style={{ color: 'var(--muted)', fontSize: 12 }}>{iss.detail}</span></span>
                    {iss.view && <button type="button" className="btn ghost sm" onClick={() => go(iss.view)}>فتح القسم ←</button>}
                  </div>
                ))}
              </div>
            )}
            {(() => { const pi = platformInfo(); return (
              <div style={{ marginTop: 14, borderTop: '1px dashed var(--line)', paddingTop: 10, fontSize: 13, lineHeight: 2 }}>
                <div className="spread"><span>🖥️ منصة التشغيل الحالية</span><b>{PLATFORM_LABELS[pi.platform] || pi.platform}</b></div>
                <div className="spread"><span>نموذج العرض المكيّف</span><b>{FORM_LABELS[pi.form] || pi.form} · {num(pi.width, 0)}×{num(pi.height, 0)}</b></div>
                <p style={{ color: 'var(--muted)', margin: '2px 0 0', fontSize: 12.5, lineHeight: 1.9 }}>
                  الواجهة تتكيّف تلقائياً: {pi.form === 'mobile' ? 'شريط سفلي عائم وأهداف لمس كبيرة وخطوط إدخال ١٦px وحارس زر رجوع' : pi.form === 'tablet' ? 'سكة تنقل أيقونات وشبكات متوازنة' : 'سايدبار كامل وكثافة مريحة واختصارات لوحة مفاتيح ظاهرة'} — مسح الباركود الأصلي: {pi.barcodeNative ? 'مدعوم ✓' : 'عبر بديل QR'} · قفل إبقاء الشاشة: {pi.wakeLock ? 'مدعوم ✓' : 'غير متاح'} · اللمس: {pi.touch ? 'خشن (جوال/تابلت)' : 'دقيق (فأرة)'}
                </p>
              </div>
            ); })()}
            {health && (
              <div style={{ marginTop: 12 }}>
                <div className="alertbox warn" style={{ marginBottom: 12 }}>
                  النتيجة: <b>أخطاء بنيوية {num(health.errors, 0)}</b> · تحذيرات {num(health.warnings, 0)} · ملاحظات {num(health.infos, 0)}
                  {' '}— الحجم التقريبي لقاعدة البيانات <b>{fmtMB(health.approxBytes)}</b> · {num(health.stats.products, 0)} صنف · {num(health.stats.sales, 0)} فاتورة · {num(health.stats.movements, 0)} حركة مخزون
                </div>
                {health.errors === 0 && health.warnings === 0 && <div className="alertbox ok">✅ لا توجد أي مشاكل — البيانات سليمة ومتسقة وجاهزة للشغل اليومي الشاق.</div>}
                {health.issues.map((i) => (
                  <div key={i.type} className="spread" style={{ padding: '7px 0', borderTop: '1px solid var(--line)', alignItems: 'flex-start' }}>
                    <span style={{ fontSize: 13 }}><b>{i.severity === 'error' ? '🔴' : i.severity === 'warn' ? '🟠' : 'ℹ️'} {i.label}</b>
                      {i.examples.length > 0 && <><br /><span style={{ color: 'var(--muted)', fontSize: 12 }}>{i.examples.join('، ')}</span></>}
                    </span>
                    <span className={`badge ${i.severity === 'error' ? 'red' : i.severity === 'warn' ? 'warn' : 'grey'}`}>×{num(i.count, 0)}</span>
                  </div>
                ))}
                <p style={{ fontSize: 12.5, color: 'var(--muted)', margin: '10px 0 0', lineHeight: 1.9 }}>تُصلح الأخطاء البنيوية من شاشاتها المختصة: تكرار باركود ← تعديل الصنف من «الأصناف» · مخزون سالب ← تسوية جرد من «المخزون» · إجماليات غير متسقة ← راجع الفاتورة من «المبيعات».</p>
              </div>
            )}
          </div>
      )}
      {secVisible('backupSec') && (
<div id={"setsec-backupSec"} data-set-section="backupSec" className="card set-card riseIn" style={{ marginBottom: 0 }}>
            <h3><span className="set-sec-ic" aria-hidden="true">📦</span> <span>النسخ الاحتياطي واستعادة البيانات</span></h3>
            <p style={{ fontSize: 13.5, color: 'var(--muted)', lineHeight: 1.8 }}>كل بياناتك محفوظة على جهازك (محلياً)، ومع تفعيل المزامنة السحابية بالأعلى توجد نسخة إضافية في السحابة. صدّر نسخة احتياطية JSON بانتظام أيضاً كأرشيف مستقل، واستعدها في أي وقت أو على جهاز آخر.</p>
            <p style={{ fontSize: 13.5, color: 'var(--ink)', fontWeight: 700, background: 'var(--green-light)', borderRadius: 10, padding: '8px 12px', margin: '0 0 12px' }}>🛡️ الحماية التلقائية مفعّلة دائماً: لقطة محلية كل ٥ دقائق عند أي تغيير + عند التشغيل والإغلاق وقبل أي مزامنة أو استبدال (تُحفظ نسخة السحابة الواردة أيضاً قبل أي رفع فوقها) — آخر ١٠ لقطات محفوظة دائماً، ولا تُفقد أي بيانات أبداً. والمزامنة السحابية (عند تفعيل الربط بالأعلى) تعمل عند كل تعديل وكل ٢٠ ثانية وعند عودة الاتصال وعند إغلاق التطبيق — وعند اختلاف الأجهزة تُدمج كل البيانات (قيوداً وسجلات وإعدادات) بدمج ثلاثي آمن بدل أي استبدال — مع تحقق من نجاح كل رفع وإعادة محاولة تلقائية عند الانقطاع، فلا يُفقد أي قيد أُدخل على أي جهاز أبداً.</p>
            <p style={{ fontSize: 13, color: 'var(--ink)', background: 'var(--green-light)', borderRadius: 10, padding: '8px 12px', margin: '0 0 12px' }}>
              🗄️ التخزين الدائم الاحتياطي (IndexedDB): {idbInfo ? <>مفعّل — آخر مرآة تلقائية لقاعدة بياناتك بتاريخ {fmtDateTime(new Date(idbInfo.at).toISOString())}، ويعمل حتى لو امتلأت مساحة المتصفح أو كبرت البيانات جداً جداً.</> : 'سيظهر هنا آخر حفظ تلقائي بمجرد أول تعديل على البيانات — طبقة حماية إضافية تعمل بجانب الحفظ المحلي والمزامنة السحابية.'}
            </p>
            <div className="row">
              <button type="button" className="btn" onClick={exportBackup}>🔐 تنزيل نسخة مشفّرة (كلمة مرور)</button>
              <button type="button" className="btn ghost" onClick={exportBackupPlain} title="ملف JSON نصي مقروء لأي شخص يصل إليه — للاستخدام المؤقت فقط">📥 نسخة نصية JSON</button>
              <button type="button" className="btn ghost" onClick={() => importRef.current?.click()}>📤 استعادة من ملف</button>
              <input ref={importRef} type="file" accept=".json,application/json" hidden onChange={importBackup} />
            </div>
            <div style={{ marginTop: 16, borderTop: '1px dashed var(--line)', paddingTop: 12 }}>
              <b>🛟 نقاط الاستعادة التلقائية (حماية من فقدان البيانات)</b>
              <p style={{ fontSize: 13, color: 'var(--muted)', lineHeight: 1.8, margin: '6px 0 10px' }}>يُنشئ التطبيق نقطة استعادة تلقائياً عند بدء التشغيل وكل ٥ دقائق عند أي تغيير وقبل أي استيراد أو مزامنة أو مسح — بحيث يمكنك الرجوع لأي نسخة سابقة في أي وقت دون فقدان أي بيانات.</p>
              <div className="row" style={{ marginBottom: 10 }}>
                <button type="button" className="btn ghost sm" onClick={() => { createSnapshot(db, 'حفظ يدوي الآن'); refreshSnapshots(); notify('تم حفظ نقطة استعادة الآن 🛟'); }}>🛟 حفظ نقطة استعادة الآن</button>
                <button type="button" className="btn ghost sm" onClick={refreshSnapshots}>🔄 تحديث القائمة</button>
              </div>
              {snapshots.length === 0 ? <p style={{ fontSize: 13, color: 'var(--muted)', margin: 0 }}>لا توجد نقاط بعد — ستُنشأ تلقائياً عند الاستخدام.</p> : snapshots.map((sn, i) => (
                <div key={i} className="spread" style={{ padding: '7px 0', borderTop: '1px solid var(--line)' }}>
                  <span style={{ fontSize: 13 }}>{fmtDateTime(new Date(sn.at).toISOString())} — {sn.reason}<br /><span style={{ color: 'var(--muted)' }}>{snapshotStats(sn)}</span></span>
                  <ConfirmButton label="↩️ استعادة" className="btn ghost sm" title="استعادة هذه النقطة؟" text="سيتم استبدال البيانات الحالية بمحتويات نقطة الاستعادة هذه (وستُحفظ نسخة من الحالية تلقائياً قبل الاستبدال)." onConfirm={() => { replaceDB(sn.db); setForm((f) => ({ ...f, ...(sn.db.settings || {}) })); refreshSnapshots(); notify('تمت استعادة نقطة الاستعادة بنجاح ✅'); }} />
                </div>
              ))}
            </div>
            <div style={{ marginTop: 16, borderTop: '1px dashed var(--line)', paddingTop: 12 }}>
              <b>💬 محادثات «جنة» محفوظة ومنظمة</b>
              <p style={{ fontSize: 13, color: 'var(--muted)', lineHeight: 1.8, margin: '6px 0 10px' }}>
                كل محادثاتك مع «جنة» محفوظة تلقائياً على هذا الجهاز ({num(chatsCount, 0)} محادثة · {num(chatSnapshots.length, 0)} لقطة حماية) ولا تُفقد أبداً.
                يمكنك أيضاً تصديرها كملف احتياطي أو استيرادها على أي جهاز، أو استعادة آخر لقطة تلقائية فوراً.
              </p>
              <div className="row">
                <button type="button" className="btn ghost sm" onClick={exportChats}>⬇️ تصدير محادثات جنة</button>
                <button type="button" className="btn ghost sm" onClick={() => chatsImportRef.current?.click()}>📤 استيراد محادثات</button>
                <input ref={chatsImportRef} type="file" accept=".json,application/json" hidden onChange={importChats} />
                <ConfirmButton label="🛟 استعادة آخر لقطة محادثات" className="btn ghost sm" title="استعادة لقطة المحادثات؟" text="سيتم استبدال محادثات «جنة» الحالية بآخر لقطة حماية تلقائية (وستُحفظ نسخة من الحالية أولاً)." onConfirm={restoreLatestChatSnapshot} />
              </div>
            </div>
            <div className="row" style={{ marginTop: 14 }}>
              <ConfirmButton label="🗑️ مسح كل البيانات والبدء من الصفر" className="btn danger sm" title="مسح كل شيء نهائياً؟" text="ستصبح كل القوائم فارغة (أصناف وفواتير وعملاء). لا يمكن التراجع — نزّل نسخة احتياطية أولاً إن أردت." onConfirm={() => { const empty = emptyDB(); replaceDB(empty); setForm({ ...empty.settings }); notify('تم مسح البيانات — ابدأ بإضافة موظف كاشير وأصنافك من الشاشات المختصة'); }} />
            </div>
          </div>
      )}
      {secVisible('driveSec') && (
<div id={"setsec-driveSec"} data-set-section="driveSec" className="card set-card riseIn" style={{ marginBottom: 0 }}>
            <h3><span className="set-sec-ic" aria-hidden="true">☁️</span> <span>النسخ الاحتياطي التلقائي إلى Google Drive</span></h3>
            <p style={{ fontSize: 13.5, color: 'var(--muted)', lineHeight: 1.9 }}>
              اربط حساب جوجل مرة واحدة وسيقوم التطبيق تلقائياً برفع نسخة احتياطية كاملة إلى مجلد
              <b dir="ltr"> Jannah Market Backups </b> في درايف الخاص بك بالفاصل الذي تختاره — بالإضافة لنقاط الاستعادة على الجهاز بالأعلى، فلا تُفقد أي بيانات أبداً.
              التطبيق يطلب إذن <b dir="ltr">drive.file</b> فقط (الملفات التي ينشئها هو).
            </p>
            <div className="form-grid">
              <Field label="🔑 معرّف عميل OAuth (Client ID)">
                <input className="input" dir="ltr" value={driveForm.driveClientId} onChange={(e) => setDriveForm({ ...driveForm, driveClientId: e.target.value })} placeholder="xxxxxxxx.apps.googleusercontent.com" />
              </Field>
              <Field label="⏱️ النسخ التلقائي كل">
                <select className="select" value={String(driveForm.driveIntervalHours)} onChange={(e) => setDriveForm({ ...driveForm, driveIntervalHours: Number(e.target.value) })}>
                  <option value="6">٦ ساعات</option><option value="12">١٢ ساعة</option><option value="24">يوم</option><option value="168">أسبوع</option>
                </select>
              </Field>
              <Field label="الحالة">
                <div className="input" style={{ display: 'flex', alignItems: 'center', fontWeight: 700 }}>☁️ مفعّل تلقائياً دائماً — بلا إيقاف</div>
              </Field>
            </div>
            <p style={{ fontSize: 12.5, color: 'var(--muted)', lineHeight: 1.9, margin: '4px 0 10px' }}>
              آخر نسخة لدرايف: <b>{db.settings.lastDriveBackup ? fmtDateTime(new Date(Number(db.settings.lastDriveBackup)).toISOString()) : 'لم تُرفع بعد'}</b>
              {driveConnected ? ' · الربط بجوجل درايف: مفعّل ✓ (صلاحية التوكن جلسة واحدة — أعد الربط عند انتهائها)' : ' · الربط بجوجل درايف: غير مربوط بعد'}
            </p>
            <div className="row">
              <button type="button" className="btn sm" disabled={driveBusy} onClick={connectDrive}>🔗 ربط جوجل درايف</button>
              <button type="button" className="btn gold sm" disabled={driveBusy} onClick={backupToDriveNow}>☁️ نسخ الآن إلى درايف</button>
              <button type="button" className="btn ghost sm" disabled={driveBusy} onClick={() => { saveDriveSettings(); notify('تم حفظ إعدادات درايف ✅'); }}>💾 حفظ الإعدادات</button>
              <button type="button" className="btn ghost sm" disabled={driveBusy} onClick={refreshDriveList}>📂 أحدث نسخ درايف</button>
            </div>
            {driveFiles && (
              <div style={{ marginTop: 10 }}>
                {driveFiles.length === 0 ? <p style={{ fontSize: 13, color: 'var(--muted)', margin: 0 }}>لا توجد نسخ مرفوعة في درايف بعد.</p> : driveFiles.map((f) => (
                  <div key={f.id} className="spread" style={{ padding: '7px 0', borderTop: '1px solid var(--line)' }}>
                    <span style={{ fontSize: 13 }} dir="ltr">{f.name}<br /><span style={{ color: 'var(--muted)' }}>{f.createdTime ? fmtDateTime(f.createdTime) : ''}</span></span>
                    <ConfirmButton label="↩️ استعادة" className="btn ghost sm" title="استعادة نسخة درايف؟" text="سيتم استبدال البيانات الحالية بهذه النسخة المرفوعة في درايف (وستُحفظ نسخة من الحالية تلقائياً قبل الاستبدال)." onConfirm={() => restoreFromDrive(f)} />
                  </div>
                ))}
              </div>
            )}
            <p style={{ fontSize: 12.5, color: 'var(--muted)', lineHeight: 1.9, marginTop: 12, marginBottom: 0 }}>
              لإنشاء معرّف العميل مجاناً (مرة واحدة): افتح <a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noreferrer">Google Cloud Console ← Credentials</a> ←
              إنشاء OAuth Client ID من نوع Web، فعّل مكتبة Drive API، وأضف نطاق موقع التطبيق (origin) كمصدر موثوق — ثم الصق المعرّف هنا واضغط «ربط جوجل درايف».
            </p>
          </div>
      )}
      {secVisible('mobileSec') && (
<div id={"setsec-mobileSec"} data-set-section="mobileSec" className="card set-card riseIn" style={{ marginBottom: 0 }}>
            <h3><span className="set-sec-ic" aria-hidden="true">📱</span> <span>التطبيق على الموبايل</span></h3>
            <ul style={{ fontSize: 14, lineHeight: 2, margin: 0, paddingInlineStart: 18 }}>
              <li><b>الكاميرا:</b> امسح باركود الأصناف وQR من زر 📷 في شاشة الكاشير — بالكاميرا أو بقارئ USB/بلوتوث.</li>
              <li><b>المزامنة:</b> اربط هذا الجهاز بالموقع <span dir="ltr">ganaamarket.web.app</span> من قسم «المزامنة السحابية» بالأعلى ليعمل الجهازان على بيانات واحدة.</li>
              <li><b>بدون إنترنت:</b> يعمل التطبيق كاملاً دون اتصال، وتُستكمل المزامنة تلقائياً عند عودة الاتصال.</li>
              <li>إصدار جنة ماركت الحالي: <b>{APP_VERSION}</b> — ويُحدَّث لاسلكياً عبر OTA دون إعادة تثبيت.</li>
            </ul>
            {pwaInstalled ? (
              <div className="alertbox ok" style={{ marginTop: 12 }}>✅ التطبيق مثبت على هذا الجهاز ويعمل كتطبيق مستقل بملء الشاشة.</div>
            ) : pwaPrompt && (
              <button type="button" className="btn gold block" style={{ marginTop: 12 }} onClick={installPwa}>📲 ثبّت التطبيق على الشاشة الرئيسية — يعمل بملء الشاشة دون متصفح</button>
            )}
            <div style={{ marginTop: 14 }}>
              <a className="btn gold" href="https://github.com/AhmedMohamedZakiLaysiEG/jannah-market/releases/latest/download/jannah-market.apk" target="_blank" rel="noreferrer" style={{ textDecoration: 'none', display: 'inline-flex' }}>📲 تحميل أحدث نسخة APK — الإصدار {APP_VERSION} (تحميل مباشر)</a>
              <p style={{ fontSize: 13, color: 'var(--muted)', lineHeight: 1.9, margin: '10px 0 0' }}>رابط مباشر ثابت من صفحة إصدارات المشروع الرسمية: <span dir="ltr">github.com/AhmedMohamedZakiLaysiEG/jannah-market/releases/latest/download/jannah-market.apk</span> — الرابط نفسه لا يتغير أبداً ويفتح دائماً <b>آخر إصدار منشور</b>، فيُحدَّث تلقائياً مع كل تطوير جديد. نزّله على الموبايل وثبّته مباشرة.</p>
            </div>
          </div>
      )}
      {secVisible('couponsSec') && (
<div id={"setsec-couponsSec"} data-set-section="couponsSec" className="card set-card riseIn" style={{ marginTop: 16 }}>
        <div className="spread" style={{ marginBottom: 12 }}>
          <h3 style={{ margin: 0 }}><span className="set-sec-ic" aria-hidden="true">🎟️</span> <span>أكواد الخصم والعروض</span></h3>
          <button type="button" className="btn sm" onClick={() => setCouponForm({ code: '', desc: '', type: 'percent', value: '', start: todayStr(), end: todayStr(), active: true })}>➕ كود جديد</button>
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
                      <button type="button" className="btn ghost sm" aria-label="تعديل كود الخصم" onClick={() => setCouponForm({ ...c })}>✏️</button>
                      <button type="button" className="btn ghost sm" onClick={() => { mutate((d) => { const x = d.coupons.find((y) => y.id === c.id); if (x) x.active = !x.active; }); }}>{c.active ? 'إيقاف' : 'تفعيل'}</button>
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
      )}
      {!anySecVisible && (
        <div className="card set-card riseIn">
          <Empty icon="🔍" text="لا نتائج مطابقة لبحثك في الإعدادات — جرّب كلمة أخرى مثل: ضريبة، مزامنة، نسخ احتياطي" />
          <div className="set-suggests"><span>جرّب بسرعة:</span>{['ضريبة', 'مزامنة', 'نسخ احتياطي', 'مظهر', 'تجربة الاستخدام'].map((q) => <button key={q} type="button" className="set-result-chip ghost" onClick={() => setSetQuery(q)}>{q}</button>)}</div>
        </div>
      )}
      </div>
      </div>

      {hasDirty && (
        <div className="set-dock" role="region" aria-label="تغييرات غير محفوظة">
          <div className="set-dock-tx"><b>💾 لديك تغييرات غير محفوظة</b><span>{dirtyGroups.join(' · ')}</span></div>
          <div className="row" style={{ flexWrap: 'nowrap' }}>
            <button type="button" className="btn ghost sm" onClick={resetDirty}>↩️ تراجع</button>
            <button type="button" className="btn sm" onClick={saveAllSettings}>💾 حفظ الكل</button>
          </div>
        </div>
      )}

      {secGate && (
        <PinPromptModal
          hash={db.settings.managerPinHash}
          title="👨‍💼 اعتماد المدير مطلوب — إجراء أمني"
          sub="أنت مسجل الدخول كموظف. تغيير الأرقام السرية والصلاحيات وحدود الاعتماد والنسخ الاحتياطية يتطلب رقم المدير السري (فصل مهام مؤسسي)."
          onClose={() => { setSecGate(false); secPendingRef.current = null; }}
          onUpgrade={(pin) => mutate((d) => { d.settings.managerPinHash = hashSecret(pin); })}
          onSuccess={() => { setSecGate(false); const fn = secPendingRef.current; secPendingRef.current = null; if (fn) fn(); }}
        />
      )}

      {bkExportOpen && (
        <Modal title="🔐 تصدير نسخة احتياطية مشفّرة" sub="ستُشفَّر بياناتك بكلمة المرور قبل كتابة الملف — لا يمكن قراءتها بدونها مهما وصلت لأي جهة. احفظ كلمة المرور في مكان آمن: لا يوجد أي استرجاع لها." onClose={() => setBkExportOpen(false)}>
          <form onSubmit={(e) => { e.preventDefault(); doExportEncrypted(); }}>
            <div className="form-grid">
              <Field label="كلمة مرور النسخة (٦ أحرف على الأقل)"><input className="input" type="password" autoComplete="new-password" value={bkPw} onChange={(e) => { setBkPw(e.target.value); setBkErr(''); }} placeholder="كلمة مرور قوية" /></Field>
              <Field label="تأكيد كلمة المرور"><input className="input" type="password" autoComplete="new-password" value={bkPw2} onChange={(e) => { setBkPw2(e.target.value); setBkErr(''); }} placeholder="كرر كلمة المرور" /></Field>
            </div>
            {bkErr && <div className="alertbox warn" style={{ marginTop: 8 }}>{bkErr}</div>}
            <div className="row" style={{ marginTop: 14 }}>
              <button type="submit" className="btn gold" disabled={bkBusy}>{bkBusy ? 'جارٍ التشفير…' : '🔐 تشفير وتنزيل النسخة'}</button>
              <button type="button" className="btn ghost" onClick={() => setBkExportOpen(false)}>إلغاء</button>
            </div>
          </form>
        </Modal>
      )}

      {impEnv && (
        <Modal title="🔐 نسخة مشفّرة — أدخل كلمة المرور" sub="هذا الملف نسخة احتياطية مشفّرة. أدخل كلمة المرور التي شُفّر بها لاستعادة البيانات — كلمة مرور خاطئة لن تغيّر أي شيء في بياناتك الحالية." onClose={() => setImpEnv(null)}>
          <form onSubmit={(e) => { e.preventDefault(); doImportEncrypted(); }}>
            <Field label="كلمة مرور النسخة الاحتياطية"><input className="input" type="password" autoComplete="off" value={impPw} onChange={(e) => { setImpPw(e.target.value); setImpErr(''); }} placeholder="كلمة المرور" /></Field>
            {impErr && <div className="alertbox warn" style={{ marginTop: 8 }}>{impErr}</div>}
            <div className="row" style={{ marginTop: 14 }}>
              <button type="submit" className="btn gold" disabled={impBusy}>{impBusy ? 'جارٍ فك التشفير…' : '🔓 فك التشفير والاستعادة'}</button>
              <button type="button" className="btn ghost" onClick={() => setImpEnv(null)}>إلغاء</button>
            </div>
          </form>
        </Modal>
      )}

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
          <button type="button" className="btn block" onClick={saveCoupon}>💾 حفظ الكود</button>
        </Modal>
      )}
    </div>
  );
}
