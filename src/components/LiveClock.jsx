import { useEffect, useState, useSyncExternalStore } from 'react';
import { getStoredCoords, saveStoredCoords, nextPrayerInfo } from '../lib/prayer.js';

// ─── ساعة حيّة متزامنة دائماً + مواقيت الصلاة ────────────────────────────
// مصدر نبض واحد لكل الشاشات (موبايل/APK/كمبيوتر): كل نسخ المكوّن تشترك في
// نفس اللقطة الزمنية والحد الفاصل للثانية، فتتطابق الأوقات والعدّادات حرفياً.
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
  return {
    weekday: fmtWeekday.format(d),
    hour: t.hour || '12',
    minute: t.minute || '00',
    second: t.second || '00',
    periodShort,
    periodWord: isPM ? 'مساءً' : 'صباحاً',
    greeting: h24 < 5 ? 'ليلة هادئة' : h24 < 12 ? 'صباح الخير' : h24 < 17 ? 'نهارك سعيد' : h24 < 22 ? 'مساء الخير' : 'ليلة هادئة',
    icon: h24 >= 19 || h24 < 5 ? '🌙' : isPM ? '🌇' : '☀️',
    gregWritten: `${g.day} ${g.month} ${g.year}`,
    gregNumeric: `${gn.day}/${gn.month}/${gn.year}`,
    hijWritten: `${hj.day} ${hj.month} ${hj.year} هـ`,
    hijNumeric: `${hn.day}/${hn.month}/${hn.year} هـ`,
  };
}

export function useNow() {
  return useSyncExternalStore(subscribeClock, getSnapshot, getSnapshot);
}

const pad2 = (n) => String(n).padStart(2, '0');

function countdownOf(diffMs) {
  const totalSec = Math.max(0, Math.ceil(diffMs / 1000));
  return {
    h: pad2(Math.floor(totalSec / 3600)),
    m: pad2(Math.floor((totalSec % 3600) / 60)),
    s: pad2(totalSec % 60),
    sNum: totalSec % 60,
    text: `${pad2(Math.floor(totalSec / 3600))}:${pad2(Math.floor((totalSec % 3600) / 60))}:${pad2(totalSec % 60)}`,
  };
}

