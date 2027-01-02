// حارس جودة 2.35: يتحقق من سلامة المعمارية والنسخ والاستبعادات — أي فشل يوقف البناء/النشر
import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const fails = [];
const check = (name, cond, detail = '') => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`); if (!cond) fails.push(name); };

// ١) ثوابت النسخة متطابقة في كل المواضع
const pkg = JSON.parse(read('package.json'));
const gradle = read('android/app/build.gradle');
const sw = read('public/sw.js');
const landing = read('public/download/index.html');
const gName = gradle.match(/versionName "([^"]+)"/)?.[1];
const gCode = Number(gradle.match(/versionCode (\d+)/)?.[1]);
const swV = Number(sw.match(/jannah-market-v(\d+)/)?.[1]);
const landV = landing.match(/الإصدار ([0-9.]+)/)?.[1];
check('نسخة package.json = gradle versionName', pkg.version === gName, `${pkg.version} / ${gName}`);
check('SW cache v = versionCode', swV === gCode, `v${swV} / code ${gCode}`);
check('نص صفحة الهبوط = النسخة الحالية', landV === pkg.version, landV);

// ٢) نظافة الكود: بلا alert/console.log/علامات TODO
const srcFiles = [];
(function walk(d) { for (const e of fs.readdirSync(path.join(root, d), { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.(jsx?|css)$/.test(e.name)) srcFiles.push(p); } })('src');
const allSrc = srcFiles.map((f) => read(f)).join('\n');
check('لا alert() في src', !/\balert\(/.test(allSrc));
check('لا console.log متبقي في src', !allSrc.includes('console.log'));
check('لا علامات TODO:/FIXME: معلّقة', !/\b(TODO|FIXME):/.test(allSrc));

// ٣) البوابة حسب المنصة + حارس ضد سلوك 2.33 المرفوض
const app = read('src/App.jsx');
check('isEmbeddedApp موجود (بوابة المنصات)', app.includes('isEmbeddedApp'));
check('لا أثر لسلوك فتح المتصفح الخارجي المرفوض', !app.includes('openLandingExternal') && !app.includes('WaitingLanding'));
check('اختصارات رقمية موصولة', app.includes('VIEW_BY_KEY'));

// ٤) استبعاد صفحة التنزيل من الحزمتين
check('electron-builder يستبعد download/**', read('desktop/electron-builder.yml').includes('!download/**'));
check('CI الـAPK يحذف dist/download', read('.github/workflows/build-apk.yml').includes('rm -rf dist/download'));

// ٥) التحديث التلقائي موصول
const main = read('desktop/main.cjs');
check('ويندوز: electron-updater مفعّل', main.includes('electron-updater') && main.includes('autoDownload = true'));
check('ويندوز: نشر GitHub موصول', read('desktop/electron-builder.yml').includes('provider: github'));

// ٦) إتاحة: احترام تقليل الحركة
check('reduced-motion حاضر بشيت الأنماط', read('src/styles.css').includes('prefers-reduced-motion'));

check('رحلة الإعداد والمعاينة الحية موجودتان', read('src/views/Settings.jsx').includes('set-journey') && read('src/views/Settings.jsx').includes('receipt-preview'));
check('Settings: تلوين البحث hlTitle موصول', read('src/views/Settings.jsx').includes('hlTitle'));

const cssAll = read('src/styles.css');
check('كبسولة الترقيم سليمة (لا كتابة فوق ::after)', !/\.set-card>h3::after\{content:""/.test(cssAll) && cssAll.includes('content:counter(setsec'));
check('الوضع الأمني وتقدم التبويب وتصدير الملخص موصولة', read('src/views/Settings.jsx').includes('set-posture') && read('src/views/Settings.jsx').includes('set-index-prog') && read('src/views/Settings.jsx').includes('exportSettingsSummary'));

check('تحويل 2.38: صفحة الإعدادات والهيرو الداكن والميداليات', read('src/views/Settings.jsx').includes('settings-page') && read('src/views/Settings.jsx').includes('set-sec-ic') && read('src/styles.css').includes('.settings-page .set-hero{'));

check('تحويل 2.39: هالة القسم وميداليات الستات والكاشير', cssAll.includes('.app-shell{background:radial-gradient') && cssAll.includes('.app-shell .stat .big-ic{top:12px') && cssAll.includes('.pos-item .ic{background:linear-gradient(150deg'));

check('هيكل 2.40: الهيرو والبينتو والجلد والميداليات', read('src/views/Dashboard.jsx').includes('dash-hero') && read('src/views/Dashboard.jsx').includes('dash-stats') && read('src/styles.css').includes('.dash-stats') && read('src/styles.css').includes('--bg:#edf3ec'));

check('تفاعل 2.41: Ripple وSparklines واتجاهات موصولة', read('src/App.jsx').includes('ripple') && read('src/components/ui.jsx').includes('stat-spark') && read('src/styles.css').includes('viewFwd'));

{
  const wfPath = '.github/workflows/auto-merge-main.yml';
  const wf = fs.existsSync(path.join(root, wfPath)) ? read(wfPath) : '';
  check('خط الدمج التلقائي الدائم موجود ومُصلّب', wf.includes("arena/**") && wf.includes('concurrency:') && wf.includes('auto-merge-main'));
}

{
  const ui = read('src/components/ui.jsx');
  const css = read('src/styles.css');
  check('تجربة 3.0: ProgressRing وAnimatedBar وحركات riseIn معرّفة', ui.includes('export function ProgressRing') && ui.includes('export function AnimatedBar') && css.includes('@keyframes riseIn') && css.includes('--ease-out'));
}

{
  const app = read('src/App.jsx');
  const css = read('src/styles.css');
  check('تجربة 2.43: مساعدة اختصارات وموردون بالبحث وبلا تجاوز أفقي', app.includes('keysHelpOpen') && app.includes("kind: 'supplier'") && !css.includes('position:fixed;inset:-') && !css.includes('inset:-30%'));
}

{
  const asst = read('src/components/Assistant.jsx');
  const css2 = read('src/styles.css');
  const fabRules = [...css2.matchAll(/\.assistant-fab\{[^}]*\}/g)].map((m) => m[0]);
  check('مساعد 2.44: زر ثابت أسفل ورد محلي فوري', asst.includes('replaceProvisional') && asst.includes('جنة بتفكر') && fabRules.some((r) => r.includes('position:fixed')) && fabRules.every((r) => !r.includes('position:relative')));
}

{
  // أمان مؤسسي 2.45: تجزئة مملّحة v2 + ترحيل + قفل خمول + قفل تخمين + نسخ مشفّرة
  const crypto = fs.existsSync(path.join(root, 'src/lib/crypto.js')) ? read('src/lib/crypto.js') : '';
  const auth = read('src/lib/auth.js');
  const app = read('src/App.jsx');
  const ui = read('src/components/ui.jsx');
  const settings = read('src/views/Settings.jsx');
  const auditJs = read('src/lib/audit.js');
  const employees = read('src/views/Employees.jsx');
  const secretSites = [app, ui, settings, employees,
    read('src/views/POS.jsx'), read('src/views/Purchases.jsx'), read('src/views/Reports.jsx'), read('src/views/Sales.jsx')].join('\n');
  check('أمان 2.45: SHA-256 نقي وv2 مملّح و20 ألف تكرار في crypto.js',
    crypto.includes('export const sha256Hex') && crypto.includes('export function hashSecret')
    && crypto.includes("`v2$${SECRET_ITERS}$") && crypto.includes('SECRET_ITERS = 20000')
    && crypto.includes('export async function encryptBackupJSON') && crypto.includes('export async function decryptBackupJSON'));
  check('أمان 2.45: لا تجزئة قديمة بأي موقع سرّي (verifySecret/hashSecret فقط)',
    !secretSites.includes('hashPin(') && !secretSites.includes('hashPin (') && secretSites.includes('verifySecret(') && secretSites.includes('hashSecret(')
    && auth.includes('verifySecret(p, e.pin)') && !auth.includes('verifyPin(p, e.pin)'));
  check('أمان 2.45: ترحيل تلقائي عند الدخول والاعتماد',
    app.includes('needsUpgrade(db.settings.appPinHash)') && app.includes('onUpgrade') === false
    && ui.includes('onUpgrade && needsUpgrade(hash)') && settings.includes('pinStrength'));
  check('أمان 2.45: قفل تلقائي بالخمول + قفل مؤقت ضد التخمين',
    app.includes('autoLockMinutes') && app.includes('LOCKOUT_KEY') && app.includes('قفل مؤقت ضد محاولات التخمين'));
  check('أمان 2.45: نسخة احتياطية مشفّرة وبوابة مدير للجلسات غير المالكة',
    settings.includes('encryptBackupJSON') && settings.includes('guardSec') && settings.includes('isEncryptedBackup'));
  check('أمان 2.45: سلسلة تدقيق SHA-256 (hv:2) مع تحقق تراثي مزدوج',
    auditJs.includes('hv: 2') && auditJs.includes('e.hv === 2 ? sha256Hex') && auditJs.includes('hashPin(chainPayload'));
}

