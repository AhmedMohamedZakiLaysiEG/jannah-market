// ─── مواقيت الصلاة — حساب فلكي محلي كامل (يعمل دون إنترنت) ─────────────
// معايير الهيئة المصرية العامة للمساحة (كما في المرجع الرسمي): الفجر عند
// ميل الشمس 19.5° تحت الأفق، والعشاء عند 17.5°، والعصر بمعامل الظل ١ (الشافعي).
// الإحداثيات الافتراضية: الفيوم — ويمكن ضبطها بموقع الجهاز من زر «موقعك».
export const TZ = 'Africa/Cairo';
export const DEFAULT_COORDS = { lat: 29.3084, lng: 30.8428 }; // الفيوم
const COORDS_KEY = 'jannah-prayer-coords-v1';

export const getStoredCoords = () => {
  try {
    const raw = JSON.parse(localStorage.getItem(COORDS_KEY) || 'null');
    if (raw && Number.isFinite(Number(raw.lat)) && Number.isFinite(Number(raw.lng))) {
      return { lat: Number(raw.lat), lng: Number(raw.lng), custom: true };
    }
  } catch { }
  return { ...DEFAULT_COORDS, custom: false };
};

export const saveStoredCoords = (c) => {
  try { localStorage.setItem(COORDS_KEY, JSON.stringify({ lat: c.lat, lng: c.lng })); } catch { }
  try { window.dispatchEvent(new Event('jannah-coords')); } catch { }
};

const D2R = Math.PI / 180;
const R2D = 180 / Math.PI;
const norm360 = (x) => ((x % 360) + 360) % 360;

function julianDay(y, mo, d) {
  if (mo <= 2) { y -= 1; mo += 12; }
  const A = Math.floor(y / 100);
  const B = 2 - A + Math.floor(A / 4);
  return Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (mo + 1)) + d + B - 1524.5 + 0.5;
}

function sunPosition(jd) {
  const T = jd - 2451545.0;
  const g = norm360(357.529 + 0.98560028 * T);
  const q = norm360(280.459 + 0.98564736 * T);
  const L = norm360(q + 1.915 * Math.sin(g * D2R) + 0.020 * Math.sin(2 * g * D2R));
  const e = 23.439 - 0.00000036 * T;
  let RA = Math.atan2(Math.cos(e * D2R) * Math.sin(L * D2R), Math.cos(L * D2R)) * R2D;
  RA = norm360(RA);
  let diff = norm360(RA - q);
  if (diff > 180) diff -= 360; else if (diff < -180) diff += 360;
  RA = q + diff;
  const decl = Math.asin(Math.sin(e * D2R) * Math.sin(L * D2R)) * R2D;
  let eq = norm360(q - RA);
  if (eq > 180) eq -= 360; else if (eq < -180) eq += 360;
  return { decl, eq };
}

function hourAngle(zenith, decl, lat) {
  const c = (Math.cos(zenith * D2R) - Math.sin(decl * D2R) * Math.sin(lat * D2R)) / (Math.cos(decl * D2R) * Math.cos(lat * D2R));
  return Math.acos(Math.max(-1, Math.min(1, c))) * R2D / 15;
}

// ─── أدوات التوقيت المحلي (القاهرة، تشمل التوقيت الصيفي تلقائياً) ───
const partsAt = (utcMs) => Object.fromEntries(
  new Intl.DateTimeFormat('en-US-u-nu-latn', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(utcMs)).map((p) => [p.type, p.value])
);

export const cairoOffsetMin = (utcMs) => {
  const p = partsAt(utcMs);
  const asUTC = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second));
  return Math.round((asUTC - utcMs) / 60000);
};

export function wallToEpoch(y, mo, d, h = 0, mi = 0, s = 0) {
  let t = Date.UTC(y, mo - 1, d, h, mi, s);
  for (let i = 0; i < 2; i++) {
    const nt = Date.UTC(y, mo - 1, d, h, mi, s) - cairoOffsetMin(t) * 60000;
    if (nt === t) break;
    t = nt;
  }
  return t;
}

export function cairoYMD(ts) {
  const p = partsAt(ts);
  return { y: Number(p.year), m: Number(p.month), d: Number(p.day) };
}

export function shiftYMD(y, m, d, deltaDays) {
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() };
}

const fmt12 = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: true });
const label12 = (ts) => {
  const parts = Object.fromEntries(fmt12.formatToParts(new Date(ts)).map((p) => [p.type, p.value]));
  return { time: `${parts.hour}:${parts.minute}`, period: parts.dayPeriod || '', full: `${parts.hour}:${parts.minute} ${parts.dayPeriod || ''}` };
};

