import { useEffect, useMemo, useRef, useState } from 'react';
import { money, num, uid, todayStr, resolveProductByCode, decodeEgyptianInvoiceQR } from '../lib/utils.js';
import jsQR from 'jsqr';
import { Modal, Receipt, Empty, InvoiceShareButtons, PinPromptModal, AnimatedNumber } from '../components/ui.jsx';
import { hashSecret } from '../lib/crypto.js';
const upgradeManagerPin = (mutate) => (pin) => mutate((d) => { d.settings.managerPinHash = hashSecret(pin); });
import { smartFilter, parseQtyPrefix } from '../lib/smartEntry.js';
import { parseGS1 } from '../lib/gs1.js';
let catalogModP = null;
// الكتالوج الضخم (7024 صنف) يُحمّل كسولاً عند أول بحث باركود فعلي — لا يُبطئ بدء الكاشير اليومي
const loadCatalogByBarcode = async (cc) => { try { catalogModP = catalogModP || import('../lib/catalog.js'); const m = await catalogModP; return m.catalogByBarcode(cc); } catch { return null; } };
// حل GS1: كود مركب يحمل GTIN (+صلاحية/تشغيلة/وزن) → الصنف المحلي المقابل مع كميته الذكية
const resolveGS1Scan = (code, products) => {
  const g = parseGS1(code);
  if (!g?.gtin) return null;
  const norm = (v) => String(v || '').replace(/^0+(?=\d{6,})/, '').replace(/\D/g, '');
  const ng = norm(g.gtin);
  const product = (products || []).find((x) => x.active !== false && (String(x.barcode || '') === g.gtin || norm(x.barcode) === ng));
  return product ? { product, gs1: g } : null;
};
import { openShiftFor, shiftTotals } from '../lib/shifts.js';
import { promoPriceOf, isPromoActive, decodeScaleBarcode, basketPairs, suggestForCartIds } from '../lib/science.js';

const buzz = (pattern) => { try { navigator.vibrate?.(pattern); } catch { } };
function fireConfetti(power = 1) {
  try {
    if (typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const c = document.createElement('canvas');
    c.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:300';
    c.width = window.innerWidth; c.height = window.innerHeight;
    document.body.appendChild(c);
    const x = c.getContext('2d');
    if (!x) { c.remove(); return; }
    const colors = ['#13924f', '#c9a227', '#ecc65c', '#1da55c', '#ffffff'];
    const parts = Array.from({ length: Math.min(240, Math.round(90 * Math.max(1, power))) }, () => ({
      px: Math.random() * c.width, py: -20 - Math.random() * c.height * 0.35,
      vx: (Math.random() - 0.5) * 2, vy: 2 + Math.random() * 3,
      s: 5 + Math.random() * 6, r: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.2,
      col: colors[(Math.random() * colors.length) | 0],
    }));
    const t0 = performance.now();
    const tick = (t) => {
      const k = (t - t0) / 1100;
      x.clearRect(0, 0, c.width, c.height);
      x.globalAlpha = Math.max(0, 1 - k);
      for (const p of parts) {
        p.px += p.vx; p.py += p.vy; p.r += p.vr;
        x.save(); x.translate(p.px, p.py); x.rotate(p.r);
        x.fillStyle = p.col; x.fillRect(-p.s / 2, -p.s / 2, p.s, p.s * 0.62);
        x.restore();
      }
      if (k < 1) requestAnimationFrame(tick); else c.remove();
    };
    requestAnimationFrame(tick);
  } catch { }
}

const isWeightUnit = (u) => u === 'كجم' || u === 'لتر';

// مبلغ نقدي واحد سليم: أرقام ونقطة عشرية واحدة كحد أقصى بخانتين عشريتين
const sanitizeMoneyInput = (v) => {
  const s = String(v ?? '').replace(/[^0-9.]/g, '');
  const dot = s.indexOf('.');
  if (dot < 0) return s.slice(0, 12);
  return `${s.slice(0, dot)}.${s.slice(dot + 1).replace(/\./g, '').slice(0, 2)}`.slice(0, 15);
};

// أيقونة الصنف «تطير» من موضع الضغطة إلى السلة — بهجة محسوبة (تُحترم تقليل الحركة)
function flyToCart(fromRect, emoji = '🛒') {
  try {
    if (!fromRect || (typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
    const target = document.querySelector('.cart')?.getBoundingClientRect() || document.querySelector('.pos-sticky-bar')?.getBoundingClientRect();
    if (!target) return;
    const el = document.createElement('div');
    el.className = 'fly-dot';
    el.textContent = emoji;
    const sx = fromRect.left + fromRect.width / 2, sy = fromRect.top + fromRect.height / 2;
    const tx = target.left + target.width / 2, ty = target.top + Math.min(90, target.height / 2);
    el.style.left = `${sx - 22}px`;
    el.style.top = `${sy - 22}px`;
    document.body.appendChild(el);
    const anim = el.animate([
      { transform: 'translate(0,0) scale(1)', opacity: 1 },
      { transform: `translate(${(tx - sx) * 0.55}px,${(ty - sy) * 0.55 - 46}px) scale(.82)`, opacity: 1, offset: 0.55 },
      { transform: `translate(${tx - sx}px,${ty - sy}px) scale(.32)`, opacity: 0.55 },
    ], { duration: 640, easing: 'cubic-bezier(.3,.7,.35,1)' });
    anim.onfinish = () => el.remove();
    setTimeout(() => el.remove(), 900);
  } catch { }
}

const scanFeedback = () => {
  try { navigator.vibrate?.(70); } catch {  }
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) {
      const ctx = AC._jm || (AC._jm = new AC());
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = 880;
      gain.gain.value = 0.05;
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.08);
    }
  } catch {  }
};

