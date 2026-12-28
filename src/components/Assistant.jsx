import { useEffect, useRef, useState } from 'react';
import { answerLocal, buildContext, DEFAULT_SUGGESTIONS } from '../lib/assistant.js';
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
  content: '👋 أهلاً بيك! أنا مساعد جنة الذكي — بعرف أقرأ بيانات متجرك وأجاوب فوراً، وأنفّذ إجراءات بالكلام.\nجرّب تسألني: «كم مبيعات اليوم؟» أو «حلل وضع المتجر» أو املِ صوتاً 🎤',
};

const loadHistory = () => {
  try {
    const h = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
    return Array.isArray(h) ? h.filter((m) => m && typeof m.content === 'string' && m.content) : [];
  } catch { return []; }
};

export default function Assistant({ db, mutate, notify, go, open, onOpenChange }) {
  const [messages, setMessages] = useState(() => {
    const h = loadHistory();
    return h.length ? h : [WELCOME];
  });
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [speakingId, setSpeakingId] = useState(null);
  const [doneActions, setDoneActions] = useState(() => new Set());
  const [mode, setMode] = useState(() => {
    try { return localStorage.getItem(MODE_KEY) || 'auto'; } catch { return 'auto'; }
  });
  const [cloudInfo, setCloudInfo] = useState(null);
  const [suggestions, setSuggestions] = useState(DEFAULT_SUGGESTIONS);

  const dbRef = useRef(db);
  dbRef.current = db;
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const lastIntentRef = useRef('');
  const endRef = useRef(null);
  const inputRef = useRef(null);
  const recognitionRef = useRef(null);

  useEffect(() => {
    try { localStorage.setItem(HISTORY_KEY, JSON.stringify(messages.slice(-60))); } catch { }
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

  const append = (m) => setMessages((prev) => [...prev.slice(-59), m]);

  const askCloud = async (text) => {
    const history = messagesRef.current.slice(-10)
      .filter((m) => m.role === 'user' || m.role === 'assistant')
      .map((m) => ({ role: m.role, content: m.content }));
    if (!history.length || history[history.length - 1].role !== 'user' || history[history.length - 1].content !== text) {
      history.push({ role: 'user', content: text });
    }
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 32000);
    try {
      const res = await fetch(`${SYNC_API_URL}/api/assistant`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        signal: ctl.signal,
        body: JSON.stringify({
          messages: history,
          context: buildContext(dbRef.current),
          mode: mode === 'fast' ? 'fast' : 'strong',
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
    if (!text || busy) return;
    append({ role: 'user', content: text });
    setInput('');
    setBusy(true);
    const local = answerLocal(dbRef.current, text, { lastIntent: lastIntentRef.current });
    try {
      let assistantMsg = null;
      const wantCloud = mode === 'strong' || mode === 'fast' || (mode === 'auto' && (local.needsCloud || !local.confident));
      if (wantCloud && cloudInfo?.any) {
        try {
          const c = await askCloud(text);
          if (c?.text) assistantMsg = { role: 'assistant', content: c.text, source: c.source };
        } catch { assistantMsg = null; }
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
      } else {
        lastIntentRef.current = 'cloud';
      }
      append(assistantMsg);
    } finally {
      setBusy(false);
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
        const p = d.products.find((x) => x.id === pl.productId);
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

  const canListen = typeof window !== 'undefined' && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);

  const toggleListen = () => {
    if (listening) {
      try { recognitionRef.current?.stop(); } catch { }
      return;
    }
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      notify('الإملاء الصوتي غير مدعوم في هذا المتصفح — اكتب سؤالك', 'err');
      return;
    }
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
    rec.onerror = () => { setListening(false); notify('تعذّر الإملاء الصوتي — حاول تاني أو اكتب السؤال', 'err'); };
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    try { rec.start(); } catch { setListening(false); }
  };

  const speak = (m, i) => {
    if (!('speechSynthesis' in window)) {
      notify('النطق الصوتي غير متاح في هذا المتصفح', 'err');
      return;
    }
    if (speakingId === i) {
      window.speechSynthesis.cancel();
      setSpeakingId(null);
      return;
    }
    const clean = String(m.content || '').replace(/[\u2600-\u27BF\u{1F000}-\u{1FAFF}\uFE0F]/gu, '').replace(/\s+/g, ' ');
    const u = new SpeechSynthesisUtterance(clean);
    u.lang = 'ar-EG';
    u.rate = 1.02;
    u.onend = () => setSpeakingId(null);
    u.onerror = () => setSpeakingId(null);
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
    setSpeakingId(i);
  };

  const configuredNames = (cloudInfo?.providers || []).filter((p) => p.configured).map((p) => p.name).join(' · ');

  return (
    <>
      <button type="button" className="assistant-fab" onClick={() => onOpenChange(true)} title="مساعد جنة الذكي" aria-label="فتح المساعد الذكي">
        🤖<span>مساعد ذكي</span>
      </button>

      {open && (
        <div className="assistant-overlay" onClick={(e) => { if (e.target === e.currentTarget) onOpenChange(false); }}>
          <div className="assistant-panel" role="dialog" aria-label="المساعد الذكي">
            <div className="asst-head">
              <div className="asst-head-main">
                <div className="asst-avatar">🤖</div>
                <div>
                  <div className="asst-title">مساعد جنة الذكي</div>
                  <div className="asst-status">
                    {cloudInfo === null
                      ? 'جارٍ التحقق من النماذج السحابية…'
                      : cloudInfo.any
                        ? `☁️ متصل سحابياً: ${configuredNames}`
                        : '📱 المحلي الفوري يعمل الآن — فعّل مفتاح نموذج سحابي من «الإعدادات» لقدرات أعمق'}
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
                  <div className={`bubble ${m.role === 'user' ? 'user' : 'ai'}`}>{m.content}</div>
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

            <div className="asst-inputrow">
              {canListen && (
                <button type="button" className={`btn ghost asst-mic ${listening ? 'listening' : ''}`} onClick={toggleListen} title={listening ? 'إيقاف الإملاء' : 'اسأل بصوتك'} aria-label="إملاء صوتي">
                  🎤
                </button>
              )}
              <input
                ref={inputRef}
                className="input"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') void send(); }}
                placeholder={listening ? '🎙️ سامعك… اتكلم دلوقتي' : 'اسأل عن المبيعات، المخزون، الآجل… أو اطلب إجراء'}
                disabled={busy}
              />
              <button type="button" className="btn asst-send" onClick={() => void send()} disabled={busy || !input.trim()} aria-label="إرسال">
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