{
  // تطوير 2.46: مؤشر أمان مؤسسي + رؤى جنة الاستباقية + نوايا محلية موسّعة + شارات PIN
  const settings = read('src/views/Settings.jsx');
  const asstJs = read('src/lib/assistant.js');
  const asst = read('src/components/Assistant.jsx');
  const employees = read('src/views/Employees.jsx');
  check('تطوير 2.46: مؤشر الأمان المؤسسي وبطاقة العوامل والتوصيات موصولة',
    settings.includes('secScoreData') && settings.includes('مؤشر الأمان المؤسسي') && settings.includes('secScore: { tab:') && settings.includes("case 'secScore'"));
  check('تطوير 2.46: رؤى جنة الاستباقية وشريط اللوحة وشرائحها الناطقة موصولة',
    asstJs.includes('export function proactiveInsights') && asst.includes('proactiveInsights(db)') && asst.includes('asst-insights') && asst.includes('جنة اليوم'));
  check('تطوير 2.46: نوايا محلية جديدة (قيمة مخزون/فترة ضريبية/معلقة/نقاط/تحصيل/أوامر معلقة)',
    asstJs.includes("'inventory.value'") && asstJs.includes("'period.status'") && asstJs.includes("'heldBills'") && asstJs.includes("'customer.points'") && asstJs.includes("'po.pending'") && asstJs.includes("'collections.today'"));
  check('تطوير 2.46: شارات حالة PIN بالموظفين (v2/تراثي/نصي/بدون)',
    employees.includes('isV2Secret(e.pin)') && employees.includes('PIN قوي v2') && employees.includes('بدون PIN'));
}

