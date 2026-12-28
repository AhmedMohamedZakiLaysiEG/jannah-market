import { useSyncExternalStore } from 'react';

// ─── ساعة حيّة متزامنة دائماً ─────────────────────────────────────────────
// مصدر نبض واحد لكل الشاشات (موبايل/APK/كمبيوتر): كل نسخ المكوّن تشترك في
// نفس اللقطة الزمنية والحد الفاصل للثانية، فتتطابق الثواني حرفياً في كل مكان.
// النبضة تُجدوَل من ساعة الحائط في كل مرة (لا عدّاد تراكمي) فلا انجراف أبداً،
// وتُعايَر دورياً مع ترويسة Date من الخادم لتصحيح أي ساعة جهاز منحرفة.
const TZ = 'Africa/Cairo';
const OFFSET_KEY = 'jannah-clock-offset-v1';
const MAX_OFFSET_MS = 366 * 24 * 60 * 60 * 1000;

const readOffset = () => {
  try {
    const v = Number(localStorage.getItem(OFFSET_KEY));
    return Number.isFinite(v) && Math.abs(v) <= MAX_OFFSET_MS ? v : 0;
  } catch { return 0; }
};

let offsetMs = readOffset();
const correctedNow = () => Date.now() + offsetMs;
let snapshot = correctedNow();

const listeners = new Set();
let timer = null;
let calibTimer = null;
let listening = false;
let lastCalib = 0;

const emit = () => {
  snapshot = correctedNow();
  listeners.forEach((fn) => fn());
};

const schedule = () => {
  if (timer) clearTimeout(timer);
  // محاذاة على حدود الثانية الحقيقية (+هامش بسيط حتى تصل النبضة بعد عبور الحد)
  const delay = 1000 - (Date.now() % 1000) + 30;
  timer = setTimeout(() => { emit(); schedule(); }, delay);
};

const calibrate = async () => {
  const now = Date.now();
  if (now - lastCalib < 30000) return;
  lastCalib = now;
  try {
    const t0 = Date.now();
    const res = await fetch(window.location.href, { method: 'HEAD', cache: 'no-store' });
    const serverMs = Date.parse(res.headers.get('date') || '');
    if (!Number.isFinite(serverMs)) return;
    const next = Math.round(serverMs + (Date.now() - t0) / 2 - Date.now());
    if (!Number.isFinite(next) || Math.abs(next) > MAX_OFFSET_MS) return;
    const changed = Math.abs(next - offsetMs) > 250;
    offsetMs = next;
    try { localStorage.setItem(OFFSET_KEY, String(next)); } catch { }
    if (changed) emit();
  } catch { /* دون اتصال: ساعة الجهاز + آخر معايرة محفوظة */ }
};

const onWake = () => { emit(); schedule(); void calibrate(); };
const onVis = () => { if (document.visibilityState === 'visible') onWake(); };

const startTicker = () => {
  if (listening) return;
  listening = true;
  document.addEventListener('visibilitychange', onVis);
  window.addEventListener('focus', onWake);
  window.addEventListener('pageshow', onWake);
  schedule();
  void calibrate();
  calibTimer = setInterval(() => { void calibrate(); }, 5 * 60 * 1000);
};

const stopTicker = () => {
  if (!listening) return;
  listening = false;
  document.removeEventListener('visibilitychange', onVis);
  window.removeEventListener('focus', onWake);
  window.removeEventListener('pageshow', onWake);
  if (timer) clearTimeout(timer);
  if (calibTimer) clearInterval(calibTimer);
  timer = null;
  calibTimer = null;
};

function subscribeClock(fn) {
  listeners.add(fn);
  if (listeners.size === 1) {
    snapshot = correctedNow();
    startTicker();
  }
  return () => {
    listeners.delete(fn);
    if (listeners.size === 0) stopTicker();
  };
}

const getSnapshot = () => snapshot;

