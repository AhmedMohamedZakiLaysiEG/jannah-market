import { verifySecret, needsUpgrade } from '../lib/auth.js';
import { useEffect, useLayoutEffect, useId, useRef, useState, isValidElement, cloneElement } from 'react';
import { motion } from 'motion/react';
import NumberFlow from '@number-flow/react';
import { nfTiming, SPRING, EASE } from '../lib/motion.js';
import jsQR from 'jsqr';
import JsBarcode from 'jsbarcode';
import { gtinCheckDigitValid } from '../lib/gs1.js';
import { money, num, fmtDateTime } from '../lib/utils.js';
import { SYNC_API_URL } from '../lib/sync.js';
import { renderInvoiceImageBlob, shareInvoiceImage, downloadInvoiceImage, copyInvoiceText, whatsappInvoiceLink } from '../lib/invoiceImage.js';
import { parseCloudActions } from '../lib/assistant.js';

// مكدّس المودالات: Escape يغلق الأعلى فقط — المودالات المتداخلة (صنف جديد داخل أمر الشراء، مسح داخل نموذج) لا تُغلق معاً
const modalStack = [];
let modalSeq = 0;
export function Modal({ title, sub, onClose, children, wide }) {
  const modalIdRef = useRef(0);
  const boxRef = useRef(null);
  if (modalIdRef.current === 0) modalIdRef.current = ++modalSeq;
  const [leaving, setLeaving] = useState(false);
  const closingRef = useRef(false);
  const requestClose = () => {
    if (!onClose || closingRef.current) return;
    closingRef.current = true;
    setLeaving(true);
    setTimeout(() => onClose?.(), 185);
  };
  const closeRef = useRef(requestClose);
  closeRef.current = requestClose;
  const [isMobileSheet] = useState(() => typeof matchMedia !== 'undefined' && matchMedia('(max-width: 860px)').matches);
  useEffect(() => {
    const id = modalIdRef.current;
    modalStack.push(id);
    const prevFocus = document.activeElement;
    const box = boxRef.current;
    const focusables = () => (box ? [...box.querySelectorAll('button:not([disabled]),input:not([disabled]),select,textarea,a[href],[tabindex]:not([tabindex="-1"])')].filter((el) => el.offsetParent !== null || el === document.activeElement) : []);
    const f = focusables();
    const prefer = f.find((el) => ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)) || f[0];
    if (prefer) prefer.focus(); else box?.focus?.();
    const onKey = (e) => {
      if (e.key === 'Escape' && modalStack[modalStack.length - 1] === id) { closeRef.current?.(); return; }
      if (e.key === 'Tab' && box) {
        const list = focusables();
        if (!list.length) return;
        const first = list[0], last = list[list.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      const ix = modalStack.indexOf(id);
      if (ix >= 0) modalStack.splice(ix, 1);
      try { prevFocus?.focus?.(); } catch { /* noop */ }
    };
  }, [onClose]);
  const sheet = isMobileSheet;
  return (
    <motion.div className="overlay" initial={{ opacity: 0 }} animate={{ opacity: leaving ? 0 : 1 }} transition={{ duration: leaving ? 0.18 : 0.2, ease: EASE.inOut }} onMouseDown={(e) => { if (e.target === e.currentTarget) requestClose(); }}>
      <motion.div ref={boxRef} tabIndex={-1} className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true"
        initial={{ opacity: 0, y: sheet ? 44 : 16, scale: sheet ? 1 : 0.97 }}
        animate={leaving ? { opacity: 0, y: sheet ? 26 : 8, scale: sheet ? 1 : 0.98 } : { opacity: 1, y: 0, scale: 1 }}
        transition={leaving ? { duration: 0.18, ease: EASE.inOut } : SPRING.panel}>
        <div className="spread">
          <div>
            <h3>{title}</h3>
            {sub && <div className="msub">{sub}</div>}
          </div>
          <button type="button" className="btn ghost sm" onClick={requestClose} aria-label="إغلاق">✕ إغلاق</button>
        </div>
        <div className="stagger modal-body">{children}</div>
      </motion.div>
    </motion.div>
  );
}

export function PinPromptModal({ hash, title = 'اعتماد المدير مطلوب 👨‍💼', sub = 'هذه العملية حساسة وتتطلب رقم المدير السري (فصل مهام مؤسسي).', onSuccess, onClose, onUpgrade }) {
  const [pin, setPin] = useState('');
  const [err, setErr] = useState('');
  const [shakeKey, setShakeKey] = useState(0);
  const [fails, setFails] = useState(0);
  const [coolUntil, setCoolUntil] = useState(0);
  const [now, setNow] = useState(Date.now());
  const cooling = coolUntil > now;
  useEffect(() => {
    if (!cooling) return undefined;
    const iv = setInterval(() => setNow(Date.now()), 400);
    return () => clearInterval(iv);
  }, [cooling]);
  const submit = (e) => {
    e.preventDefault();
    if (cooling) return;
    if (verifySecret(pin, hash)) {
      // ترحيل شفاف لهاش المدير القديم عند إثبات معرفته
      if (onUpgrade && needsUpgrade(hash)) onUpgrade(pin);
      onSuccess && onSuccess();
      return;
    }
    const nf = fails + 1;
    setFails(nf);
    setErr(nf >= 5 ? '⛔ محاولات فاشلة متتالية — تم إيقاف الاعتماد مؤقتاً ٣٠ ثانية' : 'الرقم السري للمدير غير صحيح — حاول مرة أخرى');
    if (nf >= 5) { setCoolUntil(Date.now() + 30000); setNow(Date.now()); }
    setShakeKey((k) => k + 1);
    setPin('');
  };
  return (
    <Modal title={title} sub={sub} onClose={onClose}>
      <form onSubmit={submit}>
        <div key={shakeKey} className={shakeKey ? 'shake-x' : ''}>
          <Field label="الرقم السري للمدير">
            <input className="input" type="password" inputMode="text" autoComplete="off" placeholder="رقم المدير السري" disabled={cooling} value={pin} onChange={(e) => { setPin(e.target.value); setErr(''); }} />
          </Field>
        </div>
        {cooling && <div className="alertbox warn" style={{ marginTop: 8 }}>🛡️ إيقاف مؤقت ضد التخمين — تبقّى <b>{Math.max(0, Math.ceil((coolUntil - now) / 1000))}</b> ثانية</div>}
        {err && !cooling && <div className="alertbox warn" style={{ marginTop: 8 }}>{err}</div>}
        <div className="row" style={{ marginTop: 14 }}>
          <button type="submit" className="btn gold" disabled={cooling}>👨‍💼 اعتماد وتنفيذ</button>
          <button type="button" className="btn ghost" onClick={onClose}>إلغاء</button>
        </div>
      </form>
    </Modal>
  );
}

export function ConfirmButton({ label = 'حذف', className = 'btn danger sm', title = 'تأكيد الحذف', text = 'هل أنت متأكد؟ لا يمكن التراجع.', onConfirm }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} aria-label={title} onClick={() => setOpen(true)}>{label}</button>
      {open && (
        <Modal title={title} sub={text} onClose={() => setOpen(false)}>
          <div className="alertbox warn">⚠️ سيتم تنفيذ الإجراء فوراً ولا يمكن التراجع عنه.</div>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn ghost" onClick={() => setOpen(false)}>إلغاء</button>
            <button type="button" className="btn danger" onClick={() => { setOpen(false); onConfirm(); }}>نعم، تأكيد</button>
          </div>
        </Modal>
      )}
    </>
  );
}

