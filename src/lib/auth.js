// ─── قفل التطبيق برقم سري (App Lock) ───
// رادع عملي على مستوى الجهاز: الرقم السري يُخزَّن كهاش فقط (لا النص الصريح)،
// ويُطلب عند فتح التطبيق في جلسة جديدة. لا يُستخدم لحماية بيانات خادمية —
// المزامنة السحابية محمية أصلاً بكود المتجر السري 128-بت.
export function hashPin(pin) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  const s = String(pin ?? '');
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}

export const verifyPin = (pin, hash) => !!hash && hashPin(pin) === hash;

// ─── صلاحيات الأدوار (RBAC) ───
// كل موظف له PIN خاص ودور وظيفي؛ عند فتح التطبيق به يرى الأقسام المسموحة لدوره فقط.
// المالك (رقم قفل التطبيق) بصلاحيات كاملة دائماً ولا يُقفل أبداً من المصفوفة.
// القاعدة الحاكمة: الرفض الافتراضي — ما لم يُمنح صراحةً في المصفوفة (أو الافتراضيات) يُمنع.
export const VIEW_PERMISSIONS = [
  { key: 'dashboard', label: 'لوحة التحكم' },
  { key: 'pos', label: 'الكاشير' },
  { key: 'sales', label: 'المبيعات' },
  { key: 'products', label: 'الأصناف' },
  { key: 'inventory', label: 'المخزون' },
  { key: 'purchases', label: 'المشتريات' },
  { key: 'people', label: 'الأشخاص' },
  { key: 'employees', label: 'الموظفون' },
  { key: 'finance', label: 'الخزنة' },
  { key: 'reports', label: 'التقارير' },
  { key: 'settings', label: 'الإعدادات' },
];
const roleOnly = (...keys) => Object.fromEntries(VIEW_PERMISSIONS.map((pp) => [pp.key, keys.includes(pp.key)]));
export const ROLE_DEFAULTS = {
  'مدير': roleOnly(...VIEW_PERMISSIONS.map((pp) => pp.key)),
  'كاشير': roleOnly('dashboard', 'pos', 'sales'),
  'أمين مخزن': roleOnly('dashboard', 'products', 'inventory', 'purchases'),
  'محاسب': roleOnly('dashboard', 'sales', 'people', 'finance', 'reports'),
  'عامل توصيل': roleOnly('dashboard', 'people'),
  'بائع': roleOnly('dashboard', 'pos', 'sales', 'people'),
};
export const ROLE_NAMES = Object.keys(ROLE_DEFAULTS);

export function normalizeRoleMatrix(raw) {
  const out = {};
  for (const role of ROLE_NAMES) {
    out[role] = { ...ROLE_DEFAULTS[role] };
    const src = raw && typeof raw === 'object' ? raw[role] : null;
    if (src && typeof src === 'object') {
      for (const pp of VIEW_PERMISSIONS) if (typeof src[pp.key] === 'boolean') out[role][pp.key] = src[pp.key];
    }
  }
  return out;
}

export function roleCan(role, perm, matrix) {
  if (!role) return true; // مالك التطبيق: كامل الصلاحيات دائماً
  const m = normalizeRoleMatrix(matrix);
  if (!m[role]) return perm === 'dashboard'; // دور غير معروف: الحد الأدنى فقط
  return !!m[role][perm];
}

export function firstAccessibleView(role, matrix) {
  const order = ['dashboard', 'pos', 'sales', 'products', 'inventory', 'purchases', 'people', 'finance', 'reports', 'employees', 'settings'];
  return order.find((v) => roleCan(role, v, matrix)) || 'dashboard';
}

// إيجاد الموظف النشط صاحب PIN المدخل (يقبل الهاش الحالي والنص الصريح القديم ترحيلياً)
export function employeeByPin(db, pin) {
  const p = String(pin ?? '');
  if (!p) return null;
  return (db?.employees || []).find((e) => e && e.active !== false && e.pin && (verifyPin(p, e.pin) || e.pin === p)) || null;
}