export const PRAYER_DEFS = [
  { key: 'Fajr', name: 'الفجر', icon: '🌅', angle: 109.5 },
  { key: 'Sunrise', name: 'الشروق', icon: '☀️', angle: 90.833, isPrayer: false },
  { key: 'Dhuhr', name: 'الظهر', icon: '🌤️', transit: true },
  { key: 'Asr', name: 'العصر', icon: '🌇', asr: true },
  { key: 'Maghrib', name: 'المغرب', icon: '🌆', angle: 90.833 },
  { key: 'Isha', name: 'العشاء', icon: '🌙', angle: 107.5 },
];

// مواقيت يوم كامل (بتاريخ القاهرة y/m/d) عند الإحداثيات المعطاة
export function prayerTimesForDate(y, mo, d, coords) {
  const lat = Number(coords.lat);
  const lng = Number(coords.lng);
  const { decl, eq } = sunPosition(julianDay(y, mo, d));
  const tzH = cairoOffsetMin(Date.UTC(y, mo - 1, d, 12)) / 60;
  const mid = 12 - eq / 15 + tzH - lng / 15; // الزوال (الظهر) بالتوقيت المحلي
  const H = (z) => hourAngle(z, decl, lat);
  const asrAlt = Math.atan(1 / (1 + Math.tan(Math.abs(lat - decl) * D2R))) * R2D;
  const midnight = wallToEpoch(y, mo, d, 0, 0, 0);
  return PRAYER_DEFS.map((def) => {
    let hours;
    if (def.transit) hours = mid;
    else if (def.asr) hours = mid + H(90 - asrAlt);
    else if (def.key === 'Fajr' || def.key === 'Sunrise') hours = mid - H(def.angle);
    else hours = mid + H(def.angle);
    const totalMin = Math.round(hours * 60);
    const ts = midnight + totalMin * 60000;
    const lab = label12(ts);
    return { ...def, isPrayer: def.isPrayer !== false, ts, timeShort: lab.time, periodShort: lab.period, label: lab.full };
  });
}

// وضع الشمس الآن: نهاري من الشروق حتى المغرب، وليلي غير ذلك —
// يُحسب فلكياً من نفس مواقيت الصلاة والإحداثيات المحفوظة، مع احتياطي زمني آمن.
export function sunThemeAt(nowTs, coords) {
  try {
    const { y, m, d } = cairoYMD(nowTs);
    const times = prayerTimesForDate(y, m, d, coords);
    const sunrise = times.find((p) => p.key === 'Sunrise');
    const maghrib = times.find((p) => p.key === 'Maghrib');
    if (sunrise && maghrib) {
      const isDay = nowTs >= sunrise.ts && nowTs < maghrib.ts;
      return {
        theme: isDay ? 'light' : 'dark',
        sunriseTs: sunrise.ts, maghribTs: maghrib.ts,
        sunriseLabel: sunrise.label, maghribLabel: maghrib.label,
      };
    }
  } catch { /* الاحتياطي بالأسفل */ }
  try {
    const h = Number(new Intl.DateTimeFormat('en-US-u-nu-latn', { timeZone: TZ, hour: '2-digit', hourCycle: 'h23' }).format(new Date(nowTs)));
    return { theme: h >= 7 && h < 18 ? 'light' : 'dark', sunriseTs: 0, maghribTs: 0, sunriseLabel: '07:00 ص', maghribLabel: '06:00 م' };
  } catch {
    const h = new Date(nowTs).getHours();
    return { theme: h >= 7 && h < 18 ? 'light' : 'dark', sunriseTs: 0, maghribTs: 0, sunriseLabel: '07:00 ص', maghribLabel: '06:00 م' };
  }
}

// الصلاة القادمة والسابقة والمواقيت الكاملة لليوم الحالي (بتوقيت القاهرة)
export function nextPrayerInfo(nowTs, coords) {
  const { y, m, d } = cairoYMD(nowTs);
  const today = prayerTimesForDate(y, m, d, coords);
  const prayers = today.filter((p) => p.isPrayer);
  let next = prayers.find((p) => p.ts > nowTs) || null;
  let prev = [...prayers].reverse().find((p) => p.ts <= nowTs) || null;
  if (!next) {
    const t = shiftYMD(y, m, d, 1);
    next = prayerTimesForDate(t.y, t.m, t.d, coords).find((p) => p.isPrayer);
  }
  if (!prev) {
    const t = shiftYMD(y, m, d, -1);
    const yList = prayerTimesForDate(t.y, t.m, t.d, coords).filter((p) => p.isPrayer);
    prev = yList[yList.length - 1];
  }
  return { today, next, prev };
}
