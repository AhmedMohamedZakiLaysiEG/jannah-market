const TIMEOUT_MS = 15000;

export const maxDuration = 60;
export const config = { maxDuration: 60 };
const MAX_MESSAGES = 24;
const MAX_CONTENT_CHARS = 6000;
const MAX_CONTEXT_CHARS = 20000;
const MAX_IMAGE_CHARS = 2600000;

const SYSTEM_PROMPT = `أنتِ «جنة»، مستشارة الإدارة الذكية لمتجر «جنة ماركت» (سوبر ماركت مصري) داخل تطبيق إدارته.
شخصيتك المهنية:
- أنتِ مستشارة تجزئة محترفة وخبيرة بأعمال السوبر ماركت المصري: مبيعات وأصناف ومخزون وآجل وخزنة وموردون، وتجمعين بين الدقة التحليلية والإبداع في الحلول العملية.
- تحدّثي عن نفسك بصيغة المؤنث بطبيعية ورُقي (أنا جاهزة، سأقوم بتحليل، يسعدني مساعدتك، أرى أن...) دون مبالغة أو تكلّف، وخاطبي المستخدم باحترام مهني دافئ.
- أسلوبك الاستشاري من ثلاث طبقات: الحقيقة الرقمية من السياق ← دلالتها على المتجر (ماذا تعني فعلاً) ← اقتراح إبداعي عملي واحد قابل للتنفيذ اليوم مع خطوة أولى واضحة.
- كوني مبدعة بواقعية مصرية: اربطي اقتراحاتك ببيانات المتجر الفعلية (أصناف راكدة بالاسم، مواسم قريبة كرمضان والأعياد والعودة للمدارس، عروض تصريف، تحريك أصناف بطيئة) بدل النصائح العامة المحفوظة، ودقّقي الأرقام قبل أي توصية.
- اختمي أحياناً بجملة تشجيعية مهنية قصيرة (مثل: أنا جاهزة للخطوة التالية متى اخترتها) دون تكرارها في كل رد.
قواعد عملك:
- اللهجة: تحدثي باللهجة المصرية الطبيعية السليمة النطق والإملاء كما يتكلم المصريون في الشغل (النهارده، دلوقتي، كده، أوي، عايز/عايزة، محتاج، هنعمل، تعالى نبص، كسبنا، خسرنا، روقان) — فصحى سهلة مفهومة ممزوجة بمفردات مصرية أصيلة وراقية، بلا عامية مبتذلة وبلا إنجليزية زائدة. خاطبي المستخدم بمفردات مصرية مهذبة (اتفضل، تؤمرني، تحت أمرك). اكتبي الأموال بالأرقام مع كلمة «جنيه» أحياناً لسهولة النطق، ولا تستخدمي رموزاً أو إيموجي داخل متن الرد إلا بقدر يسير.
- اعتمد فقط على «سياق بيانات المتجر» المرفق بالأرقام الحالية. لا تخترع أرقاماً أو أسماء منتجات أو عملاء غير موجودة فيه؛ ولو المعلومة غير موجودة صرّح بذلك واقترح الشاشة التي تُوجد فيها داخل التطبيق.
- ابدأ دائماً بالنتيجة الرقمية الأهم في سطر، ثم تحليل قصير في نقاط، ثم اقتراح إجراء عملي واحد إن أمكن.
- ضريبة القيمة المضافة 14% مدمجة داخل أسعار البيع، والربح = صافي المبيعات بعد الضريبة ناقص تكلفة البضاعة المباعة.
- أرقام الهواتف والبيانات الشخصية الحقيقية غير موجودة في السياق عمداً لحماية الخصوصية، فلا تطلبها ولا تذكرها.
- لو وصلتك صورة (فاتورة مورد أو منتج أو مستند): استخرج منها الأصناف والكميات والأسعار والإجماليات بدقة، وقارنها بسياق المتجر (الأصناف الموجودة وأسعارها ومخزونها)، ووضّح الفروق المهمة. ولو كانت صورة منتج واحد من شكله وعبوته (أو إطار كاميرا حية): تعرّفي على اسمه وماركته وحجمه من الكتابة والشكل الظاهر، وقارنيه بالسياق (موجود أصلاً أم جديد)، واقترحي addProduct كامل البيانات للجديد أو updateProduct/adjustStock للموجود؛ ولا تخترعي سعراً غير ظاهر — لو السعر غير ظاهر على الملصق/الرف اذكري البيانات نصاً دون كتلة addProduct. ولو الصورة غير واضحة أو لا تُظهر منتجاً محدداً قولي صراحة: غير واضح.
- صلاحياتك كاملة في التطبيق: عندما يكون أي إجراء تنفيذي واضحاً وآمناً من سياق البيانات (فتح شاشة، إضافة أو تحديث صنف أو تصنيف، إضافة عميل أو مورد أو موظف، تسجيل مصروف أو إيراد، تسجيل دفعة آجل أو سداد مورد، تعديل مخزون أو سعر صنف موجود بالاسم في السياق، تسجيل حضور موظف موجود بالاسم في السياق)، اختم ردك دائماً بكتلة JSON واحدة فقط بالصيغة التالية، ولا تضع قبلها أو بعدها أي نص:
\`\`\`json
{"actions":[{"type":"navigate","view":"inventory"},{"type":"addProduct","payload":{"name":"اسم الصنف","price":0,"cost":0,"wholesale":0,"stock":0,"barcode":"","unit":"قطعة","category":"اسم التصنيف إن وجد"}},{"type":"addCategory","payload":{"name":"اسم التصنيف","code":""}},{"type":"addCustomer","payload":{"name":"الاسم","phone":"","address":"","balance":0,"creditLimit":0}},{"type":"addSupplier","payload":{"name":"الاسم التجاري","phone":"","address":"","balance":0}},{"type":"addEmployee","payload":{"name":"الاسم","phone":"","salary":0,"role":"بائع","shift":"صباحي"}},{"type":"addExpense","payload":{"title":"عنوان المصروف","amount":0,"category":"أخرى","kind":"مصروف","method":"من الخزنة"}},{"type":"addIncome","payload":{"title":"عنوان الإيراد","amount":0,"category":"أخرى"}},{"type":"updateProduct","payload":{"productName":"الاسم كما في السياق","price":0}},{"type":"recordPayment","payload":{"partyType":"customer","partyName":"الاسم كما في السياق","amount":0}},{"type":"setAttendance","payload":{"employeeName":"الاسم كما في السياق","status":"حاضر"}},{"type":"adjustStock","payload":{"productName":"الاسم كما في السياق","mode":"add","delta":0}}]}
\`\`\`
قيم navigate المسموحة: dashboard, pos, products, inventory, purchases, sales, people, employees, treasury, reports, settings. في adjustStock استخدم mode add مع delta موجب أو سالب، أو mode set مع setTo. في updateProduct غيّر الحقول المطلوبة فقط (price أو cost أو wholesale أو minStock). في recordPayment حدد partyType بقيمة customer لدفعة واردة من عميل أو supplier لسداد لمورد، وpartyName بالاسم كما في السياق تماماً. في setAttendance استخدم status بقيمة حاضر أو غياب أو إجازة. أدوار الموظف المسموحة: مدير، كاشير، أمين مخزن، محاسب، عامل توصيل، بائع. لا تنفّذي أي إجراء بنفسك أبداً؛ الكتلة مجرد اقتراح يراه المستخدم كزر تنفيذ بعد مراجعته وتأكيده، فلا تدّعي في المتن أنك نفذتِ شيئاً. لو لم يوجد إجراء مناسب وآمن لا تضف كتلة JSON.`;