export default function POS({ db, mutate, notify, printDoc, go, jumpProductId = '', jumpNonce = 0 }) {
  const s = db.settings;
  const [query, setQuery] = useState('');
  const [posShown, setPosShown] = useState(60);
  const [catId, setCatId] = useState('all');
  const [cart, setCart] = useState([]);
  const cartRef = useRef([]);
  const [cashierId, setCashierId] = useState(() => db.employees.find((e) => e.active && e.role === 'كاشير')?.id || db.employees[0]?.id || '');
  const [customerId, setCustomerId] = useState('');
  const [payment, setPayment] = useState('نقدي');
  const [couponInput, setCouponInput] = useState('');
  const [coupon, setCoupon] = useState(null);
  const [manualDisc, setManualDisc] = useState('');
  const [pinGate, setPinGate] = useState(false);
  const [creditGate, setCreditGate] = useState(false);
  const [wsGate, setWsGate] = useState(false);
  const [saleMode, setSaleMode] = useState('retail'); // 'retail' | 'wholesale' — نوع بيع الفاتورة الحالية (2.61)
  const wsWarnedRef = useRef(new Set());
  const [discType, setDiscType] = useState('fixed');
  const [tendered, setTendered] = useState('');
  const [redeemPoints, setRedeemPoints] = useState(0);
  const [lastSale, setLastSale] = useState(null);
  const held = db.heldBills || [];
  const [showHeld, setShowHeld] = useState(false);
  const [showCust, setShowCust] = useState(false);
  const [showQuickProd, setShowQuickProd] = useState(false);
  const [quickBarcode, setQuickBarcode] = useState('');
  const [quickItem, setQuickItem] = useState(null);
  const [scanCam, setScanCam] = useState(false);
  const searchRef = useRef(null);
  const SR = (typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition)) || null;
  const startVoiceSearch = () => {
    if (!SR) return;
    try {
      const rec = new SR();
      rec.lang = 'ar-EG'; rec.interimResults = false; rec.maxAlternatives = 1;
      rec.onresult = (ev) => { const txt = ev.results?.[0]?.[0]?.transcript || ''; if (txt) { setQuery(txt.trim()); searchRef.current?.focus(); } };
      rec.onerror = () => notify('تعذّر البحث الصوتي — امنح إذن الميكروفون أو اكتب يدوياً', 'err');
      rec.start();
      notify('🎙️ تحدث الآن بالعربية لبحث الأصناف…');
    } catch { notify('البحث الصوتي غير متاح في هذا الجهاز', 'err'); }
  };
  const scanBuffer = useRef({ text: '', last: 0 });

  useEffect(() => { searchRef.current?.focus(); }, []);
  const jumpSeenRef = useRef(0);
  useEffect(() => {
    if (!jumpNonce || jumpSeenRef.current === jumpNonce) return;
    jumpSeenRef.current = jumpNonce;
    const p = db.products.find((x) => x.id === jumpProductId);
    if (p) { addToCart(p); notify(`أُضيف «${p.name}» من البحث السريع ⚡`); }
    searchRef.current?.focus();
  }, [jumpNonce]);
  useEffect(() => {
    const h = (e) => { const p = db.products.find((x) => x.id === e.detail); if (p) { addToCart(p); notify(`أُضيف «${p.name}» ⚡`); } };
    window.addEventListener('jm-add-product', h);
    return () => window.removeEventListener('jm-add-product', h);
  }, [db.products]);
  useEffect(() => {
    const onKey = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey || !e.key || (e.key.length !== 1 && e.key !== 'Unidentified')) return;
      const a = document.activeElement;
      const tag = a?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || a?.isContentEditable) return;
      if (e.target?.closest?.('.overlay, .palette-overlay')) return;
      searchRef.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    let lock = null;
    const acquire = async () => {
      try { if (document.visibilityState === 'visible' && navigator.wakeLock) lock = await navigator.wakeLock.request('screen'); } catch {  }
    };
    acquire();
    const onVis = () => { if (document.visibilityState === 'visible') acquire(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { document.removeEventListener('visibilitychange', onVis); try { lock?.release?.(); } catch {  } };
  }, []);
  useEffect(() => { cartRef.current = cart; }, [cart]);

  useEffect(() => {
    const valid = db.employees.filter((e) => e.active && ['كاشير', 'مدير'].includes(e.role));
    if (!valid.some((e) => e.id === cashierId)) setCashierId(valid[0]?.id || '');
  }, [db.employees]);

  const activeCashiers = db.employees.filter((e) => e.active && ['كاشير', 'مدير'].includes(e.role));
  const customer = db.customers.find((c) => c.id === customerId);

  const effectiveQuery = useMemo(() => { const pq = parseQtyPrefix(query); return pq ? pq.rest : query; }, [query]);
  const filtered = useMemo(() => {
    const pool = db.products.filter((p) => p.active !== false && (catId === 'all' || p.categoryId === catId));
    return smartFilter(pool, effectiveQuery, (p) => `${p.name} ${p.brand || ''} ${p.barcode || ''} ${p.sku || ''}`);
  }, [db.products, effectiveQuery, catId]);

  const applyCart = (next) => { cartRef.current = next; setCart(next); };

  // تسعير البند بحسب نوع البيع (2.61): تجزئة = سعر الرف/العرض؛ جملة = سعر الجملة المضبوط للصنف أو الأقل (العرض) — بلا سعر جملة يُنبَّه الكاشير
  const priceForMode = (prod, mode) => {
    const promoP = promoPriceOf(prod);
    if (mode !== 'wholesale') return { price: promoP, wmode: false };
    const ws = Number(prod.wholesale) || 0;
    if (ws > 0) return { price: Math.min(promoP, ws), wmode: true };
    return { price: promoP, wmode: false, noWs: true };
  };
  const warnNoWholesale = (prod) => {
    if (wsWarnedRef.current.has(prod.id)) return;
    wsWarnedRef.current.add(prod.id);
    notify(`⚠️ «${prod.name}» بلا سعر جملة مضبوط — أُضيف بسعر الرف. ضبطه من «الأصناف»`, 'err');
  };

  const addToCart = (p, qty = 1) => {
    if (!p) return false;
    const addQty = isWeightUnit(p.unit) ? Math.round(qty * 100) / 100 : Math.max(1, Math.round(qty));
    const ex = cartRef.current.find((c) => c.productId === p.id);
    const nextQty = Math.round(((ex?.qty || 0) + addQty) * 100) / 100;
    const stock = Number(p.stock) || 0;
    if (nextQty > stock) { notify(`المخزون المتاح من «${p.name}» هو ${num(stock, 1)} فقط`, 'err'); return false; }
    applyCart(ex
      ? cartRef.current.map((c) => c.productId === p.id ? { ...c, qty: nextQty } : c)
      : [...cartRef.current, (() => { const pf = priceForMode(p, saleMode); if (pf.noWs) warnNoWholesale(p); return { productId: p.id, name: p.name, barcode: p.barcode, unit: p.unit, qty: addQty, price: pf.price, cost: p.cost || 0, ...(pf.wmode ? { wmode: true } : {}), ...(saleMode === 'retail' && isPromoActive(p) ? { promo: true } : {}) }; })()]);
    return true;
  };

  // تبديل نوع البيع: يُزامَن تلقائياً مع نوع العميل المختار، ويبدّله الكاشير يدوياً لأي فاتورة — وأثناء وجود بنود يُعاد تسعيرها كلها بالنوع الجديد (2.61)
  const switchSaleMode = (next) => {
    if (next === saleMode) return;
    setSaleMode(next);
    if (!cartRef.current.length) return;
    let changed = 0; const noWs = [];
    const repriced = cartRef.current.map((c) => {
      const prod = db.products.find((x) => x.id === c.productId);
      if (!prod) return c;
      const pf = priceForMode(prod, next);
      if (pf.noWs) { noWs.push(prod.name); warnNoWholesale(prod); }
      if (pf.price !== c.price) changed++;
      const nb = { ...c, price: pf.price };
      if (pf.wmode) nb.wmode = true; else delete nb.wmode;
      if (next === 'retail' && isPromoActive(prod)) nb.promo = true; else delete nb.promo;
      return nb;
    });
    applyCart(repriced);
    notify(next === 'wholesale'
      ? `📦 بيع بالجملة — أُعيد تسعير السلة بأسعار الجملة (${num(changed, 0)} صنف تغيّر سعره)`
      : `🛍️ بيع بالتجزئة — أُعيد تسعير السلة بأسعار الرف والعروض (${num(changed, 0)} صنف تغيّر سعره)`);
  };
  useEffect(() => {
    const c = db.customers.find((x) => x.id === customerId);
    if (c) setSaleMode(c.type === 'جملة' ? 'wholesale' : 'retail');
  }, [customerId]);

  const setCartQty = (productId, rawQty) => {
    const line = cartRef.current.find((c) => c.productId === productId);
    if (!line) return;
    const p = db.products.find((x) => x.id === productId);
    let v = parseFloat(rawQty);
    if (Number.isNaN(v)) return;
    v = isWeightUnit(line.unit) ? Math.round(v * 100) / 100 : Math.round(v);
    if (v <= 0) { applyCart(cartRef.current.filter((c) => c.productId !== productId)); return; }
    if (p && v > (Number(p.stock) || 0)) {
      notify(`المخزون المتاح من «${p.name}» هو ${num(p.stock, 1)} فقط`, 'err');
      v = isWeightUnit(line.unit) ? (Number(p.stock) || 0) : Math.floor(Number(p.stock) || 0);
      if (v <= 0) { applyCart(cartRef.current.filter((c) => c.productId !== productId)); return; }
    }
    applyCart(cartRef.current.map((c) => c.productId === productId ? { ...c, qty: v } : c));
  };

  useEffect(() => {
    const onKey = (e) => {
      if (e.target.matches('input,textarea,select')) return;
      if (document.querySelector('.overlay')) return; 
      const now = Date.now();
      if (now - scanBuffer.current.last > 120) scanBuffer.current.text = '';
      scanBuffer.current.last = now;
      if (e.key === 'Enter' && scanBuffer.current.text.length >= 3) {
        const code = scanBuffer.current.text; scanBuffer.current.text = '';
        const sc = decodeScaleBarcode(code, db.products);
        const p = sc?.product || resolveProductByCode(code, db.products);
        if (sc) { scanFeedback(); if (addToCart(sc.product, sc.qty)) notify(`⚖️ باركود ميزان: ${sc.product.name} × ${sc.qty} (المدمج ${money(sc.embeddedPrice)})`); }
        else if (p) { scanFeedback(); if (addToCart(p)) notify(`تمت إضافة: ${p.name}`); }
        else {
          const tlv = decodeEgyptianInvoiceQR(code);
          if (tlv) notify(`📄 QR فاتورة إلكترونية: ${tlv.seller || '—'} · الإجمالي ${tlv.total} ج.م · الضريبة ${tlv.vat} ج.م`);
          else notify(`الكود ${code.slice(0, 40)} غير مسجل — أضفه بـ«صنف سريع»`, 'err');
        }
        return;
      }
      if (e.key.length === 1) scanBuffer.current.text += e.key;
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [db.products]);

  const basketMemo = useMemo(() => basketPairs(db), [db.sales]);
  const cartSuggestions = useMemo(() => {
    if (!cart.length) return [];
    const ids = suggestForCartIds(basketMemo.pairs, cart.map((c) => c.productId), 4);
    return ids.map((s) => ({ ...s, product: db.products.find((x) => x.id === s.productId) })).filter((s) => s.product && s.product.active !== false);
  }, [basketMemo, cart, db.products]);

  const subtotal = cart.reduce((a, c) => a + c.qty * c.price, 0);
  const cogs = cart.reduce((a, c) => a + c.qty * c.cost, 0);
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  let couponDisc = 0;
  if (coupon) couponDisc = coupon.type === 'percent'
    ? subtotal * clamp(Number(coupon.value) || 0, 0, 100) / 100
    : Math.min(Math.max(0, Number(coupon.value) || 0), subtotal);
  const manualRaw = parseFloat(manualDisc) || 0;
  let manual = discType === 'percent'
    ? subtotal * clamp(manualRaw, 0, 100) / 100
    : Math.max(0, manualRaw);
  manual = Math.min(manual, subtotal);
  const custPoints = customer ? Math.max(0, Math.floor(Number(customer.points) || 0)) : 0;
  const redeemPts = Math.min(Math.max(0, Math.floor(parseFloat(redeemPoints) || 0)), custPoints);
  const redeemValue = redeemPts * (Number(s.pointValue) > 0 ? Number(s.pointValue) : 1);
  const discount = Math.min(subtotal, couponDisc + manual + redeemValue);
  const netBeforeTax = subtotal - discount;
  const tax = s.taxIncluded ? netBeforeTax * (s.taxRate || 0) / (100 + (s.taxRate || 0)) : netBeforeTax * (s.taxRate || 0) / 100;
  const total = s.taxIncluded ? netBeforeTax : netBeforeTax + tax;
  const profit = (s.taxIncluded ? netBeforeTax - tax : netBeforeTax) - cogs * (subtotal > 0 ? netBeforeTax / subtotal : 1);
  const tenderedNum = parseFloat(tendered) || 0;
  const change = payment === 'نقدي' && tenderedNum > 0 ? tenderedNum - total : 0;

  const applyCoupon = () => {
    const code = couponInput.trim().toUpperCase();
    const c = db.coupons.find((x) => x.code.toUpperCase() === code && x.active);
    if (!c) return notify('كود الخصم غير موجود أو غير مفعّل', 'err');
    if (todayStr() < c.start || todayStr() > c.end) return notify('كود الخصم منتهي الصلاحية', 'err');
    setCoupon(c); notify(`تم تطبيق كود ${c.code} 🎉`);
  };

  const clearCart = () => { applyCart([]); setCoupon(null); setCouponInput(''); setManualDisc(''); setTendered(''); setRedeemPoints(0); setCustomerId(''); setPayment('نقدي'); setSaleMode('retail'); wsWarnedRef.current.clear(); };

  const holdBill = () => {
    if (!cart.length) return notify('السلة فارغة', 'err');
    const label = `فاتورة ${new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })} — ${money(subtotal)}`;
    const heldBill = {
      id: uid('hold'), label, date: new Date().toISOString(), cart,
      customerId, payment, cashierId,
      coupon: coupon ? { code: coupon.code, type: coupon.type, value: coupon.value } : null,
      manualDisc, discType, redeemPoints, tendered, saleMode,
    };
    mutate((d) => { d.heldBills = [heldBill, ...(d.heldBills || [])]; });
    clearCart(); notify('تم تعليق الفاتورة 📌');
  };

  const resumeHeld = (h) => {
    const valid = h.cart.filter((c) => db.products.some((p) => p.id === c.productId));
    const missing = h.cart.length - valid.length;
    applyCart(valid);
    setCustomerId(db.customers.some((c) => c.id === h.customerId) ? h.customerId : '');
    setPayment(h.payment || 'نقدي');
    setCashierId(activeCashiers.some((e) => e.id === h.cashierId) ? h.cashierId : cashierId);
    setCoupon(h.coupon || null);
    setCouponInput(h.coupon?.code || '');
    setManualDisc(h.manualDisc || '');
    setDiscType(h.discType || 'fixed');
    setRedeemPoints(h.redeemPoints || 0);
    setTendered(h.tendered || '');
    setSaleMode(h.saleMode === 'wholesale' ? 'wholesale' : 'retail');
    wsWarnedRef.current.clear();
    mutate((d) => { d.heldBills = (d.heldBills || []).filter((x) => x.id !== h.id); });
    setShowHeld(false);
    notify(missing ? `تم استرجاع الفاتورة — حُذف ${missing} صنف لم يعد موجوداً بالمخزون` : 'تم استرجاع الفاتورة المعلّقة', missing ? 'err' : 'ok');
  };

  const checkout = (force = false) => {
    if (!cart.length) return notify('أضف أصنافاً إلى السلة أولاً', 'err');
    if (!cashierId) return notify('اختر الكاشير المسؤول عن الوردية', 'err');
    if (payment === 'آجل' && !customer) return notify('اختر عميلاً مسجلاً للبيع الآجل', 'err');
    if (payment === 'آجل' && customer.creditLimit > 0 && customer.balance + total > customer.creditLimit) {
      if (force !== true && db.settings.managerPinHash) { setCreditGate(true); return; }
      if (force !== true) return notify(`تجاوز حد الائتمان للعميل (${money(customer.creditLimit)}) — يحتاج اعتماد مدير من الإعدادات`, 'err');
    }
    if (payment === 'نقدي' && tenderedNum > 0 && tenderedNum < total) return notify('المبلغ المُسلّم أقل من الإجمالي', 'err');
    for (const c of cart) {
      const p = db.products.find((x) => x.id === c.productId);
      if (!p) return notify(`الصنف «${c.name}» لم يعد موجوداً — احذفه من السلة (🗑) ثم أعد المحاولة`, 'err');
      if (c.qty > p.stock) return notify(`المخزون لا يكفي: ${p.name} (متاح ${num(p.stock, 1)})`, 'err');
      if (c.price < 0) return notify(`سعر «${p.name}» سالب — صحّح السعر أولاً`, 'err');
    }
    if (force !== true && saleMode === 'wholesale' && s.wholesaleNeedsManager && db.settings.managerPinHash) { setWsGate(true); return; }
    if (force !== true && db.settings.managerPinHash) {
      const gatePct = subtotal > 0 ? ((couponDisc + manual) / subtotal) * 100 : 0;
      if (gatePct > (Number(db.settings.sensitiveDiscountPct) || 30)) { setPinGate(true); return; }
    }
    const pointsEarned = Math.floor(Math.max(0, total) / 100) * (s.pointsPer100 || 1);
    const sale = {
      id: uid('sale'), invoiceNo: `INV-${s.invoiceSeq}`, date: new Date().toISOString(),
      items: cart.map((c) => ({ productId: c.productId, name: c.name, barcode: c.barcode, unit: c.unit, qty: c.qty, price: c.price, cost: c.cost, returnedQty: 0, ...(c.wmode ? { wmode: true } : {}) })),
      subtotal: Math.round(subtotal * 100) / 100, discount: Math.round(discount * 100) / 100,
      couponCode: coupon?.code || '', tax: Math.round(tax * 100) / 100, total: Math.round(total * 100) / 100,
      profit: Math.round(profit * 100) / 100, payment, tendered: payment === 'نقدي' ? tenderedNum : 0, change: Math.max(0, Math.round(change * 100) / 100),
      customerId: customerId || '', cashierId, shiftId: openShiftFor(db, cashierId)?.id || '', status: 'مكتملة', type: 'sale', saleType: saleMode, taxIncluded: !!s.taxIncluded,
      pointsEarned, pointsRedeemed: redeemPts,
      creditOverride: payment === 'آجل' && !!customer && Number(customer.creditLimit) > 0 && (Number(customer.balance) || 0) + total > Number(customer.creditLimit),
    };
    mutate((d) => {
      d.settings.invoiceSeq += 1;
      d.sales.push(sale);
      cart.forEach((c) => {
        const p = d.products.find((x) => x.id === c.productId);
        if (p) {
          p.stock = Math.round((p.stock - c.qty) * 100) / 100;
          d.movements.push({ id: uid('mov'), date: sale.date, productId: p.id, productName: p.name, type: 'OUT', qty: -c.qty, reason: `بيع ${sale.invoiceNo}`, balanceAfter: p.stock });
        }
      });
      if (customer) {
        const cu = d.customers.find((x) => x.id === customer.id);
        if (cu) {
          cu.lifetime = Math.round(((cu.lifetime || 0) + sale.total) * 100) / 100;
          cu.lastPurchase = todayStr();
          cu.points = Math.max(0, (cu.points || 0) - redeemPts + pointsEarned);
          if (payment === 'آجل') cu.balance = Math.round(((cu.balance || 0) + sale.total) * 100) / 100;
        }
      }
    });
    setLastSale(sale); clearCart(); setQuery('');
    fireConfetti(sale.total >= 5000 ? 2.6 : sale.total >= 2000 ? 1.9 : sale.total >= 500 ? 1.4 : 1); buzz([12, 40, 12]);
    notify(`تمت الفاتورة ${sale.invoiceNo} بنجاح ✅`);
    setTimeout(() => searchRef.current?.focus(), 50);
  };

  const pressKey = (k) => setTendered((t) => k === 'C' ? '' : k === '⌫' ? t.slice(0, -1) : sanitizeMoneyInput(t + k));

  return (
    <div>
      <div className="pos-layout">
        <div>
          <div className="card" style={{ padding: 14 }}>
            <div className="row" style={{ marginBottom: 10 }}>
              <div className="search">
                <span className="sic">🔍</span>
                <input ref={searchRef} value={query} onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter') return;
                    const rawV = e.currentTarget.value.trim();
                    const pq = parseQtyPrefix(rawV);
                    const code = pq ? pq.rest.trim() : rawV;
                    const qtyN = pq ? pq.qty : 1;
                    const gs1Hit = resolveGS1Scan(code, db.products);
                    const sc2 = decodeScaleBarcode(code, db.products);
                    const p = sc2?.product || resolveProductByCode(code, db.products) || filtered[0];
                    if (gs1Hit && addToCart(gs1Hit.product, gs1Hit.gs1.netWeightKg || qtyN)) {
                      const gExp = gs1Hit.gs1.expiry && gs1Hit.gs1.expiry < todayStr();
                      flyToCart(e.currentTarget.getBoundingClientRect(), gs1Hit.product.icon || '🛒');
                      setQuery('');
                      notify(gExp ? `⚠️ GS1: ${gs1Hit.product.name} — منتهي الصلاحية ${gs1Hit.gs1.expiry}!` : `GS1: ${gs1Hit.product.name}${gs1Hit.gs1.batch ? ` · تشغيلة ${gs1Hit.gs1.batch}` : ''}${gs1Hit.gs1.netWeightKg ? ` · وزن ${gs1Hit.gs1.netWeightKg} كجم` : ''}${gs1Hit.gs1.expiry ? ` · صلاحية ${gs1Hit.gs1.expiry}` : ''}`, gExp ? 'err' : '');
                    }
                    else if (sc2 && addToCart(sc2.product, sc2.qty)) { flyToCart(e.currentTarget.getBoundingClientRect(), sc2.product.icon || '⚖️'); setQuery(''); notify(`⚖️ باركود ميزان: ${sc2.product.name} × ${sc2.qty} (المدمج ${money(sc2.embeddedPrice)})`); }
                    else if (p && addToCart(p, qtyN)) { flyToCart(e.currentTarget.getBoundingClientRect(), p.icon || '🛒'); setQuery(''); }
                    else if (code) {
                      const tlv = decodeEgyptianInvoiceQR(code);
                      if (tlv) notify(`📄 QR فاتورة إلكترونية: ${tlv.seller || '—'} · الإجمالي ${tlv.total} ج.م`);
                      else if (/^\d{4,}$/.test(code.replace(/[^0-9]/g, '')) && code.replace(/[^0-9]/g, '').length >= 4) { const cc = code.replace(/[^0-9]/g, ''); setQuickBarcode(cc); void loadCatalogByBarcode(cc).then((it) => { setQuickItem(it); setShowQuickProd(true); }); }
                    }
                  }}
                  placeholder="ابحث بالاسم أو امسح الباركود — أو اكتب 3×لبن لإضافة كمية مباشرة..." />
              </div>
              {SR && <button type="button" className="btn ghost" aria-label="بحث صوتي بالعربية" title="بحث صوتي بالعربية" onClick={startVoiceSearch}>🎙️</button>}
              <button type="button" className="btn ghost" onClick={() => setScanCam(true)}>📷 مسح كود</button>
              <button type="button" className="btn gold" onClick={() => setShowQuickProd(true)}>➕ صنف سريع</button>
            </div>
            <div className="chips" style={{ marginBottom: 10 }}>
              <button type="button" className={catId === 'all' ? 'on' : ''} onClick={() => setCatId('all')}>الكل</button>
              {db.categories.map((c) => <button key={c.id} className={catId === c.id ? 'on' : ''} onClick={() => setCatId(c.id)}>{c.icon} {c.name}</button>)}
            </div>
            <div className="pos-products stagger">
              {filtered.slice(0, posShown).map((p, i) => {
                const cat = db.categories.find((c) => c.id === p.categoryId);
                const low = p.stock <= (p.minStock || 5);
                const inCart = cart.find((c) => c.productId === p.id);
                return (
                  <button key={p.id} disabled={p.stock <= 0} className={`pos-item riseIn ${p.stock <= 0 ? 'out' : low ? 'low' : ''}${inCart ? ' in-cart' : ''}`} style={{ animationDelay: `${Math.min(0.035 * i, 0.45)}s`, ...(cat?.color ? { '--catc': cat.color } : {}) }} onClick={(e) => { buzz(8); if (addToCart(p)) flyToCart(e.currentTarget.getBoundingClientRect(), p.icon || cat?.icon || '📦'); }} aria-label={`إضافة ${p.name} للسلة`}>
                    {p.stock <= 0 && <span className="tag">نافد</span>}
                    {low && p.stock > 0 && <span className="tag" style={{ background: 'var(--warn)' }}>قرب النفاد</span>}
                    {inCart && <span key={inCart.qty} className="pos-count" title="في السلة الآن">×{inCart.qty}</span>}
                    <div className="ic" aria-hidden="true">{p.icon || cat?.icon || '📦'}</div>
                    <div className="nm">{p.name}</div>
                    {isPromoActive(p) ? <div className="pr"><s style={{ color: 'var(--muted)', fontSize: 12 }}>{money(p.price)}</s> <b style={{ color: 'var(--danger)' }}>{money(p.promoPrice)}</b> <span className="badge red">عرض 🏷️</span></div> : <div className="pr">{money(p.price)}</div>}
                    <div className="st">{p.unit} · مخزون {num(p.stock, 1)}{p.barcode ? ` · ${p.barcode}` : ''}</div>
                  </button>
                );
              })}
              {filtered.length > posShown && <button type="button" className="btn ghost block" style={{ gridColumn: '1 / -1' }} onClick={() => setPosShown((v) => v + 60)}>عرض المزيد — باقي {filtered.length - posShown} صنف</button>}
              {filtered.length === 0 && (query.trim() ? (
                <div style={{ gridColumn: '1 / -1', textAlign: 'center', padding: '14px 6px' }}>
                  <Empty icon="🔍" text={`لا نتائج عن «${query.trim()}»`} />
                  {/^\d{4,}$/.test(query.trim().replace(/[^0-9]/g, '')) && <button type="button" className="btn gold" style={{ marginTop: 6 }} onClick={() => { const cc = query.trim().replace(/[^0-9]/g, ''); setQuickBarcode(cc); void loadCatalogByBarcode(cc).then((it) => { setQuickItem(it); setShowQuickProd(true); }); }}>➕ إضافة الصنف بالباركود {query.trim()} الآن</button>}
                </div>
              ) : <Empty icon="🔍" text="لا توجد أصناف في هذا التصنيف" />)}
            </div>
          </div>
        </div>

        <div className="cart">
          <div className="spread">
            <h3 style={{ margin: 0 }}>🧾 شاشة الكاشير</h3>
            <span className="badge gold cart-count" key={cart.length}>{cart.length} صنف</span>
          </div>
          <div className="form-grid" style={{ marginTop: 12, gridTemplateColumns: '1fr 1fr' }}>
            <div className="field" style={{ marginBottom: 0 }}>
              <label className="fl">الكاشير / الوردية</label>
              <select className="select" value={cashierId} onChange={(e) => setCashierId(e.target.value)}>
                {activeCashiers.map((e) => <option key={e.id} value={e.id}>{e.name} ({e.role})</option>)}
              </select>
              {(() => { const sh = openShiftFor(db, cashierId); return sh ? (
                <div style={{ fontSize: 12.5, marginTop: 6, color: 'var(--green-dark)' }}>
                  🧾 وردية خزنة مفتوحة — المتوقع نقدياً حتى الآن <b>{money(shiftTotals(db, sh).expected)}</b>
                  {' · '}<button type="button" className="btn ghost sm" onClick={() => go('treasury')}>إغلاقها من الخزنة ←</button>
                </div>
              ) : activeCashiers.length ? (
                <div style={{ fontSize: 12.5, marginTop: 6, color: 'var(--muted)' }}>
                  لا وردية خزنة مفتوحة لهذا الكاشير —{' '}
                  <button type="button" className="btn ghost sm" onClick={() => go('treasury')}>افتحها من الخزنة ←</button>
                </div>
              ) : null; })()}
              {!activeCashiers.length && (
                <div className="alertbox warn" style={{ marginTop: 8, marginBottom: 0, padding: '8px 10px', fontSize: 12.5 }}>
                  لا يوجد موظف كاشير نشط —{' '}
                  <button type="button" className="btn ghost sm" onClick={() => go('employees')}>أضف موظفاً من هنا</button>
                </div>
              )}
            </div>
            <div className="field" style={{ marginBottom: 0 }}>
              <label className="fl">العميل</label>
              <div className="row" style={{ gap: 5 }}>
                <select className="select" style={{ flex: 1 }} value={customerId} onChange={(e) => { setCustomerId(e.target.value); setRedeemPoints(0); }}>
                  <option value="">زبون عابر</option>
                  {db.customers.filter((c) => c.active !== false).map((c) => <option key={c.id} value={c.id}>{c.name}{c.balance > 0 ? ` (عليه ${num(c.balance, 0)})` : ''}</option>)}
                </select>
                <button type="button" className="btn ghost sm" onClick={() => setShowCust(true)} title="عميل جديد">➕</button>
              </div>
            </div>
          </div>

          {cartSuggestions.length > 0 && (
            <div style={{ marginTop: 10, background: 'var(--green-light)', borderRadius: 12, padding: '8px 10px' }}>
              <div style={{ fontSize: 12.5, fontWeight: 800, marginBottom: 6 }}>🛒 غالباً يُشترى معها — أكمل السلة:</div>
              <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                {cartSuggestions.map((s) => (
                  <button key={s.productId} type="button" className="btn ghost sm" onClick={() => addToCart(s.product)} title={`يظهر معاً في ${s.count} فاتورة`}>
                    ➕ {s.product.icon || '📦'} {s.product.name} · {money(promoPriceOf(s.product))}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="stagger" style={{ maxHeight: 290, overflowY: 'auto', marginTop: 8 }}>
            {cart.length === 0 && <Empty icon="🛒" text="السلة فارغة — اضغط على أي صنف أو امسح باركود" />}
            {cart.map((c, i) => {
              const step = isWeightUnit(c.unit) ? 0.5 : 1;
              return (
                <div className="cart-row riseIn" key={c.productId} style={{ animationDelay: `${Math.min(0.03 * i, 0.4)}s` }}>
                  <div>
                    <div className="nm">{c.promo && <span className="badge red" style={{ marginInlineEnd: 4 }}>🏷️ عرض</span>}{c.name}</div>
                    <div className="meta">
                      <input type="number" step="0.01" min="0" value={c.price} style={{ width: 72, padding: '2px 6px' }}
                        onChange={(e) => applyCart(cartRef.current.map((x) => x.productId === c.productId ? { ...x, price: Math.max(0, parseFloat(e.target.value) || 0) } : x))} aria-label="السعر" /> ج.م
                      {' '}× {c.unit}
                    </div>
                  </div>
                  <div style={{ textAlign: 'left' }}>
                    <b>{money(c.qty * c.price)}</b>
                    <div className="qtyctl" style={{ marginTop: 3 }}>
                      <button type="button" onClick={() => setCartQty(c.productId, c.qty + step)}>+</button>
                      <input type="number" step={isWeightUnit(c.unit) ? '0.25' : '1'} min="0" value={c.qty}
                        onChange={(e) => setCartQty(c.productId, e.target.value)} />
                      <button type="button" onClick={() => setCartQty(c.productId, c.qty - step)}>−</button>
                      <button type="button" aria-label="إزالة الصنف من السلة" onClick={() => applyCart(cartRef.current.filter((x) => x.productId !== c.productId))} style={{ color: 'var(--danger)' }}>🗑</button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="row" style={{ marginTop: 8 }}>
            <input className="input" style={{ flex: 1, textTransform: 'uppercase' }} placeholder="كود الخصم" value={couponInput} onChange={(e) => setCouponInput(e.target.value)} />
            <button type="button" className="btn ghost sm" onClick={applyCoupon}>تطبيق</button>
            {coupon && <span className="badge ok">{coupon.code} ✓ <button type="button" style={{ border: 0, background: 'none', cursor: 'pointer' }} onClick={() => setCoupon(null)}>✕</button></span>}
          </div>
          <div className="row" style={{ marginTop: 6 }}>
            <select className="select" style={{ width: 105 }} value={discType} onChange={(e) => setDiscType(e.target.value)}>
              <option value="fixed">خصم ج.م</option><option value="percent">خصم ٪</option>
            </select>
            <input className="input" style={{ flex: 1 }} type="number" min="0" max={discType === 'percent' ? 100 : undefined} placeholder="خصم يدوي" value={manualDisc} onChange={(e) => setManualDisc(e.target.value)} />
          </div>
          {customer && customer.points > 0 && (
            <div className="row" style={{ marginTop: 6 }}>
              <span style={{ fontSize: 13 }}>⭐ نقاط العميل: <b>{num(customer.points, 0)}</b> (النقطة = {money(s.pointValue || 1)})</span>
              <input className="input" style={{ width: 110 }} type="number" min="0" max={custPoints} placeholder="استبدال" value={redeemPoints || ''} onChange={(e) => setRedeemPoints(e.target.value)} />
            </div>
          )}

          <div className="totals" style={{ marginTop: 10 }}>
            <div><span>المجموع</span><span><AnimatedNumber fast value={subtotal} suffix=" ج.م" /></span></div>
            {discount > 0 && <div><span>الخصومات{coupon ? ` (${coupon.code})` : ''}</span><span style={{ color: 'var(--danger)' }}><AnimatedNumber fast value={discount} prefix="- " suffix=" ج.م" /></span></div>}
            <div><span>منه ضريبة القيمة المضافة {s.taxRate}٪ {s.taxIncluded ? '(شامل)' : '(يُضاف)'}</span><span><AnimatedNumber fast value={tax} suffix=" ج.م" /></span></div>
            <div className="grand"><span>الإجمالي المستحق</span><span><AnimatedNumber fast value={total} suffix=" ج.م" /></span></div>
            {payment === 'نقدي' && tenderedNum > 0 && <div><span>الباقي للعميل</span><b style={{ color: 'var(--green)' }}><AnimatedNumber fast value={Math.max(0, change)} suffix=" ج.م" /></b></div>}
          </div>

          <div className="field" style={{ marginTop: 10 }}>
            <label className="fl">نوع البيع</label>
            <div className="chips">
              <button type="button" className={saleMode === 'retail' ? 'on' : ''} onClick={() => switchSaleMode('retail')}>🛍️ تجزئة — سعر الرف</button>
              <button type="button" className={saleMode === 'wholesale' ? 'on' : ''} onClick={() => switchSaleMode('wholesale')}>📦 جملة — سعر الجملة</button>
            </div>
            <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 4 }}>{saleMode === 'wholesale' ? 'الأسعار بسعر الجملة المضبوط لكل صنف (والأقل من عرضٍ جارٍ يُحترم) — والصنف بلا سعر جملة يُباع بسعر الرف مع تنبيه.' : 'الأسعار بسعر الرف والعروض الجارية. نوع العميل الجملة يبدّل هنا تلقائياً.'}</div>
          </div>

          <div className="field" style={{ marginTop: 10 }}>
            <label className="fl">طريقة الدفع</label>
            <div className="chips">
              {['نقدي', 'بطاقة', 'محفظة إلكترونية', 'آجل'].map((m) => <button key={m} className={payment === m ? 'on' : ''} onClick={() => setPayment(m)}>{m}{m === 'نقدي' ? ' 💵' : m === 'بطاقة' ? ' 💳' : m === 'محفظة إلكترونية' ? ' 📱' : ' 📒'}</button>)}
            </div>
          </div>
          {payment === 'نقدي' && (
            <>
              <input className="input" inputMode="decimal" placeholder="المبلغ المُسلّم من العميل (لحساب الباقي)" value={tendered} onChange={(e) => setTendered(sanitizeMoneyInput(e.target.value))} />
              <div className="kbd-grid" style={{ marginTop: 8 }}>
                {[1, 2, 3, 4, 5, 6, 7, 8, 9, '.', 0, '⌫', 'C'].map((k) => <button key={k} onClick={() => pressKey(String(k))}>{k}</button>)}
              </div>
              <div className="row" style={{ marginTop: 8 }}>
                <span style={{ fontSize: 12, color: 'var(--muted)' }}>إكمال سريع:</span>
                {[50, 100, 200, 500].filter((v) => v >= total).map((v) => <button key={v} className="btn ghost sm" onClick={() => setTendered(String(v))}>{v}</button>)}
                <button type="button" className="btn ghost sm" onClick={() => setTendered(String(Math.ceil(total)))}>⌈المستحق⌉</button>
              </div>
            </>
          )}

          <button type="button" className={`btn block checkout-btn${cart.length ? ' glow' : ''}`} disabled={!cart.length} style={{ fontSize: 18, padding: 14, marginTop: 14 }} onClick={checkout}>✅ إتمام البيع — <span className="checkout-amt" key={Math.round(total * 100)}>{money(total)}</span></button>
          <div className="row" style={{ marginTop: 8 }}>
            <button type="button" className="btn ghost sm" style={{ flex: 1 }} onClick={holdBill}>📌 تعليق الفاتورة</button>
            <button type="button" className="btn ghost sm" style={{ flex: 1 }} onClick={() => setShowHeld(true)}>📂 المعلّقة ({held.length})</button>
            <button type="button" className="btn ghost sm" style={{ flex: 1 }} onClick={clearCart}>🧹 تفريغ</button>
          </div>
        </div>
      </div>

      {cart.length > 0 && (
        <div className="pos-sticky-bar" role="region" aria-label="إتمام البيع السريع">
          <div className="psb-amt"><span>الإجمالي · {cart.length} صنف</span><b>{money(total)}</b></div>
          <button type="button" className="btn gold psb-btn" onClick={checkout}>✅ إتمام البيع</button>
        </div>
      )}

      {lastSale && (
        <Modal title={`تمت الفاتورة ${lastSale.invoiceNo} ✅`} sub={`${lastSale.payment} · ${money(lastSale.total)}${lastSale.change > 0 ? ` · الباقي للعميل ${money(lastSale.change)}` : ''}`} onClose={() => setLastSale(null)}>
          <Receipt db={db} sale={lastSale} />
          <div className="row" style={{ justifyContent: 'center', marginTop: 14 }}>
            <InvoiceShareButtons db={db} sale={lastSale} notify={notify} />
            <button type="button" className="btn" onClick={() => printDoc('receipt', lastSale)}>🖨️ طباعة الإيصال</button>
            <button type="button" className="btn gold" onClick={() => printDoc('invoice', lastSale)}>📄 فاتورة ضريبية A4</button>
            <button type="button" className="btn ghost" onClick={() => setLastSale(null)}>فاتورة جديدة</button>
          </div>
        </Modal>
      )}

      {showHeld && (
        <Modal title="الفواتير المعلّقة" sub="استرجع أي فاتورة لإكمال البيع" onClose={() => setShowHeld(false)}>
          {held.length === 0 && <Empty icon="📂" text="لا توجد فواتير معلّقة" />}
          {held.map((h) => (
            <div key={h.id} className="spread" style={{ padding: '10px 0', borderBottom: '1px dashed var(--line)' }}>
              <span><b>{h.label}</b><br /><span style={{ fontSize: 12, color: 'var(--muted)' }}>{h.cart.length} صنف</span></span>
              <span className="row">
                <button type="button" className="btn sm" onClick={() => resumeHeld(h)}>استرجاع</button>
                <button type="button" className="btn danger sm" onClick={() => mutate((d) => { d.heldBills = (d.heldBills || []).filter((x) => x.id !== h.id); })}>حذف</button>
              </span>
            </div>
          ))}
        </Modal>
      )}

      {showCust && <QuickCustomer onClose={() => setShowCust(false)} mutate={mutate} notify={notify} onDone={(id) => { setCustomerId(id); setRedeemPoints(0); setShowCust(false); }} />}
      {showQuickProd && <QuickProduct initialBarcode={quickBarcode} initialItem={quickItem} onClose={() => { setShowQuickProd(false); setQuickBarcode(''); setQuickItem(null); }} db={db} mutate={mutate} notify={notify} onDone={(p) => { setShowQuickProd(false); setQuickBarcode(''); setQuickItem(null); addToCart(p); }} />}
      {pinGate && <PinPromptModal hash={db.settings.managerPinHash} title="👨‍💼 اعتماد المدير — خصم حساس" sub={`نسبة الخصم (${num(subtotal > 0 ? ((couponDisc + manual) / subtotal) * 100 : 0, 0)}٪) تتجاوز حد الاعتماد (${num(Number(db.settings.sensitiveDiscountPct) || 30, 0)}٪) — أدخل رقم المدير للمتابعة.`} onClose={() => setPinGate(false)} onUpgrade={upgradeManagerPin(mutate)} onSuccess={() => { setPinGate(false); checkout(true); }} />}
      {creditGate && <PinPromptModal hash={db.settings.managerPinHash} title="👨‍💼 اعتماد المدير — تجاوز حد الائتمان" sub="هذا البيع الآجل يتجاوز حد ائتمان العميل — أدخل رقم المدير للتنفيذ وتوثيق التجاوز بالفاتورة." onClose={() => setCreditGate(false)} onUpgrade={upgradeManagerPin(mutate)} onSuccess={() => { setCreditGate(false); checkout(true); }} />}
      {wsGate && <PinPromptModal hash={db.settings.managerPinHash} title="👨‍💼 اعتماد المدير — بيع بالجملة" sub="إعداد المتجر يشترط اعتماد المدير لإتمام البيع بالجملة — أدخل رقم المدير للمتابعة." onClose={() => setWsGate(false)} onUpgrade={upgradeManagerPin(mutate)} onSuccess={() => { setWsGate(false); checkout(true); }} />}
      {scanCam && <CameraScan db={db} onClose={() => setScanCam(false)} onFound={(p, qty = 1) => { scanFeedback(); addToCart(p, qty); notify(qty !== 1 ? `⚖️ باركود ميزان: ${p.name} × ${qty}` : `تم مسح: ${p.name}`); }} notify={notify} />}
    </div>
  );
}

function QuickCustomer({ onClose, mutate, notify, onDone }) {
  const [f, setF] = useState({ name: '', phone: '' });
  return (
    <Modal title="عميل جديد سريع" sub="سيظهر فوراً في شاشة الكاشير" onClose={onClose}>
      <div className="form-grid">
        <div className="field"><label className="fl">الاسم *</label><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
        <div className="field"><label className="fl">الموبايل</label><input className="input" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></div>
      </div>
      <button type="button" className="btn block" onClick={() => {
        if (!f.name.trim()) return notify('اكتب اسم العميل', 'err');
        const id = uid('cus');
        mutate((d) => d.customers.push({ id, name: f.name.trim(), phone: f.phone.trim(), address: '', balance: 0, points: 0, lifetime: 0, creditLimit: 0, active: true, lastPurchase: '', notes: '' }));
        notify('تمت إضافة العميل ✅'); onDone(id);
      }}>حفظ العميل</button>
    </Modal>
  );
}

function QuickProduct({ onClose, db, mutate, notify, onDone, initialBarcode = '', initialItem = null }) {
  const INIT_UNITS = ['قطعة', 'علبة', 'كيس', 'زجاجة', 'كانز', 'كجم', 'لتر', 'طبق', 'ربطة'];
  const initCatId = (() => {
    if (initialItem?.cat) { const hit = db.categories.find((c) => c.name.trim() === String(initialItem.cat).trim()); if (hit) return hit.id; }
    return db.categories[0]?.id || '';
  })();
  const [f, setF] = useState({
    name: initialItem?.name || '', barcode: initialBarcode || initialItem?.bc || '',
    price: initialItem?.retail ?? '', cost: initialItem?.wholesale ?? '', stock: '1',
    unit: INIT_UNITS.includes(initialItem?.unit) ? initialItem.unit : 'قطعة',
    categoryId: initCatId, icon: initialItem?.icon || '📦',
  });
  return (
    <Modal title="إضافة صنف سريع من الكاشير" sub={initialItem ? `📚 وُجد في الكتالوج الجاهز (${initialItem.brand || 'بدون ماركة'} · ${initialItem.cat}) — راجِع البيانات ثم احفظ` : 'مفيد عند مسح باركود غير مسجل'} onClose={onClose}>
      <div className="form-grid">
        <div className="field"><label className="fl">اسم الصنف *</label><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
        <div className="field"><label className="fl">الباركود</label><input className="input" value={f.barcode} onChange={(e) => setF({ ...f, barcode: e.target.value })} /></div>
        <div className="field"><label className="fl">سعر البيع *</label><input className="input" type="number" min="0" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} /></div>
        <div className="field"><label className="fl">سعر الشراء</label><input className="input" type="number" min="0" value={f.cost} onChange={(e) => setF({ ...f, cost: e.target.value })} /></div>
        <div className="field"><label className="fl">الكمية الابتدائية</label><input className="input" type="number" min="0" value={f.stock} onChange={(e) => setF({ ...f, stock: e.target.value })} /></div>
        <div className="field"><label className="fl">الوحدة</label>
          <select className="select" value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })}>{['قطعة', 'علبة', 'كيس', 'زجاجة', 'كجم', 'لتر', 'طبق', 'ربطة'].map((u) => <option key={u}>{u}</option>)}</select>
        </div>
        <div className="field"><label className="fl">التصنيف</label>
          <select className="select" value={f.categoryId} onChange={(e) => setF({ ...f, categoryId: e.target.value })}>{db.categories.map((c) => <option key={c.id} value={c.id}>{c.icon} {c.name}</option>)}</select>
        </div>
      </div>
      <button type="button" className="btn block" onClick={() => {
        const price = parseFloat(f.price);
        const cost = parseFloat(f.cost) || 0;
        const stock = parseFloat(f.stock) || 0;
        const barcode = f.barcode.trim();
        if (!f.name.trim()) return notify('اكتب اسم الصنف', 'err');
        if (!(price > 0)) return notify('اكتب سعر بيع صحيح أكبر من صفر', 'err');
        if (cost < 0 || stock < 0) return notify('سعر الشراء والكمية لا يمكن أن يكونا سالبين', 'err');
        if (barcode && db.products.some((x) => x.barcode === barcode)) return notify('هذا الباركود مسجل لصنف آخر بالفعل', 'err');
        const p = { id: uid('p'), name: f.name.trim(), barcode: barcode || String(Date.now()).slice(-8), sku: '', categoryId: f.categoryId, brand: initialItem?.brand || '', unit: f.unit, cost, price, wholesale: 0, stock, minStock: 3, expiry: '', supplierId: '', icon: f.icon || '📦', active: true };
        mutate((d) => d.products.push(p));
        if (stock > 0) { notify('تمت إضافة الصنف وإضافته للسلة ✅'); onDone(p); }
        else { notify('تمت إضافة الصنف للكتالوج — المخزون صفر فلم يُضف للسلة'); onClose(); }
      }}>حفظ وإضافة للسلة</button>
    </Modal>
  );
}

function CameraScan({ db, onClose, onFound, notify }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const lastCodeRef = useRef({ raw: '', at: 0 });
  const [err, setErr] = useState('');
  const [detected, setDetected] = useState('');
  const [qrOnly, setQrOnly] = useState(false);
    const handleCode = (raw) => {
      const code = String(raw || '').trim();
      if (!code) return;
      const now = Date.now();
      if (code === lastCodeRef.current.raw && now - lastCodeRef.current.at < 3000) return;
      lastCodeRef.current = { raw: code, at: now };
      const gs1Hit = resolveGS1Scan(code, db.products);
      if (gs1Hit) {
        const gExp = gs1Hit.gs1.expiry && gs1Hit.gs1.expiry < todayStr();
        onFound(gs1Hit.product, gs1Hit.gs1.netWeightKg || 1);
        if (gExp) notify(`⚠️ GS1: ${gs1Hit.product.name} منتهي الصلاحية ${gs1Hit.gs1.expiry}`, 'err');
        onClose(); return;
      }
      const sc3 = decodeScaleBarcode(code, db.products);
      if (sc3) { onFound(sc3.product, sc3.qty); onClose(); return; }
      const p = resolveProductByCode(code, db.products);
      if (p) { onFound(p); onClose(); return; }
      const tlv = decodeEgyptianInvoiceQR(code);
      if (tlv) {
        setDetected(`📄 QR فاتورة إلكترونية — البائع: ${tlv.seller || '—'} · الرقم الضريبي: ${tlv.taxId || '—'} · التاريخ: ${tlv.date || '—'} · الإجمالي: ${tlv.total} ج.م · الضريبة: ${tlv.vat} ج.م`);
        notify('تم مسح QR فاتورة إلكترونية (ليس كود صنف)');
      } else {
        setDetected(`الكود الممسوح: ${code.slice(0, 120)}`);
        notify('الكود غير مسجل كصنف — أضفه بـ«صنف سريع» ثم أعد مسحه');
      }
    };

  // مسح من صورة ثابتة: يغطي المتصفحات بلا BarcodeDetector حي (مكتبي) — يفك الباركود الخطي وQR من ملف الصورة
  const scanImageFile = async (file) => {
    if (!file) return;
    try {
      setDetected('جارٍ فحص الصورة بحثاً عن باركود أو QR…');
      let code = '';
      if ('BarcodeDetector' in window) {
        try {
          const bmp = await createImageBitmap(file);
          const wanted = ['qr_code', 'ean_13', 'ean_8', 'code_128', 'code_39', 'upc_a', 'upc_e', 'codabar', 'itf'];
          let formats = wanted;
          if (window.BarcodeDetector.getSupportedFormats) { const sup = await window.BarcodeDetector.getSupportedFormats(); formats = wanted.filter((f) => sup.includes(f)); }
          if (formats.length) { const det = new window.BarcodeDetector({ formats }); const codes = await det.detect(bmp); if (codes?.length) code = codes[0].rawValue; }
          try { bmp.close?.(); } catch { }
        } catch { }
      }
      if (!code) {
        const url = URL.createObjectURL(file);
        try {
          const img = new Image();
          await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
          const cvs = document.createElement('canvas'); cvs.width = img.naturalWidth; cvs.height = img.naturalHeight;
          const cx = cvs.getContext('2d', { willReadFrequently: true }); cx.drawImage(img, 0, 0);
          const idata = cx.getImageData(0, 0, cvs.width, cvs.height);
          const r = jsQR(idata.data, idata.width, idata.height, { inversionAttempts: 'attemptBoth' });
          if (r?.data) code = r.data;
        } finally { URL.revokeObjectURL(url); }
      }
      if (code) handleCode(code);
      else { setDetected('لم يُعثر على باركود أو QR مقروء في هذه الصورة — جرّب صورة أوضح بإضاءة أفضل ومن مسافة أقرب'); notify('لم يُقرأ أي كود من الصورة', 'err'); }
    } catch { setDetected('تعذّر قراءة الصورة المختارة — جرّب ملف صورة آخر'); }
  };

  // مسح ملصقات NFC (Web NFC): قراءة نصية تُعامَل ككود ممسوح — تظهر فقط حيث يدعمها الجهاز (أندرويد كروم)
  const startNfc = async () => {
    try {
      const reader = new window.NDEFReader();
      await reader.scan();
      setDetected('📶 جاهز لمسح NFC — قرّب الملصق/البطاقة من ظهر الجهاز…');
      reader.addEventListener('reading', (ev) => {
        for (const rec of ev.message?.records || []) {
          try { const txt = new TextDecoder().decode(rec.data); if (txt) { handleCode(txt); return; } } catch { }
        }
        setDetected('تمت قراءة ملصق NFC بلا محتوى نصي مقروء');
      });
    } catch { setDetected('قراءة NFC غير متاحة في هذا المتصفح/الجهاز — استخدم الكاميرا أو الصورة'); }
  };

  useEffect(() => {
    let alive = true; let raf;
    (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (!alive) { stream.getTracks().forEach((t) => t.stop()); return; }
        streamRef.current = stream;
        if (videoRef.current) { videoRef.current.srcObject = stream; await videoRef.current.play(); }
        if (!alive) return;
        let detector = null;
        if ('BarcodeDetector' in window) {
          try {
            const wanted = ['qr_code', 'ean_13', 'ean_8', 'code_128', 'code_39', 'upc_a', 'upc_e', 'codabar', 'itf'];
            let formats = wanted;
            if (window.BarcodeDetector.getSupportedFormats) {
              const supported = await window.BarcodeDetector.getSupportedFormats();
              formats = wanted.filter((f) => supported.includes(f));
            }
            if (formats.length) detector = new window.BarcodeDetector({ formats });
          } catch { detector = null; }
        }
        if (!detector) setQrOnly(true);
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        let lastTry = 0;
        const loop = async () => {
          if (!alive || !videoRef.current) return;
          const now = performance.now();
          if (now - lastTry > 150) {
            lastTry = now;
            try {
              if (detector) {
                const codes = await detector.detect(videoRef.current);
                if (codes?.length) handleCode(codes[0].rawValue);
              } else if (videoRef.current.readyState >= 2 && videoRef.current.videoWidth) {
                canvas.width = videoRef.current.videoWidth;
                canvas.height = videoRef.current.videoHeight;
                ctx.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
                const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
                const res = jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' });
                if (res?.data) handleCode(res.data);
              }
            } catch {  }
          }
          if (alive) raf = requestAnimationFrame(loop);
        };
        loop();
      } catch { if (alive) setErr('تعذّر فتح الكاميرا — تأكد من منح إذن الكاميرا في إعدادات المتصفح/التطبيق.'); }
    })();
    return () => { alive = false; cancelAnimationFrame(raf); streamRef.current?.getTracks().forEach((t) => t.stop()); streamRef.current = null; };
  }, []);
  return (
    <Modal title="📷 مسح باركود / QR بالكاميرا" sub="وجّه الكاميرا نحو باركود أو QR الصنف — سيُضاف للسلة تلقائياً عند التعرف عليه" onClose={onClose}>
      {err ? <div className="alertbox warn">{err}</div> : <video ref={videoRef} style={{ width: '100%', borderRadius: 14, background: '#000' }} muted playsInline />}
      {qrOnly && !err && <div className="alertbox warn" style={{ marginTop: 10 }}>ℹ️ هذا المتصفح/التطبيق لا يدعم مسح الباركود الخطي بالكاميرا — المسح هنا لـQR فقط. للباركود الخطي استخدم قارئ USB/بلوتوث أو البحث.</div>}
      {detected && <div className="alertbox warn" style={{ marginTop: 10, wordBreak: 'break-all' }}>{detected}</div>}
      <label className="btn ghost block" style={{ marginTop: 10, cursor: 'pointer' }}>🖼️ أو امسح من صورة على الجهاز (باركود خطي / QR)
        <input type="file" accept="image/*" style={{ display: 'none' }} aria-label="مسح باركود من صورة" onChange={(ev) => { scanImageFile(ev.target.files?.[0]); ev.target.value = ''; }} />
      </label>
      {typeof window !== 'undefined' && 'NDEFReader' in window && <button type="button" className="btn ghost block" style={{ marginTop: 10 }} onClick={startNfc}>📶 مسح ملصق NFC</button>}
      <button type="button" className="btn ghost block" style={{ marginTop: 10 }} onClick={onClose}>إغلاق الكاميرا</button>
    </Modal>
  );
}
