import { useEffect, useMemo, useRef, useState } from 'react';
import { answerLocal, buildContext, proactiveInsights, DEFAULT_SUGGESTIONS, matchProductByName, normalizeArabic, parseCloudActions } from '../lib/assistant.js';
import { polishForSpeech, chunkForSpeech, pitchForChunk, speakChunksNeural, stopNeuralSpeech, pickArabicDeviceVoice, listArabicDeviceVoices, ensureVoicesReady, getTtsEngine, setTtsEngine, TTS_ENGINES, providerLabel } from '../lib/speech.js';
import { SYNC_API_URL } from '../lib/sync.js';
import { uid, money, num, todayStr, download } from '../lib/utils.js';
import { createChatSnapshot } from '../lib/backup.js';
import { smartIcon } from '../lib/smart.js';

const HISTORY_KEY = 'jannah-market-assistant-v1';
const MODE_KEY = 'jannah-market-assistant-mode';
const MODES = [
  { id: 'auto', label: '⚡ تلقائي ذكي' },
  { id: 'strong', label: '☁️ الأقوى سحابياً' },
  { id: 'fast', label: '🚀 سريع سحابياً' },
  { id: 'local', label: '📱 محلي فقط' },
];

const WELCOME = {
  role: 'assistant',
  source: '📱 محلي فوري',
  content: '👋 أهلاً بيك! أنا «جنة»، مستشارتك الذكية 👩‍💼\nاسألني عن المبيعات والمخزون والخزنة — أو اطلب أي إجراء وسأنفّذه بعد موافقتك. كلّمني كتابةً أو صوتاً 🎧',
};

const OLD_WELCOME_CONTENT = '👋 أهلاً بيك! أنا «جنة»، مستشارتك الذكية في جنة ماركت 👩‍💼\nجنبك في كل حاجة تخص المحل: مبيعات وأرباح ومخزون وصلاحية وآجل وموردين وخزنة. كلّمني بصوتك أو بالكتابة، ولو قلت لي «ضيف عميل كذا» أو «سجّل مصروف كذا» أو «زوّد مخزون كذا» هنفّذ لك على طول بعد ما توافق.\nجرّب تقول: «كم مبيعات النهارده؟» أو «حلّلي وضع المحل» 🎧';
// ترحيل 2.55: استبدال نص الترحيب القديم الطويل بالنص المختصر داخل المحادثات المحفوظة تلقائياً عند التحميل
const migrateWelcome = (msgs) => (Array.isArray(msgs) ? msgs.map((m) => (m && m.content === OLD_WELCOME_CONTENT ? { ...m, content: WELCOME.content } : m)) : msgs);

const CHATS_KEY = 'jannah-market-chats-v1';
const CHATS_BACKUP_KEY = 'jannah-market-chats-backup-v1';

const welcomeChat = () => ({
  id: 'chat-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
  title: 'محادثة جديدة', createdAt: Date.now(), updatedAt: Date.now(), pinned: false, messages: [WELCOME],
});

const loadBook = () => {
  try {
    const raw = localStorage.getItem(CHATS_KEY);
    if (raw) {
      const b = JSON.parse(raw);
      if (b && Array.isArray(b.conversations) && b.conversations.length) {
        const activeId = b.conversations.some((c) => c.id === b.activeId) ? b.activeId : b.conversations[0].id;
        b.conversations.forEach((c) => { c.messages = migrateWelcome(c.messages); });
        return { conversations: b.conversations, activeId };
      }
    }
  } catch { }
  // ترحيل آمن: كل الرسائل القديمة تصبح محادثة كاملة — لا تُفقد أي رسالة أبداً
  let msgs = [];
  try {
    const h = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
    if (Array.isArray(h)) msgs = h.filter((m) => m && typeof m.content === 'string' && m.content);
  } catch { }
  if (!msgs.length) {
    const conv = welcomeChat();
    return { conversations: [conv], activeId: conv.id };
  }
  const firstUser = msgs.find((m) => m.role === 'user');
  const conv = {
    id: 'chat-' + Date.now().toString(36),
    title: firstUser ? String(firstUser.content).slice(0, 42) : 'محادثة سابقة',
    createdAt: Date.now(), updatedAt: Date.now(), pinned: false, messages: migrateWelcome(msgs),
  };
  return { conversations: [conv], activeId: conv.id };
};

const saveBook = (book) => {
  try {
    localStorage.setItem(CHATS_KEY, JSON.stringify(book));
  } catch {
    try { localStorage.setItem(CHATS_BACKUP_KEY, JSON.stringify(book)); } catch { }
    // عند امتلاء المساحة: قلّص رسائل المحادثات الأقدم فقط (لا حذف محادثات) وأعد المحاولة
    try {
      const trimmed = { ...book, conversations: book.conversations.map((c) => ({ ...c, messages: (c.messages || []).slice(-150) })) };
      localStorage.setItem(CHATS_KEY, JSON.stringify(trimmed));
    } catch { }
  }
  try { createChatSnapshot(book, 'تلقائي عند التحديث'); } catch { }
};

const loadHistory = () => {
  try {
    const h = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
    return Array.isArray(h) ? h.filter((m) => m && typeof m.content === 'string' && m.content) : [];
  } catch { return []; }
};


