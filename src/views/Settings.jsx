import { useEffect, useMemo, useRef, useState } from 'react';
import { money, num, uid, fmtDate, fmtDateTime, download, todayStr } from '../lib/utils.js';
import { seedDB, EXISTING_KEY } from '../lib/data.js';
import { fetchSyncHealth } from '../lib/sync.js';
import { Modal, Empty, Field, ConfirmButton } from '../components/ui.jsx';
import { safeBalance } from './Finance.jsx';
import { listSnapshots, createSnapshot, snapshotStats, listChatSnapshots, createChatSnapshot } from '../lib/backup.js';
import { idbGet } from '../lib/idb.js';
import { hashPin, verifyPin } from '../lib/auth.js';
import { AUDIT_TYPES, auditReportText } from '../lib/audit.js';
import { getOtaStatus, checkAndDownloadOta, rollbackOtaNow, compareVersions } from '../lib/ota.js';
import { APP_VERSION } from '../lib/version.js';
import { normalizeArabic } from '../lib/assistant.js';
import { integrityCheck, integrityReportText } from '../lib/integrity.js';
import { requestDriveToken, uploadBackupToDrive, listDriveBackups, downloadDriveBackup, getStoredDriveToken } from '../lib/driveBackup.js';

export default function Settings({ db, mutate, notify, replaceDB, sync, openAssistant, themeMode = 'auto', theme = 'light', autoTheme, setThemeMode }) {
  const [form, setForm] = useState({ ...db.settings });
  const [couponForm, setCouponForm] = useState(null);
  const importRef = useRef(null);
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
  const flashSaved = (k) => { setSavedFlash(k); window.setTimeout(() => setSavedFlash((cur) => (cur === k ? '' : cur)), 1800); };
  const SET_TABS = [
    { key: 'store', label: '🏪 المتجر والمظهر', count: 4 },
    { key: 'sync', label: '☁️ التزامن والنسخ الاحتياطي', count: 4 },
    { key: 'security', label: '🔒 الأمان والاعتماد', count: 3 },
    { key: 'system', label: '⚙️ النظام والذكاء', count: 4 },
  ];
  const SET_SECTIONS = {
    storeData: { tab: 'store', title: 'بيانات المتجر والضريبة', kws: 'متجر ضريبة عنوان تليفون هاتف مالك إدارة رصيد افتتاحي إيصال فاتورة خزنة' },
    theme: { tab: 'store', title: 'المظهر', kws: 'مظهر نهاري ليلي ثيم ألوان شروق مغرب تلقائي' },
    loyalty: { tab: 'store', title: 'نظام نقاط الولاء', kws: 'ولاء نقاط استبدال مكافآت عميل' },
    couponsSec: { tab: 'store', title: 'أكواد الخصم والعروض', kws: 'أكواد خصم عروض كوبونات قسائم كود' },
    syncCloud: { tab: 'sync', title: 'المزامنة السحابية', kws: 'مزامنة سحابة ربط أجهزة كود متجر تزامن اندرويد ايفون' },
    otaSec: { tab: 'sync', title: 'تحديثات التطبيق التلقائية', kws: 'تحديثات تطبيق تلقائية نسخة جديدة تنزيل ترقية' },
    backupSec: { tab: 'sync', title: 'النسخ الاحتياطي واستعادة البيانات', kws: 'نسخ احتياطي استعادة ملف تنزيل استيراد تصدير' },
    driveSec: { tab: 'sync', title: 'النسخ الاحتياطي التلقائي إلى Google Drive', kws: 'جوجل درايف سحابة رفع تلقائي google' },
    appLock: { tab: 'security', title: 'قفل التطبيق برقم سري', kws: 'قفل رقم سري أمان حماية كلمة مرور' },
    managerSec: { tab: 'security', title: 'اعتماد المدير للعمليات الحساسة', kws: 'اعتماد مدير خصومات مرتجعات موافقة صلاحية فصل مهام حدود' },
    auditSec: { tab: 'security', title: 'سجل التدقيق', kws: 'سجل تدقيق أحداث من فعل ماذا متى مراقبة تاريخ' },
    janaSec: { tab: 'system', title: 'جنة مستشارتك الذكية', kws: 'جنة مساعد ذكاء اصطناعي نماذج محادثة مستشارة' },
    planningSec: { tab: 'system', title: 'التخطيط والمخزون العلمي', kws: 'تخطيط مخزون علمي هدف شهري توريد طلب شراء' },
    healthSec: { tab: 'system', title: 'سلامة البيانات وسعة التخزين', kws: 'سلامة صحة بيانات تخزين سعة حجم أخطاء فحص' },
    mobileSec: { tab: 'system', title: 'التطبيق على الموبايل', kws: 'موبايل تطبيق جوال تثبيت هاتف شاشة رئيسية' },
  };
  const secVisible = (key) => {
    const meta = SET_SECTIONS[key];
    if (!meta) return true;
    const q = normalizeArabic(setQuery.trim());
    if (!q) return setTab === meta.tab;
    return normalizeArabic(`${meta.title} ${meta.kws}`).includes(q);
  };
  const anySecVisible = Object.keys(SET_SECTIONS).some((k) => secVisible(k));
  const dbSizeMB = useMemo(() => { try { return JSON.stringify(db).length / 1048576; } catch { return 0; } }, [db]);
  const lastSnapAt = snapshots.reduce((m, sn) => Math.max(m, Number(sn?.at) || 0), 0);
  const savePlan = () => {
    const leadDays = Math.round(parseFloat(planForm.leadDays) || 0);
    const orderCost = parseFloat(planForm.orderCost) || 0;
    const holdingPct = parseFloat(planForm.holdingPct) || 0;
    const monthlyTarget = Math.max(0, parseFloat(planForm.monthlyTarget) || 0);
    if (!(leadDays >= 1 && leadDays <= 60)) return notify('زمن التوريد يجب أن يكون بين ١ و٦٠ يوماً', 'err');
    if (!(holdingPct > 0 && holdingPct <= 100)) return notify('كلفة الحيازة يجب أن تكون أكبر من صفر وأقل من ١٠٠٪ سنوياً', 'err');
    mutate((d) => { d.settings.leadDays = leadDays; d.settings.orderCost = Math.round(orderCost * 100) / 100; d.settings.holdingPct = holdingPct; d.settings.monthlyTarget = Math.round(monthlyTarget * 100) / 100; });
    flashSaved('plan');
    notify('حُفظت قيم التخطيط — ستُستخدم فوراً في توصيات الشراء وأهداف لوحة التحكم 🎯');
  };
  const [pinForm, setPinForm] = useState({ cur: '', next: '', confirm: '' });
  const [mPinForm, setMPinForm] = useState({ cur: '', next: '', confirm: '' });
  const managerPinActive = !!db.settings.managerPinHash;
  const [sensDisc, setSensDisc] = useState(String(db.settings.sensitiveDiscountPct ?? 30));
  const [sensRet, setSensRet] = useState(String(db.settings.sensitiveReturnValue ?? 5000));
  const [reqApproval, setReqApproval] = useState(!!db.settings.requirePoApproval);
  const [poThresh, setPoThresh] = useState(String(db.settings.poApprovalThreshold ?? 0));
  const pinActive = !!db.settings.appPinHash;
  const applyPin = () => {
    if (pinActive && !verifyPin(pinForm.cur, db.settings.appPinHash)) return notify('الرقم السري الحالي غير صحيح', 'err');
    if (!pinForm.next || pinForm.next.length < 4) return notify('الرقم السري الجديد يجب أن يكون ٤ أرقام/حروف على الأقل', 'err');
    if (pinForm.next !== pinForm.confirm) return notify('تأكيد الرقم السري غير مطابق', 'err');
    mutate((d) => { d.settings.appPinHash = hashPin(pinForm.next); });
    setPinForm({ cur: '', next: '', confirm: '' });
    notify('🔒 تم تفعيل قفل التطبيق — سيُطلب الرقم السري عند كل فتح جديد للتطبيق');
  };
  const disablePin = () => {
    if (!verifyPin(pinForm.cur, db.settings.appPinHash)) return notify('أدخل الرقم السري الحالي أولاً لإلغاء القفل', 'err');
    mutate((d) => { d.settings.appPinHash = ''; });
    setPinForm({ cur: '', next: '', confirm: '' });
    notify('تم إلغاء قفل التطبيق 🔓');
  };
  const applyManagerPin = () => {
    if (managerPinActive && !verifyPin(mPinForm.cur, db.settings.managerPinHash)) return notify('رقم المدير الحالي غير صحيح', 'err');
    if (!mPinForm.next || mPinForm.next.length < 4) return notify('رقم المدير الجديد يجب أن يكون ٤ أحرف على الأقل', 'err');
    if (mPinForm.next !== mPinForm.confirm) return notify('تأكيد رقم المدير غير مطابق', 'err');
    mutate((d) => { d.settings.managerPinHash = hashPin(mPinForm.next); });
    setMPinForm({ cur: '', next: '', confirm: '' });
    notify('تم حفظ رقم اعتماد المدير 👨‍💼');
  };
  const disableManagerPin = () => {
    if (!verifyPin(mPinForm.cur, db.settings.managerPinHash)) return notify('أدخل رقم المدير الحالي أولاً لإلغائه', 'err');
    mutate((d) => { d.settings.managerPinHash = ''; });
    setMPinForm({ cur: '', next: '', confirm: '' });
    notify('أُلغي اعتماد المدير — الضوابط معطّلة');
  };
  const saveSensitive = () => {
    const dp = parseFloat(sensDisc), rv = parseFloat(sensRet), pt = parseFloat(poThresh) || 0;
    if (!(dp >= 0 && dp <= 100)) return notify('نسبة الخصم يجب أن تكون بين ٠ و١٠٠', 'err');
    if (!(rv >= 0)) return notify('حد قيمة المرتجع يجب أن يكون صفراً أو أكثر', 'err');
    if (!(pt >= 0)) return notify('حد الاعتماد التلقائي يجب أن يكون صفراً أو أكثر', 'err');
    mutate((d) => { d.settings.sensitiveDiscountPct = dp; d.settings.sensitiveReturnValue = rv; d.settings.requirePoApproval = reqApproval; d.settings.poApprovalThreshold = pt; });
    flashSaved('sens');
    notify('تم حفظ ضوابط الاعتماد المؤسسي ✅');
  };
  const lockNow = () => { try { sessionStorage.removeItem('jm-unlocked'); } catch { } window.location.reload(); };
  const [auditFilter, setAuditFilter] = useState('all');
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
    ? 'غير مفعّلة بعد'
    : !sync.info.enabled
      ? 'متوقفة مؤقتاً (الكود محفوظ)'
      : sync.status === 'syncing'
        ? 'جارٍ التزامن الآن…'
        : sync.status === 'error'
          ? 'يوجد خطأ — تحقق من الإنترنت ثم اضغط «مزامنة الآن»'
          : 'مفعّلة ومتزامنة ✓';
  const lastSyncText = sync?.info?.lastSyncAt ? fmtDateTime(new Date(sync.info.lastSyncAt).toISOString()) : '—';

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

  const saveSettings = () => {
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
    notify('تم حفظ الإعدادات ✅ ستنعكس على الكاشير والفواتير فوراً');
  };

  const exportBackup = () => {
    download(`jannah-market-backup-${todayStr()}.json`, JSON.stringify(db, null, 2), 'application/json');
    notify('تم تنزيل النسخة الاحتياطية 📦');
  };

  const importBackup = (e) => {
    const file = e.target.files?.[0]; if (!file) return;
    if (file.size > 80 * 1024 * 1024) { notify('الملف أكبر من ٨٠MB — رُفض حمايةً للجهاز. صدّر نسخة أحدث من التطبيق نفسه فهي أصغر وأسلم.', 'err'); e.target.value = ''; return; }
    file.text().then((text) => {
      try {
        const parsed = JSON.parse(text);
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
        notify('تمت استعادة النسخة الاحتياطية بنجاح ✅');
      } catch { notify('الملف غير صالح — تأكد أنه نسخة احتياطية من هذا التطبيق', 'err'); }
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
    <div>
            <div className="card set-hero">
        <div className="spread" style={{ alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
          <div style={{ minWidth: 0 }}>
            <h3 style={{ margin: '0 0 4px', fontSize: 21 }}>⚙️ إعدادات المتجر</h3>
            <p style={{ margin: 0, color: 'var(--muted)', fontSize: 13.5, lineHeight: 1.8 }}>مركز تحكم <b>{db.settings.storeName || 'جنة ماركت'}</b> — كل أدوات المتجر منظمة في تبويبات واضحة، وابحث للوصول لأي إعداد في ثوانٍ.</p>
          </div>
          <div className="set-chips">
            <span className="set-chip">📦 الإصدار {APP_VERSION}</span>
            <span className={`set-chip${sync?.info?.enabled ? ' ok' : ''}`}>{sync?.info?.enabled ? `☁️ متصلة · آخر مزامنة ${lastSyncText}` : '☁️ المزامنة غير مفعّلة بعد'}</span>
            <span className={`set-chip${pinActive ? ' warn' : ''}`}>{pinActive ? '🔒 قفل التطبيق مفعّل' : '🔓 قفل التطبيق معطّل'}</span>
            <span className={`set-chip${managerPinActive ? ' warn' : ''}`}>{managerPinActive ? '👨‍💼 اعتماد المدير مفعّل' : '👨‍💼 اعتماد المدير معطّل'}</span>
            <span className="set-chip">💾 حجم البيانات {num(dbSizeMB, 1)} MB</span>
            <span className="set-chip">{lastSnapAt ? `🕘 آخر نسخة احتياطية ${fmtDateTime(new Date(lastSnapAt).toISOString())}` : '🕘 لا نسخ احتياط محلي بعد'}</span>
          </div>
        </div>
        <div className="set-search">
          <span aria-hidden="true" style={{ fontSize: 17 }}>🔍</span>
          <input className="input" value={setQuery} onChange={(e) => setSetQuery(e.target.value)} placeholder="ابحث في الإعدادات… مثال: ضريبة · مزامنة · اعتماد مدير · نسخ احتياطي" aria-label="بحث في الإعدادات" />
          {setQuery && <button type="button" className="btn ghost sm" onClick={() => setSetQuery('')}>مسح ✕</button>}
        </div>
      </div>
      <div className={`set-tabs${setQuery.trim() ? ' dim' : ''}`} role="tablist" aria-label="أقسام الإعدادات">
        {SET_TABS.map((tb) => (
          <button key={tb.key} type="button" role="tab" aria-selected={setTab === tb.key} className={`set-tab${setTab === tb.key ? ' sel' : ''}`} onClick={() => setSetTab(tb.key)}>{tb.label}<span className="set-tab-n">{num(tb.count, 0)}</span></button>
        ))}
      </div>
      <div className="set-stack">
      {secVisible('storeData') && (
<div className="card set-card" style={{ marginBottom: 0 }}>
          <h3>🏪 بيانات المتجر والضريبة</h3>
          <div className="form-grid">
            <Field label="اسم المتجر"><input className="input" value={form.storeName} onChange={(e) => setForm({ ...form, storeName: e.target.value })} /></Field>
            <Field label="المالك / الإدارة"><input className="input" value={form.owner} onChange={(e) => setForm({ ...form, owner: e.target.value })} /></Field>
            <Field label="رقم التليفون"><input className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
            <Field label="العنوان"><input className="input" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></Field>
            <Field label="الرقم الضريبي"><input className="input" value={form.taxId} onChange={(e) => setForm({ ...form, taxId: e.target.value })} /></Field>
            <Field label="نسبة ضريبة القيمة المضافة ٪"><input className="input" type="number" value={form.taxRate} onChange={(e) => setForm({ ...form, taxRate: e.target.value })} /></Field>
            <Field label="طريقة الضريبة"><select className="select" value={form.taxIncluded ? '1' : '0'} onChange={(e) => setForm({ ...form, taxIncluded: e.target.value === '1' })}><option value="1">شاملة الضريبة (محتواة بالفاتورة)</option><option value="0">تُضاف الضريبة على الإجمالي</option></select></Field>
            <Field label="رصيد افتتاحي للخزنة (ج.م)"><input className="input" type="number" value={form.openingBalance} onChange={(e) => setForm({ ...form, openingBalance: e.target.value })} /></Field>
            <Field label="رسالة أسفل الإيصال" span><input className="input" value={form.receiptMsg} onChange={(e) => setForm({ ...form, receiptMsg: e.target.value })} /></Field>
          </div>
          <button type="button" className={`btn block${savedFlash === 'store' ? ' saved-ok' : ''}`} onClick={saveSettings}>{savedFlash === 'store' ? '✅ تم الحفظ بنجاح' : '💾 حفظ الإعدادات'}</button>
          <div className="alertbox ok" style={{ marginTop: 12 }}>💰 رصيد الخزنة الحالي المحسوب: <b>{money(safeBalance(db))}</b></div>
        </div>
      )}
      {secVisible('theme') && (
<div className="card set-card" style={{ marginBottom: 0 }}>
            <h3>🎨 المظهر — نهاري وليلي تلقائياً</h3>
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
      {secVisible('loyalty') && (
<div className="card set-card" style={{ marginBottom: 0 }}>
            <h3>⭐ نظام نقاط الولاء</h3>
            <div className="form-grid">
              <Field label="كل كم ج.م شراء = نقطة؟ (كل ١٠٠ ج.م)"><input className="input" type="number" value={form.pointsPer100} onChange={(e) => setForm({ ...form, pointsPer100: e.target.value })} /></Field>
              <Field label="قيمة النقطة عند الاستبدال (ج.م)"><input className="input" type="number" step="0.25" value={form.pointValue} onChange={(e) => setForm({ ...form, pointValue: e.target.value })} /></Field>
            </div>
            <p style={{ fontSize: 13, color: 'var(--muted)', margin: '4px 0 0' }}>تُمنح النقاط تلقائياً عند البيع للعميل المسجل، ويمكنه استبدالها كخصم من شاشة الكاشير.</p>
          </div>
      )}
      {secVisible('syncCloud') && (
<div className="card set-card" style={{ marginBottom: 0 }}>
            <h3>☁️ المزامنة السحابية (الموبايل ↔ الموقع)</h3>
            <p style={{ fontSize: 13.5, color: 'var(--muted)', lineHeight: 1.8 }}>
              اربط نسخة الـAPK على الموبايل بنسخة الموقع <b dir="ltr">ganaamarket.web.app</b> بكود ربط واحد:
              أي تعديل (بيع، صنف، مصروف…) على أي جهاز يصل إلى الآخر خلال ثوانٍ أثناء فتح التطبيق،
              وبدون إنترنت تُحفظ البيانات محلياً ثم تُزامَن تلقائياً عند عودة الاتصال.
            </p>
            <div className="alertbox ok">الحالة: <b>{syncStateText}</b> · آخر مزامنة: {lastSyncText}</div>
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
                  {sync.info.enabled
                    ? <button type="button" className="btn ghost sm" disabled={syncBusy} onClick={() => runSyncAction(() => sync.onSyncNow(), 'تمت المزامنة الآن ✅')}>🔄 مزامنة الآن</button>
                    : <button type="button" className="btn sm" disabled={syncBusy} onClick={() => runSyncAction(() => sync.onResume(), 'تم استئناف المزامنة ☁️')}>▶️ استئناف المزامنة</button>}
                  {sync.info.enabled && <button type="button" className="btn ghost sm" onClick={() => { sync.onDisable(); notify('تم إيقاف المزامنة — الكود محفوظ ويمكن الاستئناف لاحقاً'); }}>⏸️ إيقاف المزامنة</button>}
                  <a className="btn ghost sm" href={`https://ganaamarket.web.app/#sync=${sync.info.storeId}`} target="_blank" rel="noreferrer">🌐 فتح الموقع بالكود جاهزاً</a>
                </div>
                <p style={{ fontSize: 13, color: 'var(--muted)', lineHeight: 1.9, marginBottom: 0 }}>
                  على الجهاز الآخر افتح «الإعدادات ← المزامنة السحابية»، الصق هذا الكود، واختر «سحب نسخة السحابة» ليأخذ بياناتك الحالية —
                  بعدها كل جهازين مربوطين بنفس الكود يعملان على نسخة واحدة دائماً.
                </p>
              </>
            ) : (
              <>
                <Field label="🔑 كود الربط من جهاز آخر (انسخه من إعدادات ذلك الجهاز)"><input className="input sync-code" dir="ltr" value={pairCode} onChange={(e) => setPairCode(e.target.value)} placeholder="jm-…" /></Field>
                <div className="row">
                  <ConfirmButton label="⬇️ سحب نسخة السحابة إلى هذا الجهاز" className="btn sm" title="استبدال بيانات هذا الجهاز؟" text="سيتم استبدال بيانات هذا الجهاز الحالية بنسخة السحابة المرتبطة بالكود. نزّل نسخة احتياطية JSON أولاً إن كانت لديك بيانات على هذا الجهاز لا تريد فقدها." onConfirm={() => runSyncAction(() => sync.onPair(pairCode, 'pull'), 'تم الربط وسحب بيانات السحابة بنجاح ☁️')} />
                  <ConfirmButton label="⬆️ رفع بيانات هذا الجهاز إلى السحابة" className="btn danger sm" title="استبدال نسخة السحابة؟" text="سيتم رفع بيانات هذا الجهاز فوق نسخة السحابة الحالية (استبدال كامل لنسخة الأجهزة الأخرى). استخدم هذا الخيار إذا كانت بيانات هذا الجهاز هي الأحدث." onConfirm={() => runSyncAction(() => sync.onPair(pairCode, 'push'), 'تم رفع بياناتك إلى السحابة واستبدال النسخة السحابية ☁️')} />
                </div>
                <div className="alertbox warn" style={{ marginTop: 12 }}>ليس لديك كود بعد؟ أنشئ متجراً جديداً من هذا الجهاز — ستُرفع بياناته الحالية ويظهر كود ربط يمكنك إدخاله على أي جهاز آخر (الموبايل أو الموقع).</div>
                <ConfirmButton label="✨ إنشاء متجر جديد ورفع بيانات هذا الجهاز" className="btn sm gold" title="إنشاء متجر مزامنة جديد؟" text="سيتم إنشاء كود ربط جديد ورفع بيانات هذا الجهاز الحالية إلى السحابة. ستجد الكود بالأعلى لربط الأجهزة الأخرى به." onConfirm={() => runSyncAction(() => sync.onCreate(), 'تم إنشاء متجر المزامنة ورفع البيانات ☁️ انسخ كود الربط للأجهزة الأخرى')} />
              </>
            )}
          </div>
      )}
      {secVisible('janaSec') && (
<div className="card set-card" style={{ marginBottom: 0 }}>
            <h3>👩‍💼 جنة — مستشارتك الذكية متعددة النماذج</h3>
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
                  ? <>النماذج السحابية المتاحة الآن: <b>{assistantProviders.filter((p) => p.configured).map((p) => `${p.name} (${p.strongModel})`).join(' · ')}</b> — يختار التطبيق الأقوى منها تلقائياً مع رجوع فوري للمحلي عند أي عطل.</>
                  : <>يعمل حالياً بالمحلي الفوري 📱 — أضف مفتاح نموذج سحابي (الخطوات بالأسفل) لتفعيل قدرات أعمق.</>}
            </div>
            <p style={{ fontSize: 13, color: 'var(--muted)', lineHeight: 1.9 }}>
              لتفعيل نموذج قوي مجاني: افتح <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">Google AI Studio</a> وأنشئ مفتاح API مجاني،
              ثم في Vercel بمشروع <b dir="ltr">jannah-market-api</b> ← Settings ← Environment Variables أضف المتغير <b dir="ltr">GEMINI_API_KEY</b> ونفّذ Redeploy.
              يدعم المساعد أيضاً <span dir="ltr">OPENAI_API_KEY</span> و<span dir="ltr">ANTHROPIC_API_KEY</span> و<span dir="ltr">XAI_API_KEY</span> (Grok) و<span dir="ltr">DEEPSEEK_API_KEY</span> و<span dir="ltr">OPENROUTER_API_KEY</span> و<span dir="ltr">MISTRAL_API_KEY</span> و<span dir="ltr">NVIDIA_API_KEY</span> و<span dir="ltr">GROQ_API_KEY</span> بنفس الطريقة — أضف أياً منها وسيُفضّل الأقوى المتاح دائماً، مع رجوع فوري للمحلي عند أي عطل. كما يدعم التطبيق مزوّد Pollinations المجاني تماماً وبدون أي مفتاح أو بطاقة كخط أخير قبل الرجوع للمحلي — لا يُستخدم أي مزوّد مدفوع في التطبيق إطلاقاً.
              في نافذة المساعد يمكنك اختيار الوضع: تلقائي / الأقوى سحابياً / سريع سحابياً / محلي فقط.
            </p>
            <button type="button" className="btn sm gold" onClick={() => openAssistant?.()}>👩‍💼 كلّم جنة الآن</button>
          </div>
      )}
      {secVisible('otaSec') && (
<div className="card set-card" style={{ marginBottom: 0 }}>
            <h3>🔄 تحديثات التطبيق التلقائية — APK واحد دائماً في أحدث نسخة</h3>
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
<div className="card set-card" style={{ marginBottom: 0 }}>
            <h3>🎯 التخطيط والمخزون العلمي</h3>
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
      {secVisible('appLock') && (
<div className="card set-card" style={{ marginBottom: 0 }}>
            <h3>🔒 قفل التطبيق برقم سري</h3>
            <p style={{ fontSize: 13.5, color: 'var(--muted)', lineHeight: 1.9, marginTop: 0 }}>
              {pinActive
                ? 'القفل <b>مفعّل</b> — يُطلب الرقم السري عند فتح التطبيق في نافذة/جلسة جديدة، ويوجد زر «قفل التطبيق» بالقائمة الجانبية. يُخزَّن الرقم كهاش فقط ولا يظهر نصه في أي نسخة احتياطية.'
                : 'فعّل رقماً سرياً ليُطلب عند فتح التطبيق — يمنع العبث العابر بالشاشات والأسعار عند ترك الجهاز. بياناتك محفوظة دائماً على الجهاز والسحابة على أي حال.'}
              <br /><b style={{ color: 'var(--danger)' }}>⚠️ احفظ الرقم السري في مكان آمن: لا يوجد أي استرجاع له بعد نسيانه.</b>
            </p>
            <div className="form-grid">
              {pinActive && <Field label="الرقم السري الحالي"><input className="input" type="password" autoComplete="off" value={pinForm.cur} onChange={(e) => setPinForm({ ...pinForm, cur: e.target.value })} /></Field>}
              <Field label={pinActive ? 'الرقم السري الجديد (٤+)' : 'الرقم السري الجديد (٤+)' }><input className="input" type="password" autoComplete="off" value={pinForm.next} onChange={(e) => setPinForm({ ...pinForm, next: e.target.value })} /></Field>
              <Field label="تأكيد الرقم السري الجديد"><input className="input" type="password" autoComplete="off" value={pinForm.confirm} onChange={(e) => setPinForm({ ...pinForm, confirm: e.target.value })} /></Field>
            </div>
            <div className="row">
              <button type="button" className="btn sm" onClick={applyPin}>{pinActive ? '🔑 تغيير الرقم السري' : '🔒 تفعيل القفل'}</button>
              {pinActive && <ConfirmButton label="🔓 إلغاء القفل نهائياً" className="btn ghost sm" title="إلغاء قفل التطبيق؟" text="سيُحذف الرقم السري ولن يُطلب عند فتح التطبيق بعد الآن. يمكنك إعادة تفعيله في أي وقت." onConfirm={disablePin} />}
              {pinActive && <button type="button" className="btn ghost sm" onClick={lockNow}>🔒 قفل الآن</button>}
            </div>
          </div>
      )}
      {secVisible('managerSec') && (
<div className="card set-card" style={{ marginBottom: 0 }}>
            <h3>👨‍💼 اعتماد المدير للعمليات الحساسة (فصل مهام Maker-Checker)</h3>
            <p style={{ fontSize: 13.5, color: 'var(--muted)', lineHeight: 1.9, marginTop: 0 }}>
              الضابط المؤسسي الأول: الخصومات فوق الحد، والمرتجعات فوق القيمة، لا تُنفّذ إلا برقم المدير — فلا يستطيع كاشير منفرد تمرير خصم كبير أو مرتجعاً ضخماً دون علم الإدارة.
              و«اعتماد أوامر الشراء» يجعل كل طلب شراء يمر بموافقتك قبل الاستلام وتحديث المخزون. بدون رقم مدير لا تُفرض أي بوابات (توافق خلفي كامل).
            </p>
            <div className="form-grid">
              {managerPinActive && <Field label="رقم المدير الحالي"><input className="input" type="password" autoComplete="off" value={mPinForm.cur} onChange={(e) => setMPinForm({ ...mPinForm, cur: e.target.value })} /></Field>}
              <Field label="رقم المدير الجديد (٤+)"><input className="input" type="password" autoComplete="off" value={mPinForm.next} onChange={(e) => setMPinForm({ ...mPinForm, next: e.target.value })} /></Field>
              <Field label="تأكيد رقم المدير الجديد"><input className="input" type="password" autoComplete="off" value={mPinForm.confirm} onChange={(e) => setMPinForm({ ...mPinForm, confirm: e.target.value })} /></Field>
              <Field label="حد نسبة الخصم للاعتماد (٪)"><input className="input" type="number" min="0" max="100" step="1" value={sensDisc} onChange={(e) => setSensDisc(e.target.value)} /></Field>
              <Field label="حد قيمة المرتجع للاعتماد (ج.م)"><input className="input" type="number" min="0" step="50" value={sensRet} onChange={(e) => setSensRet(e.target.value)} /></Field>
              <Field label="اعتماد أوامر الشراء قبل الاستلام"><select className="select" value={reqApproval ? '1' : '0'} onChange={(e) => setReqApproval(e.target.value === '1')}><option value="1">مفعّل — كل أمر ينتظر اعتمادك</option><option value="0">معطّل — استلام مباشر</option></select></Field>
              <Field label="اعتماد تلقائي لأوامر الشراء تحت (ج.م) — ٠ = الكل بالاعتماد"><input className="input" type="number" min="0" step="50" value={poThresh} onChange={(e) => setPoThresh(e.target.value)} /></Field>
            </div>
            <div className="row">
              <button type="button" className="btn sm gold" onClick={applyManagerPin}>{managerPinActive ? '🔑 تغيير رقم المدير' : '👨‍💼 تفعيل اعتماد المدير'}</button>
              <button type="button" className={`btn sm${savedFlash === 'sens' ? ' saved-ok' : ''}`} onClick={saveSensitive}>{savedFlash === 'sens' ? '✅ تم الحفظ' : '💾 حفظ حدود الاعتماد'}</button>
              {managerPinActive && <ConfirmButton label="إلغاء اعتماد المدير" className="btn ghost sm" title="إلغاء بوابات المدير؟" text="ستُحذف بوابات الاعتماد ولن تُطلب أرقام سرية للخصومات والمرتجعات بعد الآن. يمكنك إعادة التفعيل في أي وقت." onConfirm={disableManagerPin} />}
            </div>
            <p style={{ fontSize: 12, color: 'var(--muted)', margin: '8px 0 0' }}>رقم المدير مستقل عن قفل التطبيق ويُخزّن كهاش فقط — لا يظهر نصه في أي نسخة احتياطية.</p>
          </div>
      )}
      {secVisible('auditSec') && (
<div className="card set-card" style={{ marginBottom: 0 }}>
            <h3>📋 سجل التدقيق — من فعل ماذا ومتى</h3>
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
<div className="card set-card" style={{ marginBottom: 0 }}>
            <h3>🩺 سلامة البيانات وسعة التخزين</h3>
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
<div className="card set-card" style={{ marginBottom: 0 }}>
            <h3>📦 النسخ الاحتياطي واستعادة البيانات</h3>
            <p style={{ fontSize: 13.5, color: 'var(--muted)', lineHeight: 1.8 }}>كل بياناتك محفوظة على جهازك (محلياً)، ومع تفعيل المزامنة السحابية بالأعلى توجد نسخة إضافية في السحابة. صدّر نسخة احتياطية JSON بانتظام أيضاً كأرشيف مستقل، واستعدها في أي وقت أو على جهاز آخر.</p>
            <p style={{ fontSize: 13.5, color: 'var(--ink)', fontWeight: 700, background: 'var(--green-light)', borderRadius: 10, padding: '8px 12px', margin: '0 0 12px' }}>🛡️ الحماية التلقائية مفعّلة دائماً: لقطة محلية كل ٥ دقائق عند أي تغيير + عند التشغيل والإغلاق وقبل أي مزامنة أو استبدال (تُحفظ نسخة السحابة الواردة أيضاً قبل أي رفع فوقها) — آخر ١٠ لقطات محفوظة دائماً، ولا تُفقد أي بيانات أبداً. والمزامنة السحابية (عند تفعيل الربط بالأعلى) تعمل عند كل تعديل وكل ٢٠ ثانية وعند عودة الاتصال وعند إغلاق التطبيق — وعند اختلاف الأجهزة تُدمج القيود (مبيعات/مشتريات/مصروفات…) بأمان بدل الاستبدال، فلا يُفقد أي قيد أُدخل على أي جهاز.</p>
            <p style={{ fontSize: 13, color: 'var(--ink)', background: 'var(--green-light)', borderRadius: 10, padding: '8px 12px', margin: '0 0 12px' }}>
              🗄️ التخزين الدائم الاحتياطي (IndexedDB): {idbInfo ? <>مفعّل — آخر مرآة تلقائية لقاعدة بياناتك بتاريخ {fmtDateTime(new Date(idbInfo.at).toISOString())}، ويعمل حتى لو امتلأت مساحة المتصفح أو كبرت البيانات جداً جداً.</> : 'سيظهر هنا آخر حفظ تلقائي بمجرد أول تعديل على البيانات — طبقة حماية إضافية تعمل بجانب الحفظ المحلي والمزامنة السحابية.'}
            </p>
            <div className="row">
              <button type="button" className="btn" onClick={exportBackup}>📥 تنزيل نسخة احتياطية JSON</button>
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
<div className="card set-card" style={{ marginBottom: 0 }}>
            <h3>☁️ النسخ الاحتياطي التلقائي إلى Google Drive</h3>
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
<div className="card set-card" style={{ marginBottom: 0 }}>
            <h3>📱 التطبيق على الموبايل</h3>
            <ul style={{ fontSize: 14, lineHeight: 2, margin: 0, paddingInlineStart: 18 }}>
              <li><b>الكاميرا:</b> امسح باركود الأصناف وQR من زر 📷 في شاشة الكاشير — بالكاميرا أو بقارئ USB/بلوتوث.</li>
              <li><b>المزامنة:</b> اربط هذا الجهاز بالموقع <span dir="ltr">ganaamarket.web.app</span> من قسم «المزامنة السحابية» بالأعلى ليعمل الجهازان على بيانات واحدة.</li>
              <li><b>بدون إنترنت:</b> يعمل التطبيق كاملاً دون اتصال، وتُستكمل المزامنة تلقائياً عند عودة الاتصال.</li>
              <li>إصدار جنة ماركت: <b>2.17.0</b></li>
            </ul>
            {pwaInstalled ? (
              <div className="alertbox ok" style={{ marginTop: 12 }}>✅ التطبيق مثبت على هذا الجهاز ويعمل كتطبيق مستقل بملء الشاشة.</div>
            ) : pwaPrompt && (
              <button type="button" className="btn gold block" style={{ marginTop: 12 }} onClick={installPwa}>📲 ثبّت التطبيق على الشاشة الرئيسية — يعمل بملء الشاشة دون متصفح</button>
            )}
            <div style={{ marginTop: 14 }}>
              <a className="btn gold" href="https://github.com/AhmedMohamedZakiLaysiEG/jannah-market/releases/latest/download/jannah-market.apk" target="_blank" rel="noreferrer" style={{ textDecoration: 'none', display: 'inline-flex' }}>📲 تحميل أحدث نسخة APK — إصدار 2.17.0 (تحميل مباشر)</a>
              <p style={{ fontSize: 13, color: 'var(--muted)', lineHeight: 1.9, margin: '10px 0 0' }}>رابط مباشر ثابت من صفحة إصدارات المشروع الرسمية: <span dir="ltr">github.com/AhmedMohamedZakiLaysiEG/jannah-market/releases/latest/download/jannah-market.apk</span> — الرابط نفسه لا يتغير أبداً ويفتح دائماً <b>آخر إصدار منشور</b>، فيُحدَّث تلقائياً مع كل تطوير جديد. نزّله على الموبايل وثبّته مباشرة.</p>
            </div>
          </div>
      )}
      {secVisible('couponsSec') && (
<div className="card set-card" style={{ marginTop: 16 }}>
        <div className="spread" style={{ marginBottom: 12 }}>
          <h3 style={{ margin: 0 }}>🎟️ أكواد الخصم والعروض</h3>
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
      {!anySecVisible && <div className="card set-card"><Empty icon="🔍" text="لا نتائج مطابقة لبحثك في الإعدادات — جرّب كلمة أخرى مثل: ضريبة، مزامنة، نسخ احتياطي" /></div>}
      </div>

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