{
  // صوت جنة الثوري 2.47: سلسلة مزوّدات ذاتية الشفاء + واجهة صوت + نوايا تنقّل وذكية
  const speech = read('src/lib/speech.js');
  const asst = read('src/components/Assistant.jsx');
  const asstJs = read('src/lib/assistant.js');
  check('صوت 2.47/2.57: سلسلة مزوّدات بعزل الفاشل — ترتيب جودة ثابت بلا ذاكرة lastGood (أُلغي قفلها في 2.57)',
    speech.includes('translate.google.com/translate_tts') && speech.includes('providerOrder') && speech.includes('markGood') && speech.includes('markBroken') && !speech.includes('LASTGOOD_KEY'));
  check('صوت 2.47: بلا مسارات عقيمة (لا انتظار إعادة خادم طويل ولا جيميني بطيء)',
    !speech.includes('retryDelays') && speech.includes('fetchVercelSource') && speech.includes('fetchGeminiFast'));
  check('واجهة صوت 2.47: لوحة إعدادات (محرك/صوت جهاز/سرعة/تجربة) وشريط محرك حي موصولان',
    asst.includes('asst-voicecfg') && asst.includes('إعدادات صوت جنة') && asst.includes('asst-enginebar') && asst.includes('setTtsEngine(e.id)'));
  check('واجهة 2.47/2.55/2.59: ترحيب حي مختصر وفقاعة ناطقة متوهجة — وحُذف رصيف الإجراءات السريعة نهائياً في 2.59',
    asst.includes('migrateWelcome') && !asst.includes('asst-dock') && asst.includes('speaking-now'));
  check('ذكاء 2.47: نوايا تنقّل فوري + مصاريف شهر + ترتيب موظفين + أكبر مديون + نقاط إجمالية',
    asstJs.includes('NAV_INTENTS') && asstJs.includes("'expenses.month'") && asstJs.includes("'employees.rank'") && asstJs.includes("'customer.topdebt'") && asstJs.includes("'points.total'"));
}

{
  // حماية بيانات 2.48: journal + تحقق بصمة + حارس سباق IDB + تدقيق قفل + صحة منطقية + خصوصية + قوة PIN
  const app = read('src/App.jsx');
  const health = read('src/lib/health.js');
  const settings = read('src/views/Settings.jsx');
  const crypto = read('src/lib/crypto.js');
  check('بيانات 2.48: journal آخر كتابة سليمة + تحقق بصمة عند التحميل + حارس سباق مرآة IDB',
    app.includes('JOURNAL_KEY') && app.includes('fingerprint(raw) === meta.hash') && app.includes('bootIdbCheckedRef') && app.includes('prevOk'));
  check('أمان 2.48: أحداث القفل المؤقت موثقة بسلسلة التدقيق SHA-256',
    app.includes('onLockoutEngaged') && app.includes('appendSecurityAudit') && app.includes("type: 'security'"));
  check('صحة 2.48: محرك الصحة المنطقي (باركود/يتامى/فواتير مكررة/سلسلة) بدرجة موزونة',
    health.includes('export function dataHealth') && health.includes('verifyAuditChain') && health.includes('dupBc') && health.includes('dupInv'));
  check('خصوصية 2.48: إخفاء الهواتف (إعداد + بطاقة + قناع عرض) وقوة الرقم السري الحيّة',
    settings.includes('maskPhones') && settings.includes('privacySec') && settings.includes('pin-strength') && crypto.includes('export function pinStrengthScore') && read('src/lib/utils.js').includes('export const maskPhone'));
  check('ذكاء 2.48: توقع سيولة محلي + بطاقتا صحة البيانات وطلب المخزون باللوحة',
    read('src/lib/assistant.js').includes("'cash.forecast'") && read('src/views/Dashboard.jsx').includes('dataHealth(db)') && read('src/views/Dashboard.jsx').includes('صحة البيانات'));
}