export default function Assistant({ db, mutate, notify, go, open, onOpenChange, askPreset }) {
  const [book, setBook] = useState(loadBook);
  const activeChat = book.conversations.find((c) => c.id === book.activeId) || book.conversations[0];
  const messages = activeChat?.messages || [WELCOME];
  const [showChats, setShowChats] = useState(false);
  const [showModes, setShowModes] = useState(false);
  const [chatQuery, setChatQuery] = useState('');
  const [renamingId, setRenamingId] = useState(null);
  const [renameText, setRenameText] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceLoop, setVoiceLoop] = useState(false);
  const [speechRate, setSpeechRate] = useState(() => { try { return Number(localStorage.getItem('jannah-market-speech-rate-v1')) || 1.08; } catch { return 1.08; } });
  const speechRateRef = useRef(1.08);
  speechRateRef.current = speechRate;
  const [engineNow, setEngineNow] = useState(null);
  const [enginePref, setEnginePref] = useState(() => getTtsEngine());
  const [showVoiceCfg, setShowVoiceCfg] = useState(false);
  const [deviceVoices, setDeviceVoices] = useState(() => listArabicDeviceVoices());
  const [deviceVoiceURI, setDeviceVoiceURI] = useState(() => { try { return localStorage.getItem('jannah-device-voice-uri') || ''; } catch { return ''; } });
  const deviceVoiceURIRef = useRef('');
  deviceVoiceURIRef.current = deviceVoiceURI;
  useEffect(() => {
    const refresh = () => setDeviceVoices(listArabicDeviceVoices());
    try { window.speechSynthesis?.addEventListener?.('voiceschanged', refresh); } catch { }
    return () => { try { window.speechSynthesis?.removeEventListener?.('voiceschanged', refresh); } catch { } };
  }, []);
  useEffect(() => { if (showVoiceCfg) setDeviceVoices(listArabicDeviceVoices()); }, [showVoiceCfg]);
  const cycleSpeechRate = () => {
    const opts = [1.0, 1.08, 1.18];
    const idx = opts.findIndex((r) => Math.abs(r - speechRateRef.current) < 0.01);
    const next = opts[(idx + 1) % opts.length];
    setSpeechRate(next);
    try { localStorage.setItem('jannah-market-speech-rate-v1', String(next)); } catch { }
    notify(`سرعة صوت جنة بقت: ${next === 1 ? 'عادية' : next === 1.08 ? 'سريعة طبيعية' : 'أسرع'}`);
  };
  const [speakingId, setSpeakingId] = useState(null);
  const [doneActions, setDoneActions] = useState(() => new Set());
  const [mode, setMode] = useState(() => {
    try { return localStorage.getItem(MODE_KEY) || 'auto'; } catch { return 'auto'; }
  });
  const [cloudInfo, setCloudInfo] = useState(null);
  const [suggestions, setSuggestions] = useState(DEFAULT_SUGGESTIONS);
  const insights = useMemo(() => (open ? proactiveInsights(db) : []), [open, db]);
  const [imageDraft, setImageDraft] = useState(null);

  const dbRef = useRef(db);
  dbRef.current = db;
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const lastIntentRef = useRef('');
  const endRef = useRef(null);
  const inputRef = useRef(null);
  const recognitionRef = useRef(null);
  const fileRef = useRef(null);
  const voiceLoopRef = useRef(false);
  const busyRef = useRef(false);
  const speakTokenRef = useRef(0);

  useEffect(() => { saveBook(book); }, [book]);

  useEffect(() => {
    try { localStorage.setItem(MODE_KEY, mode); } catch { }
  }, [mode]);

  useEffect(() => {
    let alive = true;
    fetch(`${SYNC_API_URL}/api/assistant`, { headers: { Accept: 'application/json' } })
      .then((r) => r.json())
      .then((j) => {
        if (!alive) return;
        const providers = Array.isArray(j?.providers) ? j.providers : [];
        setCloudInfo({ any: providers.some((p) => p.configured), providers });
      })
      .catch(() => { if (alive) setCloudInfo({ any: false, providers: [] }); });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!('speechSynthesis' in window)) return undefined;
    try { window.speechSynthesis.getVoices(); } catch { }
    const warm = () => { try { window.speechSynthesis.getVoices(); } catch { } };
    try { window.speechSynthesis.addEventListener?.('voiceschanged', warm); } catch { }
    return () => { try { window.speechSynthesis.removeEventListener?.('voiceschanged', warm); } catch { } };
  }, []);

  useEffect(() => {
    if (open) {
      const t = setTimeout(() => inputRef.current?.focus(), 120);
      const onKey = (e) => { if (e.key === 'Escape') onOpenChange(false); };
      window.addEventListener('keydown', onKey);
      return () => { clearTimeout(t); window.removeEventListener('keydown', onKey); };
    }
    return undefined;
  }, [open, onOpenChange]);

  useEffect(() => {
    if (open) endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, busy, open]);

  useEffect(() => { if (!open) stopVoiceLoop(); }, [open]);

  const append = (m) => setBook((prev) => ({
    ...prev,
    conversations: prev.conversations.map((c) => {
      if (c.id !== prev.activeId) return c;
      const title = (!c.title || c.title === 'محادثة جديدة') && m.role === 'user' ? String(m.content).slice(0, 42) : c.title;
      return { ...c, messages: [...(c.messages || []), m].slice(-500), updatedAt: Date.now(), title };
    }),
  }));

  const replaceProvisional = (finalMsg) => setBook((prev) => ({
    ...prev,
    conversations: prev.conversations.map((c) => {
      if (c.id !== prev.activeId) return c;
      const msgs = [...(c.messages || [])];
      for (let i = msgs.length - 1; i >= 0; i--) {
        if (msgs[i]?.provisional) { msgs[i] = finalMsg; break; }
      }
      return { ...c, messages: msgs, updatedAt: Date.now() };
    }),
  }));
  const sortedChats = [...book.conversations].sort((a, b) => (Number(Boolean(b.pinned)) - Number(Boolean(a.pinned))) || (Number(b.updatedAt || 0) - Number(a.updatedAt || 0)));
  const switchChat = (id) => { setBook((prev) => ({ ...prev, activeId: id })); setShowChats(false); setDoneActions(new Set()); lastIntentRef.current = ''; };
  const newChat = () => {
    const conv = welcomeChat();
    setBook((prev) => ({ conversations: [conv, ...prev.conversations], activeId: conv.id }));
    setShowChats(false);
    setDoneActions(new Set());
    lastIntentRef.current = '';
  };
  const deleteChat = (id) => {
    setBook((prev) => {
      let convs = prev.conversations.filter((c) => c.id !== id);
      if (!convs.length) convs = [welcomeChat()];
      const activeId = convs.some((c) => c.id === prev.activeId) ? prev.activeId : convs[0].id;
      return { conversations: convs, activeId };
    });
    setConfirmDeleteId(null);
    notify('تم حذف المحادثة');
  };
  const togglePinChat = (id) => setBook((prev) => ({ ...prev, conversations: prev.conversations.map((c) => (c.id === id ? { ...c, pinned: !c.pinned } : c)) }));
  const saveRenameChat = (id) => {
    const t = renameText.trim();
    if (t) setBook((prev) => ({ ...prev, conversations: prev.conversations.map((c) => (c.id === id ? { ...c, title: t.slice(0, 60) } : c)) }));
    setRenamingId(null);
  };
  const exportChat = (conv) => { download(`jannah-chat-${conv.id}.json`, JSON.stringify(conv, null, 2), 'application/json'); };
  const exportAllChats = () => { download(`jannah-all-chats-${todayStr()}.json`, JSON.stringify(book, null, 2), 'application/json'); notify('تم تصدير كل محادثات جنة 📦 احفظ الملف في مكان آمن'); };

  const askCloud = async (text, imageObj) => {
    const history = messagesRef.current.slice(-10)
      .filter((m) => m.role === 'user' || m.role === 'assistant')
      .map((m) => ({ role: m.role, content: m.content }));
    if (!history.length || history[history.length - 1].role !== 'user' || history[history.length - 1].content !== text) {
      history.push({ role: 'user', content: text });
    }
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), imageObj ? 40000 : 16000);
    try {
      const res = await fetch(`${SYNC_API_URL}/api/assistant`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        signal: ctl.signal,
        body: JSON.stringify({
          messages: history,
          context: buildContext(dbRef.current, mode === 'fast' ? { lite: true } : {}),
          mode: mode === 'fast' ? 'fast' : 'strong',
          ...(imageObj ? { image: { data: imageObj.base64, mimeType: imageObj.mimeType } } : {}),
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.text) throw new Error('cloud unavailable');
      return { text: json.text, source: `☁️ ${json.providerName || json.provider} · ${json.model}` };
    } finally {
      clearTimeout(timer);
    }
  };

  const send = async (rawText) => {
    const text = String(rawText ?? input).trim();
    const hasImage = Boolean(imageDraft);
    const finalText = text || (hasImage ? 'استخرج بيانات هذه الصورة (فاتورة أو صنف) واشرحها لي مع اقتراحات عملية للمتجر.' : '');
    if (!finalText || busy) return;
    append({ role: 'user', content: finalText, image: hasImage ? imageDraft.dataUrl : undefined });
    setInput('');
    setBusy(true);
    busyRef.current = true;
    const img = hasImage ? imageDraft : null;
    setImageDraft(null);
    const local = answerLocal(dbRef.current, finalText, { lastIntent: lastIntentRef.current });
    try {
      const tryCloud = async () => {
        if (!cloudInfo?.any) return null;
        const c = await askCloud(finalText, img || undefined);
        if (!c?.text) return null;
        const parsed = parseCloudActions(c.text);
        return { role: 'assistant', content: parsed.cleanText, source: c.source, actions: parsed.actions.length ? parsed.actions : undefined };
      };
      let assistantMsg = null;
      let provisionalShown = false;
      if (img) {
        if (mode !== 'local') {
          try { assistantMsg = await tryCloud(); } catch { assistantMsg = null; }
        }
        if (!assistantMsg) {
          assistantMsg = {
            role: 'assistant',
            source: '📷 صورة',
            content: '📷 وصلتني الصورة، لكن تحليل الصور يحتاج نموذجاً سحابياً بصرياً مفعّلاً (Gemini أو GPT-4o أو Claude أو Grok...). فعّل مفتاحاً من «الإعدادات ← جنة — المساعد الذكي» (خطوة مجانية واحدة) ثم أعد إرسال الصورة وهستخرج بياناتها وأقترح إجراءات تنفيذ فورية.',
          };
        }
      } else {
        const wantCloud = mode === 'strong' || mode === 'fast' || (mode === 'auto' && (local.needsCloud || !local.confident));
        if (wantCloud) {
          append({ role: 'assistant', content: local.text, source: '📱 رد محلي فوري — جارٍ التحقق من السحابة…', actions: local.actions, provisional: true });
          provisionalShown = true;
          try { assistantMsg = await tryCloud(); } catch { assistantMsg = null; }
        }
        if (!assistantMsg) {
          assistantMsg = {
            role: 'assistant',
            content: local.text,
            source: mode === 'local' ? '📱 محلي — بدون إنترنت' : '📱 محلي فوري',
            actions: local.actions,
          };
          lastIntentRef.current = local.intent;
          if (local.suggestions?.length) setSuggestions(local.suggestions);
        }
      }
      if (assistantMsg.source && assistantMsg.source.startsWith('☁️')) lastIntentRef.current = 'cloud';
      if (provisionalShown) replaceProvisional(assistantMsg); else append(assistantMsg);
      if (voiceLoopRef.current) {
        speakText(assistantMsg.content, { onDone: () => maybeStartListening() });
      }
    } finally {
      setBusy(false);
      busyRef.current = false;
    }
  };

  const executeAction = (action, key) => {
    if (action.type === 'navigate') {
      go(action.view);
      onOpenChange(false);
      return;
    }
    if (action.type === 'addProduct') {
      const pl = action.payload;
      if (pl.barcode && dbRef.current.products.some((x) => x.barcode === String(pl.barcode))) {
        const existing = dbRef.current.products.find((x) => x.barcode === String(pl.barcode));
        notify(`الباركود ${pl.barcode} مسجل لصنف «${existing?.name || ''}» بالفعل — لم تتم الإضافة منعاً للتكرار`, 'err');
        return;
      }
      let createdCategory = '';
      mutate((d) => {
        let categoryId = pl.categoryId || '';
        if (!categoryId && pl.category) {
          const want = normalizeArabic(pl.category);
          let cat = d.categories.find((c) => { const cn = normalizeArabic(c.name); return cn && (cn === want || cn.includes(want) || want.includes(cn)); });
          if (!cat) {
            cat = { id: uid('cat'), name: String(pl.category).trim(), icon: smartIcon(String(pl.category)), color: '#0b6b3a', code: '' };
            d.categories.push(cat);
            createdCategory = cat.name;
          }
          categoryId = cat.id;
        }
        let supplierId = '';
        if (pl.supplierName) {
          const sn = normalizeArabic(pl.supplierName);
          const sup = d.suppliers.find((x) => { const n = normalizeArabic(x.name); return n && (n === sn || n.includes(sn) || sn.includes(n)); });
          if (sup) supplierId = sup.id;
        }
        const p = {
          id: uid('p'), name: pl.name, barcode: pl.barcode ? String(pl.barcode) : String(Date.now()).slice(-8), sku: pl.sku || '',
          categoryId, brand: pl.brand || '',
          unit: pl.unit || 'قطعة', cost: pl.cost || 0, price: pl.price || 0, wholesale: pl.wholesale || 0,
          stock: pl.stock || 0, minStock: Number.isFinite(Number(pl.minStock)) ? Number(pl.minStock) : 5, expiry: pl.expiry || '', supplierId, icon: pl.icon || smartIcon(pl.name), active: true,
        };
        d.products.push(p);
        if (pl.stock > 0) {
          d.movements.push({ id: uid('mov'), date: new Date().toISOString(), productId: p.id, productName: pl.name, type: 'IN', qty: pl.stock, reason: 'إضافة الصنف عبر المساعد الذكي', balanceAfter: pl.stock });
        }
      });
      setDoneActions((st) => new Set(st).add(key));
      append({ role: 'assistant', source: '📱 محلي فوري', content: `✅ تمت إضافة الصنف «${pl.name}» بسعر ${money(pl.price)}${pl.cost ? ` وتكلفة ${money(pl.cost)}` : ''} وكمية ${num(pl.stock, 0)}${createdCategory ? ` — وعملت لك تصنيف «${createdCategory}» جديد تلقائياً` : ''}. هتلاقيه فوراً في شاشة الأصناف والكاشير، وتقدر تعدّل أي تفاصيل من هناك.` });
      return;
    }
    if (action.type === 'addExpense') {
      const pl = action.payload;
      mutate((d) => { d.expenses.push({ ...pl, id: uid('exp') }); });
      setDoneActions((s) => new Set(s).add(key));
      append({ role: 'assistant', source: '📱 محلي فوري', content: `✅ اتسجّل المصروف «${pl.title}» بمبلغ ${money(pl.amount)} (تصنيف: ${pl.category}) وانخصم من الخزنة. راجِعه في أي وقت من شاشة الخزنة والمصروفات.` });
      return;
    }
    if (action.type === 'adjustStock') {
      const pl = action.payload;
      let result = '';
      mutate((d) => {
        const p = (pl.productId ? d.products.find((x) => x.id === pl.productId) : null) || matchProductByName(d.products, pl.productName);
        if (!p) return;
        const before = Number(p.stock) || 0;
        const after = pl.mode === 'set' ? Math.max(0, Number(pl.setTo) || 0) : Math.max(0, before + (Number(pl.delta) || 0));
        p.stock = after;
        d.movements.push({ id: uid('mov'), date: new Date().toISOString(), productId: p.id, productName: p.name, type: 'ADJUST', qty: Math.round((after - before) * 100) / 100, reason: 'تعديل المخزون عبر المساعد الذكي', balanceAfter: after });
        result = `✅ مخزون «${p.name}» بقى ${num(after, 1)} ${p.unit || 'قطعة'} (كان ${num(before, 1)}).`;
      });
      if (result) {
        setDoneActions((s) => new Set(s).add(key));
        append({ role: 'assistant', source: '📱 محلي فوري', content: result });
      } else {
        notify('الصنف لم يعد موجوداً — حدّث البيانات وحاول مجدداً', 'err');
      }
    }
    if (action.type === 'addCategory') {
      const pl = action.payload;
      const dup = dbRef.current.categories.find((c) => normalizeArabic(c.name) === normalizeArabic(pl.name));
      if (dup) { notify(`التصنيف «${dup.name}» موجود بالفعل`, 'err'); return; }
      mutate((d) => { d.categories.push({ id: uid('cat'), name: pl.name, icon: pl.icon || smartIcon(pl.name), color: '#0b6b3a', code: pl.code || '' }); });
      setDoneActions((st) => new Set(st).add(key));
      append({ role: 'assistant', source: '📱 محلي فوري', content: `✅ تمت إضافة التصنيف «${pl.name}»${pl.code ? ` بكود ${pl.code}` : ''} — هتلاقيه في «الأصناف والتصنيفات» وتقدر تنسب له أصناف من هناك.` });
      return;
    }
    if (action.type === 'addCustomer' || action.type === 'addSupplier') {
      const pl = action.payload;
      const isSup = action.type === 'addSupplier';
      const list = isSup ? dbRef.current.suppliers : dbRef.current.customers;
      const digits = String(pl.phone || '').replace(/\D/g, '');
      const dup = digits.length >= 8 ? list.find((x) => String(x.phone || '').replace(/\D/g, '') === digits) : null;
      if (dup) { notify(`${isSup ? 'المورد' : 'العميل'} «${dup.name}» موجود بالفعل بنفس الرقم`, 'err'); return; }
      mutate((d) => {
        if (isSup) d.suppliers.push({ id: uid('sup'), name: pl.name, company: pl.company || '', phone: pl.phone || '', email: pl.email || '', address: pl.address || '', balance: pl.balance || 0, active: true });
        else d.customers.push({ id: uid('cus'), name: pl.name, phone: pl.phone || '', address: pl.address || '', balance: pl.balance || 0, creditLimit: pl.creditLimit || 0, points: 0, lifetime: 0, lastPurchase: '', active: true });
      });
      setDoneActions((st) => new Set(st).add(key));
      append({ role: 'assistant', source: '📱 محلي فوري', content: `✅ تمت إضافة ${isSup ? 'المورد' : 'العميل'} «${pl.name}»${pl.phone ? ` برقم ${pl.phone}` : ''}${pl.balance ? ` ورصيد ${money(pl.balance)}` : ''} — هتلاقيه في شاشة العملاء والموردين.` });
      return;
    }
    if (action.type === 'addEmployee') {
      const pl = action.payload;
      mutate((d) => {
        d.employees.push({ id: uid('emp'), name: pl.name, phone: pl.phone || '', salary: pl.salary || 0, role: pl.role || 'بائع', shift: pl.shift || 'صباحي', hireDate: todayStr(), pin: '', active: true });
      });
      setDoneActions((st) => new Set(st).add(key));
      append({ role: 'assistant', source: '📱 محلي فوري', content: `✅ تمت إضافة الموظف «${pl.name}»${pl.role ? ` (${pl.role})` : ''}${pl.salary ? ` براتب ${money(pl.salary)}` : ''} — هتلاقيه في شاشة الموظفين والورديات.` });
      return;
    }
    if (action.type === 'updateProduct') {
      const pl = action.payload;
      let result = '';
      mutate((d) => {
        const p = (pl.productId ? d.products.find((x) => x.id === pl.productId) : null) || matchProductByName(d.products, pl.productName);
        if (!p) return;
        const changes = [];
        if (pl.price != null) { p.price = pl.price; changes.push(`سعر البيع بقى ${money(pl.price)}`); }
        if (pl.cost != null) { p.cost = pl.cost; changes.push(`سعر الشراء بقى ${money(pl.cost)}`); }
        if (pl.wholesale != null) { p.wholesale = pl.wholesale; changes.push(`سعر الجملة بقى ${money(pl.wholesale)}`); }
        if (pl.minStock != null) { p.minStock = pl.minStock; changes.push(`حد إعادة الطلب بقى ${num(pl.minStock, 0)}`); }
        if (changes.length) result = `✅ حدّثت «${p.name}»: ${changes.join(' · ')}.`;
      });
      if (result) {
        setDoneActions((st) => new Set(st).add(key));
        append({ role: 'assistant', source: '📱 محلي فوري', content: result });
      } else {
        notify('الصنف مش موجود أو مفيش تعديل صالح — حدّث البيانات وحاول تاني', 'err');
      }
      return;
    }
    if (action.type === 'recordPayment') {
      const pl = action.payload;
      const isSup = pl.partyType === 'supplier';
      let result = '';
      mutate((d) => {
        const list = isSup ? d.suppliers : d.customers;
        const want = normalizeArabic(pl.partyName);
        const party = list.find((x) => normalizeArabic(x.name) === want) || list.find((x) => { const n = normalizeArabic(x.name); return n && (n.includes(want) || want.includes(n)); });
        if (!party) return;
        let amt = Math.min(Number(pl.amount) || 0, Math.max(0, Number(party.balance) || 0));
        if (amt <= 0) { result = 'NO_BALANCE'; return; }
        amt = Math.round(amt * 100) / 100;
        if (isSup) {
          let left = amt;
          const pos = d.purchases.filter((po) => po.supplierId === party.id && po.status === 'مستلم' && po.paid < po.total).sort((a, b) => String(a.date).localeCompare(String(b.date)));
          for (const po of pos) { const due = po.total - po.paid; const part = Math.min(due, left); po.paid = Math.round((po.paid + part) * 100) / 100; left = Math.round((left - part) * 100) / 100; if (left <= 0) break; }
          party.balance = Math.max(0, Math.round(((Number(party.balance) || 0) - amt) * 100) / 100);
          d.cashPayments.push({ id: uid('pay'), date: new Date().toISOString(), partyType: 'supplier', partyId: party.id, amount: amt, method: 'من الخزنة', notes: 'سداد مورد عبر جنة' });
          result = `✅ اتسدّد للمورد «${party.name}» مبلغ ${money(amt)} من الخزنة${amt < Number(pl.amount) ? ` (المستحق كان ${money(pl.amount)} فدفعنا المتاح بس)` : ''} — المتبقي له دلوقتي ${money(party.balance)}.`;
        } else {
          party.balance = Math.max(0, Math.round(((Number(party.balance) || 0) - amt) * 100) / 100);
          d.cashPayments.push({ id: uid('pay'), date: new Date().toISOString(), partyType: 'customer', partyId: party.id, amount: amt, method: 'نقدي بالخزنة', notes: 'سداد آجل عبر جنة' });
          result = `✅ اتسجّل دفع العميل «${party.name}» بمبلغ ${money(amt)} في الخزنة${amt < Number(pl.amount) ? ` (المستحق كان ${money(pl.amount)} فسجّلنا المتاح بس)` : ''} — المتبقي عليه دلوقتي ${money(party.balance)}.`;
        }
      });
      if (result === 'NO_BALANCE') {
        notify('مفيش رصيد مستحق لهذا الطرف حالياً', 'err');
      } else if (result) {
        setDoneActions((st) => new Set(st).add(key));
        append({ role: 'assistant', source: '📱 محلي فوري', content: result });
      } else {
        notify('الطرف مش موجود — حدّث البيانات وحاول تاني', 'err');
      }
      return;
    }
    if (action.type === 'setAttendance') {
      const pl = action.payload;
      let result = '';
      mutate((d) => {
        const want = normalizeArabic(pl.employeeName);
        const emp = d.employees.find((e) => normalizeArabic(e.name) === want) || d.employees.find((e) => { const n = normalizeArabic(e.name); return n && (n.includes(want) || want.includes(n)); });
        if (!emp) return;
        const today = todayStr();
        d.attendance = d.attendance || {};
        d.attendance[today] = { ...(d.attendance[today] || {}), [emp.id]: pl.status };
        result = `✅ اتسجّل «${emp.name}» ${pl.status} النهارده.`;
      });
      if (result) {
        setDoneActions((st) => new Set(st).add(key));
        append({ role: 'assistant', source: '📱 محلي فوري', content: result });
      } else {
        notify('الموظف مش موجود — حدّث البيانات وحاول تاني', 'err');
      }
      return;
    }
  };

  const processImageFile = async (file) => {
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      notify('الصورة كبيرة جداً — اختر صورة أصغر من ٨ ميجابايت', 'err');
      return;
    }
    try {
      const url = URL.createObjectURL(file);
      const img = await new Promise((resolve, reject) => {
        const i = new Image();
        i.onload = () => resolve(i);
        i.onerror = reject;
        i.src = url;
      });
      const maxDim = 1024;
      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
      canvas.height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
      setImageDraft({ dataUrl, base64: dataUrl.split(',')[1] || '', mimeType: 'image/jpeg' });
    } catch {
      notify('تعذّر قراءة الصورة — جرّب صورة أخرى', 'err');
    }
  };

  const canListen = typeof window !== 'undefined' && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);

  const startListening = () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return false;
    const rec = new SR();
    rec.lang = 'ar-EG';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (e) => {
      try {
        const t = e.results[0][0].transcript;
        setListening(false);
        if (t) void send(t);
      } catch { setListening(false); }
    };
    rec.onerror = (e) => {
      setListening(false);
      if (voiceLoopRef.current && (e?.error === 'no-speech' || e?.error === 'aborted')) {
        setTimeout(() => maybeStartListening(), 700);
      } else if (voiceLoopRef.current) {
        stopVoiceLoop();
        notify('توقفت المحادثة الصوتية (خطأ في الميكروفون/الإذن) — تحقق من إذن الميكروفون وحاول مجدداً', 'err');
      } else {
        notify('تعذّر الإملاء الصوتي — حاول تاني أو اكتب السؤال', 'err');
      }
    };
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    try { rec.start(); return true; } catch { setListening(false); return false; }
  };

  const maybeStartListening = () => {
    if (!voiceLoopRef.current) return;
    if (busyRef.current) { setTimeout(() => maybeStartListening(), 400); return; }
    startListening();
  };

  const stopVoiceLoop = () => {
    speakTokenRef.current += 1;
    voiceLoopRef.current = false;
    setVoiceLoop(false);
    try { recognitionRef.current?.stop(); } catch { }
    try { window.speechSynthesis?.cancel(); } catch { }
    stopNeuralSpeech();
    setListening(false);
    setSpeakingId(null);
  };

  const toggleVoiceLoop = () => {
    if (voiceLoopRef.current) { stopVoiceLoop(); return; }
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      notify('المحادثة الصوتية المباشرة تحتاج متصفحاً يدعم الإملاء الصوتي (Chrome أو Edge) — على الموبايل استخدم كروم', 'err');
      return;
    }
    voiceLoopRef.current = true;
    setVoiceLoop(true);
    notify('🎧 المحادثة الصوتية المباشرة شغالة — اتكلم، وجنة هترد بصوتها وتكمل معاك. للإيقاف اضغط ⏹');
    if (!speakText('أهلاً وسهلاً بيك. أنا جنة، مستشارتك الذكية في جنة ماركت. اتفضّل اتكلم، أنا جاهزة أسمعك وهنمشي خطوة بخطوة سوا.', { onDone: () => maybeStartListening() })) {
      startListening();
    }
  };

  const presetSeenRef = useRef(0);
  useEffect(() => {
    if (askPreset && askPreset.nonce && askPreset.nonce !== presetSeenRef.current && open) {
      presetSeenRef.current = askPreset.nonce;
      void send(askPreset.text);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [askPreset, open]);

  const toggleListen = () => {
    if (listening) {
      try { recognitionRef.current?.stop(); } catch { }
      return;
    }
    if (!startListening()) notify('الإملاء الصوتي غير متاح في هذا المتصفح — اكتب سؤالك', 'err');
  };

  const speakText = (content, { onDone, id, voice } = {}) => {
    const clean = polishForSpeech(content);
    if (!clean) { onDone?.(); return false; }
    const token = ++speakTokenRef.current;
    // دفعات قصيرة (١٨٠ حرفاً) تناسب كل المحركات — والمحرك الأسرع يبدأ فوراً بلا انتظار عقيم ولا سقوط للصوت الروبوتي
    const chunks = chunkForSpeech(clean, 180);
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      if (speakTokenRef.current === token) setSpeakingId(null);
      onDone?.();
    };
    const speakDeviceFrom = (start) => {
      if (speakTokenRef.current === token) setEngineNow('device');
      const speakPart = (i) => {
        if (speakTokenRef.current !== token) return;
        if (i >= chunks.length) { finish(); return; }
        if (!('speechSynthesis' in window)) { finish(); return; }
        const u = new SpeechSynthesisUtterance(chunks[i]);
        u.lang = 'ar-EG';
        u.rate = speechRateRef.current;
        u.pitch = pitchForChunk(chunks[i]);
        const dv = pickArabicDeviceVoice(deviceVoiceURIRef.current);
        try { if (dv) u.voice = dv; } catch { }
        u.onend = () => speakPart(i + 1);
        u.onerror = () => speakPart(i + 1);
        try { window.speechSynthesis.speak(u); } catch { speakPart(i + 1); }
      };
      // أصوات الجهاز تصل غير متزامنة في Chrome — الانتظار يمنع السقوط للصوت الافتراضي الروبوتي
      ensureVoicesReady().then(() => { if (speakTokenRef.current === token) speakPart(start); }).catch(() => { if (speakTokenRef.current === token) speakPart(start); });
    };
    try { window.speechSynthesis?.cancel(); } catch { }
    stopNeuralSpeech();
    setSpeakingId(id ?? -1);
    setEngineNow(null);
    let completed = 0;
    speakChunksNeural(chunks, {
      rate: speechRateRef.current,
      voice: voice || 'gemini-aoede',
      onChunkDone: (i) => { completed = i + 1; },
      onEngine: (pid) => { if (speakTokenRef.current === token) setEngineNow(pid); },
    }).then(() => {
      if (speakTokenRef.current === token) finish();
    }).catch(() => {
      if (speakTokenRef.current !== token) return;
      speakDeviceFrom(completed);
    });
    return true;
  };

  const stopSpeaking = () => {
    speakTokenRef.current += 1;
    stopNeuralSpeech();
    try { window.speechSynthesis?.cancel(); } catch { }
    setSpeakingId(null);
  };

  const speak = (m, i) => {
    if (speakingId === i) { stopSpeaking(); return; }
    speakText(m.content, { id: i });
  };

  const w2Greeting = (() => { const h = new Date().getHours(); return h < 12 ? 'صباح الخير' : h < 18 ? 'نهارك سعيد' : 'مساء الخير'; })();
  const w2Date = (() => { try { return new Date().toLocaleDateString('ar-EG', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); } catch { return ''; } })();
  const configuredNames = (cloudInfo?.providers || []).filter((p) => p.configured).map((p) => p.name).join(' · ');

  return (
    <>
      <button type="button" className="assistant-fab" onClick={() => onOpenChange(true)} title="جنة — مستشارتك الذكية" aria-label="فتح جنة، مستشارتك الذكية">
        👩‍💼<span>جنة</span>
      </button>

      {open && (
        <div className="assistant-overlay" onClick={(e) => { if (e.target === e.currentTarget) onOpenChange(false); }}>
          <div className="assistant-panel" role="dialog" aria-label="جنة — المساعد الذكي">
            <div className="asst-head">
              <div className="asst-head-main">
                <div className={`asst-avatar${speakingId !== null ? ' talking' : ''}`} aria-hidden="true">👩‍💼</div>
                <div>
                  <div className="asst-title">جنة</div>
                  {voiceLoop && <div className="asst-status">🎧 محادثة صوتية مباشرة — اتكلم دلوقتي…</div>}
                  <div className="asst-status">
                    {cloudInfo === null
                      ? 'جارٍ التحقق من النماذج السحابية…'
                      : cloudInfo.any
                        ? `☁️ متصل سحابياً: ${configuredNames}`
                        : '📱 المحلي الفوري يعمل الآن — فعّل مفتاح نموذج سحابي من «الإعدادات» لقدرات أعمق وتحليل صور'}
                  </div>
                </div>
              </div>
              <button type="button" className="asst-close" onClick={() => onOpenChange(false)} aria-label="إغلاق">✕</button>
            </div>

            <div className="asst-toolbar">
              <div className="asst-modewrap">
                <button type="button" className="asst-modebtn" aria-haspopup="menu" aria-expanded={showModes} onClick={() => setShowModes((v) => !v)}>
                  🧠 {MODES.find((m) => m.id === mode)?.label || 'تلقائي ذكي'} <span aria-hidden="true">▾</span>
                </button>
                {showModes && (
                  <>
                    <button type="button" className="asst-modebackdrop" aria-label="إغلاق قائمة وضع الذكاء" onClick={() => setShowModes(false)} />
                    <div className="asst-modemenu" role="menu">
                      {MODES.map((m) => (
                        <button key={m.id} type="button" role="menuitemradio" aria-checked={mode === m.id} className={mode === m.id ? 'on' : ''} onClick={() => { setMode(m.id); setShowModes(false); }}>
                          <span>{m.label}</span>{mode === m.id && <span aria-hidden="true">✓</span>}
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
              <span className="asst-toolbar-sp" />
              <button type="button" className="asst-tbtn" onClick={() => setShowChats((v) => !v)} title={showChats ? 'رجوع للمحادثة' : 'كل محادثاتي'} aria-label={showChats ? 'رجوع للمحادثة' : 'كل محادثاتي'}>{showChats ? '💬' : '🕘'}</button>
              <button type="button" className="asst-tbtn gold" onClick={newChat} title="محادثة جديدة" aria-label="محادثة جديدة">➕</button>
              <button type="button" className="asst-tbtn" onClick={exportAllChats} title="تصدير كل المحادثات كنسخة احتياطية" aria-label="تصدير كل المحادثات">⬇️</button>
              <span className="asst-saved" title={`${num(book.conversations.length, 0)} محادثة محفوظة تلقائياً على جهازك`}>🛡️ {num(book.conversations.length, 0)}</span>
            </div>

                        {speakingId !== null && (
              <div className="asst-enginebar" role="status">
                <span className="eq" aria-hidden="true"><i /><i /><i /></span>
                <span>{engineNow ? `🎧 صوت جنة: ${providerLabel(engineNow)}` : '🔎 جنة بتتصل بأفضل صوت بشري…'}</span>
                <button type="button" className="asst-engine-stop" onClick={stopSpeaking}>⏹ إيقاف</button>
              </div>
            )}

{!showChats && insights.length > 0 && (
              <div className="asst-insights" aria-label="رؤى جنة الاستباقية اليوم">
                <span className="asst-insights-h">👩‍💼 جنة اليوم</span>
                {insights.map((ins, i) => (
                  <button key={`${ins.ask}-${i}`} type="button" className="asst-insight-chip riseIn" style={{ animationDelay: `${0.06 * i}s` }} onClick={() => void send(ins.ask)} title={`اسأل جنة: ${ins.ask}`}>
                    <span aria-hidden="true">{ins.icon}</span> {ins.text}
                  </button>
                ))}
              </div>
            )}

            <div className="assistant-messages">
              {showChats ? (
                <div className="asst-chatlist">
                  <input className="input" value={chatQuery} onChange={(e) => setChatQuery(e.target.value)} placeholder="🔍 ابحث في عنوان أو نص أي محادثة…" />
                  {sortedChats.filter((c) => {
                    const qq = chatQuery.trim();
                    if (!qq) return true;
                    return String(c.title || '').includes(qq) || (c.messages || []).some((m) => String(m.content || '').includes(qq));
                  }).map((conv) => (
                    <div key={conv.id} className={`asst-chatitem${conv.id === book.activeId ? ' on' : ''}`}>
                      <div className="spread" style={{ alignItems: 'flex-start' }}>
                        <button type="button" className="asst-chatopen" onClick={() => switchChat(conv.id)}>
                          <b>{conv.pinned ? '📌 ' : ''}{conv.title || 'محادثة بدون عنوان'}</b>
                          <span>{num((conv.messages || []).length, 0)} رسالة · {conv.updatedAt ? new Date(conv.updatedAt).toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' }) : ''}{conv.id === book.activeId ? ' · الحالية الآن' : ''}</span>
                        </button>
                        <span className="row" style={{ gap: 4, flexWrap: 'nowrap' }}>
                          <button type="button" className="btn ghost sm" title={conv.pinned ? 'إلغاء التثبيت' : 'تثبيت في الأعلى'} onClick={() => togglePinChat(conv.id)}>{conv.pinned ? '📍' : '📌'}</button>
                          <button type="button" className="btn ghost sm" title="إعادة تسمية" onClick={() => { setRenamingId(conv.id); setRenameText(conv.title || ''); }}>✏️</button>
                          <button type="button" className="btn ghost sm" title="تصدير المحادثة" onClick={() => exportChat(conv)}>⬇️</button>
                          <button type="button" className="btn ghost sm" title="حذف المحادثة" onClick={() => setConfirmDeleteId(conv.id)}>🗑</button>
                        </span>
                      </div>
                      {renamingId === conv.id && (
                        <div className="row" style={{ marginTop: 6 }}>
                          <input className="input" value={renameText} onChange={(e) => setRenameText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') saveRenameChat(conv.id); }} placeholder="العنوان الجديد…" />
                          <button type="button" className="btn sm" onClick={() => saveRenameChat(conv.id)}>حفظ</button>
                        </div>
                      )}
                      {confirmDeleteId === conv.id && (
                        <div className="alertbox warn" style={{ marginTop: 6 }}>
                          حذف هذه المحادثة نهائياً بكل رسائلها؟ <span className="row" style={{ marginTop: 6 }}>
                            <button type="button" className="btn danger sm" onClick={() => deleteChat(conv.id)}>نعم، حذف نهائي</button>
                            <button type="button" className="btn ghost sm" onClick={() => setConfirmDeleteId(null)}>إلغاء</button>
                          </span>
                        </div>
                      )}
                    </div>
                  ))}
                  {sortedChats.length === 0 && <div className="empty">لا توجد محادثات محفوظة بعد</div>}
                </div>
              ) : (<>
                            
              {messages.length <= 1 && (
                <div className="asst-welcome2 riseIn">
                  <div className="asst-medal" aria-hidden="true"><span>👩‍💼</span></div>
                  <h3 className="asst-w2-title">{w2Greeting} 👋</h3>
                  {w2Date && <p className="asst-w2-date">{w2Date}</p>}
                  <p className="asst-w2-pitch">اسألني عن المبيعات والمخزون والخزنة — أو اطلب أي إجراء وسأنفّذه بعد موافقتك</p>
                  <div className="asst-w2-hints" aria-hidden="true"><span>🎧 كلّمني صوتاً</span><span>📷 ابعت صورة</span><span>⌨️ اكتب سؤالك</span></div>
                </div>
              )}
              {messages.map((m, i) => { if (i === 0 && messages.length <= 1) return null; return (
                <div key={i} className={`amsg ${m.role}${speakingId === i ? ' speaking-now' : ''}`} style={{ animation: `riseIn .35s var(--ease-out) ${Math.min(0.04 * i, 0.4)}s backwards` }}>
                  <div className={`bubble ${m.role === 'user' ? 'user' : 'ai'}`}>
                    {m.role === 'user' && m.image && <img className="asst-thumb" src={m.image} alt="صورة مرفقة" />}
                    {m.content}
                  </div>
                  {m.role === 'assistant' && (
                    <div className="amsg-meta">
                      <span>{m.source || '📱 محلي فوري'}</span>
                      <button type="button" className="asst-speak" onClick={() => speak(m, i)} title="استماع للرد">
                        {speakingId === i ? '⏹ إيقاف' : '🔊 استمع'}
                      </button>
                    </div>
                  )}
                  {m.role === 'assistant' && Array.isArray(m.actions) && m.actions.length > 0 && (
                    <div className="asst-actions">
                      {m.actions.map((a, j) => {
                        const key = `${i}-${j}`;
                        const done = doneActions.has(key);
                        return (
                          <button
                            key={j}
                            type="button"
                            className="btn sm gold"
                            disabled={done}
                            onClick={() => executeAction(a, key)}
                          >
                            {done ? '✓ تم التنفيذ' : a.label}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              ); })}
              {busy && (
                <div className="amsg assistant">
                  <div className="bubble ai typing" aria-label="المساعد يفكر">
                    <span /><span /><span /><small>جنة بتفكر…</small>
                  </div>
                </div>
              )}
              <div ref={endRef} />
              </>)}
            </div>

            {!busy && !showChats && messages.length <= 1 && suggestions.length > 0 && (
              <div className="asst-starters stagger" aria-label="بداية سريعة مع جنة">
                <div className="asst-starters-h">💡 جرّب تسألني عن</div>
                <div className="asst-starters-grid">
                  {suggestions.slice(0, 4).map((sugg, i) => (
                    <button key={sugg} type="button" className="asst-starter riseIn" style={{ animationDelay: `${0.05 * i}s` }} onClick={() => void send(sugg)}>
                      <span className="asst-starter-ic" aria-hidden="true">{['🧾', '💰', '🏆', '📦'][i] || '💬'}</span>
                      <span className="asst-starter-tx">{sugg}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

                        {!showChats && (
              <div className="asst-dock" aria-label="إجراءات سريعة">
                <button type="button" onClick={() => void send('تقرير اليوم')}>🧾 تقرير اليوم</button>
                <button type="button" onClick={() => void send('الخزنة فيها كام؟')}>💰 الخزنة</button>
                <button type="button" onClick={() => void send('مصاريف الشهر ده كام؟')}>💸 مصاريف الشهر</button>
                <button type="button" onClick={() => void send('أحسن موظف النهارده؟')}>🏆 نجوم الفريق</button>
                <button type="button" onClick={() => void send('أوامر الشراء المعلقة')}>🚚 أوامر معلقة</button>
                <button type="button" onClick={() => { go('pos'); onOpenChange(false); }}>🛒 الكاشير</button>
                <button type="button" onClick={() => { go('settings'); onOpenChange(false); }}>⚙️ الإعدادات</button>
              </div>
            )}

{imageDraft && (
              <div className="asst-imgdraft">
                <img src={imageDraft.dataUrl} alt="صورة جاهزة للإرسال" />
                <span>📷 صورة جاهزة — ستُرسل للنموذج السحابي البصري عند الضغط على إرسال</span>
                <button type="button" onClick={() => setImageDraft(null)} aria-label="إزالة الصورة">✕</button>
              </div>
            )}

                        {showVoiceCfg && (
              <div className="asst-voicecfg riseIn" role="group" aria-label="إعدادات صوت جنة">
                <div className="asst-voicecfg-h">
                  <span>🎧 صوت جنة</span>
                  <button type="button" onClick={() => setShowVoiceCfg(false)} aria-label="إغلاق إعدادات الصوت">✕</button>
                </div>
                <div className="asst-voicecfg-row">
                  <span className="asst-voicecfg-lbl">محرك الصوت</span>
                  <div className="asst-engine-pills">
                    {TTS_ENGINES.map((e) => (
                      <button key={e.id} type="button" className={enginePref === e.id ? 'on' : ''} onClick={() => { setEnginePref(e.id); setTtsEngine(e.id); }}>{e.icon} {e.label}</button>
                    ))}
                  </div>
                </div>
                <div className="asst-voicecfg-row">
                  <span className="asst-voicecfg-lbl">صوت الجهاز الاحتياطي</span>
                  <select className="input asst-voice-sel" value={deviceVoiceURI} onChange={(ev) => { setDeviceVoiceURI(ev.target.value); try { localStorage.setItem('jannah-device-voice-uri', ev.target.value); } catch { } }}>
                    <option value="">{deviceVoices.length ? 'تلقائي — أفضل صوت عربي على الجهاز' : 'تلقائي (ستظهر الأصوات العربية فور اكتشافها)'}</option>
                    {deviceVoices.map((v) => <option key={v.voiceURI} value={v.voiceURI}>{v.name} [{v.lang}]</option>)}
                  </select>
                </div>
                <div className="asst-voicecfg-row">
                  <span className="asst-voicecfg-lbl">السرعة: {speechRate >= 1.15 ? 'أسرع ≫' : speechRate >= 1.05 ? 'سريعة طبيعية' : 'عادية'}</span>
                  <input type="range" min="0.8" max="1.3" step="0.01" value={speechRate} className="asst-rate-range" aria-label="سرعة صوت جنة" onChange={(ev) => { const v = Number(ev.target.value); setSpeechRate(v); try { localStorage.setItem('jannah-market-speech-rate-v1', String(v)); } catch { } }} />
                </div>
                <div className="asst-voicecfg-row">
                  <button type="button" className="btn sm gold" onClick={() => speakText('أهلاً بيك في جنة ماركت. أنا جنة، مساعدتك الذكية، وصوتي الطبيعي المصري باين كده واضح وسلس؟', { id: 'voice-test' })}>▶ جرّب صوت جنة</button>
                  <small className="asst-voicecfg-note">{engineNow ? `آخر محرك نطق: ${providerLabel(engineNow)}` : '«تلقائي ذكي» يجرّب أسرع صوت بشري ويتذكّره — الصوت الروبوتي ملوش مكان.'}</small>
                </div>
              </div>
            )}

<div className="asst-inputrow">
              <div className={`asst-composer${input.trim() ? ' has-text' : ''}`}>
              <button type="button" className="btn ghost asst-mic" onClick={() => fileRef.current?.click()} title="إرفاق صورة: فاتورة مورد أو صنف" aria-label="إرفاق صورة">
                📷
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                capture="environment"
                hidden
                onChange={(e) => { void processImageFile(e.target.files?.[0]); e.target.value = ''; }}
              />
              {canListen && (
                <button type="button" className={`btn ghost asst-mic ${listening ? 'listening' : ''}`} onClick={toggleListen} title={listening ? 'إيقاف الإملاء' : 'اسأل بصوتك'} aria-label="إملاء صوتي">
                  🎤
                </button>
              )}
              <button type="button" className={`btn ghost asst-mic asst-voiceloop ${voiceLoop ? 'voiceloop-on' : ''}`} onClick={toggleVoiceLoop} title="محادثة صوتية مباشرة: اتكلم واسمع الرد واستمر في الحوار" aria-label="محادثة صوتية مباشرة">
                {voiceLoop ? '⏹' : '🎧'}
              </button>
              <input
                ref={inputRef}
                className="input"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') void send(); }}
                placeholder={listening ? '🎙️ سامعك… اتكلم دلوقتي' : 'اسأل عن المبيعات، المخزون، الآجل… أو اطلب إجراء'}
                disabled={busy}
              />
              <button type="button" className="btn asst-send" onClick={() => void send()} disabled={busy || (!input.trim() && !imageDraft)} aria-label="إرسال">
                ➤
              </button>
              </div>
              <button type="button" className={`btn ghost asst-mic asst-cfgbtn ${showVoiceCfg ? 'voiceloop-on' : ''}`} onClick={() => setShowVoiceCfg((v) => !v)} title="إعدادات صوت جنة (المحرك والصوت والسرعة)" aria-label="إعدادات صوت جنة">
                🎚️
              </button>
            </div>

            <div className="asst-note">
              🔒 المحلي لا يغادر جهازك · السحابي يرسل ملخصات مجمّعة فقط بلا أرقام هواتف
            </div>
          </div>
        </div>
      )}
    </>
  );
}