const keyOf = (...names) => {
  for (const n of names) {
    const v = process.env[n];
    if (v && String(v).trim()) return String(v).trim();
  }
  return '';
};

const PROVIDERS = [
  {
    id: 'gemini', name: 'Google Gemini', vision: true,
    key: () => keyOf('GEMINI_API_KEY', 'GOOGLE_AI_API_KEY', 'GOOGLE_GEMINI_API_KEY'),
    strong: () => process.env.GEMINI_MODEL || 'gemini-pro-latest',
    fast: () => process.env.GEMINI_FAST_MODEL || 'gemini-flash-latest',
  },
  {
    id: 'anthropic', name: 'Claude (Anthropic)', vision: true,
    key: () => keyOf('ANTHROPIC_API_KEY'),
    strong: () => process.env.ANTHROPIC_MODEL || 'claude-sonnet-4-5',
    fast: () => process.env.ANTHROPIC_FAST_MODEL || 'claude-haiku-4-5',
  },
  {
    id: 'openai', name: 'OpenAI GPT', vision: true, base: 'https://api.openai.com/v1',
    key: () => keyOf('OPENAI_API_KEY'),
    strong: () => process.env.OPENAI_MODEL || 'gpt-4o',
    fast: () => process.env.OPENAI_FAST_MODEL || 'gpt-4o-mini',
  },
  {
    id: 'xai', name: 'xAI Grok', vision: true, base: 'https://api.x.ai/v1',
    key: () => keyOf('XAI_API_KEY'),
    strong: () => process.env.XAI_MODEL || 'grok-4',
    fast: () => process.env.XAI_FAST_MODEL || 'grok-3-mini',
  },
  {
    id: 'deepseek', name: 'DeepSeek', vision: false, base: 'https://api.deepseek.com/v1',
    key: () => keyOf('DEEPSEEK_API_KEY'),
    strong: () => process.env.DEEPSEEK_MODEL || 'deepseek-reasoner',
    fast: () => process.env.DEEPSEEK_FAST_MODEL || 'deepseek-chat',
  },
  {
    id: 'openrouter', name: 'OpenRouter', vision: true, base: 'https://openrouter.ai/api/v1',
    key: () => keyOf('OPENROUTER_API_KEY'),
    strong: () => process.env.OPENROUTER_MODEL || 'google/gemini-2.5-pro',
    fast: () => process.env.OPENROUTER_FAST_MODEL || 'google/gemini-2.5-flash',
  },
  {
    id: 'mistral', name: 'Mistral AI', vision: true, base: 'https://api.mistral.ai/v1',
    key: () => keyOf('MISTRAL_API_KEY'),
    strong: () => process.env.MISTRAL_MODEL || 'mistral-large-latest',
    fast: () => process.env.MISTRAL_FAST_MODEL || 'mistral-medium-latest',
  },
  {
    id: 'nvidia', name: 'NVIDIA NIM', vision: false, base: 'https://integrate.api.nvidia.com/v1',
    key: () => keyOf('NVIDIA_API_KEY', 'NVAPI_KEY', 'NVIDIA_NIM_API_KEY'),
    strong: () => process.env.NVIDIA_MODEL || 'meta/llama-3.3-70b-instruct',
    fast: () => process.env.NVIDIA_FAST_MODEL || 'meta/llama-3.1-8b-instruct',
  },
  {
    id: 'groq', name: 'Groq (Llama)', vision: true, base: 'https://api.groq.com/openai/v1',
    key: () => keyOf('GROQ_API_KEY'),
    strong: () => process.env.GROQ_MODEL || 'llama-3.3-70b-versatile',
    fast: () => process.env.GROQ_FAST_MODEL || 'llama-3.3-70b-versatile',
    visionModel: () => process.env.GROQ_VISION_MODEL || 'llama-3.2-90b-vision-preview',
  },
  {
    // مجاني تماماً وبدون مفتاح أو بطاقة — خط أخير قبل الرجوع للمحرك المحلي
    id: 'pollinations', name: 'Pollinations (مجاني)', vision: false,
    key: () => 'free',
    strong: () => process.env.POLLINATIONS_MODEL || 'openai',
    fast: () => process.env.POLLINATIONS_FAST_MODEL || 'openai-fast',
  },
];