{
  // تطوير 2.49: دمج حقلي ثلاثي + قائد مزامنة Web Locks + اعتماد تبويبات + صحة موسّعة + مسح صورة + تنبيهات
  const data = read('src/lib/data.js');
  const app = read('src/App.jsx');
  const health = read('src/lib/health.js');
  check('دمج 2.49: حقلي عند تعارض نفس السجل (mergeRecFields) بلا فقدان تعديلات الطرف الآخر',
    data.includes('mergeRecFields') && data.includes("winner === 'r' ? sr : sl") && data.includes('alertNotifications: false'));
  check('مزامنة 2.49: قائد واحد للتبويبات عبر Web Locks + اعتماد نسخة التبويب الآخر عند غياب تعديلات معلّقة',
    app.includes('jannah-market-sync-leader') && app.includes('syncNowInner') && app.includes('lastSavedSerRef') && app.includes("window.addEventListener('storage'"));
  check('صحة 2.49: صلاحية منتهية/قريبة + أسماء مكررة مطبّعة + بلا باركود + هواتف مكررة',
    health.includes('daysUntilLocal') && health.includes('dupNames') && health.includes('noBarcode') && health.includes('dupPhones') && health.includes('منتهي الصلاحية بالمخزون'));
  check('كاشير 2.49: مسح باركود من صورة (BarcodeDetector على Bitmap + jsQR احتياطي) وتنبيهات صحة اختيارية',
    read('src/views/POS.jsx').includes('scanImageFile') && read('src/views/POS.jsx').includes('createImageBitmap') && read('src/views/Settings.jsx').includes('alertNotifications') && app.includes('jannah-health-alert'));
}

{
  // منصات 2.50: كاشف منصات + سمات نموذج + حارس رجوع + CSS مخصص لكل نموذج
  const app = read('src/App.jsx');
  const plat = read('src/lib/platform.js');
  const css = read('src/styles.css');
  check('منصات 2.50: كاشف Electron/Capacitor/متصفح يضبط data-platform/data-form/data-touch على الجذر',
    plat.includes('export function detectPlatform') && plat.includes('export function initPlatform') && plat.includes('formOfWidth') && app.includes('initPlatform()'));
  check('تجربة جوال 2.50: بلا سايدبار (شريط سفلي فقط) + خطوط إدخال 16px + حارس زر رجوع popstate',
    css.includes('html[data-form="mobile"] .sidebar{display:none}') && css.includes('font-size:16px') && app.includes('jmBackGuard') && app.includes("addEventListener('popstate'"));
  check('تجربة تابلت وسطح مكتب 2.50: سكة أيقونات 82px وكثافة فأرة وبلاطات كاشير أوسع وتلميحات اختصارات حسب اللمس',
    css.includes('html[data-form="tablet"] .sidebar{display:flex;flex-direction:column;width:82px') && css.includes('html[data-form="desktop"] .pos-products') && css.includes('html[data-touch="coarse"] .side-kbd{display:none}'));
  check('شفافية 2.50: بطاقة منصة التشغيل بالإعدادات تعرض النموذج والأبعاد وقدرات الجهاز',
    read('src/views/Settings.jsx').includes('منصة التشغيل الحالية') && read('src/views/Settings.jsx').includes('platformInfo()'));
}

