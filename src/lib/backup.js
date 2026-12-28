// ─── نقاط الاستعادة التلقائية (حماية من فقدان البيانات) ───
// قبل أي استبدال كامل للبيانات (استيراد/مزامنة/مسح) وبشكل دوري، نحفظ لقطة
// كاملة من قاعدة البيانات على الجهاز. يمكن استعادتها من «الإعدادات ← النسخ الاحتياطي».

export const SNAPSHOT_KEY = 'jannah-market-snapshots-v1';
const MAX_SNAPSHOTS = 6;

const simpleHash = (str) => {
  let h = 5381;
  for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) >>> 0;
  return `${str.length}:${h}`;
};

export const listSnapshots = () => {
  try {
    const arr = JSON.parse(localStorage.getItem(SNAPSHOT_KEY) || '[]');
    return Array.isArray(arr) ? arr.filter((s) => s && s.db && typeof s.db === 'object') : [];
  } catch { return []; }
};

// إنشاء نقطة استعادة — تُ deduplicate إذا لم تتغير البيانات عن آخر نقطة
export function createSnapshot(dbObj, reason = 'تلقائي') {
  try {
    if (!dbObj || typeof dbObj !== 'object') return null;
    const ser = JSON.stringify(dbObj);
    if (!ser || ser.length < 20) return null;
    const hash = simpleHash(ser);
    const list = listSnapshots();
    if (list.length && list[0].hash === hash) return list[0];
    const snap = { at: Date.now(), reason: String(reason || 'تلقائي'), hash, db: JSON.parse(ser) };
    const next = [snap, ...list].slice(0, MAX_SNAPSHOTS);
    try {
      localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(next));
    } catch {
      // مساحة ممتلئة: جرّب الاحتفاظ بالأحدث فقط
      try { localStorage.setItem(SNAPSHOT_KEY, JSON.stringify([snap])); } catch { return null; }
    }
    return snap;
  } catch { return null; }
}

export const latestSnapshot = () => listSnapshots()[0] || null;

export const snapshotStats = (snap) => {
  if (!snap?.db) return '';
  const d = snap.db;
  const count = (k) => (Array.isArray(d[k]) ? d[k].length : 0);
  return `${count('products')} صنف · ${count('sales')} فاتورة · ${count('customers')} عميل`;
};
