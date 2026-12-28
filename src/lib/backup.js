// ─── نقاط الاستعادة التلقائية (حماية من فقدان البيانات) ───
// قبل أي استبدال كامل للبيانات (استيراد/مزامنة/مسح) وبشكل دوري، نحفظ لقطة
// كاملة من قاعدة البيانات على الجهاز. يمكن استعادتها من «الإعدادات ← النسخ الاحتياطي».

import { idbSetSnapshot } from './idb.js';

export const SNAPSHOT_KEY = 'jannah-market-snapshots-v1';
const MAX_SNAPSHOTS = 10;
const SNAPSHOT_BUDGET_CHARS = 1200000; // سقف إجمالي لحجم اللقطات حتى لا تخنق مساحةَ قاعدة البيانات الرئيسية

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
    while (next.length > 1 && next.reduce((a, x) => a + JSON.stringify(x.db).length, 0) > SNAPSHOT_BUDGET_CHARS) next.pop();
    try {
      localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(next));
    } catch {
      // مساحة ممتلئة: جرّب الاحتفاظ بالأحدث فقط — وإن فشل أيضاً فالمرآة الدائمة بالأسفل تحفظ اللقطة
      try { localStorage.setItem(SNAPSHOT_KEY, JSON.stringify([snap])); } catch { }
    }
    // مرآة دائمة في IndexedDB: اللقطة محفوظة على الجهاز مهما كانت البيانات كبيرة أو مساحة localStorage ممتلئة
    try { idbSetSnapshot(snap, 'snap:', 12); } catch { }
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

// ─── لقطات محفوظات «جنة» (المحادثات ممنوع فقدانها) ───
export const CHAT_SNAP_KEY = 'jannah-market-chats-snapshots-v1';
const MAX_CHAT_SNAPSHOTS = 3;
const CHAT_SNAPSHOT_BUDGET_CHARS = 500000;

export const listChatSnapshots = () => {
  try {
    const arr = JSON.parse(localStorage.getItem(CHAT_SNAP_KEY) || '[]');
    return Array.isArray(arr) ? arr.filter((x) => x && x.book && Array.isArray(x.book.conversations)) : [];
  } catch { return []; }
};

export function createChatSnapshot(bookObj, reason = 'تلقائي') {
  try {
    if (!bookObj || !Array.isArray(bookObj.conversations)) return null;
    const ser = JSON.stringify(bookObj);
    if (!ser || ser.length < 30) return null;
    const hash = simpleHash(ser);
    const list = listChatSnapshots();
    if (list.length && list[0].hash === hash) return list[0];
    const snap = { at: Date.now(), reason: String(reason || 'تلقائي'), hash, book: JSON.parse(ser) };
    const next = [snap, ...list].slice(0, MAX_CHAT_SNAPSHOTS);
    while (next.length > 1 && next.reduce((a, x) => a + JSON.stringify(x.book).length, 0) > CHAT_SNAPSHOT_BUDGET_CHARS) next.pop();
    try { localStorage.setItem(CHAT_SNAP_KEY, JSON.stringify(next)); }
    catch { try { localStorage.setItem(CHAT_SNAP_KEY, JSON.stringify([snap])); } catch { } }
    try { idbSetSnapshot(snap, 'chatsnap:', 6); } catch { }
    return snap;
  } catch { return null; }
}