// رقم متحرك (NumberFlow 2.64): أرقام_localized بنفس تنسيق المال الحالي، يحترم تقليل الحركة ذاتياً
export function AnimatedNumber({ value, prefix = '', suffix = '', decimals, format, fast = false, className }) {
  const v = Number(value);
  if (!Number.isFinite(v)) return <span className={className}>{String(value ?? '')}</span>;
  const minF = decimals ?? (Number.isInteger(v) ? 0 : 2);
  const fmt = format || { minimumFractionDigits: minF, maximumFractionDigits: decimals ?? 2 };
  return <NumberFlow className={className} value={v} locales="en-US" format={fmt} prefix={prefix} suffix={suffix} {...nfTiming(fast)} />;
}

// تحليل نص منسق مسبقاً (مثل money(...)) إلى (بادئة، قيمة، لاحقة) — تُبقي واجهات الاستدعاء كما هي
function splitFormatted(str) {
  const s = String(str ?? '');
  const m = /-?[\d,]*\.?\d+/.exec(s);
  if (!m) return null;
  return {
    pre: s.slice(0, m.index),
    val: parseFloat(m[0].replace(/,/g, '')),
    suf: s.slice(m.index + m[0].length),
    dec: m[0].includes('.') ? Math.min(2, (m[0].split('.')[1] || '').length) : 0,
  };
}

export function Stat({ label, value, hint, icon, cls = '', onClick, spark }) {
  const statId = useId().replace(/[^a-zA-Z0-9]/g, '');
  const parts = splitFormatted(value);
  const shown = parts
    ? <AnimatedNumber value={parts.val} prefix={parts.pre} suffix={parts.suf} decimals={parts.dec} />
    : String(value ?? '');
  const clickable = typeof onClick === 'function';
  const sparkSvg = (() => {
    if (!Array.isArray(spark) || spark.length < 2) return null;
    const W = 100, H = 32, P = 3;
    const vals = spark.map((v) => Number(v) || 0);
    const min = Math.min(0, ...vals);
    const max = Math.max(...vals, min + 1);
    const pts = vals.map((v, i) => [Math.round((i / (vals.length - 1)) * W), Math.round(H - P - ((v - min) / (max - min)) * (H - P * 2))]);
    const line = pts.map((pt, i) => `${i === 0 ? 'M' : 'L'}${pt[0]},${pt[1]}`).join(' ');
    const area = `${line} L${W},${H} L0,${H} Z`;
    const last = pts[pts.length - 1];
    return (
      <svg className="stat-spark" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id={`spark-${statId}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="currentColor" stopOpacity="0.45" />
            <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path className="spark-area" d={area} fill={`url(#spark-${statId})`} />
        <path className="spark-line" pathLength="100" d={line} />
        {last && (
          <g className="spark-pulse">
            <circle className="spark-dot" cx={last[0]} cy={last[1]} r="3.4" />
            <circle className="spark-ring" cx={last[0]} cy={last[1]} r="3.4" />
          </g>
        )}
        <polyline className="spark-grid" points={`0,${H / 2} ${W},${H / 2}`} />
      </svg>
    );
  })();
  return (
    <div
      className={`stat ${cls}${clickable ? ' clickable' : ''}${sparkSvg ? ' has-spark' : ''}`}
      {...(clickable ? {
        role: 'button', tabIndex: 0, title: 'اضغط للانتقال للقسم المختص',
        onClick,
        onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(); } },
      } : {})}
    >
      <div className="lbl">{label}</div>
      <div className="val">{shown}</div>
      {hint && <div className="hint">{hint}</div>}
      {sparkSvg}
      {icon && <div className="big-ic">{icon}</div>}
    </div>
  );
}

