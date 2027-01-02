
export const RTDB_URL = 'https://ahmed-planner-705c5-default-rtdb.europe-west1.firebasedatabase.app';
export const SYNC_API_URL = 'https://jannah-market-api.vercel.app'; // نطاق إنتاج مشروع Git المرتبط (2.63) — «cyan» القديم مشروع منفصل لا يتلقى التحديثات
export const SYNC_KEY = 'jannah-market-sync-v1';
export const STORE_CODE_RE = /^jm-[0-9a-f]{32}$/i;

const storage = () => {
  try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; }
};

const randomHex = (bytes) => {
  const arr = new Uint8Array(bytes);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(arr);
  else for (let i = 0; i < bytes; i++) arr[i] = Math.floor(Math.random() * 256);
  return [...arr].map((b) => b.toString(16).padStart(2, '0')).join('');
};

export const genStoreId = () => `jm-${randomHex(16)}`;
export const genDeviceId = () => `dev-${randomHex(6)}`;

export const normalizeStoreCode = (input) => {
  const s = String(input || '');
  const m = s.match(/jm-[0-9a-f]{32}/i);
  return m ? m[0].toLowerCase() : '';
};

export const isValidStoreCode = (code) => STORE_CODE_RE.test(String(code || ''));

export const codeFromHash = () => {
  try {
    const m = (window.location.hash || '').match(/sync=([0-9a-fA-F-]{8,})/);
    return m ? normalizeStoreCode(m[1]) : '';
  } catch { return ''; }
};

export const defaultSyncState = () => ({
  enabled: false,
  storeId: '',
  deviceId: '',
  rev: 0,
  updatedAt: 0,
  hash: '',
  lastSyncAt: 0,
  provisionAttempts: 0,
  lastProvisionAt: 0,
});

// بيانات تشغيلية حقيقية؟ (للتفعيل التلقائي للمزامنة عند أول قيد فعلي على جهاز جديد)
export const dbHasRealData = (dbObj) => !!dbObj && (
  (dbObj.sales || []).length + (dbObj.purchases || []).length
  + (dbObj.expenses || []).length + (dbObj.cashPayments || []).length
) > 0;

export const getSyncState = () => {
  const ls = storage();
  if (!ls) return defaultSyncState();
  try {
    const raw = JSON.parse(ls.getItem(SYNC_KEY) || 'null');
    if (raw && typeof raw === 'object') {
      const st = { ...defaultSyncState(), ...raw };
      // المزامنة التلقائية قاعدة لا خيار: وجود كود ربط يعني مفعّلة دائماً (تُستأنف تلقائياً بعد أي إيقاف قديم)
      if (st.storeId) st.enabled = true;
      if (!st.deviceId) st.deviceId = genDeviceId();
      if (st.storeId) st.storeId = normalizeStoreCode(st.storeId) || String(st.storeId);
      return st;
    }
  } catch {  }
  return { ...defaultSyncState(), deviceId: genDeviceId() };
};

export const saveSyncState = (st) => {
  const ls = storage();
  if (!ls) return;
  try { ls.setItem(SYNC_KEY, JSON.stringify(st)); } catch {  }
};

export const fingerprint = (text) => {
  const s = String(text || '');
  let h1 = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h1 ^= s.charCodeAt(i);
    h1 = Math.imul(h1, 0x01000193) >>> 0;
  }
  return `${s.length}:${h1.toString(16)}`;
};

export const nodeUrl = (storeId) => `${RTDB_URL}/stores/${encodeURIComponent(storeId)}.json`;

const parseNode = (json) => {
  if (!json || typeof json !== 'object') return null;
  let db = json.db;
  // عقدة مشفرة في RTDB (JMENC1): القراءة المباشرة لا تفكها — فشل صريح بدل «فارغ» وهمي يدفع للطمس
  if (typeof db === 'string' && db.startsWith('JMENC1:')) throw new Error('بيانات السحابة مشفرة — يلزم الاتصال بالخادم لفكها');
  if (typeof db === 'string') {
    try { db = JSON.parse(db); } catch { return null; }
  }
  if (!db || typeof db !== 'object') return null;
  const rev = Number(json.rev) || 0;
  const updatedAt = Number(json.updatedAt) || 0;
  return { db, rev, updatedAt, by: json.by || '', v: json.v || 1 };
};

