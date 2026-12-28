// Cloud sync between devices (APK on phone + web app at ganaamarket.web.app).
//
// Transport: Firebase Realtime Database REST API (no SDK needed — works the
// same in the browser and inside the Capacitor WebView).
// Each paired "store" lives at /stores/<storeId> where storeId is an
// unguessable random pairing code (the secret that links devices and also
// authorises access via RTDB rules — treat it like a password).
// The node payload is { db: "<JSON string>", rev, updatedAt, by, v:1 }.
// Storing the DB as a JSON string avoids RTDB's array/object coercion
// (empty arrays would otherwise come back as null).
//
// Conflict policy: last-write-wins by revision + edit timestamps. A device
// with unsynced local edits compares its last edit time against the remote
// node's updatedAt before overwriting or being overwritten.

export const RTDB_URL = 'https://ahmed-planner-705c5-default-rtdb.europe-west1.firebasedatabase.app';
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

// Accept a raw code, a full URL containing #sync=<code>, or messy pasted text.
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
});

export const getSyncState = () => {
  const ls = storage();
  if (!ls) return defaultSyncState();
  try {
    const raw = JSON.parse(ls.getItem(SYNC_KEY) || 'null');
    if (raw && typeof raw === 'object') {
      const st = { ...defaultSyncState(), ...raw };
      if (!st.deviceId) st.deviceId = genDeviceId();
      if (st.storeId) st.storeId = normalizeStoreCode(st.storeId) || String(st.storeId);
      return st;
    }
  } catch { /* corrupted — start clean */ }
  return { ...defaultSyncState(), deviceId: genDeviceId() };
};

export const saveSyncState = (st) => {
  const ls = storage();
  if (!ls) return;
  try { ls.setItem(SYNC_KEY, JSON.stringify(st)); } catch { /* storage full/blocked */ }
};

// Small stable fingerprint (length + FNV-1a) to detect unsynced local edits
// across restarts without storing a second copy of the whole DB.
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
  if (typeof db === 'string') {
    try { db = JSON.parse(db); } catch { return null; }
  }
  if (!db || typeof db !== 'object') return null;
  const rev = Number(json.rev) || 0;
  const updatedAt = Number(json.updatedAt) || 0;
  return { db, rev, updatedAt, by: json.by || '', v: json.v || 1 };
};

export async function fetchRemote(storeId) {
  const res = await fetch(nodeUrl(storeId), { headers: { Accept: 'application/json' } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`تعذّر الاتصال بالسحابة (HTTP ${res.status})`);
  const json = await res.json().catch(() => null);
  return parseNode(json);
}

export async function pushRemote(storeId, dbObj, deviceId, baseRev) {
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
