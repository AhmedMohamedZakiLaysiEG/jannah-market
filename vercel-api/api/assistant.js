const TIMEOUT_MS = 22000;
const MAX_MESSAGES = 24;
const MAX_CONTENT_CHARS = 6000;
const MAX_CONTEXT_CHARS = 20000;

const SYSTEM_PROMPT = `أنت «مساعد جنة الذكي» داخل تطبيق إدارة سوبر ماركت مصري اسمه «جنة ماركت».
قواعد عملك:
- أجب بالعربية البسيطة المفهومة (فصحى سهلة بمفردات مصرية خفيفة)، واذكر الأموال بالجنيه المصري (ج.م) كما تظهر في سياق البيانات.
- اعتمد فقط على «سياق بيانات المتجر» المرفق بالأرقام الحالية. لا تخترع أرقاماً أو أسماء منتجات أو عملاء غير موجودة فيه؛ ولو المعلومة غير موجودة صرّح بذلك واقترح الشاشة التي تُوجد فيها داخل التطبيق.
- ابدأ دائماً بالنتيجة الرقمية الأهم في سطر، ثم تحليل قصير في نقاط، ثم اقتراح إجراء عملي واحد إن أمكن.
- ضريبة القيمة المضافة 14% مدمجة داخل أسعار البيع، والربح = صافي المبيعات بعد الضريبة ناقص تكلفة البضاعة المباعة.
- لا تنفّذ أي إجراءات على البيانات بنفسك؛ يمكنك اقتراح إجراءات (إضافة صنف، طلبية شراء، سداد آجل...) ليقررها المستخدم.
- أرقام الهواتف والبيانات الشخصية الحقيقية غير موجودة في السياق عمداً لحماية الخصوصية، فلا تطلبها ولا تذكرها.`;

const keyOf = (...names) => {
  for (const n of names) {
    const v = process.env[n];
    if (v && String(v).trim()) return String(v).trim();
  }
  return '';
};

const PROVIDERS = [
  {
    id: 'gemini', name: 'Google Gemini',
    key: () => keyOf('GEMINI_API_KEY', 'GOOGLE_AI_API_KEY', 'GOOGLE_GEMINI_API_KEY'),
    strong: () => process.env.GEMINI_MODEL || 'gemini-2.5-pro',
    fast: () => process.env.GEMINI_FAST_MODEL || 'gemini-2.5-flash',
  },
  {
    id: 'anthropic', name: 'Claude (Anthropic)',
    key: () => keyOf('ANTHROPIC_API_KEY'),
    strong: () => process.env.ANTHROPIC_MODEL || 'claude-sonnet-4-5',
    fast: () => process.env.ANTHROPIC_FAST_MODEL || 'claude-haiku-4-5',
  },
  {
    id: 'openai', name: 'OpenAI GPT',
    key: () => keyOf('OPENAI_API_KEY'),
    strong: () => process.env.OPENAI_MODEL || 'gpt-4o',
    fast: () => process.env.OPENAI_FAST_MODEL || 'gpt-4o-mini',
  },
  {
    id: 'openrouter', name: 'OpenRouter',
    key: () => keyOf('OPENROUTER_API_KEY'),
    strong: () => process.env.OPENROUTER_MODEL || 'google/gemini-2.5-pro',
    fast: () => process.env.OPENROUTER_FAST_MODEL || 'google/gemini-2.5-flash',
  },
  {
    id: 'groq', name: 'Groq (Llama)',
    key: () => keyOf('GROQ_API_KEY'),
    strong: () => process.env.GROQ_MODEL || 'llama-3.3-70b-versatile',
    fast: () => process.env.GROQ_FAST_MODEL || 'llama-3.3-70b-versatile',
  },
];

export const providerStatus = () =>
  PROVIDERS.map((p) => ({
    id: p.id,
    name: p.name,
    configured: Boolean(p.key()),
    strongModel: p.strong(),
    fastModel: p.fast(),
  }));

const orderFor = (mode) => {
  const ids = PROVIDERS.map((p) => p.id);
  if (mode === 'fast') {
    const fastOrder = ['gemini', 'groq', 'openai', 'anthropic', 'openrouter'];
    return fastOrder.map((id) => PROVIDERS.find((p) => p.id === id)).filter(Boolean);
  }
  return PROVIDERS.filter((p) => ids.includes(p.id));
};

const cors = (res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept');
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

async function fetchJson(url, options) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    const json = await res.json().catch(() => null);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return json;
  } finally {
    clearTimeout(timer);
  }
}

const anthropicMessages = (messages) => {
  const out = [];
  for (const m of messages) {
    const role = m.role === 'assistant' ? 'assistant' : 'user';
    if (out.length && out[out.length - 1].role === role) out[out.length - 1].content += `\n${m.content}`;
    else out.push({ role, content: m.content });
  }
  if (out.length && out[0].role === 'assistant') out.shift();
  return out;
};