export function Empty({ icon = '📭', text = 'لا توجد نتائج' }) {
  return <div className="empty"><div style={{ fontSize: 40 }}>{icon}</div><div>{text}</div></div>;
}

// حلقة تقدم حيوية دائرية: تناسب الأهداف ومؤشرات الصحة والنسب
export function ProgressRing({ value = 0, max = 100, size = 72, thickness = 8, color = 'var(--green)', track = 'var(--line)', label, sub, icon }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const r = (size - thickness) / 2;
  const circ = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, max > 0 ? (value / max) * 100 : 0));
  const offset = circ * (1 - pct / 100);
  const reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const numM = label !== undefined && label !== null ? /-?[\d,]*\.?\d+/.exec(String(label)) : null;
  const target = numM ? parseFloat(numM[0].replace(/,/g, '')) : NaN;
  const [disp, setDisp] = useState(0);
  useEffect(() => {
    if (!Number.isFinite(target)) { setDisp(0); return; }
    if (reduced) { setDisp(target); return; }
    const start = performance.now();
    const dur = 900;
    let raf = 0;
    const step = (t) => {
      const k = Math.max(0, Math.min(1, (t - start) / dur));
      const e = 1 - Math.pow(1 - k, 3);
      setDisp(target * e);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, reduced]);
  const shownLabel = (numM && Number.isFinite(target))
    ? String(label).replace(numM[0], (Math.round(disp * Math.pow(10, 2)) / Math.pow(10, 2)).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 }))
    : label;
  return (
    <div className="prog-ring" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <defs>
          <linearGradient id={`ring-${id}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={color} />
            <stop offset="100%" stopColor="var(--gold)" />
          </linearGradient>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={track} strokeWidth={thickness} />
        <circle
          className="prog-ring-fg"
          cx={size / 2} cy={size / 2} r={r} fill="none"
          stroke={`url(#ring-${id})`} strokeWidth={thickness} strokeLinecap="round"
          strokeDasharray={circ}
          strokeDashoffset={reduced ? offset : circ}
          style={{ transition: 'stroke-dashoffset 1s var(--ease-out)', transform: 'rotate(-90deg)', transformOrigin: 'center' }}
        />
        {!reduced && <circle className="prog-ring-dot" cx={size / 2} cy={size / 2} r={r} fill="none" stroke={`url(#ring-${id})`} strokeWidth={thickness} strokeLinecap="round" strokeDasharray={circ} strokeDashoffset={offset} style={{ transition: 'stroke-dashoffset 1s var(--ease-out)', transform: 'rotate(-90deg)', transformOrigin: 'center' }} />}
      </svg>
      <div className="prog-ring-center">
        {icon && <span className="prog-ring-ic">{icon}</span>}
        {label !== undefined && <b className="prog-ring-val">{shownLabel}</b>}
        {sub && <small className="prog-ring-sub">{sub}</small>}
      </div>
    </div>
  );
}

// شريط تقدم متحرك حيوي: تناسب النسب والمؤشرات
export function AnimatedBar({ value = 0, max = 100, height = 10, color = 'var(--green)', label, showPct = true }) {
  const pct = Math.max(0, Math.min(100, max > 0 ? (value / max) * 100 : 0));
  const reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const [dispPct, setDispPct] = useState(0);
  useEffect(() => {
    if (reduced) { setDispPct(pct); return; }
    const start = performance.now();
    const dur = 800;
    let raf = 0;
    const step = (t) => {
      const k = Math.max(0, Math.min(1, (t - start) / dur));
      const e = 1 - Math.pow(1 - k, 3);
      setDispPct(pct * e);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [pct, reduced]);
  return (
    <div className="anim-bar">
      <div className="anim-bar-track" style={{ height }} role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
        <div className="anim-bar-fill" style={{ width: '0%' }} ref={(el) => { if (el) requestAnimationFrame(() => { el.style.width = pct + '%'; }); }}>
          <span className="anim-bar-shine" style={{ background: `linear-gradient(90deg, ${color}, var(--gold))` }} />
        </div>
      </div>
      {(label || showPct) && (
        <div className="anim-bar-tx">
          {label && <span>{label}</span>}
          {showPct && <b style={{ color }}>{Math.round(dispPct)}٪</b>}
        </div>
      )}
    </div>
  );
}

// بطاقة إحصاء ديناميكية معزّزة: تدعم spark وحلقة تقدم وأيقونات نبضية
export function StatTile({ label, value, hint, icon, cls = '', onClick, spark, ring }) {
  const clickable = typeof onClick === 'function';
  const valParts = splitFormatted(value);
  return (
    <div
      className={`stat tile-stat ${cls}${clickable ? ' clickable' : ''}`}
      role={clickable ? 'button' : undefined}
      tabIndex={clickable ? 0 : undefined}
      title={clickable ? 'اضغط للانتقال للقسم المختص' : undefined}
      onClick={clickable ? onClick : undefined}
      onKeyDown={clickable ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(); } } : undefined}
    >
      <div className="lbl">{label}</div>
      {ring !== undefined ? (
        <div className="tile-ring-wrap">
          <ProgressRing value={ring.value} max={ring.max || 100} size={ring.size || 64} color={ring.color} label={ring.label} sub={ring.sub} icon={ring.icon} />
        </div>
      ) : (
        <div className="val">{valParts ? <AnimatedNumber value={valParts.val} prefix={valParts.pre} suffix={valParts.suf} decimals={valParts.dec} /> : value}</div>
      )}
      {hint && <div className="hint">{hint}</div>}
      {spark && <Sparkline data={spark} />}
      {icon && <div className="big-ic">{icon}</div>}
    </div>
  );
}

// رسم sparkline متقدم متكامل
export function Sparkline({ data, color = 'currentColor', height = 32, width = 100 }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  if (!Array.isArray(data) || data.length < 2) return null;
  const P = 3;
  const vals = data.map((v) => Number(v) || 0);
  const min = Math.min(0, ...vals);
  const max = Math.max(...vals, min + 1);
  const pts = vals.map((v, i) => [Math.round((i / (vals.length - 1)) * width), Math.round(height - P - ((v - min) / (max - min)) * (height - P * 2))]);
  const line = pts.map((pt, i) => `${i === 0 ? 'M' : 'L'}${pt[0]},${pt[1]}`).join(' ');
  const area = `${line} L${width},${height} L0,${height} Z`;
  const last = pts[pts.length - 1];
  return (
    <svg className="stat-spark" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true" style={{ color }}>
      <defs>
        <linearGradient id={`spk-${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.4" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path className="spark-area" d={area} fill={`url(#spk-${id})`} />
      <path className="spark-line" pathLength="100" d={line} />
      <circle className="spark-dot" cx={last[0]} cy={last[1]} r="3.4" />
      <circle className="spark-ring" cx={last[0]} cy={last[1]} r="3.4" />
    </svg>
  );
}

export function Field({ label, children, span, hint }) {
  const autoId = useId().replace(/[^a-zA-Z0-9]/g, '');
  const fieldId = 'f' + autoId;
  let child = children;
  try {
    if (isValidElement(children) && !children.props.id) child = cloneElement(children, { id: fieldId });
  } catch { child = children; }
  return (
    <div className="field" style={span ? { gridColumn: '1 / -1' } : undefined}>
      <label className="fl" htmlFor={fieldId}>{label}</label>
      {child}
      {hint && <div className="field-hint">{hint}</div>}
    </div>
  );
}

// مفتاح تجزئة (Segmented Control): خيارات قصيرة متجاورة — أساس تفضيلات الواجهة والإعدادات السريعة
export function Segmented({ options = [], value, onChange, ariaLabel }) {
  const wrapRef = useRef(null);
  const btnRefs = useRef(new Map());
  const [thumb, setThumb] = useState(null);
  const measure = () => {
    const wrap = wrapRef.current; if (!wrap) return;
    const btn = [...btnRefs.current.values()].find((b) => b && b.getAttribute('aria-pressed') === 'true');
    if (!btn) { setThumb(null); return; }
    setThumb({ x: btn.offsetLeft, w: btn.offsetWidth });
  };
  useLayoutEffect(measure, [value, options]);
  useEffect(() => {
    const wrap = wrapRef.current; if (!wrap || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => measure());
    ro.observe(wrap);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={wrapRef} className="seg-ctl" role="group" aria-label={ariaLabel || 'خيارات'}>
      {thumb && <span className="seg-thumb" aria-hidden="true" style={{ width: thumb.w, transform: `translateX(${thumb.x}px)` }} />}
      {options.map((o) => {
        const v = (o && typeof o === 'object') ? o.value : o;
        const lbl = (o && typeof o === 'object') ? o.label : o;
        const sel = value === v;
        return (
          <button key={String(v)} type="button" ref={(el) => { if (el) btnRefs.current.set(String(v), el); else btnRefs.current.delete(String(v)); }} className={`seg-btn${sel ? ' sel' : ''}`} aria-pressed={sel} onClick={() => onChange?.(v)}>{lbl}</button>
        );
      })}
    </div>
  );
}

export function Barcode({ code, height = 44 }) {
  // باركود حقيقي قابل للمسح فعلياً (JsBarcode): EAN13 عند صحة خانة التحقق، UPC لـ12 رقماً، وإلا CODE128
  const ref = useRef(null);
  const text = String(code ?? '');
  useEffect(() => {
    if (!ref.current || !text) return;
    const is13 = /^\d{13}$/.test(text) && gtinCheckDigitValid(text);
    const is12 = /^\d{12}$/.test(text) && gtinCheckDigitValid(`0${text}`);
    const opts = { height, width: 2, displayValue: false, margin: 0, background: '#ffffff', lineColor: '#111111' };
    try { JsBarcode(ref.current, text, { ...opts, format: is13 ? 'EAN13' : is12 ? 'UPC' : 'CODE128' }); }
    catch { try { JsBarcode(ref.current, text, { ...opts, format: 'CODE128' }); } catch { } }
  }, [text, height]);
  return <svg ref={ref} width="100%" preserveAspectRatio="none" style={{ maxWidth: 210, height }} aria-label={`barcode ${text}`} role="img" />;
}

const partyName = (db, id, list) => list.find((x) => x.id === id)?.name || '';
const isReturn = (sale) => sale.type === 'return';
const taxIncludedOf = (db, sale) => (sale.taxIncluded !== undefined ? sale.taxIncluded : db.settings.taxIncluded);
const payLineOf = (sale) => {
  if (sale.tendered > 0) return `المُسلّم ${money(sale.tendered)} · الباقي ${money(sale.change)}`;
  if (sale.payment === 'آجل') return isReturn(sale) ? 'آجل — يُخصم من مستحق العميل' : 'آجل — يُسجّل على حساب العميل';
  return money(sale.total);
};

export function Receipt({ db, sale }) {
  const s = db.settings;
  const customer = partyName(db, sale.customerId, db.customers);
  const cashier = partyName(db, sale.cashierId, db.employees);
  const included = taxIncludedOf(db, sale);
  return (
    <div className="receipt">
      <div style={{ textAlign: 'center' }}><img className="receipt-logo" src="./logo.png" alt="جنة ماركت" /></div>
      <h4>{s.storeName}</h4>
      {isReturn(sale) && <div style={{ textAlign: 'center', fontWeight: 900, color: '#b91c1c', border: '1.5px solid #b91c1c', borderRadius: 8, padding: '3px 8px', marginTop: 4 }}>⚠️ إيصال مرتجع بيع</div>}
      <div className="c">
        {s.address}<br />
        تليفون: {s.phone} {s.taxId && <><br />رقم ضريبي: {s.taxId}</>}
      </div>
      <div className="dash" />
      <div className="spread" style={{ fontSize: 12 }}>
        <span>فاتورة: {sale.invoiceNo}</span><span>{fmtDateTime(sale.date)}</span>
      </div>
      <div className="spread" style={{ fontSize: 12 }}>
        <span>الكاشير: {cashier || '—'}</span><span>{customer ? `العميل: ${customer}` : 'زبون عابر'}</span>
      </div>
      <div className="spread" style={{ fontSize: 12 }}>
        <span>نوع البيع</span><span>{sale.saleType === 'wholesale' ? '📦 جملة — سعر الجملة' : '🛍️ تجزئة — سعر الرف'}</span>
      </div>
      <div className="dash" />
      <table>
        <tbody>
          {sale.items.map((it, i) => (
            <tr key={i}>
              <td style={{ width: '52%' }}>{it.name}<br /><span style={{ color: '#555', fontSize: 11 }}>{num(it.qty, 2)} × {money(it.price)}</span></td>
              <td style={{ textAlign: 'left', fontWeight: 700 }}>{money(it.qty * it.price)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="dash" />
      <div className="spread"><span>المجموع</span><b>{money(sale.subtotal)}</b></div>
      {sale.discount > 0 && <div className="spread"><span>خصم {sale.couponCode ? `(${sale.couponCode})` : ''}</span><b>- {money(sale.discount)}</b></div>}
      <div className="spread"><span>{included ? `شامل ضريبة القيمة المضافة ${s.taxRate}٪` : `ضريبة القيمة المضافة المضافة ${s.taxRate}٪`}</span><b>{money(sale.tax)}</b></div>
      <div className="total-row" style={{ marginTop: 6 }}><span>الإجمالي</span><span>{isReturn(sale) ? `- ${money(sale.total)}` : money(sale.total)}</span></div>
      <div className="spread"><span>الدفع: {sale.payment}</span><span>{payLineOf(sale)}</span></div>
      {sale.pointsRedeemed > 0 && <div className="c">نقاط ولاء مستبدلة: -{sale.pointsRedeemed} ⭐</div>}
      {sale.pointsEarned > 0 && <div className="c">نقاط ولاء مكتسبة: +{sale.pointsEarned} ⭐</div>}
      {sale.status && sale.status !== 'مكتملة' && !isReturn(sale) && <div className="c" style={{ fontWeight: 800 }}>حالة: {sale.status}</div>}
      <div className="dash" />
      <div className="c">{s.receiptMsg}</div>
      <div className="c" style={{ marginTop: 8 }}>
        <Barcode code={sale.invoiceNo} height={34} />
        <div style={{ letterSpacing: 2 }}>{sale.invoiceNo}</div>
      </div>
    </div>
  );
}

export function InvoiceA4({ db, sale }) {
  const s = db.settings;
  const customer = db.customers.find((c) => c.id === sale.customerId);
  const cashier = partyName(db, sale.cashierId, db.employees);
  const included = taxIncludedOf(db, sale);
  return (
    <div className="a4">
      <div className="spread">
        <div>
          <img className="invoice-logo" src="./logo.png" alt="" />
          <h4>{s.storeName} — {isReturn(sale) ? 'إشعار مرتجع بيع' : 'فاتورة ضريبية'}</h4>
          <div style={{ color: '#555', fontSize: 13 }}>{s.address} · تليفون: {s.phone}{s.taxId && ` · رقم ضريبي: ${s.taxId}`}</div>
        </div>
        <div style={{ textAlign: 'left' }}>
          <div><b>{sale.invoiceNo}</b></div>
          <div>{fmtDateTime(sale.date)}</div>
        </div>
      </div>
      <div className="dash" style={{ borderTop: '2px solid #0b6b3a', margin: '14px 0' }} />
      <div className="spread" style={{ fontSize: 13 }}>
        <span>العميل: <b>{customer ? customer.name : 'زبون عابر'}</b>{customer?.phone && ` — ${customer.phone}`}</span>
        <span>الكاشير: {cashier || '—'} · الدفع: {sale.payment} · {sale.saleType === 'wholesale' ? '📦 بيع جملة' : '🛍️ بيع تجزئة'}</span>
      </div>
      <div className="tbl-wrap" style={{ marginTop: 12 }}>
        <table>
          <thead><tr><th>#</th><th>الصنف</th><th>الكمية</th><th>السعر</th><th>الإجمالي</th></tr></thead>
          <tbody>
            {sale.items.map((it, i) => (
              <tr key={i}><td>{i + 1}</td><td>{it.name}</td><td>{num(it.qty, 2)} {it.unit || ''}</td><td>{money(it.price)}</td><td><b>{money(it.qty * it.price)}</b></td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <div style={{ maxWidth: 300, marginInlineStart: 'auto', marginTop: 14 }}>
        <div className="spread"><span>المجموع قبل الخصم</span><span>{money(sale.subtotal)}</span></div>
        {sale.discount > 0 && <div className="spread"><span>خصم</span><span>- {money(sale.discount)}</span></div>}
        <div className="spread"><span>{included ? `منه ضريبة القيمة المضافة ${s.taxRate}٪` : `ضريبة القيمة المضافة المضافة ${s.taxRate}٪`}</span><span>{money(sale.tax)}</span></div>
        <div className="spread" style={{ fontWeight: 900, fontSize: 17, color: '#063f22' }}><span>الإجمالي المستحق</span><span>{isReturn(sale) ? `- ${money(sale.total)}` : money(sale.total)}</span></div>
        <div className="spread" style={{ marginTop: 6 }}><span>طريقة الدفع</span><span>{payLineOf(sale)}</span></div>
      </div>
      <div style={{ marginTop: 26, color: '#555', fontSize: 12, textAlign: 'center' }}>{s.receiptMsg}</div>
    </div>
  );
}

// ─── نافذة صورة الفاتورة: معاينة حيّة + تنزيل + مشاركة + واتساب + نسخ ───
export function ShareInvoiceModal({ db, sale, notify, onClose }) {
  const [fmt, setFmt] = useState('receipt');
  const [url, setUrl] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const urlRef = useRef('');
  const notifySafe = (m, k) => { try { notify && notify(m, k); } catch { } };

  useEffect(() => {
    let alive = true;
    setErr(''); setUrl('');
    (async () => {
      try {
        const blob = await renderInvoiceImageBlob(db, sale, fmt);
        if (!alive) return;
        const u = URL.createObjectURL(blob);
        if (urlRef.current) URL.revokeObjectURL(urlRef.current);
        urlRef.current = u;
        setUrl(u);
      } catch { if (alive) setErr('تعذّر توليد صورة الفاتورة على هذا الجهاز — جرّب الطباعة بدلاً منها.'); }
    })();
    return () => { alive = false; };
  }, [db, sale, fmt]);

  useEffect(() => () => { if (urlRef.current) URL.revokeObjectURL(urlRef.current); }, []);

  const buzzOk = () => { try { navigator.vibrate?.(15); } catch { } };
  const act = async (kind) => {
    if (busy) return;
    setBusy(kind);
    try {
      if (kind === 'download') {
        await downloadInvoiceImage(db, sale, fmt);
        buzzOk();
        notifySafe('تم تنزيل صورة الفاتورة 🖼️');
      } else if (kind === 'share') {
        const st = await shareInvoiceImage(db, sale, fmt);
        if (st === 'shared' || st === 'shared-text') { buzzOk(); notifySafe('تمت مشاركة صورة الفاتورة ✅'); }
        else if (st === 'downloaded') notifySafe('نزلّت صورة الفاتورة على جهازك 🖼️ — شاركها الآن من ملفات الصور (واتساب / أي تطبيق)');
        else if (st === 'cancelled') notifySafe('أُلغيت المشاركة');
      } else if (kind === 'copy') {
        const ok = await copyInvoiceText(db, sale);
        notifySafe(ok ? 'تم نسخ ملخص الفاتورة 📋 الصقه في أي مكان' : 'تعذّر النسخ على هذا الجهاز', ok ? 'ok' : 'err');
      }
    } catch { notifySafe('حدث خطأ أثناء تجهيز الصورة — حاول مجدداً', 'err'); }
    finally { setBusy(''); }
  };

  const wa = whatsappInvoiceLink(db, sale);
  return (
    <Modal title={`🖼️ صورة فاتورة ${sale.invoiceNo}`} sub="معاينة حيّة للصورة كما ستُرسل — اختر المقاس ثم نزّلها أو شاركها" onClose={onClose}>
      <div className="tabs" style={{ marginBottom: 10 }}>
        <button type="button" className={fmt === 'receipt' ? 'on' : ''} onClick={() => setFmt('receipt')}>🧾 إيصال حراري</button>
        <button type="button" className={fmt === 'a4' ? 'on' : ''} onClick={() => setFmt('a4')}>📄 فاتورة A4</button>
      </div>
      <div className="invoice-preview">
        {err ? <div className="alertbox warn" style={{ margin: 0 }}>{err}</div>
          : url ? <img src={url} alt={`صورة فاتورة ${sale.invoiceNo}`} />
          : <div className="inv-loading"><span className="inv-spin" aria-hidden="true">🌿</span><span>جارٍ تجهيز صورة الفاتورة…</span></div>}
      </div>
      <div className="row" style={{ marginTop: 14 }}>
        <button type="button" className="btn gold" disabled={busy !== '' || !url} onClick={() => act('share')}>{busy === 'share' ? '⏳ جارٍ التجهيز…' : '📤 مشاركة الصورة'}</button>
        <button type="button" className="btn" disabled={busy !== '' || !url} onClick={() => act('download')}>{busy === 'download' ? '⏳ جارٍ التنزيل…' : '⬇️ تنزيل PNG'}</button>
        {wa && <a className="btn ghost" href={wa} target="_blank" rel="noreferrer" style={{ textDecoration: 'none' }} title="إرسال ملخص الفاتورة للعميل على واتساب (للصورة نفسها استخدم «مشاركة الصورة» واختر واتساب)">💬 واتساب للعميل</a>}
        <button type="button" className="btn ghost" disabled={busy !== ''} onClick={() => act('copy')}>📋 نسخ الملخص</button>
      </div>
      <p style={{ fontSize: 12.5, color: 'var(--muted)', margin: '10px 0 0', lineHeight: 1.9 }}>
        💡 «مشاركة الصورة» تفتح قائمة النظام (واتساب، تليجرام، بلوتوث…) مع الصورة جاهزة للإرسال للعميل.
        {fmt === 'receipt' ? ' المقاس الحراري مثالي للموبايل.' : ' مقاس A4 مثالي للمشاركة الرسمية والطباعة.'}
      </p>
    </Modal>
  );
}

// زر صورة/مشاركة فاتورة يفتح النافذة — يُستخدم في الكاشير بعد البيع وفي سجل المبيعات
export function InvoiceShareButtons({ db, sale, notify, compact = false, className = '' }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={compact ? `btn ghost sm ${className}` : `btn gold ${className}`} onClick={() => setOpen(true)}
        aria-label="تصدير صورة الفاتورة ومشاركتها" title="صورة الفاتورة ومشاركتها (PNG)">
        {compact ? '🖼️' : '🖼️ صورة ومشاركة الفاتورة'}
      </button>
      {open && <ShareInvoiceModal db={db} sale={sale} notify={notify} onClose={() => setOpen(false)} />}
    </>
  );
}

export function LabelsSheet({ db, items }) {
  const s = db.settings;
  const labels = [];
  items.forEach(({ product, qty }) => { for (let i = 0; i < Math.min(qty, 500) && labels.length < 1000; i++) labels.push(product); });
  return (
    <div>
      <div className="barcode-labels">
        {labels.map((p, i) => (
          <div className="blabel" key={i}>
            <div style={{ fontSize: 11, color: '#555' }}>{s.storeName}</div>
            <div className="bn">{p.name}</div>
            <Barcode code={p.barcode || p.id} height={40} />
            <div style={{ fontSize: 11, letterSpacing: 1 }}>{p.barcode}</div>
            <div className="bp">{money(p.price)}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── مسح باركود/QR بالكاميرا (عام — يستخدمه إضافة الأصناف والتصنيفات والأشخاص) ───
export function CameraScanModal({ title = '📷 مسح باركود / QR بالكاميرا', sub = 'وجّه الكاميرا نحو الباركود أو الـQR — سيتم التعرف عليه تلقائياً', onClose, onCode, closeOnFound = true }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const lastCodeRef = useRef({ raw: '', at: 0 });
  const [err, setErr] = useState('');
  const [detected, setDetected] = useState('');
  const [qrOnly, setQrOnly] = useState(false);
  useEffect(() => {
    let alive = true; let raf;
    const handleCode = (raw) => {
      const code = String(raw || '').trim();
      if (!code) return;
      const now = Date.now();
      if (code === lastCodeRef.current.raw && now - lastCodeRef.current.at < 3000) return;
      lastCodeRef.current = { raw: code, at: now };
      setDetected(`تم مسح: ${code.slice(0, 120)}`);
      try { navigator.vibrate && navigator.vibrate(60); } catch { }
      onCode(code);
      if (closeOnFound) onClose();
    };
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
            } catch { }
          }
          if (alive) raf = requestAnimationFrame(loop);
        };
        loop();
      } catch { if (alive) setErr('تعذّر فتح الكاميرا — تأكد من منح إذن الكاميرا في إعدادات المتصفح/التطبيق.'); }
    })();
    return () => { alive = false; cancelAnimationFrame(raf); streamRef.current?.getTracks().forEach((t) => t.stop()); streamRef.current = null; };
  }, []);
  return (
    <Modal title={title} sub={sub} onClose={onClose}>
      {err ? <div className="alertbox warn">{err}</div> : <video ref={videoRef} style={{ width: '100%', borderRadius: 14, background: '#000' }} muted playsInline />}
      {qrOnly && !err && <div className="alertbox warn" style={{ marginTop: 10 }}>ℹ️ هذا المتصفح/التطبيق لا يدعم مسح الباركود الخطي بالكاميرا — المسح هنا لـQR فقط. للباركود الخطي استخدم قارئ USB/بلوتوث أو اكتب الكود يدوياً.</div>}
      {detected && <div className="alertbox ok" style={{ marginTop: 10, wordBreak: 'break-all' }}>{detected}</div>}
      <button type="button" className="btn ghost block" style={{ marginTop: 10 }} onClick={onClose}>إغلاق الكاميرا</button>
    </Modal>
  );
}

// ─── صندوق الإدخال الذكي: اكتب جملة حرة أو امسح باركود/QR فيمتلئ النموذج تلقائياً ───
export function SmartEntry({ placeholder, hint, onApply, onScan, onImage, scanLabel = '📷 امسح باركود / QR', applyLabel = '✨ تعبئة ذكية' }) {
  const [text, setText] = useState('');
  const apply = () => { if (text.trim()) onApply(text); };
  return (
    <div className="smart-entry">
      <div style={{ fontWeight: 800, fontSize: 14, marginBottom: 6 }}>✨ إدخال ذكي — اكتب جملة أو امسح كود وسيتم ملء النموذج تلقائياً</div>
      {hint && <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 8 }}>{hint}</div>}
      <textarea className="input" rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) apply(); }} style={{ width: '100%', resize: 'vertical' }} />
      <div className="row" style={{ marginTop: 8 }}>
        <button type="button" className="btn sm" onClick={apply}>{applyLabel}</button>
        {onScan && <button type="button" className="btn gold sm" onClick={onScan}>{scanLabel}</button>}
        {onImage && <button type="button" className="btn ghost sm" onClick={onImage}>🖼️ من صورة (تعرف بالشكل)</button>}
      </div>
    </div>
  );
}

// ─── ضغط صورة لملاءمة الإرسال للنموذج البصري (حد أقصى 1024 بكسل) ───
export async function compressImageToBase64(file, maxDim = 1024) {
  if (!file) return null;
  if (file.size > 10 * 1024 * 1024) throw new Error('الصورة كبيرة جداً — اختر صورة أصغر من ١٠ ميجابايت');
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = url;
    });
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
    canvas.height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
    return { dataUrl, base64: dataUrl.split(',')[1] || '', mimeType: 'image/jpeg' };
  } finally {
    URL.revokeObjectURL(url);
  }
}

// ─── مسح حيّ بالشكل: كاميرا تلتقط إطارات تباعاً وتتعرف على المنتج/القسم من شكله ───
export function LiveScanModal({ title, sub, prompt, context, onClose, onResult, notify }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const inflightRef = useRef(false);
  const stoppedRef = useRef(false);
  const [err, setErr] = useState('');
  const [status, setStatus] = useState('وجّه الكاميرا نحو المنتج… وسأتعرف عليه من شكله تلقائياً');
  const [busy, setBusy] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const recognizeOnceRef = useRef(null);
  const firstTimerRef = useRef(null);

  useEffect(() => {
    let alive = true;
    const startedAt = Date.now();
    const tick = setInterval(() => { if (alive) setElapsed(Math.round((Date.now() - startedAt) / 1000)); }, 1000);
    const captureFrame = () => {
      const video = videoRef.current;
      if (!video || video.readyState < 2 || !video.videoWidth) return null;
      const canvas = document.createElement('canvas');
      const scale = Math.min(1, 768 / Math.max(video.videoWidth || 1, video.videoHeight || 1));
      canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
      canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
      canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
      return { data: dataUrl.split(',')[1] || '', mimeType: 'image/jpeg' };
    };
    const recognizeOnce = async () => {
      if (!alive || stoppedRef.current || inflightRef.current) return;
      const frame = captureFrame();
      if (!frame?.data) return;
      inflightRef.current = true;
      setBusy(true);
      setStatus('🤖 بتعرف على المنتج من شكله…');
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 35000);
      try {
        const res = await fetch(`${SYNC_API_URL}/api/assistant`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          signal: ctl.signal,
          body: JSON.stringify({
            messages: [{ role: 'user', content: prompt }],
            context: context || null,
            mode: 'strong',
            image: frame,
          }),
        });
        const json = await res.json().catch(() => null);
        if (!alive || stoppedRef.current) return;
        if (!res.ok || !json?.text) { const errObj = new Error(json?.error || 'no_vision'); errObj.code = json?.error || ''; throw errObj; }
        const parsed = parseCloudActions(json.text);
        const text = String(parsed.cleanText || json.text || '');
        if (/غير واضح/.test(text) && !parsed.actions.length) {
          setStatus('مش واضح بعد — قرّب الكاميرا للمنتج أو عدّل الزاوية وسأكمل…');
          return;
        }
        stoppedRef.current = true;
        onResult({ text, actions: parsed.actions, provider: json.provider, model: json.model });
        onClose();
      } catch (e) {
        if (!alive || stoppedRef.current) return;
        setErr(e?.code === 'invalid_image'
          ? '📷 الصورة الملتقطة غير صالحة للتعرف البصري — قرّب الكاميرا للمنتج أكثر أو استخدم زر «من صورة».'
          : 'تعذّر التعرف البصري — يلزمه نموذج بصري سحابي مجاني مفعّل (Gemini) واتصال بالإنترنت. تأكد ثم حاول مجدداً أو استخدم «من صورة».');
        stoppedRef.current = true;
      } finally {
        clearTimeout(timer);
        inflightRef.current = false;
        if (alive) setBusy(false);
      }
    };
    let intervalId = null;
    let overallId = null;
    (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (!alive) { stream.getTracks().forEach((t) => t.stop()); return; }
        streamRef.current = stream;
        if (videoRef.current) { videoRef.current.srcObject = stream; await videoRef.current.play(); }
        if (!alive) return;
        const first = setTimeout(() => { void recognizeOnce(); }, 1400);
        intervalId = setInterval(() => { void recognizeOnce(); }, 3200);
        overallId = setTimeout(() => {
          if (alive && !stoppedRef.current) {
            stoppedRef.current = true;
            setErr('انتهى وقت المسح الحي دون تعرف واضح — جرّب إضاءة أفضل أو صورة ثابتة من زر 🖼️.');
          }
        }, 90000);
        recognizeOnceRef.current = recognizeOnce;
        firstTimerRef.current = first;
      } catch {
        if (alive) setErr('تعذّر فتح الكاميرا — تأكد من منح إذن الكاميرا في إعدادات المتصفح/التطبيق.');
      }
    })();
    return () => {
      alive = false;
      stoppedRef.current = true;
      clearInterval(tick);
      if (firstTimerRef.current) clearTimeout(firstTimerRef.current);
      if (intervalId) clearInterval(intervalId);
      if (overallId) clearTimeout(overallId);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const manualCapture = () => { recognizeOnceRef.current?.(); };

  return (
    <Modal title={title} sub={sub} onClose={onClose}>
      {err ? <div className="alertbox warn">{err}</div> : <video ref={videoRef} style={{ width: '100%', borderRadius: 14, background: '#000' }} muted playsInline />}
      {!err && (
        <div className="alertbox ok" style={{ marginTop: 10 }}>
          {status} <span style={{ color: 'var(--muted)' }}>({elapsed} ث)</span>
        </div>
      )}
      <div className="row" style={{ marginTop: 10 }}>
        <button type="button" className="btn gold" disabled={busy || Boolean(err)} onClick={manualCapture}>📸 التقط وتعرف الآن</button>
        <button type="button" className="btn ghost" onClick={onClose}>إيقاف المسح الحي</button>
      </div>
      <p style={{ fontSize: 12, color: 'var(--muted)', marginTop: 8, marginBottom: 0 }}>يُرسل إطار كل بضع ثوانٍ للنموذج البصري المجاني للتعرف على الشكل — الإضاءة الجيدة وقرب المنتج من الكاميرا يسرّعان التعرف.</p>
    </Modal>
  );
}
