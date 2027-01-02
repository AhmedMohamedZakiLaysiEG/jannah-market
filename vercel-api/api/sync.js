import { randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';

const RTDB_URL = (process.env.FIREBASE_RTDB_URL || 'https://ahmed-planner-705c5-default-rtdb.europe-west1.firebasedatabase.app').replace(/\/$/, '');
const CODE_RE = /^jm-[0-9a-f]{32}$/;
const MAX_DB_CHARS = 24000000;
const MAX_BODY_BYTES = 32 * 1024 * 1024; // سقف قراءة الجسم أثناء البث (قبل أي تحقق) — دفاع ضد استنفاد الذاكرة
const MAX_BY_CHARS = 64;

// ─── أصل الطلب: تطبيقاتنا فقط (ويب/أندرويد/سطح مكتب/تطوير محلي) ───
// CORS لا يقيّد غير المتصفحات (curl يتجاوزه)، لكنه يمنع أي موقع آخر من استغلال
// واجهتنا من متصفحات الزوار (سرقة حصة/إساءة). العملاء الأصليون بلا Origin أو 'null' مقبولون.
const ALLOWED_ORIGINS = new Set([
  'https://ganaamarket.web.app',
  'https://ahmed-planner-705c5.web.app',
  'https://jannah-market-api-cyan.vercel.app',
  'https://localhost',
  'capacitor://localhost',
  'app://jannah-market',
]);
const isLocalOrigin = (o) => /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o || '');
const originOk = (req) => {
  const o = String(req.headers?.origin || '');
  if (!o || o === 'null') return true;
  return ALLOWED_ORIGINS.has(o) || isLocalOrigin(o);
};
const cors = (req, res) => {
  const o = String(req.headers?.origin || '');
  if (o && (ALLOWED_ORIGINS.has(o) || isLocalOrigin(o))) {
    res.setHeader('Access-Control-Allow-Origin', o);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, PUT, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-pairing-code');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store'); // الردود تحمل قاعدة البيانات كاملة — لا تخزين وسيط أبداً
};

// ─── حدود معدل (لكل نسخة دافئة من الدالة — طبقة أولى ضد الإساءة) ───
const buckets = new Map();
const clientIp = (req) => String(req.headers?.['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown').split(',')[0].trim();
const rateOk = (keyName, limit, windowMs = 60000) => {
  const now = Date.now();
  const arr = (buckets.get(keyName) || []).filter((t) => now - t < windowMs);
  arr.push(now);
  buckets.set(keyName, arr);
  if (buckets.size > 4000) {
    // مسح المنتهية فقط — لا تصفير شامل يمحو عدادات المخالفين (كان يفتح ثغرة تجاوز)
    for (const [k, v] of buckets) if (!v.length || now - v[v.length - 1] > windowMs) buckets.delete(k);
    if (buckets.size > 4000) {
      const it = buckets.keys();
      for (let i = 0; i < 2000; i++) { const n = it.next(); if (n.done) break; buckets.delete(n.value); }
    }
  }
  return arr.length <= limit;
};

// ─── تشفير السكون في السحابة: قاعدة كل متجر مشفرة AES-256-GCM في RTDB ───
// كود المتجر وحده (حتى لو سُرق) لا يعطي نصاً مقروءاً من RTDB مباشرة؛ فك التشفير
// يحدث هنا في الخادم فقط بمفتاح JM_SYNC_KEY (متغير بيئة سري — ٦٤ hex). بلا مفتاح
// أو لقواعد ضخمة فوق حد التشفير يُحفظ النص كما هو (مرور خلفي آمن بلا كسر).
const ENC_PREFIX = 'JMENC1:';
const ENC_MAX_PLAIN_CHARS = 12000000;
const encKey = () => {
  const h = String(process.env.JM_SYNC_KEY || '').trim().toLowerCase();
  return /^[0-9a-f]{64}$/.test(h) ? Buffer.from(h, 'hex') : null;
};
const encryptDb = (plain) => {
  const key = encKey();
  if (!key || typeof plain !== 'string' || plain.length > ENC_MAX_PLAIN_CHARS) return plain;
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return ENC_PREFIX + Buffer.concat([iv, cipher.getAuthTag(), ct]).toString('base64');
};
const decryptDb = (stored) => {
  if (typeof stored !== 'string' || !stored.startsWith(ENC_PREFIX)) return stored;
  const key = encKey();
  if (!key) throw new Error('JMENC1 node but JM_SYNC_KEY missing');
  const raw = Buffer.from(stored.slice(ENC_PREFIX.length), 'base64');
  const iv = raw.subarray(0, 12);
  const tag = raw.subarray(12, 28);
  const ct = raw.subarray(28);
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
};

const nodeUrl = (code) => `${RTDB_URL}/stores/${encodeURIComponent(code)}.json`;

const getCode = (req) => {
  const header = req.headers['x-pairing-code'];
  const raw = (typeof header === 'string' && header) || (req.query && req.query.code) || '';
  const m = String(raw).match(/jm-[0-9a-f]{32}/i);
  return m ? m[0].toLowerCase() : '';
};

const readBody = async (req) => {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string' && req.body) {
    try { return JSON.parse(req.body); } catch { return {}; }
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > MAX_BODY_BYTES) {
      const e = new Error('payload_too_large');
      e.status = 413;
      throw e;
    }
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  if (!text) return {};
  try { return JSON.parse(text); } catch { return {}; }
};

