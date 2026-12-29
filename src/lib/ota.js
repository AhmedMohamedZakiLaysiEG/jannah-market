// ─── تحديثات OTA الحية داخل APK ───
// الهدف: تثبيت APK واحد يكفي للأبد — كل تطويرات الويب تصل لاسلكياً تلقائياً.
// الآلية (Capacitor core): تنزيل حزمة الويب الجديدة (zip) ← تحقق SHA-256 ←
// فكّها في مجلد تحديثات داخل تخزين التطبيق ← WebView.setServerBasePath
// (API مدمج في @capacitor/core) + persistServerBasePath ليبقى المسار بعد إعادة الفتح.
// الأمان: تراجع تلقائي لنسخة APK الأصلية إن تعذّر إقلاع تحديث مرتين،
// وتنظيف الحزم القديمة بعد نجاح التحديث. الويب (PWA) لا يحتاج هذا — SW يحدّثه أصلاً.
import { Capacitor, registerPlugin } from '@capacitor/core';
import { APP_VERSION } from './version.js';

export const OTA_MANIFEST_URL = 'https://ganaamarket.web.app/ota.json';
const LS = { active: 'jm-ota-active', pending: 'jm-ota-pending', candidate: 'jm-ota-candidate', lastCheck: 'jm-ota-lastcheck' };
const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { } };

export function compareVersions(a, b) {
  const pa = String(a || '').replace(/^v/, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '').replace(/^v/, '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return 0;
}
export const isNewerVersion = (a, b) => compareVersions(a, b) > 0;

export function parseManifest(x) {
  if (!x || typeof x !== 'object') return null;
  const version = String(x.version || '').trim();
  if (!version) return null;
  return { version, url: String(x.url || `ota/bundle-${version}.zip`), sha256: String(x.sha256 || ''), size: Number(x.size) || 0 };
}

export const isNativeOta = () => { try { return Capacitor.isNativePlatform(); } catch { return false; } };

const storedActive = () => lsGet(LS.active) || '';
export function getActiveVersion() {
  const stored = storedActive();
  return compareVersions(stored, APP_VERSION) > 0 ? stored : APP_VERSION;
}
function readCandidate() { try { return JSON.parse(lsGet(LS.candidate) || 'null'); } catch { return null; } }
export function getOtaStatus(extra = {}) {
  return {
    native: isNativeOta(), bundledVersion: APP_VERSION, activeVersion: getActiveVersion(),
    pendingVersion: lsGet(LS.pending) || '', candidate: readCandidate(), ...extra,
  };
}

let webviewPlugin = null;
const getWebView = () => {
  if (!webviewPlugin) { try { webviewPlugin = registerPlugin('WebView'); } catch { webviewPlugin = null; } }
  return webviewPlugin;
};

async function bundleAbsPath(version) {
  const { Filesystem, Directory } = await import('@capacitor/filesystem');
  const uri = await Filesystem.getUri({ directory: Directory.Data, path: `updates/${version}` });
  return String(uri.uri || '').replace(/^file:\/\//, '');
}

async function pruneOldBundles(keepVersion) {
  try {
    const { Filesystem, Directory } = await import('@capacitor/filesystem');
    const listing = await Filesystem.readdir({ path: 'updates', directory: Directory.Data });
    for (const entry of (listing.files || [])) {
      const name = entry.name || entry;
      if (name && name !== keepVersion) {
        try { await Filesystem.rmdir({ path: `updates/${name}`, directory: Directory.Data, recursive: true }); } catch { }
      }
    }
  } catch { }
}

export async function rollbackOtaNow() {
  const wv = getWebView();
  if (!wv) throw new Error('WebView plugin unavailable');
  await wv.setServerAssetPath({ path: 'public' });
  try { await wv.persistServerBasePath(); } catch { }
  lsSet(LS.active, null); lsSet(LS.pending, null); lsSet(LS.candidate, null);
  return getOtaStatus();
}

// إقلاع التطبيق داخل APK: (١) تراجع إن فشل مرشح مرتين (٢) تطبيق المُعلَّق (٣) تعليم السلامة وتنظيف القديم
export async function bootOta(notify) {
  if (!isNativeOta()) return getOtaStatus();
  try {
    const cand = readCandidate();
    if (cand && cand.version) {
      cand.boots = (Number(cand.boots) || 0) + 1;
      if (!cand.healthy && cand.boots >= 2) {
        await rollbackOtaNow();
        notify?.('تم التراجع تلقائياً عن آخر تحديث لتعذّر إقلاعه — التطبيق يعمل بنسخته الأصلية بأمان 🛟', 'err');
        return getOtaStatus({ rolledBack: true });
      }
      lsSet(LS.candidate, JSON.stringify(cand));
      if (!cand.healthy) {
        const v = cand.version;
        setTimeout(() => {
          try {
            const c = readCandidate();
            if (c && c.version === v && !c.healthy) { c.healthy = true; lsSet(LS.candidate, JSON.stringify(c)); }
          } catch { }
          void pruneOldBundles(v);
        }, 4000);
      }
    }
    const pending = lsGet(LS.pending) || '';
    if (pending && compareVersions(pending, getActiveVersion()) > 0) {
      const abs = await bundleAbsPath(pending);
      const wv = getWebView();
      if (!wv) throw new Error('WebView plugin unavailable');
      lsSet(LS.candidate, JSON.stringify({ version: pending, boots: 0, healthy: false }));
      await wv.setServerBasePath({ path: abs }); // يعيد تحميل الواجهة من الحزمة الجديدة فوراً
      try { await wv.persistServerBasePath(); } catch { }
      lsSet(LS.active, pending);
      lsSet(LS.pending, null);
      notify?.(`تم تحديث التطبيق إلى نسخة ${pending} تلقائياً ✨`, 'ok');
      return getOtaStatus({ applied: pending });
    }
    // APK مثبّت أحدث من آخر OTA مخزّن → عد للأصول المدمجة (تمنع الرجوع لوراء)
    const stored = storedActive();
    if (stored && compareVersions(APP_VERSION, stored) > 0) await rollbackOtaNow();
  } catch (e) {
    console.warn('OTA boot:', e?.message || e);
  }
  return getOtaStatus();
}

async function sha256Hex(buf) {
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// فحص الخادم وتنزيل الحزمة الجديدة في الخلفية (تُطبَّق عند إعادة الفتح التالية)
export async function checkAndDownloadOta(notify, { force = false } = {}) {
  const now = Date.now();
  const last = Number(lsGet(LS.lastCheck) || 0);
  if (!force && now - last < 30 * 60000) return { ...getOtaStatus(), skipped: true };
  lsSet(LS.lastCheck, String(now));
  let manifest = null;
  try {
    const res = await fetch(`${OTA_MANIFEST_URL}?t=${now}`, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`manifest http ${res.status}`);
    manifest = parseManifest(await res.json());
  } catch {
    return { ...getOtaStatus(), error: 'تعذّر الوصول إلى خادم التحديثات — تحقق من الاتصال بالإنترنت' };
  }
  if (!manifest) return { ...getOtaStatus(), error: 'بيان التحديث الوارد غير صالح' };
  const base = { ...getOtaStatus(), latestVersion: manifest.version };
  if (compareVersions(manifest.version, getActiveVersion()) <= 0) return { ...base, upToDate: true };
  if (!isNativeOta()) return { ...base, webOnly: true };
  try {
    notify?.(`جارٍ تجهيز تحديث ${manifest.version} في الخلفية…`, 'ok');
    const zipUrl = new URL(manifest.url, OTA_MANIFEST_URL).href;
    const zres = await fetch(zipUrl);
    if (!zres.ok) throw new Error(`bundle http ${zres.status}`);
    const buf = await zres.arrayBuffer();
    if (manifest.sha256) {
      const h = await sha256Hex(buf);
      if (h !== manifest.sha256.toLowerCase()) throw new Error('sha256 mismatch');
    }
    const JSZip = (await import('jszip')).default;
    const zip = await JSZip.loadAsync(buf);
    const { Filesystem, Directory } = await import('@capacitor/filesystem');
    const files = Object.values(zip.files).filter((f) => !f.dir);
    if (!files.some((f) => f.name.endsWith('index.html'))) throw new Error('bundle missing index.html');
    for (const f of files) {
      if (f.name.startsWith('ota/') || f.name === 'ota.json') continue;
      const data = await f.async('base64');
      await Filesystem.writeFile({ path: `updates/${manifest.version}/${f.name}`, data, directory: Directory.Data, recursive: true });
    }
    lsSet(LS.pending, manifest.version);
    notify?.(`تحديث ${manifest.version} جاهز ✨ سيُطبَّق تلقائياً عند إعادة فتح التطبيق`, 'ok');
    return { ...base, downloaded: manifest.version };
  } catch (e) {
    console.warn('OTA download:', e?.message || e);
    return { ...base, error: 'تعذّر تجهيز التحديث الآن — سيحاول مجدداً تلقائياً عند فتح التطبيق' };
  }
}
