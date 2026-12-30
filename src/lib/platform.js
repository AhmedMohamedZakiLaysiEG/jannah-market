// ─── كاشف المنصات والنموذج (2.50) ───
// يميّز بيئة التشغيل: تطبيق ويندوز (Electron) / تطبيق أندرويد (Capacitor APK) /
// متصفح جوال أو سطح مكتب — ويضبط على <html>: ‏data-platform وdata-form (mobile|tablet|desktop)
// وdata-touch (coarse|fine) لتتكيّف الواجهة جذرياً مع الجهاز نفسه.

export function detectPlatform() {
  try {
    const ua = navigator.userAgent || '';
    let cap = false;
    try { const gp = window.Capacitor?.getPlatform?.(); cap = !!gp && gp !== 'web'; } catch { cap = false; }
    const embeddedProto = ['app:', 'capacitor:', 'file:'].includes(window.location.protocol);
    if (/Electron/i.test(ua)) return 'windows';
    if (cap || window.location.protocol === 'capacitor:') return 'android';
    if (embeddedProto && /Android/i.test(ua)) return 'android';
    if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
    if (/Android/i.test(ua)) return 'android-browser';
    if (/Windows/i.test(ua)) return 'windows-browser';
    if (/Macintosh|Mac OS X/i.test(ua)) return 'mac-browser';
    if (/Linux/i.test(ua)) return 'linux-browser';
    return 'browser';
  } catch { return 'browser'; }
}

export const isNativePlatform = (p) => p === 'windows' || p === 'android';

export function formOfWidth(w) {
  const width = Number(w) || 0;
  if (width < 768) return 'mobile';
  if (width < 1024) return 'tablet';
  return 'desktop';
}

export const PLATFORM_LABELS = {
  windows: 'تطبيق ويندوز 💻',
  android: 'تطبيق أندرويد APK 📱',
  ios: 'متصفح آيفون 📱',
  'android-browser': 'متصفح أندرويد 📱',
  'windows-browser': 'متصفح ويندوز 💻',
  'mac-browser': 'متصفح ماك 💻',
  'linux-browser': 'متصفح لينكس 💻',
  browser: 'متصفح 🌐',
};

export const FORM_LABELS = {
  mobile: 'جوّال 📱',
  tablet: 'تابلت',
  desktop: 'سطح مكتب 🖥️',
};

export function platformInfo() {
  const root = document.documentElement;
  return {
    platform: root.dataset.platform || detectPlatform(),
    form: root.dataset.form || formOfWidth(window.innerWidth),
    touch: (() => { try { return window.matchMedia('(pointer: coarse)').matches; } catch { return false; } })(),
    barcodeNative: 'BarcodeDetector' in window,
    wakeLock: 'wakeLock' in navigator,
    width: window.innerWidth,
    height: window.innerHeight,
  };
}

// يُستدعى مرة واحدة من جذر التطبيق: يضبط سمات المنصة على <html> ويحدّثها مع تغيير الحجم،
// ويحفظ متغير --app-vh بارتفاع نافذة العرض الحقيقي (لأشرطة العناوين المتحركة بالموبايل).
export function initPlatform() {
  const apply = () => {
    try {
      const root = document.documentElement;
      root.dataset.platform = detectPlatform();
      root.dataset.form = formOfWidth(window.innerWidth);
      root.dataset.touch = window.matchMedia('(pointer: coarse)').matches ? 'coarse' : 'fine';
      root.style.setProperty('--app-vh', `${window.innerHeight}px`);
    } catch { }
  };
  apply();
  let t = null;
  const schedule = () => { if (t) clearTimeout(t); t = setTimeout(apply, 120); };
  try {
    window.addEventListener('resize', schedule);
    window.addEventListener('orientationchange', schedule);
  } catch { }
  return () => {
    try {
      window.removeEventListener('resize', schedule);
      window.removeEventListener('orientationchange', schedule);
      if (t) clearTimeout(t);
    } catch { }
  };
}
