// تفضيلات تجربة الاستخدام للواجهة (حجم النص/الكثافة/الحركة/أهداف اللمس)
// تُحفظ على هذا الجهاز فقط (localStorage) لأنها تفضيلات عرض لا بيانات متجر،
// وتُطبَّق فوراً على كل الشاشات عبر سمات على <html> يقرأها styles.css.
export const UI_PREFS_KEY = 'jannah-ui-prefs-v1';

export const UI_PREFS_DEFAULTS = {
  textSize: 'normal',      // normal | large | xlarge
  density: 'comfortable',  // comfortable | compact
  motion: 'system',        // system | full | reduced
  touchTargets: 'normal',  // normal | large
};

const ALLOWED = {
  textSize: ['normal', 'large', 'xlarge'],
  density: ['comfortable', 'compact'],
  motion: ['system', 'full', 'reduced'],
  touchTargets: ['normal', 'large'],
};

export function sanitizeUiPrefs(raw = {}) {
  const out = { ...UI_PREFS_DEFAULTS };
  if (raw && typeof raw === 'object') {
    for (const key of Object.keys(UI_PREFS_DEFAULTS)) {
      if (ALLOWED[key].includes(raw[key])) out[key] = raw[key];
    }
  }
  return out;
}

export function loadUiPrefs() {
  try {
    return sanitizeUiPrefs(JSON.parse(localStorage.getItem(UI_PREFS_KEY) || '{}'));
  } catch {
    return { ...UI_PREFS_DEFAULTS };
  }
}

export function applyUiPrefs(prefs = loadUiPrefs()) {
  const clean = sanitizeUiPrefs(prefs);
  try {
    const root = document.documentElement;
    root.dataset.textSize = clean.textSize;
    root.dataset.density = clean.density;
    root.dataset.motion = clean.motion;
    root.dataset.touchTargets = clean.touchTargets;
  } catch { /* بيئة غير DOM (اختبارات Node) — تجاهل بأمان */ }
  return clean;
}

export function saveUiPrefs(patch = {}) {
  const next = sanitizeUiPrefs({ ...loadUiPrefs(), ...(patch || {}) });
  try { localStorage.setItem(UI_PREFS_KEY, JSON.stringify(next)); } catch { }
  applyUiPrefs(next);
  try { window.dispatchEvent(new CustomEvent('jannah-ui-prefs', { detail: next })); } catch { }
  return next;
}

export function resetUiPrefs() {
  try { localStorage.setItem(UI_PREFS_KEY, JSON.stringify(UI_PREFS_DEFAULTS)); } catch { }
  applyUiPrefs(UI_PREFS_DEFAULTS);
  try { window.dispatchEvent(new CustomEvent('jannah-ui-prefs', { detail: { ...UI_PREFS_DEFAULTS } })); } catch { }
  return { ...UI_PREFS_DEFAULTS };
}