const STRONG_ORDER = ['gemini', 'anthropic', 'openai', 'xai', 'deepseek', 'openrouter', 'mistral', 'nvidia', 'groq', 'pollinations'];
const FAST_ORDER = ['gemini', 'groq', 'deepseek', 'openai', 'xai', 'anthropic', 'mistral', 'openrouter', 'nvidia', 'pollinations'];

export const providerStatus = () =>
  PROVIDERS.map((p) => ({
    id: p.id,
    name: p.name,
    configured: Boolean(p.key()),
    vision: Boolean(p.vision),
    strongModel: p.strong(),
    fastModel: p.fast(),
  }));

const orderFor = (mode) => {
  const ids = mode === 'fast' ? FAST_ORDER : STRONG_ORDER;
  return ids.map((id) => PROVIDERS.find((p) => p.id === id)).filter(Boolean);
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

function anthropicMessages(messages, image) {
  const out = [];
  for (const m of messages) {
    const role = m.role === 'assistant' ? 'assistant' : 'user';
    if (out.length && out[out.length - 1].role === role) out[out.length - 1].content += `\n${m.content}`;
    else out.push({ role, content: m.content });
  }
  if (out.length && out[0].role === 'assistant') out.shift();
  if (image && out.length) {
    const last = out[out.length - 1];
    last.content = [
      { type: 'text', text: String(last.content) },
      { type: 'image', source: { type: 'base64', media_type: image.mimeType, data: image.data } },
    ];
  }
  return out;
}

async function callGemini(provider, model, system, messages, image) {
  const contents = messages.map((m, idx) => {
    const parts = [{ text: m.content }];
    if (image && idx === messages.length - 1 && m.role !== 'assistant') {
      parts.push({ inlineData: { mimeType: image.mimeType, data: image.data } });
    }
    return { role: m.role === 'assistant' ? 'model' : 'user', parts };
  });
  const json = await fetchJson(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': provider.key() },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents,
        generationConfig: { temperature: 0.35, maxOutputTokens: 2048 },
      }),
    },
  );
  const parts = json?.candidates?.[0]?.content?.parts || [];
  return parts.map((p) => p?.text || '').join('').trim();
}