// ─── المكوّن: compact = شارة الشريط العلوي | hero = بطاقة لوحة التحكم ───
export default function LiveClock({ compact = false }) {
  const now = useNow();
  const [coords, setCoords] = useState(() => getStoredCoords());
  const [locMsg, setLocMsg] = useState('');
  useEffect(() => {
    const onCoords = () => setCoords(getStoredCoords());
    window.addEventListener('jannah-coords', onCoords);
    return () => window.removeEventListener('jannah-coords', onCoords);
  }, []);

  const c = clockDisplay(now);
  const info = nextPrayerInfo(now, coords);
  const { next, prev } = info;
  const cd = countdownOf(next.ts - now);
  const progress = prev && next.ts > prev.ts
    ? Math.max(0, Math.min(100, ((now - prev.ts) / (next.ts - prev.ts)) * 100))
    : 0;
  const fullLabel = `الآن ${c.hour}:${c.minute}:${c.second} ${c.periodWord} — الصلاة القادمة ${next.name} عند ${next.label}، متبقّي ${cd.text} — ${c.weekday} — ميلادي ${c.gregWritten} (${c.gregNumeric}) — هجري ${c.hijWritten} (${c.hijNumeric})`;

  const locate = () => {
    if (!navigator.geolocation) { setLocMsg('هذا المتصفح لا يدعم تحديد الموقع'); return; }
    setLocMsg('جارٍ تحديد موقعك…');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        saveStoredCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setLocMsg('تم ضبط مواقيت صلاتك على موقعك ✓');
      },
      () => setLocMsg('تعذّر تحديد الموقع — تبقى المواقيت كما هي'),
      { timeout: 9000, maximumAge: 600000 }
    );
  };

  if (compact) {
    return (
      <div className="live-clock-chip" role="timer" aria-label={fullLabel} title={fullLabel}>
        <span className="lc-dot" aria-hidden="true" />
        <span aria-hidden="true">🕌</span>
        <span className="lc-nextname">{next.name}</span>
        <span className="lc-time" dir="ltr">{cd.text}</span>
        <span className="lc-period lc-nextat-chip">{next.timeShort} {next.periodShort}</span>
      </div>
    );
  }

  const R = 44;
  const CIRC = 2 * Math.PI * R;
  const blinkOff = cd.sNum % 2 === 1;
  return (
    <section className="live-clock-hero" role="timer" aria-label={fullLabel} title={fullLabel}>
      <div className="lc-main">
        <div className="lc-greet">
          <span className="lc-greet-icon" aria-hidden="true">{c.icon}</span>
          <span>{c.greeting}</span>
          <span className="lc-nowtime" dir="ltr">{c.hour}:{c.minute}:{c.second} {c.periodShort}</span>
          <span className="lc-sync"><span className="lc-dot" aria-hidden="true" />متزامن الآن · توقيت القاهرة</span>
        </div>
        <div className="lc-weekdaybig">📆 {c.weekday}</div>
        <div className="lc-nextlabel">🕌 الصلاة القادمة — متبقّي على الأذان</div>
        <div className="lc-timebig" dir="ltr">
          <span className="lc-hm">{cd.h}</span>
          <span className={`lc-colon${blinkOff ? ' off' : ''}`}>:</span>
          <span className="lc-hm">{cd.m}</span>
          <span className="lc-secs" aria-hidden="true">
            <svg className="lc-ring" viewBox="0 0 100 100">
              <circle className="lc-ringbg" cx="50" cy="50" r={R} />
              <circle
                className="lc-ringfg"
                cx="50" cy="50" r={R}
                strokeDasharray={CIRC}
                strokeDashoffset={CIRC * (1 - cd.sNum / 60)}
              />
            </svg>
            <span className="lc-seccol"><span key={cd.s} className="lc-secpop">{cd.s}</span><small>ثانية</small></span>
          </span>
          <span className="lc-nextbadge">{next.icon} {next.name}</span>
        </div>
        <div className="lc-nextat">موعد صلاة {next.name} عند <b dir="ltr">{next.label}</b> بإذن الله</div>
        <div className="lc-hourbar" aria-hidden="true"><i style={{ width: `${progress}%` }} /></div>
        <div className="lc-hourlbl">
          <span>{prev.icon} {prev.name}: <span dir="ltr">{prev.label}</span></span>
          <span>{next.icon} {next.name}: <span dir="ltr">{next.label}</span></span>
        </div>
      </div>

      <div className="lc-prayers">
        <div className="lc-prayers-head">
          <span>🕋 مواقيت الصلاة اليوم</span>
          <button type="button" className="lc-locate" onClick={locate}>📍 موقعي</button>
        </div>
        <div className="lc-prayers-sub">
          حسب توقيت {coords.custom ? 'موقعك الحالي' : 'الفيوم (افتراضي)'} — معايير الهيئة المصرية للمساحة
        </div>
        {locMsg && <div className="lc-locmsg">{locMsg}</div>}
        <div className="lc-prayers-grid">
          {info.today.map((p) => {
            const isNext = p.isPrayer && p.key === next.key && p.ts === next.ts;
            const passed = p.ts <= now;
            return (
              <div key={p.key} className={`lc-prayer${isNext ? ' next' : ''}${passed && !isNext ? ' passed' : ''}`}>
                <span className="lc-prayer-name">{p.icon} {p.name}</span>
                {isNext && <span className="lc-prayer-badge next">الصلاة القادمة</span>}
                {!isNext && passed && p.isPrayer && <span className="lc-prayer-badge done">✓ تمت</span>}
                <b className="lc-prayer-time" dir="ltr">{p.label}</b>
              </div>
            );
          })}
        </div>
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