async function fetchRemoteDirect(storeId) {
  const res = await fetch(nodeUrl(storeId), { headers: { Accept: 'application/json' } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`تعذّر الاتصال بالسحابة (HTTP ${res.status})`);
  const json = await res.json().catch(() => null);
  return parseNode(json);
}

async function pushRemoteDirect(storeId, dbObj, deviceId, baseRev) {
  const payload = {
    db: JSON.stringify(dbObj),
    rev: (Number(baseRev) || 0) + 1,
    updatedAt: Date.now(),
    by: deviceId || '',
    v: 1,
  };
  const res = await fetch(nodeUrl(storeId), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`فشل الرفع إلى السحابة (HTTP ${res.status})`);
  const echoed = await res.json().catch(() => payload);
  const node = parseNode(echoed);
  return node || { db: dbObj, rev: payload.rev, updatedAt: payload.updatedAt, by: payload.by };
}

const apiHeaders = (code) => ({ Accept: 'application/json', ...(code ? { 'x-pairing-code': code } : {}) });

export async function fetchSyncHealth() {
  const res = await fetch(`${SYNC_API_URL}/api/health`, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function fetchRemoteMeta(storeId) {
  const res = await fetch(`${SYNC_API_URL}/api/sync?meta=1`, { headers: apiHeaders(storeId) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json().catch(() => null);
  if (!json || typeof json !== 'object') throw new Error('invalid meta');
  return { rev: Number(json.rev) || 0, updatedAt: Number(json.updatedAt) || 0, by: json.by || '', v: json.v || 1, size: Number(json.size) || 0 };
}

export async function createPairingCode(dbObj, deviceId) {
  const res = await fetch(`${SYNC_API_URL}/api/sync`, {
    method: 'POST',
    headers: { ...apiHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ db: JSON.stringify(dbObj), by: deviceId || '' }),
  });
  if (!res.ok) throw new Error(`تعذّر إنشاء كود الربط عبر الخادم (HTTP ${res.status})`);
  const json = await res.json().catch(() => null);
  const code = normalizeStoreCode(json?.code || '');
  if (!isValidStoreCode(code)) throw new Error('استجابة غير صالحة من خادم الربط');
  return code;
}

export async function fetchRemote(storeId) {
  try {
    const res = await fetch(`${SYNC_API_URL}/api/sync`, { headers: apiHeaders(storeId) });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const node = parseNode(await res.json().catch(() => null));
    if (!node) throw new Error('invalid node');
    return node;
  } catch {
    return fetchRemoteDirect(storeId);
  }
}

export async function pushRemote(storeId, dbObj, deviceId, baseRev) {
  const ser = JSON.stringify(dbObj);
  // البيانات الضخمة (أكثر من ~٣.٥MB): رفع مباشر إلى RTDB أولاً — حدود أجسام دوال الاستضافة قد ترفض الطلب الكبير، والمباشر يكمله بلا فقدان
  if (ser.length > 3500000) {
    try { return await pushRemoteDirect(storeId, dbObj, deviceId, baseRev); } catch { /* السقوط الآلي للخادم بالأسفل */ }
  }
  try {
    const res = await fetch(`${SYNC_API_URL}/api/sync`, {
      method: 'PUT',
      headers: { ...apiHeaders(storeId), 'Content-Type': 'application/json' },
      body: JSON.stringify({ db: ser, rev: (Number(baseRev) || 0) + 1, updatedAt: Date.now(), by: deviceId || '' }),
    });
    if (res.status === 409) {
      // تعارض مراجعات: جهاز آخر رفع بين سحبنا ورفعنا — لا رفع مباشر يطمس عمله؛
      // الدورة التالية تعيد السحب والدمج الثلاثي بأمان
      const e = new Error('REV_CONFLICT');
      e.code = 'REV_CONFLICT';
      throw e;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const node = parseNode(await res.json().catch(() => null));
    if (!node) throw new Error('invalid node');
    return node;
  } catch (e) {
    if (e && e.code === 'REV_CONFLICT') throw e;
    return pushRemoteDirect(storeId, dbObj, deviceId, baseRev);
  }
}
