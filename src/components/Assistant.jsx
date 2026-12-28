import { useEffect, useRef, useState } from 'react';
import { answerLocal, buildContext, DEFAULT_SUGGESTIONS, matchProductByName, parseCloudActions } from '../lib/assistant.js';
import { SYNC_API_URL } from '../lib/sync.js';
import { uid, money, num } from '../lib/utils.js';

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
  content: '👋 أهلاً وسهلاً بك! أنا «جنة»، مستشارتك الذكية في جنة ماركت 🌿\nخبيرة إدارة سوبر ماركت أخدمك باحترافية وإبداع: أجاوبك من بيانات متجرك فوراً، وأنفّذ إجراءات بالكلام أو الصوت، وأحلّل صور الفواتير والأصناف بالنموذج السحابي.\nجرّب: «كم مبيعات اليوم؟» أو «حلّل وضع المتجر» أو اسألني صوتياً 🎧',
};

const loadHistory = () => {
  try {
    const h = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
    return Array.isArray(h) ? h.filter((m) => m && typeof m.content === 'string' && m.content) : [];
  } catch { return []; }
};

const FEMALE_VOICE_HINTS = ['female', 'woman', 'salma', 'zariyah', 'layla', 'leila', 'maryam', 'noura', 'latifa', 'hessa', 'sara'];

const pickArabicVoice = () => {
  try {
    const voices = window.speechSynthesis.getVoices() || [];
    const ar = voices.filter((v) => /^ar/i.test(v.lang || ''));
    if (!ar.length) return null;
    return ar.find((v) => FEMALE_VOICE_HINTS.some((h) => String(v.name || '').toLowerCase().includes(h))) || ar[0];
  } catch { return null; }
};