{
  // أداء وأمان 2.51: حفظ مخنوق + تفريغ عند الإغلاق + عروض وكتالوج كسولة + CSP وترويسات أمان وكاش نفس الأصل
  const app = read('src/App.jsx');
  const pos = read('src/views/POS.jsx');
  const sw = read('public/sw.js');
  const fbj = read('firebase.json');
  check('حفظ 2.51: كتابة localStorage مخنوقة 700ms مع تفريغ فوري عند pagehide/beforeunload (لا تجميد ولا فقدان)',
    app.includes('setTimeout(flush, 700)') && app.includes("addEventListener('pagehide', flushNow)") && app.includes('flushSaveRef'));
  check('تحميل 2.51: العروض الثقيلة والكتالوج (7024) حزم كسولة — اللوحة والكاشير فوريّان',
    app.includes("lazy(() => import('./views/Settings.jsx'))") && app.includes("lazy(() => import('./views/Reports.jsx'))") && app.includes('<Suspense') && pos.includes('loadCatalogByBarcode') && pos.includes("import('../lib/catalog.js')"));
  check('أمان 2.51: CSP بالصفحة وترويسات nosniff/Permissions بكاميرا ذاتية فقط وكاش SW لنفس الأصل بلا وسائط',
    read('index.html').includes('Content-Security-Policy') && fbj.includes('X-Content-Type-Options') && fbj.includes('camera=(self)') && sw.includes('u.origin === self.location.origin'));
}

{
  // علوم ومكتبات 2.52: محلل GS1 + باركود JsBarcode حقيقي + بحث صوتي + NFC + فتح بيومتري WebAuthn
  const gs1 = read('src/lib/gs1.js');
  const pos = read('src/views/POS.jsx');
  const app = read('src/App.jsx');
  check('GS1 2.52: محلل Application Identifiers (GTIN/صلاحية/تشغيلة/وزن 310n) بمسارين (أقواس وفواصل FNC1)',
    gs1.includes('export function parseGS1') && gs1.includes('export function gtinCheckDigitValid') && pos.includes('resolveGS1Scan') && pos.includes('gs1Hit.gs1.netWeightKg'));
  check('ملصقات 2.52: JsBarcode مولّد حقيقي (EAN13/UPC/CODE128) بدل الخطوط الوهمية غير القابلة للمسح',
    read('src/components/ui.jsx').includes("from 'jsbarcode'") && read('src/components/ui.jsx').includes("format: is13 ? 'EAN13'"));
  check('إدخال 2.52: بحث صوتي عربي (SpeechRecognition) ومسح NFC (NDEFReader) مشروطان بالدعم الفعلي',
    pos.includes('SpeechRecognition') && pos.includes('ar-EG') && pos.includes('NDEFReader') && pos.includes('startNfc'));
  check('بيومتري 2.52: WebAuthn بتوقيع ECDSA محقق محلياً (UP+UV+تحدٍّ) والرقم السري احتياطي دائم',
    read('src/lib/webauthn.js').includes('verifyAssertionSignature') && app.includes('tryBiometricUnlock') && read('src/views/Settings.jsx').includes('enrollBiometric'));
}

{
  // واجهة 2.53: جنة بشريط أدوات موحّد وبطاقات بداية ومُدخِل واحد، وتنفس عام بلا ازدحام
  const asst = read('src/components/Assistant.jsx');
  const css = read('src/styles.css');
  check('جنة 2.53: شريط أدوات واحد (وضع ذكاء منبثق + محادثات دائرية) بدل صفوف الشرائح المتنافسة',
    asst.includes('asst-toolbar') && asst.includes('asst-modemenu') && asst.includes('showModes') && !asst.includes('asst-modes chips'));
  check('جنة 2.53/2.59: شريط أدوات ومُلخِّص إدخال موحّد — وبطاقات الاقتراحات محذوفة نهائياً في 2.59 (لا «جرّب تسألني عن»)',
    asst.includes('asst-toolbar') && asst.includes('asst-composer') && asst.includes('asst-cfgbtn') && !asst.includes('asst-starters-grid') && !asst.includes('جرّب تسألني عن'));
  check('راحة 2.53: تنفس سطح مكتب (حشوات أكبر وتباعد أوسع) وخلفية محيطية أهدأ وتذييل سايدبار أخف',
    css.includes('html[data-form="desktop"] .main{padding:24px 28px 70px}') && css.includes('html[data-form="desktop"] .set-stack{gap:20px}') && css.includes('.ambient{opacity:.55}'));
}

{
  // فحص شامل 2.54: إصلاحان موثقان بفحص يدوي مفصّل — تخزين SW المسبق للحزم، وعدّ مؤشر صحة المخزون بالأصناف لا بالتنبيهات المكررة
  const sw = read('public/sw.js');
  const inv = read('src/views/Inventory.jsx');
  check('أوفلاين 2.54: الـSW يخزّن حزم التطبيق (رئيسية + كسولة عبر خريطة Vite) مسبقاً عند التثبيت فيقلع أول تشغيل دون اتصال',
    sw.includes('jannah-market-v' + swV) && sw.includes('matchAll') && sw.includes("fetch('./index.html')") && sw.includes('ignoreVary'));
  check('مخزون 2.54: نسبة الأصناف السليمة تُحسب بعدّ الأصناف ذات التنبيهات (productAlerts) بلا ازدواج عدّ',
    inv.includes('productAlerts(p).length > 0') && !inv.includes('stats.out + stats.low + stats.expSoon + stats.expired'));
}

