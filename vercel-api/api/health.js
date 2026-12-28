import { providerStatus } from './assistant.js';

export default function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(204).end();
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
