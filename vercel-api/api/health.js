import { providerStatus } from './assistant.js';

const ALLOWED_ORIGINS = new Set([
  'https://ganaamarket.web.app',
  'https://ahmed-planner-705c5.web.app',
  'https://jannah-market-api-cyan.vercel.app',
  'https://localhost',
  'capacitor://localhost',
  'app://jannah-market',
]);
const isLocalOrigin = (o) => /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o || '');

export default function handler(req, res) {
  const o = String(req.headers?.origin || '');
  if (o && (ALLOWED_ORIGINS.has(o) || isLocalOrigin(o))) {
    res.setHeader('Access-Control-Allow-Origin', o);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (o && o !== 'null' && !ALLOWED_ORIGINS.has(o) && !isLocalOrigin(o)) {
    return res.status(403).json({ error: 'origin_not_allowed' });
  }
  const providers = providerStatus();
  return res.status(200).json({
    ok: true,
    service: 'jannah-market-sync-api',
    time: new Date().toISOString(),
    assistant: {
      providersConfigured: providers.filter((p) => p.configured).length,
      providers,
    },
  });
}
