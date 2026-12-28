// ─── التخزين الدائم الاحتياطي (IndexedDB) ───
// مرآة دائمة لقاعدة البيانات ولقطات الاستعادة على الجهاز، تعمل حتى لو امتلأت
// مساحة localStorage أو كانت البيانات أكبر من سعتها — حماية إضافية ضد أي فقدان.
// كل الدوال آمنة: في المتصفحات/البيئات غير المدعومة تُرجع null/false ولا تنهار أبداً.

let _dbPromise = null;

function openDB() {
  if (_dbPromise) return _dbPromise;
  _dbPromise = new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') { resolve(null); return; }
      const req = indexedDB.open('jannah-market', 1);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
  return _dbPromise;
}

export async function idbGet(key) {
  const d = await openDB();
  if (!d) return null;
  return new Promise((resolve) => {
    try {
      const rq = d.transaction('kv', 'readonly').objectStore('kv').get(key);
      rq.onsuccess = () => resolve(rq.result ?? null);
      rq.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
}

export async function idbSet(key, val) {
  const d = await openDB();
  if (!d) return false;
  return new Promise((resolve) => {
    try {
      const rq = d.transaction('kv', 'readwrite').objectStore('kv').put(val, key);
      rq.onsuccess = () => resolve(true);
      rq.onerror = () => resolve(false);
    } catch { resolve(false); }
  });
}

export async function idbDel(key) {
  const d = await openDB();
  if (!d) return false;
  return new Promise((resolve) => {
    try {
      const rq = d.transaction('kv', 'readwrite').objectStore('kv').delete(key);
      rq.onsuccess = () => resolve(true);
      rq.onerror = () => resolve(false);
    } catch { resolve(false); }
  });
}

export async function idbKeys() {
  const d = await openDB();
  if (!d) return [];
  return new Promise((resolve) => {
    try {
      const rq = d.transaction('kv', 'readonly').objectStore('kv').getAllKeys();
      rq.onsuccess = () => resolve(Array.isArray(rq.result) ? rq.result : []);
      rq.onerror = () => resolve([]);
    } catch { resolve([]); }
  });
}

// مرآة قاعدة البيانات الحالية (تُستدعى بعد كل تعديل بمهلة قصيرة + عند الإغلاق)
export async function idbSetDb(dbObj) {
  if (!dbObj || typeof dbObj !== 'object') return false;
  return idbSet('db', { savedAt: Date.now(), db: dbObj });
}

// مرآة نقطة استعادة في IndexedDB مع تقليم تلقائي (آخر ١٢ لقطة)
export async function idbSetSnapshot(snap, prefix = 'snap:', keep = 12) {
  if (!snap || typeof snap !== 'object') return false;
  const ok = await idbSet(prefix + snap.at, snap);
  if (!ok) return false;
  try {
    const keys = (await idbKeys()).filter((k) => String(k).startsWith(prefix));
    if (keys.length > keep) {
      const withAt = keys.map((k) => ({ k, at: Number(String(k).slice(prefix.length)) || 0 })).sort((a, b) => b.at - a.at);
      for (const { k } of withAt.slice(keep)) await idbDel(k);
    }
  } catch { /* التقليم تحسين وليس شرطاً للسلامة */ }
  return true;
}
