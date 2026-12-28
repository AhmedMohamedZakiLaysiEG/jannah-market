// ─── النسخ الاحتياطي التلقائي إلى Google Drive (من داخل التطبيق) ───
// يستخدم Google Identity Services بمجال drive.file فقط (ملفات أنشأها التطبيق):
// مجلد «Jannah Market Backups» يُنشأ تلقائياً وتُرفع إليه نسخ JSON دورية.
// يحتاج «معرّف عميل OAuth» يضعه المستخدم من الإعدادات (خطوات إنشائه داخل الإعدادات).

const TOKEN_KEY = 'jannah-market-drive-token-v1';
const FOLDER_NAME = 'Jannah Market Backups';
const SCOPE = 'https://www.googleapis.com/auth/drive.file';

export const getStoredDriveToken = () => {
  try {
    const t = JSON.parse(localStorage.getItem(TOKEN_KEY) || 'null');
    if (!t?.access_token || !t.expires_at || t.expires_at < Date.now() + 60000) return null;
    return t.access_token;
  } catch { return null; }
};

const storeDriveToken = (tok) => {
  try { localStorage.setItem(TOKEN_KEY, JSON.stringify(tok)); } catch { }
};

const loadGsi = () => new Promise((resolve, reject) => {
  if (window.google?.accounts?.oauth2) return resolve(true);
  const existing = document.querySelector('script[data-gsi]');
  if (existing) { existing.addEventListener('load', () => resolve(true)); existing.addEventListener('error', reject); return; }
  const sc = document.createElement('script');
  sc.src = 'https://accounts.google.com/gsi/client';
  sc.async = true;
  sc.dataset.gsi = '1';
  sc.onload = () => resolve(true);
  sc.onerror = () => reject(new Error('تعذّر تحميل مكتبة جوجل — تحقق من الإنترنت'));
  document.head.appendChild(sc);
});

// طلب/تجديد توكن الوصول (يفتح نافذة جوجل) — يُستدعى من زر الربط بفعل المستخدم
export async function requestDriveToken(clientId) {
  const id = String(clientId || '').trim();
  if (!id) throw new Error('اكتب معرّف عميل OAuth أولاً من خانة جوجل درايف بالإعدادات');
  await loadGsi();
  return new Promise((resolve, reject) => {
    let client;
    try {
      client = window.google.accounts.oauth2.initTokenClient({
        client_id: id,
        scope: SCOPE,
        callback: (resp) => {
          if (resp?.access_token) {
            storeDriveToken({ access_token: resp.access_token, expires_at: Date.now() + (Number(resp.expires_in) || 3600) * 1000 });
            resolve(resp.access_token);
          } else {
            reject(new Error('لم يكتمل ربط جوجل درايف — أعد المحاولة ووافق على الأذونات'));
          }
        },
        error_callback: () => reject(new Error('أُلغي ربط جوجل درايف أو فشل — تحقق من معرّف العميل وحاول مجدداً')),
      });
    } catch { return reject(new Error('تعذّر تهيئة ربط جوجل درايف')); }
    client.requestAccessToken({ prompt: 'consent' });
  });
}

async function driveApi(token, path, opts = {}) {
  const res = await fetch(`https://www.googleapis.com/drive/v3/${path}`, {
    ...opts,
    headers: { Authorization: `Bearer ${token}`, ...(opts.headers || {}) },
  });
  if (!res.ok) throw new Error(`drive api ${res.status}`);
  return res.status === 204 ? null : res.json().catch(() => null);
}

async function ensureFolder(token) {
  const q = encodeURIComponent(`mimeType='application/folder' and name='${FOLDER_NAME}' and trashed=false`);
  const list = await driveApi(token, `files?q=${q}&fields=files(id,name)&pageSize=5`);
  const found = list?.files?.[0];
  if (found?.id) return found.id;
  const created = await driveApi(token, 'files?fields=id,name', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: FOLDER_NAME, mimeType: 'application/folder' }),
  });
  if (!created?.id) throw new Error('تعذّر إنشاء مجلد النسخ الاحتياطي في درايف');
  return created.id;
}

export async function uploadBackupToDrive(dbObj) {
  const token = getStoredDriveToken();
  if (!token) throw new Error('جوجل درايف غير مربوط بعد — اضغط «ربط جوجل درايف» أولاً');
  const folderId = await ensureFolder(token);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const fileName = `jannah-backup-${stamp}.json`;
  const boundary = `jannah${Date.now()}`;
  const meta = { name: fileName, parents: [folderId] };
  const body = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify(meta),
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify(dbObj),
    `--${boundary}--`,
    '',
  ].join('\r\n');
  const res = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,createdTime,size', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': `multipart/related; boundary=${boundary}` },
    body,
  });
  if (!res.ok) throw new Error(`drive upload ${res.status}`);
  const j = await res.json().catch(() => ({}));
  return { id: j.id, name: j.name || fileName, createdTime: j.createdTime || new Date().toISOString() };
}

export async function listDriveBackups(limit = 8) {
  const token = getStoredDriveToken();
  if (!token) return [];
  const q = encodeURIComponent(`name contains 'jannah-backup-' and trashed=false`);
  const j = await driveApi(token, `files?q=${q}&fields=files(id,name,createdTime,size)&orderBy=createdTime%20desc&pageSize=${limit}`);
  return Array.isArray(j?.files) ? j.files : [];
}

export async function downloadDriveBackup(fileId) {
  const token = getStoredDriveToken();
  if (!token) throw new Error('جوجل درايف غير مربوط بعد');
  const res = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(`drive download ${res.status}`);
  const text = await res.text();
  return JSON.parse(text);
}

// النسخ التلقائي الدوري: يُستدعى من التطبيق — يرفع نسخة عند تجاوز الفاصل الزمني فقط
export async function maybeAutoDriveBackup(dbObj, settings) {
  try {
    if (!settings?.driveAuto || !settings?.driveClientId) return null;
    const intervalMs = Math.max(1, Number(settings.driveIntervalHours) || 24) * 3600000;
    const last = Number(settings.lastDriveBackup) || 0;
    if (Date.now() - last < intervalMs) return null;
    if (!getStoredDriveToken()) return null;
    return await uploadBackupToDrive(dbObj);
  } catch { return null; }
}
