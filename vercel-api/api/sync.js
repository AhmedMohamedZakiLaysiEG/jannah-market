import { randomBytes } from 'node:crypto';

const RTDB_URL = (process.env.FIREBASE_RTDB_URL || 'https://ahmed-planner-705c5-default-rtdb.europe-west1.firebasedatabase.app').replace(/\/$/, '');
const CODE_RE = /^jm-[0-9a-f]{32}$/;
const MAX_DB_CHARS = 24000000;

const cors = (res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, PUT, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-pairing-code');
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
  for await (const chunk of req) chunks.push(chunk);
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
  let db = json.db;
  if (typeof db === 'string') {
    try { db = JSON.parse(db); } catch { return null; }
  }
  if (!db || typeof db !== 'object') return null;
  return {
    db,
    dbString: typeof json.db === 'string' ? json.db : JSON.stringify(db),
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
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`rtdb PUT ${res.status}`);
  return payload;
};

export default async function handler(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  try {
    if (req.method === 'POST') {
      const body = await readBody(req);
      const dbString = body && typeof body.db === 'string' && body.db ? body.db : '{}';
      if (!validDbString(dbString)) return res.status(400).json({ error: 'invalid_db' });
      const code = `jm-${randomBytes(16).toString('hex')}`;
      const payload = { db: dbString, rev: 1, updatedAt: Date.now(), by: String(body.by || ''), v: 1 };
      await storeNode(code, payload);
      return res.status(201).json({ code, rev: payload.rev, updatedAt: payload.updatedAt });
    }

    const code = getCode(req);
    if (!CODE_RE.test(code)) return res.status(400).json({ error: 'invalid_code' });

    if (req.method === 'GET') {
      const node = await fetchNode(code);
      if (!node) return res.status(404).json({ error: 'not_found' });
      if (req.query && req.query.meta === '1') {
        return res.status(200).json({ rev: node.rev, updatedAt: node.updatedAt, by: node.by, v: node.v, size: node.dbString.length });
      }
      return res.status(200).json({ db: node.dbString, rev: node.rev, updatedAt: node.updatedAt, by: node.by, v: node.v });
    }

    if (req.method === 'PUT') {
      const body = await readBody(req);
      if (!validDbString(body.db)) return res.status(400).json({ error: 'invalid_db' });
      const current = await fetchNode(code);
      const payload = {
        db: body.db,
        rev: current ? current.rev + 1 : (Number(body.rev) || 1),
        updatedAt: Date.now(),
        by: String(body.by || ''),
        v: 1,
      };
      await storeNode(code, payload);
      return res.status(200).json(payload);
    }

    return res.status(405).json({ error: 'method_not_allowed' });
  } catch (e) {
    console.error('sync api error:', e);
    return res.status(502).json({ error: 'upstream_unavailable' });
  }
}