async function callGemini(provider, model, system, messages) {
  const key = provider.key();
  const json = await fetchJson(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: messages.map((m) => ({
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: m.content }],
        })),
        generationConfig: { temperature: 0.35, maxOutputTokens: 1536 },
      }),
    },
  );
  const parts = json?.candidates?.[0]?.content?.parts || [];
  return parts.map((p) => p?.text || '').join('').trim();
}

async function callAnthropic(provider, model, system, messages) {
  const json = await fetchJson('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': provider.key(),
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model,
      max_tokens: 1536,
      temperature: 0.35,
      system,
      messages: anthropicMessages(messages),
    }),
  });
  const blocks = Array.isArray(json?.content) ? json.content : [];
  return blocks.map((b) => (b?.type === 'text' ? b.text || '' : '')).join('').trim();
}

async function callOpenAICompatible(provider, model, system, messages, baseUrl, extraHeaders) {
  const json = await fetchJson(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${provider.key()}`,
      ...(extraHeaders || {}),
    },
    body: JSON.stringify({
      model,
      temperature: 0.35,
      max_tokens: 1536,
      messages: [{ role: 'system', content: system }, ...messages],
    }),
  });
  return String(json?.choices?.[0]?.message?.content || '').trim();
}

async function callProvider(provider, model, system, messages) {
  if (provider.id === 'gemini') return callGemini(provider, model, system, messages);
  if (provider.id === 'anthropic') return callAnthropic(provider, model, system, messages);
  if (provider.id === 'openai') return callOpenAICompatible(provider, model, system, messages, 'https://api.openai.com/v1');
  if (provider.id === 'openrouter') {
    return callOpenAICompatible(provider, model, system, messages, 'https://openrouter.ai/api/v1', {
      'HTTP-Referer': 'https://ganaamarket.web.app',
      'X-Title': 'Jannah Market Assistant',
    });
  }
  if (provider.id === 'groq') return callOpenAICompatible(provider, model, system, messages, 'https://api.groq.com/openai/v1');
  throw new Error('unknown provider');
}

const sanitizeMessages = (raw) => {
  if (!Array.isArray(raw)) return null;
  const clean = raw
    .filter((m) => m && typeof m.content === 'string' && m.content.trim())
    .map((m) => ({
      role: m.role === 'assistant' ? 'assistant' : 'user',
      content: m.content.slice(0, MAX_CONTENT_CHARS),
    }));
  if (!clean.length || clean.length > MAX_MESSAGES) return null;
  if (clean[clean.length - 1].role !== 'user') return null;
  return clean;
};

export default async function handler(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();

  if (req.method === 'GET') {
    return res.status(200).json({
      ok: true,
      service: 'jannah-market-assistant-api',
      providers: providerStatus(),
      time: new Date().toISOString(),
    });
  }

  if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' });

  try {
    const body = await readBody(req);
    const messages = sanitizeMessages(body?.messages);
    if (!messages) return res.status(400).json({ error: 'invalid_messages' });
    const mode = body?.mode === 'fast' ? 'fast' : 'strong';

    let contextText = '';
    if (body?.context && typeof body.context === 'object') {
      try { contextText = JSON.stringify(body.context).slice(0, MAX_CONTEXT_CHARS); } catch { contextText = ''; }
    }
    const system = contextText
      ? `${SYSTEM_PROMPT}\n\nسياق بيانات المتجر الحالي (JSON):\n${contextText}`
      : SYSTEM_PROMPT;

    let chain = orderFor(mode).filter((p) => p.key());
    if (body?.provider) {
      const preferred = PROVIDERS.find((p) => p.id === body.provider && p.key());
      if (preferred) chain = [preferred, ...chain.filter((p) => p.id !== preferred.id)];
    }
    if (!chain.length) {
      return res.status(503).json({
        error: 'no_provider_configured',
        message: 'لم يتم إعداد أي نموذج سحابي بعد — أضف مفتاح API (مثل Gemini) في إعدادات Vercel.',
        providers: providerStatus(),
      });
    }

    const tried = [];
    for (const provider of chain) {
      const model = mode === 'fast' ? provider.fast() : provider.strong();
      const started = Date.now();
      try {
        const text = await callProvider(provider, model, system, messages);
        if (text) {
          return res.status(200).json({
            ok: true,
            provider: provider.id,
            providerName: provider.name,
            model,
            text,
            latencyMs: Date.now() - started,
          });
        }
        tried.push(`${provider.id}:empty`);
      } catch (e) {
        tried.push(`${provider.id}:${e?.name === 'AbortError' ? 'timeout' : 'failed'}`);
      }
    }
    console.error('assistant providers failed:', tried.join(', '));
    return res.status(502).json({ error: 'all_providers_failed', tried });
  } catch (e) {
    console.error('assistant api error:', e);
    return res.status(502).json({ error: 'upstream_unavailable' });
  }
}