{
  // جنة 2.55: ترحيب مختصر مترحَّل تلقائياً، اقتراحات مدمجة بتباين سليم، ومنع قصّ محتوى اللوحة (min-height:0)
  const asst = read('src/components/Assistant.jsx');
  const css = read('src/styles.css');
  check('جنة 2.55: ترحيب مختصر مع ترحيل تلقائي للنص القديم من المحادثات المحفوظة',
    asst.includes('migrateWelcome') && asst.includes('OLD_WELCOME_CONTENT') && asst.includes('اسألني عن المبيعات والمخزون والخزنة') && !asst.includes('asst-hero'));
  check('جنة 2.55/2.59: لوحة بلا قصّ (min-height:0) — وبطاقات الاقتراحات غائبة كلياً عن الواجهة منذ 2.59',
    css.includes('.assistant-messages{min-height:0}') && !asst.includes('asst-starter'));
}

{
  // جنة 2.56: إعادة تصميم بصرية جذرية — لوحة زجاجية وميدالية ترحيب متحركة ومُدخِل مضيء
  const asst = read('src/components/Assistant.jsx');
  const css = read('src/styles.css');
  check('جنة 2.56: ميدالية ترحيب متحركة (asst-medal) تحل محل فقاعة الترحيب بالحالة الفارغة بلوحة زجاجية',
    asst.includes('asst-welcome2') && asst.includes('asst-medal') && css.includes('backdrop-filter:blur(18px)') && css.includes('@keyframes spinSlow'));
  check('جنة 2.56: مُدخِل زجاجي بزر إرسال متدرج يضيء عند الكتابة (has-text) وفقاعات متدرجة',
    asst.includes('has-text') && css.includes('.asst-composer.has-text .asst-send') && css.includes('.assistant-messages .bubble.user'));
}

{
  // صوت جنة 2.57: ترتيب جودة ثابت (جيميني ثم خادم سلمى ثم قوقل) بلا قفل lastGood، وتبريد أطول للمفتاح الميت، وانتظار أصوات الجهاز قبل النطق الاحتياطي ورفض espeak
  const sp = read('src/lib/speech.js');
  const asst = read('src/components/Assistant.jsx');
  const gi = (x) => sp.indexOf(x);
  check('صوت 2.57: جودة الصوت أولاً — gemini ثم vercel ثم google وبلا ترقية lastGood تقفل قوقل للأبد',
    gi("push('gemini')") > -1 && gi("push('gemini')") < gi("push('vercel')") && gi("push('vercel')") < gi("push('google')") && !sp.includes('push(lastGoodProvider())'));
  check('صوت 2.57: مفتاح ميت 401/403 يُعزل ساعة و429 ربع ساعة، وأصوات الجهاز تُنتظَر وتُرفض espeak',
    sp.includes('60 * 60 * 1000') && sp.includes('15 * 60 * 1000') && sp.includes('ensureVoicesReady') && sp.includes("name.includes('espeak')") && asst.includes('ensureVoicesReady()'));
}

{
  // فحص شامل 2.58: لا كود ميت (lastGood المحذوف في 2.57 لا يعود)، ولا استيرادات يتيمة في الملفات المنظفة
  const sp = read('src/lib/speech.js');
  const ui = read('src/components/ui.jsx');
  check('فحص 2.58: الكود الميت محذوف نهائياً (لا lastGood ولا استيرادات يتيمة في ui/Purchases/Sales)',
    !sp.includes('function lastGoodProvider') && !sp.includes('LASTGOOD_KEY') &&
    !ui.includes('fmtDate, fmtDateTime, barcodeRuns') && !read('src/views/Purchases.jsx').includes('ConfirmButton, ') &&
    !read('src/views/Sales.jsx').includes('InvoiceA4, '));
}