// ─── تنسيقات عربية رسمية (أرقام لاتينية جدولية لثبات العرض الرقمي) ───
const LOC = 'ar-EG-u-nu-latn';
const fmtWeekday = new Intl.DateTimeFormat(LOC, { timeZone: TZ, weekday: 'long' });
const fmtTime = new Intl.DateTimeFormat(LOC, { timeZone: TZ, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true });
const fmtHour24 = new Intl.DateTimeFormat(LOC, { timeZone: TZ, hour: 'numeric', hourCycle: 'h23' });
const fmtGregWritten = new Intl.DateTimeFormat(LOC, { timeZone: TZ, day: 'numeric', month: 'long', year: 'numeric' });
const fmtGregNumeric = new Intl.DateTimeFormat(LOC, { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric' });
const fmtHijWritten = new Intl.DateTimeFormat('ar-EG-u-ca-islamic-umalqura-nu-latn', { timeZone: TZ, day: 'numeric', month: 'long', year: 'numeric' });
const fmtHijNumeric = new Intl.DateTimeFormat('ar-EG-u-ca-islamic-umalqura-nu-latn', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric' });

const pick = (fmt, d) => Object.fromEntries(fmt.formatToParts(d).map((p) => [p.type, p.value]));

export function clockDisplay(ts) {
  const d = new Date(ts);
  const t = pick(fmtTime, d);
  const h24 = Number(pick(fmtHour24, d).hour || 0) % 24;
  const g = pick(fmtGregWritten, d);
  const gn = pick(fmtGregNumeric, d);
  const hj = pick(fmtHijWritten, d);
  const hn = pick(fmtHijNumeric, d);
  const periodShort = t.dayPeriod || '';
  const isPM = periodShort.includes('م');
  const minute = Number(t.minute || 0);
  const second = Number(t.second || 0);
  return {
    weekday: fmtWeekday.format(d),
    hour: t.hour || '12',
    minute: t.minute || '00',
    second: t.second || '00',
    secondNum: second,
    periodShort,
    periodWord: isPM ? 'مساءً' : 'صباحاً',
    greeting: h24 < 5 ? 'ليلة هادئة' : h24 < 12 ? 'صباح الخير' : h24 < 17 ? 'نهارك سعيد' : h24 < 22 ? 'مساء الخير' : 'ليلة هادئة',
    icon: h24 >= 19 || h24 < 5 ? '🌙' : isPM ? '🌇' : '☀️',
    gregWritten: `${g.day} ${g.month} ${g.year}`,
    gregNumeric: `${gn.day}/${gn.month}/${gn.year}`,
    hijWritten: `${hj.day} ${hj.month} ${hj.year} هـ`,
    hijNumeric: `${hn.day}/${hn.month}/${hn.year} هـ`,
    hourProgress: ((minute * 60 + second) / 3600) * 100,
  };
}

export function useNow() {
  return useSyncExternalStore(subscribeClock, getSnapshot, getSnapshot);
}

// ─── المكوّن: compact = شارة الشريط العلوي | hero = بطاقة لوحة التحكم ───
export default function LiveClock({ compact = false }) {
  const now = useNow();
  const c = clockDisplay(now);
  const fullLabel = `${c.weekday} — ${c.hour}:${c.minute}:${c.second} ${c.periodWord} — ميلادي ${c.gregWritten} (${c.gregNumeric}) — هجري ${c.hijWritten} (${c.hijNumeric})`;

  if (compact) {
    return (
      <div className="live-clock-chip" role="timer" aria-label={fullLabel} title={fullLabel}>
        <span className="lc-dot" aria-hidden="true" />
        <span className="lc-time" dir="ltr">{c.hour}:{c.minute}<span className="lc-secnum">:{c.second}</span></span>
        <span className="lc-period">{c.periodShort}</span>
        <span className="lc-weekday">{c.weekday}</span>
      </div>
    );
  }

  const R = 44;
  const CIRC = 2 * Math.PI * R;
  const blinkOff = c.secondNum % 2 === 1;
  return (
    <section className="live-clock-hero" role="timer" aria-label={fullLabel} title={fullLabel}>
      <div className="lc-main">
        <div className="lc-greet">
          <span className="lc-greet-icon" aria-hidden="true">{c.icon}</span>
          <span>{c.greeting}</span>
          <span className="lc-sync"><span className="lc-dot" aria-hidden="true" />متزامن الآن · توقيت القاهرة</span>
        </div>
        <div className="lc-weekdaybig">📆 {c.weekday}</div>
        <div className="lc-timebig" dir="ltr">
          <span className="lc-hm">{c.hour}</span>
          <span className={`lc-colon${blinkOff ? ' off' : ''}`}>:</span>
          <span className="lc-hm">{c.minute}</span>
          <span className="lc-secs" aria-hidden="true">
            <svg className="lc-ring" viewBox="0 0 100 100">
              <circle className="lc-ringbg" cx="50" cy="50" r={R} />
              <circle
                className="lc-ringfg"
                cx="50" cy="50" r={R}
                strokeDasharray={CIRC}
                strokeDashoffset={CIRC * (1 - c.secondNum / 60)}
              />
            </svg>
            <span className="lc-seccol"><span key={c.second} className="lc-secpop">{c.second}</span><small>ثانية</small></span>
          </span>
          <span className="lc-ampm">{c.periodWord}</span>
        </div>
        <div className="lc-hourbar" aria-hidden="true"><i style={{ width: `${c.hourProgress}%` }} /></div>
        <div className="lc-hourlbl"><span>بداية الساعة</span><span>نهايتها</span></div>
      </div>
      <div className="lc-dates">
        <div className="lc-datecard">
          <div className="lc-dlabel">📅 التاريخ الميلادي</div>
          <div className="lc-dwritten">{c.gregWritten}</div>
          <div className="lc-dnumeric" dir="ltr">{c.gregNumeric}</div>
        </div>
        <div className="lc-datecard hijri">
          <div className="lc-dlabel">🌙 التاريخ الهجري</div>
          <div className="lc-dwritten">{c.hijWritten}</div>
          <div className="lc-dnumeric" dir="ltr">{c.hijNumeric}</div>
        </div>
      </div>
    </section>
  );
}