export default function Assistant({ db, mutate, notify, go, open, onOpenChange }) {
  const [messages, setMessages] = useState(() => {
    const h = loadHistory();
    return h.length ? h : [WELCOME];
  });
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceLoop, setVoiceLoop] = useState(false);
  const [speakingId, setSpeakingId] = useState(null);
  const [doneActions, setDoneActions] = useState(() => new Set());
  const [mode, setMode] = useState(() => {
    try { return localStorage.getItem(MODE_KEY) || 'auto'; } catch { return 'auto'; }
  });
  const [cloudInfo, setCloudInfo] = useState(null);
  const [suggestions, setSuggestions] = useState(DEFAULT_SUGGESTIONS);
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

  useEffect(() => {
    try {
      const slim = messages.slice(-60).map((m) => ({ role: m.role, content: m.content, source: m.source, actions: m.actions }));
      localStorage.setItem(HISTORY_KEY, JSON.stringify(slim));
    } catch { }
  }, [messages]);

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

  const append = (m) => setMessages((prev) => [...prev.slice(-59), m]);

  const askCloud = async (text, imageObj) => {
    const history = messagesRef.current.slice(-10)
      .filter((m) => m.role === 'user' || m.role === 'assistant')
      .map((m) => ({ role: m.role, content: m.content }));
    if (!history.length || history[history.length - 1].role !== 'user' || history[history.length - 1].content !== text) {
      history.push({ role: 'user', content: text });
    }
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 55000);
    try {
      const res = await fetch(`${SYNC_API_URL}/api/assistant`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        signal: ctl.signal,
        body: JSON.stringify({
          messages: history,
          context: buildContext(dbRef.current),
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
      append(assistantMsg);
      if (voiceLoopRef.current && 'speechSynthesis' in window) {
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
      mutate((d) => {
        const p = {
          id: uid('p'), name: pl.name, barcode: String(Date.now()).slice(-8), sku: '',
          categoryId: pl.categoryId || '', category: pl.category || '', brand: '',
          unit: pl.unit || 'قطعة', cost: pl.cost || 0, price: pl.price || 0, wholesale: 0,
          stock: pl.stock || 0, minStock: 3, expiry: '', supplierId: '', icon: '📦', active: true,
        };
        d.products.push(p);
        if (pl.stock > 0) {
          d.movements.push({ id: uid('mov'), date: new Date().toISOString(), productId: p.id, productName: pl.name, type: 'IN', qty: pl.stock, reason: 'إضافة الصنف عبر المساعد الذكي', balanceAfter: pl.stock });
        }
      });
      setDoneActions((s) => new Set(s).add(key));
      append({ role: 'assistant', source: '📱 محلي فوري', content: `✅ تمت إضافة الصنف «${pl.name}» بسعر ${money(pl.price)}${pl.cost ? ` وتكلفة ${money(pl.cost)}` : ''} وكمية ${num(pl.stock, 0)}. هتلاقيه فوراً في شاشة الأصناف والكاشير، وتقدر تعدّل أي تفاصيل من هناك.` });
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
    voiceLoopRef.current = false;
    setVoiceLoop(false);
    try { recognitionRef.current?.stop(); } catch { }
    try { window.speechSynthesis?.cancel(); } catch { }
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
    if ('speechSynthesis' in window) {
      speakText('أهلاً وسهلاً بك. أنا جنة، مستشارتك الذكية في جنة ماركت. تفضّل بالحديث، فأنا جاهزة لسماعك.', { onDone: () => maybeStartListening() });
    } else {
      startListening();
    }
  };

  const toggleListen = () => {
    if (listening) {
      try { recognitionRef.current?.stop(); } catch { }
      return;
    }
    if (!startListening()) notify('الإملاء الصوتي غير متاح في هذا المتصفح — اكتب سؤالك', 'err');
  };

  const speakText = (content, { onDone, id } = {}) => {
    if (!('speechSynthesis' in window)) { onDone?.(); return false; }
    const clean = String(content || '').replace(/[☀-➿\u{1F000}-\u{1FAFF}️]/gu, '').replace(/\s+/g, ' ');
    if (!clean.trim()) { onDone?.(); return false; }
    const u = new SpeechSynthesisUtterance(clean);
    u.lang = 'ar-EG';
    u.rate = 1.02;
    const voice = pickArabicVoice();
    try { if (voice) u.voice = voice; } catch { }
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      setSpeakingId(null);
      onDone?.();
    };
    u.onend = finish;
    u.onerror = finish;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
    setSpeakingId(id ?? -1);
    return true;
  };

  const speak = (m, i) => {
    if (speakingId === i) {
      window.speechSynthesis.cancel();
      setSpeakingId(null);
      return;
    }
    if (!('speechSynthesis' in window)) {
      notify('النطق الصوتي غير متاح في هذا المتصفح', 'err');
      return;
    }
    speakText(m.content, { id: i });
  };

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
                <div className="asst-avatar">👩‍💼</div>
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

            <div className="asst-modes chips">
              {MODES.map((m) => (
                <button key={m.id} type="button" className={mode === m.id ? 'on' : ''} onClick={() => setMode(m.id)}>{m.label}</button>
              ))}
            </div>

            <div className="assistant-messages">
              {messages.map((m, i) => (
                <div key={i} className={`amsg ${m.role}`}>
                  <div className={`bubble ${m.role === 'user' ? 'user' : 'ai'}`}>
                    {m.role === 'user' && m.image && <img className="asst-thumb" src={m.image} alt="صورة مرفقة" />}
                    {m.content}
                  </div>
                  {m.role === 'assistant' && (
                    <div className="amsg-meta">
                      <span>{m.source || '📱 محلي فوري'}</span>
                      {'speechSynthesis' in window && (
                        <button type="button" className="asst-speak" onClick={() => speak(m, i)} title="استماع للرد">
                          {speakingId === i ? '⏹ إيقاف' : '🔊 استمع'}
                        </button>
                      )}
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
              ))}
              {busy && (
                <div className="amsg assistant">
                  <div className="bubble ai typing" aria-label="المساعد يفكر">
                    <span /><span /><span />
                  </div>
                </div>
              )}
              <div ref={endRef} />
            </div>

            {!busy && suggestions.length > 0 && (
              <div className="asst-suggest">
                {suggestions.slice(0, 5).map((s) => (
                  <button key={s} type="button" onClick={() => void send(s)}>{s}</button>
                ))}
              </div>
            )}

            {imageDraft && (
              <div className="asst-imgdraft">
                <img src={imageDraft.dataUrl} alt="صورة جاهزة للإرسال" />
                <span>📷 صورة جاهزة — ستُرسل للنموذج السحابي البصري عند الضغط على إرسال</span>
                <button type="button" onClick={() => setImageDraft(null)} aria-label="إزالة الصورة">✕</button>
              </div>
            )}

            <div className="asst-inputrow">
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

            <div className="asst-note">
              الوضع المحلي لا يُرسل أي بيانات خارج جهازك. في الوضع السحابي تُرسل ملخصات مجمّعة عن المتجر فقط (بدون أرقام هواتف) إلى النموذج الذي اخترته.
            </div>
          </div>
        </div>
      )}
    </>
  );
}