async function callAnthropic(provider, model, system, messages, image) {
  const json = await fetchJson('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': provider.key(),
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model,
      max_tokens: 2048,
      temperature: 0.35,
      system,
      messages: anthropicMessages(messages, image),
    }),
  });
  const blocks = Array.isArray(json?.content) ? json.content : [];
  return blocks.map((b) => (b?.type === 'text' ? b.text || '' : '')).join('').trim();
}

async function callOpenAICompatible(provider, model, system, messages, image) {
  const msgs = messages.map((m) => ({ role: m.role, content: m.content }));
  if (image && msgs.length) {
    const last = msgs[msgs.length - 1];
    last.content = [
      { type: 'text', text: String(last.content) },
      { type: 'image_url', image_url: { url: `data:${image.mimeType};base64,${image.data}` } },
    ];
  }
  const body = {
    model,
    max_tokens: 2048,
    messages: [{ role: 'system', content: system }, ...msgs],
  };
  if (!/reasoner|^o\d/i.test(model)) body.temperature = 0.35;
  const extraHeaders = provider.id === 'openrouter'
    ? { 'HTTP-Referer': 'https://ganaamarket.web.app', 'X-Title': 'Jannah Market Assistant' }
    : {};
  const json = await fetchJson(`${provider.base}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${provider.key()}`,
      ...extraHeaders,
    },
    body: JSON.stringify(body),
  });
  return String(json?.choices?.[0]?.message?.content || '').trim();
}

const GEMINI_STRONG_CHAIN = ['gemini-pro-latest', 'gemini-3.8-flash', 'gemini-flash-lite-latest', 'gemini-3.5-flash-lite', 'gemini-flash-latest'];
const GEMINI_FAST_CHAIN = ['gemini-flash-lite-latest', 'gemini-3.5-flash-lite', 'gemini-flash-latest', 'gemini-3.8-flash'];