{
  // جنة 2.59: تصميم جديد بلا اقتراحات وبلا رصيف، صوت بلا قفل (ترحيل اليدوي القديم + تفضيل أول بسقوط للجودة)، ومهارات ذكاء موسّعة
  const asst59 = read('src/components/Assistant.jsx');
  const sp59 = read('src/lib/speech.js');
  const aj59 = read('src/lib/assistant.js');
  check('جنة 2.59: بطاقة ترحيب بطل أفقية (asst-banner59) بلا بطاقات اقتراحات وبلا رصيف وبلا «جرّب تسألني عن»',
    asst59.includes('asst-banner59') && asst59.includes('asst-medal') && !asst59.includes('asst-starters') && !asst59.includes('asst-dock') && !asst59.includes('جرّب تسألني عن') && !asst59.includes('DEFAULT_SUGGESTIONS'));
  check('صوت 2.59: ترحيل دائم لاختيار قوقل اليدوي القديم، والاختيار اليدوي تفضيل أول (pp(engine)) لا قفل',
    sp59.includes('ENGINE_MIGRATED_KEY') && sp59.includes('pp(engine)') && sp59.includes('ensureVoicesReady'));
  check('ذكاء 2.59: مهارات جديدة — أرخص/أغلى صنف وعدد الأصناف وأعلى هامش وأكبر مورد وإغلاق ودود',
    aj59.includes("'product.extremes'") && aj59.includes("'products.count'") && aj59.includes("'margin.best'") && aj59.includes("'supplier.top'") && aj59.includes("'thanks'"));
}

{
  // فحص شامل 2.60: سلامة فحص الصحة (invoiceNo الحقيقي لا invNo الميت) + نظافة الكتالوج
  const health60 = read('src/lib/health.js');
  const catalog60 = read('src/lib/catalog.js');
  check('صحة 2.60: فحص تكرار الفواتير يقرأ invoiceNo الحقيقي (لا حقل invNo الوهمي)',
    health60.includes('s.invoiceNo') && !health60.includes('.invNo'));
  check('كتالوج 2.60: لا ماركات معلّقة (TODO/Unknown) في بيانات الكتالوج',
    !catalog60.includes('"TODO"') && !catalog60.includes('"Unknown"'));
}

{
  // بيع بالتجزئة والجملة 2.61: مفتاح نوع البيع في الكاشير + نوع الفاتورة محفوظ + فصل التقارير والجنة + اعتماد مدير اختياري للجملة
  const pos61 = read('src/views/POS.jsx');
  const data61 = read('src/lib/data.js');
  const sales61 = read('src/views/Sales.jsx');
  const rep61 = read('src/views/Reports.jsx');
  const ast61 = read('src/lib/assistant.js');
  check('بيع 2.61: الكاشير يبدّل بين التجزئة والجملة (saleMode + إعادة تسعير + مزامنة مع نوع العميل)',
    pos61.includes("useState('retail')") && pos61.includes('switchSaleMode') && pos61.includes('priceForMode') && pos61.includes("setSaleMode(c.type === 'جملة' ? 'wholesale' : 'retail')"));
  check('بيع 2.61: الفاتورة تخزّن saleType وبنود الجملة wmode (توافق خلفي: القديم تجزئة)',
    pos61.includes('saleType: saleMode') && pos61.includes('c.wmode') && data61.includes("saleType: s?.saleType === 'wholesale' ? 'wholesale' : 'retail'") && data61.includes('wmode: it?.wmode === true'));
  check('بيع 2.61: المبيعات تفلتر بالنوع وتُظهر شارة الجملة، والتقارير تفصل التجزئة عن الجملة',
    sales61.includes('typeF') && sales61.includes('📦 جملة') && rep61.includes('modeAgg') && rep61.includes('مبيعات التجزئة') && rep61.includes('مبيعات الجملة'));
  check('بيع 2.61: جنة تجيب عن مبيعات كل نوع، واعتماد المدير للجملة إعداد اختياري مغلق افتراضياً',
    ast61.includes("'mode.sales'") && pos61.includes('wsGate') && data61.includes('wholesaleNeedsManager: false'));
}

{
  // أمان 2.62: لا مفاتيح API تُحقن وقت البناء في الحزم العامة — مفتاح الصوت يُدخله المستخدم ويبقى على جهازه
  const sp62 = read('src/lib/speech.js');
  const set62 = read('src/views/Settings.jsx');
  check('أمان 2.62: لا VITE_GEMINI_KEY وقت البناء — مفتاح الصوت من جهاز المستخدم فقط (localStorage)',
    !sp62.includes('VITE_GEMINI_KEY') && !sp62.includes('import.meta.env') && sp62.includes('GEMINI_USER_KEY') && sp62.includes('geminiKeys()') && set62.includes('GEMINI_USER_KEY'));
}