const validDbString = (db) => {
  if (typeof db !== 'string' || !db || db.length > MAX_DB_CHARS) return false;
  try {
    const parsed = JSON.parse(db);
    return !!parsed && typeof parsed === 'object' && !Array.isArray(parsed);
  } catch { return false; }
};

const fetchNode = async (code) => {
  const res = await fetch(nodeUrl(code));
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`rtdb GET ${res.status}`);
  const json = await res.json().catch(() => null);
  if (!json || typeof json !== 'object') return null;
  const rawDb = json.db;
  const dbString = typeof rawDb === 'string' ? decryptDb(rawDb) : JSON.stringify(rawDb);
  let db = dbString;
  if (typeof db === 'string') {
    try { db = JSON.parse(db); } catch { return null; }
  }
  if (!db || typeof db !== 'object') return null;
  return {
    db,
    dbString,
    rev: Number(json.rev) || 0,
    updatedAt: Number(json.updatedAt) || 0,
    by: json.by || '',
    v: json.v || 1,
  };
};

const storeNode = async (code, payload) => {
  const res = await fetch(nodeUrl(code), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...payload, db: encryptDb(payload.db) }),
  });
  if (!res.ok) throw new Error(`rtdb PUT ${res.status}`);
  return payload;
};

export default async function handler(req, res) {
  cors(req, res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (!originOk(req)) return res.status(403).json({ error: 'origin_not_allowed' });
  try {
    if (req.method === 'POST') {
      if (!rateOk(`mk:${clientIp(req)}`, 20)) return res.status(429).json({ error: 'rate_limited' });
      const body = await readBody(req);
      const dbString = body && typeof body.db === 'string' && body.db ? body.db : '{}';
      if (!validDbString(dbString)) return res.status(400).json({ error: 'invalid_db' });
      const code = `jm-${randomBytes(16).toString('hex')}`;
      const payload = { db: dbString, rev: 1, updatedAt: Date.now(), by: String(body.by || '').slice(0, MAX_BY_CHARS), v: 1 };
      await storeNode(code, payload);
      return res.status(201).json({ code, rev: payload.rev, updatedAt: payload.updatedAt });
    }

    const code = getCode(req);
    if (!CODE_RE.test(code)) return res.status(400).json({ error: 'invalid_code' });

    if (req.method === 'GET') {
      if (!rateOk(`ip:${clientIp(req)}`, 600)) return res.status(429).json({ error: 'rate_limited' });
      const node = await fetchNode(code);
      if (!node) return res.status(404).json({ error: 'not_found' });
      if (req.query && req.query.meta === '1') {
        return res.status(200).json({ rev: node.rev, updatedAt: node.updatedAt, by: node.by, v: node.v, size: node.dbString.length });
      }
      return res.status(200).json({ db: node.dbString, rev: node.rev, updatedAt: node.updatedAt, by: node.by, v: node.v });
    }

    if (req.method === 'PUT') {
      if (!rateOk(`ip:${clientIp(req)}`, 600) || !rateOk(`put:${code}`, 120)) return res.status(429).json({ error: 'rate_limited' });
      const body = await readBody(req);
      if (!validDbString(body.db)) return res.status(400).json({ error: 'invalid_db' });
      const current = await fetchNode(code);
      const wantRev = Number(body.rev) || 0;
      // فحص مراجعة تفاؤلي: رفعٌ مبني على أساس قديم مرفوض (409) — العميل يعيد السحب والدمج
      if (current && wantRev && wantRev !== current.rev + 1) {
        return res.status(409).json({ error: 'rev_conflict', rev: current.rev, updatedAt: current.updatedAt });
      }
      const payload = {
        db: body.db,
        rev: current ? current.rev + 1 : 1,
        updatedAt: Date.now(),
        by: String(body.by || '').slice(0, MAX_BY_CHARS),
        v: 1,
      };
      await storeNode(code, payload);
      return res.status(200).json(payload);
    }

    return res.status(405).json({ error: 'method_not_allowed' });
  } catch (e) {
    if (e && e.status === 413) return res.status(413).json({ error: 'payload_too_large' });
    console.error('sync api error:', e);
    return res.status(502).json({ error: 'upstream_unavailable' });
  }
}
