// ─── جنة ماركت — نسخة ويندوز (Electron) ───
// تُقدّم بناء الويب نفسه (dist) داخل نافذة تطبيق سطح مكتب عبر بروتوكول app://
// آمن: عزل كامل (لا Node في الصفحة)، والروابط الخارجية تُفتح في المتصفح الافتراضي.
const { app, BrowserWindow, protocol, shell, session, dialog } = require('electron');
const path = require('path');
const fs = require('fs');

// مخطط app:// كسياق آمن قياسي (يدعم Service Worker والكاميرا والتخزين كأي موقع HTTPS)
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

const distDir = app.isPackaged
  ? path.join(process.resourcesPath, 'app-dist')
  : path.join(__dirname, '..', 'dist');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.webmanifest': 'application/manifest+json',
  '.map': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
};

async function serveAppFile(request) {
  let pathname;
  try {
    const url = new URL(request.url);
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return new Response('Bad Request', { status: 400 });
  }
  // مسارات المجلدات (مثل /download/) تُحلّ إلى index.html داخلها — وإلا دارت بوابة الترحيب بحلقة لا نهائية
  if (pathname.endsWith('/')) pathname += 'index.html';
  else if (!path.extname(pathname)) pathname += '/index.html';
  const filePath = path.join(distDir, pathname);
  // حارس مسار صارم بفاصل مجلد: بادئة شقيقة (dist-evil) لا تمر أبداً
  if (filePath !== distDir && !filePath.startsWith(distDir + path.sep)) return new Response('Forbidden', { status: 403 });
  try {
    const data = await fs.promises.readFile(filePath);
    return new Response(data, {
      headers: { 'content-type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream' },
    });
  } catch {
    // مسار SPA غير معروف ← الصفحة الرئيسية دائماً
    try {
      const data = await fs.promises.readFile(path.join(distDir, 'index.html'));
      return new Response(data, { headers: { 'content-type': MIME['.html'] } });
    } catch {
      return new Response('dist not found', { status: 500 });
    }
  }
}

// ─── تحديث تلقائي صامت من إصدارات GitHub — بلا أي إعادة تثبيت يدوياً ───
function setupAutoUpdate() {
  if (!app.isPackaged) return;
  let updater = null;
  try { updater = require('electron-updater').autoUpdater; } catch { return; }
  updater.autoDownload = true; // تنزيل صامت في الخلفية فور توفر إصدار أحدث
  updater.autoInstallOnAppQuit = true; // يُثبَّت عند الإغلاق إن لم يختر المستخدم «الآن»
  updater.on('update-downloaded', (info) => {
    dialog.showMessageBox({
      type: 'info',
      buttons: ['تثبيت التحديث الآن', 'لاحقاً (عند الإغلاق)'],
      defaultId: 0,
      cancelId: 1,
      title: 'يتوفر تحديث جديد لجنة ماركت',
      message: `تم تنزيل الإصدار ${info.version || ''} بنجاح في الخلفية.`,
      detail: 'سيُثبَّت تلقائياً عند إغلاق التطبيق إن اخترت «لاحقاً» — بياناتك محفوظة دائماً ولا حاجة لأي خطوة إضافية.',
    }).then(({ response }) => {
      if (response === 0) { try { updater.quitAndInstall(false, true); } catch { } }
    }).catch(() => { });
  });
  updater.on('error', () => { /* صامت: ستعيد المحاولات الدورية تلقائياً كل ٤ ساعات وعند كل تشغيل */ });
  const check = () => { try { updater.checkForUpdates().catch(() => { }); } catch { } };
  setTimeout(check, 8000);
  setInterval(check, 4 * 3600000);
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1320,
    height: 880,
    minWidth: 400,
    minHeight: 600,
    title: 'جنة ماركت',
    icon: path.join(__dirname, 'build', 'icon.png'),
    autoHideMenuBar: true,
    backgroundColor: '#faf6ee',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      devTools: !app.isPackaged, // لا DevTools في نسخة المستخدم النهائية — سطح هجوم مغلق
    },
  });
  // الروابط الخارجية (واتساب/خرائط/…) تُفتح في متصفح النظام لا داخل التطبيق — http(s) فقط، أي مخطط آخر يُرفض
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) { try { shell.openExternal(url); } catch { } }
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (url.startsWith('app://')) return;
    e.preventDefault();
    if (/^https?:\/\//i.test(url)) { try { shell.openExternal(url); } catch { } }
  });
  win.loadURL('app://jannah-market/');
  return win;
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();

app.whenReady().then(() => {
  protocol.handle('app', serveAppFile);
  // الكاميرا (باركود) والميكروفون والإشعارات مسموحة داخل التطبيق فقط — لا التقاط شاشة أبداً
  session.defaultSession.setPermissionRequestHandler((wc, permission, callback) => {
    callback(['media', 'camera', 'microphone', 'notifications'].includes(permission));
  });
  createWindow();
  setupAutoUpdate();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('second-instance', () => {
  const win = BrowserWindow.getAllWindows()[0];
  if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