{
  // أمان 2.63: جدار دفاعي شامل — قواعد RTDB صارمة + حدود خادم + تشفير سحابة + تحييد CSV + سياسة PIN + منصات
  const rules63 = read('database.rules.json');
  const syncS63 = read('vercel-api/api/sync.js');
  const ttsS63 = read('vercel-api/api/tts.js');
  const astS63 = read('vercel-api/api/assistant.js');
  const cloud63 = read('cloudflare/tts-worker.js');
  const utils63 = read('src/lib/utils.js');
  const auth63 = read('src/lib/auth.js');
  const set63 = read('src/views/Settings.jsx');
  const emp63 = read('src/views/Employees.jsx');
  const main63 = read('desktop/main.cjs');
  const mani63 = read('android/app/src/main/AndroidManifest.xml');
  const fb63 = read('firebase.json');
  const syncC63 = read('src/lib/sync.js');
  check('أمان 2.63: قواعد RTDB — مراجعة أحادية التصاعد + نمط كود المتجر + منع الحذف (لا .read/.write مفتوح)',
    rules63.includes("data.child('rev').val() + 1") && rules63.includes('$storeId.matches') && rules63.includes('newData.exists()') && !rules63.includes('".read": true') && !rules63.includes('".write": true'));
  check('أمان 2.63: خادم التزامن — سقف بث للجسم + 409 تعارض مراجعة + حدود معدل + تشفير AES-GCM سحابي + قائمة أصول',
    syncS63.includes('payload_too_large') && syncS63.includes('rev_conflict') && syncS63.includes('rate_limited') && syncS63.includes('JM_SYNC_KEY') && syncS63.includes('aes-256-gcm') && syncS63.includes('origin_not_allowed'));
  check('أمان 2.63: الصوت والمساعد — لا تفاصيل أخطاء للعميل + حد معدل بلا تصفير شامل + لا أسماء نماذج علناً',
    !ttsS63.includes('detail:') && !ttsS63.includes('hits.clear()') && !ttsS63.includes('X-TTS-Gemini-Error') && ttsS63.includes('origin_not_allowed') && astS63.includes('rate_limited') && !astS63.includes('all_providers_failed\', tried') && !astS63.includes('strongModel') && cloud63.includes('origin_not_allowed'));
  check('أمان 2.63: العميل — تحييد حقن صيغ CSV + كشف العقد المشفرة + 409 بلا رفع مباشر أعمى + إزالة verifyPin',
    utils63.includes("[=+\\-@]") && syncC63.includes('JMENC1:') && syncC63.includes('REV_CONFLICT') && !auth63.includes('export const verifyPin'));
  check('أمان 2.63: سياسة PIN — ٦ أحرف على الأقل لأرقام المالك والمدير والموظفين عند التعيين الجديد',
    set63.includes('pinForm.next.length < 6') && set63.includes('mPinForm.next.length < 6') && emp63.includes('form.pin.length < 6'));
  check('أمان 2.63: المنصات والاستضافة — حارس مسار بفاصل + DevTools مطفأة + allowBackup=false + رؤوس إطار وحماية',
    main63.includes('distDir + path.sep') && main63.includes('devTools: !app.isPackaged') && !main63.includes('display-capture') && mani63.includes('android:allowBackup="false"') && fb63.includes("frame-ancestors 'none'") && fb63.includes('microphone=(self)') && fb63.includes('X-Frame-Options'));
}

// ─── حراس 2.64: لغة حركة موحدة + أرقام متحركة + ترتيب لوحة بالسحب ───
{
  const motionLib = read('src/lib/motion.js');
  const ui64 = read('src/components/ui.jsx');
  const dash64 = read('src/views/Dashboard.jsx');
  const css64 = read('src/styles.css');
  const main64 = read('src/main.jsx');
  check('حركة 2.64: منحنيات موحدة من نقاط تحكم واحدة (Motion + CSS + bezier-easing) + MotionConfig يحترم تقليل الحركة',
    motionLib.includes("outQuint: [0.22, 1, 0.36, 1]") && motionLib.includes('bezier-easing') && main64.includes('reducedMotion="user"') && ui64.includes("from 'motion/react'") && ui64.includes('SPRING.panel'));
  check('أرقام 2.64: NumberFlow في الإحصاءات وإجماليات الكاشير مع حماية قصّ التدرج النصي عبر Shadow DOM',
    ui64.includes('@number-flow/react') && ui64.includes('splitFormatted') && css64.includes('number-flow-react') && css64.includes('.stat .val:has(> number-flow-react)'));
  check('لوحة 2.64: ترتيب البطاقات بالسحب (dnd-kit) محفوظ محلياً + مودالات بلا أنيميشن CSS متعارض',
    dash64.includes("from '@dnd-kit/sortable'") && dash64.includes('saveDashOrder') && dash64.includes('closestCenter') && !css64.includes('.modal{animation:modalIn') && !css64.includes('.assistant-panel{animation:panelIn') && !css64.includes('.modal{animation:pop'));
}

console.log(fails.length ? `\n✗ فشل ${fails.length}: ${fails.join(' | ')}` : '\n✓ كل فحوص التدقيق ناجحة');
process.exit(fails.length ? 1 : 0);