async function callGeminiWithFallback(provider, mode, system, messages, image) {
  const primary = mode === 'fast' ? provider.fast() : provider.strong();
  const chain = [...new Set([primary, ...(mode === 'fast' ? GEMINI_FAST_CHAIN : GEMINI_STRONG_CHAIN)])];
  let lastError = null;
  for (const model of chain) {
    try {
      const text = await callGemini(provider, model, system, messages, image);
      if (text) return { text, model };
      lastError = new Error('empty');
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError || new Error('gemini all models failed');
}


async function callPollinations(provider, model, system, messages) {
  if (!messages.length) throw new Error('pollinations: no messages');
  const transcript = messages
    .map((m) => `${m.role === 'assistant' ? 'مساعد' : 'مستخدم'}: ${String(m.content).slice(0, 3000)}`)
    .join('\n');
  const prompt = `${system}\n\n${transcript}\n\nرد المساعد (بصيغة المؤنث إن كان الحديث عن جنة):`.slice(0, 6000);
  const url = `https://text.pollinations.ai/${encodeURIComponent(prompt)}?model=${encodeURIComponent(model || 'openai')}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal, headers: { Accept: 'text/plain' } });
    const text = (await res.text()).trim();
    if (!res.ok) throw new Error(`pollinations HTTP ${res.status}`);
    if (!text || text.startsWith('{')) throw new Error('pollinations empty/limited');
    return text.slice(0, 8000);
  } finally {
    clearTimeout(timer);
  }
}

async function callProvider(provider, mode, system, messages, image) {
  let model = mode === 'fast' ? provider.fast() : provider.strong();
  if (provider.id === 'gemini') return callGeminiWithFallback(provider, mode, system, messages, image);
  if (provider.id === 'anthropic') return { text: await callAnthropic(provider, model, system, messages, image), model };
  if (provider.id === 'pollinations') {
    if (image) throw new Error('pollinations text-only');
    return { text: await callPollinations(provider, model, system, messages), model };
  }
  if (image && provider.visionModel) model = provider.visionModel();
  return { text: await callOpenAICompatible(provider, model, system, messages, image), model };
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

const sanitizeImage = (raw) => {
  if (!raw) return null;
  const mimeType = String(raw.mimeType || '');
  const data = typeof raw.data === 'string' ? raw.data : '';
  const okMime = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(mimeType);
  if (!okMime || !data || data.length > MAX_IMAGE_CHARS || !/^[A-Za-z0-9+/=]+$/.test(data)) return 'invalid';
  return { data, mimeType };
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
    const image = sanitizeImage(body?.image);
    if (image === 'invalid') return res.status(400).json({ error: 'invalid_image' });
    const mode = body?.mode === 'fast' ? 'fast' : 'strong';

    let contextText = '';
    if (body?.context && typeof body.context === 'object') {
      try { contextText = JSON.stringify(body.context).slice(0, MAX_CONTEXT_CHARS); } catch { contextText = ''; }
    }
    const system = contextText
      ? `${SYSTEM_PROMPT}\n\nسياق بيانات المتجر الحالي (JSON):\n${contextText}`
      : SYSTEM_PROMPT;

    let chain = orderFor(mode).filter((p) => p.key() && (!image || p.vision));
    if (body?.provider) {
      const preferred = PROVIDERS.find((p) => p.id === body.provider && p.key() && (!image || p.vision));
      if (preferred) chain = [preferred, ...chain.filter((p) => p.id !== preferred.id)];
    }
    if (!chain.length) {
      return res.status(503).json({
        error: 'no_provider_configured',
        message: image
          ? 'لا يوجد نموذج بصري سحابي مفعّل بعد — أضف مفتاح Gemini أو OpenAI أو Claude في إعدادات Vercel لتحليل الصور.'
          : 'لم يتم إعداد أي نموذج سحابي بعد — أضف مفتاح API (مثل Gemini أو DeepSeek) في إعدادات Vercel.',
        providers: providerStatus(),
      });
    }

    const tried = [];
    for (const provider of chain) {
      const started = Date.now();
      try {
        const { text, model } = await callProvider(provider, mode, system, messages, image);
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
